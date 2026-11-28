import path from 'node:path';
import fs from 'node:fs';
import QRCode from 'qrcode';
import pino from 'pino';
import { BaseConnector } from './base.js';
import type { Conversation, Message } from '../../shared/types.js';

const AUTH_DIR = path.resolve(process.cwd(), 'data', 'auth', 'whatsapp');

function initialsFrom(name: string): string {
  const parts = name.trim().split(/\s+/);
  if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
  return name.slice(0, 2).toUpperCase() || 'WA';
}

export class WhatsAppConnector extends BaseConnector {
  private sock: any = null;

  constructor() {
    super('whatsapp');
  }

  public async connect(): Promise<void> {
    if (this.status.state === 'connected' || this.status.state === 'connecting') return;

    this.setStatus({ state: 'connecting', error: undefined, qrDataUrl: undefined });

    try {
      fs.mkdirSync(AUTH_DIR, { recursive: true });
      const baileys = await import('@whiskeysockets/baileys');
      const makeWASocket = baileys.default ?? baileys.makeWASocket;
      const { useMultiFileAuthState, DisconnectReason, fetchLatestBaileysVersion } = baileys;

      const { state, saveCreds } = await useMultiFileAuthState(AUTH_DIR);
      let version: [number, number, number] | undefined;
      try {
        const latest = await fetchLatestBaileysVersion();
        version = latest.version;
      } catch {
        // Fallback to bundled Baileys version if offline
      }

      const sock = makeWASocket({
        auth: state,
        version,
        logger: pino({ level: 'silent' }) as any,
        browser: ['Relay Desktop', 'macOS', '1.0.0'],
        syncFullHistory: false,
      });

      this.sock = sock;

      sock.ev.on('creds.update', saveCreds);

      sock.ev.on('connection.update', async (update: any) => {
        const { connection, lastDisconnect, qr } = update;

        if (qr) {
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
        }

        if (connection === 'open') {
          const user = sock.user;
          this.setStatus({
            state: 'connected',
            qrDataUrl: undefined,
            demoMode: false,
            accountName: user?.name || 'WhatsApp Account',
            accountHandle: user?.id ? `+${user.id.split(':')[0]}` : undefined,
            lastSyncedAt: new Date().toISOString(),
            error: undefined,
          });
        }

        if (connection === 'close') {
          const statusCode = (lastDisconnect?.error as any)?.output?.statusCode;
          const loggedOut = statusCode === DisconnectReason?.loggedOut;
          this.sock = null;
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
              error: 'Connection closed. Click Connect to retry.',
            });
          }
        }
      });

      sock.ev.on('messages.upsert', (event: any) => {
        const messages = event.messages || [];
        for (const raw of messages) {
          if (!raw.message || raw.key?.remoteJid === 'status@broadcast') continue;
          const jid: string = raw.key.remoteJid;
          const body =
            raw.message.conversation ||
            raw.message.extendedTextMessage?.text ||
            raw.message.imageMessage?.caption ||
            raw.message.videoMessage?.caption ||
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
            isDemo: false,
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
      });
    } catch (err: any) {
      this.setStatus({
        state: 'error',
        error: err?.message || 'Failed to initialize WhatsApp connector',
      });
    }
  }

  public async disconnect(): Promise<void> {
    if (this.sock) {
      try {
        await this.sock.logout();
      } catch {
        // Ignore if already closed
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
}
