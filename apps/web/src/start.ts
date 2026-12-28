import './lib/i18n/scripts.css';
import {loadLanguage} from './lib/i18n/load';

// The words come first, so that a text in a constant is already in the right language when its file is read.
void loadLanguage().then(async () => {
  if (location.pathname === '/owner' || location.pathname === '/owner/') await import('./owner');
  else await import('./main');
});
