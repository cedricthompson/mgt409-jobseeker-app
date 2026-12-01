// The launch path: start your own business or nonprofit with the whole coaching team (server/agents/founder.js).
//   1. Maya   - your profile (reused from the job search, or told here)
//   2. Theo   - your strengths as a founder, including lived experience; sharpens the idea
//   3. Nia    - shapes the plan, recommends how to start, and builds the DC launch checklist
//   4. Jordan - organizations doing similar work: partners, fiscal sponsors, customers
//   5. Priya  - the Launch Readiness Score (computed in code from her ratings and your checklist)
//   6. Marcus - pitch practice, a one-page summary, a founder bio, and an email to a partner
// DC steps, fees and links come from a checked list on the server (data/dc-launch.json), never from the AI.
// Everything is kept on this device.
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Clipboard from 'expo-clipboard';
import { ComponentRef, ReactNode, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Linking, Platform, Pressable, SafeAreaView, ScrollView, Text, TextInput, View } from 'react-native';
import { post, Prefs, Profile } from '../api';
import { colors, radius, space, type, themed } from '../theme';
import Brand from '../components/Brand';
import Avatar from '../components/Avatar';
import MicButton, { canDictate } from '../components/MicButton';
import { voiceFor } from './SettingsScreen';

const KEY = 'founder.v2';
type Msg = { role: 'user' | 'assistant'; content: string; why?: string };
export type LaunchPlan = {
  name_idea?: string | null; idea?: string | null; who_served?: string | null; where?: string | null; who_pays?: string | null;
  kind?: string | null; strengths?: string[]; strength_evidence?: { strength: string; evidence: string }[]; focus_suggestion?: string | null;
  stage?: string | null; has_to_start?: string | null; structure?: string | null; why_structure?: string | null; next_30_days?: string[];
};
type Step = { id: string; title: string; plain: string; cost?: string; time?: string; url?: string };
type Structure = { id: string; name: string; plain: string; pros?: string[]; cons?: string[]; typical_cost?: string };
type Checklist = { checked_on: string; structure?: Structure; others: { id: string; name: string; plain: string }[]; steps: Step[];
  resources: { name: string; what: string; cost?: string; url?: string }[];
  funding: { name: string; what: string; who_can_apply?: string; url?: string }[] };
type Similar = { source: string; orgs: { name: string; role: string; why: string; url: string; city?: string; detail?: string }[] };
type Ready = { overall: number; band: string; summary: string; best_next_step: string;
  areas: { key: string; label: string; weight: number; score: number; evidence: string; next: string }[] };
type Doc = { title: string; content: string; tips: string[] };
type Pane = 'hub' | 'maya' | 'theo' | 'nia' | 'plan' | 'jordan' | 'priya' | 'marcus';

const THEO_HELLO = "Hi, I'm Theo. People who start something often undersell what they already bring. Tell me what you'd like to start, " +
  'and a little about the work you have already done, paid or not. Lived experience counts, and you choose what to share.';
const NIA_HELLO = "Hi, I'm Nia, your Launch Coach. I'll shape your plan one question at a time and recommend the best way to start in DC. " +
  "At the end you get a DC launch checklist with the real steps, costs and official links. I'll skip anything Theo already learned.";

export default function FounderScreen({ prefs, profile, onProfile, onBack, onPitch }: {
  prefs: Prefs; profile: Profile; onProfile: (p: Profile) => void; onBack: () => void; onPitch: (plan: LaunchPlan) => void;
}) {
  const [view, setView] = useState<Pane>('hub');
  const [theoMsgs, setTheoMsgs] = useState<Msg[]>([{ role: 'assistant', content: THEO_HELLO }]);
  const [theoDone, setTheoDone] = useState(false);
  const [niaMsgs, setNiaMsgs] = useState<Msg[]>([{ role: 'assistant', content: NIA_HELLO }]);
  const [plan, setPlan] = useState<LaunchPlan>({});
  const [list, setList] = useState<Checklist | null>(null);
  const [done, setDone] = useState<Record<string, boolean>>({});
  const [similar, setSimilar] = useState<Similar | null>(null);
  const [ready, setReady] = useState<Ready | null>(null);
  const [docs, setDocs] = useState<Record<string, Doc>>({});
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [about, setAbout] = useState('');

  useEffect(() => {
    AsyncStorage.getItem(KEY).then((raw) => {
      if (!raw) return;
      const s = JSON.parse(raw);
      if (s.theoMsgs?.length) setTheoMsgs(s.theoMsgs);
      if (s.theoDone) setTheoDone(true);
      if (s.niaMsgs?.length) setNiaMsgs(s.niaMsgs);
      if (s.plan) setPlan(s.plan);
      if (s.list) setList(s.list);
      if (s.done) setDone(s.done);
      if (s.similar) setSimilar(s.similar);
      if (s.ready) setReady(s.ready);
      if (s.docs) setDocs(s.docs);
    });
  }, []);
  const save = (patch: object) => AsyncStorage.getItem(KEY).then((raw) => AsyncStorage.setItem(KEY, JSON.stringify({ ...JSON.parse(raw || '{}'), ...patch })));
  const go = (v: Pane) => { setError(''); setView(v); };
  const run = async <T,>(label: string, f: () => Promise<T>) => {
    setBusy(label); setError('');
    try { return await f(); } catch (e) { setError(`Something went wrong. ${(e as Error).message}`); return undefined; } finally { setBusy(''); }
  };

  const hasProfile = Object.values(profile || {}).some((v) => v && (!Array.isArray(v) || v.length));
  const doneIds = Object.keys(done).filter((k) => done[k]);
  // The launch path runs in order, like the job search: Maya first, and each step opens only once the one before it is done.
  const ORDER: Pane[] = ['maya', 'theo', 'nia', 'jordan', 'priya', 'marcus'];
  const finished: Record<string, boolean> = { maya: hasProfile, theo: theoDone, nia: !!list, jordan: !!similar, priya: !!ready, marcus: Object.keys(docs).length > 0 };
  const isOpen = (v: Pane) => { const at = ORDER.indexOf(v === 'plan' ? 'nia' : v); return at <= 0 || ORDER.slice(0, at).every((k) => finished[k]); };
  const pane: Pane = view !== 'hub' && isOpen(view) ? view : 'hub'; // a locked step always shows the launch path instead

  async function tellMaya() {
    const text = about.trim();
    if (!text) return;
    const r = await run('Maya is reading…', () => post<{ profile: Profile }>('/api/import', { kind: 'text', data: text, prefs }));
    if (r) { onProfile({ ...profile, ...r.profile }); setAbout(''); setView('theo'); } // next step: Theo
  }
  async function findSimilar() {
    const r = await run('Jordan is looking for organizations…', () => post<Similar>('/api/founder', { action: 'similar', plan, prefs }));
    if (r) { setSimilar(r); save({ similar: r }); }
  }
  async function checkReady() {
    const r = await run('Priya is checking your readiness…', () => post<Ready>('/api/founder', { action: 'readiness', plan, profile, done: doneIds, prefs }));
    if (r) { setReady(r); save({ ready: r }); }
  }
  async function makeDoc(kind: string) {
    const r = await run('Marcus is writing…', () => post<Doc>('/api/founder', { action: 'doc', kind, plan, profile, prefs }));
    if (r) { const d = { ...docs, [kind]: r }; setDocs(d); save({ docs: d }); }
  }
  function startOver() {
    AsyncStorage.removeItem(KEY);
    setTheoMsgs([{ role: 'assistant', content: THEO_HELLO }]); setTheoDone(false); setNiaMsgs([{ role: 'assistant', content: NIA_HELLO }]);
    setPlan({}); setList(null); setDone({}); setSimilar(null); setReady(null); setDocs({}); go('hub');
  }
  const toggle = (id: string) => { const d = { ...done, [id]: !done[id] }; setDone(d); save({ done: d }); };
  const open = (url?: string) => { if (url) Linking.openURL(url); };
  const Back = ({ to = 'hub' as Pane, label = 'Launch path' }) => (
    <Pressable onPress={() => go(to)} accessibilityRole="button" style={styles.back}><Text style={styles.backText}>‹ {label}</Text></Pressable>
  );
  const Status = () => (
    <View aria-live="polite">
      {busy ? <View style={styles.row}><ActivityIndicator color={colors.blue} /><Text style={type.body}>{busy}</Text></View> : null}
      {error ? <Text style={styles.error} role="alert">{error}</Text> : null}
    </View>
  );

  // ---------- 1. Maya ----------
  if (pane === 'maya') return (
    <Page>
      <Back />
      <Coach coach="intake" name="Maya" role="Intake Specialist" />
      <Text style={styles.title} role="heading" aria-level={1}>About you</Text>
      {hasProfile ? (
        <Text style={type.body}>You already have a profile from your job search, so the team will use it. You can add more below.</Text>
      ) : (
        <Text style={type.body}>Tell Maya about your work, training and life experience, paid or unpaid. You choose what to share.</Text>
      )}
      <Input value={about} onChange={setAbout} prefs={prefs} placeholder="For example: I mentor young men at my church, I worked 2 years in a warehouse, I'm a Certified Community Practitioner…" />
      <Status />
      <Pressable style={[styles.primary, (!about.trim() || !!busy) && styles.off]} onPress={tellMaya} disabled={!about.trim() || !!busy} accessibilityRole="button">
        <Text style={styles.primaryText}>{hasProfile ? 'Add to my profile' : 'Build my profile'}</Text>
      </Pressable>
    </Page>
  );

  // ---------- 2. Theo and 3. Nia: chats ----------
  if (pane === 'theo') return (
    <ChatPage coach="gap" name="Theo" role="Hidden Skills Finder" title="Your strengths as a founder" messages={theoMsgs} prefs={prefs} onBack={() => go('hub')}
      done={theoDone} doneLabel="Next: shape your plan with Nia ›" onDone={() => go('nia')}
      onSend={async (next) => {
        const r = await post<{ reply: string; why_it_matters: string; plan: LaunchPlan; done: boolean }>('/api/founder', { action: 'theo', messages: next, plan, profile, prefs });
        const msgs: Msg[] = [...next, { role: 'assistant', content: r.reply, why: r.why_it_matters || undefined }];
        setTheoMsgs(msgs); setPlan(r.plan); if (r.done) setTheoDone(true);
        save({ theoMsgs: msgs, plan: r.plan, theoDone: r.done || theoDone });
      }} />
  );
  if (pane === 'nia') return (
    <ChatPage coach="founder" name="Nia" role="Launch Coach" title="Shape your plan" messages={niaMsgs} prefs={prefs} onBack={() => go('hub')}
      done={!!list} doneLabel="See my DC launch plan ›" onDone={() => go('plan')}
      onSend={async (next) => {
        const r = await post<{ reply: string; why_it_matters: string; plan: LaunchPlan; done: boolean; checklist?: Checklist }>(
          '/api/founder', { action: 'chat', messages: next, plan, profile, prefs });
        const msgs: Msg[] = [...next, { role: 'assistant', content: r.reply, why: r.why_it_matters || undefined }];
        setNiaMsgs(msgs); setPlan(r.plan); if (r.checklist) setList(r.checklist);
        save({ niaMsgs: msgs, plan: r.plan, ...(r.checklist && { list: r.checklist }) });
      }} />
  );

  // ---------- Nia's DC launch plan ----------
  if (pane === 'plan' && list) {
    const s = list.structure;
    const finished = list.steps.filter((x) => done[x.id]).length;
    return (
      <Page>
        <Back />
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
            {x.url ? <Pressable onPress={() => open(x.url)} accessibilityRole="link" style={styles.link}><Text style={styles.linkText}>Open the official page ›</Text></Pressable> : null}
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
        {Platform.OS === 'web' && (
          <Pressable style={styles.secondary} onPress={() => (globalThis as { print?: () => void }).print?.()} accessibilityRole="button">
            <Text style={styles.secondaryText}>Print or save my plan</Text>
          </Pressable>
        )}
        <Pressable style={styles.primary} onPress={() => go('jordan')} accessibilityRole="button"><Text style={styles.primaryText}>Next: find organizations with Jordan ›</Text></Pressable>
        <Text style={type.small}>Nia gives general information, not legal, tax or financial advice. The free DC advisors above can help with your situation.</Text>
      </Page>
    );
  }

  // ---------- 4. Jordan ----------
  if (pane === 'jordan') return (
    <Page>
      <Back />
      <Coach coach="matcher" name="Jordan" role="Matcher" />
      <Text style={styles.title} role="heading" aria-level={1}>Organizations doing similar work</Text>
      <Text style={type.body}>Jordan finds DC organizations you could contact: possible partners, possible fiscal sponsors or customers, and groups already serving the same people.</Text>
      {!plan.idea && <Text style={styles.error}>Tell Theo or Nia about your idea first, so Jordan knows what to look for.</Text>}
      <Status />
      {similar?.orgs.map((o) => (
        <View key={o.url} style={styles.card}>
          <Text style={styles.kicker}>{o.role}</Text>
          <Text style={styles.h2}>{o.name}</Text>
          {o.detail || o.city ? <Text style={type.small}>{[o.detail, o.city].filter(Boolean).join(' · ')}</Text> : null}
          <Text style={type.body}>{o.why}</Text>
          <Pressable onPress={() => open(o.url)} accessibilityRole="link" style={styles.link}><Text style={styles.linkText}>Open ›</Text></Pressable>
        </View>
      ))}
      {similar && !similar.orgs.length && <Text style={type.body}>Jordan couldn't find organizations right now. Try again in a minute, or add more detail about your idea with Nia.</Text>}
      {similar?.orgs.length ? (
        <Text style={type.small}>{similar.source.startsWith('ProPublica')
          ? 'Registered DC nonprofits found by name in IRS records (ProPublica Nonprofit Explorer). Check each one\'s own website before reaching out.'
          : 'Found with a web search. Check each one\'s own website before reaching out.'}</Text>
      ) : null}
      <Pressable style={[styles.primary, (!plan.idea || !!busy) && styles.off]} onPress={findSimilar} disabled={!plan.idea || !!busy} accessibilityRole="button">
        <Text style={styles.primaryText}>{similar ? 'Search again' : 'Find organizations'}</Text>
      </Pressable>
      {similar ? <Pressable style={styles.secondary} onPress={() => go('priya')} accessibilityRole="button"><Text style={styles.secondaryText}>Next: check your readiness with Priya ›</Text></Pressable> : null}
    </Page>
  );

  // ---------- 5. Priya ----------
  if (pane === 'priya') return (
    <Page>
      <Back />
      <Coach coach="scorecard" name="Priya" role="Predictability Scorer" />
      <Text style={styles.title} role="heading" aria-level={1}>Your Launch Readiness Score</Text>
      <Text style={type.body}>Priya rates how ready you are in six areas, from what you've told the team. It's a guide to your next steps, not a judgment.</Text>
      <Status />
      {ready && (
        <>
          <View style={[styles.card, { alignItems: 'center' }]} accessibilityLabel={`Launch Readiness Score ${ready.overall} out of 100, ${ready.band}`}>
            <Text style={styles.big}>{ready.overall}</Text>
            <Text style={type.small}>out of 100</Text>
            <Text style={[styles.h2, { color: colors.teal }]}>{ready.band}</Text>
            <Text style={[type.body, { textAlign: 'center' }]}>{ready.summary}</Text>
          </View>
          {ready.areas.map((a) => (
            <View key={a.key} style={styles.area} accessibilityLabel={`${a.label}: ${a.score} out of 100. ${a.evidence} Next step: ${a.next}`}>
              <View style={[styles.row, { justifyContent: 'space-between' }]}>
                <Text style={styles.stepTitle}>{a.label}</Text><Text style={styles.stepTitle}>{a.score}%</Text>
              </View>
              <View style={styles.bar}><View style={[styles.fill, { width: `${a.score}%` }]} /></View>
              <Text style={type.small}>Counts for {a.weight}% of your score</Text>
              <Text style={type.body}>{a.evidence}</Text>
              <Text style={type.body}><Text style={styles.bold}>Next: </Text>{a.next}</Text>
            </View>
          ))}
          {ready.best_next_step ? <View style={styles.card}><Text style={styles.kicker}>Your best next step</Text><Text style={type.body}>{ready.best_next_step}</Text></View> : null}
        </>
      )}
      <Pressable style={[styles.primary, (!plan.idea || !!busy) && styles.off]} onPress={checkReady} disabled={!plan.idea || !!busy} accessibilityRole="button">
        <Text style={styles.primaryText}>{ready ? 'Check again' : 'Check my readiness'}</Text>
      </Pressable>
      {ready && <Pressable style={styles.secondary} onPress={() => go('marcus')} accessibilityRole="button"><Text style={styles.secondaryText}>Next: get ready with Marcus ›</Text></Pressable>}
    </Page>
  );

  // ---------- 6. Marcus ----------
  if (pane === 'marcus') return (
    <Page>
      <Back />
      <Coach coach="coach" name="Marcus" role="Application Coach" />
      <Text style={styles.title} role="heading" aria-level={1}>Get ready to pitch</Text>
      <Pressable style={[styles.primary, !plan.idea && styles.off]} onPress={() => onPitch(plan)} disabled={!plan.idea} accessibilityRole="button">
        <Text style={styles.primaryText}>Practice my pitch out loud</Text>
      </Pressable>
      <Text style={type.body}>Marcus can also write these for you, from what you've told the team:</Text>
      <View style={styles.row}>
        {[['one_pager', 'One-page summary'], ['bio', 'Founder bio'], ['outreach', 'Email to a possible partner']].map(([k, l]) => (
          <Pressable key={k} style={[styles.secondary, { flexGrow: 1, paddingHorizontal: space.md }, (!plan.idea || !!busy) && styles.off]} onPress={() => makeDoc(k)}
            disabled={!plan.idea || !!busy} accessibilityRole="button"><Text style={styles.secondaryText}>{docs[k] ? `Rewrite: ${l}` : l}</Text></Pressable>
        ))}
      </View>
      <Status />
      {Object.entries(docs).map(([k, d]) => (
        <View key={k} style={styles.card}>
          <Text style={styles.h2} role="heading" aria-level={2}>{d.title}</Text>
          <Text style={type.small}>Fill in anything in [square brackets] and read it over before you use it.</Text>
          <Text style={styles.doc} selectable>{d.content}</Text>
          <Pressable style={styles.secondary} onPress={() => Clipboard.setStringAsync(d.content)} accessibilityRole="button"><Text style={styles.secondaryText}>Copy text</Text></Pressable>
          {d.tips?.map((t) => <Text key={t} style={type.small}>• {t}</Text>)}
        </View>
      ))}
    </Page>
  );

  // ---------- The launch path ----------
  const steps: { key: Pane; coach: string; name: string; title: string; doneNow: boolean; status: string }[] = [
    { key: 'maya', coach: 'intake', name: 'Maya', title: 'Tell us about you', doneNow: hasProfile, status: hasProfile ? 'Profile ready' : 'Your work and life experience' },
    { key: 'theo', coach: 'gap', name: 'Theo', title: 'Find your strengths as a founder', doneNow: theoDone, status: plan.strengths?.length ? `${plan.strengths.length} strengths found` : 'Lived experience counts' },
    { key: list ? 'plan' : 'nia', coach: 'founder', name: 'Nia', title: 'Shape your plan and DC checklist', doneNow: !!list, status: list?.structure ? `Start as: ${list.structure.name}` : 'How to start, step by step' },
    { key: 'jordan', coach: 'matcher', name: 'Jordan', title: 'Find organizations doing similar work', doneNow: !!similar, status: similar?.orgs.length ? `${similar.orgs.length} organizations found` : 'Partners, sponsors, customers' },
    { key: 'priya', coach: 'scorecard', name: 'Priya', title: 'Check your launch readiness', doneNow: !!ready, status: ready ? `${ready.overall}/100 · ${ready.band}` : 'Your Launch Readiness Score' },
    { key: 'marcus', coach: 'coach', name: 'Marcus', title: 'Pitch and paperwork', doneNow: Object.keys(docs).length > 0, status: 'Practice your pitch, one-pager, bio' },
  ];
  const nextUp = steps.find((x) => !x.doneNow)?.key;
  return (
    <Page>
      <Pressable onPress={onBack} accessibilityRole="button" style={styles.back}><Text style={styles.backText}>‹ Home</Text></Pressable>
      <Text style={styles.title} role="heading" aria-level={1}>Start your own business or nonprofit</Text>
      <Text style={type.body}>Your launch path, with the same coaching team you'd meet in the job search. Start with Maya and go step by step: each step opens when the one before it is done. Your progress is saved on this device.</Text>
      {plan.idea ? <View style={styles.card}><Text style={styles.kicker}>Your idea</Text><Text style={type.body}>{plan.name_idea ? `${plan.name_idea}: ` : ''}{plan.idea}</Text></View> : null}
      {steps.map((x, i) => {
        const locked = !isOpen(x.key);
        return (
        <Pressable key={x.name} onPress={() => go(x.key)} disabled={locked} accessibilityRole="button" accessibilityState={{ disabled: locked }}
          accessibilityLabel={`Step ${i + 1}, ${x.name}: ${x.title}. ${locked ? `Locked until step ${i} is done.` : x.doneNow ? 'Done.' : ''} ${locked ? '' : x.status}`}
          style={({ pressed }) => [styles.pathStep, x.key === nextUp && styles.pathNext, locked && styles.locked, pressed && !locked && { opacity: 0.85 }]}>
          <Avatar coach={x.coach} size={48} />
          <View style={{ flex: 1, minWidth: 160 }}>
            <Text style={type.small}>Step {i + 1} · {x.name}</Text>
            <Text style={styles.stepTitle}>{x.title}</Text>
            <Text style={[type.small, x.doneNow && { color: colors.green, fontWeight: '700' }]}>
              {locked ? `🔒 Finish step ${i} first` : `${x.doneNow ? '✓ ' : ''}${x.status}`}</Text>
          </View>
          {!locked && <Text style={styles.go} accessibilityElementsHidden importantForAccessibility="no">{x.key === nextUp ? 'Start ›' : '›'}</Text>}
        </Pressable>
        );
      })}
      <Text style={type.small}>The coaches are AI assistants. They give general information, not legal, tax or financial advice.</Text>
      {(plan.idea || hasProfile) && <Pressable onPress={startOver} accessibilityRole="button" style={styles.back}><Text style={styles.backText}>Start a new plan</Text></Pressable>}
    </Page>
  );
}

function Page({ children }: { children: ReactNode }) {
  return (
    <SafeAreaView style={styles.safe}>
      <ScrollView contentContainerStyle={styles.container} keyboardShouldPersistTaps="handled"><Brand />{children}</ScrollView>
    </SafeAreaView>
  );
}

function Coach({ coach, name, role }: { coach: string; name: string; role: string }) {
  return (
    <View style={styles.who} accessibilityElementsHidden importantForAccessibility="no">
      <Avatar coach={coach} size={44} /><Text style={styles.whoName}>{name} <Text style={styles.whoRole}>· {role}</Text></Text>
    </View>
  );
}

function Input({ value, onChange, prefs, placeholder, disabled }: { value: string; onChange: (v: string) => void; prefs: Prefs; placeholder?: string; disabled?: boolean }) {
  const before = useRef('');
  return (
    <View style={{ gap: space.sm }}>
      <TextInput style={styles.input} value={value} onChangeText={onChange} multiline accessibilityLabel="Your answer"
        placeholder={placeholder ?? (canDictate ? 'Type, or tap Speak and say your answer' : 'Type or speak your answer')} placeholderTextColor={colors.muted} />
      <MicButton language={voiceFor(prefs.language)} disabled={disabled} onStart={() => { before.current = value ? `${value.trim()} ` : ''; }} onText={(t) => onChange(before.current + t)} />
    </View>
  );
}

function ChatPage({ coach, name, role, title, messages, prefs, onBack, onSend, done, doneLabel, onDone }: {
  coach: string; name: string; role: string; title: string; messages: Msg[]; prefs: Prefs; onBack: () => void;
  onSend: (next: { role: 'user' | 'assistant'; content: string }[]) => Promise<void>; done: boolean; doneLabel: string; onDone: () => void;
}) {
  const [draft, setDraft] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [pending, setPending] = useState<string | null>(null);
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  async function send() {
    const text = draft.trim();
    if (!text || loading) return;
    setDraft(''); setLoading(true); setError(''); setPending(text);
    try { await onSend([...messages.map(({ role, content }) => ({ role, content })), { role: 'user', content: text }]); }
    catch (e) { setError(`Something went wrong. ${(e as Error).message}`); setDraft(text); }
    finally { setLoading(false); setPending(null); setTimeout(() => scroll.current?.scrollToEnd({ animated: true }), 50); }
  }
  const shown = pending ? [...messages, { role: 'user' as const, content: pending }] : messages;
  return (
    <SafeAreaView style={styles.safe}>
      <ScrollView ref={scroll} contentContainerStyle={styles.container} keyboardShouldPersistTaps="handled">
        <Brand />
        <Pressable onPress={onBack} accessibilityRole="button" style={styles.back}><Text style={styles.backText}>‹ Launch path</Text></Pressable>
        <Text style={styles.title} role="heading" aria-level={1}>{title}</Text>
        <Text style={type.small}>{name} is an AI assistant.</Text>
        {shown.map((m, i) => (
          <View key={i} style={m.role === 'user' ? styles.mine : styles.hers}>
            {m.role === 'assistant' && <Coach coach={coach} name={name} role={role} />}
            <Text style={type.body} accessibilityLabel={`${m.role === 'user' ? 'You' : name} said: ${m.content}`}>{m.content}</Text>
            {(m as Msg).why ? <Text style={type.small}>Why this matters: {(m as Msg).why}</Text> : null}
          </View>
        ))}
        <View aria-live="polite">
          {loading && <View style={styles.row}><ActivityIndicator color={colors.blue} /><Text style={type.body}>{name} is thinking…</Text></View>}
          {error ? <Text style={styles.error} role="alert">{error}</Text> : null}
        </View>
        {done && <Pressable style={styles.primary} onPress={onDone} accessibilityRole="button"><Text style={styles.primaryText}>{doneLabel}</Text></Pressable>}
        <Input value={draft} onChange={setDraft} prefs={prefs} disabled={loading} />
        <Pressable style={[styles.primary, (!draft.trim() || loading) && styles.off]} onPress={send} disabled={!draft.trim() || loading} accessibilityRole="button" accessibilityLabel="Send answer">
          <Text style={styles.primaryText}>Send</Text>
        </Pressable>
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
  big: { fontSize: 56, fontWeight: '800', color: colors.blueDark, lineHeight: 62 },
  card: { borderWidth: 2, borderColor: colors.line, borderRadius: radius, padding: space.lg, gap: space.sm, backgroundColor: colors.surface },
  pathStep: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.md, borderWidth: 2, borderColor: colors.line, borderRadius: radius, padding: space.md, backgroundColor: colors.surface },
  pathNext: { borderColor: colors.teal, borderWidth: 3, backgroundColor: `${colors.teal}10` },
  locked: { opacity: 0.5 },
  go: { fontSize: 18, fontWeight: '700', color: colors.teal },
  area: { backgroundColor: colors.tint, borderRadius: radius, padding: space.md, gap: 6 },
  bar: { height: 12, borderRadius: 6, backgroundColor: colors.line, overflow: 'hidden' },
  fill: { height: 12, borderRadius: 6, backgroundColor: colors.teal },
  step: { borderLeftWidth: 4, borderLeftColor: colors.teal, backgroundColor: colors.tint, borderRadius: radius, padding: space.md, gap: 6 },
  stepHead: { flexDirection: 'row', gap: space.sm, alignItems: 'flex-start', minHeight: 44 },
  stepTitle: { fontSize: 18, fontWeight: '700', color: colors.ink },
  box: { fontSize: 24, color: colors.teal, lineHeight: 26 },
  link: { minHeight: 44, justifyContent: 'center', alignSelf: 'flex-start' },
  linkText: { fontSize: 17, color: colors.blue, fontWeight: '600', textDecorationLine: 'underline' },
  doc: { fontSize: 17, lineHeight: 26, color: colors.ink, borderWidth: 2, borderColor: colors.line, borderRadius: radius, padding: space.md },
  hers: { backgroundColor: colors.tint, borderRadius: radius, padding: space.md, gap: 6, marginRight: space.xl },
  mine: { backgroundColor: colors.surface, borderWidth: 2, borderColor: colors.line, borderRadius: radius, padding: space.md, marginLeft: space.xl },
  who: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  whoName: { fontSize: 16, fontWeight: '700', color: colors.ink },
  whoRole: { fontWeight: '400', color: colors.muted },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm, alignItems: 'center' },
  input: { minHeight: 90, borderWidth: 2, borderColor: colors.line, borderRadius: radius, padding: space.md, fontSize: 18, lineHeight: 26, color: colors.ink, backgroundColor: colors.bg, textAlignVertical: 'top' },
  primary: { backgroundColor: colors.blue, minHeight: 52, borderRadius: radius, alignItems: 'center', justifyContent: 'center', paddingHorizontal: space.md },
  primaryText: { color: colors.onAccent, fontSize: 18, fontWeight: '700', textAlign: 'center' },
  secondary: { borderWidth: 2, borderColor: colors.blue, minHeight: 52, borderRadius: radius, alignItems: 'center', justifyContent: 'center', paddingHorizontal: space.sm },
  secondaryText: { color: colors.blue, fontSize: 17, fontWeight: '700', textAlign: 'center' },
  off: { opacity: 0.45 },
  error: { fontSize: 18, color: colors.red },
}));
