import { useEffect } from 'react';
import { Moon, Plug, SlidersHorizontal, Sun, X } from 'lucide-react';
import type { ConnectorStatus, EnabledPlatforms, Platform } from '../../shared/types';
import { PLATFORM_META, PlatformIcon } from './PlatformIcon';

const PLATFORMS: Platform[] = ['whatsapp', 'telegram', 'teams', 'linkedin'];

interface Props {
  enabledPlatforms: EnabledPlatforms;
  connectors: Record<Platform, ConnectorStatus>;
  theme: 'light' | 'dark';
  onTogglePlatform: (platform: Platform) => void;
  onEnableAllPlatforms: () => void;
  onToggleTheme: () => void;
  onOpenConnections: () => void;
  onClose: () => void;
}

export function SettingsModal({
  enabledPlatforms,
  connectors,
  theme,
  onTogglePlatform,
  onEnableAllPlatforms,
  onToggleTheme,
  onOpenConnections,
  onClose,
}: Props) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const visibleCount = PLATFORMS.filter((p) => enabledPlatforms[p]).length;

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Options">
        <div className="modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <SlidersHorizontal size={19} color="var(--accent)" />
            <div>
              <h2>Options</h2>
              <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                Choose which messaging tools are displayed in Relay.
              </div>
            </div>
          </div>
          <button className="icon-btn" onClick={onClose} aria-label="Close">
            <X size={18} />
          </button>
        </div>

        <div className="modal-body">
          <div className="settings-section">
            <div className="settings-section-header">
              <div>
                <div className="info-section-title" style={{ marginBottom: 2 }}>
                  Visible Platforms
                </div>
                <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                  {visibleCount} of {PLATFORMS.length} tools visible in the sidebar &amp; unified inbox.
                </div>
              </div>
              {visibleCount < PLATFORMS.length && (
                <button type="button" className="btn-link" onClick={onEnableAllPlatforms}>
                  Show all
                </button>
              )}
            </div>

            <div className="settings-list">
              {PLATFORMS.map((platform) => {
                const enabled = enabledPlatforms[platform];
                const status = connectors[platform];
                const isConnected = status?.state === 'connected';
                const statusText = isConnected
                  ? `Connected${status.accountName ? ` as ${status.accountName}` : ''}`
                  : 'Not connected';

                return (
                  <div key={platform} className="settings-row">
                    <div className="settings-row-left">
                      <PlatformIcon platform={platform} size={20} colored={enabled} />
                      <div style={{ minWidth: 0 }}>
                        <div className="settings-row-title">{PLATFORM_META[platform].name}</div>
                        <div className="settings-row-sub">
                          <span style={{ color: isConnected ? 'var(--status-green)' : undefined }}>
                            {statusText}
                          </span>
                          {!enabled && ' · Hidden'}
                        </div>
                      </div>
                    </div>

                    <button
                      type="button"
                      role="switch"
                      aria-checked={enabled}
                      aria-label={`Display ${PLATFORM_META[platform].name}`}
                      className={`toggle-switch ${enabled ? 'on' : ''}`}
                      onClick={() => onTogglePlatform(platform)}
                    >
                      <span className="toggle-thumb" />
                    </button>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="settings-section">
            <div className="info-section-title">Appearance</div>
            <div className="settings-list">
              <div className="settings-row">
                <div className="settings-row-left">
                  {theme === 'light' ? <Sun size={18} /> : <Moon size={18} />}
                  <div>
                    <div className="settings-row-title">Theme</div>
                    <div className="settings-row-sub">
                      Currently using {theme === 'light' ? 'Light' : 'Dark'} mode
                    </div>
                  </div>
                </div>
                <button type="button" className="btn-secondary" onClick={onToggleTheme}>
                  {theme === 'light' ? <Moon size={14} /> : <Sun size={14} />}
                  Switch to {theme === 'light' ? 'Dark' : 'Light'}
                </button>
              </div>
            </div>
          </div>

          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
            <button
              type="button"
              className="btn-secondary"
              onClick={() => {
                onClose();
                onOpenConnections();
              }}
            >
              <Plug size={14} />
              Manage Platform Connections
            </button>
            <button type="button" className="btn-primary" onClick={onClose}>
              Done
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
