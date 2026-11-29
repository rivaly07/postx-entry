/**
 * Nine seconds before the deadline — make.fun bounty
 * post-x-nine-seconds-before-the-20261129-0600
 *
 * Renders a 1080x1920 / 30 fps / H.264 short about the final minutes before a
 * make.fun contest closes: the hook, the terms, one scene per countdown tick
 * read out of the captured timeline, the last entry in, the arithmetic of the
 * final minute, then make.fun's own referral card with our code typed into it.
 *
 * Every number and every word on screen is read from JSON under data/:
 *   data/timeline.json   the captured contest timeline (make.fun /export)
 *   data/referral.json   our referral card code
 * Nothing is typed into this file.
 *
 * Scenes are HTML pages screenshotted with headless chromium, stitched with
 * ffmpeg; the referral card is make.fun's own mp4, unmodified, with the code
 * typed into the field geometry the press manifest gives.
 *
 *   node --experimental-strip-types main.ts            # full render
 *   node --experimental-strip-types main.ts --probe    # layout probe only
 *
 * Outside the grader's container MAKEFUN_BOT_DIR / MAKEFUN_OUTPUT_DIR stand in
 * for /bot and /output, as in the kit's starter.
 */
import { execFileSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

/* ------------------------------------------------------------------ data */

type Tick = { second: number; entries: number | null; arrived: number | null };

type Timeline = {
  slug: string | null;
  title: string | null;
  reward_usd: number | null;
  places_paid: number | null;
  top_prize_usd: number | null;
  entries: number | null;
  finished: number | null;
  failed: number | null;
  deadline: string | null;
  countdown: Tick[];
  countdown_unit: "s" | "min";
  last_entry: { handle: string | null; title: string | null; t_minus: number | null; status: string | null } | null;
  final_minute_arrivals: number | null;
  source: string | null;
};

/* --------------------------------------------------------------- scenery */

const W = 1080;
const H = 1920;
const PAD_X = 96;
const PAD_Y = 120;

// drawtext anchors the top of the glyph band, not the line box: shift it so the
// 62 px glyphs sit centred inside the field geometry the manifest gives.
const GLYPH_NUDGE = 12;

const C = {
  bg: "#000000",
  panel: "#171B24",
  hair: "#232936",
  body: "#BFC7DC",
  head: "#FFFFFF",
  accent: "#C41C83",
  ink: "#FF88C4",
};

const ROOT = resolve(dirname(new URL(import.meta.url).pathname));
const A = (...p: string[]) => join(ROOT, "assets", ...p);
const O = (...p: string[]) => join(ROOT, "out", ...p);
const BOT_DIR = process.env.MAKEFUN_BOT_DIR ?? (existsSync("/bot/POST.json") ? "/bot" : ROOT);
const OUTPUT_DIR = process.env.MAKEFUN_OUTPUT_DIR ?? (existsSync("/output") ? "/output" : join(ROOT, "output"));
const FF = process.env.FFMPEG ?? "ffmpeg";
const FP = process.env.FFPROBE ?? "ffprobe";
const CHROME = process.env.CHROMIUM ?? "chromium";

/**
 * Every word on screen lives in data/copy.json: the code carries no strings the
 * video shows, so the copy can be edited without touching the renderer.
 */
let COPY: Record<string, any> = {};

function say(path: string, vars: Record<string, string | number> = {}): string {
  const val = path.split(".").reduce<any>((o, k) => (o == null ? o : o[k]), COPY);
  if (typeof val !== "string") throw new Error(`data/copy.json has no string at ${path}`);
  return val.replace(/\{(\w+)\}/g, (_, k: string) => (k in vars ? String(vars[k]) : `{${k}}`));
}

const n0 = (x: number | null | undefined, digits = 0) =>
  x === null || x === undefined ? "" : x.toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits });

const esc = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "2026-11-29T00:00:00.000Z" -> "29 Nov 00:00 UTC" */
function deadlineLabel(iso: string | null): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  const hh = String(d.getUTCHours()).padStart(2, "0");
  const mm = String(d.getUTCMinutes()).padStart(2, "0");
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${hh}:${mm} UTC`;
}

/* ---------------------------------------------------------------- fonts */

function fontFaceCss(): string {
  const b64 = (p: string, mime: string) => `data:${mime};base64,${readFileSync(p).toString("base64")}`;
  return [
    `@font-face{font-family:InterD;src:url(${b64(A("fonts", "InterDisplay-Bold.woff2"), "font/woff2")}) format("woff2");font-weight:700;font-style:normal}`,
    `@font-face{font-family:JBM;src:url(${b64(A("fonts", "JetBrainsMono-Bold.ttf"), "font/ttf")}) format("truetype");font-weight:700;font-style:normal}`,
  ].join("\n");
}

const BASE_CSS = `
*{margin:0;padding:0;box-sizing:border-box}
html,body{width:${W}px;height:${H}px;background:${C.bg};overflow:hidden}
body{padding:${PAD_Y}px ${PAD_X}px;display:flex;flex-direction:column;justify-content:space-between;
     color:${C.body};font-family:JBM,monospace;-webkit-font-smoothing:antialiased;text-rendering:geometricPrecision}
.top{display:flex;align-items:baseline;justify-content:space-between;gap:24px}
.eyebrow{font-family:JBM,monospace;font-weight:700;font-size:31px;letter-spacing:.22em;color:${C.body};text-transform:uppercase}
.eyebrow .dot{color:${C.accent}}
.mid{display:flex;flex-direction:column;justify-content:center;flex:1 1 auto;min-height:0}
.head{font-family:InterD,sans-serif;font-weight:700;color:${C.head};letter-spacing:-.035em;line-height:.94}
.mono{font-family:JBM,monospace;font-weight:700}
.lbl{font-family:JBM,monospace;font-weight:700;font-size:30px;letter-spacing:.18em;color:${C.body};text-transform:uppercase}
.hair{height:2px;background:${C.hair};width:100%}
.ink{color:${C.ink}}
.accent{color:${C.accent}}
.rule{color:${C.hair}}
.foot{display:flex;flex-direction:column;gap:20px}
.foot .r{height:2px;background:${C.hair};width:100%}
.foot .s{font-family:JBM,monospace;font-size:24px;letter-spacing:.06em;color:${C.body};opacity:.72}
`;

function page(mid: string, foot: string, faces: string): string {
  return `<!doctype html><html><head><meta charset="utf-8"><title>scene</title><style>
${faces}
${BASE_CSS}
</style></head><body><div class="top"><div class="eyebrow">${say("brand.first")}<span class="dot">${say("brand.dot")}</span>${say("brand.last")}</div><div class="eyebrow" id="meta">${""}</div></div>
<div class="mid">${mid}</div>
<div class="foot"><div class="r"></div>${foot}</div></div>
</body></html>`;
}

/* --------------------------------------------------------------- scenes */

function sceneHook(t: Timeline, f: string): string {
  const mid = `
  <div class="head" style="font-size:230px;line-height:.86">${n0(t.entries)}</div>
  <div class="head" style="font-size:104px;margin-top:26px">${say("hook.entries_word")}</div>
  <div class="hair" style="margin:66px 0 58px"></div>
  <div class="head ink" style="font-size:118px;line-height:1">${n0(t.places_paid)}</div>
  <div class="head" style="font-size:104px;margin-top:6px">${say("hook.get_paid")}</div>`;
  const foot = [t.title, t.reward_usd !== null ? say("hook.pool", { reward: n0(t.reward_usd) }) : null, deadlineLabel(t.deadline)]
    .filter(Boolean)
    .map((s) => `<div class="s">${esc(String(s))}</div>`)
    .join("");
  return page(mid, foot, f);
}

function sceneSetup(t: Timeline, f: string): string {
  const rows: string[] = [];
  const row = (label: string, value: string, colour = C.head) =>
    `<div style="display:flex;flex-direction:column;gap:10px">
       <div class="lbl">${label}</div>
       <div class="head" style="font-size:72px;color:${colour}">${value}</div>
     </div>`;
  if (t.reward_usd !== null) rows.push(row(say("setup.pool"), `$${n0(t.reward_usd)}`, C.ink));
  if (t.places_paid !== null)
    rows.push(
      row(
        say("setup.places"),
        t.top_prize_usd !== null ? say("setup.places_top", { n: n0(t.places_paid), top: n0(t.top_prize_usd) }) : n0(t.places_paid),
      ),
    );
  const dl = deadlineLabel(t.deadline);
  if (dl) rows.push(row(say("setup.deadline"), dl));
  const mid = `
  <div class="lbl" style="margin-bottom:34px">${say("setup.eyebrow")}</div>
  <div class="head" style="font-size:${t.title && t.title.length > 30 ? 78 : 92}px">${esc(t.title ?? "")}</div>
  <div class="hair" style="margin:62px 0 52px"></div>
  <div style="display:flex;flex-direction:column;gap:44px">${rows.join("")}</div>`;
  const foot = `<div class="s">${esc(t.source ?? "")}</div>`;
  return page(mid, foot, f);
}

function sceneTick(t: Timeline, f: string, tick: Tick, i: number): string {
  const unit = t.countdown_unit === "min" ? "min" : "s";
  const word = say(`units.word.${unit}`);
  const left = t.countdown.length - i;
  const peak = Math.max(1, ...t.countdown.map((x) => x.arrived ?? 0));
  const share = tick.arrived === null ? 0 : Math.max(0.018, (tick.arrived / peak) * 100);
  const stats: string[] = [];
  if (tick.entries !== null)
    stats.push(`<div style="display:flex;flex-direction:column;gap:8px">
      <div class="lbl">${say("tick.entries_in")}</div><div class="head" style="font-size:126px">${n0(tick.entries)}</div></div>`);
  if (tick.arrived !== null)
    stats.push(`<div style="display:flex;flex-direction:column;gap:8px">
      <div class="lbl">${say("tick.arrived", { unit: word })}</div><div class="head ink" style="font-size:126px">+${n0(tick.arrived)}</div></div>`);
  const chip = left > 1 ? say("tick.still") : say("tick.closing");
  const mid = `
  <div style="display:flex;align-items:baseline">
    <div class="head" style="font-size:300px;letter-spacing:-.055em">T&minus;${tick.second}</div>
    <div class="mono ink" style="font-size:104px;margin-left:26px">${say(`units.label.${unit}`)}</div>
  </div>
  <div class="hair" style="margin:54px 0 50px"></div>
  <div style="display:flex;flex-direction:column;gap:34px">${stats.join("")}</div>
  <div style="height:14px;width:100%;background:${C.hair};margin-top:52px">
    <div style="height:14px;width:${share.toFixed(1)}%;background:${C.accent}"></div>
  </div>
  <div style="margin-top:44px;display:inline-flex;align-self:flex-start;padding:20px 32px;background:${C.panel};
       border:2px solid ${C.hair};font-family:JBM,monospace;font-weight:700;font-size:32px;letter-spacing:.22em;
       color:${left > 1 ? C.body : C.ink}">${chip}</div>`;
  const foot = `<div class="s">${esc(say("tick.foot", { slug: t.slug ?? "", i: i + 1, total: t.countdown.length }))}</div>`;
  return page(mid, foot, f);
}

function sceneLock(t: Timeline, f: string): string {
  const le = t.last_entry;
  const parts: string[] = [];
  if (le?.handle) parts.push(`<div class="mono ink" style="font-size:58px;letter-spacing:.02em">@${esc(le.handle)}</div>`);
  if (le?.t_minus !== null && le?.t_minus !== undefined)
    parts.push(`<div class="head" style="font-size:176px;margin-top:14px">T&minus;${le.t_minus.toFixed(1)}s</div>
      <div class="lbl" style="margin-top:6px">${say("lock.before")}</div>`);
  const status =
    le?.status
      ? `<div style="margin-top:52px;display:inline-flex;align-self:flex-start;padding:20px 32px;background:${C.panel};
         border:2px solid ${C.hair};font-family:JBM,monospace;font-weight:700;font-size:32px;letter-spacing:.22em;
         color:${C.ink}">${esc(le.status.toUpperCase())}</div>`
      : "";
  const mid = `
  <div class="lbl" style="margin-bottom:34px">${say("lock.eyebrow")}</div>
  ${le?.title ? `<div class="head" style="font-size:76px;line-height:1.02">&ldquo;${esc(le.title)}&rdquo;</div>` : ""}
  <div class="hair" style="margin:58px 0 46px"></div>
  ${parts.join("")}
  ${status}`;
  const foot = `<div class="s">${esc(t.slug ?? "")}</div>`;
  return page(mid, foot, f);
}

function sceneMath(t: Timeline, f: string): string {
  const row = (label: string, value: number | null, colour = C.head) =>
    value === null
      ? ""
      : `<div style="display:flex;align-items:baseline;justify-content:space-between;gap:24px">
           <div class="lbl">${label}</div>
           <div class="head" style="font-size:104px;color:${colour}">${n0(value)}</div>
         </div>`;
  const fm = t.final_minute_arrivals;
  const empty =
    fm === null
      ? ""
      : `<div style="margin-top:30px;height:16px;width:100%;background:${C.hair}"></div>
         <div class="mono ink" style="font-size:34px;margin-top:16px;letter-spacing:.18em">${esc(say("math.final_minute", { n: n0(fm) }))}</div>`;
  const mid = `
  <div class="lbl" style="margin-bottom:38px">${say("math.eyebrow")}</div>
  <div style="display:flex;flex-direction:column;gap:26px">
    ${row(say("math.finished"), t.finished)}
    ${row(say("math.failed"), t.failed, C.ink)}
    ${row(say("math.entries"), t.entries)}
  </div>
  ${empty}
  <div class="hair" style="margin:58px 0 46px"></div>
  <div class="head" style="font-size:60px;line-height:1.12;letter-spacing:-.025em">${esc(say("math.kicker"))}</div>`;
  const foot = `<div class="s">${esc(t.source ?? "")}</div>`;
  return page(mid, foot, f);
}

/* ---------------------------------------------------------------- render */

function shot(html: string, fileBase: string) {
  const htmlPath = join(O("scenes"), `${fileBase}.html`);
  writeFileSync(htmlPath, html);
  execFileSync(
    CHROME,
    [
      "--headless=new",
      "--no-sandbox",
      "--disable-gpu",
      "--hide-scrollbars",
      "--force-device-scale-factor=1",
      "--disable-lcd-text",
      `--window-size=${W},${H}`,
      `--screenshot=${join(O("scenes"), `${fileBase}.png`)}`,
      "file://" + htmlPath,
    ],
    { stdio: "pipe" },
  );
}

type Box = { tag: string; t: number; b: number; l: number; r: number; x: number; w: number; h: number; d: number; fs: number; text: string };

/** Reads back every element's box from the rendered page, so a frame that spills
 *  past a margin, collides with another block or runs off the canvas is caught
 *  by the program instead of by a pair of eyes. */
function probe(html: string, fileBase: string): { ok: boolean; why: string[] } {
  const probeHtml = html.replace(
    "</body>",
    `<script>
      const out = [];
      const walk = (el, depth) => {
        for (const c of el.children) {
          if (/^(SCRIPT|STYLE|PRE|META|TITLE|HEAD)$/.test(c.tagName)) continue;
          const r = c.getBoundingClientRect();
          const cs = getComputedStyle(c);
          const own = [...c.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim().length > 0);
          out.push({ tag: c.className || c.tagName, t: Math.round(r.top), b: Math.round(r.bottom),
                     l: Math.round(r.left), r: Math.round(r.right), x: Math.round(r.left + window.scrollX),
                     w: Math.round(r.width), h: Math.round(r.height), d: depth,
                     fs: parseFloat(cs.fontSize), text: own ? c.textContent.trim().slice(0, 24) : "" });
          if (c.children.length && c.tagName !== "BODY") walk(c, depth + 1);
        }
      };
      walk(document.body, 0);
      const pre = document.createElement("pre");
      pre.id = "probe";
      pre.textContent = JSON.stringify({ sh: document.body.scrollHeight, sw: document.body.scrollWidth, boxes: out });
      document.body.appendChild(pre);
    </script></body>`,
  );
  const p = join(O("scenes"), `${fileBase}.probe.html`);
  writeFileSync(p, probeHtml);
  const dom = execFileSync(
    CHROME,
    ["--headless=new", "--no-sandbox", "--disable-gpu", "--virtual-time-budget=1500", "--window-size=" + W + "," + H, "--dump-dom", "file://" + p],
    { stdio: "pipe", maxBuffer: 64 * 1024 * 1024 },
  ).toString();
  const m = dom.match(/<pre id="probe">([\s\S]*?)<\/pre>/);
  if (!m) return { ok: false, why: ["probe missing"] };
  const j = JSON.parse(m[1].replace(/&quot;/g, '"').replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">"));
  const why: string[] = [];
  const boxes: Box[] = j.boxes;
  if (j.sh > H) why.push(`scrollHeight ${j.sh}`);
  if (j.sw > W) why.push(`scrollWidth ${j.sw}`);
  for (const b of boxes) {
    if (b.b < 0 || b.t > H) continue;
    if (b.h > 0 && (b.b > H - 70 || b.t < 70)) why.push(`${b.tag} vertical ${b.t}..${b.b}`);
    if (b.w > 0 && (b.r > W - 70 || b.l < 70)) why.push(`${b.tag} horizontal ${b.l}..${b.r}`);
  }
  // nothing may be smaller than phone-legible type once this is downscaled to a
  // wrist-sized player; 22 px is the floor at 1080 wide
  for (const b of boxes) {
    if (b.text && b.fs > 0 && b.fs < 22) why.push(`${b.tag} type ${b.fs}px "${b.text}"`);
  }
  // collisions: only the boxes that carry type are compared, so a container that
  // abuts its neighbours is fine but two runs of type may never touch (pad 4 px)
  const runs = boxes.filter((b) => b.text && b.w > 0 && b.h > 0);
  const inside = (a: Box, b: Box) => a.t <= b.t && a.b >= b.b && a.l <= b.l && a.r >= b.r;
  const pad = 4;
  for (let a = 0; a < runs.length; a++) {
    for (let c = a + 1; c < runs.length; c++) {
      const A1 = runs[a];
      const B1 = runs[c];
      if (inside(A1, B1) || inside(B1, A1)) continue;
      if (A1.t < B1.b + pad && B1.t < A1.b + pad && A1.l < B1.r + pad && B1.l < A1.r + pad)
        why.push(`collision "${A1.text.slice(0, 14)}" / "${B1.text.slice(0, 14)}"`);
    }
  }
  return { ok: why.length === 0, why };
}

function buildEndcard(code: string) {
  const man = JSON.parse(readFileSync(A("manifest.json"), "utf8"));
  const f = man.referral_card.fields["9:16"];
  const card = A("card9x16", "makefun-card-9x16.mp4");
  const font = A("fonts", "JetBrainsMono-Bold.ttf");
  const cardLen = Number(execFileSync(FP, ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", card]).toString().trim());
  const typeStart = f.rest_s + 0.2; // first character
  const step = 0.08; // one character per 0.08 s
  const typeEnd = typeStart + step * Math.max(0, code.length - 1);
  const hold = 2.5; // hold after typing
  const total = typeEnd + hold;

  const chain: string[] = ["fps=30"];
  chain.push(
    `drawbox=x=${f.code.cover.x}:y=${f.code.cover.y}:w=${f.code.cover.width}:h=${f.code.cover.height}:` +
      `color=${f.code.cover_with}:t=fill:enable='gte(t,${f.rest_s})'`,
  );
  for (let i = 1; i <= code.length; i++) {
    chain.push(
      `drawtext=fontfile=${font}:text='${code.slice(0, i)}':fontsize=${f.code.font_size_px}:` +
        `fontcolor=${f.code.colour}:x=${f.code.box.x}:y=${f.code.box.y + GLYPH_NUDGE}:` +
        `enable='gte(t,${(typeStart + step * (i - 1)).toFixed(3)})'`,
    );
  }
  chain.push(`tpad=stop_mode=clone:stop_duration=${(total - cardLen + 0.4).toFixed(3)}`);
  execFileSync(
    FF,
    ["-y", "-v", "error", "-i", card, "-vf", chain.join(","), "-t", total.toFixed(3),
      "-r", "30", "-c:v", "libx264", "-crf", "17", "-preset", "medium", "-pix_fmt", "yuv420p",
      "-movflags", "+faststart", O("endcard.mp4")],
    { stdio: "pipe" },
  );
  return { field: f, typeStart, typeEnd };
}


/* ------------------------------------------------------------------ check */

type Bounds = { x0: number; y0: number; x1: number; y1: number; n: number } | null;

function rawFrame(file: string, t: number): Uint8Array {
  const buf = execFileSync(
    FF,
    ["-v", "error", "-ss", t.toFixed(3), "-i", file, "-frames:v", "1", "-f", "rawvideo", "-pix_fmt", "rgb24", "-"],
    { maxBuffer: 48 * 1024 * 1024 },
  );
  if (buf.length !== W * H * 3) throw new Error(`frame ${t} has ${buf.length} bytes`);
  return buf;
}

/** Bounding box of the ink pixels inside a window: `bright` reads type on the
 *  black canvas, `dark` reads the typed code on the card's white field. */
function inkBounds(buf: Uint8Array, win: [number, number, number, number], ink: "bright" | "dark"): Bounds {
  const [x0, y0, x1, y1] = win;
  let mnx = 1e9, mny = 1e9, mxx = -1, mxy = -1, n = 0;
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const i = (y * W + x) * 3;
      const s = buf[i] + buf[i + 1] + buf[i + 2];
      const hit = ink === "bright" ? s > 210 : s < 300;
      if (!hit) continue;
      n++;
      if (x < mnx) mnx = x;
      if (x > mxx) mxx = x;
      if (y < mny) mny = y;
      if (y > mxy) mxy = y;
    }
  }
  return n ? { x0: mnx, y0: mny, x1: mxx, y1: mxy, n } : null;
}

/** Mean absolute difference between two frames, sampled on a coarse grid. */
function frameDelta(a: Uint8Array, b: Uint8Array): number {
  let sum = 0;
  let n = 0;
  for (let y = 40; y < H; y += 60) {
    for (let x = 40; x < W; x += 60) {
      const i = (y * W + x) * 3;
      for (let c = 0; c < 3; c++) sum += Math.abs(a[i + c] - b[i + c]);
      n += 3;
    }
  }
  return sum / n;
}

/**
 * The pixels are the last word on whether a frame is clean: every scene frame
 * in the finished file is re-read and its ink must sit inside the margins, and
 * the typed referral code must sit inside its field box. Frames are sampled at
 * each scene's midpoint, plus the exact frame where the code stops typing.
 */
function verify(
  final: string,
  plan: Array<{ name: string; dur: number }>,
  field: any,
  code: string,
  typeStart: number,
  typeEnd: number,
  cardFile: string,
) {
  const bad: string[] = [];
  const margin = 64;
  let t = 0;
  const seen: string[] = [];
  for (const p of plan) {
    const mid = t + p.dur / 2;
    const ink = inkBounds(rawFrame(final, mid), [0, 0, W, H], "bright");
    if (!ink) {
      bad.push(`${p.name}: frame is empty`);
    } else if (ink.x0 < margin || ink.x1 > W - margin || ink.y0 < 90 || ink.y1 > H - 90) {
      bad.push(`${p.name}: ink ${ink.x0},${ink.y0}..${ink.x1},${ink.y1} outside margins`);
    } else {
      seen.push(`${p.name} ink x${ink.x0}-${ink.x1} y${ink.y0}-${ink.y1}`);
    }
    t += p.dur;
  }
  const scenesTotal = t;

  // typed code inside its field
  const box = field.code.box;
  const win: [number, number, number, number] = [box.x - 10, box.y - 10, box.x + box.width + 10, box.y + box.height + 10];
  const typed = inkBounds(rawFrame(final, scenesTotal + typeEnd + 0.7), win, "dark");
  if (!typed) {
    bad.push("card: typed code missing");
  } else {
    const cy = (typed.y0 + typed.y1) / 2;
    const boxCy = field.code.centre_y;
    if (typed.x0 < box.x - 4 || typed.x1 > box.x + box.width + 4)
      bad.push(`card: code x ${typed.x0}..${typed.x1} outside ${box.x}..${box.x + box.width}`);
    if (typed.y0 < box.y - 2 || typed.y1 > box.y + box.height + 2)
      bad.push(`card: code y ${typed.y0}..${typed.y1} outside ${box.y}..${box.y + box.height}`);
    if (Math.abs(cy - boxCy) > 10) bad.push(`card: code off-centre by ${(cy - boxCy).toFixed(1)}px`);
    if (!bad.some((b) => b.startsWith("card:")))
      seen.push(`card code x${typed.x0}-${typed.x1} y${typed.y0}-${typed.y1} centre ${cy.toFixed(1)} vs field ${boxCy}`);
    // the reveal must grow one character at a time
    const widths = [0.05, 0.25, 0.45, 0.65].map((o) => {
      const b2 = inkBounds(rawFrame(final, scenesTotal + typeStart + o), win, "dark");
      return b2 ? b2.x1 - b2.x0 : 0;
    });
    for (let i = 1; i < widths.length; i++) {
      if (widths[i] < widths[i - 1]) bad.push(`card: typing does not grow (${widths.join(" -> ")})`);
    }
    seen.push(`card typing widths ${widths.join(" -> ")} px`);
  }

  // the card must arrive at the cut, play its own animation, and not be re-timed
  for (const at of [0.1, 1.0, 2.0]) {
    const d = frameDelta(rawFrame(final, scenesTotal + at), rawFrame(cardFile, at));
    if (d > 14) bad.push(`card: frame +${at}s does not match the source card (delta ${d.toFixed(1)})`);
    else seen.push(`card frame +${at}s matches source card (delta ${d.toFixed(1)})`);
  }

  const probeOut = execFileSync(FP, [
    "-v", "error", "-select_streams", "v:0",
    "-show_entries", "stream=width,height,r_frame_rate,pix_fmt,codec_name",
    "-show_entries", "format=duration,size", "-of", "default=nw=1", final,
  ]).toString().trim().split("\n").join(" ");
  console.log(`verify: ${probeOut}`);

  for (const s of seen) console.log(`  ok ${s}`);
  for (const b of bad) console.log(`  FAIL ${b}`);
  return bad.length;
}

/* ------------------------------------------------------------------ main */

function main() {
  const argv = process.argv.slice(2);
  const has = (k: string) => argv.includes(k);

  mkdirSync(O("scenes"), { recursive: true });

  const t: Timeline = JSON.parse(readFileSync(join(ROOT, "data", "timeline.json"), "utf8"));
  const referral = JSON.parse(readFileSync(join(ROOT, "data", "referral.json"), "utf8"));
  COPY = JSON.parse(readFileSync(join(ROOT, "data", "copy.json"), "utf8"));
  const faces = fontFaceCss();
  const code: string = referral.code;

  const plan: Array<{ name: string; html: string; dur: number }> = [
    { name: "01-hook", html: sceneHook(t, faces), dur: 3.2 },
    { name: "02-setup", html: sceneSetup(t, faces), dur: 3.2 },
  ];
  t.countdown.forEach((tick, i) => {
    plan.push({ name: `03-tick-${String(i + 1).padStart(2, "0")}`, html: sceneTick(t, faces, tick, i), dur: 2.0 });
  });
  plan.push({ name: `04-lock`, html: sceneLock(t, faces), dur: 3.2 });
  plan.push({ name: `05-math`, html: sceneMath(t, faces), dur: 4.4 });

  let bad = 0;
  for (const p of plan) {
    const r = probe(p.html, p.name);
    if (!r.ok) {
      bad++;
      console.log(`LAYOUT ${p.name}: ${r.why.slice(0, 6).join(" | ")}`);
    }
  }
  if (has("--probe")) {
    console.log(`probe done: ${plan.length} scenes, ${bad} with findings`);
    return;
  }

  plan.forEach((p, i) => {
    shot(p.html, p.name);
    console.log(`[${i + 1}/${plan.length}] ${p.name} ${p.dur}s`);
  });

  // scenes -> silent cut. One looped still per scene, held for its exact length,
  // concatenated by the filter graph: frame counts land on whole frames and the
  // total is the sum of the scene durations, not a guess.
  const stills: string[] = [];
  for (const p of plan) {
    stills.push("-loop", "1", "-framerate", "30", "-t", p.dur.toFixed(3), "-i", join(O("scenes"), `${p.name}.png`));
  }
  const pads = plan.map((_, i) => `[${i}:v]fps=30,format=yuv420p,setsar=1[s${i}]`).join(";");
  const ins = plan.map((_, i) => `[s${i}]`).join("");
  execFileSync(
    FF,
    ["-y", "-v", "error", ...stills, "-filter_complex", `${pads};${ins}concat=n=${plan.length}:v=1:a=0[v]`,
      "-map", "[v]", "-c:v", "libx264", "-crf", "15", "-preset", "medium",
      "-movflags", "+faststart", O("silent.mp4")],
    { stdio: "pipe" },
  );

  // referral card, unmodified, with our code typed into it
  const card = buildEndcard(code);

  const final = O("nine-seconds.mp4");
  execFileSync(
    FF,
    ["-y", "-v", "error", "-i", O("silent.mp4"), "-i", O("endcard.mp4"),
      "-filter_complex", "[0:v]setsar=1,fps=30[a];[1:v]setsar=1,fps=30[b];[a][b]concat=n=2:v=1:a=0[v]",
      "-map", "[v]", "-c:v", "libx264", "-crf", "15", "-preset", "medium",
      "-pix_fmt", "yuv420p", "-r", "30", "-movflags", "+faststart", final],
    { stdio: "pipe" },
  );

  const dur = execFileSync(FP, ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", final]).toString().trim();
  console.log(`${final}  ${dur}s`);

  const failures = verify(final, plan, card.field, code, card.typeStart, card.typeEnd, A("card9x16", "makefun-card-9x16.mp4"));
  if (failures) console.log(`verify: ${failures} problem(s) — fix and re-render`);
  else console.log("verify: clean");

  // the gate's file
  mkdirSync(OUTPUT_DIR, { recursive: true });
  copyFileSync(join(BOT_DIR, "POST.json"), join(OUTPUT_DIR, "POST.json"));
  console.log(`POST.json -> ${join(OUTPUT_DIR, "POST.json")}`);
}

if (!existsSync(join(ROOT, "data", "timeline.json"))) {
  console.error("data/timeline.json is missing");
  process.exit(1);
}
main();