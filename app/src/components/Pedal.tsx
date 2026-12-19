// Pedal panel: the preset list (add, remove, reorder) plus the flash and sync buttons.
import { useEffect, useRef } from 'react';
import { ArrowDown, ArrowUp, Cpu, Download, Plus, Trash2, Zap } from 'lucide-react';
import type { Preset } from '../lib/flash';
import { MAX_PRESETS, isReady } from '../lib/flash';
import { isWebSerialSupported } from '../lib/serial';
import { Spinner } from './Spinner';

const presetName = (p: Preset) => p.nam?.model.name ?? (p.nam2 || p.ir ? '(no first block)' : '(empty)');

function PresetList({ presets, selected, onSelect }: { presets: Preset[]; selected: number; onSelect: (i: number) => void }) {
  const current = useRef<HTMLLIElement>(null);
  useEffect(() => {
    current.current?.scrollIntoView({ block: 'nearest' });
  }, [selected]);

  return (
    <ul className="presets" aria-label="Presets">
      {presets.map((p, i) => (
        <li key={i} ref={i === selected ? current : null}>
          <button className={`preset-row${i === selected ? ' on' : ''}`} aria-pressed={i === selected} onClick={() => onSelect(i)}>
            <span className="preset-num">P{String(i + 1).padStart(2, '0')}</span>
            <span className="preset-name">{presetName(p)}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}

interface Props {
  presets: Preset[];
  selected: number;
  syncing: boolean;
  /** Models are still downloading: the bank can't be built yet. */
  checking: boolean;
  /** Release tag of the firmware this build can install, or null when it ships none. */
  firmwareVersion: string | null;
  onSelect: (i: number) => void;
  onAdd: () => void;
  onRemove: () => void;
  onMove: (by: -1 | 1) => void;
  onFlash: () => void;
  onSync: () => void;
  onFirmware: () => void;
}

export function Pedal({
  presets,
  selected,
  syncing,
  checking,
  firmwareVersion,
  onSelect,
  onAdd,
  onRemove,
  onMove,
  onFlash,
  onSync,
  onFirmware,
}: Props) {
  const count = presets.filter(isReady).length;
  const canSync = isWebSerialSupported();

  return (
    <aside className="card">
      <div className="section-title">
        <span className="label">Pedal</span>
        <span className="label">{count}/{presets.length}</span>
      </div>
      <PresetList presets={presets} selected={selected} onSelect={onSelect} />
      <div className="preset-tools">
        <button className="btn" disabled={syncing || presets.length >= MAX_PRESETS} onClick={onAdd}>
          <Plus size={14} />
          Add preset
        </button>
        <button className="btn-icon" disabled={syncing || selected === 0} onClick={() => onMove(-1)} aria-label="Move preset up">
          <ArrowUp size={14} />
        </button>
        <button className="btn-icon" disabled={syncing || selected === presets.length - 1} onClick={() => onMove(1)} aria-label="Move preset down">
          <ArrowDown size={14} />
        </button>
        <button className="btn-icon" disabled={syncing || presets.length <= 1} onClick={onRemove} aria-label="Remove preset">
          <Trash2 size={14} />
        </button>
      </div>
      <button className="btn btn-primary btn-block pedal-flash" disabled={count === 0 || syncing || checking} onClick={onFlash}>
        <Zap size={14} />
        Flash to pedal
      </button>
      <button
        className="btn btn-block pedal-sync"
        disabled={!canSync || syncing}
        onClick={onSync}
        title={canSync ? 'Load the presets currently on the plugged-in pedal' : 'Web Serial is not supported in this browser; use Chrome or Edge.'}
      >
        {syncing ? <Spinner /> : <Download size={14} />}
        {syncing ? 'Reading pedal' : 'Sync from pedal'}
      </button>
      {firmwareVersion && (
        <button
          className="btn btn-block pedal-firmware"
          disabled={syncing}
          onClick={onFirmware}
          title="Install the prebuilt firmware on a new pedal, or update it"
        >
          <Cpu size={14} />
          Install firmware {firmwareVersion}
        </button>
      )}
    </aside>
  );
}
