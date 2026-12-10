import { render } from 'preact';
import './styles/global.css';
import { App } from './shell/App';
import { registerSW } from 'virtual:pwa-register';

registerSW({ immediate: true });
// Agent (MCP) control is for local development only; it is not part of the production bundle.
if (import.meta.env.DEV) void import('./agent/start').then((m) => m.startAgent());
render(<App />, document.getElementById('app') as HTMLElement);
