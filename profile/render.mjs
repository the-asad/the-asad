// Draws every card twice (light and dark) into profile/cards/ and writes README.md.
// Output is deterministic: the same config, photo and data always give the same files.
import { createHash } from "node:crypto";
import { mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import sharp from "sharp";
import * as simpleIcons from "simple-icons";
import subsetFont from "subset-font";

const root = new URL(".", import.meta.url);
const require = createRequire(import.meta.url);
const cfg = JSON.parse(await readFile(new URL("config.json", root)));
const T = cfg.loopSeconds;
const fonts = {};
for (const w of [400, 700]) fonts[w] = await readFile(require.resolve(`@fontsource/jetbrains-mono/files/jetbrains-mono-latin-${w}-normal.woff2`));
const icons = Object.values(simpleIcons).filter((i) => i?.title);

// ------------------------------------------------------------------ helpers
const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const n = (x) => +x.toFixed(2);
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const mix = (a, b, t) => "#" + rgb(a).map((v, i) => Math.round(v + (rgb(b)[i] - v) * t).toString(16).padStart(2, "0")).join("");
const lum = (h) => rgb(h).map((v) => ((v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)).reduce((a, v, i) => a + v * [0.2126, 0.7152, 0.0722][i], 0);
const contrast = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
const sha = (s) => createHash("sha1").update(s).digest("hex");
function rng(seed) { let s = parseInt(sha(seed).slice(0, 8), 16); return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 2 ** 32); }
function wrap(text, max) {
  const lines = [""];
  for (const w of text.split(" ")) {
    if ((lines.at(-1) + " " + w).trim().length > max) lines.push(w);
    else lines[lines.length - 1] = (lines.at(-1) + " " + w).trim();
  }
  return lines;
}
const fit = (text, size, width) => Math.min(size, width / (text.length * 0.6)); // JetBrains Mono: every glyph is 0.6em wide

const real = await readFile(new URL("data/github.json", root)).then(JSON.parse, () => null);
const data = real ?? sampleData();
for (const [k, color] of Object.entries(cfg.languages.colors ?? {})) if (data.languages[k]) data.languages[k].color = color;

class Card {
  constructor(w, h, theme, title, sample = false) {
    Object.assign(this, { w, h, theme, title, c: cfg.colors[theme], body: "", delays: new Set(), used: { 400: new Set(), 700: new Set() } });
    if (sample) this.text(w - 32, 44, "Sample data", { size: 16, fill: this.c.muted, anchor: "end" });
  }
  // class list for an animation that starts `d` seconds into the loop
  anim(kind, d) { const k = Math.round(d * 20); this.delays.add(k); return `${kind} d${k}`; }
  sq(x, y, s, fill, o = {}) {
    this.body += `<rect${o.cls ? ` class="${o.cls}"` : ""} x="${n(x)}" y="${n(y)}" width="${n(s)}" height="${n(o.h ?? s)}" rx="${n(o.r ?? s * 0.2)}" fill="${fill}"${o.extra ?? ""}/>`;
  }
  text(x, y, str, o = {}) {
    const w = o.bold ? 700 : 400;
    for (const ch of String(str)) this.used[w].add(ch);
    this.body += `<text${o.cls ? ` class="${o.cls}"` : ""} x="${n(x)}" y="${n(y)}" font-size="${n(o.size ?? 18)}"${o.bold ? ' font-weight="700"' : ""}${o.anchor ? ` text-anchor="${o.anchor}"` : ""} fill="${o.fill ?? this.c.text}">${esc(str)}</text>`;
  }
  heading(label, cmd) {
    this.sq(36, 31, 14, this.c.squares[3], { r: 3 });
    this.text(62, 44, label, { size: 20, bold: true });
    this.text(62 + (label.length + 1.5) * 12, 44, cmd, { size: 17, fill: this.c.muted });
  }
  async svg() {
    let css = "";
    for (const w of [400, 700]) if (this.used[w].size) {
      const f = await subsetFont(fonts[w], [...this.used[w]].sort().join(""), { targetFormat: "woff2" });
      css += `@font-face{font-family:J;font-weight:${w};src:url(data:font/woff2;base64,${f.toString("base64")}) format("woff2")}`;
    }
    css += "text{font-family:J,ui-monospace,Menlo,Consolas,monospace;white-space:pre;font-variant-ligatures:none}";
    if (this.delays.size) {
      const k = (name, off, a, b) => `@keyframes ${name}{0%{${off}}${a}%,${b}%{opacity:1;transform:none}${b + 4}%,100%{${off}}}`;
      css += `.pop,.fade,.drop,.flip,.grow,.rnd,.glow{animation:pop ${T}s ease-out infinite backwards;transform-box:fill-box;transform-origin:center}`;
      css += ".fade{animation-name:fade}.drop{animation-name:drop}.flip{animation-name:flip}.grow{animation-name:grow;transform-origin:top}.rnd{animation-name:rnd;opacity:0}.glow{animation-name:glow;opacity:0}";
      css += k("pop", "opacity:0;transform:scale(.3)", 3, 90) + k("fade", "opacity:0;transform:translateX(-8px)", 4, 90);
      css += k("drop", "opacity:0;transform:translateY(-46px)", 4, 90) + k("flip", "opacity:0;transform:scaleX(0)", 4, 90);
      css += "@keyframes grow{0%{transform:scaleY(0)}22%,90%{transform:none}94%,100%{transform:scaleY(0)}}";
      css += "@keyframes rnd{0%{opacity:0}2%,11%{opacity:1}16%,100%{opacity:0}}@keyframes glow{0%{opacity:0}2.5%{opacity:.6}7%,100%{opacity:0}}";
      css += [...this.delays].sort((a, b) => a - b).map((d) => `.d${d}{animation-delay:${n(d / 20)}s}`).join("");
      css += "@media(prefers-reduced-motion:reduce){*{animation:none!important}}";
    }
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${this.w} ${this.h}" width="${this.w}" height="${this.h}" role="img" aria-label="${esc(this.title)}"><title>${esc(this.title)}</title><style>${css}</style>` +
      `<rect x="1" y="1" width="${this.w - 2}" height="${this.h - 2}" rx="18" fill="${this.c.card}" stroke="${this.c.border}" stroke-width="2"/>${this.body}</svg>\n`;
  }
}

// ------------------------------------------------------------------ logos
const LINE = {
  tree: '<path d="M12 3v5M12 8H5v5M12 8h7v5M5 13v0M2.5 21v-4H5v-4M8 21v-4H5M19 13v4h-2.500v4M19 17h2.500v4"/><path d="M10 3h4M1 21h3M6.500 21h3M15 21h3M20 21h3"/>',
  linkedin: '<rect x="3" y="3" width="18" height="18" rx="3"/><path d="M7.500 10.500v6M7.500 7.200v.1M11.500 16.500v-6M11.500 13c0-3 5-3.500 5 0v3.500"/>',
  mail: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3.500 7l8.500 6 8.500-6"/>',
  play: '<rect x="3" y="4" width="18" height="16" rx="3"/><path d="M10 8.500l5.500 3.500-5.500 3.500z"/>',
};
function logo(card, name, x, y, size, bg, cls) {
  const icon = icons.find((i) => i.title === name);
  let inner;
  if (icon) {
    const brand = "#" + icon.hex;
    inner = `<path d="${icon.path}" fill="${contrast(brand, bg) >= 1.8 ? brand : card.c.text}"/>`;
  } else if (LINE[name]) {
    inner = `<g fill="none" stroke="${card.c.squares[card.theme === "dark" ? 4 : 3]}" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${LINE[name]}</g>`;
  } else throw new Error(`No logo called "${name}". Use a simple-icons title or one of: ${Object.keys(LINE).join(", ")}`);
  card.body += `<g${cls ? ` class="${cls}"` : ""}><svg x="${n(x)}" y="${n(y)}" width="${size}" height="${size}" viewBox="0 0 24 24">${inner}</svg></g>`;
}

// ------------------------------------------------------------------ photo -> 40x40 cells: null (background) or brightness 0..1
async function readPhoto() {
  const N = 40, S = 6, W = N * S, { left, top, size } = cfg.photoCrop;
  const { data: px } = await sharp(new URL("avatar.jpg", root).pathname).rotate().extract({ left, top, width: size, height: size })
    .resize(W, W).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const at = (i) => [px[i * 3], px[i * 3 + 1], px[i * 3 + 2]];
  const plain = (i) => { const c = at(i); return Math.min(...c) > 196 && Math.max(...c) - Math.min(...c) < 26; };
  const bg = new Uint8Array(W * W), queue = [];
  const push = (x, y) => { const i = y * W + x; if (x >= 0 && y >= 0 && x < W && y < W && !bg[i] && plain(i)) { bg[i] = 1; queue.push([x, y]); } };
  for (let k = 0; k < W; k++) { push(k, 0); push(0, k); push(W - 1, k); }
  while (queue.length) { const [x, y] = queue.pop(); push(x + 1, y); push(x - 1, y); push(x, y + 1); push(x, y - 1); }
  const cells = [];
  for (let cy = 0; cy < N; cy++) for (let cx = 0; cx < N; cx++) {
    let sum = 0, count = 0;
    for (let y = cy * S; y < (cy + 1) * S; y++) for (let x = cx * S; x < (cx + 1) * S; x++) {
      const i = y * W + x;
      if (!bg[i]) { const [r, g, b] = at(i); sum += 0.299 * r + 0.587 * g + 0.114 * b; count++; }
    }
    cells.push(count > (S * S) / 2 ? sum / count : null);
  }
  // rank-based contrast, blended with the real brightness, keeps eyes, brows and beard readable
  const sorted = cells.filter((v) => v !== null).sort((a, b) => a - b);
  const lo = sorted[Math.floor(sorted.length * 0.03)], hi = sorted[Math.floor(sorted.length * 0.97)];
  return cells.map((v) => v === null ? null : 0.6 * clamp((v - lo) / (hi - lo), 0, 1) + 0.4 * (sorted.findIndex((s) => s >= v) / sorted.length));
}
const photo = await readPhoto();

// ------------------------------------------------------------------ 5x7 pixel font
const GLYPHS = {
  A: "01110 10001 10001 11111 10001 10001 10001", B: "11110 10001 10001 11110 10001 10001 11110", C: "01111 10000 10000 10000 10000 10000 01111",
  D: "11110 10001 10001 10001 10001 10001 11110", E: "11111 10000 10000 11110 10000 10000 11111", F: "11111 10000 10000 11110 10000 10000 10000",
  G: "01111 10000 10000 10011 10001 10001 01111", H: "10001 10001 10001 11111 10001 10001 10001", I: "11111 00100 00100 00100 00100 00100 11111",
  J: "00111 00001 00001 00001 00001 10001 01110", K: "10001 10010 10100 11000 10100 10010 10001", L: "10000 10000 10000 10000 10000 10000 11111",
  M: "10001 11011 10101 10101 10001 10001 10001", N: "10001 11001 11001 10101 10011 10011 10001", O: "01110 10001 10001 10001 10001 10001 01110",
  P: "11110 10001 10001 11110 10000 10000 10000", Q: "01110 10001 10001 10001 10101 10010 01101", R: "11110 10001 10001 11110 10100 10010 10001",
  S: "01111 10000 10000 01110 00001 00001 11110", T: "11111 00100 00100 00100 00100 00100 00100", U: "10001 10001 10001 10001 10001 10001 01110",
  V: "10001 10001 10001 10001 10001 01010 00100", W: "10001 10001 10001 10101 10101 11011 10001", X: "10001 10001 01010 00100 01010 10001 10001",
  Y: "10001 10001 01010 00100 00100 00100 00100", Z: "11111 00001 00010 00100 01000 10000 11111", " ": "00000 00000 00000 00000 00000 00000 00000",
};

// ------------------------------------------------------------------ cards
function header(theme) {
  const card = new Card(1280, 420, theme, `${cfg.fullName}. ${cfg.role}. ${cfg.location}. ${cfg.education}. ${cfg.status}.`);
  const s = card.c.squares;
  // brightness runs dark -> bright; in light mode the bright end fades towards the card, so it reads as a face in both
  const shades = theme === "dark"
    ? [mix(s[0], s[1], 0.45), s[1], s[2], mix(s[2], s[3], 0.5), s[3], mix(s[3], s[4], 0.55), mix(s[4], "#ffffff", 0.12)]
    : [mix(s[4], "#000000", 0.45), s[4], mix(s[4], s[3], 0.6), mix(s[3], s[2], 0.45), s[2], mix(s[2], s[1], 0.55), s[1]];
  const P = 9, X = 40, Y = 30;
  photo.forEach((v, i) => {
    const cx = i % 40, cy = Math.floor(i / 40), x = X + cx * P, y = Y + cy * P;
    card.sq(x, y, 7.6, s[0]);
    if (v !== null) card.sq(x, y, 7.6, shades[Math.min(6, Math.floor(v * 7))], { cls: card.anim("pop", Math.round((cx + cy) / 3) * 0.1) });
  });
  const name = cfg.headerName.toUpperCase().slice(0, 8);
  const lit = [...name].flatMap((ch, li) => GLYPHS[ch].split(" ").flatMap((row, y) => [...row].flatMap((b, x) => (b === "1" ? [[li * 6 + x, y]] : []))));
  const nameCols = name.length * 6 - 1, G = 450, GW = 790;
  const pitch = Math.min(25, GW / (nameCols + 2)), cols = Math.floor(GW / pitch), rows = Math.round(225 / pitch);
  const ox = Math.floor((cols - nameCols) / 2), oy = Math.floor((rows - 7) / 2), rand = rng(name);
  const pos = (c, r) => [G + c * pitch, 34 + r * pitch];
  for (let c = 0; c < cols; c++) for (let r = 0; r < rows; r++) {
    const [x, y] = pos(c, r);
    card.sq(x, y, pitch * 0.84, s[0]);
    if (rand() < 0.42) card.sq(x, y, pitch * 0.84, s[1 + Math.floor(rand() * 4)], { cls: card.anim("rnd", Math.round(rand() * 6) * 0.1) });
  }
  for (const [c, r] of lit) {
    const [x, y] = pos(c + ox, r + oy);
    card.sq(x, y, pitch * 0.84, s[3], { cls: card.anim("pop", 1.5 + c * 0.055) });
  }
  for (const [c, r] of lit) {
    const [x, y] = pos(c + ox, r + oy);
    card.sq(x, y, pitch * 0.84, "#ffffff", { cls: card.anim("glow", 4.4 + c * 0.05 + r * 0.05) });
  }
  card.text(G, 306, cfg.role, { size: fit(cfg.role, 24, GW), bold: true, cls: card.anim("fade", 2.4) });
  const where = `${cfg.location}  ·  ${cfg.education}`;
  card.text(G, 341, where, { size: fit(where, 18, GW), fill: card.c.muted, cls: card.anim("fade", 2.6) });
  card.sq(G, 364, 13, s[theme === "dark" ? 4 : 3], { cls: card.anim("pop", 2.8) });
  card.text(G + 24, 377, cfg.status, { size: 19, bold: true, fill: s[theme === "dark" ? 4 : 3], cls: card.anim("fade", 2.8) });
  return card;
}

function about(theme) {
  const rows = cfg.about, H = 78 + rows.length * 48 + 14;
  const card = new Card(1280, H, theme, `About, newest first: ${rows.map((r) => `${r.message} (${r.date})`).join("; ")}.`);
  const s = card.c.squares, accent = s[theme === "dark" ? 4 : 3], X = 43, y = (i) => 100 + i * 48;
  card.heading("about", "git log --graph");
  card.sq(X - 1.5, y(0), 3, s[3], { h: (rows.length - 1) * 48, r: 0, cls: card.anim("grow", 0) });
  rows.forEach((r, i) => {
    const d = 0.2 + i * 0.45, cls = card.anim("fade", d);
    card.sq(X - 8, y(i) - 8, 16, i ? s[3] : card.c.card, { r: 4, cls: card.anim("pop", d), extra: i ? "" : ` stroke="${accent}" stroke-width="3"` });
    let x = 74;
    card.text(x, y(i) + 6, sha(r.message).slice(0, 7), { size: 18, fill: card.c.muted, cls });
    x += 8.5 * 10.8;
    if (!i) { card.text(x, y(i) + 6, "(HEAD -> main)", { size: 18, bold: true, fill: accent, cls }); x += 15 * 10.8; }
    card.text(x, y(i) + 6, r.message, { size: fit(r.message, 18, 1118 - x), bold: true, cls });
    card.text(1244, y(i) + 6, r.date, { size: 17, fill: card.c.muted, anchor: "end", cls });
  });
  return card;
}

function stack(theme) {
  const items = cfg.stack.slice(0, 16), gap = 14, w = (1280 - 72 - 7 * gap) / 8, h = 128;
  const card = new Card(1280, 78 + Math.ceil(items.length / 8) * (h + gap) + 14, theme, `Tools I use: ${items.map((i) => i.name).join(", ")}.`);
  const tile = mix(card.c.card, card.c.squares[0], theme === "dark" ? 0.8 : 0.65);
  card.heading("stack", `ls ~/stack | wc -l  ${items.length}`);
  items.forEach((it, i) => {
    const x = 36 + (i % 8) * (w + gap), y = 74 + Math.floor(i / 8) * (h + gap), cls = card.anim("flip", i * 0.13);
    card.body += `<g class="${cls}"><rect x="${n(x)}" y="${y}" width="${n(w)}" height="${h}" rx="14" fill="${tile}" stroke="${card.c.border}" stroke-width="1.500"/>`;
    logo(card, it.logo, x + w / 2 - 23, y + 25, 46, tile);
    card.text(x + w / 2, y + 104, it.name, { size: fit(it.name, 16, w - 12), bold: true, anchor: "middle" });
    card.body += "</g>";
  });
  return card;
}

function streaks() {
  const days = data.calendar.weeks.flat();
  let best = [], run = [];
  for (const d of days) { run = d[1] ? [...run, d] : []; if (run.length > best.length) best = run; }
  let end = days.length; // a day with nothing yet does not break the current streak
  if (end && !days[end - 1][1]) end--;
  let start = end;
  while (start > 0 && days[start - 1][1]) start--;
  return { days, best, current: days.slice(start, end) };
}

function stats(theme) {
  const active = streaks().days.filter((d) => d[1]).length;
  const all = [
    ["commits", data.commits], ["PRs", data.pullRequests], ["issues", data.issues], ["stars", data.stars], ["repos", data.repos],
    ["active days", active], ["languages", Object.keys(data.languages).length],
  ];
  const items = (cfg.stats.hideZeros ? all.filter((m) => m[1] > 0) : all).slice(0, cfg.stats.show);
  const card = new Card(630, 400, theme, `GitHub stats: ${items.map(([k, v]) => `${v} ${k}`).join(", ")}.`, !real);
  card.heading("stats", "git shortlog -s");
  const s = card.c.squares, LV = 8, max = Math.max(...items.map((m) => m[1]), 1), cw = (630 - 48) / items.length;
  items.forEach(([label, v], i) => {
    const cx = 24 + cw * (i + 0.5), levels = v ? Math.max(1, Math.round((Math.log(v + 1) / Math.log(max + 1)) * LV)) : 0;
    for (let l = 0; l < levels; l++) for (let k = 0; k < 3; k++) {
      card.sq(cx - 37 + k * 25, 312 - l * 25, 22, s[l === levels - 1 ? (theme === "dark" ? 4 : 3) : l > levels / 2 ? 3 : 2], { cls: card.anim("drop", i * 0.25 + l * 0.14 + k * 0.05) });
    }
    card.text(cx, 298 - (levels - 1) * 25, v, { size: 28, bold: true, anchor: "middle", cls: card.anim("fade", i * 0.25 + levels * 0.14 + 0.2) });
    card.text(cx, 364, label, { size: fit(label, 17, cw - 8), fill: card.c.muted, anchor: "middle" });
  });
  if (items.some((m) => m[0] === "active days")) card.text(36, 386, "active days: last 12 months", { size: 13, fill: card.c.muted });
  return card;
}

function languages(theme) {
  const list = Object.entries(data.languages).filter(([k]) => !cfg.languages.exclude.includes(k)).sort((a, b) => b[1].size - a[1].size);
  const total = list.reduce((a, [, v]) => a + v.size, 0) || 1;
  let parts = list.map(([name, v]) => ({ name, color: v.color, share: (v.size / total) * 100 }));
  const small = parts.filter((p, i) => i >= 6 || p.share < 1);
  parts = parts.filter((p) => !small.includes(p));
  if (small.length) parts.push({ name: "Other", color: "#8b8b8b", share: small.reduce((a, p) => a + p.share, 0) });
  // largest remainder, so the squares always add up to exactly 100
  parts.forEach((p) => (p.n = Math.floor(p.share)));
  [...parts].sort((a, b) => (b.share % 1) - (a.share % 1)).slice(0, 100 - parts.reduce((a, p) => a + p.n, 0)).forEach((p) => p.n++);
  parts = parts.filter((p) => p.n > 0);
  const card = new Card(630, 400, theme, `Languages: ${parts.map((p) => `${p.name} ${p.n}%`).join(", ")} (${cfg.languages.note}).`, !real);
  card.heading("languages", "1 square = 1%");
  const squares = parts.flatMap((p) => Array(p.n).fill(p.color));
  for (let i = 0; i < 100; i++) {
    const x = 36 + (i % 10) * 27, y = 74 + Math.floor(i / 10) * 27;
    card.sq(x, y, 23, card.c.squares[0]);
    if (squares[i]) card.sq(x, y, 23, squares[i], { cls: card.anim("pop", i * 0.03) });
  }
  parts.forEach((p, i) => {
    const y = 96 + i * 36, cls = card.anim("fade", squares.indexOf(p.color) * 0.03 + 0.1);
    card.sq(344, y - 13, 16, p.color, { cls });
    card.text(372, y + 1, p.name, { size: 18, bold: true, cls });
    card.text(594, y + 1, `${p.n}%`, { size: 18, fill: card.c.muted, anchor: "end", cls });
  });
  card.text(36, 374, cfg.languages.note, { size: 15, fill: card.c.muted });
  return card;
}

const MONTHS = "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split(" ");
const day = (iso) => `${MONTHS[+iso.slice(5, 7) - 1]} ${+iso.slice(8)}`;
const span = (r) => (r.length ? (r.length === 1 ? day(r[0][0]) : `${day(r[0][0])} - ${day(r.at(-1)[0])}`) : "none right now");
const plural = (k) => `${k} day${k === 1 ? "" : "s"}`;

function streak(theme) {
  const { best, current } = streaks(), weeks = data.calendar.weeks;
  const card = new Card(1280, 272, theme, `${data.calendar.total} contributions in the last year. Current streak ${plural(current.length)}. Longest streak ${plural(best.length)}, ${span(best)}.`, !real);
  card.heading("streak", "the last year, one square a day");
  const s = card.c.squares, P = 17, X = 36, Y = 110, bestDays = new Map(best.map((d, i) => [d[0], i]));
  const counts = weeks.flat().map((d) => d[1]).filter(Boolean).sort((a, b) => a - b);
  const level = (c) => (c ? 1 + Math.min(3, Math.floor((counts.findIndex((v) => v >= c) / counts.length) * 4)) : 0);
  let last = -9;
  weeks.forEach((w, wi) => {
    const first = w.find((d) => d[0].endsWith("-01"));
    if (first && wi - last > 2 && wi < weeks.length - 2) { card.text(X + wi * P, 98, MONTHS[+first[0].slice(5, 7) - 1], { size: 14, fill: card.c.muted }); last = wi; }
    w.forEach(([date, c]) => {
      const x = X + wi * P, y = Y + new Date(date + "T00:00:00Z").getUTCDay() * P;
      card.sq(x, y, 14, s[0]);
      if (c) card.sq(x, y, 14, s[level(c)], { cls: card.anim("pop", wi * 0.04) });
      if (bestDays.has(date)) card.sq(x, y, 14, s[theme === "dark" ? 4 : 3], { cls: card.anim("pop", 2.5 + bestDays.get(date) * Math.min(0.4, 2 / best.length)), extra: ` stroke="${card.c.text}" stroke-width="2"` });
    });
  });
  [[String(data.calendar.total), "contributions", "last 12 months"], [plural(current.length), "current streak", span(current)], [plural(best.length), "longest streak", span(best)]].forEach(([big, label, sub], i) => {
    const y = 86 + i * 62, cls = card.anim("fade", 0.4 + i * 0.5);
    card.text(974, y + 14, big, { size: 27, bold: true, fill: i === 2 ? s[theme === "dark" ? 4 : 3] : card.c.text, cls });
    card.text(1102, y, label, { size: 16, bold: true, cls });
    card.text(1102, y + 21, sub, { size: 15, fill: card.c.muted, cls });
  });
  return card;
}

function projectsHeading(theme) {
  const card = new Card(1280, 74, theme, "Projects");
  card.heading("projects", "ls ~/projects    tap a card to open the repo");
  for (let i = 0; i < 16; i++) {
    const x = 926 + i * 20;
    card.sq(x, 29, 17, card.c.squares[0]);
    card.sq(x, 29, 17, card.c.squares[1 + Math.floor(i / 4)], { cls: card.anim("pop", i * 0.09) });
  }
  return card;
}

function project(theme, p) {
  const card = new Card(630, 282, theme, `${p.title}. ${p.description} ${p.metric}: ${p.metricLabel}. ${p.language}. ${p.tags.join(", ")}.`);
  const s = card.c.squares, accent = s[theme === "dark" ? 4 : 3], bits = BigInt("0x" + sha(p.title));
  card.text(34, 52, p.title, { size: 25, bold: true });
  // a mirrored 5x5 identicon made from the project's name
  for (let x = 0; x < 5; x++) for (let y = 0; y < 5; y++) {
    const on = (bits >> BigInt(Math.min(x, 4 - x) * 5 + y)) & 1n;
    card.sq(534 + x * 13, 28 + y * 13, 11, s[0]);
    if (on) card.sq(534 + x * 13, 28 + y * 13, 11, s[3], { cls: card.anim("pop", (x + y) * 0.12) });
  }
  wrap(p.description, 46).forEach((l, i) => card.text(34, 86 + i * 24, l, { size: 17, fill: card.c.muted }));
  card.text(34, 182, p.metric, { size: 32, bold: true, fill: accent, cls: card.anim("fade", 0.7) });
  card.text(34 + (p.metric.length + 0.8) * 19.2, 181, p.metricLabel, { size: fit(p.metricLabel, 16, 562 - (p.metric.length + 0.8) * 19.2), cls: card.anim("fade", 0.9) });
  card.body += `<rect x="34" y="206" width="562" height="1.500" fill="${card.c.border}"/>`;
  const color = data.languages[p.language]?.color ?? s[3];
  card.sq(34, 229, 15, color, { r: 7.5 });
  card.text(58, 242, p.language, { size: 16, bold: true });
  let x = 596;
  for (const tag of [...p.tags].reverse()) {
    const w = tag.length * 9 + 22;
    x -= w;
    card.body += `<rect x="${n(x)}" y="223" width="${w}" height="28" rx="7" fill="${s[0]}"/>`;
    card.text(x + w / 2, 242, tag, { size: 15, anchor: "middle" });
    x -= 9;
  }
  return card;
}

function link(theme, l) {
  const card = new Card(300, 84, theme, l.label);
  const w = l.label.length * 12 + 42, x = (300 - w) / 2;
  logo(card, l.logo, x, 27, 30, card.c.card, card.anim("pop", 0));
  card.text(x + 42, 49, l.label, { size: 20, bold: true });
  return card;
}

function footer(theme) {
  const card = new Card(1280, 150, theme, "git push origin main. Everything up-to-date.");
  const s = card.c.squares;
  card.text(36, 46, "$", { size: 20, bold: true, fill: s[theme === "dark" ? 4 : 3] });
  card.text(60, 46, "git push origin main", { size: 20, bold: true, cls: card.anim("fade", 0) });
  for (let i = 0; i < 48; i++) {
    card.sq(37 + i * 25.2, 68, 21, s[0]);
    card.sq(37 + i * 25.2, 68, 21, s[i < 16 ? 2 : i < 34 ? 3 : theme === "dark" ? 4 : 3], { cls: card.anim("pop", 0.4 + i * 0.045) });
  }
  card.text(36, 122, "Everything up-to-date", { size: 18, fill: card.c.muted, cls: card.anim("fade", 2.9) });
  return card;
}

// used only when there is no fetched data; every card that uses it is labelled
function sampleData() {
  const rand = rng("sample"), start = Date.UTC(2026, 0, 4);
  const weeks = Array.from({ length: 53 }, (_, w) => Array.from({ length: 7 }, (_, d) => [new Date(start + (w * 7 + d) * 864e5).toISOString().slice(0, 10), rand() < 0.4 ? Math.ceil(rand() * 9) : 0]));
  return { commits: 320, pullRequests: 24, issues: 9, stars: 12, repos: 14, followers: 0, languages: { Python: { size: 60, color: "#3572A5" }, TypeScript: { size: 40, color: "#3178c6" } }, calendar: { total: weeks.flat().reduce((a, d) => a + d[1], 0), weeks } };
}

// ------------------------------------------------------------------ write everything
const links = [...cfg.links];
if (cfg.email) links.splice(1, 0, { label: "Email", logo: "mail", url: `mailto:${cfg.email}` });
const list = [
  ["header", header], ["about", about], ["projects", projectsHeading],
  ...cfg.projects.map((p, i) => [`project-${i + 1}`, (t) => project(t, p), p.url]),
  ["stack", stack], ["stats", stats], ["languages", languages], ["streak", streak],
  ...links.map((l) => [`link-${l.label.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`, (t) => link(t, l), l.url]),
  ["footer", footer],
];
const out = new URL("cards/", root);
await mkdir(out, { recursive: true });
const titles = {}, keep = new Set();
for (const [name, draw] of list) for (const theme of ["light", "dark"]) {
  const card = draw(theme);
  titles[name] = card.title;
  keep.add(`${name}-${theme}.svg`);
  await writeFile(new URL(`${name}-${theme}.svg`, out), await card.svg());
}
for (const f of await readdir(out)) if (!keep.has(f)) await rm(new URL(f, out));

const pic = (name, width) => {
  const url = list.find((c) => c[0] === name)[2];
  const p = `<picture><source media="(prefers-color-scheme: dark)" srcset="profile/cards/${name}-dark.svg"><img src="profile/cards/${name}-light.svg" width="${width}" alt="${esc(titles[name])}"></picture>`;
  return url ? `<a href="${esc(url)}">${p}</a>` : p;
};
const row = (names, width) => `<p align="center">\n${names.map((x) => "  " + pic(x, width)).join("\n")}\n</p>\n`;
const pairs = cfg.projects.map((_, i) => `project-${i + 1}`);
const readme = [
  "<!-- Made by profile/render.mjs. Edit profile/config.json, not this file. -->",
  row(["header"], "100%"), row(["about"], "100%"), row(["projects"], "100%"),
  ...Array.from({ length: Math.ceil(pairs.length / 2) }, (_, i) => row(pairs.slice(i * 2, i * 2 + 2), "49%")),
  row(["stack"], "100%"), row(["stats", "languages"], "49%"), row(["streak"], "100%"),
  row(links.map((l) => `link-${l.label.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`), "23%"), row(["footer"], "100%"),
  `<details>\n<summary>Text version</summary>\n\n**${cfg.fullName}** · ${cfg.role}  \n${cfg.location} · ${cfg.education} · **${cfg.status}**\n\n${cfg.projects.map((p) => `- **[${p.title}](${p.url})** (${p.language}): ${p.description} **${p.metric}**, ${p.metricLabel}.`).join("\n")}\n\n**Tools:** ${cfg.stack.map((x) => x.name).join(", ")}\n\n${links.map((l) => `[${l.label}](${l.url})`).join(" · ")}\n\n</details>\n`,
].join("\n");
await writeFile(new URL("../README.md", root), readme);
console.log(`Drew ${keep.size} cards ${real ? "from your GitHub data" : "with SAMPLE data (run the fetch first for real numbers)"} and wrote README.md.`);
