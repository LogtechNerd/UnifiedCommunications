import { useEffect, useRef, useState } from 'react';
import { Moon, RotateCw, Search, Settings, Sun } from 'lucide-react';
import type { EnabledPlatforms, Platform } from '../types';
import { ALL_PLATFORMS, PLATFORM_META, PlatformIcon } from './PlatformIcon';

interface Props {
  enabledPlatforms: EnabledPlatforms;
  activePlatform: Platform | null;
  unreadByPlatform: Record<Platform, number>;
  theme: 'light' | 'dark';
  onSelectPlatform: (p: Platform) => void;
  onReloadActive: () => void;
  onOpenSettings: () => void;
  onToggleTheme: () => void;
  onClose: () => void;
}

export function CommandPalette({
  enabledPlatforms,
  activePlatform,
  unreadByPlatform,
  theme,
  onSelectPlatform,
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
  const visiblePlatforms = ALL_PLATFORMS.filter(
    (p) =>
      enabledPlatforms[p] &&
      (!q || PLATFORM_META[p].name.toLowerCase().includes(q) || p.includes(q))
  );

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="palette-card" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Quick Switcher">
        <div className="palette-input-row">
          <Search size={17} color="var(--text-tertiary)" />
          <input
            ref={inputRef}
            className="palette-input"
            placeholder="Switch to WhatsApp, Telegram, Teams, LinkedIn…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          <span className="kbd-hint">ESC</span>
        </div>

        <div className="palette-results">
          <div className="section-label">Platforms</div>
          {visiblePlatforms.map((platform, idx) => {
            const meta = PLATFORM_META[platform];
            const unread = unreadByPlatform[platform] || 0;
            return (
              <button
                key={platform}
                className={`palette-item ${activePlatform === platform ? 'highlighted' : ''}`}
                onClick={() => {
                  onSelectPlatform(platform);
                  onClose();
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <PlatformIcon platform={platform} size={18} colored />
                  <div>
                    <div style={{ fontWeight: 600, fontSize: 13.5 }}>{meta.name}</div>
                    <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>{meta.url}</div>
                  </div>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  {unread > 0 && <span className="unread-pill">{unread}</span>}
                  <span className="kbd-hint">Ctrl+{idx + 1}</span>
                </div>
              </button>
            );
          })}

          <div className="section-label" style={{ marginTop: 8 }}>
            Actions
          </div>
          {activePlatform && (
            <button
              className="palette-item"
              onClick={() => {
                onClose();
                onReloadActive();
              }}
            >
              <span style={{ display: 'flex', alignItems: 'center', gap: 9, fontSize: 13.5, fontWeight: 500 }}>
                <RotateCw size={15} color="var(--accent)" />
                Reload {PLATFORM_META[activePlatform].name}
              </span>
            </button>
          )}
          <button
            className="palette-item"
            onClick={() => {
              onClose();
              onOpenSettings();
            }}
          >
            <span style={{ display: 'flex', alignItems: 'center', gap: 9, fontSize: 13.5, fontWeight: 500 }}>
              <Settings size={15} color="var(--accent)" />
              Options &amp; Platform Visibility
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
