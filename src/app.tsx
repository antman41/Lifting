import { useEffect, useState } from 'preact/hooks';
import { Today } from './screens/today';
import { Log } from './screens/log';
import { Progress } from './screens/progress';
import { Settings } from './screens/settings';
import { Body } from './screens/body';
import { Friend } from './screens/friend';
import { Setup } from './screens/setup';
import { Import } from './screens/import';
import { programSession } from './sessions';
import { loadDraft } from './draft';
import { allSessions, getLoading, getPercents, needsSetup, programStates, useData } from './store';
import type { Lift, Session } from './types';
import type { Suggestion } from './suggest';

const TABS = [
  { id: 'today', label: 'Today', icon: '🏋️' },
  { id: 'log', label: 'Log', icon: '📝' },
  { id: 'progress', label: 'Progress', icon: '📈' },
  { id: 'friend', label: 'Friend', icon: '🤝' },
  { id: 'body', label: 'Body', icon: '⚖️' },
  { id: 'settings', label: 'Settings', icon: '⚙️' },
] as const;
type TabId = (typeof TABS)[number]['id'];

function tabFromHash(): TabId {
  const h = location.hash.replace('#', '');
  return (TABS.find((t) => t.id === h)?.id ?? 'today') as TabId;
}

export function App() {
  // A workout in progress reopens first.
  const [tab, setTab] = useState<TabId>(() => (loadDraft() ? 'log' : tabFromHash()));
  const [draft, setDraft] = useState<Session>();
  const setup = useData(needsSetup);
  const [importing, setImporting] = useState(false);

  useEffect(() => {
    const onHash = () => setTab(tabFromHash());
    addEventListener('hashchange', onHash);
    return () => removeEventListener('hashchange', onHash);
  }, []);

  const go = (id: TabId) => {
    location.hash = id;
    setTab(id);
    scrollTo(0, 0);
  };

  const startDay = async (lift: Lift, accessories: Suggestion[]) => {
    const st = (await programStates())[lift];
    const s = programSession(lift, st, await getPercents(lift), await getLoading(), await allSessions());
    for (const a of accessories) s.exercises.push({ name: a.exercise, kind: 'accessory', note: `Plan: ${a.plan}`, sets: a.prefill.map((x) => ({ ...x })) });
    setDraft(s);
    go('log');
  };

  if (setup === undefined) return null;
  if (setup) {
    return (
      <div class="app">
        <main class="screen"><Setup /></main>
      </div>
    );
  }

  if (importing) {
    return (
      <div class="app">
        <main class="screen">
          <Import onClose={() => setImporting(false)} />
        </main>
      </div>
    );
  }

  return (
    <div class="app">
      <main class="screen">
        {tab === 'today' && <Today onOpenSettings={() => go('settings')} onStartDay={startDay} />}
        {tab === 'log' && <Log draft={draft} onDraftUsed={() => setDraft(undefined)} onOpenImport={() => setImporting(true)} />}
        {tab === 'progress' && <Progress />}
        {tab === 'friend' && <Friend />}
        {tab === 'body' && <Body />}
        {tab === 'settings' && <Settings onOpenImport={() => setImporting(true)} />}
      </main>
      <nav class="tabbar">
        {TABS.map((t) => (
          <button key={t.id} class={t.id === tab ? 'tab active' : 'tab'} onClick={() => go(t.id)}>
            <span class="tab-icon" aria-hidden="true">{t.icon}</span>
            <span>{t.label}</span>
          </button>
        ))}
      </nav>
    </div>
  );
}
