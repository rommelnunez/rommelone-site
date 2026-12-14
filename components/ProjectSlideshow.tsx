"use client";

import { formatRole } from "@/lib/format-role";
import { useState, useCallback, useEffect, useRef, useMemo } from "react";
import type { FormEvent, ReactNode } from "react";
import { flushSync } from "react-dom";
import type { Project } from "@/lib/types";
import { getMuxThumbnail } from "@/lib/mux";
import SlideVideoPreview from "./SlideVideoPreview";
import PhotoDrawer from "./PhotoDrawer";
import FocusViewModal from "./FocusViewModal";
import ProgressiveImage from "./ProgressiveImage";
import CampaignRack from "./CampaignRack";
import ClientTitle from "./ClientTitle";
import RequestAccess from "./RequestAccess";
import { SITE_HOME_EVENT } from "./HomeLink";
import PlaceholderFrame from "./PlaceholderFrame";
import LoadingScreen, { type LoadingImage } from "./LoadingScreen";
import AboutSection from "./AboutSection";
import type { AboutContent } from "@/lib/about";

type MediaFilter = "film" | "photography";
type WorkSection = "music-videos" | "commercials" | "narrative-unscripted";


// ─── Feature flags ───
const AUTOPLAY_PREVIEW = true;
const AUTOPLAY_START_SECONDS = 30;
const SHOW_PHOTO_SECTION = false; // Set to true to re-enable photography drawer
const AUTO_ADVANCE_DELAY = 6000; // ms after video fade-in to auto-advance
const CUT_ADVANCE_DELAY = 4200; // ms per campaign cut before auto-stepping
const STATIC_ADVANCE_DELAY = 5000; // ms for slides with no playable video
const DOT_HIT_SIZE = 28;
const DOT_MAGNET_RADIUS = 62;
const SECTION_FADE_MS = 550;
const SCROLL_PIXELS_PER_STOP = 760;
const SCROLL_SNAP_MS = 280;
const SCROLL_DIRECTION_NOISE_PX = 2;
const CUT_SCROLL_COMMIT_FRACTION = 0.05;

const isCampaign = (p: Project) => p.videos.length > 0;
const NARRATIVE_TYPES = new Set(["narrative", "unscripted", "documentary", "short-film"]);
const sectionFor = (p: Project): WorkSection =>
  p.projectType === "commercial"
    ? "commercials"
    : NARRATIVE_TYPES.has(p.projectType ?? "")
      ? "narrative-unscripted"
      : "music-videos";
const pad = (n: number) => String(n).padStart(2, "0");
const noop = () => {};

interface ProjectSlideshowProps {
  projects: Project[];
  siteTitle: string;
  about?: AboutContent | null;
}

export default function ProjectSlideshow({
  projects,
  about,
}: ProjectSlideshowProps) {
  const [focusedProject, setFocusedProject] = useState<Project | null>(null);
  const [focusedCutIndex, setFocusedCutIndex] = useState(0);
  const [mediaFilter, setMediaFilter] = useState<MediaFilter>("film");
  const [workSection, setWorkSection] = useState<WorkSection>("music-videos");
  // About lives below the slideshow: opening it collapses the dot rail and
  // scrolls the page down; scrolling back to the top closes it.
  const [aboutOpen, setAboutOpen] = useState(false);
  const aboutRef = useRef<HTMLElement>(null);
  const [activeIndex, setActiveIndex] = useState(0);
  const [cutIndex, setCutIndex] = useState(0);
  const [wheelBlend, setWheelBlend] = useState<{
    from: number;
    to: number;
    progress: number;
  } | null>(null);
  const wheelActive = wheelBlend !== null;
  const [hashReady, setHashReady] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const finishLoading = useCallback(() => setIsLoading(false), []);
  const [deckFading, setDeckFading] = useState(false);
  // Slide being crossfaded away when switching sections.
  const [outgoing, setOutgoing] = useState<{
    project: Project;
    cutIndex: number;
    active: boolean;
    isProtected: boolean;
    fading: boolean;
  } | null>(null);
  const outgoingTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [unlockedProjects, setUnlockedProjects] = useState<string[]>([]);
  const [passwordInput, setPasswordInput] = useState("");
  const [passwordError, setPasswordError] = useState(false);
  const [requestOpen, setRequestOpen] = useState(false);
  const locked = useRef(false);
  const touchStart = useRef({ x: 0, y: 0 });
  const containerRef = useRef<HTMLDivElement>(null);
  const railRef = useRef<HTMLDivElement>(null);
  const autoAdvanceTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const scrubIndexRef = useRef(0);
  const railScrubbingRef = useRef(false);
  const railClickSuppressedRef = useRef(false);
  const userNavRef = useRef(false);
  const wheelSnapFrame = useRef<number | null>(null);
  const wheelGestureRef = useRef<{
    from: number;
    axis: "horizontal" | "vertical";
    mode: "cut" | "project";
    distance: number;
    projectChanged: boolean;
    lastInputAt: number;
    snap: {
      from: number;
      to: number;
      settled: number;
      inputProgress: number;
      displayedProgress: number;
    } | null;
  } | null>(null);

  const resetWheelGesture = useCallback(() => {
    if (wheelSnapFrame.current !== null) {
      cancelAnimationFrame(wheelSnapFrame.current);
      wheelSnapFrame.current = null;
    }
    wheelGestureRef.current = null;
    setWheelBlend(null);
  }, []);

  // Custom cursor state
  const [cursorPos, setCursorPos] = useState({ x: 0, y: 0 });
  const [cursorVisible, setCursorVisible] = useState(false);
  const [cursorOverUI, setCursorOverUI] = useState(false);
  const [railCursorY, setRailCursorY] = useState<number | null>(null);
  const [railScrubbing, setRailScrubbing] = useState(false);

  const isPhotos = mediaFilter === "photography";

  // Vertical videos mirror themselves in the blurred backdrop only where the
  // backdrop shows beside the frame; on phones the frame fills the screen.
  const [liveVerticalBackdrop, setLiveVerticalBackdrop] = useState(false);
  useEffect(() => {
    const query = window.matchMedia("(min-aspect-ratio: 10/16)");
    const update = () => setLiveVerticalBackdrop(query.matches);
    update();
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);

  // Partition projects
  const filmProjects = useMemo(
    () =>
      projects.filter(
        (p) => p.muxPlaybackId || p.videos.length > 0 || p.placeholder
      ),
    [projects]
  );
  const photoProjects = useMemo(
    () =>
      projects.filter(
        (p) => !p.muxPlaybackId && p.videos.length === 0 && !p.placeholder
      ),
    [projects]
  );
  const sectionDecks = useMemo(() => {
    const decks: Record<WorkSection, Project[]> = {
      "music-videos": [],
      commercials: [],
      "narrative-unscripted": [],
    };
    for (const p of filmProjects) decks[sectionFor(p)].push(p);
    return decks;
  }, [filmProjects]);
  const deck = sectionDecks[workSection];
  const stops = useMemo(
    () => deck.flatMap((project, projectIndex) =>
      Array.from({ length: Math.max(1, project.videos.length) }, (_, cut) => ({
        projectIndex,
        cutIndex: cut,
      }))
    ),
    [deck]
  );
  const displayedStops = wheelBlend
    ? [
        { stop: stops[wheelBlend.from], weight: 1 - wheelBlend.progress },
        { stop: stops[wheelBlend.to], weight: wheelBlend.progress },
      ]
    : [{ stop: { projectIndex: activeIndex, cutIndex }, weight: 1 }];
  const lowerVisibleProjectIndex = Math.min(
    ...displayedStops
      .filter((item) => item.stop && item.weight > 0)
      .map((item) => item.stop!.projectIndex)
  );
  const projectOpacity = (projectIndex: number) =>
    displayedStops.reduce(
      (opacity, item) => opacity + (item.stop?.projectIndex === projectIndex ? item.weight : 0),
      0
    );
  const layerOpacity = (projectIndex: number) => {
    const weight = projectOpacity(projectIndex);
    return weight > 0 && projectIndex === lowerVisibleProjectIndex ? 1 : weight;
  };
  const cutPositionFor = (projectIndex: number) => {
    const matches = displayedStops.filter((item) => item.stop?.projectIndex === projectIndex);
    const weight = matches.reduce((sum, item) => sum + item.weight, 0);
    return weight > 0
      ? matches.reduce((sum, item) => sum + item.stop!.cutIndex * item.weight, 0) / weight
      : 0;
  };
  const dotSlots = Math.max(...Object.values(sectionDecks).map((d) => d.length));
  const current = deck[activeIndex];
  const currentIsCampaign = current ? isCampaign(current) : false;
  const currentIsProtected = Boolean(
    current?.accessPassword && !unlockedProjects.includes(current.slug)
  );


  // Refs mirrored for event handlers registered once
  const activeIndexRef = useRef(activeIndex);
  activeIndexRef.current = activeIndex;
  scrubIndexRef.current = activeIndex;
  const cutIndexRef = useRef(cutIndex);
  cutIndexRef.current = cutIndex;
  const deckRef = useRef(deck);
  deckRef.current = deck;

  // A new section starts on its first project.
  useEffect(() => {
    setCutIndex(0);
    userNavRef.current = false;
  }, [workSection]);

  // Project hashes open the matching slide, including projects in Commercials.
  useEffect(() => {
    const openHash = () => {
      const hash = decodeURIComponent(window.location.hash.slice(1)).toLowerCase();
      if (hash === "about" && about) {
        setAboutOpen(true);
        setHashReady(true);
        return;
      }
      const project = projects.find((item) =>
        item.slug === hash || (hash === "apple" && item.title.toLowerCase().startsWith("apple"))
      );
      if (project) {
        resetWheelGesture();
        const section = sectionFor(project);
        const index = sectionDecks[section].findIndex((item) => item.slug === project.slug);
        if (index >= 0) {
          setFocusedProject(null);
          setWorkSection(section);
          setActiveIndex(index);
          setCutIndex(0);
        } else {
          setFocusedCutIndex(0);
          setFocusedProject(project);
        }
      }
      setHashReady(true);
    };
    openHash();
    window.addEventListener("hashchange", openHash);
    window.addEventListener("popstate", openHash);
    return () => {
      window.removeEventListener("hashchange", openHash);
      window.removeEventListener("popstate", openHash);
    };
  }, [projects, sectionDecks, resetWheelGesture, about]);

  useEffect(() => {
    if (!hashReady || wheelActive || focusedProject || !current) return;
    if (aboutOpen) {
      if (window.location.hash !== "#about") window.history.pushState(null, "", "#about");
      return;
    }
    if (!window.location.hash && activeIndex === 0 && workSection === "music-videos") return;
    const hash = current.title.toLowerCase().startsWith("apple") ? "apple" : current.slug;
    if (window.location.hash !== `#${hash}`) {
      window.history.pushState(null, "", `#${hash}`);
    }
  }, [hashReady, wheelActive, focusedProject, current, activeIndex, workSection, aboutOpen]);

  useEffect(() => {
    setPasswordInput("");
    setPasswordError(false);
    setRequestOpen(false);
  }, [current?.slug]);

  // Returning from the request form puts focus back in the password field.
  const requestWasOpen = useRef(false);
  useEffect(() => {
    if (requestWasOpen.current && !requestOpen) {
      document.getElementById("campaign-password")?.focus({ preventScroll: true });
    }
    requestWasOpen.current = requestOpen;
  }, [requestOpen]);

  useEffect(() => {
    const root = document.documentElement;
    const campaignIsActive = currentIsCampaign && !isPhotos;
    root.classList.toggle("campaign-active", campaignIsActive);

    return () => {
      root.classList.remove("campaign-active");
    };
  }, [currentIsCampaign, isPhotos]);

  // Clamp index when deck shrinks
  useEffect(() => {
    if (activeIndex >= deck.length && deck.length > 0) {
      setActiveIndex(deck.length - 1);
    }
  }, [activeIndex, deck.length]);

  // ─── Auto-advance (video-driven): called when a slide video fade-in completes ───
  const scheduleAutoAdvance = useCallback(() => {
    if (isLoading || aboutOpen) return;
    if (autoAdvanceTimer.current) clearTimeout(autoAdvanceTimer.current);
    autoAdvanceTimer.current = setTimeout(() => {
      if (locked.current) return;
      locked.current = true;
      setActiveIndex((prev) => prev + 1 < deckRef.current.length ? prev + 1 : 0);
      setCutIndex(0);
      setTimeout(() => {
        locked.current = false;
      }, SECTION_FADE_MS);
    }, AUTO_ADVANCE_DELAY);
  }, [isLoading, aboutOpen]);

  const clearAutoAdvance = useCallback(() => {
    if (autoAdvanceTimer.current) {
      clearTimeout(autoAdvanceTimer.current);
      autoAdvanceTimer.current = null;
    }
  }, []);

  // Clear video-driven timer when user navigates
  useEffect(() => {
    clearAutoAdvance();
  }, [activeIndex, clearAutoAdvance]);

  // ─── Auto-advance (timer-driven): campaigns and placeholder slides ───
  useEffect(() => {
    if (isLoading || isPhotos || focusedProject || deckFading || currentIsProtected || aboutOpen) return;
    const slide = deck[activeIndex];
    if (!slide) return;
    // Slides with a single preview video are handled by scheduleAutoAdvance
    if (slide.muxPlaybackId && !isCampaign(slide)) return;

    const campaign = isCampaign(slide);
    const delay = campaign ? CUT_ADVANCE_DELAY : STATIC_ADVANCE_DELAY;
    const timer = setTimeout(() => {
      if (locked.current || userNavRef.current) return;
      if (campaign) {
        // Campaigns loop their own cuts; vertical scroll moves between projects
        setCutIndex((cutIndex + 1) % slide.videos.length);
      } else {
        setActiveIndex((prev) =>
          prev + 1 < deckRef.current.length ? prev + 1 : 0
        );
        setCutIndex(0);
      }
    }, delay);
    return () => clearTimeout(timer);
  }, [
    deck,
    activeIndex,
    cutIndex,
    isPhotos,
    focusedProject,
    deckFading,
    currentIsProtected,
    isLoading,
    aboutOpen,
  ]);

  // ─── Navigation ───
  const advance = useCallback(
    (direction: 1 | -1) => {
      if (locked.current || isPhotos) return;
      const next = activeIndexRef.current + direction;
      if (next < 0 || next >= deckRef.current.length) return;
      locked.current = true;
      userNavRef.current = false;
      setActiveIndex(next);
      setCutIndex(0);
      setTimeout(() => {
        locked.current = false;
      }, SECTION_FADE_MS);
    },
    [isPhotos]
  );

  // Vertical navigation changes projects; horizontal navigation changes cuts.
  const step = useCallback(
    (direction: 1 | -1, axis: "vertical" | "horizontal") => {
      if (locked.current || isPhotos) return;
      resetWheelGesture();
      const slide = deckRef.current[activeIndexRef.current];
      if (axis === "horizontal" && slide && slide.videos.length > 0) {
        const next = cutIndexRef.current + direction;
        if (next >= 0 && next < slide.videos.length) {
          userNavRef.current = true;
          locked.current = true;
          setCutIndex(next);
          setTimeout(() => {
            locked.current = false;
          }, 550);
        }
        return;
      }
      advance(direction);
    },
    [advance, isPhotos, resetWheelGesture]
  );
  const selectCut = useCallback((i: number) => {
    resetWheelGesture();
    userNavRef.current = true;
    setCutIndex(i);
  }, [resetWheelGesture]);

  const goToRailIndex = useCallback((i: number) => {
    if (i < 0 || i >= deckRef.current.length) return;
    resetWheelGesture();
    if (i === scrubIndexRef.current) return;
    scrubIndexRef.current = i;
    if (autoAdvanceTimer.current) {
      clearTimeout(autoAdvanceTimer.current);
      autoAdvanceTimer.current = null;
    }
    locked.current = false;
    userNavRef.current = false;
    setActiveIndex(i);
    setCutIndex(0);
  }, [resetWheelGesture]);

  // ─── Section switching (crossfade) ───
  // The current slide stays mounted on top and fades out while the new
  // section's first slide is already showing underneath.
  const crossfadeToSection = useCallback(
    (next: WorkSection) => {
      const from = deckRef.current[activeIndexRef.current];
      clearAutoAdvance();
      resetWheelGesture();
      if (outgoingTimer.current) clearTimeout(outgoingTimer.current);
      if (from && !isPhotos) {
        const wasProtected = Boolean(from.accessPassword && !unlockedProjects.includes(from.slug));
        setOutgoing({
          project: from,
          cutIndex: cutIndexRef.current,
          active: !isLoading && !railScrubbing && !wasProtected,
          isProtected: wasProtected,
          fading: false,
        });
        requestAnimationFrame(() =>
          requestAnimationFrame(() =>
            setOutgoing((o) => (o ? { ...o, fading: true } : o))
          )
        );
      }
      setDeckFading(true);
      setWorkSection(next);
      setActiveIndex(0);
      setCutIndex(0);
      userNavRef.current = false;
      locked.current = false;
      outgoingTimer.current = setTimeout(() => {
        setOutgoing(null);
        setDeckFading(false);
      }, SECTION_FADE_MS + 60);
    },
    [clearAutoAdvance, resetWheelGesture, isPhotos, isLoading, railScrubbing, unlockedProjects]
  );

  useEffect(() => () => {
    if (outgoingTimer.current) clearTimeout(outgoingTimer.current);
  }, []);

  const switchSection = useCallback(
    (next: WorkSection) => {
      if (next === workSection || deckFading) return;
      if (sectionDecks[next].length === 0) return;
      crossfadeToSection(next);
    },
    [workSection, deckFading, sectionDecks, crossfadeToSection]
  );

  // ─── About: scroll down to the bio, back up to close ───
  const aboutOpenRef = useRef(aboutOpen);
  aboutOpenRef.current = aboutOpen;

  const closeAbout = useCallback(() => {
    const container = containerRef.current;
    if (!container || container.scrollTop <= 0) {
      setAboutOpen(false);
      return;
    }
    // The scroll listener closes About once the page is back at the top.
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    container.scrollTo({ top: 0, behavior: reduce ? "auto" : "smooth" });
  }, []);

  useEffect(() => {
    if (!aboutOpen) return;
    clearAutoAdvance();
    resetWheelGesture();
    const frame = requestAnimationFrame(() => {
      const container = containerRef.current;
      const section = aboutRef.current;
      if (!container || !section) return;
      const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      container.scrollTo({ top: section.offsetTop, behavior: reduce ? "auto" : "smooth" });
    });
    return () => cancelAnimationFrame(frame);
  }, [aboutOpen, clearAutoAdvance, resetWheelGesture]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const root = document.documentElement;
    const onScroll = () => {
      // Header and nav turn dark once the white bio covers most of the screen.
      root.classList.toggle("about-active", container.scrollTop > container.clientHeight * 0.5);
      if (container.scrollTop <= 0 && aboutOpenRef.current) setAboutOpen(false);
    };
    container.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      container.removeEventListener("scroll", onScroll);
      root.classList.remove("about-active");
    };
  }, []);

  // ─── Brand link: back to the first music video ───
  useEffect(() => {
    const goHome = () => {
      if (aboutOpenRef.current) closeAbout();
      clearAutoAdvance();
      resetWheelGesture();
      setFocusedProject(null);
      setMediaFilter("film");
      userNavRef.current = false;
      locked.current = false;
      if (workSection === "music-videos") {
        setActiveIndex(0);
        setCutIndex(0);
        return;
      }
      crossfadeToSection("music-videos");
    };
    window.addEventListener(SITE_HOME_EVENT, goHome);
    return () => window.removeEventListener(SITE_HOME_EVENT, goHome);
  }, [workSection, clearAutoAdvance, resetWheelGesture, crossfadeToSection, closeAbout]);

  // ─── Rail scrubbing ───
  const getRailIndexFromClientY = useCallback((clientY: number) => {
    const rail = railRef.current;
    const len = deckRef.current.length;
    if (!rail || len === 0) return activeIndexRef.current;

    const rect = rail.getBoundingClientRect();
    const localY = Math.min(Math.max(clientY - rect.top, 0), rect.height);
    const progress = rect.height === 0 ? 0 : localY / rect.height;
    return Math.min(len - 1, Math.max(0, Math.round(progress * (len - 1))));
  }, []);

  const handleRailPointerMove = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      e.stopPropagation();
      setRailCursorY(e.clientY);
      if (railScrubbingRef.current) {
        goToRailIndex(getRailIndexFromClientY(e.clientY));
      }
    },
    [getRailIndexFromClientY, goToRailIndex]
  );

  const handleRailPointerDown = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      e.preventDefault();
      e.stopPropagation();
      e.currentTarget.setPointerCapture(e.pointerId);
      railClickSuppressedRef.current = true;
      railScrubbingRef.current = true;
      setCursorOverUI(true);
      setRailScrubbing(true);
      setRailCursorY(e.clientY);
      goToRailIndex(getRailIndexFromClientY(e.clientY));
    },
    [getRailIndexFromClientY, goToRailIndex]
  );

  const finishRailScrub = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    e.stopPropagation();
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    locked.current = false;
    scrubIndexRef.current = activeIndexRef.current;
    railScrubbingRef.current = false;
    setRailScrubbing(false);
    // Touch and pen never send mouseleave, so drop the hover preview and dot
    // magnification as soon as the finger lifts.
    if (e.pointerType !== "mouse") {
      setRailCursorY(null);
      setCursorOverUI(false);
    }
    window.setTimeout(() => {
      railClickSuppressedRef.current = false;
    }, 0);
  }, []);

  const getDotScale = useCallback(
    (i: number) => {
      const activeBase = i === activeIndex ? 1.35 : 1;
      const rail = railRef.current;
      if (railCursorY === null || !rail) return activeBase;

      const rect = rail.getBoundingClientRect();
      const centerY =
        rect.top +
        DOT_HIT_SIZE / 2 +
        i * ((rect.height - DOT_HIT_SIZE) / Math.max(1, deck.length - 1));
      const distance = Math.abs(railCursorY - centerY);
      const influence = Math.max(0, 1 - distance / DOT_MAGNET_RADIUS);

      return activeBase + influence * 1.25;
    },
    [activeIndex, deck.length, railCursorY]
  );

  // ─── Vertical changes projects; horizontal scrubs cuts on portrait campaigns ───
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

    const nextStopIndex = (fromIndex: number, direction: number, mode: "cut" | "project") => {
      const from = stops[fromIndex];
      if (!from || !direction) return fromIndex;
      return mode === "cut"
        ? stops.findIndex((stop) => stop.projectIndex === from.projectIndex && stop.cutIndex === from.cutIndex + direction)
        : stops.findIndex((stop) => stop.projectIndex === from.projectIndex + direction && stop.cutIndex === 0);
    };

    const onWheel = (e: WheelEvent) => {
      if (aboutOpen || mediaFilter === "photography" || focusedProject || deckFading || stops.length < 2) return;
      if (!container.contains(e.target as Node)) return;
      e.preventDefault();
      if (!e.deltaX && !e.deltaY) return;
      // Trackpads can emit a little horizontal noise at the start of a vertical
      // gesture. Prefer vertical input, and let it take over a horizontal start.
      const wantsVertical = e.deltaY !== 0 &&
        Math.abs(e.deltaY) >= Math.abs(e.deltaX) * 0.6;
      const axis = wantsVertical ? "vertical" : "horizontal";
      const now = performance.now();
      if (wheelGestureRef.current && now - wheelGestureRef.current.lastInputAt > SCROLL_SNAP_MS) {
        resetWheelGesture();
      }
      if (wheelGestureRef.current?.axis === "vertical" && axis === "horizontal") return;
      if (!wheelGestureRef.current || (axis === "vertical" && wheelGestureRef.current.axis === "horizontal")) {
        const from = stops.findIndex((stop) =>
          stop.projectIndex === activeIndexRef.current && stop.cutIndex === cutIndexRef.current
        );
        if (from < 0) return;
        if (wheelGestureRef.current) resetWheelGesture();
        wheelGestureRef.current = {
          from,
          axis,
          mode: axis === "horizontal" && isCampaign(deck[stops[from].projectIndex]) ? "cut" : "project",
          distance: 0,
          projectChanged: false,
          lastInputAt: now,
          snap: null,
        };
      }
      const gesture = wheelGestureRef.current;
      const delta = gesture.axis === "horizontal" ? e.deltaX : e.deltaY;
      if (!delta) return;
      const rawPixels = e.deltaMode === 1 ? delta * 40 : e.deltaMode === 2 ? delta * window.innerHeight : delta;
      const pixels = Math.max(-SCROLL_PIXELS_PER_STOP, Math.min(SCROLL_PIXELS_PER_STOP, rawPixels));
      gesture.lastInputAt = now;
      if (gesture.snap && wheelSnapFrame.current === null &&
        Math.abs(pixels) > SCROLL_DIRECTION_NOISE_PX && pixels * gesture.distance < 0) {
        gesture.from = gesture.snap.settled;
        gesture.distance = 0;
        gesture.projectChanged = false;
        gesture.snap = null;
      }
      gesture.distance += pixels;
      // Carry extra distance into the next stop instead of absorbing it while
      // a poster waits for its video preview.
      while (Math.abs(gesture.distance) >= SCROLL_PIXELS_PER_STOP) {
        const direction = Math.sign(gesture.distance);
        const next = nextStopIndex(gesture.from, direction, gesture.mode);
        if (next < 0) {
          gesture.distance = 0;
          break;
        }
        if (stops[next].projectIndex !== stops[gesture.from].projectIndex) {
          gesture.projectChanged = true;
        }
        gesture.from = next;
        gesture.distance -= direction * SCROLL_PIXELS_PER_STOP;
      }
      const from = gesture.from;
      const target = nextStopIndex(from, Math.sign(gesture.distance), gesture.mode);
      if (target < 0) gesture.distance = 0;
      const to = target >= 0 ? target : from;
      const distance = Math.abs(gesture.distance);
      const progress = distance / SCROLL_PIXELS_PER_STOP;
      const previousSnap = gesture.snap;
      const samePair = previousSnap?.from === from && previousSnap.to === to;
      const commitDistance = SCROLL_PIXELS_PER_STOP * (gesture.mode === "cut" ? CUT_SCROLL_COMMIT_FRACTION : 0.5);
      const nearThreshold = Math.abs(distance - commitDistance) <= SCROLL_DIRECTION_NOISE_PX;
      const destination = distance >= commitDistance ? to : from;
      const settled = samePair && nearThreshold && Math.abs(pixels) <= SCROLL_DIRECTION_NOISE_PX
        ? previousSnap.settled
        : destination;
      if (previousSnap?.settled === settled) {
        // Momentum can nudge a running snap without restarting its easing.
        if (samePair) previousSnap.inputProgress = progress;
        if (samePair || wheelSnapFrame.current === null) return;
      }

      clearAutoAdvance();
      userNavRef.current = true;
      locked.current = false;
      const nearestIndex = progress >= 0.5 ? to : from;
      const nearest = stops[gesture.mode === "project" ? settled : nearestIndex];
      setActiveIndex(nearest.projectIndex);
      setCutIndex(nearest.cutIndex);

      const stop = stops[settled];
      const snapProgress = settled === from ? 0 : 1;
      const startProgress = samePair ? previousSnap.displayedProgress : progress;
      const snap = { from, to, settled, inputProgress: progress, displayedProgress: startProgress };
      gesture.snap = snap;
      if (wheelSnapFrame.current !== null) cancelAnimationFrame(wheelSnapFrame.current);

      const finishSnap = () => {
        if (gesture.projectChanged || stop.projectIndex !== stops[from].projectIndex) {
          userNavRef.current = false;
        }
        setActiveIndex(stop.projectIndex);
        setCutIndex(stop.cutIndex);
        // Retain the input distance so a slow gesture can keep moving across stops.
        wheelSnapFrame.current = null;
        setWheelBlend(null);
      };

      const showProgress = (value: number) => {
        snap.displayedProgress = value;
        setWheelBlend({ from, to, progress: value });
      };

      if (reducedMotion.matches || startProgress === snapProgress) {
        showProgress(snapProgress);
        wheelSnapFrame.current = requestAnimationFrame(finishSnap);
        return;
      }

      const startOffset = startProgress - progress;
      const animateSnap = (frameTime: number) => {
        const elapsed = Math.max(0, Math.min((frameTime - now) / SCROLL_SNAP_MS, 1));
        const eased = elapsed * elapsed * (3 - 2 * elapsed);
        const input = Math.max(0, Math.min(snap.inputProgress + startOffset, 1));
        showProgress(input + (snapProgress - input) * eased);
        wheelSnapFrame.current = requestAnimationFrame(elapsed === 1 ? finishSnap : animateSnap);
      };
      showProgress(startProgress);
      wheelSnapFrame.current = requestAnimationFrame(animateSnap);
    };

    window.addEventListener("wheel", onWheel, { capture: true, passive: false });
    return () => {
      window.removeEventListener("wheel", onWheel, true);
      resetWheelGesture();
    };
  }, [aboutOpen, mediaFilter, focusedProject, deckFading, stops, deck, clearAutoAdvance, resetWheelGesture]);

  // ─── Touch: match the wheel's project/cut axes ───
  const onTouchStart = (e: React.TouchEvent) => {
    touchStart.current = {
      x: e.touches[0].clientX,
      y: e.touches[0].clientY,
    };
  };

  const onTouchEnd = (e: React.TouchEvent) => {
    if (isLoading || isPhotos || aboutOpen) return;
    const deltaX = touchStart.current.x - e.changedTouches[0].clientX;
    const deltaY = touchStart.current.y - e.changedTouches[0].clientY;
    const axis = Math.abs(deltaX) > Math.abs(deltaY) ? "horizontal" : "vertical";
    const delta = axis === "horizontal" ? deltaX : deltaY;
    if (Math.abs(delta) > 50) {
      step(delta > 0 ? 1 : -1, axis);
    }
  };

  // ─── Keyboard ───
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (isLoading || isPhotos || focusedProject || aboutOpen || e.target instanceof HTMLInputElement) return;
      if (e.key === "ArrowDown" || e.key === "ArrowRight") {
        e.preventDefault();
        step(1, e.key === "ArrowRight" ? "horizontal" : "vertical");
      }
      if (e.key === "ArrowUp" || e.key === "ArrowLeft") {
        e.preventDefault();
        step(-1, e.key === "ArrowLeft" ? "horizontal" : "vertical");
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [step, isLoading, isPhotos, focusedProject, aboutOpen]);

  // ─── Custom cursor tracking ───
  const onMouseMove = (e: React.MouseEvent) => {
    setCursorPos({ x: e.clientX, y: e.clientY });
  };

  const onMouseEnter = () => setCursorVisible(true);
  const onMouseLeave = () => setCursorVisible(false);

  const handleSlideClick = () => {
    if (isPhotos) return;
    if (current) {
      // Render the modal inside the click so its video can start with sound
      // (Safari blocks unmuted playback that starts after the gesture).
      flushSync(() => {
        setFocusedCutIndex(0);
        setFocusedProject(current);
      });
    }
  };

  const handleCampaignUnlock = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!current?.accessPassword) return;

    if (passwordInput === current.accessPassword) {
      setUnlockedProjects((projects) =>
        projects.includes(current.slug) ? projects : [...projects, current.slug]
      );
      setPasswordInput("");
      setPasswordError(false);
      return;
    }

    setPasswordError(true);
  };

  const getThumbnail = (project: Project): string | null => {
    return project.images[0]?.src || getMuxThumbnail(project.muxPlaybackId);
  };

  // Small still shown beside whichever rail dot the cursor is nearest.
  const getRailPreviewSrc = (project: Project): string | null => {
    const video = project.videos[0];
    return (
      project.images[0]?.src ||
      getMuxThumbnail(project.muxPlaybackId, 320) ||
      (video ? video.poster || getMuxThumbnail(video.playbackId, 320) : null)
    );
  };
  const railPreview = (() => {
    const rail = railRef.current;
    if (railCursorY === null || aboutOpen || !rail || deck.length === 0) return null;
    const rect = rail.getBoundingClientRect();
    const slot = rect.height / deck.length;
    if (slot === 0) return null;
    const index = Math.min(
      deck.length - 1,
      Math.max(0, Math.floor((railCursorY - rect.top) / slot))
    );
    return { index, top: slot * index + slot / 2 };
  })();
  const railPreviewProject = railPreview ? deck[railPreview.index] : undefined;
  const hoverPreviewSrc = railPreviewProject ? getRailPreviewSrc(railPreviewProject) : null;
  const railPreviewVisible = Boolean(hoverPreviewSrc);
  // Hold the last still and position while it fades out, so leaving the rail
  // is a fade in place rather than a slide back to the top.
  const railPreviewLastRef = useRef<{ src: string | null; top: number }>({ src: null, top: 0 });
  const railPreviewWasVisibleRef = useRef(false);
  if (railPreviewVisible && railPreview) {
    railPreviewLastRef.current = { src: hoverPreviewSrc, top: railPreview.top };
  }
  const railPreviewSrc = railPreviewLastRef.current.src;
  const railPreviewTop = railPreviewLastRef.current.top;
  // Only glide between dots while already showing; appearing starts in place.
  const railPreviewGlide = railPreviewVisible && railPreviewWasVisibleRef.current;
  useEffect(() => {
    railPreviewWasVisibleRef.current = railPreviewVisible;
  });

  // Preload upcoming slide thumbnails
  useEffect(() => {
    if (isPhotos) return;

    const urls = [deck[activeIndex + 1], deck[activeIndex + 2]]
      .map((project) => (project ? getThumbnail(project) : null))
      .filter((src): src is string => Boolean(src));

    const preloads = urls.map((src) => {
      const img = new window.Image();
      img.src = src;
      return img;
    });

    return () => {
      preloads.forEach((img) => {
        img.onload = null;
        img.onerror = null;
      });
    };
  }, [activeIndex, deck, isPhotos]);

  const loaderSrcs = useMemo(() => {
    const ordered = focusedProject
      ? [focusedProject, ...deck]
      : [...deck.slice(activeIndex), ...deck.slice(0, activeIndex)];
    const images: LoadingImage[] = [];
    const seen = new Set<string>();
    const add = (src: string | null | undefined, sizes: string) => {
      if (!src || seen.has(src)) return;
      seen.add(src);
      images.push({ src, sizes });
    };
    for (const project of ordered) {
      if (project.videos.length > 0) {
        project.videos.forEach((video) =>
          add(video.poster || getMuxThumbnail(video.playbackId, 720), "56.25vh")
        );
      } else if (project === focusedProject && !project.muxPlaybackId) {
        project.images.forEach((image) => add(image.src, "100vw"));
      } else {
        add(project.images[0]?.src || getMuxThumbnail(project.muxPlaybackId), "100vw");
      }
      if (images.length >= 4) break;
    }
    return images.slice(0, 4);
  }, [activeIndex, deck, focusedProject]);

  const renderSlide = (
    project: Project,
    opts: {
      opacity: number;
      zIndex: number;
      transition: string;
      interactive: boolean;
      rackActive: boolean;
      cutPosition: number;
      showVideo: boolean;
      priority: boolean;
      onPlaybackStarted: () => void;
    }
  ) => {
    if (isCampaign(project)) {
      return (
        <div
          key={project.slug}
          className="absolute inset-0"
          style={{
            opacity: opts.opacity,
            transition: opts.transition,
            zIndex: opts.zIndex,
            pointerEvents: opts.interactive ? "auto" : "none",
          }}
        >
          <CampaignRack
            project={project}
            cutIndex={Math.round(opts.cutPosition)}
            cutPosition={opts.cutPosition}
            isActive={opts.rackActive}
            onCutSelect={selectCut}
            onActiveCutClick={() => {
              if (currentIsProtected) return;
              flushSync(() => {
                setFocusedCutIndex(cutIndex);
                setFocusedProject(project);
              });
            }}
            onUIHover={setCursorOverUI}
          />
        </div>
      );
    }

    const thumb = getThumbnail(project);
    if (!thumb && !project.placeholder) return null;
    const vertical = project.aspect === "9x16";
    const media = (
      <>
        {thumb ? (
          <ProgressiveImage
            src={thumb}
            alt={project.title}
            fill
            className="object-cover"
            sizes={vertical ? "56.25vh" : "100vw"}
            priority={opts.priority}
            revealClassName="duration-scene ease-site"
          />
        ) : (
          <PlaceholderFrame
            label={vertical ? "9:16 · placeholder" : "16:9 · placeholder"}
            sublabel="Add a Mux playback ID to replace"
            hueSeed={project.slug.length}
          />
        )}
        {opts.showVideo && (
          <SlideVideoPreview
            playbackId={project.muxPlaybackId!}
            startTime={AUTOPLAY_START_SECONDS}
            onPlaybackStarted={opts.onPlaybackStarted}
          />
        )}
      </>
    );
    return (
      <div
        key={project.slug}
        className={`absolute inset-0 ${vertical ? "overflow-hidden bg-black" : ""}`}
        style={{ opacity: opts.opacity, transition: opts.transition, zIndex: opts.zIndex }}
      >
        {vertical ? (
          <>
            <div className="vertical-backdrop" aria-hidden="true">
              {thumb && (
                <ProgressiveImage
                  src={thumb}
                  alt=""
                  fill
                  className="object-cover"
                  sizes="50vw"
                  revealClassName="duration-scene ease-site"
                />
              )}
              {opts.showVideo && liveVerticalBackdrop && (
                <SlideVideoPreview
                  playbackId={project.muxPlaybackId!}
                  startTime={AUTOPLAY_START_SECONDS}
                />
              )}
            </div>
            <div className="vertical-frame">{media}</div>
          </>
        ) : (
          media
        )}
        <div className="project-scrim pointer-events-none absolute inset-0 bg-gradient-to-t from-black/60 via-transparent to-black/30" />
      </div>
    );
  };

  // Pill link under a project title; opens off-site without opening the player.
  const externalLink = (href: string, label: string, campaign: boolean, glyph: ReactNode) => (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className={`project-link pointer-events-auto inline-flex items-center gap-2 rounded-full border px-3 py-1.5 text-xs tracking-normal transition-[color,border-color,background-color] duration-control ${
        campaign ? "campaign-chrome-muted" : "text-white/75 hover:text-white"
      }`}
      onClick={(e) => e.stopPropagation()}
      onMouseEnter={() => setCursorOverUI(true)}
      onMouseLeave={() => setCursorOverUI(false)}
      onTouchStart={(e) => e.stopPropagation()}
      onTouchEnd={(e) => e.stopPropagation()}
    >
      <svg aria-hidden="true" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.8">
        {glyph}
      </svg>
      {label}
      <span className="sr-only">(opens in a new tab)</span>
    </a>
  );

  const renderCaption = (
    project: Project,
    opts: { opacity: number; raised: boolean }
  ) => {
    const campaign = isCampaign(project);
    const projectRole = roleOf(project);
    return (
      <div
        key={`caption-${project.slug}`}
        className={`project-caption pointer-events-none absolute ${opts.raised ? "z-30" : "z-20"}`}
        style={{
          opacity: opts.opacity,
          transition: `opacity ${SECTION_FADE_MS}ms var(--motion-ease)`,
        }}
      >
        <h1
          className={`project-title font-normal tracking-normal ${
            campaign ? "campaign-chrome-primary" : "text-white/90"
          }`}
          style={{
            textShadow: campaign
              ? "var(--campaign-text-shadow)"
              : "0 1px 30px rgba(0,0,0,0.4)",
          }}
        >
          <ClientTitle title={project.title} />
        </h1>
        <div
          className={`project-meta mt-[2.5px] flex items-center gap-3 tracking-normal ${
            campaign ? "campaign-chrome-muted" : "text-white/50"
          }`}
        >
          {projectRole && <span>{formatRole(projectRole)}</span>}
          {projectRole && project.year && <span className="opacity-40">·</span>}
          {project.year && <span>{project.year}</span>}
        </div>
        {(project.instagramUrl || project.youtubeUrl) && (
          <div className="mt-4 flex flex-wrap gap-2">
            {project.instagramUrl && externalLink(project.instagramUrl, "Visit on Instagram", campaign, (
              <>
                <rect x="3" y="3" width="18" height="18" rx="5" />
                <circle cx="12" cy="12" r="4" />
                <circle cx="17.3" cy="6.7" r="0.6" fill="currentColor" stroke="none" />
              </>
            ))}
            {project.youtubeUrl && externalLink(project.youtubeUrl, "Watch on YouTube", campaign, (
              <>
                <rect x="2.5" y="5" width="19" height="14" rx="4" />
                <path d="M10 9.2v5.6l4.8-2.8z" fill="currentColor" stroke="none" />
              </>
            ))}
          </div>
        )}
      </div>
    );
  };

  const roleOf = (project: Project) =>
    project.description?.replace(/<[^>]*>/g, "").trim().split("\n")[0] || "";
  const showPlayCursor =
    !isPhotos &&
    !currentIsProtected &&
    cursorVisible &&
    !cursorOverUI &&
    !aboutOpen &&
    !!current;

  const chromeTheme = currentIsCampaign || aboutOpen;
  const sectionTab = (key: WorkSection, label: string) => {
    const active = !aboutOpen && workSection === key;
    const empty = sectionDecks[key].length === 0;
    return (
      <button
        key={key}
        type="button"
        onClick={() => {
          if (aboutOpen) closeAbout();
          switchSection(key);
        }}
        disabled={empty}
        className={`flex items-baseline gap-2 text-sm tracking-normal transition-[opacity,color,border-color,transform] duration-control ${
          active
            ? chromeTheme
              ? "campaign-chrome-primary"
              : "text-white"
            : empty
              ? chromeTheme
                ? "campaign-chrome-inactive cursor-default opacity-55"
                : "cursor-default text-white/20"
              : chromeTheme
                ? "campaign-chrome-inactive cursor-pointer"
                : "cursor-pointer text-white/35 hover:text-white/70"
        }`}
      >
        <span>{label}</span>
        {empty && (
          <span className="text-[10px] uppercase tracking-label opacity-45">
            soon
          </span>
        )}
      </button>
    );
  };

  const aboutTab = about && (
    <button
      type="button"
      onClick={() => (aboutOpen ? closeAbout() : setAboutOpen(true))}
      aria-current={aboutOpen ? "page" : undefined}
      className={`flex items-baseline gap-2 text-sm tracking-normal transition-[opacity,color,border-color,transform] duration-control ${
        aboutOpen
          ? "campaign-chrome-primary"
          : currentIsCampaign
            ? "campaign-chrome-inactive cursor-pointer"
            : "cursor-pointer text-white/35 hover:text-white/70"
      }`}
    >
      About
    </button>
  );

  return (
    <>
      <LoadingScreen
        imageSrcs={loaderSrcs}
        ready={hashReady}
        onComplete={finishLoading}
      />
      <div
        ref={containerRef}
        className={`fixed inset-0 w-full select-none ${
          isPhotos || aboutOpen
            ? "cursor-default overflow-y-auto overflow-x-hidden overscroll-x-none"
            : `overflow-hidden ${showPlayCursor ? "cursor-none" : "cursor-default"}`
        }`}
        style={{ height: "100dvh" }}
        onTouchStart={onTouchStart}
        onTouchEnd={onTouchEnd}
        onMouseMove={onMouseMove}
        onMouseEnter={onMouseEnter}
        onMouseLeave={onMouseLeave}
      >
        {/* Custom play cursor — only over slides that open the focus view */}
        {showPlayCursor && (
          <div
            className="pointer-events-none fixed z-50"
            style={{
              left: cursorPos.x,
              top: cursorPos.y,
              transform: "translate(-50%, -50%)",
            }}
          >
            <div className="flex h-16 w-16 items-center justify-center rounded-full bg-black/20 backdrop-blur-sm">
              <svg width="18" height="20" viewBox="0 0 18 20" fill="none" className="ml-0.5">
                <path d="M0 0L18 10L0 20V0Z" fill="white" fillOpacity="0.9" />
              </svg>
            </div>
          </div>
        )}

        {/* Background slides — always rendered, shrinks when photos open */}
        <div
          className="relative w-full"
          style={{
            height: isPhotos ? "0" : "100dvh",
            transition: "height var(--motion-scene) var(--motion-ease)",
          }}
        >
          {[
            ...deck.map((project, i) => {
              const isActive = i === activeIndex;
              const isNearby = projectOpacity(i) > 0 || Math.abs(i - activeIndex) <= 1;
              if (!isNearby || project.slug === outgoing?.project.slug) return null;
              return renderSlide(project, {
                opacity: layerOpacity(i),
                zIndex: i > lowerVisibleProjectIndex ? 2 : 1,
                transition: wheelActive ? "none" : "opacity var(--motion-scene) var(--motion-ease)",
                interactive: isActive && !wheelActive,
                rackActive:
                  isActive &&
                  !isLoading &&
                  !wheelActive &&
                  !isPhotos &&
                  !railScrubbing &&
                  !currentIsProtected,
                cutPosition: cutPositionFor(i),
                showVideo: Boolean(
                  AUTOPLAY_PREVIEW &&
                    isActive &&
                    !isLoading &&
                    !wheelActive &&
                    project.muxPlaybackId &&
                    !isPhotos &&
                    !railScrubbing
                ),
                priority: i <= 1,
                onPlaybackStarted: scheduleAutoAdvance,
              });
            }),
            // The slide being left behind stays mounted (video still playing)
            // and fades out over the incoming section.
            outgoing &&
              renderSlide(outgoing.project, {
                opacity: outgoing.fading ? 0 : 1,
                zIndex: 3,
                transition: `opacity ${SECTION_FADE_MS}ms var(--motion-ease)`,
                interactive: false,
                rackActive: outgoing.active,
                cutPosition: outgoing.cutIndex,
                showVideo: outgoing.active && Boolean(outgoing.project.muxPlaybackId),
                priority: true,
                onPlaybackStarted: noop,
              }),
          ]}

          {/* Blur from a private campaign that is being crossfaded away */}
          {outgoing?.isProtected && (
            <div
              className="pointer-events-none absolute inset-0 z-[25] bg-black/20 backdrop-blur-[34px] backdrop-saturate-50"
              style={{
                opacity: outgoing.fading ? 0 : 1,
                transition: `opacity ${SECTION_FADE_MS}ms var(--motion-ease)`,
              }}
            />
          )}

          {!isPhotos && (
            <div
              className="campaign-mobile-scrim project-scrim pointer-events-none absolute inset-0 z-10 bg-gradient-to-t from-black/60 via-transparent to-black/30"
              style={{
                opacity: currentIsCampaign ? 1 : 0,
                transition: `opacity ${SECTION_FADE_MS}ms var(--motion-ease)`,
              }}
            />
          )}

          {!isPhotos && current && currentIsProtected && (
            <div
              className="absolute inset-0 z-[25] flex cursor-default items-center justify-center bg-black/20 px-6 backdrop-blur-[34px] backdrop-saturate-50"
              onClick={(event) => event.stopPropagation()}
              onMouseEnter={() => setCursorOverUI(true)}
              onMouseLeave={() => setCursorOverUI(false)}
              role="dialog"
              aria-modal="true"
              aria-labelledby="campaign-password-title"
            >
              <div className="w-full max-w-sm text-center text-white">
              <h2
                id="campaign-password-title"
                className="text-sm font-normal tracking-normal text-white/55"
              >
                Private campaign
              </h2>
              <div className="access-panels mt-6">
              <form
                className="access-panel"
                data-hidden={requestOpen}
                inert={requestOpen}
                onSubmit={handleCampaignUnlock}
              >
                <div className="campaign-password-controls mx-auto flex items-center border-b border-white/55 focus-within:border-white">
                  <label className="sr-only" htmlFor="campaign-password">
                    Password for {current.title}
                  </label>
                  <input
                    id="campaign-password"
                    type="password"
                    value={passwordInput}
                    onChange={(event) => {
                      setPasswordInput(event.target.value);
                      if (passwordError) setPasswordError(false);
                    }}
                    autoComplete="current-password"
                    placeholder="Password"
                    aria-describedby="campaign-password-status"
                    aria-invalid={passwordError || undefined}
                    className="min-h-11 min-w-0 flex-1 bg-transparent py-2 text-base font-normal tracking-normal text-white outline-none placeholder:text-white/40 md:text-sm"
                  />
                  <button
                    type="submit"
                    className="group grid min-h-11 min-w-11 shrink-0 place-items-center text-white/75 transition-colors hover:text-white focus-visible:outline focus-visible:outline-1 focus-visible:outline-offset-4 focus-visible:outline-white"
                    aria-label="Unlock campaign"
                  >
                    <span
                      aria-hidden="true"
                      className="block text-[18px] font-normal leading-none transition-transform duration-control group-hover:translate-x-0.5"
                    >
                      →
                    </span>
                  </button>
                </div>
                <p
                  id="campaign-password-status"
                  className="mt-3 min-h-5 text-sm leading-5 tracking-normal text-white/70"
                  role="status"
                  aria-live="polite"
                >
                  {passwordError && "Password not recognized"}
                </p>
              </form>
              <RequestAccess key={current.slug} slug={current.slug} open={requestOpen} />
              </div>
              <button
                type="button"
                onClick={() => setRequestOpen((open) => !open)}
                className="mt-2 min-h-11 cursor-pointer text-sm tracking-normal text-white/55 transition-colors hover:text-white focus-visible:outline focus-visible:outline-1 focus-visible:outline-offset-4 focus-visible:outline-white"
              >
                <span key={String(requestOpen)} className="access-toggle-label">
                  {requestOpen ? "Have a password?" : "Request access"}
                </span>
              </button>
              </div>
            </div>
          )}

          {/* Click layer — opens focus view (campaigns handle clicks in the rack) */}
          {!isPhotos && current && !currentIsCampaign && (
            <div
              className="absolute inset-0 z-10 cursor-none"
              onClick={handleSlideClick}
            />
          )}

          {/* Title + meta — the outgoing caption crossfades with the incoming one */}
          {!isPhotos && [
            current &&
              renderCaption(current, {
                opacity: outgoing ? (outgoing.fading ? 1 : 0) : 1,
                raised: currentIsProtected,
              }),
            outgoing &&
              outgoing.project.slug !== current?.slug &&
              renderCaption(outgoing.project, {
                opacity: outgoing.fading ? 0 : 1,
                raised: outgoing.isProtected,
              }),
          ]}

          {/* Dot navigation rail */}
          {!isPhotos && (
            <aside className="project-navigation">
              <nav aria-label="Work category" className="flex flex-col items-center gap-2 pb-4" onMouseEnter={() => setCursorOverUI(true)} onMouseLeave={() => setCursorOverUI(false)} onTouchStart={(e) => e.stopPropagation()} onTouchEnd={(e) => e.stopPropagation()}>
                {sectionTab("music-videos", "Music videos")}
                {sectionTab("commercials", "Commercials")}
                {sectionTab("narrative-unscripted", "Narrative & Unscripted")}
                {aboutTab}
              </nav>
            <div
              ref={railRef}
              className="project-dot-rail relative flex touch-none flex-col items-center"
              style={{
                cursor: railScrubbing ? "grabbing" : "grab",
              }}
              onMouseEnter={() => setCursorOverUI(true)}
              onMouseLeave={() => {
                setCursorOverUI(false);
                if (!railScrubbing) setRailCursorY(null);
              }}
              onPointerDown={handleRailPointerDown}
              onPointerMove={handleRailPointerMove}
              onPointerUp={finishRailScrub}
              onPointerCancel={finishRailScrub}
              onTouchStart={(e) => {
                e.preventDefault();
                e.stopPropagation();
              }}
              onTouchMove={(e) => {
                e.preventDefault();
                e.stopPropagation();
              }}
              onTouchEnd={(e) => {
                e.preventDefault();
                e.stopPropagation();
              }}
            >
              {/* A fixed set of slots: dots beyond the current deck collapse,
                  so the rail glides to its new length when sections switch. */}
              {Array.from({ length: dotSlots }, (_, i) => {
                const project = deck[i];
                const present = Boolean(project) && !aboutOpen;
                return (
                  <button
                    key={i}
                    onClick={(e) => {
                      e.stopPropagation();
                      if (railClickSuppressedRef.current || !present) return;
                      goToRailIndex(i);
                    }}
                    disabled={!present}
                    aria-hidden={!present || undefined}
                    tabIndex={present ? undefined : -1}
                    className="grid shrink-0 place-items-center overflow-hidden"
                    style={{
                      width: DOT_HIT_SIZE,
                      height: present
                        ? `min(${DOT_HIT_SIZE}px, calc(var(--rail-max-height) / ${Math.max(1, deck.length)}))`
                        : 0,
                      opacity: present ? 1 : 0,
                      pointerEvents: present ? undefined : "none",
                      transition: `height ${SECTION_FADE_MS}ms var(--motion-ease), opacity ${SECTION_FADE_MS}ms var(--motion-ease)`,
                    }}
                    aria-label={
                      project
                        ? `Go to project ${i + 1}${isCampaign(project) ? ` (campaign, ${project.videos.length} cuts)` : ""}`
                        : undefined
                    }
                  >
                    <span
                      className="block rounded-full ease-site"
                      style={{
                        width: i === activeIndex ? 7 : 5,
                        height: i === activeIndex ? 7 : 5,
                        background: i === activeIndex ? "var(--campaign-dot-active)" : "var(--campaign-dot-idle)",
                        opacity: i === activeIndex ? 1 : 0.82,
                        transform: `scale(${getDotScale(i)})`,
                        transformOrigin: "center",
                        transition: `background-color ${SECTION_FADE_MS}ms var(--motion-ease), opacity var(--motion-control), transform var(--motion-control), width var(--motion-control), height var(--motion-control)`,
                      }}
                    />
                  </button>
                );
              })}
              {/* Hover preview: the slide's still, pinned beside the nearest dot */}
              <div
                aria-hidden
                className="pointer-events-none absolute overflow-hidden rounded-[3px] bg-black/40 shadow-[0_6px_24px_rgba(0,0,0,0.35)]"
                style={{
                  right: "calc(100% + 10px)",
                  top: railPreviewTop,
                  width: 220,
                  aspectRatio: "16 / 9",
                  opacity: railPreviewVisible ? 1 : 0,
                  transform: "translateY(-50%)",
                  transition: `opacity var(--motion-control)${
                    railPreviewGlide ? ", top 140ms var(--motion-ease)" : ""
                  }`,
                }}
              >
                {railPreviewSrc && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    key={railPreviewSrc}
                    src={railPreviewSrc}
                    alt=""
                    className="h-full w-full object-cover"
                    draggable={false}
                  />
                )}
              </div>
            </div>
            </aside>
          )}
        </div>

        {/* Photo drawer — slides up when photography selected */}
        <div
          className="w-full bg-[var(--color-bg)] transition-[opacity,color,border-color,transform] duration-scene ease-site"
          style={{
            minHeight: isPhotos ? "100vh" : "0",
            opacity: isPhotos ? 1 : 0,
          }}
        >
          {isPhotos && (
            <div style={{ paddingTop: 100 }}>
              <PhotoDrawer projects={photoProjects} />
            </div>
          )}
        </div>

        {about && !isPhotos && <AboutSection about={about} sectionRef={aboutRef} />}

        {/* Bottom bar — section nav (left) + index (right) */}
        <div
          className="section-bar fixed bottom-0 left-0 right-0 z-30 flex items-end justify-between"
          onClick={(e) => e.stopPropagation()}
          onMouseEnter={() => setCursorOverUI(true)}
          onMouseLeave={() => setCursorOverUI(false)}
          style={{
            cursor: "default",
            background: isPhotos
              ? "linear-gradient(to top, var(--color-bg) 60%, transparent)"
              : undefined,
          }}
        >
          <div className="flex items-end gap-8">
            {SHOW_PHOTO_SECTION && (
              <nav className="flex gap-7">
                {(["film", "photography"] as const).map((f) => (
                  <button
                    key={f}
                    onClick={() => setMediaFilter(f)}
                    className={`
                    cursor-pointer border-b pb-0.5 text-sm uppercase tracking-label transition-[opacity,color,border-color,transform] duration-control
                    ${
                      mediaFilter === f
                        ? `${isPhotos ? "text-[var(--color-text)]" : "text-white"} ${isPhotos ? "border-[var(--color-text)]" : "border-white"}`
                        : `${isPhotos ? "text-[var(--color-text-muted)]" : "text-white/35"} border-transparent ${isPhotos ? "hover:text-[var(--color-text)]" : "hover:text-white/60"}`
                    }
                  `}
                  >
                    {f}
                  </button>
                ))}
              </nav>
            )}

          </div>

        </div>

        {/* Focus View Modal — client-side */}
        {focusedProject && (
          <FocusViewModal
            project={focusedProject}
            cutIndex={focusedCutIndex}
            onClose={() => setFocusedProject(null)}
          />
        )}
      </div>
    </>
  );
}
