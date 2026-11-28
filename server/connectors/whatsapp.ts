import path from 'node:path';
import fs from 'node:fs';
import QRCode from 'qrcode';
import pino from 'pino';
import { BaseConnector } from './base.js';
import { DATA_DIR } from '../db.js';
import type { Conversation, Message } from '../../shared/types.js';

const AUTH_DIR = path.join(DATA_DIR, 'auth', 'whatsapp');

function initialsFrom(name: string): string {
  const parts = name.trim().split(/\s+/);
  if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
  return name.slice(0, 2).toUpperCase() || 'WA';
}

export class WhatsAppConnector extends BaseConnector {
  private sock: any = null;
  private isManualDisconnect = false;

  constructor() {
    super('whatsapp');
  }

  public async connect(): Promise<void> {
    if (this.status.state === 'connected') return;

    // Clean up any stale previous socket before starting fresh
    if (this.sock) {
      try {
        this.sock.end(undefined);
      } catch {
        // Ignore
      }
      this.sock = null;
    }

    this.isManualDisconnect = false;
    this.setStatus({ state: 'connecting', error: undefined, qrDataUrl: undefined });

    try {
      fs.mkdirSync(AUTH_DIR, { recursive: true });
      const baileys = await import('@whiskeysockets/baileys');
      const makeWASocket = baileys.default ?? baileys.makeWASocket;
      const { useMultiFileAuthState: loadAuthState, DisconnectReason, fetchLatestBaileysVersion } = baileys;

      const { state, saveCreds } = await loadAuthState(AUTH_DIR);
      let version: [number, number, number] | undefined;
      try {
        const latest = await fetchLatestBaileysVersion();
        version = latest.version;
      } catch {
        // Fallback to bundled Baileys version
      }

      const sock = makeWASocket({
        auth: state,
        version,
        logger: pino({ level: 'silent' }) as any,
        browser: ['Relay Desktop', 'Desktop', '1.0.0'],
        syncFullHistory: false,
        markOnlineOnConnect: false,
      });

      this.sock = sock;

      sock.ev.on('creds.update', saveCreds);

      sock.ev.on('connection.update', async (update: any) => {
        const { connection, lastDisconnect, qr } = update;

        if (qr) {
          try {
            const qrDataUrl = await QRCode.toDataURL(qr, {
              width: 240,
              margin: 2,
              color: { dark: '#111827', light: '#FFFFFF' },
            });
            this.setStatus({
              state: 'awaiting_qr',
              qrDataUrl,
              error: undefined,
            });
          } catch (qrErr: any) {
            this.setStatus({
              state: 'error',
              error: `Failed to render QR code: ${qrErr?.message || qrErr}`,
            });
          }
        }

        if (connection === 'open') {
          const user = sock.user;
          this.setStatus({
            state: 'connected',
            qrDataUrl: undefined,
            accountName: user?.name || 'WhatsApp Account',
            accountHandle: user?.id ? `+${user.id.split(':')[0]}` : undefined,
            lastSyncedAt: new Date().toISOString(),
            error: undefined,
          });
        }

        if (connection === 'close') {
          const statusCode = (lastDisconnect?.error as any)?.output?.statusCode;
          const loggedOut = statusCode === DisconnectReason?.loggedOut;
          const restartRequired = statusCode === DisconnectReason?.restartRequired || statusCode === 515;
          this.sock = null;

          if (this.isManualDisconnect) return;

          // Baileys ALWAYS sends code 515 (restartRequired) immediately after QR scan completes!
          if (restartRequired) {
            this.setStatus({ state: 'connecting', qrDataUrl: undefined, error: undefined });
            setTimeout(() => void this.connect(), 500);
            return;
          }

          if (loggedOut) {
            fs.rmSync(AUTH_DIR, { recursive: true, force: true });
            this.setStatus({
              state: 'disconnected',
              qrDataUrl: undefined,
              accountName: undefined,
              accountHandle: undefined,
              error: 'Logged out from WhatsApp. Scan QR again to reconnect.',
            });
          } else {
            this.setStatus({
              state: 'disconnected',
              qrDataUrl: undefined,
              error: `WhatsApp connection closed (code ${statusCode ?? 'unknown'}). Click Generate QR Code to retry.`,
            });
          }
        }
      });

      // Sync recent chats & messages when WhatsApp pushes initial history
      sock.ev.on('messaging-history.set', (history: any) => {
        const chats = history.chats || [];
        for (const chat of chats.slice(0, 30)) {
          const jid: string = chat.id;
          if (!jid || jid === 'status@broadcast') continue;
          const title = chat.name || chat.subject || jid.split('@')[0];
          const conv: Conversation = {
            id: `wa:${jid}`,
            platform: 'whatsapp',
            externalId: jid,
            title,
            subtitle: `WhatsApp · ${jid.split('@')[0]}`,
            avatarInitials: initialsFrom(title),
            avatarColor: '#1E8E5A',
            isGroup: jid.endsWith('@g.us'),
            isPinned: Boolean(chat.pinned),
            isMuted: Boolean(chat.muteEndTime),
            isArchived: Boolean(chat.archived),
            unreadCount: chat.unreadCount || 0,
            presence: 'online',
            lastMessagePreview: '',
            lastMessageAt: chat.conversationTimestamp
              ? new Date(Number(chat.conversationTimestamp) * 1000).toISOString()
              : new Date().toISOString(),
            lastMessageIsMe: false,
          };
          this.emit('conversation', conv);
        }

        const msgs = history.messages || [];
        for (const raw of msgs.slice(-80)) {
          this.ingestRawMessage(raw);
        }
      });

      sock.ev.on('messages.upsert', (event: any) => {
        const messages = event.messages || [];
        for (const raw of messages) {
          this.ingestRawMessage(raw);
        }
      });
    } catch (err: any) {
      this.setStatus({
        state: 'error',
        error: err?.message || 'Failed to initialize WhatsApp connector',
      });
    }
  }

  private ingestRawMessage(raw: any): void {
    if (!raw?.message || raw.key?.remoteJid === 'status@broadcast') return;
    const jid: string = raw.key.remoteJid;
    if (!jid) return;

    const body =
      raw.message.conversation ||
      raw.message.extendedTextMessage?.text ||
      raw.message.imageMessage?.caption ||
      raw.message.videoMessage?.caption ||
      raw.message.documentMessage?.caption ||
      '[Media message]';

    const isMe = Boolean(raw.key.fromMe);
    const isGroup = jid.endsWith('@g.us');
    const pushName = raw.pushName || jid.split('@')[0];
    const convId = `wa:${jid}`;
    const timestamp = raw.messageTimestamp
      ? new Date(Number(raw.messageTimestamp) * 1000).toISOString()
      : new Date().toISOString();

    const conv: Conversation = {
      id: convId,
      platform: 'whatsapp',
      externalId: jid,
      title: isGroup ? `WhatsApp Group (${jid.slice(0, 8)})` : pushName,
      subtitle: `WhatsApp · ${jid.split('@')[0]}`,
      avatarInitials: initialsFrom(pushName),
      avatarColor: '#1E8E5A',
      isGroup,
      isPinned: false,
      isMuted: false,
      isArchived: false,
      unreadCount: isMe ? 0 : 1,
      presence: 'online',
      lastMessagePreview: body,
      lastMessageAt: timestamp,
      lastMessageIsMe: isMe,
    };

    const msg: Message = {
      id: `wa:${raw.key.id}`,
      conversationId: convId,
      platform: 'whatsapp',
      externalId: raw.key.id,
      senderId: isMe ? 'me' : raw.key.participant || jid,
      senderName: isMe ? 'You' : pushName,
      isMe,
      body,
      timestamp,
      status: isMe ? 'sent' : 'delivered',
    };

    this.emit('conversation', conv);
    this.emit('message', msg);
  }

  public async disconnect(): Promise<void> {
    this.isManualDisconnect = true;
    if (this.sock) {
      try {
        await this.sock.logout();
      } catch {
        try {
          this.sock.end(undefined);
        } catch {
          // Ignore
        }
      }
      this.sock = null;
    }
    fs.rmSync(AUTH_DIR, { recursive: true, force: true });
    this.setStatus({
      state: 'disconnected',
      qrDataUrl: undefined,
      accountName: undefined,
      accountHandle: undefined,
      error: undefined,
    });
  }

  public async sendMessage(externalChatId: string, body: string): Promise<string | undefined> {
    if (!this.sock || this.status.state !== 'connected') {
      throw new Error('WhatsApp is not connected');
    }
    const result = await this.sock.sendMessage(externalChatId, { text: body });
    return result?.key?.id;
  }

  public async deleteMessage(externalChatId: string, externalMessageId: string, isMe: boolean): Promise<boolean> {
    if (!this.sock || this.status.state !== 'connected' || !isMe) {
      return false;
    }
    await this.sock.sendMessage(externalChatId, {
      delete: { remoteJid: externalChatId, fromMe: true, id: externalMessageId },
    });
    return true;
  }
}
