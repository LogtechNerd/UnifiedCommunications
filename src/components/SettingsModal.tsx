import { Power, RotateCw, SlidersHorizontal, X } from 'lucide-react';
import type { EnabledPlatforms, Platform } from '../types';
import { ALL_PLATFORMS, PLATFORM_META, PlatformIcon } from './PlatformIcon';

interface Props {
  enabledPlatforms: EnabledPlatforms;
  loadedPlatforms: Platform[];
  onTogglePlatform: (platform: Platform) => void;
  onReloadPlatform: (platform: Platform) => void;
  onHibernatePlatform: (platform: Platform) => void;
  onClose: () => void;
}

export function SettingsModal({
  enabledPlatforms,
  loadedPlatforms,
  onTogglePlatform,
  onReloadPlatform,
  onHibernatePlatform,
  onClose,
}: Props) {
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Options">
        <div className="modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <SlidersHorizontal size={18} color="var(--accent)" />
            <div>
              <h2>Options</h2>
              <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                Choose which web apps appear in your sidebar and manage background tabs.
              </div>
            </div>
          </div>
          <button className="icon-btn" onClick={onClose} aria-label="Close">
            <X size={18} />
          </button>
        </div>

        <div className="modal-body">
          <div className="settings-list">
            {ALL_PLATFORMS.map((platform) => {
              const meta = PLATFORM_META[platform];
              const enabled = enabledPlatforms[platform];
              const running = loadedPlatforms.includes(platform);

              return (
                <div key={platform} className="settings-row">
                  <div className="settings-row-info">
                    <div className="settings-icon-box">
                      <PlatformIcon platform={platform} size={18} colored />
                    </div>
                    <div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                        <span className="settings-row-title">{meta.name}</span>
                        {running && <span className="status-pill-running">Running</span>}
                      </div>
                      <div className="settings-row-desc">{meta.description}</div>
                    </div>
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    {running && (
                      <>
                        <button
                          className="icon-btn"
                          onClick={() => onReloadPlatform(platform)}
                          title={`Reload ${meta.shortName}`}
                        >
                          <RotateCw size={14} />
                        </button>
                        <button
                          className="icon-btn"
                          onClick={() => onHibernatePlatform(platform)}
                          title={`Sleep ${meta.shortName} to free memory`}
                        >
                          <Power size={14} />
                        </button>
                      </>
                    )}

                    <button
                      type="button"
                      role="switch"
                      aria-checked={enabled}
                      className={`toggle-switch ${enabled ? 'on' : ''}`}
                      onClick={() => onTogglePlatform(platform)}
                      title={enabled ? `Hide ${meta.name}` : `Show ${meta.name}`}
                    >
                      <span className="toggle-thumb" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>

          <div className="callout">
            <strong>Keyboard Shortcuts:</strong> Press <code>Ctrl+1</code> through <code>Ctrl+4</code> to jump
            instantly between platforms, <code>Ctrl+K</code> for the Quick Switcher, and <code>Ctrl+R</code> to reload
            the active app. Your login sessions are persisted locally per app.
          </div>
        </div>
      </div>
    </div>
  );
}
