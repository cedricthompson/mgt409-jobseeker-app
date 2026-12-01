// "Start my own business or nonprofit" with Nia, the Launch Coach (server/agents/founder.js).
// A short chat builds the plan; then the DC launch plan shows the recommended structure, the next 30 days, and a checklist of
// DC and IRS steps with costs and official links. The steps, fees and links come from a checked list on the server
// (data/dc-launch.json), never from the AI. The chat and checked-off steps are kept on this device.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { ComponentRef, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Linking, Platform, Pressable, SafeAreaView, ScrollView, Text, TextInput, View } from 'react-native';
import { post, Prefs } from '../api';
import { colors, radius, space, type, themed } from '../theme';
import Brand from '../components/Brand';
import Avatar from '../components/Avatar';
import MicButton, { canDictate } from '../components/MicButton';
import { voiceFor } from './SettingsScreen';

const KEY = 'founder.v1';
type Msg = { role: 'user' | 'assistant'; content: string; why?: string };
export type LaunchPlan = {
  name_idea?: string | null; idea?: string | null; who_served?: string | null; where?: string | null; who_pays?: string | null;
  kind?: string | null; strengths?: string[]; stage?: string | null; has_to_start?: string | null; structure?: string | null;
  why_structure?: string | null; next_30_days?: string[];
};
type Step = { id: string; title: string; plain: string; cost?: string; time?: string; url?: string; source?: string };
type Structure = { id: string; name: string; plain: string; pros?: string[]; cons?: string[]; typical_cost?: string };
type Checklist = { checked_on: string; structure?: Structure; others: { id: string; name: string; plain: string }[]; steps: Step[];
  resources: { name: string; what: string; for?: string[]; cost?: string; url?: string }[];
  funding: { name: string; what: string; who_can_apply?: string; url?: string }[] };

const HELLO = "Hi, I'm Nia, your Launch Coach. I'll help you plan your own business or nonprofit here in DC, one question at a time. " +
  'At the end you get a DC launch checklist with the real steps, costs and official links. What would you like to start? Tell me in your own words.';

export default function FounderScreen({ prefs, onBack, onPitch }: {
  prefs: Prefs; onBack: () => void; onPitch: (plan: LaunchPlan) => void;
}) {
  const [messages, setMessages] = useState<Msg[]>([{ role: 'assistant', content: HELLO }]);
  const [plan, setPlan] = useState<LaunchPlan>({});
  const [list, setList] = useState<Checklist | null>(null);
  const [done, setDone] = useState<Record<string, boolean>>({});
  const [view, setView] = useState<'chat' | 'plan'>('chat');
  const [draft, setDraft] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [micKey, setMicKey] = useState(0);
  const typedBefore = useRef('');
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);

  useEffect(() => {
    AsyncStorage.getItem(KEY).then((raw) => {
      if (!raw) return;
      const s = JSON.parse(raw);
      if (s.messages?.length) setMessages(s.messages);
      if (s.plan) setPlan(s.plan);
      if (s.list) { setList(s.list); setView('plan'); }
      if (s.done) setDone(s.done);
    });
  }, []);
  const save = (patch: object) => AsyncStorage.getItem(KEY).then((raw) => AsyncStorage.setItem(KEY, JSON.stringify({ ...JSON.parse(raw || '{}'), ...patch })));

  async function send() {
    const text = draft.trim();
    if (!text || loading) return;
    setMicKey((k) => k + 1);
    const next: Msg[] = [...messages, { role: 'user', content: text }];
    setMessages(next); setDraft(''); setLoading(true); setError('');
    try {
      const r = await post<{ reply: string; why_it_matters: string; plan: LaunchPlan; done: boolean; checklist?: Checklist }>(
        '/api/founder', { action: 'chat', messages: next.map(({ role, content }) => ({ role, content })), plan, prefs });
      const withReply: Msg[] = [...next, { role: 'assistant', content: r.reply, why: r.why_it_matters || undefined }];
      setMessages(withReply); setPlan(r.plan);
      save({ messages: withReply, plan: r.plan, ...(r.checklist && { list: r.checklist }) });
      if (r.checklist) setList(r.checklist);
    } catch (e) {
      setError(`Something went wrong. ${(e as Error).message}`);
    } finally {
      setLoading(false);
      setTimeout(() => scroll.current?.scrollToEnd({ animated: true }), 50);
    }
  }

  function startOver() {
    AsyncStorage.removeItem(KEY);
    setMessages([{ role: 'assistant', content: HELLO }]); setPlan({}); setList(null); setDone({}); setView('chat');
  }
  const toggle = (id: string) => { const d = { ...done, [id]: !done[id] }; setDone(d); save({ done: d }); };
  const open = (url?: string) => { if (url) Linking.openURL(url); };

  if (view === 'plan' && list) {
    const s = list.structure;
    const finished = list.steps.filter((x) => done[x.id]).length;
    return (
      <SafeAreaView style={styles.safe}>
        <ScrollView contentContainerStyle={styles.container}>
          <Brand />
          <Pressable onPress={() => setView('chat')} accessibilityRole="button" style={styles.back}><Text style={styles.backText}>‹ Keep talking with Nia</Text></Pressable>
          <Text style={styles.title} role="heading" aria-level={1}>Your DC launch plan</Text>
          <View style={styles.card}>
            <Text style={styles.h2} role="heading" aria-level={2}>{plan.name_idea || 'Your idea'}</Text>
            {plan.idea ? <Text style={type.body}>{plan.idea}</Text> : null}
            {plan.who_served ? <Text style={type.body}><Text style={styles.bold}>Who it serves: </Text>{plan.who_served}</Text> : null}
            {plan.who_pays ? <Text style={type.body}><Text style={styles.bold}>Who pays: </Text>{plan.who_pays}</Text> : null}
            {plan.strengths?.length ? <Text style={type.body}><Text style={styles.bold}>What you bring: </Text>{plan.strengths.join('; ')}</Text> : null}
          </View>

          {s && (
            <View style={styles.card}>
              <Text style={styles.kicker}>Nia recommends starting as</Text>
              <Text style={styles.h2} role="heading" aria-level={2}>{s.name}</Text>
              <Text style={type.body}>{s.plain}</Text>
              {plan.why_structure ? <Text style={[type.body, styles.why]}>Why: {plan.why_structure}</Text> : null}
              {s.pros?.length ? <Text style={type.body}><Text style={styles.bold}>Good: </Text>{s.pros.join('; ')}</Text> : null}
              {s.cons?.length ? <Text style={type.body}><Text style={styles.bold}>Watch out: </Text>{s.cons.join('; ')}</Text> : null}
              {s.typical_cost ? <Text style={type.body}><Text style={styles.bold}>Typical cost: </Text>{s.typical_cost}</Text> : null}
              <Text style={type.small}>Other ways to start: {list.others.map((o) => o.name).join(', ')}. Ask Nia about any of them.</Text>
            </View>
          )}

          {plan.next_30_days?.length ? (
            <View style={styles.card}>
              <Text style={styles.h2} role="heading" aria-level={2}>Your next 30 days</Text>
              {plan.next_30_days.map((t, i) => <Text key={i} style={type.body}>{i + 1}. {t}</Text>)}
            </View>
          ) : null}

          <Text style={styles.h2} role="heading" aria-level={2}>Your DC launch checklist ({finished} of {list.steps.length} done)</Text>
          <Text style={type.small}>Steps, costs and links checked against official DC and IRS pages on {list.checked_on}. Fees and forms can change: the official page has the final word.</Text>
          {list.steps.map((x, i) => (
            <View key={x.id} style={[styles.step, done[x.id] && { opacity: 0.6 }]}>
              <Pressable onPress={() => toggle(x.id)} accessibilityRole="checkbox" accessibilityState={{ checked: !!done[x.id] }}
                accessibilityLabel={`Step ${i + 1}: ${x.title}`} style={styles.stepHead}>
                <Text style={styles.box}>{done[x.id] ? '☑' : '☐'}</Text>
                <Text style={[styles.stepTitle, { flex: 1 }]}>{i + 1}. {x.title}</Text>
              </Pressable>
              <Text style={type.body}>{x.plain}</Text>
              <Text style={type.small}>{[x.cost && `Cost: ${x.cost}`, x.time && `Time: ${x.time}`].filter(Boolean).join(' · ')}</Text>
              {x.url ? (
                <Pressable onPress={() => open(x.url)} accessibilityRole="link" style={styles.link}><Text style={styles.linkText}>Open the official page ›</Text></Pressable>
              ) : null}
            </View>
          ))}

          {list.resources.length > 0 && (
            <View style={styles.card}>
              <Text style={styles.h2} role="heading" aria-level={2}>Free help in DC</Text>
              {list.resources.map((r) => (
                <View key={r.name} style={{ gap: 2 }}>
                  <Text style={[type.body, styles.bold]}>{r.name}{r.cost ? ` (${r.cost})` : ''}</Text>
                  <Text style={type.body}>{r.what}</Text>
                  {r.url ? <Pressable onPress={() => open(r.url)} accessibilityRole="link"><Text style={styles.linkText}>{r.url.replace(/^https?:\/\//, '')} ›</Text></Pressable> : null}
                </View>
              ))}
            </View>
          )}

          {list.funding.length > 0 && (
            <View style={styles.card}>
              <Text style={styles.h2} role="heading" aria-level={2}>Funding to explore</Text>
              {list.funding.map((f) => (
                <View key={f.name} style={{ gap: 2 }}>
                  <Text style={[type.body, styles.bold]}>{f.name}</Text>
                  <Text style={type.body}>{f.what}{f.who_can_apply ? ` Who can apply: ${f.who_can_apply}` : ''}</Text>
                  {f.url ? <Pressable onPress={() => open(f.url)} accessibilityRole="link"><Text style={styles.linkText}>{f.url.replace(/^https?:\/\//, '')} ›</Text></Pressable> : null}
                </View>
              ))}
            </View>
          )}

          <Pressable style={styles.primary} onPress={() => onPitch(plan)} accessibilityRole="button">
            <Text style={styles.primaryText}>Practice my pitch with Marcus</Text>
          </Pressable>
          {Platform.OS === 'web' && (
            <Pressable style={styles.secondary} onPress={() => (globalThis as { print?: () => void }).print?.()} accessibilityRole="button">
              <Text style={styles.secondaryText}>Print or save my plan</Text>
            </Pressable>
          )}
          <Text style={type.small}>Nia gives general information, not legal, tax or financial advice. The free DC advisors above can help with your situation.</Text>
          <Pressable onPress={startOver} accessibilityRole="button" style={styles.back}><Text style={styles.backText}>Start a new plan</Text></Pressable>
        </ScrollView>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.safe}>
      <ScrollView ref={scroll} contentContainerStyle={styles.container} keyboardShouldPersistTaps="handled">
        <Brand />
        <Pressable onPress={onBack} accessibilityRole="button" style={styles.back}><Text style={styles.backText}>‹ Home</Text></Pressable>
        <Text style={styles.title} role="heading" aria-level={1}>Start your own business or nonprofit</Text>
        <Text style={type.small}>Nia is an AI assistant. She helps you plan; free DC advisors can help with legal and tax questions.</Text>
        {messages.map((m, i) => (
          <View key={i} style={m.role === 'user' ? styles.mine : styles.hers}>
            {m.role === 'assistant' && (
              <View style={styles.who} accessibilityElementsHidden importantForAccessibility="no">
                <Avatar coach="founder" size={36} /><Text style={styles.whoName}>Nia <Text style={styles.whoRole}>· Launch Coach</Text></Text>
              </View>
            )}
            <Text style={type.body} accessibilityLabel={`${m.role === 'user' ? 'You' : 'Nia'} said: ${m.content}`}>{m.content}</Text>
            {m.why ? <Text style={type.small}>Why this matters: {m.why}</Text> : null}
          </View>
        ))}
        <View aria-live="polite">
          {loading && <View style={styles.row}><ActivityIndicator color={colors.blue} /><Text style={type.body}>Nia is thinking…</Text></View>}
          {error ? <Text style={styles.error} role="alert">{error}</Text> : null}
        </View>
        {list && (
          <Pressable style={styles.primary} onPress={() => setView('plan')} accessibilityRole="button">
            <Text style={styles.primaryText}>See my DC launch plan ›</Text>
          </Pressable>
        )}
        <View style={styles.composer}>
          <TextInput style={styles.input} value={draft} onChangeText={setDraft} multiline accessibilityLabel="Your answer"
            placeholder={canDictate ? 'Type, or tap Speak and say your answer' : 'Type or speak your answer'} placeholderTextColor={colors.muted} />
          <View style={styles.row}>
            <MicButton key={micKey} language={voiceFor(prefs.language)} disabled={loading}
              onStart={() => { typedBefore.current = draft ? `${draft.trim()} ` : ''; }} onText={(t) => setDraft(typedBefore.current + t)} />
            <Pressable style={[styles.primary, { flex: 1 }, (!draft.trim() || loading) && { backgroundColor: colors.line }]} onPress={send}
              disabled={!draft.trim() || loading} accessibilityRole="button" accessibilityLabel="Send answer">
              <Text style={styles.primaryText}>Send</Text>
            </Pressable>
          </View>
        </View>
        {messages.length > 1 && (
          <Pressable onPress={startOver} accessibilityRole="button" style={styles.back}><Text style={styles.backText}>Start over</Text></Pressable>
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
  h2: { fontSize: 21, fontWeight: '700', color: colors.ink },
  kicker: { fontSize: 15, fontWeight: '700', color: colors.teal, textTransform: 'uppercase', letterSpacing: 1 },
  bold: { fontWeight: '700' },
  why: { fontStyle: 'italic' },
  card: { borderWidth: 2, borderColor: colors.line, borderRadius: radius, padding: space.lg, gap: space.sm, backgroundColor: colors.surface },
  step: { borderLeftWidth: 4, borderLeftColor: colors.teal, backgroundColor: colors.tint, borderRadius: radius, padding: space.md, gap: 6 },
  stepHead: { flexDirection: 'row', gap: space.sm, alignItems: 'flex-start', minHeight: 44 },
  stepTitle: { fontSize: 18, fontWeight: '700', color: colors.ink },
  box: { fontSize: 24, color: colors.teal, lineHeight: 26 },
  link: { minHeight: 44, justifyContent: 'center', alignSelf: 'flex-start' },
  linkText: { fontSize: 17, color: colors.blue, fontWeight: '600', textDecorationLine: 'underline' },
  hers: { backgroundColor: colors.tint, borderRadius: radius, padding: space.md, gap: 6, marginRight: space.xl },
  mine: { backgroundColor: colors.surface, borderWidth: 2, borderColor: colors.line, borderRadius: radius, padding: space.md, marginLeft: space.xl },
  who: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  whoName: { fontSize: 16, fontWeight: '700', color: colors.ink },
  whoRole: { fontWeight: '400', color: colors.muted },
  row: { flexDirection: 'row', gap: space.sm, alignItems: 'center' },
  composer: { gap: space.sm },
  input: { minHeight: 90, borderWidth: 2, borderColor: colors.line, borderRadius: radius, padding: space.md, fontSize: 18, lineHeight: 26, color: colors.ink, backgroundColor: colors.bg, textAlignVertical: 'top' },
  primary: { backgroundColor: colors.blue, minHeight: 52, borderRadius: radius, alignItems: 'center', justifyContent: 'center', paddingHorizontal: space.md },
  primaryText: { color: colors.onAccent, fontSize: 18, fontWeight: '700' },
  secondary: { borderWidth: 2, borderColor: colors.blue, minHeight: 52, borderRadius: radius, alignItems: 'center', justifyContent: 'center' },
  secondaryText: { color: colors.blue, fontSize: 18, fontWeight: '700' },
  error: { fontSize: 18, color: colors.red },
}));
