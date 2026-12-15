export interface LegacyPineScript {
  cellId: string;
  source: string;
}

const STORAGE_KEY = 'viewk-pine-scripts-v1';

export function loadLegacyPineScripts(): LegacyPineScript[] {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((item): item is LegacyPineScript => {
      if (!item || typeof item !== 'object') return false;
      const value = item as Partial<LegacyPineScript>;
      return typeof value.cellId === 'string' && typeof value.source === 'string';
    });
  } catch {
    return [];
  }
}

export function saveLegacyPineScripts(list: LegacyPineScript[]): void {
  try {
    if (list.length === 0) {
      window.localStorage.removeItem(STORAGE_KEY);
      return;
    }
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(list));
  } catch {
    // Persistence is best-effort.
  }
}
