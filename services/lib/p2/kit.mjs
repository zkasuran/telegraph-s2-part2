// Shared helpers for the Season II Part 2 routes: search terms, year limits, small XML reading and formatting.
import { getJson, cached, UA, clip } from "../util.mjs";

export { getJson, cached, UA, clip };

const STOP = new Set(("please find show list search look up tell me give what which who whom whose is are was were do does did can could would should will " +
  "about regarding concerning papers paper articles article studies study research published peer reviewed latest recent most cited top from between since after before " +
  "the a an of in on to and or with that this these those for by how why when where there any some has have had be been it its their they than as at into over under " +
  "new current currently now today please explain describe summarize summarise give overview information info details data facts fact true false claim claims true? " +
  "verify check whether if says said say according is it really actually evidence supports support ").split(/\s+/));

// Search terms: quoted phrases stay whole, stop words go, at most `max` terms remain.
export const CT_STOP = new Set("phase phases trials trial recruiting recruit sponsors sponsor sponsored enrolling enrolled them whom currently status completed terminated ongoing active registered registration studies study who which are is".split(" "));

// extra: a Set of further stop words for one route
export function keywords(text, max = 8, extra = null) {
  const t = String(text || "").replace(/\(.*?\)/g, " ").replace(/\b(19|20)\d{2}\b/g, " ");
  const quoted = [...t.matchAll(/["\u201c]([^"\u201d]{3,60})["\u201d]/g)].map((m) => m[1].trim());
  const rest = t.replace(/["\u201c][^"\u201d]*["\u201d]/g, " ").replace(/[^\p{L}\p{N}\- ]+/gu, " ").split(/\s+/).filter(Boolean);
  const kept = [];
  for (const w of rest) {
    const lw = w.toLowerCase();
    if (STOP.has(lw) || (extra && extra.has(lw)) || lw.length < 2) continue;
    if (lw.includes("-") && lw.split("-").every((x) => !x || STOP.has(x))) continue;
    if (!kept.some((k) => k.toLowerCase() === lw)) kept.push(w);
  }
  return { phrases: quoted, terms: kept.slice(0, max), text: [...quoted.map((q) => `"${q}"`), ...kept.slice(0, max)].join(" ").trim() };
}

// Year limits and result count read from a request.
export function limits(text) {
  const o = { n: 5 };
  const yr = "(19[5-9]\\d|20[0-3]\\d)";
  let m;
  if ((m = new RegExp(`\\bbetween\\s+${yr}\\s+and\\s+${yr}\\b`, "i").exec(text)) || (m = new RegExp(`\\b${yr}\\s*(?:-|to|through|\u2013)\\s*${yr}\\b`, "i").exec(text))) { o.from = Number(m[1]); o.to = Number(m[2]); }
  else if ((m = new RegExp(`\\b(?:since|after|from)\\s+${yr}\\b`, "i").exec(text))) o.from = Number(m[1]);
  else if ((m = new RegExp(`\\bbefore\\s+${yr}\\b`, "i").exec(text))) o.to = Number(m[1]) - 1;
  else if ((m = new RegExp(`\\b(?:in|during|of)\\s+${yr}\\b`, "i").exec(text))) { o.from = Number(m[1]); o.to = Number(m[1]); }
  else if ((m = /\b(?:last|past)\s+(\d{1,2})\s+years?\b/i.exec(text))) o.from = new Date().getUTCFullYear() - Number(m[1]);
  else if (/\b(last|past)\s+year\b/i.test(text)) o.from = new Date().getUTCFullYear() - 1;
  if (/\b(?:recent|latest|newest)\b/i.test(text)) { o.recent = true; if (!o.from) o.from = new Date().getUTCFullYear() - 2; }
  const top = /\b(?:top|first|best)\s+(\d{1,2})\b/i.exec(text) || /\b(\d{1,2})\s+(?:papers|articles|studies|trials|results|stories)\b/i.exec(text);
  if (top) o.n = Math.min(10, Math.max(1, Number(top[1])));
  return o;
}

const dec1 = (s) => String(s ?? "").replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1").replace(/<[^>]+>/g, " ").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&amp;/g, "&").replace(/\s+/g, " ").trim();
export const decode = (s) => dec1(dec1(s));
export const tag = (xml, name) => decode((new RegExp(`<${name}[^>]*>([\\s\\S]*?)</${name}>`, "i").exec(xml) || [])[1]);
export const tags = (xml, name) => [...String(xml).matchAll(new RegExp(`<${name}[^>]*>([\\s\\S]*?)</${name}>`, "gi"))].map((m) => decode(m[1]));
export const blocks = (xml, name) => [...String(xml).matchAll(new RegExp(`<${name}[ >][\\s\\S]*?</${name}>`, "gi"))].map((m) => m[0]);

export async function getText(url, { timeout = 9000, headers = {}, retries = 1 } = {}) {
  let last;
  for (let i = 0; i <= retries; i++) {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), timeout);
    try {
      const res = await fetch(url, { headers: { "user-agent": UA, ...headers }, signal: ctl.signal });
      const text = await res.text();
      if (!res.ok) throw Object.assign(new Error(`http ${res.status}`), { status: res.status });
      return text;
    } catch (e) { last = e; if (i < retries) await new Promise((r) => setTimeout(r, 400 * (i + 1))); } finally { clearTimeout(timer); }
  }
  throw last;
}

export const cite = (authors) => {
  const a = (authors || []).filter(Boolean);
  const sur = (n) => String(n).trim().replace(/,.*$/, "").split(/\s+/).pop();
  return !a.length ? "Unknown authors" : a.length > 2 ? `${sur(a[0])} et al.` : a.length === 2 ? `${sur(a[0])} and ${sur(a[1])}` : sur(a[0]);
};
export const fmtN = (n) => Number(n).toLocaleString("en-US", { maximumFractionDigits: 0 });
