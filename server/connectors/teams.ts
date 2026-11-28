import { BaseConnector } from './base.js';
import { deleteConnectorConfig, loadConnectorConfig, saveConnectorConfig } from '../db.js';
import type { ConnectPayload, Conversation } from '../../shared/types.js';

interface TeamsSavedConfig {
  mode: 'graph_device_code' | 'session_token';
  accessToken?: string;
  refreshToken?: string;
  tenantId?: string;
  clientId?: string;
  skypeToken?: string;
  chatServiceUrl?: string;
  accountName?: string;
  accountHandle?: string;
}

function initialsFrom(name: string): string {
  const parts = name.trim().split(/\s+/);
  if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
  return name.slice(0, 2).toUpperCase() || 'MT';
}

function stripHtml(html: string): string {
  return html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
}

export class TeamsConnector extends BaseConnector {
  private config: TeamsSavedConfig | null = null;
  private pollTimer: ReturnType<typeof setInterval> | null = null;
  private deviceCodeAbort: AbortController | null = null;

  constructor() {
    super('teams');
  }

  public async connect(payload?: ConnectPayload): Promise<void> {
    const saved = loadConnectorConfig<TeamsSavedConfig>('teams');
    const mode = payload?.mode || saved?.mode || 'session_token';

    if (mode === 'session_token') {
      await this.connectWithSessionToken(payload, saved);
      return;
    }

    await this.connectWithGraphDeviceCode(payload, saved);
  }

  /**
   * Mode 1: Corporate Session Token (works even when Work/School IT blocks third-party Azure AD apps).
   * Uses your authenticated Teams `skypetoken` from teams.microsoft.com.
   */
  private async connectWithSessionToken(payload?: ConnectPayload, saved?: TeamsSavedConfig): Promise<void> {
    const rawToken = (payload?.skypeToken || saved?.skypeToken || '').trim();
    const skypeToken = rawToken.replace(/^skypetoken=/i, '').replace(/^Authentication:\s*skypetoken=/i, '').trim();
    const preferredUrl = (
      payload?.chatServiceUrl ||
      saved?.chatServiceUrl ||
      'https://amer.ng.msg.teams.microsoft.com/v1'
    )
      .trim()
      .replace(/\/$/, '');

    if (!skypeToken) {
      this.setStatus({
        state: 'error',
        error: 'Paste your Teams skypetoken (from teams.microsoft.com DevTools → Network → Authentication header).',
      });
      return;
    }

    this.setStatus({ state: 'connecting', error: undefined });

    const candidateUrls = Array.from(
      new Set([
        preferredUrl,
        'https://amer.ng.msg.teams.microsoft.com/v1',
        'https://emea.ng.msg.teams.microsoft.com/v1',
        'https://apac.ng.msg.teams.microsoft.com/v1',
      ])
    );

    try {
      let matchedUrl: string | null = null;
      let data: { conversations?: any[] } = {};
      let lastStatus = 0;

      for (const baseUrl of candidateUrls) {
        const res = await fetch(`${baseUrl}/users/ME/conversations?view=msnp24Equivalent&pageSize=20`, {
          headers: {
            Authentication: `skypetoken=${skypeToken}`,
            Accept: 'application/json',
          },
        });
        lastStatus = res.status;
        if (res.ok) {
          matchedUrl = baseUrl;
          data = (await res.json()) as { conversations?: any[] };
          break;
        }
      }

      if (!matchedUrl) {
        throw new Error(
          `Teams returned HTTP ${lastStatus} across amer/emea/apac endpoints. Your skypetoken may have expired — refresh teams.microsoft.com and copy a fresh skypetoken.`
        );
      }

      this.config = {
        mode: 'session_token',
        skypeToken,
        chatServiceUrl: matchedUrl,
        accountName: 'Microsoft Teams (Work)',
        accountHandle: 'Session Token Bridge',
      };
      saveConnectorConfig('teams', this.config as unknown as Record<string, unknown>);

      this.ingestSessionConversations(data.conversations || []);

      this.setStatus({
        state: 'connected',
        accountName: this.config.accountName,
        accountHandle: this.config.accountHandle,
        lastSyncedAt: new Date().toISOString(),
        error: undefined,
      });

      this.startPolling();
    } catch (err: any) {
      this.setStatus({
        state: 'error',
        error: err?.message || 'Failed to connect to Microsoft Teams using session token.',
      });
    }
  }

  /**
   * Mode 2: Official Microsoft Graph OAuth 2.0 Device Code Flow (for orgs allowing user consent or custom Entra app).
   */
  private async connectWithGraphDeviceCode(payload?: ConnectPayload, saved?: TeamsSavedConfig): Promise<void> {
    const tenantId = payload?.tenantId?.trim() || saved?.tenantId || 'organizations';
    const clientId = payload?.clientId?.trim() || saved?.clientId;

    if (!clientId) {
      this.setStatus({
        state: 'error',
        error: 'Provide an Entra ID (Azure AD) App Client ID with Chat.ReadWrite permission, or switch to Session Token mode.',
      });
      return;
    }

    this.setStatus({ state: 'connecting', error: undefined });
    this.deviceCodeAbort?.abort();
    this.deviceCodeAbort = new AbortController();

    try {
      const dcRes = await fetch(`https://login.microsoftonline.com/${tenantId}/oauth2/v2.0/devicecode`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          client_id: clientId,
          scope: 'User.Read Chat.ReadWrite offline_access',
        }),
        signal: this.deviceCodeAbort.signal,
      });

      const dc = (await dcRes.json()) as any;
      if (!dcRes.ok || !dc.device_code) {
        throw new Error(dc.error_description || 'Failed to initiate Microsoft Device Code login.');
      }

      this.setStatus({
        state: 'awaiting_device_code',
        deviceCode: {
          userCode: dc.user_code,
          verificationUri: dc.verification_uri,
          message: dc.message,
        },
        error: undefined,
      });

      // Poll token endpoint in background
      const intervalMs = (Number(dc.interval) || 5) * 1000;
      const expiresAt = Date.now() + (Number(dc.expires_in) || 600) * 1000;

      const pollToken = async () => {
        while (Date.now() < expiresAt && !this.deviceCodeAbort?.signal.aborted) {
          await new Promise((r) => setTimeout(r, intervalMs));
          const tokenRes = await fetch(`https://login.microsoftonline.com/${tenantId}/oauth2/v2.0/token`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            body: new URLSearchParams({
              grant_type: 'urn:ietf:params:oauth:grant-type:device_code',
              client_id: clientId,
              device_code: dc.device_code,
            }),
            signal: this.deviceCodeAbort?.signal,
          });
          const tokenData = (await tokenRes.json()) as any;
          if (tokenData.access_token) {
            const meRes = await fetch('https://graph.microsoft.com/v1.0/me', {
              headers: { Authorization: `Bearer ${tokenData.access_token}` },
            });
            const me = (await meRes.json()) as any;
            this.config = {
              mode: 'graph_device_code',
              accessToken: tokenData.access_token,
              refreshToken: tokenData.refresh_token,
              tenantId,
              clientId,
              accountName: me.displayName || 'Microsoft 365 User',
              accountHandle: me.mail || me.userPrincipalName,
            };
            saveConnectorConfig('teams', this.config as unknown as Record<string, unknown>);
            await this.syncGraphChats();
            this.setStatus({
              state: 'connected',
              deviceCode: undefined,
              accountName: this.config.accountName,
              accountHandle: this.config.accountHandle,
              lastSyncedAt: new Date().toISOString(),
            });
            this.startPolling();
            return;
          }
          if (tokenData.error && tokenData.error !== 'authorization_pending' && tokenData.error !== 'slow_down') {
            this.setStatus({
              state: 'error',
              deviceCode: undefined,
              error: tokenData.error_description || tokenData.error,
            });
            return;
          }
        }
      };

      void pollToken();
    } catch (err: any) {
      if (err?.name === 'AbortError') return;
      this.setStatus({
        state: 'error',
        error: err?.message || 'Microsoft Graph Device Code flow failed.',
      });
    }
  }

  private ingestSessionConversations(items: any[]): void {
    for (const item of items) {
      const id = item.id;
      if (!id) continue;
      const title = item.threadProperties?.topic || item.lastMessage?.imdisplayname || 'Teams Chat';
      const preview = stripHtml(item.lastMessage?.content || '');
      const timestamp = item.lastMessage?.composetime || new Date().toISOString();

      const conv: Conversation = {
        id: `teams:${id}`,
        platform: 'teams',
        externalId: id,
        title,
        subtitle: 'Microsoft Teams · Work',
        avatarInitials: initialsFrom(title),
        avatarColor: '#4F5BD5',
        isGroup: id.includes('@thread'),
        isPinned: false,
        isMuted: false,
        isArchived: false,
        unreadCount: 0,
        presence: 'online',
        lastMessagePreview: preview,
        lastMessageAt: timestamp,
        lastMessageIsMe: false,
      };
      this.emit('conversation', conv);
    }
  }

  private async syncGraphChats(): Promise<void> {
    if (!this.config?.accessToken) return;
    const res = await fetch('https://graph.microsoft.com/v1.0/me/chats?$expand=lastMessagePreview&$top=20', {
      headers: { Authorization: `Bearer ${this.config.accessToken}` },
    });
    if (!res.ok) return;
    const data = (await res.json()) as { value?: any[] };
    for (const chat of data.value || []) {
      const title = chat.topic || chat.lastMessagePreview?.from?.user?.displayName || 'Teams Chat';
      const preview = stripHtml(chat.lastMessagePreview?.body?.content || '');
      const timestamp = chat.lastMessagePreview?.createdDateTime || chat.lastUpdatedDateTime || new Date().toISOString();
      const conv: Conversation = {
        id: `teams:${chat.id}`,
        platform: 'teams',
        externalId: chat.id,
        title,
        subtitle: `Microsoft Teams · ${chat.chatType === 'oneOnOne' ? 'Direct' : 'Group'}`,
        avatarInitials: initialsFrom(title),
        avatarColor: '#4F5BD5',
        isGroup: chat.chatType !== 'oneOnOne',
        isPinned: false,
        isMuted: false,
        isArchived: false,
        unreadCount: 0,
        presence: 'online',
        lastMessagePreview: preview,
        lastMessageAt: timestamp,
        lastMessageIsMe: false,
      };
      this.emit('conversation', conv);
    }
  }

  private startPolling(): void {
    if (this.pollTimer) clearInterval(this.pollTimer);
    this.pollTimer = setInterval(async () => {
      try {
        if (this.config?.mode === 'graph_device_code') {
          await this.syncGraphChats();
        } else if (this.config?.mode === 'session_token' && this.config.skypeToken && this.config.chatServiceUrl) {
          const res = await fetch(
            `${this.config.chatServiceUrl}/users/ME/conversations?view=msnp24Equivalent&pageSize=15`,
            { headers: { Authentication: `skypetoken=${this.config.skypeToken}` } }
          );
          if (res.ok) {
            const data = (await res.json()) as { conversations?: any[] };
            this.ingestSessionConversations(data.conversations || []);
          }
        }
        this.setStatus({ lastSyncedAt: new Date().toISOString() });
      } catch {
        // Silent retry next cycle
      }
    }, 20_000);
  }

  public async disconnect(): Promise<void> {
    this.deviceCodeAbort?.abort();
    if (this.pollTimer) {
      clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
    this.config = null;
    deleteConnectorConfig('teams');
    this.setStatus({
      state: 'disconnected',
      deviceCode: undefined,
      accountName: undefined,
      accountHandle: undefined,
      error: undefined,
    });
  }

  public async sendMessage(externalChatId: string, body: string): Promise<string | undefined> {
    if (!this.config || this.status.state !== 'connected') {
      throw new Error('Microsoft Teams is not connected');
    }

    if (this.config.mode === 'graph_device_code' && this.config.accessToken) {
      const res = await fetch(`https://graph.microsoft.com/v1.0/chats/${encodeURIComponent(externalChatId)}/messages`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${this.config.accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ body: { content: body } }),
      });
      if (!res.ok) throw new Error(`Graph API error ${res.status}`);
      const data = (await res.json()) as { id?: string };
      return data.id;
    }

    if (this.config.mode === 'session_token' && this.config.skypeToken && this.config.chatServiceUrl) {
      const res = await fetch(
        `${this.config.chatServiceUrl}/users/ME/conversations/${encodeURIComponent(externalChatId)}/messages`,
        {
          method: 'POST',
          headers: {
            Authentication: `skypetoken=${this.config.skypeToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            content: body,
            messagetype: 'RichText/Html',
            contenttype: 'text',
            clientmessageid: String(Date.now()),
          }),
        }
      );
      if (!res.ok) throw new Error(`Teams Chat Service error ${res.status}`);
      return String(Date.now());
    }

    return undefined;
  }

  public async deleteMessage(externalChatId: string, externalMessageId: string, isMe: boolean): Promise<boolean> {
    if (!this.config || this.status.state !== 'connected' || !isMe) {
      return false;
    }
    if (this.config.mode === 'session_token' && this.config.skypeToken && this.config.chatServiceUrl) {
      const res = await fetch(
        `${this.config.chatServiceUrl}/users/ME/conversations/${encodeURIComponent(externalChatId)}/messages/${encodeURIComponent(externalMessageId)}`,
        {
          method: 'DELETE',
          headers: {
            Authentication: `skypetoken=${this.config.skypeToken}`,
          },
        }
      );
      return res.ok;
    }
    return false;
  }
}
