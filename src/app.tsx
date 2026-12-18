import { useEffect, useState } from 'preact/hooks';
import { Today } from './screens/today';
import { Log } from './screens/log';
import { Progress } from './screens/progress';
import { Settings } from './screens/settings';

const TABS = [
  { id: 'today', label: 'Today', icon: '🏋️' },
  { id: 'log', label: 'Log', icon: '📝' },
  { id: 'progress', label: 'Progress', icon: '📈' },
  { id: 'settings', label: 'Settings', icon: '⚙️' },
] as const;
type TabId = (typeof TABS)[number]['id'];

function tabFromHash(): TabId {
  const h = location.hash.replace('#', '');
  return (TABS.find((t) => t.id === h)?.id ?? 'today') as TabId;
}

export function App() {
  const [tab, setTab] = useState<TabId>(tabFromHash);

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

  return (
    <div class="app">
      <main class="screen">
        {tab === 'today' && <Today onOpenSettings={() => go('settings')} onStartDay={() => go('log')} />}
        {tab === 'log' && <Log />}
        {tab === 'progress' && <Progress />}
        {tab === 'settings' && <Settings />}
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
