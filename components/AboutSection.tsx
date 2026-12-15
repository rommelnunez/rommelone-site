"use client";

import Image from "next/image";
import { useCallback, useEffect, useRef, useState } from "react";
import type { AboutContent } from "@/lib/about";

interface AboutSectionProps {
  about: AboutContent;
  sectionRef: React.Ref<HTMLElement>;
}

// Caption lines are our own markdown from _data/about.md, rendered on the server.
function Caption({ lines, className }: { lines: string[]; className: string }) {
  if (lines.length === 0) return null;
  return (
    <figcaption className={className}>
      {lines.map((line, i) => (
        <span key={i} dangerouslySetInnerHTML={{ __html: line }} />
      ))}
    </figcaption>
  );
}

export default function AboutSection({ about, sectionRef }: AboutSectionProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const [lightboxVisible, setLightboxVisible] = useState(false);

  const openLightbox = () => setLightboxOpen(true);

  // Fade out, then take the dialog down.
  const closeLightbox = useCallback(() => {
    setLightboxVisible(false);
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    window.setTimeout(() => {
      dialogRef.current?.close();
      setLightboxOpen(false);
    }, reduce ? 0 : 300);
  }, []);

  useEffect(() => {
    if (!lightboxOpen) return;
    const dialog = dialogRef.current;
    if (!dialog) return;
    dialog.showModal();
    const frame = requestAnimationFrame(() => setLightboxVisible(true));
    return () => cancelAnimationFrame(frame);
  }, [lightboxOpen]);

  return (
    <section
      ref={sectionRef}
      id="about"
      aria-labelledby="about-heading"
      className="about-section select-text"
    >
      <h2 id="about-heading" className="about-heading font-normal tracking-normal">
        {about.heading}
      </h2>
      {/* Our own markdown from _data/about.md, rendered on the server. */}
      <div className="about-text" dangerouslySetInnerHTML={{ __html: about.html }} />
      {about.image && (
        <figure className="about-photo">
          <button
            type="button"
            className="about-photo-button"
            onClick={openLightbox}
            aria-label={`View larger: ${about.imageAlt || "portrait"}`}
          >
            <Image
              src={about.image}
              alt={about.imageAlt}
              width={1920}
              height={1920}
              sizes="(max-width: 768px) 100vw, (max-width: 1100px) 50vw, 20vw"
              className="h-auto w-full"
            />
          </button>
          <Caption lines={about.imageCaption} className="about-caption" />
        </figure>
      )}
      {about.image && lightboxOpen && (
        <dialog
          ref={dialogRef}
          className="about-lightbox"
          data-visible={lightboxVisible || undefined}
          aria-label={about.imageAlt || "Portrait"}
          // Esc: run our fade instead of the browser's instant close.
          onCancel={(e) => {
            e.preventDefault();
            closeLightbox();
          }}
          onClick={closeLightbox}
        >
          <figure className="about-lightbox-figure">
            <Image
              src={about.image}
              alt={about.imageAlt}
              width={1920}
              height={1920}
              sizes="100vw"
              quality={90}
              className="about-lightbox-image"
            />
            <Caption lines={about.imageCaption} className="about-caption" />
          </figure>
          <button
            type="button"
            className="about-lightbox-close"
            aria-label="Close"
            onClick={(e) => {
              e.stopPropagation();
              closeLightbox();
            }}
          >
            <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
              <path d="M5 5l14 14M19 5L5 19" stroke="currentColor" strokeWidth="1.5" fill="none" />
            </svg>
          </button>
        </dialog>
      )}
    </section>
  );
}
