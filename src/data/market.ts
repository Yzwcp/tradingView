export const SOURCE_ID = 'mt5';
export const SOURCE_LABEL = 'MT5';
export const WORKSPACE_STORAGE_KEY = 'viewk-workspace-v2';
export const SUPPORTED_TIMEFRAMES = [
  '1',
  '5',
  '15',
  '30',
  '60',
  '120',
  '240',
  'D',
  'W',
  'M',
] as const;

export function stripSource(symbol: string): string {
  const raw = symbol.trim();
  return raw.includes(':') ? raw.slice(raw.indexOf(':') + 1) : raw;
}

export function withSource(ticker: string): string {
  return `${SOURCE_ID}:${stripSource(ticker)}`;
}
