// Feedback that goes to The Chart Academy's Smartsheet (server/survey.js), not to ForeSIGHT's database.
// - SurveyScreen: the 2-minute end-of-session survey (usefulness, ease, speed of matches, interview practice).
// - UpdateScreen: the weekly job update (interviews, offers, pay, new jobs), linked from the weekly email.
import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, SafeAreaView, ScrollView, Text, TextInput, View } from 'react-native';
import { post } from '../api';
import { useTracker } from '../tracker';
import { getWho, setWho, surveyFacts } from '../facts';
import { colors, radius, space, type, themed } from '../theme';
import Brand from '../components/Brand';

// For everyone who uses ForeSIGHT, not only the pilot's cohorts.
export const PROGRAMS = ["Certified Community Practitioner", "Certified Women's Healing Facilitator", 'Security+', 'CompTIA A+', 'Custodial', 'Not in a program'];
const LIKED = ['Real jobs near me', 'Seeing my chances of an interview and offer', 'Why this score? explanations', 'Finding my hidden skills',
  'Practice interview with Marcus', 'Resume and cover letter help', 'Speaking instead of typing', 'Jobs that use my lived experience', 'Planning my own business or nonprofit with Nia', 'It was fast', 'Other'];
const COACHES = ['Maya (getting started)', 'Theo (hidden skills)', 'Jordan (finding jobs)', 'Priya (my chances)', 'Marcus (applying and interview practice)', 'Nia (starting a business or nonprofit)', 'Not sure'];

function Choice({ label, options, value, onChange, labels }: {
  label: string; options: string[]; value?: string; onChange: (v: string) => void; labels?: Record<string, string>;
}) {
  return (
    <View style={{ gap: space.sm }} accessibilityRole="radiogroup" accessibilityLabel={label}>
      <Text style={styles.q}>{label}</Text>
      <View style={styles.row}>
        {options.map((o) => (
          <Pressable key={o} onPress={() => onChange(o)} accessibilityRole="radio" accessibilityState={{ checked: value === o }}
            accessibilityLabel={labels?.[o] ?? o} style={[styles.chip, value === o && styles.chipOn]}>
            <Text style={[styles.chipText, value === o && { color: colors.onAccent }]}>{labels?.[o] ?? o}</Text>
          </Pressable>
        ))}
      </View>
    </View>
  );
}

// Rank in order of priority: the first tap is #1, the next #2, and so on. Tapping a ranked item removes it.
function Ranking({ label, hint, options, values, onChange }: { label: string; hint: string; options: string[]; values: string[]; onChange: (v: string[]) => void }) {
  const toggle = (o: string) => onChange(values.includes(o) ? values.filter((x) => x !== o) : [...values, o]);
  return (
    <View style={{ gap: space.sm }} accessibilityLabel={label}>
      <Text style={styles.q}>{label}</Text>
      <Text style={type.small}>{hint}</Text>
      <View style={styles.row}>
        {options.map((o) => {
          const rank = values.indexOf(o) + 1;
          return (
            <Pressable key={o} onPress={() => toggle(o)} accessibilityRole="button" accessibilityState={{ selected: rank > 0 }}
              accessibilityLabel={rank ? `${o}, ranked number ${rank}. Tap to remove.` : `${o}. Tap to rank it number ${values.length + 1}.`}
              style={[styles.chip, rank > 0 && styles.chipOn]}>
              <Text style={[styles.chipText, rank > 0 && { color: colors.onAccent }]}>{rank ? `${rank}. ` : ''}{o}</Text>
            </Pressable>
          );
        })}
      </View>
      {values.length > 1 && (
        <Pressable onPress={() => onChange([])} accessibilityRole="button" style={{ alignSelf: 'flex-start', minHeight: 44, justifyContent: 'center' }}>
          <Text style={styles.backText}>Start over</Text>
        </Pressable>
      )}
    </View>
  );
}

function Field({ label, value, onChange, multiline, keyboard, placeholder }: {
  label: string; value: string; onChange: (v: string) => void; multiline?: boolean; keyboard?: 'email-address' | 'numeric'; placeholder?: string;
}) {
  return (
    <View style={{ gap: 6 }}>
      <Text style={styles.q}>{label}</Text>
      <TextInput style={[styles.input, multiline && { minHeight: 90, textAlignVertical: 'top' }]} value={value} onChangeText={onChange}
        accessibilityLabel={label} multiline={multiline} keyboardType={keyboard} autoCapitalize={keyboard === 'email-address' ? 'none' : 'sentences'}
        placeholder={placeholder} placeholderTextColor={colors.muted} />
    </View>
  );
}

// Name, email and cohort, remembered on this device after the first time.
function useWho() {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [cohort, setCohort] = useState<string | undefined>();
  useEffect(() => { getWho().then((w) => { if (w) { setName(w.name); setEmail(w.email); setCohort(w.cohort); } }); }, []);
  return { name, setName, email, setEmail, cohort, setCohort };
}

function Done({ title, body, onBack }: { title: string; body: string; onBack: () => void }) {
  return (
    <View style={styles.card} aria-live="polite">
      <Text style={styles.title} role="heading" aria-level={1}>{title}</Text>
      <Text style={type.body}>{body}</Text>
      <Pressable style={styles.primary} onPress={onBack} accessibilityRole="button"><Text style={styles.primaryText}>Back to ForeSIGHT</Text></Pressable>
    </View>
  );
}

export function SurveyScreen({ onBack }: { onBack: () => void }) {
  const who = useWho();
  const tracker = useTracker();
  const [a, setA] = useState<Record<string, string>>({});
  const [liked, setLiked] = useState<string[]>([]);
  const [consent, setConsent] = useState(true);
  const [helpful, setHelpful] = useState('');
  const [fix, setFix] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [sent, setSent] = useState(false);
  const set = (k: string) => (v: string) => setA((x) => ({ ...x, [k]: v }));

  async function submit() {
    setError('');
    if (!who.name.trim()) { setError('Please add your name.'); return; }
    setBusy(true);
    try {
      const facts = await surveyFacts(tracker.items);
      await post('/api/survey', { name: who.name, email: who.email, program: who.cohort, consent, ...a, liked, helpful, fix, facts });
      await setWho({ name: who.name.trim(), email: who.email.trim(), cohort: who.cohort || '', consent });
      setSent(true);
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }

  return (
    <SafeAreaView style={styles.safe}>
      <ScrollView contentContainerStyle={styles.container} keyboardShouldPersistTaps="handled">
        <Brand />
        <Pressable onPress={onBack} accessibilityRole="button" style={styles.back}><Text style={styles.backText}>‹ Back</Text></Pressable>
        {sent ? (
          <Done title="Thank you!" onBack={onBack} body={consent && who.email
            ? "Your answers help us make ForeSIGHT better. Every Monday you'll get a short email asking how your job search is going. It takes one minute."
            : 'Your answers help us make ForeSIGHT better.'} />
        ) : (
          <>
            <Text style={styles.title} role="heading" aria-level={1}>How did ForeSIGHT do?</Text>
            <Text style={type.small}>About 2 minutes. Your answers go to The Chart Academy team only.</Text>
            <Field label="Your name" value={who.name} onChange={who.setName} />
            <Field label="Your email (for the weekly check-in)" value={who.email} onChange={who.setEmail} keyboard="email-address" />
            <Choice label="Which program are you in?" options={PROGRAMS} value={who.cohort} onChange={who.setCohort} />
            <Choice label="How useful was ForeSIGHT for your job search?" options={['1', '2', '3', '4', '5']} value={a.usefulness} onChange={set('usefulness')}
              labels={{ 1: '1 Not useful', 5: '5 Very useful' }} />
            <Choice label="How user-friendly was ForeSIGHT?" options={['1', '2', '3', '4', '5']} value={a.friendly} onChange={set('friendly')}
              labels={{ 1: '1 Hard to use', 5: '5 Very easy' }} />
            <Ranking label="What did you like most? Put them in order." hint="Tap your favorite first (#1), then your next favorite (#2), and so on. Pick as many as you like."
              options={LIKED} values={liked} onChange={setLiked} />
            <Choice label="Which coach was of most support in your search?" options={COACHES} value={a.coach} onChange={set('coach')} />
            <Choice label="How quickly did you get your job matches?" options={['Fast', 'About right', 'Too slow']} value={a.speed} onChange={set('speed')} />
            <Choice label="Did your matches include jobs that use your lived experience?" options={['Yes', 'Some of them', 'No']} value={a.fit} onChange={set('fit')} />
            <Choice label="How helpful was practicing the interview with Marcus?" options={['1', '2', '3', '4', '5', "Didn't try"]} value={a.marcus} onChange={set('marcus')}
              labels={{ 1: '1 Not helpful', 5: '5 Very helpful' }} />
            <Choice label="How many jobs will you apply for in the next 2 weeks?" options={['0', '1', '2-3', '4 or more']} value={a.plan} onChange={set('plan')} />
            <Choice label="Would you tell a friend to use ForeSIGHT?" options={['Yes', 'Maybe', 'No']} value={a.recommend} onChange={set('recommend')} />
            <Field label="What helped you most?" value={helpful} onChange={setHelpful} multiline />
            <Field label="What was confusing, or what should we fix?" value={fix} onChange={setFix} multiline />
            <Pressable onPress={() => setConsent((c) => !c)} accessibilityRole="checkbox" accessibilityState={{ checked: consent }} style={styles.check}>
              <Text style={styles.box}>{consent ? '☑' : '☐'}</Text>
              <Text style={[type.body, { flex: 1 }]}>Yes, email me once a week to ask about interviews and job offers. You can stop any time by telling staff.</Text>
            </Pressable>
            {error ? <Text style={styles.error} role="alert">{error}</Text> : null}
            <Pressable style={[styles.primary, busy && { opacity: 0.6 }]} onPress={submit} disabled={busy} accessibilityRole="button">
              {busy ? <ActivityIndicator color={colors.onAccent} /> : <Text style={styles.primaryText}>Send my answers</Text>}
            </Pressable>
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

type Event = { update: string; job: string; job_title: string; employer: string; from_foresight?: string; predicted_interview?: number;
  predicted_offer?: number; offer_received?: string; pay: string; pay_per?: string; accepted?: string; start_date: string };
const blank = (update: string): Event => ({ update, job: '', job_title: '', employer: '', pay: '', start_date: '' });
const LABEL: Record<string, string> = { Interview: 'An interview', Offer: 'A job offer', 'Started job': 'I started a job' };

export function UpdateScreen({ onBack }: { onBack: () => void }) {
  const who = useWho();
  const tracker = useTracker();
  const [events, setEvents] = useState<Event[]>([]);
  const [applied, setApplied] = useState('');
  const [marcus, setMarcus] = useState<string | undefined>();
  const [comments, setComments] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [sent, setSent] = useState(false);
  const edit = (i: number, patch: Partial<Event>) => setEvents((list) => list.map((e, j) => (j === i ? { ...e, ...patch } : e)));

  // Picking one of their saved ForeSIGHT jobs fills in the title, employer, and ForeSIGHT's predicted chances,
  // so we can compare the predictions with what really happened.
  function pickJob(i: number, id: string) {
    if (id === 'other') { edit(i, { job: 'other', job_title: '', employer: '', from_foresight: 'Found it elsewhere', predicted_interview: undefined, predicted_offer: undefined }); return; }
    const t = tracker.items.find((x) => x.id === id);
    if (!t) return;
    edit(i, { job: id, job_title: t.job.title, employer: t.job.company || '', from_foresight: 'One of my ForeSIGHT matches',
      predicted_interview: t.score?.predictions.interview, predicted_offer: t.score?.predictions.hire });
  }

  async function submit() {
    setError('');
    if (!who.name.trim()) { setError('Please add your name.'); return; }
    setBusy(true);
    try {
      await post('/api/job-update', {
        name: who.name, email: who.email, program: who.cohort, jobs_applied: applied, marcus, comments,
        events: events.map(({ job, pay, ...e }) => ({ ...e, pay: pay ? Number(pay.replace(/[$,]/g, '')) : undefined })),
      });
      const prev = await getWho();
      await setWho({ name: who.name.trim(), email: who.email.trim(), cohort: who.cohort || '', consent: prev?.consent });
      setSent(true);
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }

  return (
    <SafeAreaView style={styles.safe}>
      <ScrollView contentContainerStyle={styles.container} keyboardShouldPersistTaps="handled">
        <Brand />
        <Pressable onPress={onBack} accessibilityRole="button" style={styles.back}><Text style={styles.backText}>‹ Back</Text></Pressable>
        {sent ? (
          <Done title="Thanks for the update!" onBack={onBack}
            body={events.some((e) => e.update === 'Offer' || e.update === 'Started job') ? 'Congratulations! Your case manager will be in touch.' : "Keep going. We'll check in again next week."} />
        ) : (
          <>
            <Text style={styles.title} role="heading" aria-level={1}>Your weekly job update</Text>
            <Text style={type.small}>One minute. It helps The Chart Academy support you and improve ForeSIGHT.</Text>
            <Field label="Your name" value={who.name} onChange={who.setName} />
            <Field label="Your email" value={who.email} onChange={who.setEmail} keyboard="email-address" />
            <Choice label="Which program are you in?" options={PROGRAMS} value={who.cohort} onChange={who.setCohort} />
            <Field label="How many jobs did you apply for this week?" value={applied} onChange={setApplied} keyboard="numeric" placeholder="0" />

            <Text style={styles.q}>Did you have any of these this week? Add one for each.</Text>
            <View style={styles.row}>
              {Object.keys(LABEL).map((u) => (
                <Pressable key={u} style={styles.secondary} onPress={() => setEvents((l) => [...l, blank(u)])} accessibilityRole="button" accessibilityLabel={`Add ${LABEL[u]}`}>
                  <Text style={styles.secondaryText}>+ {LABEL[u]}</Text>
                </Pressable>
              ))}
            </View>

            {events.map((e, i) => (
              <View key={i} style={styles.card}>
                <View style={[styles.row, { justifyContent: 'space-between' }]}>
                  <Text style={styles.cardTitle} role="heading" aria-level={2}>{LABEL[e.update]}</Text>
                  <Pressable onPress={() => setEvents((l) => l.filter((_, j) => j !== i))} accessibilityRole="button" accessibilityLabel="Remove this"><Text style={styles.backText}>Remove</Text></Pressable>
                </View>
                {tracker.items.length > 0 && (
                  <Choice label="Which job?" value={e.job} onChange={(v) => pickJob(i, v)}
                    options={[...tracker.items.slice(0, 8).map((t) => t.id), 'other']}
                    labels={Object.fromEntries([...tracker.items.slice(0, 8).map((t) => [t.id, `${t.job.title}${t.job.company ? `, ${t.job.company}` : ''}`]), ['other', 'Another job']])} />
                )}
                {(e.job === 'other' || tracker.items.length === 0) && (
                  <>
                    <Field label="Job title" value={e.job_title} onChange={(v) => edit(i, { job_title: v })} />
                    <Field label="Employer" value={e.employer} onChange={(v) => edit(i, { employer: v })} />
                    <Choice label="Was this one of your ForeSIGHT matches?" options={['One of my ForeSIGHT matches', 'Found it elsewhere']}
                      labels={{ 'One of my ForeSIGHT matches': 'Yes, from ForeSIGHT', 'Found it elsewhere': 'No, found it elsewhere' }}
                      value={e.from_foresight} onChange={(v) => edit(i, { from_foresight: v })} />
                  </>
                )}
                {e.update === 'Interview' && (
                  <Choice label="Did you get an offer?" options={['Yes', 'No', 'Still waiting']} value={e.offer_received} onChange={(v) => edit(i, { offer_received: v })} />
                )}
                {(e.update !== 'Interview' || e.offer_received === 'Yes') && (
                  <>
                    <Field label="How much does it pay? (dollars)" value={e.pay} onChange={(v) => edit(i, { pay: v })} keyboard="numeric" placeholder="22" />
                    <Choice label="Per" options={['Hour', 'Year']} value={e.pay_per} onChange={(v) => edit(i, { pay_per: v })} />
                  </>
                )}
                {e.update === 'Offer' && (
                  <Choice label="Did you accept it?" options={['Yes', 'No', 'Still deciding']} value={e.accepted} onChange={(v) => edit(i, { accepted: v })} />
                )}
                {(e.update === 'Started job' || e.accepted === 'Yes') && (
                  <Field label="Start date (YYYY-MM-DD)" value={e.start_date} onChange={(v) => edit(i, { start_date: v })} placeholder="2027-01-05" />
                )}
              </View>
            ))}

            <Choice label="Did practicing with Marcus help in your interviews?" options={['1', '2', '3', '4', '5', "Didn't use"]} value={marcus} onChange={setMarcus}
              labels={{ 1: '1 Not at all', 5: '5 A lot' }} />
            <Field label="Anything else? (optional)" value={comments} onChange={setComments} multiline />
            {error ? <Text style={styles.error} role="alert">{error}</Text> : null}
            <Pressable style={[styles.primary, busy && { opacity: 0.6 }]} onPress={submit} disabled={busy} accessibilityRole="button">
              {busy ? <ActivityIndicator color={colors.onAccent} /> : <Text style={styles.primaryText}>{events.length || applied ? 'Send my update' : 'No news this week: send'}</Text>}
            </Pressable>
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = themed(() => ({
  safe: { flex: 1, backgroundColor: colors.bg },
  container: { padding: space.lg, gap: space.lg, maxWidth: 820, width: '100%', alignSelf: 'center' },
  back: { minHeight: 48, justifyContent: 'center', alignSelf: 'flex-start' },
  backText: { fontSize: 18, color: colors.blue, fontWeight: '600' },
  title: { ...type.title, color: colors.red },
  q: { fontSize: 18, fontWeight: '700', color: colors.ink, lineHeight: 26 },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm, alignItems: 'center' },
  chip: { minHeight: 48, maxWidth: '100%', paddingHorizontal: space.md, paddingVertical: 6, borderRadius: radius, borderWidth: 2, borderColor: colors.blue, justifyContent: 'center', backgroundColor: colors.surface },
  chipOn: { backgroundColor: colors.blue },
  chipText: { fontSize: 17, fontWeight: '600', color: colors.blue, flexShrink: 1 },
  input: { minHeight: 52, borderWidth: 2, borderColor: colors.line, borderRadius: radius, paddingHorizontal: space.md, fontSize: 18, color: colors.ink, backgroundColor: colors.bg },
  check: { flexDirection: 'row', gap: space.sm, alignItems: 'flex-start', minHeight: 48 },
  box: { fontSize: 26, color: colors.blue, lineHeight: 28 },
  card: { borderWidth: 2, borderColor: colors.blue, borderRadius: radius, padding: space.lg, gap: space.md, backgroundColor: colors.surface },
  cardTitle: { fontSize: 20, fontWeight: '700', color: colors.blueDark },
  primary: { backgroundColor: colors.blue, minHeight: 56, borderRadius: radius, alignItems: 'center', justifyContent: 'center' },
  primaryText: { color: colors.onAccent, fontSize: 19, fontWeight: '700' },
  secondary: { borderWidth: 2, borderColor: colors.blue, minHeight: 48, borderRadius: radius, alignItems: 'center', justifyContent: 'center', paddingHorizontal: space.md },
  secondaryText: { color: colors.blue, fontSize: 17, fontWeight: '700' },
  error: { fontSize: 18, color: colors.red },
}));
