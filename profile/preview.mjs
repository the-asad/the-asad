// Local preview of README.md at GitHub's README width, in light and dark: http://localhost:4173
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";

const repo = new URL("../", import.meta.url);
const page = (md) => {
  const body = md.replace(/<summary>Text version<\/summary>[\s\S]*<\/details>/, "<summary>Text version</summary><p>(plain text on GitHub)</p></details>");
  const theme = (t) => `<section class="${t}"><h2>${t} mode</h2><div class="readme">${body
    .replace(/<picture><source [^>]*><img src="([^"]+)-light\.svg"/g, `<picture><img src="$1-${t}.svg"`)}</div></section>`;
  return `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Profile preview</title><style>
body{margin:0;font:14px -apple-system,"Segoe UI",sans-serif}section{padding:24px 16px 48px}.dark{background:#0d1117;color:#e6edf3}.light{background:#fff;color:#1f2328}
.readme{max-width:846px;margin:auto;padding:24px;border:1px solid #8b949e55;border-radius:6px}h2{max-width:896px;margin:0 auto 12px;font-size:15px}p{margin:0 0 10px}img{max-width:100%;vertical-align:middle}</style>${theme("dark")}${theme("light")}`;
};
createServer(async (req, res) => {
  const path = new URL(req.url, "http://x").pathname;
  try {
    if (path === "/") return res.writeHead(200, { "content-type": "text/html" }).end(page(await readFile(new URL("README.md", repo), "utf8")));
    const m = path.match(/^\/profile\/cards\/([a-z0-9-]+\.svg)$/);
    if (!m) throw 0;
    res.writeHead(200, { "content-type": "image/svg+xml", "cache-control": "no-store" }).end(await readFile(new URL("profile/cards/" + m[1], repo)));
  } catch { res.writeHead(404).end("Not found"); }
}).listen(4173, "127.0.0.1", () => console.log("Preview: http://localhost:4173"));
