"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { MouseEvent, ReactNode } from "react";

export const SITE_HOME_EVENT = "site:home";

/**
 * Links to the home screen. On the home page itself the slideshow lives in
 * client state, so instead of a no-op navigation it clears the hash and tells
 * the slideshow to return to its first slide.
 */
export default function HomeLink({
  className,
  children,
}: {
  className?: string;
  children: ReactNode;
}) {
  const pathname = usePathname();

  const handleClick = (event: MouseEvent<HTMLAnchorElement>) => {
    if (pathname !== "/" || event.metaKey || event.ctrlKey || event.shiftKey) return;
    event.preventDefault();
    if (window.location.hash) window.history.pushState(null, "", "/");
    window.dispatchEvent(new Event(SITE_HOME_EVENT));
  };

  return (
    <Link href="/" className={className} onClick={handleClick} aria-label="Home">
      {children}
    </Link>
  );
}
