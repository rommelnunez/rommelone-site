import { getProjectBySlug } from "@/lib/projects";
import { getSettings } from "@/lib/settings";
import {
  emailLayout,
  emailLink,
  escapeHtml,
  muted,
  sendEmail,
  verifyApprovalToken,
} from "@/lib/access-email";

/**
 * One-tap approval from the access-request email.
 *
 * GET shows a small page that approves itself with a script-driven POST, so a
 * tap in the email is all it takes — while link scanners that merely fetch the
 * URL (and don't run scripts) can't approve anything by accident.
 */

function page(title: string, body: string, status = 200) {
  return new Response(
    `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${escapeHtml(title)}</title>
<style>
  @font-face{font-family:Poppins;src:url(/fonts/poppins-regular.ttf)}
  @font-face{font-family:Monoton;src:url(/fonts/monoton.ttf)}
  body{margin:0;min-height:100dvh;display:grid;place-items:center;background:#000;color:#fff;font:15px/1.4 Poppins,-apple-system,Helvetica,Arial,sans-serif;text-align:center;padding:24px;box-sizing:border-box}
  .mark{position:fixed;top:24px;left:24px;font:26px Monoton,Poppins,sans-serif;text-transform:lowercase}
  p{margin:0 0 6px} .muted{color:rgba(255,255,255,.5)}
  button{margin-top:16px;font:inherit;color:#fff;background:none;border:0;padding:10px 0;cursor:pointer}
</style></head><body><div class="mark">rommel</div><main>${body}</main></body></html>`,
    { status, headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" } }
  );
}

export async function GET(request: Request) {
  const token = new URL(request.url).searchParams.get("token") ?? "";
  const claims = verifyApprovalToken(token);
  const project = claims && getProjectBySlug(claims.slug);
  if (!claims || !project?.accessPassword) {
    return page("Link expired", `<p>Link expired</p>`, 400);
  }

  const who = escapeHtml(claims.email);
  return page(
    "Approve access",
    `<p id="msg">Approving…</p><p class="muted">${who}</p>
<form id="f" method="post"><input type="hidden" name="token" value="${escapeHtml(token)}"><noscript><button type="submit">Approve &rarr;</button></noscript></form>
<script>
fetch(location.pathname,{method:"POST",headers:{"Content-Type":"application/x-www-form-urlencoded"},body:new URLSearchParams(new FormData(document.getElementById("f")))})
  .then(function(r){return r.text().then(function(t){document.open();document.write(t);document.close();});})
  .catch(function(){document.getElementById("msg").textContent="Couldn't approve. Try again.";});
</script>`
  );
}

export async function POST(request: Request) {
  const form = await request.formData().catch(() => null);
  const token = String(form?.get("token") ?? "");
  const claims = verifyApprovalToken(token);
  const project = claims && getProjectBySlug(claims.slug);
  if (!claims || !project?.accessPassword) {
    return page("Link expired", `<p>Link expired</p>`, 400);
  }

  const settings = getSettings();
  const siteUrl = (settings.metadata.site_url || new URL(request.url).origin).replace(/\/$/, "");
  const hash = project.title.toLowerCase().startsWith("apple") ? "apple" : project.slug;
  const link = `${siteUrl}/#${hash}`;

  try {
    await sendEmail({
      to: claims.email,
      replyTo: process.env.ACCESS_REQUEST_TO || settings.metadata.site_email,
      subject: project.title,
      text: `${project.title}\n\nPassword: ${project.accessPassword}\n\n${link}`,
      html: emailLayout(settings.metadata.site_title, [
        escapeHtml(project.title),
        `${muted("Password")}&nbsp;&nbsp;${escapeHtml(project.accessPassword)}`,
        emailLink(link, "Watch"),
      ]),
    });
  } catch (error) {
    console.error("approve-access:", error);
    return page("Not sent", `<p>Not sent. Try again.</p>`, 502);
  }

  return page(
    "Approved",
    `<p>Approved</p><p class="muted">${escapeHtml(claims.email)}</p>`
  );
}
