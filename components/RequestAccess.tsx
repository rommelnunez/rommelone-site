"use client";

import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";

type Status = "idle" | "sending" | "sent" | "error";

interface RequestAccessProps {
  slug: string;
  /** Whether this panel is the one showing (it crossfades with the password form). */
  open: boolean;
}

/** Email form that asks the site owner for access to a private campaign. */
export default function RequestAccess({ slug, open }: RequestAccessProps) {
  const [status, setStatus] = useState<Status>("idle");
  const [email, setEmail] = useState("");
  const [website, setWebsite] = useState("");
  const [message, setMessage] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) inputRef.current?.focus({ preventScroll: true });
  }, [open]);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (status === "sending") return;
    setStatus("sending");
    setMessage("");
    try {
      const res = await fetch("/api/request-access", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, slug, website }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Couldn't send request. Try again.");
      setStatus("sent");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Couldn't send request. Try again.");
      setStatus("error");
    }
  };

  return (
    <div className="access-panel" data-hidden={!open} inert={!open}>
      {status === "sent" ? (
        <p className="min-h-11 text-sm leading-[44px] tracking-normal text-white/75" role="status">
          Request sent — I&apos;ll be in touch
        </p>
      ) : (
        <form onSubmit={submit}>
          <div className="campaign-password-controls mx-auto flex items-center border-b border-white/55 focus-within:border-white">
            <label className="sr-only" htmlFor="request-access-email">
              Your email
            </label>
            <input
              ref={inputRef}
              id="request-access-email"
              type="email"
              required
              value={email}
              onChange={(event) => {
                setEmail(event.target.value);
                if (status === "error") setStatus("idle");
              }}
              autoComplete="email"
              placeholder="Your email"
              aria-describedby="request-access-status"
              aria-invalid={status === "error" || undefined}
              className="min-h-11 min-w-0 flex-1 bg-transparent py-2 text-base font-normal tracking-normal text-white outline-none placeholder:text-white/40 md:text-sm"
            />
            {/* Honeypot for bots — hidden from people and screen readers */}
            <input
              type="text"
              name="website"
              tabIndex={-1}
              autoComplete="off"
              aria-hidden="true"
              value={website}
              onChange={(event) => setWebsite(event.target.value)}
              className="absolute -left-[9999px] h-px w-px opacity-0"
            />
            <button
              type="submit"
              disabled={status === "sending"}
              className="min-h-11 shrink-0 cursor-pointer pl-3 text-sm tracking-normal text-white/75 transition-colors hover:text-white disabled:cursor-default disabled:opacity-50 focus-visible:outline focus-visible:outline-1 focus-visible:outline-offset-4 focus-visible:outline-white"
            >
              {status === "sending" ? "Sending…" : "Send"}
            </button>
          </div>
          <p
            id="request-access-status"
            className="mt-3 min-h-5 text-sm leading-5 tracking-normal text-white/70"
            role="status"
            aria-live="polite"
          >
            {status === "error" && message}
          </p>
        </form>
      )}
    </div>
  );
}
