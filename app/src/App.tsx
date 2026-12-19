import { useState, useEffect, useRef } from 'react';
import { X } from 'lucide-react';
import { PUBLISHABLE_KEY, REDIRECT_URI } from './config';
import { startOAuthRedirect, consumeOAuthCallback, hasOAuthCallback } from './tone3000-client';
import type { OAuthOptions } from './tone3000-client';
import { t3kClient } from './client';
import type { Model, EmbeddedUser } from './types';
import type { Preset, BlockKind, NamBlock, Slot } from './lib/flash';
import { analyzeNamFile, isPedalCompatible, bankName, toBankChars, MAX_NAME_LENGTH, emptyPreset, emptyPresets, MAX_PRESETS, isNamFile, isIrFile, isNamKind } from './lib/flash';
import { PEDAL_WEIGHT_COUNT } from './lib/namb';
import { readBankDirectory } from './lib/serial';
import { resolvePedalBank } from './lib/sync';
import { loadPresets, savePresets } from './lib/store';
import { Header } from './components/Header';
import { ApiKeyDialog } from './components/ApiKeyDialog';
import { Splash } from './components/Splash';
import { Chain } from './components/Chain';
import { BlockDetail } from './components/BlockDetail';
import { PresetPreview, previewKey, hasBlocks } from './components/PresetPreview';
import { Pedal } from './components/Pedal';
import { FlashDialog } from './components/FlashDialog';
import { Spinner } from './components/Spinner';

// This load may be TONE3000 redirecting back from login or the tone browser.
// Consume it once at module load (StrictMode runs effects twice).
const returning = hasOAuthCallback();
const oauthResult = consumeOAuthCallback(PUBLISHABLE_KEY, REDIRECT_URI);

const KINDS = ['nam', 'nam2', 'ir'] as const;
const LOGIN_OPTIONS: OAuthOptions = { menubar: true };
// Slot 1 is an A2 capture. Slot 2 takes a second capture or a cab IR, so its
// picker is open to both formats and every gear but spaces (room/reverb IRs);
// IR tones pass through the architecture filter untouched.
const SELECT_OPTIONS: Record<Slot, OAuthOptions> = {
  1: { prompt: 'select_tone', format: 'nam', architecture: 2, menubar: true, preview: true },
  2: { prompt: 'select_tone', architecture: 2, gears: 'amp_amp-cab_pedal_outboard_cab_experimental', menubar: true, preview: true },
};

// A full list is up to 256 .nam files: download a few at a time.
const MAX_DOWNLOADS = 4;

// The last session's presets come back from localStorage (without the parsed
// .nam, which is re-downloaded once signed in).
const restored = loadPresets();

export default function App() {
  const [user, setUser] = useState<EmbeddedUser | null>(null);
  // Coming back from the tone browser (already signed in): skip the splash.
  const [entered, setEntered] = useState(() => returning && t3kClient.isConnected());
  const [presets, setPresets] = useState<Preset[]>(() => restored?.presets ?? emptyPresets());
  const [selected, setSelected] = useState(restored?.selected ?? 0);
  const [previewInput, setPreviewInput] = useState<string | null>(restored?.previewInput ?? null);
  const [block, setBlock] = useState<BlockKind>('nam');
  const [loading, setLoading] = useState(false);
  // Number of .nam downloads in flight (restore and sync check several at once).
  const [checkCount, setCheckCount] = useState(0);
  const checking = checkCount > 0;
  // Waiting on TONE3000: navigating away, or exchanging the code on return.
  const [browsing, setBrowsing] = useState(returning);
  const [syncing, setSyncing] = useState(false);
  const [flashOpen, setFlashOpen] = useState(false);
  const [keyOpen, setKeyOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const updatePreset = (i: number, fn: (p: Preset) => Preset) =>
    setPresets((prev) => prev.map((p, j) => (j === i ? fn(p) : p)));

  // Remember the session for next time.
  // The tone browser leaves the page, so a failed save would lose the list.
  useEffect(() => {
    if (!savePresets(presets, selected, previewInput)) {
      setError('This browser could not save the preset list. Flash before picking another tone, or remove some presets.');
    }
  }, [presets, selected, previewInput]);

  // Model ids being downloaded, and the queue that limits how many run at once.
  const inFlight = useRef(new Set<number>());
  const active = useRef(0);
  const waiting = useRef<(() => void)[]>([]);

  // Download and validate a .nam; store the parsed JSON on every block using that
  // model, or report why not. Blocks are matched by model id because presets can be
  // moved or removed while the download runs.
  const checkNam = async (model: Model) => {
    if (inFlight.current.has(model.id)) return;
    inFlight.current.add(model.id);
    setCheckCount((c) => c + 1);
    setError(null);
    if (active.current >= MAX_DOWNLOADS) await new Promise<void>((go) => waiting.current.push(go));
    else active.current++;
    try {
      const res = await t3kClient.fetchFile(model.model_url);
      if (!res.ok) throw new Error(`Download failed: ${res.status}`);
      const { namJson, numWeights, architecture } = analyzeNamFile(await res.text());
      if (!isPedalCompatible(numWeights)) {
        throw new Error(`${architecture} model with ${numWeights} weights. The pedal runs A2-Lite models only (${PEDAL_WEIGHT_COUNT} weights).`);
      }
      const fill = <B extends NamBlock | null>(b: B): B => (b && b.model.id === model.id ? { ...b, namJson } : b);
      setPresets((prev) => prev.map((p) => ({ ...p, nam: fill(p.nam), nam2: fill(p.nam2) })));
    } catch (err) {
      setError(`${model.name}: ${(err as Error).message}`);
    } finally {
      // Hand the download slot straight to the next one waiting.
      const next = waiting.current.shift();
      if (next) next();
      else active.current--;
      inFlight.current.delete(model.id);
      setCheckCount((c) => c - 1);
    }
  };

  // Re-validate every NAM block that has no parsed .nam yet (restored or synced).
  const checkPending = (list: Preset[]) => {
    for (const p of list) {
      for (const b of [p.nam, p.nam2]) {
        if (b && b.namJson == null) checkNam(b.model);
      }
    }
  };

  // Read the bank directory off the plugged-in pedal and rebuild the presets from it.
  const syncFromPedal = async () => {
    setError(null);
    setNotice(null);
    setSyncing(true);
    try {
      const bank = await readBankDirectory();
      const { presets: synced, selected: current, warnings } = await resolvePedalBank(bank, t3kClient);
      setPresets(synced);
      setSelected(current);
      setBlock('nam');
      checkPending(synced);
      if (warnings.length) setNotice(`Synced from pedal. ${warnings.join(' ')}`);
    } catch (err) {
      if ((err as DOMException)?.name !== 'NotFoundError') setError(`Sync failed: ${(err as Error).message}`);
    } finally {
      setSyncing(false);
    }
  };

  const setModel = (model: Model) => {
    const i = selected;
    if (isNamKind(block)) {
      updatePreset(i, (p) => (p[block] ? { ...p, [block]: { ...p[block]!, model, namJson: null } } : p));
      checkNam(model);
    } else {
      updatePreset(i, (p) => (p.ir ? { ...p, ir: { ...p.ir, model } } : p));
    }
  };

  // Restore a stored session.
  useEffect(() => {
    if (!t3kClient.isConnected()) return;
    t3kClient.getUser().then(setUser).catch(() => t3kClient.clearTokens());
  }, []);

  // Once in, fetch the .nam files for the presets restored from localStorage.
  useEffect(() => {
    if (entered) checkPending(presets);
  }, [entered]);

  // Finish a login or tone selection that redirected back to this page.
  useEffect(() => {
    let live = true;
    oauthResult.then(async (result) => {
      if (!live || !result) return;
      setBrowsing(false);
      if (!result.ok) {
        if (result.error !== 'canceled') setError('Sign in failed. Try again.');
        return;
      }
      t3kClient.setTokens(result.tokens);
      setEntered(true);
      t3kClient.getUser().then(setUser).catch(() => {});
      const target = result.returnData as { preset: number; slot: Slot } | undefined;
      if (result.canceled || !result.toneId || !target) return;

      const { preset: i, slot } = target;
      setSelected(i);
      setLoading(true);
      try {
        const [tone, list] = await Promise.all([
          t3kClient.getTone(result.toneId),
          t3kClient.listModels(result.toneId),
        ]);
        // Slot 2 accepts either format; the tone's files decide which block it becomes.
        const nams = list.data.filter(isNamFile);
        const irs = slot === 2 ? list.data.filter(isIrFile) : [];
        const kind: BlockKind = nams.length ? (slot === 1 ? 'nam' : 'nam2') : 'ir';
        const models = kind === 'ir' ? irs : nams;
        if (models.length === 0) throw new Error(slot === 1 ? 'No A2 models in this tone.' : 'No A2 models or IR files in this tone.');
        const blk = { tone, models, model: models[0] };
        if (isNamKind(kind)) {
          // Slot 2 holds one block: a new NAM replaces any IR, and vice versa.
          updatePreset(i, (p) => ({ ...p, ir: kind === 'nam2' ? null : p.ir, [kind]: { ...blk, namJson: null } }));
          setLoading(false);
          await checkNam(models[0]);
        } else {
          updatePreset(i, (p) => ({ ...p, nam2: null, ir: blk }));
        }
        setBlock(kind);
      } catch (err) {
        setError((err as Error).message || 'Could not load the tone. Try again.');
      } finally {
        setLoading(false);
      }
    });
    return () => {
      live = false;
    };
  }, []);

  // Back from TONE3000 via the back button (page restored from bfcache): not waiting anymore.
  useEffect(() => {
    const onShow = (e: PageTransitionEvent) => e.persisted && setBrowsing(false);
    window.addEventListener('pageshow', onShow);
    return () => window.removeEventListener('pageshow', onShow);
  }, []);

  const open = (options: OAuthOptions, returnData?: { preset: number; slot: Slot }) => {
    setError(null);
    if (!PUBLISHABLE_KEY) {
      setKeyOpen(true);
      return;
    }
    setBrowsing(true);
    startOAuthRedirect(PUBLISHABLE_KEY, REDIRECT_URI, options, returnData);
  };
  const signedIn = !!user || t3kClient.isConnected();
  const enter = () => (signedIn ? setEntered(true) : open(LOGIN_OPTIONS));
  const select = (slot: Slot) => open(SELECT_OPTIONS[slot], { preset: selected, slot });
  const remove = (kind: BlockKind) => updatePreset(selected, (p) => ({ ...p, [kind]: null }));

  const addPreset = () => {
    if (presets.length >= MAX_PRESETS) return;
    setPresets([...presets, emptyPreset()]);
    setSelected(presets.length);
    setBlock('nam');
  };
  const removePreset = () => {
    if (presets.length <= 1) return;
    setPresets(presets.filter((_, i) => i !== selected));
    setSelected(Math.min(selected, presets.length - 2));
  };
  const movePreset = (by: -1 | 1) => {
    const to = selected + by;
    if (to < 0 || to >= presets.length) return;
    const next = [...presets];
    [next[selected], next[to]] = [next[to], next[selected]];
    setPresets(next);
    setSelected(to);
  };

  const preset = presets[selected];
  // Show the chosen block, else fall back to whatever is assigned (block 1 first).
  const detailKind: BlockKind = (preset[block] ? block : KINDS.find((k) => preset[k])) ?? 'nam';
  const detail = preset[detailKind];

  return (
    <>
      <Header user={user} onApiKey={() => setKeyOpen(true)} />

      {error && (
        <div className="banner banner-error banner-top">
          <span>{error}</span>
          <button className="btn-icon plain" onClick={() => setError(null)} aria-label="Dismiss">
            <X size={14} />
          </button>
        </div>
      )}
      {notice && (
        <div className="banner banner-top">
          <span>{notice}</span>
          <button className="btn-icon plain" onClick={() => setNotice(null)} aria-label="Dismiss">
            <X size={14} />
          </button>
        </div>
      )}

      {!entered && <Splash signedIn={signedIn} busy={browsing} onContinue={enter} />}

      {entered && (
        <main className="main">
          <section className="card">
            <div className="section-title">
              <span className="label">Preset {selected + 1}</span>
              {(loading || browsing) && <Spinner />}
            </div>
            <label className="preset-rename">
              <span className="label">Name</span>
              <input
                value={preset.name ?? ''}
                placeholder={bankName(preset.nam?.model.name ?? '') || 'Name shown on the pedal'}
                maxLength={MAX_NAME_LENGTH}
                onChange={(e) => {
                  const name = toBankChars(e.target.value) || undefined;
                  updatePreset(selected, (p) => ({ ...p, name }));
                }}
              />
            </label>
            <Chain
              preset={preset}
              active={detailKind}
              checking={checking}
              onOpen={setBlock}
              onSwap={select}
              onRemove={remove}
            />
            {hasBlocks(preset) && (
              <PresetPreview
                key={previewKey(preset, selected)}
                index={selected}
                preset={preset}
                checking={checking}
                input={previewInput}
                onInput={setPreviewInput}
              />
            )}
            {detail && <BlockDetail kind={detailKind} block={detail} checking={checking} onModel={setModel} />}
          </section>
          <Pedal
            presets={presets}
            selected={selected}
            syncing={syncing}
            checking={checking}
            onAdd={addPreset}
            onRemove={removePreset}
            onMove={movePreset}
            onSelect={(i) => {
              setSelected(i);
              setBlock('nam');
            }}
            onFlash={() => setFlashOpen(true)}
            onSync={syncFromPedal}
          />
        </main>
      )}

      {keyOpen && <ApiKeyDialog onClose={() => setKeyOpen(false)} />}
      {flashOpen && <FlashDialog presets={presets} onClose={() => setFlashOpen(false)} />}
    </>
  );
}
