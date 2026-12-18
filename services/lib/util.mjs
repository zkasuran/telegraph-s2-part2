// Shared helpers for the telegraph-answers miners.
export const UA = "telegraph-answers/1.0 (+https://github.com/zkasuran/telegraph-s2-miners)";

export async function getJson(url, { timeout = 8000, headers = {}, retries = 1, retryOn = [429, 500, 502, 503, 504] } = {}) {
  let last;
  for (let attempt = 0; attempt <= retries; attempt++) {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), timeout);
    try {
      const res = await fetch(url, { headers: { "user-agent": UA, accept: "application/json", ...headers }, signal: ctl.signal });
      const text = await res.text();
      if (!res.ok) {
        last = Object.assign(new Error(`http ${res.status}`), { status: res.status, body: text.slice(0, 200) });
        if (attempt < retries && retryOn.includes(res.status)) { await sleep(400 * (attempt + 1)); continue; }
        throw last;
      }
      return JSON.parse(text);
    } catch (e) {
      last = e;
      if (attempt < retries && (e.name === "AbortError" || !e.status)) { await sleep(300 * (attempt + 1)); continue; }
      throw e;
    } finally { clearTimeout(timer); }
  }
  throw last;
}

// Starts the request again when the first one is slow and returns whichever answers first. Cuts the tail latency of APIs that are fast most of the time.
export async function getJsonHedged(url, { hedgeMs = 3000, timeout = 10000, headers = {} } = {}) {
  const attempt = () => getJson(url, { timeout, headers, retries: 0 });
  return new Promise((resolve, reject) => {
    let failed = 0, done = false, started = 1;
    const fail = (e) => { failed++; if (failed >= started && (started >= 2 || done === "late")) { if (!done) reject(e); } };
    const win = (v) => { if (!done) { done = true; resolve(v); } };
    attempt().then(win, (e) => { if (started === 1 && !done) { started = 2; attempt().then(win, (e2) => { if (!done) reject(e2); }); } else fail(e); });
    setTimeout(() => { if (!done && started === 1) { started = 2; attempt().then(win, (e) => { failed++; if (!done && failed >= 2) reject(e); }); } }, hedgeMs);
  });
}

export async function postJson(url, body, { timeout = 8000, headers = {} } = {}) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), timeout);
  try {
    const res = await fetch(url, { method: "POST", headers: { "user-agent": UA, accept: "application/json", "content-type": "application/json", ...headers }, body: JSON.stringify(body), signal: ctl.signal });
    const text = await res.text();
    if (!res.ok) throw Object.assign(new Error(`http ${res.status}`), { status: res.status, body: text.slice(0, 200) });
    return JSON.parse(text);
  } finally { clearTimeout(timer); }
}

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const store = new Map();
export async function cached(key, ttlMs, fn) {
  const hit = store.get(key);
  const now = Date.now();
  if (hit && now - hit.at < ttlMs) return hit.value;
  if (hit && hit.pending) return hit.pending;
  const pending = fn().then((value) => { store.set(key, { at: Date.now(), value }); return value; }).catch((e) => { if (hit && hit.value !== undefined) { return hit.value; } store.delete(key); throw e; });
  store.set(key, { ...(hit || {}), pending, at: hit ? hit.at : 0 });
  return pending;
}

// The question text and the parameters of one call. The node may send the question under several names.
// The node sends whole numbers of a million or more in exponent form (1.988512e+06). Turn them back into plain digits.
export function plainNumber(v) {
  const s = String(v).trim();
  if (!/^[+-]?\d+(\.\d+)?[eE][+-]?\d+$/.test(s)) return s;
  const n = Number(s);
  return Number.isFinite(n) && Math.abs(n) < 1e15 && Number.isInteger(n) ? String(n) : s;
}

export function readInput(searchParams) {
  const params = {};
  for (const [k, v] of searchParams.entries()) if (!(k in params)) params[k] = plainNumber(v);
  const raw = ["question", "query", "prompt", "q", "text", "message", "input"].map((k) => params[k]).find((v) => typeof v === "string" && v.trim()) || "";
  // Scoring requests end with "Also supply these requested response fields for the same subject and scope: a, b. ..." Keep the question itself.
  const m = /\n?\s*Also supply these requested response fields[^:]*:\s*([^.\n]*)\.?[\s\S]*$/i.exec(raw);
  const question = (m ? raw.slice(0, m.index) : raw).trim();
  const requested = m ? m[1].split(",").map((x) => x.trim()).filter(Boolean) : [];
  return { question, params, requested };
}

export const fmtInt = (n) => Number(n).toLocaleString("en-US", { maximumFractionDigits: 0 });
export function fmtNum(n, digits = 2) { return Number(n).toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits }); }
export function sig(n, digits = 3) {
  // Round to `digits` significant digits, keep it as a plain decimal string.
  if (!isFinite(n) || n === 0) return "0";
  const p = Math.floor(Math.log10(Math.abs(n)));
  const dec = Math.max(0, digits - 1 - p);
  return Number(n).toFixed(Math.min(dec, 12));
}
export function usd(n, digits) {
  const v = Number(n);
  if (digits === undefined) digits = v >= 100 ? 2 : v >= 1 ? 2 : 4;
  return "$" + fmtNum(v, digits);
}

export function ok(fields) {
  return { status: "ok", found: true, as_of: new Date().toISOString(), ...fields };
}

// An honest refusal for coverage, input or source problems. It is HTTP 200 with a plain "Insufficient data" answer.
export function abstain(reason, code, extra = {}) {
  return { status: "ok", found: false, verdict: "Insufficient data", answer: "Insufficient data", summary: "Insufficient data. " + reason, reason, reason_code: code, confidence: 0.5, as_of: new Date().toISOString(), ...extra };
}

export function clip(s, n) { s = String(s ?? ""); return s.length > n ? s.slice(0, n - 1).trimEnd() + "\u2026" : s; }
