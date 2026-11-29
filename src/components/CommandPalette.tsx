import { useEffect, useRef, useState } from 'react';
import { MailPlus, Moon, RotateCw, Search, Settings, Sun } from 'lucide-react';
import type { ServiceDescriptor } from '../types';
import { PlatformIcon } from './PlatformIcon';

interface Props {
  visibleServices: ServiceDescriptor[];
  activeService: ServiceDescriptor | null;
  unreadByService: Record<string, number>;
  theme: 'light' | 'dark';
  onSelectService: (serviceId: string) => void;
  onOpenAddEmail: () => void;
  onReloadActive: () => void;
  onOpenSettings: () => void;
  onToggleTheme: () => void;
  onClose: () => void;
}

export function CommandPalette({
  visibleServices,
  activeService,
  unreadByService,
  theme,
  onSelectService,
  onOpenAddEmail,
  onReloadActive,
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
  const matchesQuery = (s: ServiceDescriptor) =>
    !q ||
    s.name.toLowerCase().includes(q) ||
    s.provider.toLowerCase().includes(q) ||
    s.url.toLowerCase().includes(q) ||
    (s.shortLabel?.toLowerCase().includes(q) ?? false);

  const shortcutIndexById = new Map<string, number>();
  visibleServices.forEach((s, idx) => shortcutIndexById.set(s.id, idx));

  const messagingMatches = visibleServices.filter((s) => s.kind === 'messaging' && matchesQuery(s));
  const emailMatches = visibleServices.filter((s) => s.kind === 'email' && matchesQuery(s));

  const renderItem = (service: ServiceDescriptor) => {
    const unread = unreadByService[service.id] || 0;
    const shortcutIdx = shortcutIndexById.get(service.id);
    return (
      <button
        key={service.id}
        className={`palette-item ${activeService?.id === service.id ? 'highlighted' : ''}`}
        onClick={() => {
          onSelectService(service.id);
          onClose();
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <PlatformIcon platform={service.provider} size={18} colored />
          <div>
            <div style={{ fontWeight: 600, fontSize: 13.5 }}>{service.name}</div>
            <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>{service.url}</div>
          </div>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          {unread > 0 && <span className="unread-pill">{unread}</span>}
          {shortcutIdx !== undefined && shortcutIdx < 9 && (
            <span className="kbd-hint">Ctrl+{shortcutIdx + 1}</span>
          )}
        </div>
      </button>
    );
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="palette-card" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Quick Switcher">
        <div className="palette-input-row">
          <Search size={17} color="var(--text-tertiary)" />
          <input
            ref={inputRef}
            className="palette-input"
            placeholder="Switch to WhatsApp, Gmail, Outlook, Teams…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          <span className="kbd-hint">ESC</span>
        </div>

        <div className="palette-results">
          {messagingMatches.length > 0 && (
            <>
              <div className="section-label">Messaging</div>
              {messagingMatches.map(renderItem)}
            </>
          )}

          {emailMatches.length > 0 && (
            <>
              <div className="section-label" style={{ marginTop: messagingMatches.length > 0 ? 8 : 0 }}>
                Email Accounts
              </div>
              {emailMatches.map(renderItem)}
            </>
          )}

          <div className="section-label" style={{ marginTop: 8 }}>
            Actions
          </div>
          {activeService && (
            <button
              className="palette-item"
              onClick={() => {
                onClose();
                onReloadActive();
              }}
            >
              <span style={{ display: 'flex', alignItems: 'center', gap: 9, fontSize: 13.5, fontWeight: 500 }}>
                <RotateCw size={15} color="var(--accent)" />
                Reload {activeService.name}
              </span>
            </button>
          )}
          <button
            className="palette-item"
            onClick={() => {
              onClose();
              onOpenAddEmail();
            }}
          >
            <span style={{ display: 'flex', alignItems: 'center', gap: 9, fontSize: 13.5, fontWeight: 500 }}>
              <MailPlus size={15} color="var(--accent)" />
              Add Email Account…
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
              Options &amp; Accounts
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
