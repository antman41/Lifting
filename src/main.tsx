import { render } from 'preact';
import { registerSW } from 'virtual:pwa-register';
import { App } from './app';
import { startSync } from './link';
import './styles.css';

// Check for a new version on launch and every time the app comes back to the foreground
// (iOS keeps Home Screen apps suspended, so launch alone isn't enough).
registerSW({
  immediate: true,
  onRegisteredSW(_url, reg) {
    if (!reg) return;
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') reg.update().catch(() => undefined);
    });
  },
});

// Ask iOS to keep our data even when storage gets tight. Installed Home Screen apps
// usually get this granted; the Settings screen shows the result.
navigator.storage?.persist?.().catch(() => undefined);

startSync();

render(<App />, document.getElementById('app')!);
