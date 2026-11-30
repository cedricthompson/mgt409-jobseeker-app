// Marcus's voice: natural-sounding speech from ElevenLabs (https://elevenlabs.io), so the interview practice doesn't
// sound like a robot. Needs ELEVENLABS_API_KEY; without it (or if the service fails) the app falls back to the device's
// best built-in voice. The key stays on the server. Optional: ELEVENLABS_VOICE_ID to choose the voice,
// ELEVENLABS_MODEL to choose the model.
import { createHash } from "node:crypto";

const API = "https://api.elevenlabs.io/v1";
const MODEL = () => process.env.ELEVENLABS_MODEL || "eleven_multilingual_v2";
export const voiceEnabled = () => !!process.env.ELEVENLABS_API_KEY;
// Shown on /api/health so a setup problem (wrong key permissions, plan limits) can be seen without the host's logs.
// ElevenLabs error messages never contain the key.
export const voiceStatus = { voice: null, last_ok: null, last_error: null };
const headers = () => ({ "xi-api-key": process.env.ELEVENLABS_API_KEY, "Content-Type": "application/json" });

// Without ELEVENLABS_VOICE_ID, pick a warm male voice from the account's voice list (Marcus is drawn as a man),
// checked once and remembered.
const PREFERRED = ["Brian", "Chris", "Eric", "Daniel", "Roger", "Will", "Adam", "Bill", "George"];
let voicePick = null;
async function voiceId() {
  if (process.env.ELEVENLABS_VOICE_ID) return process.env.ELEVENLABS_VOICE_ID;
  voicePick ??= (async () => {
    const res = await fetch(`${API}/voices`, { headers: headers(), signal: AbortSignal.timeout(10e3) });
    if (!res.ok) throw new Error(`ElevenLabs voices ${res.status}: ${(await res.text()).slice(0, 200)}`);
    const { voices = [] } = await res.json();
    const named = (n) => voices.find((v) => String(v.name || "").toLowerCase().startsWith(n.toLowerCase()));
    const pick = PREFERRED.map(named).find(Boolean) || voices[0];
    if (!pick) throw new Error("ElevenLabs returned no voices");
    console.log(`Marcus's voice: ${pick.name} (${pick.voice_id})`);
    voiceStatus.voice = pick.name;
    return pick.voice_id;
  })().catch((err) => {
    voicePick = null;
    voiceStatus.last_error = { at: new Date().toISOString(), message: String(err.message).slice(0, 300) };
    throw err;
  });
  return voicePick;
}

// The same line (a question asked again, "Try again") is only paid for once: recent audio is kept in memory,
// and two requests for the same line at once share one call.
const cache = new Map();
const MAX_CACHED = 300;
export async function speak(text) {
  const id = await voiceId();
  const key = createHash("sha256").update(`${id}:${MODEL()}:${text}`).digest("hex");
  if (cache.has(key)) {
    const hit = cache.get(key);
    cache.delete(key); cache.set(key, hit); // most recently used last
    return hit;
  }
  const job = (async () => {
    const res = await fetch(`${API}/text-to-speech/${encodeURIComponent(id)}?output_format=mp3_44100_128`, {
      method: "POST",
      headers: { ...headers(), Accept: "audio/mpeg" },
      body: JSON.stringify({ text, model_id: MODEL() }),
      signal: AbortSignal.timeout(20e3),
    });
    if (!res.ok) throw new Error(`ElevenLabs ${res.status}: ${(await res.text()).slice(0, 200)}`);
    return Buffer.from(await res.arrayBuffer());
  })();
  cache.set(key, job);
  job.then(() => { voiceStatus.last_ok = new Date().toISOString(); },
    (err) => { cache.delete(key); voiceStatus.last_error = { at: new Date().toISOString(), message: String(err.message).slice(0, 300) }; });
  while (cache.size > MAX_CACHED) cache.delete(cache.keys().next().value);
  return job;
}
