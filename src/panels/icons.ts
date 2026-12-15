import { registerIcon, svg16 } from '@luxalgo/vela/ui';

export function registerPanelIcons(): void {
  registerIcon(
    'vk-watchlist',
    svg16(
      '<rect x="2" y="2.5" width="12" height="11" rx="1.5"/><path d="M4.5 5.5h7M4.5 8h7M4.5 10.5h4.5"/>',
    ),
  );
  registerIcon(
    'vk-screener',
    svg16(
      '<path d="M2 4h12M2 8h12M2 12h12"/><circle cx="5" cy="4" r="1.2" fill="currentColor" stroke="none"/><circle cx="10" cy="8" r="1.2" fill="currentColor" stroke="none"/><circle cx="7" cy="12" r="1.2" fill="currentColor" stroke="none"/>',
    ),
  );
  registerIcon(
    'vk-options',
    svg16('<path d="M2.5 3.5h11l-4 4.2v5l-3 1.3V7.7z"/>'),
  );
  registerIcon(
    'vk-pine',
    svg16('<path d="M6 3.5 3 8l3 4.5M10 3.5 13 8l-3 4.5"/>'),
  );
  registerIcon(
    'vk-explore',
    svg16(
      '<circle cx="8" cy="8" r="6"/><path d="m10.5 5.5-1.6 3.4-3.4 1.6 1.6-3.4z"/>',
    ),
  );
  registerIcon(
    'vk-refresh',
    svg16('<path d="M13 8a5 5 0 1 1-1.46-3.54M13 3.5v2.8h-2.8"/>'),
  );
}
