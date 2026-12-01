// The quick question at the end of each job search: how well the matches fit, whether the wait was OK, and an optional
// comment. Saved with what the app measured (seconds to matches, how many, the top match) to the pilot's Smartsheet
// "ForeSIGHT Match Feedback" sheet (server/survey.js). Name and email are included only if given in the survey.
import { useState } from 'react';
import { Platform, Pressable, Text, TextInput, View } from 'react-native';
import { post } from '../api';
import { getWho } from '../facts';
import { colors, radius, space, type, themed } from '../theme';

export type SearchFacts = { seconds?: number; shown: number; top_match?: string; top_interview?: number; top_offer?: number; wanted: number };

const device = () => (Platform.OS === 'web' && typeof navigator !== 'undefined'
  ? (/iphone|ipad/i.test(navigator.userAgent) ? 'iPhone or iPad' : /android/i.test(navigator.userAgent) ? 'Android'
    : /cros/i.test(navigator.userAgent) ? 'Chromebook' : /mac/i.test(navigator.userAgent) ? 'Mac' : /windows/i.test(navigator.userAgent) ? 'Windows' : 'Other')
  : Platform.OS);

export default function MatchFeedback({ facts, onClose }: { facts: SearchFacts; onClose: () => void }) {
  const [fit, setFit] = useState<string>();
  const [wait, setWait] = useState<string>();
  const [comment, setComment] = useState('');
  const [state, setState] = useState<'' | 'sending' | 'sent' | 'error'>('');

  async function send() {
    setState('sending');
    try {
      const who = await getWho();
      await post('/api/match-feedback', { name: who?.name, email: who?.email, program: who?.cohort, fit, wait, comment, facts: { ...facts, device: device() } });
      setState('sent');
    } catch { setState('error'); }
  }

  if (state === 'sent') return <Text style={[type.body, styles.thanks]} aria-live="polite">Thanks! That helps us improve your matches.</Text>;

  const Chips = ({ options, value, onPick, label }: { options: string[]; value?: string; onPick: (v: string) => void; label: string }) => (
    <View style={styles.row} accessibilityRole="radiogroup" accessibilityLabel={label}>
      {options.map((o) => (
        <Pressable key={o} onPress={() => onPick(o)} accessibilityRole="radio" accessibilityState={{ checked: value === o }} style={[styles.chip, value === o && styles.on]}>
          <Text style={[styles.chipText, value === o && { color: colors.onAccent }]}>{o}</Text>
        </Pressable>
      ))}
    </View>
  );

  return (
    <View style={styles.card}>
      <View style={[styles.row, { justifyContent: 'space-between' }]}>
        <Text style={styles.title} role="heading" aria-level={2}>Quick question</Text>
        <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel="Skip the quick question"><Text style={styles.skip}>Skip</Text></Pressable>
      </View>
      <Text style={styles.q}>How well do these jobs fit you? (1 = not at all, 5 = very well)</Text>
      <Chips label="How well do these jobs fit you" options={['1', '2', '3', '4', '5']} value={fit} onPick={setFit} />
      <Text style={styles.q}>The wait for your matches was:</Text>
      <Chips label="The wait for your matches" options={['Fast', 'About right', 'Too slow']} value={wait} onPick={setWait} />
      <TextInput style={styles.input} value={comment} onChangeText={setComment} placeholder="Anything to add? (optional)" placeholderTextColor={colors.muted}
        accessibilityLabel="Anything to add" multiline />
      {state === 'error' ? <Text style={styles.error} role="alert">We couldn't send that. Please try again.</Text> : null}
      <Pressable style={[styles.send, (!fit && !wait) && { backgroundColor: colors.line }]} onPress={send} disabled={(!fit && !wait) || state === 'sending'} accessibilityRole="button">
        <Text style={styles.sendText}>{state === 'sending' ? 'Sending…' : 'Send'}</Text>
      </Pressable>
    </View>
  );
}

const styles = themed(() => ({
  card: { backgroundColor: colors.tint, borderRadius: radius, padding: space.lg, gap: space.sm, borderLeftWidth: 4, borderLeftColor: colors.red },
  title: { fontSize: 20, fontWeight: '700', color: colors.red },
  skip: { fontSize: 17, color: colors.blue, fontWeight: '600', padding: space.sm },
  q: { fontSize: 17, fontWeight: '700', color: colors.ink },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm, alignItems: 'center' },
  chip: { minHeight: 48, minWidth: 48, paddingHorizontal: space.md, borderRadius: radius, borderWidth: 2, borderColor: colors.blue, justifyContent: 'center', alignItems: 'center', backgroundColor: colors.surface },
  on: { backgroundColor: colors.blue },
  chipText: { fontSize: 17, fontWeight: '600', color: colors.blue },
  input: { minHeight: 52, borderWidth: 2, borderColor: colors.line, borderRadius: radius, padding: space.sm, fontSize: 17, color: colors.ink, backgroundColor: colors.bg },
  send: { backgroundColor: colors.blue, minHeight: 52, borderRadius: radius, alignItems: 'center', justifyContent: 'center' },
  sendText: { color: colors.onAccent, fontSize: 18, fontWeight: '700' },
  error: { fontSize: 17, color: colors.red },
  thanks: { color: colors.green, fontWeight: '600' },
}));
