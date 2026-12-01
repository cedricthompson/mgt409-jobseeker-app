// Facts the survey fills in by itself, so participants don't have to remember them: how long the first job matches
// took, the top match and its chances, and their interview-practice scores. Kept on this device only, and sent only
// when the participant submits the survey.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';

const KEY = 'facts.v1';
const WHO = 'survey.who.v1';
export type Facts = {
  seconds_to_matches?: number; matches_shown?: number; top_match?: string; top_interview?: number; top_offer?: number;
  practice_scores?: number[];
};
export type Who = { name: string; email: string; cohort: string; consent?: boolean };

async function read(): Promise<Facts> {
  try { return JSON.parse((await AsyncStorage.getItem(KEY)) || '{}'); } catch { return {}; }
}
async function merge(patch: Partial<Facts>) {
  AsyncStorage.setItem(KEY, JSON.stringify({ ...(await read()), ...patch }));
}

type Scored = { job: { title: string; company?: string }; card?: { predictions: Record<string, number | undefined> } };
// Called when a fresh search shows its first jobs. Only the first search of a visit is timed.
export async function recordMatches(seconds: number | null, shown: Scored[]) {
  const top = shown[0];
  await merge({
    ...(seconds != null && !(await read()).seconds_to_matches && { seconds_to_matches: Math.round(seconds) }),
    matches_shown: shown.length,
    top_match: top ? `${top.job.title}${top.job.company ? ` at ${top.job.company}` : ''}` : undefined,
    top_interview: top?.card?.predictions.interview, top_offer: top?.card?.predictions.hire,
  });
}
export async function recordPractice(score: number) {
  const f = await read();
  await merge({ practice_scores: [...(f.practice_scores || []), score].slice(-50) });
}

// What the survey sends: the facts above plus the saved jobs from My applications.
export async function surveyFacts(saved: { job: { title: string; company?: string } }[]) {
  const f = await read();
  const s = f.practice_scores || [];
  return {
    seconds_to_matches: f.seconds_to_matches, matches_shown: f.matches_shown, top_match: f.top_match,
    top_interview: f.top_interview, top_offer: f.top_offer,
    jobs_saved: saved.length, saved_jobs: saved.map((t) => `${t.job.title}${t.job.company ? ` (${t.job.company})` : ''}`).join('; '),
    practice_answered: s.length, practice_avg: s.length ? Math.round((s.reduce((a, b) => a + b, 0) / s.length) * 10) / 10 : undefined,
    device: Platform.OS === 'web' && typeof navigator !== 'undefined'
      ? (/iphone|ipad/i.test(navigator.userAgent) ? 'iPhone or iPad' : /android/i.test(navigator.userAgent) ? 'Android'
        : /cros/i.test(navigator.userAgent) ? 'Chromebook' : /mac/i.test(navigator.userAgent) ? 'Mac' : /windows/i.test(navigator.userAgent) ? 'Windows' : 'Other')
      : Platform.OS,
  };
}

// Name, email and cohort are remembered after the survey, so the weekly update is quicker.
export async function getWho(): Promise<Who | null> {
  try { return JSON.parse((await AsyncStorage.getItem(WHO)) || 'null'); } catch { return null; }
}
export const setWho = (w: Who) => AsyncStorage.setItem(WHO, JSON.stringify(w));
