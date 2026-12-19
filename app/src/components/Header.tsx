import { KeyRound } from 'lucide-react';
import type { EmbeddedUser } from '../types';
import { Tone3000Logo } from './Brand';
import { CrossOriginImage } from './CrossOriginImage';

interface Props {
  user: EmbeddedUser | null;
  onApiKey: () => void;
}

export function Header({ user, onApiKey }: Props) {
  return (
    <header className="header">
      <div className="header-brand">
        <Tone3000Logo />
        <span className="header-sub">DIY PEDAL</span>
      </div>
      <div className="header-right">
        <button className="btn" onClick={onApiKey}>
          <KeyRound size={14} />
          API key
        </button>
        {user && (
          <>
            {user.avatar_url && <CrossOriginImage src={user.avatar_url} alt="" className="avatar" />}
            <span className="muted">@{user.username}</span>
          </>
        )}
      </div>
    </header>
  );
}
