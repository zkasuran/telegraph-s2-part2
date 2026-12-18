// Language model access for the AI routes. The key lives in the GMI_API_KEY environment variable of the deployment.
import { postJson, clip } from "./util.mjs";

const URL_CHAT = process.env.LLM_BASE_URL || "https://api.gmi-serving.com/v1/chat/completions";
export const MODEL = process.env.LLM_MODEL || "Qwen/Qwen3.8-Flash";

// A small guard so a public URL cannot burn the budget: calls per instance per hour and per client per hour.
const hits = { total: [], byIp: new Map() };
const HOURLY_TOTAL = Number(process.env.LLM_HOURLY_TOTAL || 1500);
const HOURLY_PER_IP = Number(process.env.LLM_HOURLY_PER_IP || 900);
export function allow(ip) {
  const now = Date.now(), cut = now - 3600e3;
  hits.total = hits.total.filter((t) => t > cut);
  const mine = (hits.byIp.get(ip) || []).filter((t) => t > cut);
  if (hits.total.length >= HOURLY_TOTAL || mine.length >= HOURLY_PER_IP) return false;
  hits.total.push(now); mine.push(now); hits.byIp.set(ip, mine);
  if (hits.byIp.size > 500) for (const [k, v] of hits.byIp) if (!v.some((t) => t > cut)) hits.byIp.delete(k);
  return true;
}

export function llmReady() { return !!process.env.GMI_API_KEY; }

export function stripThink(s) {
  return String(s || "").replace(/<think>[\s\S]*?<\/think>/gi, "").replace(/^\s*<think>[\s\S]*$/i, "").trim();
}

export async function chat({ system, user, maxTokens = 500, temperature = 0.2, timeout = 14000, model = MODEL, json = false }) {
  if (!llmReady()) throw Object.assign(new Error("no_llm_key"), { code: "no_llm_key" });
  const body = { model, messages: [{ role: "system", content: system }, { role: "user", content: user }], max_tokens: maxTokens, temperature, reasoning_effort: "none", chat_template_kwargs: { enable_thinking: false } };
  if (json) body.response_format = { type: "json_object" };
  const d = await postJson(URL_CHAT, body, { timeout, headers: { authorization: `Bearer ${process.env.GMI_API_KEY}` } });
  const text = stripThink(d?.choices?.[0]?.message?.content);
  if (!text) throw Object.assign(new Error("empty_completion"), { code: "empty_completion" });
  return { text, model: d.model || model, usage: d.usage || null };
}

export function parseJsonLoose(text) {
  let body = String(text).trim();
  const fence = /^```(?:json)?\s*([\s\S]*?)\s*```$/i.exec(body);
  if (fence) body = fence[1].trim();
  for (const c of [body, body.slice(Math.max(0, body.indexOf("{")), body.lastIndexOf("}") + 1)]) {
    try { return JSON.parse(c); } catch { /* try the next candidate */ }
  }
  return null;
}

export const clipText = clip;
