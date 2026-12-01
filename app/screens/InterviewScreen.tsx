// Interview practice with Marcus for one saved job. Marcus reads each question aloud in a natural voice (voice.ts:
// ElevenLabs through the server, or the device's best built-in voice),
// the applicant answers by voice or typing, and gets STAR feedback with a stronger sample answer. They can try a
// question again as often as they like, and see a short summary at the end.
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, SafeAreaView, ScrollView, Text, TextInput, View } from 'react-native';
import { post, Prefs, Profile } from '../api';
import { TrackedJob } from '../tracker';
import { colors, radius, space, type, themed } from '../theme';
import Brand from '../components/Brand';
import Avatar from '../components/Avatar';
import MicButton, { canDictate } from '../components/MicButton';
import { voiceFor } from './SettingsScreen';
import { prepare, say, Say, stopVoice, unlockAudio } from '../voice';
import { recordPractice } from '../facts';

type Question = { question: string; tip: string; say?: Say; replay?: Say };
type Feedback = {
  score: number; star: { situation: boolean; task: boolean; action: boolean; result: boolean };
  went_well: string[]; try_next: string[]; stronger_answer: string; encouragement: string; say?: Say;
};
const STAR: [keyof Feedback['star'], string][] = [['situation', 'Situation'], ['task', 'Task'], ['action', 'Action'], ['result', 'Result']];
// Pitch practice (from Nia's launch plan) checks Problem, People, Plan, Proof in the same four places.
const PITCH: [keyof Feedback['star'], string][] = [['situation', 'Problem'], ['task', 'People'], ['action', 'Plan'], ['result', 'Proof']];

export default function InterviewScreen({ item, profile, prefs, onBack, onSurvey, mode, backLabel = 'My applications' }: {
  item: TrackedJob; profile: Profile; prefs: Prefs; onBack: () => void; onSurvey?: () => void; mode?: 'pitch'; backLabel?: string;
}) {
  const pitch = mode === 'pitch';
  const CHECKS = pitch ? PITCH : STAR;
  const [intro, setIntro] = useState('');
  const [questions, setQuestions] = useState<Question[]>([]);
  const [at, setAt] = useState(0);
  const [draft, setDraft] = useState('');
  const [feedback, setFeedback] = useState<Feedback | null>(null);
  const [best, setBest] = useState<Record<number, number>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [micKey, setMicKey] = useState(0);
  const [begun, setBegun] = useState(false);
  const typedBefore = useRef('');
  const started = useRef(false);
  const job = item.job;
  const voice = voiceFor(prefs.language);
  const speak = (line?: Say) => { say(line, voice); };
  useEffect(() => () => { stopVoice(); }, []);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    post<{ intro: string; questions: Question[] }>('/api/interview', { action: 'start', mode, profile, prefs, job })
      .then((r) => {
        // Not read aloud yet: iPhones only allow speech that starts from a tap, so the applicant taps Start.
        setIntro(r.intro); setQuestions(r.questions);
        prepare(r.questions[0]?.say); // fetch the first line's voice while they read the intro
      })
      .catch((e) => setError(`Something went wrong. ${(e as Error).message}`))
      .finally(() => setLoading(false));
  }, []);

  const q = begun ? questions[at] : undefined;
  function begin() { unlockAudio(); setBegun(true); speak(questions[0]?.say); prepare(questions[1]?.say); }
  const speakFeedback = (f: Feedback) => speak(f.say);
  const done = questions.length > 0 && at >= questions.length;

  async function submit() {
    if (!draft.trim() || loading || !q) return;
    setMicKey((k) => k + 1); // stops listening
    setLoading(true); setError('');
    try {
      const f = await post<Feedback>('/api/interview', { action: 'feedback', mode, profile, prefs, job, question: q.question, answer: draft.trim() });
      setFeedback(f);
      prepare(f.say); prepare(questions[at + 1]?.say); // ready before they tap Hear or Next
      setBest((b) => ({ ...b, [at]: Math.max(b[at] ?? 0, f.score) }));
      recordPractice(f.score);
      if (prefs.read_aloud) speakFeedback(f); // may stay silent on iPhones (no tap); the Hear button always works
    } catch (e) {
      setError(`Something went wrong. ${(e as Error).message}`);
    } finally {
      setLoading(false);
    }
  }

  function tryAgain() { setFeedback(null); setDraft(''); speak(q?.replay); }
  function next() {
    const n = at + 1;
    setFeedback(null); setDraft(''); setAt(n);
    if (questions[n]) { speak(questions[n].say); prepare(questions[n + 1]?.say); }
    else stopVoice();
  }
  function restart() { setAt(0); setFeedback(null); setDraft(''); setBest({}); speak(questions[0]?.replay); }

  const scores = Object.values(best);
  const average = scores.length ? Math.round((scores.reduce((a, b) => a + b, 0) / scores.length) * 10) / 10 : 0;

  return (
    <SafeAreaView style={styles.safe}>
      <ScrollView contentContainerStyle={styles.container} keyboardShouldPersistTaps="handled">
        <Brand />
        <Pressable onPress={onBack} accessibilityRole="button" accessibilityLabel={`Back to ${backLabel.toLowerCase()}`} style={styles.back}>
          <Text style={styles.backText}>‹ {backLabel}</Text>
        </Pressable>
        <Text style={styles.title} role="heading" aria-level={1}>{pitch ? 'Practice your pitch' : 'Practice interview'}</Text>
        <Text style={type.small}>{job.title}{job.company ? ` at ${job.company}` : ''}</Text>

        <View style={styles.coachRow}>
          <Avatar coach="coach" size={56} />
          <Text style={[type.body, { flex: 1 }]}>{intro || 'Marcus, your Application Coach, is getting your questions ready.'}</Text>
        </View>

        <View aria-live="polite">
          {loading && (
            <View style={styles.row}><ActivityIndicator color={colors.blue} />
              <Text style={type.body}>{questions.length ? 'Marcus is listening to your answer…' : 'Writing questions for this job…'}</Text></View>
          )}
          {error ? <Text style={styles.error} role="alert">{error}</Text> : null}
        </View>

        {!begun && questions.length > 0 && (
          <View style={styles.card}>
            <Text style={type.body}>Marcus will ask {questions.length} questions out loud. Answer the way you would in a real {pitch ? 'pitch' : 'interview'}: tap
              <Text style={{ fontWeight: '700' }}> Speak</Text>, talk, then tap <Text style={{ fontWeight: '700' }}>Stop</Text>. You choose what to share about your own story.</Text>
            <Pressable style={styles.primary} onPress={begin} accessibilityRole="button" accessibilityLabel="Start the interview">
              <Text style={styles.primaryText}>▶ Start the interview</Text>
            </Pressable>
          </View>
        )}

        {q && (
          <View style={styles.card}>
            <Text style={styles.count}>Question {at + 1} of {questions.length}</Text>
            <Text style={styles.question} role="heading" aria-level={2}>{q.question}</Text>
            <Pressable onPress={() => speak(q.replay)} accessibilityRole="button" accessibilityLabel="Hear the question again" style={styles.secondary}>
              <Text style={styles.secondaryText}>🔊 Hear the question</Text>
            </Pressable>
            {q.tip ? <Text style={type.small}>Tip: {q.tip}</Text> : null}

            {!feedback && (
              <>
                <TextInput
                  style={styles.input}
                  value={draft}
                  onChangeText={setDraft}
                  placeholder={canDictate ? 'Tap Speak and answer out loud, or type' : 'Tap the microphone on your keyboard to speak, or type'}
                  placeholderTextColor={colors.muted}
                  accessibilityLabel="Your answer"
                  multiline
                />
                {!canDictate && (
                  <Text style={type.small}>This browser can't listen. On a phone, tap in the box and use the microphone key on your keyboard.
                    On a laptop, open ForeSIGHT in Chrome, Edge or Safari to speak, or type your answer.</Text>
                )}
                <View style={styles.row}>
                  <MicButton
                    key={micKey}
                    language={voice}
                    disabled={loading}
                    onStart={() => { stopVoice(); typedBefore.current = draft ? `${draft.trim()} ` : ''; }}
                    onText={(spoken) => setDraft(typedBefore.current + spoken)}
                  />
                  <Pressable
                    style={[styles.primary, { flex: 1 }, (!draft.trim() || loading) && { backgroundColor: colors.line }]}
                    onPress={submit} disabled={!draft.trim() || loading}
                    accessibilityRole="button" accessibilityLabel="Get feedback on my answer">
                    <Text style={styles.primaryText}>Get feedback</Text>
                  </Pressable>
                </View>
              </>
            )}

            {feedback && (
              <View style={{ gap: space.sm }}>
                <Text style={styles.score} accessibilityLabel={`Score ${feedback.score} out of 5`}>Score: {feedback.score} out of 5</Text>
                <Pressable onPress={() => speakFeedback(feedback)} accessibilityRole="button" accessibilityLabel="Hear Marcus's feedback" style={styles.secondary}>
                  <Text style={styles.secondaryText}>🔊 Hear Marcus's feedback</Text>
                </Pressable>
                <View style={styles.starRow} accessibilityLabel={`${pitch ? 'Pitch' : 'STAR'} check: ${CHECKS.map(([k, l]) => `${l} ${feedback.star[k] ? 'yes' : 'missing'}`).join(', ')}`}>
                  {CHECKS.map(([k, l]) => (
                    <View key={k} style={[styles.starChip, feedback.star[k] ? styles.starOn : styles.starOff]}>
                      <Text style={[styles.starText, { color: feedback.star[k] ? colors.green : colors.muted }]}>{feedback.star[k] ? '✓' : '○'} {l}</Text>
                    </View>
                  ))}
                </View>
                {feedback.went_well.length > 0 && <Text style={styles.label}>What went well</Text>}
                {feedback.went_well.map((t) => <Text key={t} style={type.body}>• {t}</Text>)}
                {feedback.try_next.length > 0 && <Text style={styles.label}>Try this next time</Text>}
                {feedback.try_next.map((t) => <Text key={t} style={type.body}>• {t}</Text>)}
                {feedback.stronger_answer ? (
                  <View style={styles.sample}>
                    <Text style={styles.label}>A stronger answer, from your own background</Text>
                    <Text style={type.body} selectable>{feedback.stronger_answer}</Text>
                    <Text style={type.small}>Fill in anything in [square brackets]. Say it in your own words; don't memorize it.</Text>
                  </View>
                ) : null}
                {feedback.encouragement ? <Text style={[type.body, { fontStyle: 'italic' }]}>{feedback.encouragement}</Text> : null}
                <View style={styles.row}>
                  <Pressable style={[styles.secondary, { flex: 1 }]} onPress={tryAgain} accessibilityRole="button" accessibilityLabel="Try this question again">
                    <Text style={styles.secondaryText}>Try again</Text>
                  </Pressable>
                  <Pressable style={[styles.primary, { flex: 1 }]} onPress={next} accessibilityRole="button"
                    accessibilityLabel={at + 1 < questions.length ? 'Next question' : 'Finish practice'}>
                    <Text style={styles.primaryText}>{at + 1 < questions.length ? 'Next question ›' : 'Finish'}</Text>
                  </Pressable>
                </View>
              </View>
            )}
          </View>
        )}

        {done && (
          <View style={styles.card}>
            <Text style={styles.question} role="heading" aria-level={2}>Nice work. You finished {pitch ? 'your pitch practice' : 'the practice interview'}.</Text>
            <Text style={type.body}>You answered {scores.length} of {questions.length} questions. Your average score: {average} out of 5.</Text>
            <Text style={type.body}>Practice the questions you scored lowest on again, out loud, until they feel natural. Then try the real {pitch ? 'pitch' : 'interview'} with confidence.</Text>
            {onSurvey && (
              <Pressable style={styles.primary} onPress={onSurvey} accessibilityRole="button">
                <Text style={styles.primaryText}>Tell us how ForeSIGHT did (2 minutes)</Text>
              </Pressable>
            )}
            <Pressable style={styles.primary} onPress={restart} accessibilityRole="button" accessibilityLabel="Practice all questions again">
              <Text style={styles.primaryText}>Practice again</Text>
            </Pressable>
            <Pressable style={styles.secondary} onPress={onBack} accessibilityRole="button" accessibilityLabel="Back to my applications">
              <Text style={styles.secondaryText}>Back to my applications</Text>
            </Pressable>
          </View>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = themed(() => ({
  safe: { flex: 1, backgroundColor: colors.bg },
  container: { padding: space.lg, gap: space.md, maxWidth: 820, width: '100%', alignSelf: 'center' },
  back: { minHeight: 48, justifyContent: 'center', alignSelf: 'flex-start' },
  backText: { fontSize: 18, color: colors.blue, fontWeight: '600' },
  title: { ...type.title, color: colors.red },
  coachRow: { flexDirection: 'row', gap: space.md, alignItems: 'center' },
  row: { flexDirection: 'row', gap: space.sm, alignItems: 'center' },
  error: { fontSize: 18, color: colors.red },
  card: { borderWidth: 2, borderColor: colors.blue, borderRadius: radius, padding: space.lg, gap: space.md, backgroundColor: colors.surface },
  count: { fontSize: 16, fontWeight: '700', color: colors.blue, textTransform: 'uppercase', letterSpacing: 1 },
  question: { fontSize: 22, fontWeight: '700', lineHeight: 30, color: colors.ink },
  input: { minHeight: 140, borderWidth: 2, borderColor: colors.line, borderRadius: radius, padding: space.md, fontSize: 18, lineHeight: 26,
    color: colors.ink, backgroundColor: colors.bg, textAlignVertical: 'top' },
  primary: { backgroundColor: colors.blue, minHeight: 52, borderRadius: radius, alignItems: 'center', justifyContent: 'center', paddingHorizontal: space.md },
  primaryText: { color: colors.onAccent, fontSize: 18, fontWeight: '700' },
  secondary: { borderWidth: 2, borderColor: colors.blue, minHeight: 48, borderRadius: radius, alignItems: 'center', justifyContent: 'center',
    paddingHorizontal: space.md, alignSelf: 'stretch' },
  secondaryText: { color: colors.blue, fontSize: 18, fontWeight: '700' },
  score: { fontSize: 22, fontWeight: '700', color: colors.blueDark },
  starRow: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  starChip: { borderWidth: 2, borderRadius: radius, paddingHorizontal: space.sm, paddingVertical: 4 },
  starOn: { borderColor: colors.green },
  starOff: { borderColor: colors.line },
  starText: { fontSize: 16, fontWeight: '700' },
  label: { fontSize: 18, fontWeight: '700', color: colors.blue, marginTop: space.sm },
  sample: { backgroundColor: colors.tint, borderLeftWidth: 4, borderLeftColor: colors.blue, padding: space.md, borderRadius: radius, gap: 6 },
}));
