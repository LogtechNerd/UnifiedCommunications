import { Archive, Bell, BellOff, Pin } from 'lucide-react';
import type { Conversation } from '../../shared/types';
import { PLATFORM_META, PlatformIcon } from './PlatformIcon';

interface Props {
  conversation: Conversation;
  onTogglePin: () => void;
  onToggleMute: () => void;
  onArchive: () => void;
}

export function ContactDrawer({ conversation, onTogglePin, onToggleMute, onArchive }: Props) {
  const meta = PLATFORM_META[conversation.platform];

  return (
    <aside className="info-drawer" aria-label="Conversation Details">
      <div className="info-profile">
        <div className="avatar avatar-lg" style={{ background: conversation.avatarColor }}>
          {conversation.avatarInitials}
        </div>
        <h3>{conversation.title}</h3>
        <p>{conversation.subtitle || meta.name}</p>
      </div>

      <div className="info-quick-actions">
        <button className={`quick-action-card ${conversation.isPinned ? 'active' : ''}`} onClick={onTogglePin}>
          <Pin size={16} />
          <span>{conversation.isPinned ? 'Pinned' : 'Pin'}</span>
        </button>

        <button className={`quick-action-card ${conversation.isMuted ? 'active' : ''}`} onClick={onToggleMute}>
          {conversation.isMuted ? <BellOff size={16} /> : <Bell size={16} />}
          <span>{conversation.isMuted ? 'Muted' : 'Mute'}</span>
        </button>

        <button className="quick-action-card" onClick={onArchive}>
          <Archive size={16} />
          <span>Archive</span>
        </button>
      </div>

      <div className="info-section">
        <div className="info-section-title">Channel</div>
        <div className="info-kv">
          <span>Platform</span>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
            <PlatformIcon platform={conversation.platform} size={13} colored />
            {meta.name}
          </span>
        </div>
        <div className="info-kv">
          <span>Type</span>
          <span>{conversation.isGroup ? 'Group / Channel' : 'Direct Message'}</span>
        </div>
        {conversation.participantsCount && (
          <div className="info-kv">
            <span>Participants</span>
            <span>{conversation.participantsCount}</span>
          </div>
        )}
        <div className="info-kv">
          <span>Source</span>
          <span>{conversation.isDemo ? 'Local Demo Seed' : 'Live Synced'}</span>
        </div>
      </div>

      <div className="info-section" style={{ borderBottom: 'none' }}>
        <div className="info-section-title">Local Storage</div>
        <p style={{ margin: 0, fontSize: 12, color: 'var(--text-secondary)', lineHeight: 1.5 }}>
          Messages are cached locally in SQLite (<code>data/relay.db</code>) for instant offline search and zero-latency
          switching across platforms.
        </p>
      </div>
    </aside>
  );
}
