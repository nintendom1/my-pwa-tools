import { render } from 'preact';
import './styles/global.css';
import { App } from './shell/App';
import { registerSW } from 'virtual:pwa-register';

registerSW({ immediate: true });
render(<App />, document.getElementById('app') as HTMLElement);
