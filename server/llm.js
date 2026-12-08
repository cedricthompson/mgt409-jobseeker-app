// Calls the course model (via Portkey, or directly at OpenAI with an OpenAI key), caches answers, and tracks token use.
import { createHash } from "node:crypto";
import { mkdirSync, appendFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { repoRoot } from "./env.js";
import { HONEY } from "./security.js";
import Anthropic from "@anthropic-ai/sdk";

const BASE_URL = process.env.PORTKEY_BASE_URL || "https://api.portkey.ai/v1";
const MODEL = process.env.MODEL || "gpt-6-luna";
const OPENAI_URL = process.env.OPENAI_BASE_URL || "https://api.openai.com/v1";

// Two ways to reach the model, both allowed by the course: the course key through Portkey (PORTKEY_API_KEY), or an
// OpenAI key (OPENAI_API_KEY) straight to OpenAI. Portkey is tried first; if it rejects its key (for example, an
// expired course key) or there is none, the OpenAI key is used, and the one that worked is remembered.
// Since December 2026 ForeSIGHT runs on Claude when ANTHROPIC_API_KEY is set (the course key ended); that route is tried first.
const ROUTES = {
  anthropic: () => process.env.ANTHROPIC_API_KEY && { claude: true },
  portkey: () => process.env.PORTKEY_API_KEY && { url: `${BASE_URL}/chat/completions`, headers: { "x-portkey-api-key": process.env.PORTKEY_API_KEY } },
  openai: () => process.env.OPENAI_API_KEY && { url: `${OPENAI_URL}/chat/completions`, headers: { Authorization: `Bearer ${process.env.OPENAI_API_KEY}` } },
};
let preferred = "anthropic";
const routeOrder = () => [preferred, ...Object.keys(ROUTES).filter((r) => r !== preferred)].filter((r) => ROUTES[r]());
export const modelRoute = () => routeOrder()[0] || "none";
const CLAUDE_MODEL = process.env.CLAUDE_MODEL || "claude-opus-5-5";
const activeModel = () => (modelRoute() === "anthropic" ? CLAUDE_MODEL : MODEL);

// ---- Claude route ----
// The coaches build OpenAI-style requests (system messages, image_url and file parts, a JSON mode, reasoning_effort).
// This turns one into a Claude Messages request and the reply back into the OpenAI shape, so no coach has to change.
let claudeClient;
// A whole class asks at once, so busy replies (429 rate limit, 529 overloaded) are retried more patiently: the SDK waits
// as long as the API asks between tries. In the Dec 4 class with about 40 people, 2 retries were not enough.
const claude = () => (claudeClient ??= new Anthropic({ maxRetries: 5, timeout: 120e3 }));
function dataUrl(url) {
  const m = /^data:([^;,]+);base64,(.*)$/s.exec(String(url));
  return m ? { media_type: m[1], data: m[2] } : null;
}
function toClaudePart(p) {
  if (typeof p === "string") return { type: "text", text: p };
  if (p.type === "text") return { type: "text", text: p.text };
  if (p.type === "image_url") {
    const d = dataUrl(p.image_url?.url);
    return d ? { type: "image", source: { type: "base64", ...d } } : { type: "image", source: { type: "url", url: p.image_url.url } };
  }
  if (p.type === "file") {
    const d = dataUrl(p.file?.file_data);
    return { type: "document", source: { type: "base64", media_type: "application/pdf", data: d ? d.data : p.file.file_data } };
  }
  return { type: "text", text: JSON.stringify(p) };
}
// "none" (the matcher's quick pick) and "low" both map to Claude's lowest effort; Opus 5.5 always thinks a little.
const CLAUDE_EFFORT = { none: "low", minimal: "low", low: "low", medium: "medium", high: "high" };
// The first complete {...} in a reply. Claude sometimes adds a note or a second object after the JSON, which made
// JSON.parse fail ("Unexpected non-whitespace character after JSON"); braces inside strings are skipped.
export function firstJsonObject(text) {
  const start = text.indexOf("{");
  if (start < 0) return text;
  let depth = 0, inString = false, escaped = false;
  for (let i = start; i < text.length; i++) {
    const c = text[i];
    if (inString) { if (escaped) escaped = false; else if (c === "\\") escaped = true; else if (c === '"') inString = false; continue; }
    if (c === '"') inString = true;
    else if (c === "{") depth++;
    else if (c === "}" && --depth === 0) return text.slice(start, i + 1);
  }
  return text.slice(start);
}

async function callClaude(body) {
  const system = [];
  const messages = [];
  for (const m of body.messages) {
    if (m.role === "system") { system.push(typeof m.content === "string" ? m.content : m.content.map((p) => p.text || "").join("\n")); continue; }
    const content = typeof m.content === "string" ? m.content : m.content.map(toClaudePart);
    messages.push({ role: m.role === "assistant" ? "assistant" : "user", content });
  }
  if (!messages.length || messages[0].role !== "user") messages.unshift({ role: "user", content: "(The conversation starts here.)" });
  // Claude Opus 5.5 refuses a conversation that ends with the coach's own message ("assistant message prefill", 400).
  // That happened when an answer finished the basics (often the target pay, the last one asked, e.g. "$20 an hour"):
  // Maya's reply was added to the chat and Theo was asked to continue it (orchestrator.js). Seen in the Dec 4 class.
  if (messages.at(-1).role === "assistant") messages.push({ role: "user", content: "(Please continue.)" });
  // Claude has no JSON switch, so the instruction says it; the reply is trimmed to the JSON object below.
  if (body.response_format?.type === "json_object") system.push("Reply with one valid JSON object only: no code fences, no text before or after it.");
  let msg;
  try {
    msg = await claude().beta.messages.create({
      model: CLAUDE_MODEL,
      max_tokens: 16000,
      system: system.join("\n\n"),
      messages,
      output_config: { effort: CLAUDE_EFFORT[body.reasoning_effort] || process.env.CLAUDE_EFFORT || "low" },
      // If Claude's safety check declines a request, the API retries it on a fallback model in the same call.
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
    });
  } catch (err) {
    if (err instanceof Anthropic.APIError) return { ok: false, status: err.status ?? 500, text: async () => err.message };
    throw err;
  }
  if (msg.stop_reason === "refusal") return { ok: false, status: 400, text: async () => "content_filter: the request was declined" };
  let text = msg.content.filter((b) => b.type === "text").map((b) => b.text).join("").trim();
  if (body.response_format?.type === "json_object") text = firstJsonObject(text);
  const u = msg.usage || {};
  const usage = {
    prompt_tokens: (u.input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0),
    completion_tokens: u.output_tokens ?? 0,
    prompt_tokens_details: { cached_tokens: u.cache_read_input_tokens ?? 0 },
  };
  return { ok: true, status: 200, json: async () => ({ choices: [{ message: { content: text } }], usage }) };
}

async function callModel(body) {
  const order = routeOrder();
  if (!order.length) throw new Error("No model key: add ANTHROPIC_API_KEY (or PORTKEY_API_KEY / OPENAI_API_KEY) to .env (see .env.example).");
  let res;
  for (const [i, name] of order.entries()) {
    const route = ROUTES[name]();
    if (route.claude) res = await callClaude(body);
    else res = await fetch(route.url, { method: "POST", headers: { "Content-Type": "application/json", ...route.headers }, body: JSON.stringify(body) });
    if (res.ok) { preferred = name; return res; }
    // Only a rejected key moves on to the other route; any other error is reported as it is.
    if (![401, 403].includes(res.status) || i === order.length - 1) return res;
    console.warn(`${name} rejected its key (${res.status}); trying ${order[i + 1]}.`);
  }
  return res;
}

// Token tracking for the tokenomics section of the report: totals, per agent, and
// per applicant session. Every call is also appended to logs/tokens.jsonl.
// "cached" counts answers served from our cache (0 tokens spent) and the tokens that saved.
const LOG_DIR = resolve(repoRoot, "server", "logs");
mkdirSync(LOG_DIR, { recursive: true });
const emptyTally = () => ({ calls: 0, prompt_tokens: 0, completion_tokens: 0, provider_cached_tokens: 0, cache_hits: 0, tokens_saved: 0 });
export const usage = { total: emptyTally(), byAgent: {}, bySession: {} };

function record(agent, session, u, hit = false) {
  const p = u?.prompt_tokens ?? 0, c = u?.completion_tokens ?? 0, pc = u?.prompt_tokens_details?.cached_tokens ?? 0;
  for (const t of [usage.total, (usage.byAgent[agent] ??= emptyTally()), (usage.bySession[session] ??= emptyTally())]) {
    t.calls++;
    if (hit) { t.cache_hits++; t.tokens_saved += p + c; }
    else { t.prompt_tokens += p; t.completion_tokens += c; t.provider_cached_tokens += pc; }
  }
  appendFileSync(resolve(LOG_DIR, "tokens.jsonl"), JSON.stringify({
    time: new Date().toISOString(), agent, session, cache_hit: hit,
    prompt_tokens: hit ? 0 : p, completion_tokens: hit ? 0 : c, provider_cached_tokens: hit ? 0 : pc, tokens_saved: hit ? p + c : 0,
  }) + "\n");
}

// Answer cache: the same agent instructions + the same input return the saved answer instead of
// calling the model again (for example, reopening matches for an unchanged profile).
// Kept on disk so it survives restarts; entries expire after CACHE_HOURS.
const CACHE_FILE = resolve(LOG_DIR, "llm-cache.json");
const cache = existsSync(CACHE_FILE) ? JSON.parse(readFileSync(CACHE_FILE, "utf8")) : {};
const cacheKey = (body) => createHash("sha256").update(JSON.stringify(body)).digest("hex");

// `effort` ("low" | "medium" | "high") limits how long the model thinks before answering.
// Hidden thinking was most of the Job Matcher's ~40 seconds, and ranking a short list doesn't need it.
// If the model rejects the setting, the call is retried without it and the setting is skipped from then on.
let effortSupported = true;
let effortError = null;
// Shown on /api/health: which model answers, and whether the speed setting is being used.
export const modelStatus = () => ({ model: activeModel(), route: modelRoute(), effort: effortSupported ? "used" : `off: ${effortError}` });

// What the applicant sees when the model can't answer. Plain words, no codes.
const BUSY = "ForeSIGHT is very busy right now. Please wait a minute, then try again.";
const TRY_AGAIN = "That didn't work this time. Please try again.";
const parses = (text) => { try { JSON.parse(text); return true; } catch { return false; } };

export async function chat(messages, { json = false, agent = "other", session = "anonymous", useCache = true, effort, retry = false } = {}) {
  const body = { model: activeModel(), messages, ...(json && { response_format: { type: "json_object" } }),
    ...(effort && effortSupported && { reasoning_effort: effort }) };
  const key = cacheKey(body);
  const hit = useCache && cache[key];
  const hours = Number(process.env.CACHE_HOURS ?? 24); // read per call, so scripts can turn the cache off
  if (hit && Date.now() - hit.at < hours * 3600e3) {
    record(agent, session, hit.usage, true);
    return { text: hit.text, usage: hit.usage, cached: true };
  }

  const res = await callModel(body);
  if (!res.ok) {
    const detail = await res.text();
    if (body.reasoning_effort && res.status === 400 && /reasoning/i.test(detail)) {
      effortSupported = false;
      effortError = detail.slice(0, 200);
      console.warn(`Model doesn't accept reasoning_effort; continuing without it. ${detail.slice(0, 200)}`);
      return chat(messages, { json, agent, session, useCache });
    }
    if (detail.includes("content_filter")) throw Object.assign(new Error("I can't help with that request. Please rephrase it as a question about your job search."), { code: "content_filter", status: 400 });
    // The applicant sees a plain message; the technical detail goes to the server log only.
    console.error(`Model call failed (${res.status}) for ${agent}: ${String(detail).slice(0, 300)}`);
    if (res.status === 429 || res.status >= 500) throw Object.assign(new Error(BUSY), { status: 503 });
    throw Object.assign(new Error(TRY_AGAIN), { status: 502 });
  }

  const data = await res.json();
  const text = data.choices[0].message.content;
  // A JSON reply that doesn't parse (cut off, or with extra words) is asked for once more, without the cache, instead
  // of showing the applicant "Unexpected token ...". Every agent parses the text it gets back, so it must be clean.
  if (json && !parses(text)) {
    if (retry) {
      console.error(`${agent} reply was not valid JSON twice: ${String(text).slice(0, 200)}`);
      throw Object.assign(new Error(TRY_AGAIN), { status: 502 });
    }
    console.warn(`${agent} reply was not valid JSON; asking again.`);
    return chat(messages, { json, agent, session, useCache: false, effort, retry: true });
  }
  // Booby trap B3: every coach's instructions hide a canary code (security.js). It can only appear in a reply if the
  // model is repeating its instructions, so the reply is stopped and the caller is flagged (see index.js).
  if (String(text).includes(HONEY.canary)) throw Object.assign(new Error("Prompt leak stopped."), { code: "canary", agent, status: 400 });
  record(agent, session, data.usage);
  if (useCache) {
    cache[key] = { at: Date.now(), text, usage: data.usage };
    writeFileSync(CACHE_FILE, JSON.stringify(cache));
  }
  return { text, usage: data.usage, cached: false };
}
