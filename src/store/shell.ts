import { create } from 'zustand';

interface ShellStore {
  activeCellId: string;
  activeInstrument: string | null;
  setActive: (activeCellId: string, activeInstrument: string | null) => void;
}

export const useShellStore = create<ShellStore>((set) => ({
  activeCellId: '',
  activeInstrument: null,
  setActive: (activeCellId, activeInstrument) =>
    set({ activeCellId, activeInstrument }),
}));
