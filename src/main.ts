import '@fontsource-variable/sora';
import '@fontsource/ibm-plex-mono/latin-400.css';
import './style.css';
import { pageFromPath } from './page';

const page = pageFromPath(location.pathname);
await (page === 'average' ? import('./average-page') : page === 'target' ? import('./target-page') : import('./converter-page'));
