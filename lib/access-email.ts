import { createHmac, timingSafeEqual } from "crypto";

/**
 * Shared helpers for private-campaign access requests: signed approval links
 * and sending mail through Resend.
 *
 * Env:
 *   RESEND_API_KEY        — required
 *   ACCESS_REQUEST_FROM   — sender, e.g. "Rommel <access@rommel.mov>" (domain must be verified in Resend)
 *   ACCESS_REQUEST_TO     — where requests go (defaults to the site email in settings)
 *   ACCESS_SIGNING_SECRET — optional; signs approval links (defaults to a key derived from RESEND_API_KEY)
 */

const APPROVAL_TTL_MS = 30 * 24 * 60 * 60 * 1000;

export interface ApprovalClaims {
  email: string;
  slug: string;
  issuedAt: number;
}

function signingKey() {
  const secret = process.env.ACCESS_SIGNING_SECRET;
  if (secret) return secret;
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) throw new Error("RESEND_API_KEY is not configured");
  return createHmac("sha256", apiKey).update("access-approval-v1").digest("hex");
}

function sign(payload: string) {
  return createHmac("sha256", signingKey()).update(payload).digest("base64url");
}

export function createApprovalToken(email: string, slug: string) {
  const payload = Buffer.from(
    JSON.stringify({ e: email, s: slug, t: Date.now() })
  ).toString("base64url");
  return `${payload}.${sign(payload)}`;
}

export function verifyApprovalToken(token: string): ApprovalClaims | null {
  const [payload, signature] = token.split(".");
  if (!payload || !signature) return null;
  const expected = Buffer.from(sign(payload));
  const given = Buffer.from(signature);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null;
  try {
    const data = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
    if (typeof data.e !== "string" || typeof data.s !== "string" || typeof data.t !== "number") {
      return null;
    }
    if (Date.now() - data.t > APPROVAL_TTL_MS) return null;
    return { email: data.e, slug: data.s, issuedAt: data.t };
  } catch {
    return null;
  }
}

export function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!
  );
}

export const accessSender = () =>
  process.env.ACCESS_REQUEST_FROM || "Portfolio <onboarding@resend.dev>";

export async function sendEmail(message: {
  to: string;
  subject: string;
  text: string;
  html: string;
  replyTo?: string;
}) {
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) throw new Error("RESEND_API_KEY is not configured");
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      from: accessSender(),
      to: [message.to],
      reply_to: message.replyTo,
      subject: message.subject,
      text: message.text,
      html: message.html,
    }),
  });
  if (!res.ok) {
    throw new Error(`Resend ${res.status}: ${await res.text()}`);
  }
}

const FONT = "Poppins,-apple-system,Helvetica,Arial,sans-serif";

/**
 * Minimal email in the site's style: black page, the wordmark, white Poppins
 * text. `rows` are pre-escaped HTML snippets stacked with even spacing.
 */
export function emailLayout(wordmark: string, rows: string[]) {
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="dark"><meta name="supported-color-schemes" content="dark">
<link href="https://fonts.googleapis.com/css2?family=Monoton&family=Poppins&display=swap" rel="stylesheet"></head>
<body style="margin:0;padding:0;background:#000000">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#000000"><tr><td style="padding:40px 28px 48px">
<div style="font-family:Monoton,${FONT};font-size:26px;letter-spacing:0.02em;color:#ffffff;text-transform:lowercase">${escapeHtml(wordmark.toLowerCase())}</div>
<div style="height:40px"></div>
${rows.map((row) => `<div style="font-family:${FONT};font-size:15px;line-height:1.4;color:#ffffff;margin:0 0 6px">${row}</div>`).join("\n")}
</td></tr></table></body></html>`;
}

export const muted = (html: string) => `<span style="color:rgba(255,255,255,0.5)">${html}</span>`;

/** A text link with an arrow, sized as a comfortable tap target. */
export function emailLink(href: string, label: string) {
  return `<div style="height:22px"></div><a href="${escapeHtml(href)}" style="display:inline-block;padding:10px 0;font-family:${FONT};font-size:15px;color:#ffffff;text-decoration:none">${escapeHtml(label)} &rarr;</a>`;
}
