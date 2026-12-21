import { render } from 'preact';
import './styles/global.css';
import { App } from './shell/App';
import { startServiceWorker } from './shell/sw';

startServiceWorker();
render(<App />, document.getElementById('app') as HTMLElement);
