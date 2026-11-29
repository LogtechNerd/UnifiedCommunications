import { useEffect, useState } from 'react';
import { Copy, FileText, Mail, Plus, Power, RefreshCw, RotateCw, SlidersHorizontal, Trash2, X } from 'lucide-react';
import type { EmailAccount, EnabledPlatforms, Platform } from '../types';
import { clearLogs, getLogs, type LogsPayload } from '../bridge';
import { ALL_PLATFORMS, EMAIL_PROVIDER_META, PLATFORM_META, PlatformIcon } from './PlatformIcon';

interface Props {
  enabledPlatforms: EnabledPlatforms;
  emailAccounts: EmailAccount[];
  loadedServices: string[];
  onTogglePlatform: (platform: Platform) => void;
  onToggleEmailAccount: (accountId: string) => void;
  onRemoveEmailAccount: (accountId: string) => void;
  onOpenAddEmail: () => void;
  onReloadService: (serviceId: string) => void;
  onHibernateService: (serviceId: string) => void;
  onClose: () => void;
}

export function SettingsModal({
  enabledPlatforms,
  emailAccounts,
  loadedServices,
  onTogglePlatform,
  onToggleEmailAccount,
  onRemoveEmailAccount,
  onOpenAddEmail,
  onReloadService,
  onHibernateService,
  onClose,
}: Props) {
  const [logs, setLogs] = useState<LogsPayload | null>(null);
  const [copied, setCopied] = useState(false);

  const loadLogs = async () => {
    try {
      const data = await getLogs();
      setLogs(data);
    } catch {
      // Ignore
    }
  };

  useEffect(() => {
    void loadLogs();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const handleCopy = async () => {
    if (!logs) return;
    try {
      await navigator.clipboard.writeText(logs.entries.join('\n') || '(empty)');
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Ignore
    }
  };

  const handleClear = async () => {
    await clearLogs();
    await loadLogs();
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Options">
        <div className="modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <SlidersHorizontal size={18} color="var(--accent)" />
            <div>
              <h2>Options &amp; Accounts</h2>
              <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                Manage messaging platforms, email accounts, running tabs, and diagnostic logs.
              </div>
            </div>
          </div>
          <button className="icon-btn" onClick={onClose} aria-label="Close" title="Close (Esc)">
            <X size={18} />
          </button>
        </div>

        <div className="modal-body">
          {/* Email Accounts Section */}
          <div>
            <div className="settings-section-header">
              <span className="settings-section-title">Email Accounts</span>
              <button
                type="button"
                className="btn-inline-accent"
                onClick={() => {
                  onClose();
                  onOpenAddEmail();
                }}
              >
                <Plus size={13} />
                Add Email Account
              </button>
            </div>

            {emailAccounts.length === 0 ? (
              <div className="callout" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <Mail size={16} color="var(--text-tertiary)" style={{ flexShrink: 0 }} />
                  <span>
                    No email accounts added yet. Connect Personal Gmail, Google Workspace, or Outlook (Work / Personal) with isolated sessions.
                  </span>
                </div>
              </div>
            ) : (
              <div className="settings-list">
                {emailAccounts.map((account) => {
                  const meta = EMAIL_PROVIDER_META[account.provider];
                  const running = loadedServices.includes(account.id);

                  return (
                    <div key={account.id} className="settings-row">
                      <div className="settings-row-info">
                        <div className="settings-icon-box">
                          <PlatformIcon platform={account.provider} size={18} colored />
                        </div>
                        <div style={{ minWidth: 0 }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 7, flexWrap: 'wrap' }}>
                            <span className="settings-row-title">{account.name}</span>
                            {account.shortLabel && (
                              <span className="status-pill-tag">{account.shortLabel}</span>
                            )}
                            {running && <span className="status-pill-running">Running</span>}
                          </div>
                          <div className="settings-row-desc">
                            {meta.name} · {meta.hostLabel}
                          </div>
                        </div>
                      </div>

                      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                        {running && (
                          <>
                            <button
                              className="icon-btn"
                              onClick={() => onReloadService(account.id)}
                              title={`Reload ${account.name}`}
                            >
                              <RotateCw size={14} />
                            </button>
                            <button
                              className="icon-btn"
                              onClick={() => onHibernateService(account.id)}
                              title={`Sleep ${account.name} to free memory`}
                            >
                              <Power size={14} />
                            </button>
                          </>
                        )}

                        <button
                          className="icon-btn icon-btn-danger"
                          onClick={() => onRemoveEmailAccount(account.id)}
                          title={`Remove ${account.name}`}
                        >
                          <Trash2 size={14} />
                        </button>

                        <button
                          type="button"
                          role="switch"
                          aria-checked={account.enabled}
                          className={`toggle-switch ${account.enabled ? 'on' : ''}`}
                          onClick={() => onToggleEmailAccount(account.id)}
                          title={account.enabled ? `Hide ${account.name}` : `Show ${account.name}`}
                        >
                          <span className="toggle-thumb" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Messaging Platforms Section */}
          <div>
            <div className="settings-section-header">
              <span className="settings-section-title">Messaging Platforms</span>
            </div>
            <div className="settings-list">
              {ALL_PLATFORMS.map((platform) => {
                const meta = PLATFORM_META[platform];
                const enabled = enabledPlatforms[platform];
                const running = loadedServices.includes(platform);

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
                            onClick={() => onReloadService(platform)}
                            title={`Reload ${meta.shortName}`}
                          >
                            <RotateCw size={14} />
                          </button>
                          <button
                            className="icon-btn"
                            onClick={() => onHibernateService(platform)}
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
          </div>

          {/* Diagnostics & Error Log Viewer */}
          <div className="callout" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 600, color: 'var(--text-primary)' }}>
                <FileText size={14} />
                <span>Diagnostic Log</span>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                <button className="icon-btn" onClick={() => void loadLogs()} title="Refresh logs">
                  <RefreshCw size={13} />
                </button>
                <button className="icon-btn" onClick={() => void handleCopy()} title="Copy logs to clipboard">
                  <Copy size={13} />
                </button>
                <button className="icon-btn" onClick={() => void handleClear()} title="Clear logs">
                  <Trash2 size={13} />
                </button>
              </div>
            </div>

            {logs?.log_path && (
              <div style={{ fontSize: 11, color: 'var(--text-tertiary)', wordBreak: 'break-all' }}>
                File: <code>{logs.log_path}</code> {copied ? '· Copied!' : ''}
              </div>
            )}

            <pre
              style={{
                margin: 0,
                padding: '8px 10px',
                borderRadius: 8,
                background: 'var(--bg-surface)',
                border: '1px solid var(--border-hairline)',
                fontSize: 11,
                lineHeight: 1.45,
                maxHeight: 140,
                overflowY: 'auto',
                whiteSpace: 'pre-wrap',
                wordBreak: 'break-word',
                userSelect: 'text',
              }}
            >
              {logs?.entries.length ? logs.entries.join('\n') : 'No log entries yet.'}
            </pre>
          </div>
        </div>
      </div>
    </div>
  );
}
