import { useState } from 'react';
import { CheckCircle2, ExternalLink, Loader2, ShieldCheck, X } from 'lucide-react';
import type { ConnectPayload, ConnectorStatus, Platform } from '../../shared/types';
import { PLATFORM_META, PlatformIcon } from './PlatformIcon';

const PLATFORMS: Platform[] = ['whatsapp', 'telegram', 'teams', 'linkedin'];

interface Props {
  connectors: Record<Platform, ConnectorStatus>;
  onConnect: (platform: Platform, payload?: ConnectPayload) => Promise<void>;
  onDisconnect: (platform: Platform) => Promise<void>;
  onClose: () => void;
}

export function ConnectionsModal({ connectors, onConnect, onDisconnect, onClose }: Props) {
  const [tab, setTab] = useState<Platform>('whatsapp');

  // Telegram state
  const [tgApiId, setTgApiId] = useState('');
  const [tgApiHash, setTgApiHash] = useState('');
  const [tgPhone, setTgPhone] = useState('');
  const [tgCode, setTgCode] = useState('');
  const [tgPassword, setTgPassword] = useState('');

  // Teams Work M365 state
  const [teamsMode, setTeamsMode] = useState<'session_token' | 'graph_device_code'>('session_token');
  const [skypeToken, setSkypeToken] = useState('');
  const [chatServiceUrl, setChatServiceUrl] = useState('https://amer.ng.msg.teams.microsoft.com/v1');
  const [tenantId, setTenantId] = useState('organizations');
  const [clientId, setClientId] = useState('');

  // LinkedIn state
  const [liAt, setLiAt] = useState('');
  const [jsessionId, setJsessionId] = useState('');

  const status = connectors[tab];

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Manage Connections">
        <div className="modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <ShieldCheck size={19} color="var(--accent)" />
            <div>
              <h2>Platform Connections</h2>
              <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                Direct local connectors — credentials stay on your machine in SQLite.
              </div>
            </div>
          </div>
          <button className="icon-btn" onClick={onClose} aria-label="Close">
            <X size={18} />
          </button>
        </div>

        <div className="modal-body">
          <div className="platform-tabs">
            {PLATFORMS.map((p) => {
              const isConnected = connectors[p]?.state === 'connected';
              return (
                <button
                  key={p}
                  className={`platform-tab ${tab === p ? 'active' : ''}`}
                  onClick={() => setTab(p)}
                >
                  <PlatformIcon platform={p} size={15} colored />
                  <span>{PLATFORM_META[p].shortName}</span>
                  {isConnected && <CheckCircle2 size={13} color="var(--status-green)" />}
                </button>
              );
            })}
          </div>

          {status?.error && <div className="callout error">{status.error}</div>}

          {status?.state === 'connected' && (
            <div className="callout success" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div>
                <strong>Connected as {status.accountName}</strong>
                {status.accountHandle && <div style={{ fontSize: 12 }}>{status.accountHandle}</div>}
              </div>
              <button className="btn-danger" onClick={() => void onDisconnect(tab)}>
                Disconnect
              </button>
            </div>
          )}

          {/* WHATSAPP */}
          {tab === 'whatsapp' && status?.state !== 'connected' && (
            <>
              <div className="callout">
                Uses <strong>Baileys</strong> to pair Relay as a native WhatsApp Linked Device (the same protocol as
                WhatsApp Desktop). No browser tab required.
              </div>

              {status?.qrDataUrl ? (
                <div className="qr-frame">
                  <img src={status.qrDataUrl} alt="WhatsApp QR Code" />
                  <div style={{ fontSize: 12.5, color: 'var(--text-secondary)', textAlign: 'center' }}>
                    Open WhatsApp on your phone → <strong>Settings → Linked Devices → Link a Device</strong>
                  </div>
                </div>
              ) : (
                <div>
                  <button
                    className="btn-primary"
                    onClick={() => void onConnect('whatsapp')}
                    disabled={status?.state === 'connecting'}
                  >
                    {status?.state === 'connecting' && <Loader2 size={15} className="spin" />}
                    Generate WhatsApp QR Code
                  </button>
                </div>
              )}
            </>
          )}

          {/* TELEGRAM */}
          {tab === 'telegram' && status?.state !== 'connected' && (
            <>
              <div className="callout">
                Connects natively via Telegram’s official <strong>MTProto</strong> protocol (GramJS). Get a free
                personal API ID & Hash at <strong>my.telegram.org</strong>.
              </div>

              {status?.state === 'awaiting_code' ? (
                <div className="field-group">
                  <label className="field-label">Login Code sent to your Telegram app</label>
                  <input
                    className="text-input"
                    placeholder="e.g. 54829"
                    value={tgCode}
                    onChange={(e) => setTgCode(e.target.value)}
                  />
                  <div>
                    <button
                      className="btn-primary"
                      onClick={() => void onConnect('telegram', { phoneCode: tgCode })}
                    >
                      Verify Code
                    </button>
                  </div>
                </div>
              ) : status?.state === 'awaiting_password' ? (
                <div className="field-group">
                  <label className="field-label">Two-Factor (2FA) Cloud Password</label>
                  <input
                    className="text-input"
                    type="password"
                    value={tgPassword}
                    onChange={(e) => setTgPassword(e.target.value)}
                  />
                  <div>
                    <button
                      className="btn-primary"
                      onClick={() => void onConnect('telegram', { password: tgPassword })}
                    >
                      Submit Password
                    </button>
                  </div>
                </div>
              ) : (
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
                  <div className="field-group">
                    <label className="field-label">API ID</label>
                    <input
                      className="text-input"
                      placeholder="12345678"
                      value={tgApiId}
                      onChange={(e) => setTgApiId(e.target.value)}
                    />
                  </div>
                  <div className="field-group">
                    <label className="field-label">API Hash</label>
                    <input
                      className="text-input"
                      placeholder="a1b2c3d4e5f6…"
                      value={tgApiHash}
                      onChange={(e) => setTgApiHash(e.target.value)}
                    />
                  </div>
                  <div className="field-group" style={{ gridColumn: '1 / -1' }}>
                    <label className="field-label">Phone Number (international format)</label>
                    <input
                      className="text-input"
                      placeholder="+1 415 555 0199"
                      value={tgPhone}
                      onChange={(e) => setTgPhone(e.target.value)}
                    />
                  </div>
                  <div>
                    <button
                      className="btn-primary"
                      onClick={() =>
                        void onConnect('telegram', {
                          apiId: Number(tgApiId),
                          apiHash: tgApiHash.trim(),
                          phoneNumber: tgPhone.trim(),
                        })
                      }
                    >
                      Send Login Code
                    </button>
                  </div>
                </div>
              )}
            </>
          )}

          {/* MICROSOFT TEAMS (WORK / SCHOOL M365) */}
          {tab === 'teams' && status?.state !== 'connected' && (
            <>
              <div className="callout">
                <strong>Work / School Microsoft 365 Account:</strong> Many organizations block third-party Azure AD
                app registrations. Choose <strong>Session Token</strong> if your IT blocks OAuth apps, or{' '}
                <strong>Graph Device Code</strong> if your org permits user consent.
              </div>

              <div style={{ display: 'flex', gap: 8 }}>
                <button
                  className={teamsMode === 'session_token' ? 'btn-primary' : 'btn-secondary'}
                  onClick={() => setTeamsMode('session_token')}
                >
                  Session Token (IT-Friendly)
                </button>
                <button
                  className={teamsMode === 'graph_device_code' ? 'btn-primary' : 'btn-secondary'}
                  onClick={() => setTeamsMode('graph_device_code')}
                >
                  Microsoft Graph OAuth
                </button>
              </div>

              {teamsMode === 'session_token' ? (
                <>
                  <div className="field-group">
                    <label className="field-label">Teams Chat Service URL (amer / emea / apac)</label>
                    <input
                      className="text-input"
                      value={chatServiceUrl}
                      onChange={(e) => setChatServiceUrl(e.target.value)}
                    />
                  </div>
                  <div className="field-group">
                    <label className="field-label">
                      Skype Token (from teams.microsoft.com DevTools → Network → <code>Authentication: skypetoken=...</code>)
                    </label>
                    <input
                      className="text-input"
                      type="password"
                      placeholder="eyJhbGciOiJSUzI1NiIs…"
                      value={skypeToken}
                      onChange={(e) => setSkypeToken(e.target.value)}
                    />
                  </div>
                  <div>
                    <button
                      className="btn-primary"
                      onClick={() =>
                        void onConnect('teams', {
                          mode: 'session_token',
                          skypeToken,
                          chatServiceUrl,
                        })
                      }
                    >
                      Connect Teams Work Account
                    </button>
                  </div>
                </>
              ) : (
                <>
                  {status?.deviceCode ? (
                    <div className="callout success">
                      <div style={{ marginBottom: 8 }}>{status.deviceCode.message}</div>
                      <a
                        href={status.deviceCode.verificationUri}
                        target="_blank"
                        rel="noreferrer"
                        className="btn-primary"
                        style={{ textDecoration: 'none' }}
                      >
                        Open Microsoft Sign-In <ExternalLink size={14} />
                      </a>
                    </div>
                  ) : (
                    <>
                      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
                        <div className="field-group">
                          <label className="field-label">Entra Tenant ID (or "organizations")</label>
                          <input
                            className="text-input"
                            value={tenantId}
                            onChange={(e) => setTenantId(e.target.value)}
                          />
                        </div>
                        <div className="field-group">
                          <label className="field-label">Entra App Client ID</label>
                          <input
                            className="text-input"
                            placeholder="00000000-0000-0000-0000-000000000000"
                            value={clientId}
                            onChange={(e) => setClientId(e.target.value)}
                          />
                        </div>
                      </div>
                      <div>
                        <button
                          className="btn-primary"
                          onClick={() =>
                            void onConnect('teams', {
                              mode: 'graph_device_code',
                              tenantId,
                              clientId,
                            })
                          }
                        >
                          Start Microsoft Device Login
                        </button>
                      </div>
                    </>
                  )}
                </>
              )}
            </>
          )}

          {/* LINKEDIN */}
          {tab === 'linkedin' && status?.state !== 'connected' && (
            <>
              <div className="callout">
                LinkedIn does not offer a public messaging API, so Relay connects locally to LinkedIn’s{' '}
                <strong>Voyager</strong> endpoint using your own browser session cookies (<code>li_at</code> and{' '}
                <code>JSESSIONID</code> from DevTools → Application → Cookies → linkedin.com).
              </div>

              <div className="field-group">
                <label className="field-label">li_at Cookie</label>
                <input
                  className="text-input"
                  type="password"
                  placeholder="AQEDAT..."
                  value={liAt}
                  onChange={(e) => setLiAt(e.target.value)}
                />
              </div>
              <div className="field-group">
                <label className="field-label">JSESSIONID Cookie</label>
                <input
                  className="text-input"
                  placeholder="ajax:1234567890123456789"
                  value={jsessionId}
                  onChange={(e) => setJsessionId(e.target.value)}
                />
              </div>
              <div>
                <button
                  className="btn-primary"
                  onClick={() => void onConnect('linkedin', { liAt, jsessionId })}
                >
                  Connect LinkedIn
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
