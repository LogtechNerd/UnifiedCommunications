import { useState } from 'react';
import { Archive, Bell, BellOff, Pin, Trash2 } from 'lucide-react';
import type { Conversation } from '../../shared/types';
import { PLATFORM_META, PlatformIcon } from './PlatformIcon';

interface Props {
  conversation: Conversation;
  onTogglePin: () => void;
  onToggleMute: () => void;
  onArchive: () => void;
  onDelete: () => Promise<void>;
}

export function ContactDrawer({ conversation, onTogglePin, onToggleMute, onArchive, onDelete }: Props) {
  const meta = PLATFORM_META[conversation.platform];
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const handleConfirmDelete = async () => {
    setDeleting(true);
    try {
      await onDelete();
    } finally {
      setDeleting(false);
    }
  };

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
          <span>Live Synced</span>
        </div>
      </div>

      <div className="info-section">
        <div className="info-section-title">Local Storage</div>
        <p style={{ margin: 0, fontSize: 12, color: 'var(--text-secondary)', lineHeight: 1.5 }}>
          Messages are cached locally in SQLite (<code>data/relay.db</code>) for instant offline search and zero-latency
          switching across platforms.
        </p>
      </div>

      <div className="info-section" style={{ borderBottom: 'none' }}>
        <div className="info-section-title">Manage Thread</div>
        {confirmDelete ? (
          <div style={{ display: 'flex', gap: 8 }}>
            <button
              className="btn-danger"
              style={{ flex: 1 }}
              disabled={deleting}
              onClick={() => void handleConfirmDelete()}
            >
              {deleting ? 'Deleting…' : 'Confirm Delete'}
            </button>
            <button
              className="btn-secondary"
              disabled={deleting}
              onClick={() => setConfirmDelete(false)}
            >
              Cancel
            </button>
          </div>
        ) : (
          <button
            className="btn-danger"
            style={{ width: '100%', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 7 }}
            onClick={() => setConfirmDelete(true)}
          >
            <Trash2 size={14} />
            Delete Local Thread
          </button>
        )}
      </div>
    </aside>
  );
}
