// Marcus's voice in the app. Each line comes signed from the server ({text, sig}); the server turns it into natural
// speech with ElevenLabs (server/voice.js). If that isn't set up, is slow, or fails, the device's most natural built-in
// voice reads it instead (Edge "Natural" and "Online" voices, Apple "Premium" or "Enhanced" voices, Google voices).
import * as Speech from 'expo-speech';
import { Platform } from 'react-native';
import { API_URL, session } from './api';

export type Say = { text: string; sig: string };

const web = Platform.OS === 'web' && typeof window !== 'undefined';
let player: HTMLAudioElement | null = null;
let serverVoice = true; // false once the server says no voice service is set up
let turn = 0; // the newest request wins; older ones stop quietly
const audioFor = new Map<string, Promise<string | null>>(); // text -> playable URL (or null)

// A tiny silent sound. iPhones only let a page play audio it started from a tap, so the first tap (Start) plays this
// on the one player the page reuses, and later lines can then play after they finish downloading.
const SILENT = 'data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQAAAAA=';
export function unlockAudio() {
  if (!web || typeof Audio === 'undefined') return;
  if (!player) player = new Audio();
  if (!player.src) { player.src = SILENT; player.play().catch(() => {}); }
  window.speechSynthesis?.getVoices(); // starts loading the built-in voice list
}

// Fetches (once) the natural voice for a line. Called early for the next line, so it's ready when needed.
export function prepare(line?: Say): Promise<string | null> {
  if (!line || !web || !serverVoice) return Promise.resolve(null);
  if (!audioFor.has(line.text)) {
    const job = fetch(`${API_URL}/api/voice`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ session, text: line.text, sig: line.sig }), signal: AbortSignal.timeout(15000),
    })
      .then(async (res) => {
        if (res.status === 404) { serverVoice = false; return null; }
        if (!res.ok) return null;
        return URL.createObjectURL(await res.blob());
      })
      .catch(() => null);
    audioFor.set(line.text, job);
    job.then((url) => { if (!url) audioFor.delete(line.text); }); // try again next time
  }
  return audioFor.get(line.text)!;
}

export function stopVoice() {
  turn++;
  if (player && player.src !== SILENT) player.pause();
  Speech.stop();
}

export async function say(line: Say | undefined, language = 'en-US') {
  if (!line?.text) return;
  stopVoice();
  const mine = ++turn;
  const url = await Promise.race([prepare(line), new Promise<null>((r) => setTimeout(() => r(null), 8000))]);
  if (mine !== turn) return; // something newer started, or the applicant tapped Speak
  if (url && player) {
    player.src = url;
    try { await player.play(); return; } catch { /* blocked or failed: use the built-in voice */ }
  }
  if (mine === turn) builtIn(line.text, language);
}

// The most natural built-in voice for the language, chosen once.
let chosen: SpeechSynthesisVoice | null | undefined;
function bestVoice(language: string): SpeechSynthesisVoice | null {
  if (chosen !== undefined) return chosen;
  const all = window.speechSynthesis?.getVoices() || [];
  if (!all.length) return null; // not loaded yet; try again next time
  const lang = language.slice(0, 2).toLowerCase();
  // Apple ships many novelty and old robotic voices (Ralph, Zarvox, Bells...) alongside good ones, so those rank last.
  const NOVELTY = /^(albert|bad news|bahh|bells|boing|bubbles|cellos|fred|good news|jester|junior|organ|ralph|superstar|trinoids|whisper|wobble|zarvox|kathy|grandma|grandpa|rocko|sandy|shelley|eddy|flo|reed)\b/i;
  const score = (v: SpeechSynthesisVoice) =>
    (v.lang.toLowerCase().startsWith(lang) ? 100 : 0) + (v.lang === language ? 5 : 0) +
    (/natural|neural/i.test(v.name) ? 40 : 0) + (/online/i.test(v.name) ? 20 : 0) +
    (/premium|enhanced|siri/i.test(v.name) ? 30 : 0) + (/google/i.test(v.name) ? 15 : 0) +
    (/^(samantha|alex|aaron|nicky|evan|zoe|tom|ava|allison|susan)\b/i.test(v.name) ? 10 : 0) +
    (/andrew|brian|guy|christopher|eric|davis|roger/i.test(v.name) ? 3 : 0) - (NOVELTY.test(v.name) ? 80 : 0);
  chosen = [...all].sort((a, b) => score(b) - score(a))[0] || null;
  return chosen;
}
function builtIn(text: string, language: string) {
  if (web && window.speechSynthesis && typeof SpeechSynthesisUtterance !== 'undefined') {
    const u = new SpeechSynthesisUtterance(text);
    const v = bestVoice(language);
    if (v) u.voice = v;
    u.lang = v?.lang || language;
    u.rate = 0.95;
    window.speechSynthesis.cancel();
    window.speechSynthesis.speak(u);
    return;
  }
  Speech.speak(text, { language, rate: 0.95 });
}
