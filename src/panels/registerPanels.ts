import { registerLocale } from '@luxalgo/vela';
import zhHans from '@luxalgo/vela/locales/zh-Hans';
import { registerPanelIcons } from './icons';
import { registerPlaceholderPanels } from './placeholders';
import { registerWatchlistPanel } from './watchlist';

let registered = false;

export function registerPanels(): void {
  if (registered) return;
  registered = true;
  registerLocale(zhHans);
  registerPanelIcons();
  registerWatchlistPanel();
  registerPlaceholderPanels();
}
