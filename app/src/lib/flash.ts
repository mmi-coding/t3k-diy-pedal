// Preset slots -> .namb conversion -> bank image -> DfuSe write to QSPI.

import { convertNamToNamb, PEDAL_WEIGHT_COUNT } from './namb';
import { buildBank, decodeWavChannel0At48k, processIr, MODEL_BANK_ADDR, MODEL_BANK_MAX_SIZE } from './bank';
import type { BankPreset } from './bank';
import { DfuDevice } from './webdfu';
import type { FlashProgress } from './webdfu';
import type { Model, Tone } from '../types';

// A chain block: a tone with its selectable models and the active one.
export interface Block {
  tone: Tone;
  models: Model[];
  model: Model;
}

// NAM block carries the parsed .nam once validated; null while checking.
export interface NamBlock extends Block {
  namJson: unknown | null;
}

// Preset chain: A2-Lite NAM on block 1; block 2 is a second A2-Lite NAM or a
// cab IR (mutually exclusive — setting one clears the other).
export interface Preset {
  /** Name shown on the pedal. Absent: the first block's model name. */
  name?: string;
  nam: NamBlock | null;
  nam2: NamBlock | null;
  ir: Block | null;
}
export type BlockKind = 'nam' | 'nam2' | 'ir';
export type NamKind = 'nam' | 'nam2';
export const isNamKind = (kind: BlockKind): kind is NamKind => kind !== 'ir';
/** Chain position: slot 1 holds `nam`; slot 2 holds `nam2` or `ir`. */
export type Slot = 1 | 2;
/** The block currently filling a slot, if any. */
export const slotKind = (p: Preset, slot: Slot): BlockKind | null =>
  slot === 1 ? (p.nam && 'nam') : p.nam2 ? 'nam2' : p.ir ? 'ir' : null;

// Preset N is bank entry N-1. The list starts at DEFAULT_PRESETS (the four rotary
// positions of the stock pedal) and can grow to MAX_PRESETS for firmware with more
// (MIDI program change 0..127).
export const DEFAULT_PRESETS = 4;
export const MAX_PRESETS = 128;
export const emptyPreset = (): Preset => ({ nam: null, nam2: null, ir: null });
export const emptyPresets = (n = DEFAULT_PRESETS): Preset[] => Array.from({ length: n }, emptyPreset);
const namReady = (b: NamBlock | null) => b?.namJson != null;
export const isReady = (p: Preset) => namReady(p.nam) && (p.nam2 === null || namReady(p.nam2));

// The bank holds 31 printable ASCII characters. Accents are dropped, anything else is '?'.
export const MAX_NAME_LENGTH = 31;
export const toBankChars = (s: string) =>
  s.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^\x20-\x7e]/g, '?').slice(0, MAX_NAME_LENGTH);
/** A name as written to the bank. Trimmed, because the 'B' directory reply is read line by line. */
export const bankName = (s: string) => toBankChars(s).trim();

// Firmware treats a zero-size entry as "no model" and passes audio through.
const EMPTY_PRESET_NAME = '(empty)';

export const isNamFile = (m: Model) => m.model_url.toLowerCase().endsWith('.nam');
export const isIrFile = (m: Model) => m.model_url.toLowerCase().endsWith('.wav');

/** Parse and convert a .nam so incompatible models are rejected before staging. */
export function analyzeNamFile(text: string): { namJson: unknown; numWeights: number; architecture: string } {
  const namJson = JSON.parse(text);
  const { numWeights, architecture } = convertNamToNamb(namJson);
  return { namJson, numWeights, architecture };
}

export const isPedalCompatible = (numWeights: number) => numWeights === PEDAL_WEIGHT_COUNT;

export async function buildBankImage(
  presets: Preset[],
  fetchFile: (modelUrl: string) => Promise<ArrayBuffer>,
): Promise<Uint8Array> {
  if (!presets.some(isReady)) throw new Error('No presets assigned');

  // A block that is still loading or failed its check must not be flashed as an empty preset.
  const unready = presets.flatMap((p, i) => ((p.nam || p.nam2 || p.ir) && !isReady(p) ? [i + 1] : []));
  if (unready.length) {
    const list = unready.length > 6 ? `${unready.slice(0, 6).join(', ')} and ${unready.length - 6} more` : unready.join(', ');
    throw new Error(`Preset ${list}: a model is missing or not loaded. Fix or remove it, then flash again.`);
  }

  const entries: BankPreset[] = [];
  for (const p of presets) {
    if (!isReady(p)) {
      entries.push({ name: bankName(p.name ?? '') || EMPTY_PRESET_NAME, namb: new Uint8Array(0), namb2: null, ir: null });
      continue;
    }
    const namb = convertNamToNamb(p.nam!.namJson).data;
    const namb2 = p.nam2 ? convertNamToNamb(p.nam2.namJson).data : null;
    const ir = p.ir ? processIr(await decodeWavChannel0At48k(await fetchFile(p.ir.model.model_url)), 48000) : null;
    entries.push({
      name: bankName(p.name ?? '') || bankName(p.nam!.model.name),
      namb,
      namb2,
      ir,
      namModelId: p.nam!.model.id,
      block2ModelId: (p.nam2 ?? p.ir)?.model.id ?? 0,
    });
  }

  const bank = buildBank(entries);
  if (bank.length > MODEL_BANK_MAX_SIZE) {
    throw new Error(`Bank is ${(bank.length / 1024).toFixed(0)} KB, limit is ${MODEL_BANK_MAX_SIZE / 1024} KB`);
  }
  return bank;
}

/** Caller puts the pedal in DFU mode first. */
export async function flashBank(bank: Uint8Array, progress?: FlashProgress): Promise<void> {
  const dfu = await DfuDevice.request();
  try {
    await dfu.flash(MODEL_BANK_ADDR, bank, progress);
    await dfu.leave();
  } catch (err) {
    await dfu.close();
    throw err;
  }
}
