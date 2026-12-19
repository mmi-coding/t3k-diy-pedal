// Enter or remove the TONE3000 publishable key the app signs in with.
import { useState } from 'react';
import { X } from 'lucide-react';
import { KEY_PREFIX, REDIRECT_URI, storedKey, storeKey } from '../config';
import { t3kClient } from '../client';

export function ApiKeyDialog({ onClose }: { onClose: () => void }) {
  const [key, setKey] = useState(storedKey);
  const [error, setError] = useState<string | null>(null);
  const value = key.trim();
  const valid = value.startsWith(KEY_PREFIX) && value.length > KEY_PREFIX.length;

  // Tokens belong to the key they were issued for, so changing it signs out.
  const apply = (next: string) => {
    try {
      storeKey(next);
    } catch {
      setError('This browser could not save the key.');
      return;
    }
    t3kClient.clearTokens();
    window.location.reload();
  };

  return (
    <div className="backdrop" onClick={onClose}>
      <form
        className="dialog"
        onClick={(e) => e.stopPropagation()}
        onSubmit={(e) => {
          e.preventDefault();
          if (valid) apply(value);
        }}
      >
        <span className="label">TONE3000 API key</span>
        <button type="button" className="btn-icon plain dialog-close" onClick={onClose} aria-label="Close">
          <X size={14} />
        </button>
        <p className="muted">
          On tone3000.com, open Settings &gt; API Keys, copy your publishable key and register{' '}
          <strong>{REDIRECT_URI}</strong> as a redirect URI. The key is saved in this browser only.
        </p>
        <input
          className="text-input"
          autoFocus
          value={key}
          placeholder={`${KEY_PREFIX}...`}
          aria-label="Publishable key"
          spellCheck={false}
          onChange={(e) => setKey(e.target.value)}
        />
        {value && !valid && <p className="error-text">A publishable key starts with {KEY_PREFIX}</p>}
        {error && <p className="error-text">{error}</p>}
        <div className="status-row">
          <button type="submit" className="btn btn-primary" disabled={!valid}>
            Save and reload
          </button>
          {storedKey && (
            <button type="button" className="btn" onClick={() => apply('')}>
              Remove key
            </button>
          )}
        </div>
      </form>
    </div>
  );
}
