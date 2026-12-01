import AsyncStorage from '@react-native-async-storage/async-storage';
import { StatusBar } from 'expo-status-bar';
import { Fragment, useEffect, useState } from 'react';
import { Platform } from 'react-native';
import { Prefs, Profile } from './api';
import { applyTheme, isDark } from './theme';
import WelcomeScreen from './screens/WelcomeScreen';
import ImportScreen from './screens/ImportScreen';
import ChatScreen from './screens/ChatScreen';
import MatchesScreen, { MATCHES_KEY, OLD_MATCHES_KEY } from './screens/MatchesScreen';
import TrackerScreen from './screens/TrackerScreen';
import CoachScreen, { CoachTask } from './screens/CoachScreen';
import InterviewScreen from './screens/InterviewScreen';
import { SurveyScreen, UpdateScreen } from './screens/SurveyScreen';
import FounderScreen, { LaunchPlan } from './screens/FounderScreen';
import { TrackedJob } from './tracker';
import SettingsScreen from './screens/SettingsScreen';
import CheckJobScreen from './screens/CheckJobScreen';
import ScoreScreen from './screens/ScoreScreen';
import AccountScreen from './screens/AccountScreen';
import { getAccount, pull, scheduleSync } from './account';
import { API_URL, logEvent } from './api';
import { StartMethod } from './start';

type Screen = 'welcome' | 'import' | 'chat' | 'matches' | 'tracker' | 'coach' | 'settings' | 'check' | 'account' | 'score' | 'survey' | 'update' | 'founder' | 'pitch';
// Links that open a page directly: ?survey (end-of-session survey, on the class slides) and ?update (the weekly email).
const linked = (): Screen => {
  if (typeof window === 'undefined' || !window.location) return 'welcome';
  const q = `${window.location.search} ${window.location.hash}`.toLowerCase();
  return /\bupdate\b/.test(q) ? 'update' : /\bsurvey\b/.test(q) ? 'survey' : /\b(launch|founder|business)\b/.test(q) ? 'founder' : 'welcome';
};

export default function App() {
  const [screen, setScreenState] = useState<Screen>(linked);
  const [previous, setPrevious] = useState<Screen>('welcome');
  const setScreen = (s: Screen) => { setPrevious(screen); setScreenState(s); };
  const [profile, setProfileState] = useState<Profile>({});
  const [prefs, setPrefsState] = useState<Prefs>({});
  const [hasMatches, setHasMatches] = useState(false);
  // Set when the applicant opens a chat with one coach from the matches page.
  const [chatWith, setChatWith] = useState<{ coach: string; context: string } | null>(null);
  const [startMethod, setStartMethod] = useState<StartMethod | undefined>();
  const [coachFor, setCoachFor] = useState<{ item: TrackedJob; task: CoachTask } | null>(null);
  // The launch plan being pitched (Nia's plan -> Marcus's pitch practice).
  const [pitchFor, setPitchFor] = useState<LaunchPlan | null>(null);

  // Anonymous usage counts: one "visit" per app launch (first time or returning), then each page opened.
  useEffect(() => {
    AsyncStorage.getItem('visited.v1').then((v) => {
      logEvent('visit', { returning: !!v, platform: Platform.OS });
      if (!v) AsyncStorage.setItem('visited.v1', '1');
    });
  }, []);
  useEffect(() => { if (screen !== 'welcome') logEvent('screen', { screen }); }, [screen]);

  const [accountEmail, setAccountEmail] = useState<string | null>(null);
  // Sign-in shows only when the server has accounts turned on (it needs a database when hosted).
  const [accountsOn, setAccountsOn] = useState(false);
  useEffect(() => {
    fetch(`${API_URL}/api/health`).then((r) => r.json()).then((h) => setAccountsOn(!!h.accounts)).catch(() => {});
  }, []);

  // The profile and settings are kept on this device, so returning applicants don't start over.
  // When signed in, they also come from the account, so changes made on another device show up here.
  useEffect(() => {
    AsyncStorage.multiGet([MATCHES_KEY, OLD_MATCHES_KEY]).then(([[, m], [, old]]) => setHasMatches(!!(m || old)));
    AsyncStorage.multiGet(['profile.v1', 'prefs.v1']).then(([[, p], [, pr]]) => {
      if (p) setProfileState(JSON.parse(p));
      if (pr) setPrefs(JSON.parse(pr), false);
    });
    getAccount().then((a) => {
      if (!a) return;
      setAccountEmail(a.email);
      pull().then((saved) => { if (saved) { setProfileState(saved.profile); setPrefs(saved.prefs, false); } });
    });
  }, []);
  const setProfile = (p: Profile) => { setProfileState(p); AsyncStorage.setItem('profile.v1', JSON.stringify(p)).then(scheduleSync); };
  // Look and text size are applied before the next render; the key below rebuilds every screen with them.
  const setPrefs = (p: Prefs, save = true) => {
    applyTheme(p.look, p.text_scale);
    setPrefsState(p);
    if (save) AsyncStorage.setItem('prefs.v1', JSON.stringify(p)).then(scheduleSync);
  };
  const themeKey = `${prefs.look ?? 'light'}-${prefs.text_scale ?? 1}`;

  return (
    <Fragment key={themeKey}>
      {screen === 'welcome' && (
        <WelcomeScreen
          onStart={(m?: StartMethod) => { logEvent('start', { method: m ?? 'button' }); setStartMethod(m); setScreen('import'); }}
          onTracker={() => setScreen('tracker')}
          onCheckJob={() => setScreen('check')}
          onScorecard={() => setScreen('score')}
          // Applicants who finished before Theo asked what jobs they want answer that first, then get new matches.
          onMatches={hasMatches && profile && Object.keys(profile).length
            ? () => setScreen((profile.job_interests as { answered?: boolean } | undefined)?.answered ? 'matches' : 'chat') : undefined}
          onAccount={accountsOn ? () => setScreen('account') : undefined}
          accountEmail={accountEmail}
          onSettings={() => setScreen('settings')}
          onFounder={() => setScreen('founder')}
          reduceMotion={prefs.reduce_motion}
        />
      )}
      {screen === 'score' && (
        <ScoreScreen
          onBack={() => setScreen('welcome')}
          onStart={() => { logEvent('start', { method: 'button' }); setStartMethod(undefined); setScreen('import'); }}
          onCheckJob={() => setScreen('check')}
        />
      )}
      {screen === 'settings' && <SettingsScreen prefs={prefs} onChange={setPrefs} onBack={() => setScreenState(previous === 'settings' ? 'welcome' : previous)} />}
      {screen === 'import' && (
        <ImportScreen
          prefs={prefs}
          method={startMethod}
          onBack={() => setScreen('welcome')}
          onContinue={(p, pr) => { setProfile(p); setPrefs(pr); setScreen('chat'); }}
        />
      )}
      {screen === 'chat' && (
        <ChatScreen
          key={chatWith?.coach || 'profile'}
          profile={profile}
          prefs={prefs}
          coach={chatWith?.coach}
          context={chatWith?.context}
          onBack={() => (chatWith ? setScreenState('matches') : setScreen('import'))}
          onDone={(p) => { setProfile(p); setHasMatches(true); setChatWith(null); setScreen('matches'); }}
        />
      )}
      {screen === 'matches' && <MatchesScreen profile={profile} prefs={prefs} onBack={() => { setChatWith(null); setScreen('chat'); }}
        onCoach={(coach, context) => { setChatWith({ coach, context }); setScreen('chat'); }} onTracker={() => setScreen('tracker')} onCheckJob={() => setScreen('check')} signedIn={!!accountEmail || !accountsOn} onAccount={() => setScreen('account')} />}
      {screen === 'account' && (
        <AccountScreen
          email={accountEmail}
          onBack={() => setScreenState(previous === 'account' ? 'welcome' : previous)}
          onSignedIn={(email, data) => { setAccountEmail(email); setProfileState(data.profile); setPrefsState(data.prefs); setScreenState(previous === 'account' ? 'welcome' : previous); }}
          onSignedOut={() => { setAccountEmail(null); setProfileState({}); setPrefsState({}); setScreenState('welcome'); }}
        />
      )}
      {screen === 'check' && (
        <CheckJobScreen
          profile={profile}
          prefs={prefs}
          onBack={() => setScreenState(previous === 'check' ? 'welcome' : previous)}
          onTracker={() => setScreen('tracker')}
          onBuildProfile={() => { setStartMethod(undefined); setScreen('import'); }}
        />
      )}
      {screen === 'tracker' && (
        <TrackerScreen
          onBack={() => setScreen(previous === 'tracker' || previous === 'coach' ? 'welcome' : previous)}
          onCoach={(item, task) => { setCoachFor({ item, task }); setScreen('coach'); }}
          onSurvey={() => setScreen('survey')}
          onUpdate={() => setScreen('update')}
        />
      )}
      {screen === 'coach' && coachFor && coachFor.task === 'interview_practice' && (
        <InterviewScreen item={coachFor.item} profile={profile} prefs={prefs} onBack={() => setScreenState('tracker')} onSurvey={() => setScreen('survey')} />
      )}
      {screen === 'founder' && <FounderScreen prefs={prefs} profile={profile} onProfile={setProfile} onBack={() => setScreen('welcome')} onPitch={(p) => { setPitchFor(p); setScreen('pitch'); }} />}
      {screen === 'pitch' && pitchFor && (
        <InterviewScreen mode="pitch" backLabel="My launch plan" profile={profile} prefs={prefs} onBack={() => setScreenState('founder')} onSurvey={() => setScreen('survey')}
          item={{ id: 'pitch', stage: 'Saved', notes: '', savedAt: '', history: [],
            job: { title: `Pitch: ${pitchFor.name_idea || pitchFor.idea || 'my idea'}`.slice(0, 120), company: pitchFor.name_idea || undefined,
              summary: [pitchFor.idea, pitchFor.who_served && `Serves: ${pitchFor.who_served}`, pitchFor.who_pays && `Paid for by: ${pitchFor.who_pays}`,
                pitchFor.structure && `Starting as: ${pitchFor.structure}`, pitchFor.strengths?.length && `Founder brings: ${pitchFor.strengths.join('; ')}`].filter(Boolean).join('. ') } as TrackedJob['job'] }} />
      )}
      {screen === 'survey' && <SurveyScreen onBack={() => setScreenState(previous === 'survey' || previous === 'update' ? 'welcome' : previous)} />}
      {screen === 'update' && <UpdateScreen onBack={() => setScreenState(previous === 'survey' || previous === 'update' ? 'welcome' : previous)} />}
      {screen === 'coach' && coachFor && coachFor.task !== 'interview_practice' && (
        <CoachScreen task={coachFor.task} item={coachFor.item} profile={profile} prefs={prefs} onBack={() => setScreenState('tracker')} />
      )}
      <StatusBar style={isDark() ? 'light' : 'dark'} />
    </Fragment>
  );
}
