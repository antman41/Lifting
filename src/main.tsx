import { render } from 'preact';
import { registerSW } from 'virtual:pwa-register';
import { App } from './app';
import './styles.css';

registerSW({ immediate: true });

// Ask iOS to keep our data even when storage gets tight. Installed Home Screen apps
// usually get this granted; the Settings screen shows the result.
navigator.storage?.persist?.().catch(() => undefined);

render(<App />, document.getElementById('app')!);
