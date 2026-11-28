import { useEffect, useRef, useState } from 'react';
import { Moon, Plug, Search, Settings, Sun } from 'lucide-react';
import type { Conversation } from '../../shared/types';
import { PLATFORM_META, PlatformIcon } from './PlatformIcon';

interface Props {
  conversations: Conversation[];
  theme: 'light' | 'dark';
  onSelectConversation: (conv: Conversation) => void;
  onOpenConnections: () => void;
  onOpenSettings: () => void;
  onToggleTheme: () => void;
  onClose: () => void;
}

export function CommandPalette({
  conversations,
  theme,
  onSelectConversation,
  onOpenConnections,
  onOpenSettings,
  onToggleTheme,
  onClose,
}: Props) {
  const [query, setQuery] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    inputRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const q = query.trim().toLowerCase();
  const filtered = conversations.filter(
    (c) =>
      !q ||
      c.title.toLowerCase().includes(q) ||
      c.platform.toLowerCase().includes(q) ||
      c.lastMessagePreview.toLowerCase().includes(q)
  );

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="palette-card" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Quick Switcher">
        <div className="palette-input-row">
          <Search size={17} color="var(--text-tertiary)" />
          <input
            ref={inputRef}
            className="palette-input"
            placeholder="Jump to a conversation, person, or action…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          <span className="kbd-hint" style={{ position: 'static' }}>
            ESC
          </span>
        </div>

        <div className="palette-results">
          <div className="conv-section-label">Conversations</div>
          {filtered.length === 0 ? (
            <div style={{ padding: '8px 11px', fontSize: 12.5, color: 'var(--text-tertiary)' }}>
              No matching conversations
            </div>
          ) : (
            filtered.slice(0, 7).map((conv) => (
              <button
                key={conv.id}
                className="palette-item"
                onClick={() => {
                  onSelectConversation(conv);
                  onClose();
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
                  <div className="avatar avatar-sm" style={{ background: conv.avatarColor }}>
                    {conv.avatarInitials}
                  </div>
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontWeight: 600, fontSize: 13.5 }}>{conv.title}</div>
                    <div
                      style={{
                        fontSize: 12,
                        color: 'var(--text-secondary)',
                        whiteSpace: 'nowrap',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        maxWidth: 360,
                      }}
                    >
                      {conv.lastMessagePreview}
                    </div>
                  </div>
                </div>
                <span className="platform-chip">
                  <PlatformIcon platform={conv.platform} size={11} colored />
                  {PLATFORM_META[conv.platform].shortName}
                </span>
              </button>
            ))
          )}

          <div className="conv-section-label" style={{ marginTop: 6 }}>
            Actions
          </div>
          <button
            className="palette-item"
            onClick={() => {
              onClose();
              onOpenConnections();
            }}
          >
            <span style={{ display: 'flex', alignItems: 'center', gap: 9, fontSize: 13.5, fontWeight: 500 }}>
              <Plug size={15} color="var(--accent)" />
              Manage Platform Connections
            </span>
          </button>
          <button
            className="palette-item"
            onClick={() => {
              onClose();
              onOpenSettings();
            }}
          >
            <span style={{ display: 'flex', alignItems: 'center', gap: 9, fontSize: 13.5, fontWeight: 500 }}>
              <Settings size={15} color="var(--accent)" />
              Options &amp; Visible Platforms
            </span>
          </button>
          <button
            className="palette-item"
            onClick={() => {
              onToggleTheme();
              onClose();
            }}
          >
            <span style={{ display: 'flex', alignItems: 'center', gap: 9, fontSize: 13.5, fontWeight: 500 }}>
              {theme === 'light' ? <Moon size={15} /> : <Sun size={15} />}
              Switch to {theme === 'light' ? 'Dark' : 'Light'} Appearance
            </span>
          </button>
        </div>
      </div>
    </div>
  );
}
