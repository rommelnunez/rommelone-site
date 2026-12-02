"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

/**
 * Dev only: refreshes the page's server data when a content file changes
 * (see app/api/dev/content-events). router.refresh() keeps scroll position
 * and client state, so editing the bio updates it in place.
 */
export default function ContentReloader() {
  const router = useRouter();

  useEffect(() => {
    const events = new EventSource("/api/dev/content-events");
    events.onmessage = () => router.refresh();
    return () => events.close();
  }, [router]);

  return null;
}
