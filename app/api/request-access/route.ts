import { NextResponse } from "next/server";
import { getProjectBySlug } from "@/lib/projects";
import { getSettings } from "@/lib/settings";
import {
  createApprovalToken,
  emailLayout,
  emailLink,
  escapeHtml,
  muted,
  sendEmail,
} from "@/lib/access-email";

/**
 * Emails the site owner when a visitor asks for access to a private campaign.
 * The email carries a signed one-tap "Approve" link (see /api/approve-access).
 */

const EMAIL_PATTERN = /^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/;
const COOLDOWN_MS = 60_000;
const recentRequests = new Map<string, number>();

export async function POST(request: Request) {
  let body: { email?: unknown; slug?: unknown; website?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  }

  // Honeypot: real visitors never see or fill this field.
  if (typeof body.website === "string" && body.website.trim()) {
    return NextResponse.json({ ok: true });
  }

  const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
  const slug = typeof body.slug === "string" ? body.slug : "";
  if (!EMAIL_PATTERN.test(email) || email.length > 254) {
    return NextResponse.json({ error: "Enter a valid email" }, { status: 400 });
  }

  const project = getProjectBySlug(slug);
  if (!project?.accessPassword) {
    return NextResponse.json({ error: "Unknown campaign" }, { status: 404 });
  }

  const to = process.env.ACCESS_REQUEST_TO || getSettings().metadata.site_email;
  if (!process.env.RESEND_API_KEY || !to) {
    console.error("request-access: RESEND_API_KEY or recipient is not configured");
    return NextResponse.json({ error: "Requests are not available right now" }, { status: 503 });
  }

  // Best-effort duplicate guard (per server instance).
  const key = `${email}:${slug}`;
  const now = Date.now();
  if (now - (recentRequests.get(key) ?? 0) < COOLDOWN_MS) {
    return NextResponse.json({ ok: true });
  }
  recentRequests.set(key, now);
  if (recentRequests.size > 500) recentRequests.clear();

  const origin = new URL(request.url).origin;
  const approveUrl = `${origin}/api/approve-access?token=${createApprovalToken(email, slug)}`;

  try {
    await sendEmail({
      to,
      replyTo: email,
      subject: `Access request: ${project.title}`,
      text: `${email}\n${project.title}\n\nApprove: ${approveUrl}`,
      html: emailLayout(getSettings().metadata.site_title, [
        escapeHtml(email),
        muted(escapeHtml(project.title)),
        emailLink(approveUrl, "Approve"),
      ]),
    });
  } catch (error) {
    recentRequests.delete(key);
    console.error("request-access:", error);
    return NextResponse.json({ error: "Couldn't send request. Try again." }, { status: 502 });
  }

  return NextResponse.json({ ok: true });
}
