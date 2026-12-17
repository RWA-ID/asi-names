const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** The gateway's own message page (bad name, no website, unreachable, blocked). Plain text for non-browsers. */
export function page(req: Request, status: number, title: string, body: string, action?: { label: string; href: string }): Response {
  const headers = { "Cache-Control": "no-store", "X-Robots-Tag": "noindex", "Strict-Transport-Security": "max-age=31536000" };
  if (!(req.headers.get("accept") ?? "").includes("text/html")) {
    return new Response(req.method === "HEAD" ? null : `${title}\n${body}\n`, { status, headers: { ...headers, "Content-Type": "text/plain; charset=utf-8" } });
  }
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)}</title><link rel="icon" href="https://asi.limo/favicon.png">
<style>
@font-face{font-family:Hanken;src:url(https://asi.limo/fonts/HankenGrotesk-latin.woff2) format("woff2");font-weight:300 500;font-display:swap}
*{box-sizing:border-box}
body{margin:0;min-height:100vh;display:flex;flex-direction:column;justify-content:space-between;gap:48px;padding:28px;color:#fff;font:400 18px/1.55 Hanken,"Helvetica Neue",Arial,sans-serif;background:#04062e radial-gradient(ellipse 80% 70% at 38% 58%,#1d2fd6 0%,#0c1596 36%,#070b55 72%,#04062e 100%) fixed}
main{max-width:720px}
h1{margin:0 0 16px;font-weight:400;font-size:clamp(34px,6vw,60px);line-height:1.05;letter-spacing:-.03em;overflow-wrap:anywhere;text-wrap:balance}
p{margin:0 0 28px;color:#c9d0ff;max-width:56ch}
a{color:inherit}a:focus-visible{outline:2px solid #ff6a3d;outline-offset:3px}
.home{display:inline-flex;align-items:center;gap:12px;font-weight:500;text-decoration:none}
.ring{width:22px;height:22px;border:3px solid #ff6a3d;border-radius:50%}
.btn{display:inline-block;padding:12px 18px;border-radius:6px;background:#ff6a3d;color:#04062e;font-weight:500;text-decoration:none}
.btn:hover{background:#ff7f58}
footer{font-size:15px;color:#aab3ff}
</style></head><body>
<a class="home" href="https://asi.limo/"><span class="ring"></span>asi.limo</a>
<main><h1>${esc(title)}</h1><p>${esc(body)}</p>${action ? `<a class="btn" href="${esc(action.href)}">${esc(action.label)}</a>` : ""}</main>
<footer>Questions or abuse reports: <a href="mailto:contact@asi.limo">contact@asi.limo</a></footer>
</body></html>`;
  return new Response(req.method === "HEAD" ? null : html, {
    status,
    headers: { ...headers, "Content-Type": "text/html; charset=utf-8", "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; font-src https://asi.limo; img-src https://asi.limo; frame-ancestors 'none'" },
  });
}
