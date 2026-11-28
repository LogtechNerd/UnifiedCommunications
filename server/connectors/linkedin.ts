import { BaseConnector } from './base.js';
import { deleteConnectorConfig, loadConnectorConfig, saveConnectorConfig } from '../db.js';
import type { ConnectPayload, Conversation } from '../../shared/types.js';

interface LinkedInSavedConfig {
  liAt: string;
  jsessionId: string;
  accountName?: string;
}

function initialsFrom(name: string): string {
  const parts = name.trim().split(/\s+/);
  if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
  return name.slice(0, 2).toUpperCase() || 'LI';
}

export class LinkedInConnector extends BaseConnector {
  private config: LinkedInSavedConfig | null = null;
  private pollTimer: ReturnType<typeof setInterval> | null = null;

  constructor() {
    super('linkedin');
  }

  private headers(cfg: LinkedInSavedConfig): Record<string, string> {
    const cleanJsession = cfg.jsessionId.replace(/^"|"$/g, '');
    return {
      Cookie: `li_at=${cfg.liAt}; JSESSIONID="${cleanJsession}"`,
      'csrf-token': cleanJsession,
      'x-restli-protocol-version': '2.0.0',
      Accept: 'application/json',
      'User-Agent':
        'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
    };
  }

  public async connect(payload?: ConnectPayload): Promise<void> {
    const saved = loadConnectorConfig<LinkedInSavedConfig>('linkedin');
    const liAt = (payload?.liAt || saved?.liAt || '').trim().replace(/^li_at=/i, '').replace(/^"|"$/g, '');
    const jsessionId = (payload?.jsessionId || saved?.jsessionId || '')
      .trim()
      .replace(/^JSESSIONID=/i, '')
      .replace(/^"|"$/g, '');

    if (!liAt || !jsessionId) {
      this.setStatus({
        state: 'error',
        error: 'Paste your li_at and JSESSIONID cookies from linkedin.com (DevTools → Application → Cookies).',
      });
      return;
    }

    this.setStatus({ state: 'connecting', error: undefined });

    try {
      const cfg: LinkedInSavedConfig = { liAt, jsessionId };
      const meRes = await fetch('https://www.linkedin.com/voyager/api/me', {
        headers: this.headers(cfg),
      });

      if (!meRes.ok) {
        throw new Error(`LinkedIn returned HTTP ${meRes.status}. Verify your li_at and JSESSIONID cookies are current.`);
      }

      const me = (await meRes.json()) as any;
      const firstName = me?.miniProfile?.firstName || '';
      const lastName = me?.miniProfile?.lastName || '';
      const accountName = `${firstName} ${lastName}`.trim() || 'LinkedIn Member';

      this.config = { ...cfg, accountName };
      saveConnectorConfig('linkedin', this.config as unknown as Record<string, unknown>);

      await this.syncConversations();

      this.setStatus({
        state: 'connected',
        demoMode: false,
        accountName,
        accountHandle: me?.miniProfile?.publicIdentifier ? `in/${me.miniProfile.publicIdentifier}` : 'Voyager Session',
        lastSyncedAt: new Date().toISOString(),
        error: undefined,
      });

      this.startPolling();
    } catch (err: any) {
      this.setStatus({
        state: 'error',
        error: err?.message || 'Failed to authenticate with LinkedIn Voyager API.',
      });
    }
  }

  private async syncConversations(): Promise<void> {
    if (!this.config) return;
    const res = await fetch('https://www.linkedin.com/voyager/api/messaging/conversations?keyVersion=LEGACY_INBOX', {
      headers: this.headers(this.config),
    });
    if (!res.ok) return;
    const data = (await res.json()) as { elements?: any[] };
    for (const el of data.elements || []) {
      const urn: string = el.entityUrn || '';
      const convId = urn.split(':').pop() || urn;
      if (!convId) continue;

      const participant = el.participants?.[0]?.['com.linkedin.voyager.messaging.MessagingMember']?.miniProfile;
      const title = participant
        ? `${participant.firstName || ''} ${participant.lastName || ''}`.trim()
        : 'LinkedIn Conversation';
      const subtitle = participant?.occupation ? `LinkedIn · ${participant.occupation}` : 'LinkedIn Messaging';
      const lastEvent = el.events?.[0];
      const preview =
        lastEvent?.eventContent?.['com.linkedin.voyager.messaging.event.MessageEvent']?.attributedBody?.text || '';
      const timestamp = el.lastActivityAt ? new Date(el.lastActivityAt).toISOString() : new Date().toISOString();

      const conv: Conversation = {
        id: `li:${convId}`,
        platform: 'linkedin',
        externalId: convId,
        title,
        subtitle,
        avatarInitials: initialsFrom(title),
        avatarColor: '#0A66C2',
        isGroup: (el.participants?.length || 0) > 1,
        isPinned: false,
        isMuted: Boolean(el.muted),
        isArchived: Boolean(el.archived),
        unreadCount: el.unreadCount || 0,
        presence: 'offline',
        lastMessagePreview: preview,
        lastMessageAt: timestamp,
        lastMessageIsMe: false,
        isDemo: false,
      };
      this.emit('conversation', conv);
    }
  }

  private startPolling(): void {
    if (this.pollTimer) clearInterval(this.pollTimer);
    this.pollTimer = setInterval(async () => {
      try {
        await this.syncConversations();
        this.setStatus({ lastSyncedAt: new Date().toISOString() });
      } catch {
        // Silent retry
      }
    }, 30_000);
  }

  public async disconnect(): Promise<void> {
    if (this.pollTimer) {
      clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
    this.config = null;
    deleteConnectorConfig('linkedin');
    this.setStatus({
      state: 'disconnected',
      accountName: undefined,
      accountHandle: undefined,
      error: undefined,
    });
  }

  public async sendMessage(externalChatId: string, body: string): Promise<string | undefined> {
    if (!this.config || this.status.state !== 'connected') {
      throw new Error('LinkedIn is not connected');
    }

    const res = await fetch(
      `https://www.linkedin.com/voyager/api/messaging/conversations/${encodeURIComponent(externalChatId)}/events?action=create`,
      {
        method: 'POST',
        headers: {
          ...this.headers(this.config),
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          eventCreate: {
            value: {
              'com.linkedin.voyager.messaging.create.MessageCreate': {
                attributedBody: { text: body, attributes: [] },
                attachments: [],
              },
            },
          },
        }),
      }
    );

    if (!res.ok) {
      throw new Error(`LinkedIn send failed with HTTP ${res.status}`);
    }
    return String(Date.now());
  }
}
