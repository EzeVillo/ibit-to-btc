import '@fontsource-variable/sora';
import '@fontsource/ibm-plex-mono/latin-400.css';
import './style.css';
import { pageFromPath } from './page';

await (pageFromPath(location.pathname) === 'average' ? import('./average-page') : import('./converter-page'));
