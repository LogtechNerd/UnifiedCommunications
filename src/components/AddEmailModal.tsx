import { useEffect, useRef, useState } from 'react';
import { Mail, Plus, ShieldCheck, X } from 'lucide-react';
import type { EmailProvider } from '../types';
import { ALL_EMAIL_PROVIDERS, EMAIL_PROVIDER_META, PlatformIcon } from './PlatformIcon';

interface Props {
  onAdd: (provider: EmailProvider, name: string, shortLabel: string) => void;
  onClose: () => void;
}

export function AddEmailModal({ onAdd, onClose }: Props) {
  const [provider, setProvider] = useState<EmailProvider>('gmail');
  const [name, setName] = useState(EMAIL_PROVIDER_META.gmail.defaultAccountName);
  const [shortLabel, setShortLabel] = useState(EMAIL_PROVIDER_META.gmail.defaultShortLabel);
  const [nameTouched, setNameTouched] = useState(false);
  const [tagTouched, setTagTouched] = useState(false);
  const nameInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const handleSelectProvider = (next: EmailProvider) => {
    setProvider(next);
    if (!nameTouched) {
      setName(EMAIL_PROVIDER_META[next].defaultAccountName);
    }
    if (!tagTouched) {
      setShortLabel(EMAIL_PROVIDER_META[next].defaultShortLabel);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedName = name.trim() || EMAIL_PROVIDER_META[provider].defaultAccountName;
    const trimmedTag = shortLabel.trim().slice(0, 5);
    onAdd(provider, trimmedName, trimmedTag);
    onClose();
  };

  const selectedMeta = EMAIL_PROVIDER_META[provider];

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="modal-card"
        style={{ width: 540 }}
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-label="Add Email Account"
      >
        <div className="modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <Mail size={18} color="var(--accent)" />
            <div>
              <h2>Add Email Account</h2>
              <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                Connect webmail in its own isolated, persistent desktop session.
              </div>
            </div>
          </div>
          <button className="icon-btn" onClick={onClose} aria-label="Close" title="Close (Esc)">
            <X size={18} />
          </button>
        </div>

        <form className="modal-body" onSubmit={handleSubmit}>
          <div>
            <div className="form-label">Choose Provider</div>
            <div className="provider-grid">
              {ALL_EMAIL_PROVIDERS.map((p) => {
                const meta = EMAIL_PROVIDER_META[p];
                const isSelected = provider === p;
                return (
                  <button
                    key={p}
                    type="button"
                    className={`provider-card ${isSelected ? 'selected' : ''}`}
                    onClick={() => handleSelectProvider(p)}
                  >
                    <div className="settings-icon-box">
                      <PlatformIcon platform={p} size={20} colored />
                    </div>
                    <div className="provider-card-text">
                      <div className="provider-card-title">{meta.name}</div>
                      <div className="provider-card-host">{meta.hostLabel}</div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="form-row">
            <div className="form-field" style={{ flex: 1 }}>
              <label className="form-label" htmlFor="email-account-name">
                Account Name
              </label>
              <input
                ref={nameInputRef}
                id="email-account-name"
                className="text-input"
                type="text"
                value={name}
                onChange={(e) => {
                  setName(e.target.value);
                  setNameTouched(true);
                }}
                placeholder={selectedMeta.defaultAccountName}
                maxLength={40}
                required
              />
            </div>

            <div className="form-field" style={{ width: 120 }}>
              <label className="form-label" htmlFor="email-account-tag">
                Sidebar Tag
              </label>
              <input
                id="email-account-tag"
                className="text-input"
                type="text"
                value={shortLabel}
                onChange={(e) => {
                  setShortLabel(e.target.value);
                  setTagTouched(true);
                }}
                placeholder={selectedMeta.defaultShortLabel}
                maxLength={5}
              />
            </div>
          </div>

          <div className="callout" style={{ display: 'flex', alignItems: 'flex-start', gap: 10 }}>
            <ShieldCheck size={16} color="var(--accent)" style={{ flexShrink: 0, marginTop: 2 }} />
            <div>
              <strong>Isolated Profile:</strong> Opens <code>{selectedMeta.url}</code> in a dedicated
              profile directory, so Personal Gmail, Google Workspace, and Work Outlook stay signed in
              side by side without session conflicts.
            </div>
          </div>

          <div className="modal-footer">
            <button type="button" className="btn-secondary" onClick={onClose}>
              Cancel
            </button>
            <button type="submit" className="btn-primary">
              <Plus size={15} />
              Add &amp; Open Account
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
