import { BaseConnector } from './base.js';
import { deleteConnectorConfig, loadConnectorConfig, saveConnectorConfig } from '../db.js';
import type { ConnectPayload, Conversation, Message } from '../../shared/types.js';

interface TelegramSavedConfig {
  apiId: number;
  apiHash: string;
  sessionString: string;
}

function initialsFrom(name: string): string {
  const parts = name.trim().split(/\s+/);
  if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
  return name.slice(0, 2).toUpperCase() || 'TG';
}

export class TelegramConnector extends BaseConnector {
  private client: any = null;
  private codeResolver: ((code: string) => void) | null = null;
  private passwordResolver: ((password: string) => void) | null = null;

  constructor() {
    super('telegram');
  }

  public async connect(payload?: ConnectPayload): Promise<void> {
    // Handle interactive OTP / 2FA submission steps
    if (payload?.phoneCode && this.codeResolver) {
      const resolve = this.codeResolver;
      this.codeResolver = null;
      this.setStatus({ state: 'connecting', error: undefined });
      resolve(payload.phoneCode.trim());
      return;
    }

    if (payload?.password && this.passwordResolver) {
      const resolve = this.passwordResolver;
      this.passwordResolver = null;
      this.setStatus({ state: 'connecting', error: undefined });
      resolve(payload.password);
      return;
    }

    const saved = loadConnectorConfig<TelegramSavedConfig>('telegram');
    const apiId = Number(payload?.apiId || saved?.apiId);
    const apiHash = (payload?.apiHash || saved?.apiHash || '').trim();
    const phoneNumber = (payload?.phoneNumber || '').trim();

    if (!apiId || Number.isNaN(apiId) || !apiHash) {
      this.setStatus({
        state: 'error',
        error: 'Enter a valid numeric Telegram API ID and API Hash from my.telegram.org.',
      });
      return;
    }

    if (!saved?.sessionString && !phoneNumber) {
      this.setStatus({
        state: 'error',
        error: 'Enter your phone number in international format (e.g. +14155550199) to receive a login code.',
      });
      return;
    }

    this.setStatus({ state: 'connecting', error: undefined });

    try {
      // Explicit index.js subpaths required for Node 22 ESM compatibility
      const { TelegramClient } = await import('telegram');
      const { StringSession } = await import('telegram/sessions/index.js');
      const { NewMessage } = await import('telegram/events/index.js');

      const stringSession = new StringSession(saved?.sessionString || '');
      const client = new TelegramClient(stringSession, apiId, apiHash, {
        connectionRetries: 3,
      });

      this.client = client;

      await client.start({
        phoneNumber: async () => phoneNumber,
        phoneCode: async () => {
          this.setStatus({ state: 'awaiting_code', error: undefined });
          return new Promise<string>((resolve) => {
            this.codeResolver = resolve;
          });
        },
        password: async () => {
          this.setStatus({ state: 'awaiting_password', error: undefined });
          return new Promise<string>((resolve) => {
            this.passwordResolver = resolve;
          });
        },
        onError: (err: Error) => {
          this.setStatus({ state: 'error', error: err.message });
        },
      });

      const sessionString = client.session.save() as unknown as string;
      saveConnectorConfig('telegram', { apiId, apiHash, sessionString });

      const me = (await client.getMe()) as any;
      const displayName = [me?.firstName, me?.lastName].filter(Boolean).join(' ') || 'Telegram User';

      this.setStatus({
        state: 'connected',
        accountName: displayName,
        accountHandle: me?.username ? `@${me.username}` : me?.phone ? `+${me.phone}` : undefined,
        lastSyncedAt: new Date().toISOString(),
        error: undefined,
      });

      // Initial dialog sync (top 20 chats + recent messages)
      const dialogs = await client.getDialogs({ limit: 20 });
      for (const dialog of dialogs) {
        const chatId = String(dialog.id);
        const title = dialog.title || dialog.name || 'Telegram Chat';
        const lastMsg = dialog.message;
        const conv: Conversation = {
          id: `tg:${chatId}`,
          platform: 'telegram',
          externalId: chatId,
          title,
          subtitle: dialog.isGroup || dialog.isChannel ? 'Telegram Group' : 'Telegram Direct',
          avatarInitials: initialsFrom(title),
          avatarColor: '#0088CC',
          isGroup: Boolean(dialog.isGroup || dialog.isChannel),
          isPinned: Boolean(dialog.pinned),
          isMuted: false,
          isArchived: false,
          unreadCount: dialog.unreadCount || 0,
          presence: 'online',
          lastMessagePreview: lastMsg?.message || '',
          lastMessageAt: lastMsg?.date
            ? new Date(lastMsg.date * 1000).toISOString()
            : new Date().toISOString(),
          lastMessageIsMe: Boolean(lastMsg?.out),
        };
        this.emit('conversation', conv);

        if (lastMsg?.message) {
          this.emit('message', {
            id: `tg:${chatId}:${lastMsg.id}`,
            conversationId: `tg:${chatId}`,
            platform: 'telegram',
            externalId: String(lastMsg.id),
            senderId: lastMsg.out ? 'me' : String(lastMsg.senderId || chatId),
            senderName: lastMsg.out ? 'You' : title,
            isMe: Boolean(lastMsg.out),
            body: lastMsg.message,
            timestamp: new Date(lastMsg.date * 1000).toISOString(),
            status: lastMsg.out ? 'sent' : 'delivered',
          });
        }
      }

      // Live incoming messages
      client.addEventHandler((event: any) => {
        const message = event.message;
        if (!message) return;
        const chatId = String(message.chatId || message.peerId?.userId || 'unknown');
        const body = message.message || '[Media]';
        const isMe = Boolean(message.out);
        const timestamp = message.date
          ? new Date(message.date * 1000).toISOString()
          : new Date().toISOString();

        const msg: Message = {
          id: `tg:${chatId}:${message.id}`,
          conversationId: `tg:${chatId}`,
          platform: 'telegram',
          externalId: String(message.id),
          senderId: isMe ? 'me' : String(message.senderId || chatId),
          senderName: isMe ? 'You' : 'Telegram Contact',
          isMe,
          body,
          timestamp,
          status: isMe ? 'sent' : 'delivered',
        };
        this.emit('message', msg);
      }, new NewMessage({}));
    } catch (err: any) {
      this.setStatus({
        state: 'error',
        error: err?.message || 'Failed to connect to Telegram',
      });
    }
  }

  public async disconnect(): Promise<void> {
    this.codeResolver = null;
    this.passwordResolver = null;
    if (this.client) {
      try {
        await this.client.disconnect();
      } catch {
        // Ignore
      }
      this.client = null;
    }
    deleteConnectorConfig('telegram');
    this.setStatus({
      state: 'disconnected',
      accountName: undefined,
      accountHandle: undefined,
      error: undefined,
    });
  }

  public async sendMessage(externalChatId: string, body: string): Promise<string | undefined> {
    if (!this.client || this.status.state !== 'connected') {
      throw new Error('Telegram is not connected');
    }
    const result = await this.client.sendMessage(externalChatId, { message: body });
    return result?.id ? String(result.id) : undefined;
  }

  public async deleteMessage(externalChatId: string, externalMessageId: string, _isMe: boolean): Promise<boolean> {
    if (!this.client || this.status.state !== 'connected') {
      return false;
    }
    const msgId = Number(externalMessageId);
    if (!Number.isFinite(msgId)) return false;
    await this.client.deleteMessages(externalChatId, [msgId], { revoke: true });
    return true;
  }
}
