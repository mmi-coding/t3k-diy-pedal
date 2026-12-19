// Preset state in localStorage, so the next visit from the same browser starts
// where the last one left off. The parsed .nam JSON is not stored (large, and
// re-downloaded on restore); everything else is.

import type { NamBlock, Preset } from './flash';
import { MAX_PRESETS, emptyPresets } from './flash';

const KEY = 't3k_pedal_presets_v1';

interface Stored {
  presets: Preset[];
  selected: number;
  /** DI input the preset preview plays, by URL. */
  previewInput: string | null;
}

const stripNam = (b: NamBlock | null): NamBlock | null => (b ? { ...b, namJson: null } : null);

export function savePresets(presets: Preset[], selected: number, previewInput: string | null): boolean {
  try {
    const stored: Stored = {
      presets: presets.map((p) => ({ ...p, nam: stripNam(p.nam), nam2: stripNam(p.nam2) })),
      selected,
      previewInput,
    };
    localStorage.setItem(KEY, JSON.stringify(stored));
    return true;
  } catch {
    // Storage full or disabled: the session still works, it just isn't remembered.
    return false;
  }
}

export function loadPresets(): Stored | null {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return null;
    const stored = JSON.parse(raw) as Partial<Stored>;
    if (!Array.isArray(stored.presets)) return null;
    const list = stored.presets.slice(0, MAX_PRESETS);
    const presets = emptyPresets(list.length || undefined);
    list.forEach((p, i) => {
      if (p && typeof p === 'object') {
        presets[i] = { name: typeof p.name === 'string' ? p.name : undefined, nam: stripNam(p.nam ?? null), nam2: stripNam(p.nam2 ?? null), ir: p.ir ?? null };
      }
    });
    const selected = Number.isInteger(stored.selected) ? Math.min(Math.max(0, stored.selected!), presets.length - 1) : 0;
    const previewInput = typeof stored.previewInput === 'string' ? stored.previewInput : null;
    return { presets, selected, previewInput };
  } catch {
    return null;
  }
}
