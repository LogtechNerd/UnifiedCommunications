import { useEffect, useRef, useState } from 'react';
import { Check, Copy, Eraser, FileText, LayoutGrid, Mail, Pencil, Plus, Power, RefreshCw, RotateCw, SlidersHorizontal, Trash2, X, Zap } from 'lucide-react';
import type { EmailAccount, EnabledPlatforms, Platform } from '../types';
import { clearLogs, getLogs, type LogsPayload } from '../bridge';
import { ALL_PLATFORMS, EMAIL_PROVIDER_META, PLATFORM_META, PlatformIcon } from './PlatformIcon';

interface Props {
  enabledPlatforms: EnabledPlatforms;
  emailAccounts: EmailAccount[];
  loadedServices: string[];
  startOnHub: boolean;
  autoLoadChats: boolean;
  onToggleStartOnHub: () => void;
  onToggleAutoLoadChats: () => void;
  onTogglePlatform: (platform: Platform) => void;
  onToggleEmailAccount: (accountId: string) => void;
  onUpdateEmailAccount: (accountId: string, updates: { name: string; shortLabel: string }) => void;
  onRemoveEmailAccount: (accountId: string) => void;
  onOpenAddEmail: () => void;
  onReloadService: (serviceId: string) => void;
  onHibernateService: (serviceId: string) => void;
  onResetServiceData: (serviceId: string) => void;
  onClose: () => void;
}

export function SettingsModal({
  enabledPlatforms,
  emailAccounts,
  loadedServices,
  startOnHub,
  autoLoadChats,
  onToggleStartOnHub,
  onToggleAutoLoadChats,
  onTogglePlatform,
  onToggleEmailAccount,
  onUpdateEmailAccount,
  onRemoveEmailAccount,
  onOpenAddEmail,
  onReloadService,
  onHibernateService,
  onResetServiceData,
  onClose,
}: Props) {
  const [logs, setLogs] = useState<LogsPayload | null>(null);
  const [copied, setCopied] = useState(false);
  const [confirmingResetId, setConfirmingResetId] = useState<string | null>(null);
  const [editingAccountId, setEditingAccountId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [editShortLabel, setEditShortLabel] = useState('');
  const [editFocusField, setEditFocusField] = useState<'name' | 'tag'>('tag');
  const editNameInputRef = useRef<HTMLInputElement>(null);
  const editTagInputRef = useRef<HTMLInputElement>(null);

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
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (editingAccountId !== null) {
          setEditingAccountId(null);
        } else if (confirmingResetId !== null) {
          setConfirmingResetId(null);
        } else {
          onClose();
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, editingAccountId, confirmingResetId]);

  useEffect(() => {
    if (!editingAccountId) return;
    const target = editFocusField === 'tag' ? editTagInputRef.current : editNameInputRef.current;
    target?.focus();
    target?.select();
  }, [editingAccountId, editFocusField]);

  const startEditingAccount = (account: EmailAccount, focusField: 'name' | 'tag' = 'name') => {
    setEditingAccountId(account.id);
    setEditName(account.name);
    setEditShortLabel(account.shortLabel);
    setEditFocusField(focusField);
  };

  const cancelEditingAccount = () => {
    setEditingAccountId(null);
  };

  const saveEditingAccount = (accountId: string) => {
    onUpdateEmailAccount(accountId, {
      name: editName,
      shortLabel: editShortLabel,
    });
    setEditingAccountId(null);
  };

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
          {/* Startup & Hub Section */}
          <div>
            <div className="settings-section-header">
              <span className="settings-section-title">Startup &amp; Hub</span>
            </div>
            <div className="settings-list">
              <div className="settings-row">
                <div className="settings-row-info">
                  <div className="settings-icon-box">
                    <LayoutGrid size={18} color="var(--accent)" />
                  </div>
                  <div>
                    <div className="settings-row-title">Open Chat Hub on startup</div>
                    <div className="settings-row-desc">
                      Land on the unread chat summary page when Relay launches.
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={startOnHub}
                  className={`toggle-switch ${startOnHub ? 'on' : ''}`}
                  onClick={onToggleStartOnHub}
                  title={startOnHub ? 'Launch directly into last active app instead' : 'Open Chat Hub on startup'}
                >
                  <span className="toggle-thumb" />
                </button>
              </div>

              <div className="settings-row">
                <div className="settings-row-info">
                  <div className="settings-icon-box">
                    <Zap size={18} color="var(--accent)" />
                  </div>
                  <div>
                    <div className="settings-row-title">Auto-load chat apps on startup</div>
                    <div className="settings-row-desc">
                      Load enabled messaging tabs in the background for live unread counts. Email tabs stay on demand.
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={autoLoadChats}
                  className={`toggle-switch ${autoLoadChats ? 'on' : ''}`}
                  onClick={onToggleAutoLoadChats}
                  title={autoLoadChats ? 'Disable background chat auto-loading' : 'Auto-load chat apps on startup'}
                >
                  <span className="toggle-thumb" />
                </button>
              </div>
            </div>
          </div>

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
                  const isEditing = editingAccountId === account.id;

                  if (isEditing) {
                    return (
                      <form
                        key={account.id}
                        className="settings-row settings-row-editing"
                        onSubmit={(e) => {
                          e.preventDefault();
                          saveEditingAccount(account.id);
                        }}
                      >
                        <div className="settings-row-info" style={{ flex: 1 }}>
                          <div className="settings-icon-box">
                            <PlatformIcon platform={account.provider} size={18} colored />
                          </div>
                          <div className="settings-edit-fields">
                            <div className="settings-edit-field" style={{ flex: 1 }}>
                              <label className="settings-edit-label" htmlFor={`edit-name-${account.id}`}>
                                Account Name
                              </label>
                              <input
                                ref={editNameInputRef}
                                id={`edit-name-${account.id}`}
                                className="text-input settings-edit-input"
                                type="text"
                                value={editName}
                                onChange={(e) => setEditName(e.target.value)}
                                placeholder={meta.defaultAccountName}
                                maxLength={40}
                                required
                              />
                            </div>
                            <div className="settings-edit-field" style={{ width: 92 }}>
                              <label className="settings-edit-label" htmlFor={`edit-tag-${account.id}`}>
                                Sidebar Tag
                              </label>
                              <input
                                ref={editTagInputRef}
                                id={`edit-tag-${account.id}`}
                                className="text-input settings-edit-input"
                                type="text"
                                value={editShortLabel}
                                onChange={(e) => setEditShortLabel(e.target.value)}
                                placeholder={meta.defaultShortLabel}
                                maxLength={5}
                              />
                            </div>
                          </div>
                        </div>

                        <div style={{ display: 'flex', alignItems: 'center', gap: 4, alignSelf: 'flex-end' }}>
                          <button
                            type="submit"
                            className="icon-btn icon-btn-save"
                            title="Save changes (Enter)"
                            aria-label={`Save changes for ${account.name}`}
                          >
                            <Check size={15} />
                          </button>
                          <button
                            type="button"
                            className="icon-btn"
                            onClick={cancelEditingAccount}
                            title="Cancel (Esc)"
                            aria-label="Cancel editing"
                          >
                            <X size={15} />
                          </button>
                        </div>
                      </form>
                    );
                  }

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
                              <button
                                type="button"
                                className="status-pill-tag status-pill-tag-btn"
                                onClick={() => startEditingAccount(account, 'tag')}
                                title="Click to rename tag"
                              >
                                {account.shortLabel}
                              </button>
                            )}
                            {running && <span className="status-pill-running">Running</span>}
                          </div>
                          <div className="settings-row-desc">
                            {meta.name} · {meta.hostLabel}
                          </div>
                        </div>
                      </div>

                      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                        {confirmingResetId === account.id ? (
                          <>
                            <button
                              type="button"
                              className="icon-btn icon-btn-danger"
                              style={{ width: 'auto', padding: '0 8px', fontSize: 11, fontWeight: 600 }}
                              onClick={() => {
                                setConfirmingResetId(null);
                                onResetServiceData(account.id);
                              }}
                              title={`Clear cookies, cache, and local data for ${account.name}`}
                            >
                              Reset?
                            </button>
                            <button
                              type="button"
                              className="icon-btn"
                              onClick={() => setConfirmingResetId(null)}
                              title="Cancel reset"
                              aria-label="Cancel reset"
                            >
                              <X size={14} />
                            </button>
                          </>
                        ) : (
                          <>
                            {running && (
                              <>
                                <button
                                  type="button"
                                  className="icon-btn"
                                  onClick={() => onReloadService(account.id)}
                                  title={`Reload ${account.name}`}
                                >
                                  <RotateCw size={14} />
                                </button>
                                <button
                                  type="button"
                                  className="icon-btn"
                                  onClick={() => onHibernateService(account.id)}
                                  title={`Sleep ${account.name} to free memory`}
                                >
                                  <Power size={14} />
                                </button>
                              </>
                            )}

                            <button
                              type="button"
                              className="icon-btn"
                              onClick={() => setConfirmingResetId(account.id)}
                              title={`Reset session & clear cache for ${account.name}`}
                              aria-label={`Reset session for ${account.name}`}
                            >
                              <Eraser size={14} />
                            </button>

                            <button
                              type="button"
                              className="icon-btn"
                              onClick={() => startEditingAccount(account, 'tag')}
                              title={`Edit name & tag for ${account.name}`}
                              aria-label={`Edit ${account.name}`}
                            >
                              <Pencil size={14} />
                            </button>

                            <button
                              type="button"
                              className="icon-btn icon-btn-danger"
                              onClick={() => onRemoveEmailAccount(account.id)}
                              title={`Remove ${account.name}`}
                            >
                              <Trash2 size={14} />
                            </button>
                          </>
                        )}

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
                      {confirmingResetId === platform ? (
                        <>
                          <button
                            type="button"
                            className="icon-btn icon-btn-danger"
                            style={{ width: 'auto', padding: '0 8px', fontSize: 11, fontWeight: 600 }}
                            onClick={() => {
                              setConfirmingResetId(null);
                              onResetServiceData(platform);
                            }}
                            title={`Clear cookies, cache, and local data for ${meta.name}`}
                          >
                            Reset?
                          </button>
                          <button
                            type="button"
                            className="icon-btn"
                            onClick={() => setConfirmingResetId(null)}
                            title="Cancel reset"
                            aria-label="Cancel reset"
                          >
                            <X size={14} />
                          </button>
                        </>
                      ) : (
                        <>
                          {running && (
                            <>
                              <button
                                type="button"
                                className="icon-btn"
                                onClick={() => onReloadService(platform)}
                                title={`Reload ${meta.shortName}`}
                              >
                                <RotateCw size={14} />
                              </button>
                              <button
                                type="button"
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
                            className="icon-btn"
                            onClick={() => setConfirmingResetId(platform)}
                            title={`Reset session & clear cache for ${meta.shortName}`}
                            aria-label={`Reset session for ${meta.name}`}
                          >
                            <Eraser size={14} />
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
