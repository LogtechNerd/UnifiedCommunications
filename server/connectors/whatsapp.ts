import path from 'node:path';
import fs from 'node:fs';
import QRCode from 'qrcode';
import pino from 'pino';
import { BaseConnector } from './base.js';
import { DATA_DIR, getConversation, getMessageByExternalId } from '../db.js';
import type { Conversation, Message } from '../../shared/types.js';

const AUTH_DIR = path.join(DATA_DIR, 'auth', 'whatsapp');

function initialsFrom(name: string): string {
  const parts = name.trim().split(/\s+/);
  if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
  return name.slice(0, 2).toUpperCase() || 'WA';
}

function unwrapMessageContent(message: any): any {
  let current = message;
  for (let depth = 0; depth < 6 && current; depth++) {
    if (current.ephemeralMessage?.message) {
      current = current.ephemeralMessage.message;
    } else if (current.viewOnceMessage?.message) {
      current = current.viewOnceMessage.message;
    } else if (current.viewOnceMessageV2?.message) {
      current = current.viewOnceMessageV2.message;
    } else if (current.viewOnceMessageV2Extension?.message) {
      current = current.viewOnceMessageV2Extension.message;
    } else if (current.documentWithCaptionMessage?.message) {
      current = current.documentWithCaptionMessage.message;
    } else if (current.editedMessage?.message) {
      current = current.editedMessage.message;
    } else if (current.deviceSentMessage?.message) {
      current = current.deviceSentMessage.message;
    } else {
      break;
    }
  }
  return current;
}

function extractMessageBody(rawMessage: any): string | null {
  const content = unwrapMessageContent(rawMessage);
  if (!content) return null;

  // Ignore non-displayable protocol/encryption sync packets
  const keys = Object.keys(content).filter((k) => k !== 'messageContextInfo');
  if (keys.length === 0) return null;
  if (
    keys.every((k) =>
      [
        'protocolMessage',
        'senderKeyDistributionMessage',
        'fastRatchetKeySenderKeyDistributionMessage',
        'reactionMessage',
      ].includes(k)
    )
  ) {
    return null;
  }

  if (typeof content.conversation === 'string' && content.conversation.trim()) {
    return content.conversation;
  }
  if (content.extendedTextMessage?.text) {
    return content.extendedTextMessage.text;
  }
  if (content.imageMessage) {
    return content.imageMessage.caption || '[Photo]';
  }
  if (content.videoMessage) {
    return content.videoMessage.caption || '[Video]';
  }
  if (content.audioMessage) {
    return content.audioMessage.ptt ? '[Voice message]' : '[Audio]';
  }
  if (content.documentMessage) {
    return content.documentMessage.caption || `[File: ${content.documentMessage.fileName || 'Document'}]`;
  }
  if (content.stickerMessage) {
    return '[Sticker]';
  }
  if (content.contactMessage) {
    return `[Contact: ${content.contactMessage.displayName || 'vCard'}]`;
  }
  if (content.locationMessage) {
    return '[Location]';
  }
  if (content.pollCreationMessage || content.pollCreationMessageV3) {
    const poll = content.pollCreationMessage || content.pollCreationMessageV3;
    return `[Poll: ${poll.name || 'Poll'}]`;
  }

  return '[Media message]';
}

export class WhatsAppConnector extends BaseConnector {
  private sock: any = null;
  private isManualDisconnect = false;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private reconnectAttempt = 0;
  private contactNames = new Map<string, string>();
  private lidToPn = new Map<string, string>();

  constructor() {
    super('whatsapp');
  }

  public hasSavedSession(): boolean {
    return fs.existsSync(path.join(AUTH_DIR, 'creds.json'));
  }

  private rememberContact(jid?: string, name?: string, lid?: string): void {
    if (lid && jid && jid.endsWith('@s.whatsapp.net')) {
      this.lidToPn.set(lid, jid);
    }
    if (jid && name && name.trim()) {
      this.contactNames.set(jid, name.trim());
    }
    if (lid && name && name.trim()) {
      this.contactNames.set(lid, name.trim());
    }
  }

  private resolveCanonicalJid(key: any): string | null {
    const remoteJid: string | undefined = key?.remoteJid;
    const remoteJidAlt: string | undefined = key?.remoteJidAlt;

    if (!remoteJid || remoteJid === 'status@broadcast' || remoteJid.endsWith('@newsletter')) {
      return null;
    }

    // Baileys v7 LID <-> Phone Number JID normalization so live messages match synced chats
    if (remoteJid.endsWith('@lid') && remoteJidAlt?.endsWith('@s.whatsapp.net')) {
      this.lidToPn.set(remoteJid, remoteJidAlt);
      return remoteJidAlt;
    }
    if (remoteJid.endsWith('@s.whatsapp.net') && remoteJidAlt?.endsWith('@lid')) {
      this.lidToPn.set(remoteJidAlt, remoteJid);
      return remoteJid;
    }
    if (remoteJid.endsWith('@lid')) {
      return this.lidToPn.get(remoteJid) || remoteJid;
    }
    return remoteJid;
  }

  public async connect(): Promise<void> {
    if (this.status.state === 'connected') return;

    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }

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
        keepAliveIntervalMs: 25_000,
        getMessage: async (key: any) => {
          if (!key?.id) return undefined;
          const saved = getMessageByExternalId(key.id);
          return saved ? { conversation: saved.body } : undefined;
        },
      });

      this.sock = sock;

      sock.ev.on('creds.update', saveCreds);

      sock.ev.on('connection.update', async (update: any) => {
        const { connection, lastDisconnect, qr } = update;

        if (qr) {
          this.reconnectAttempt = 0;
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
          this.reconnectAttempt = 0;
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
          const loggedOut = statusCode === DisconnectReason?.loggedOut || statusCode === 401;
          const restartRequired = statusCode === DisconnectReason?.restartRequired || statusCode === 515;
          this.sock = null;

          if (this.isManualDisconnect) return;

          if (loggedOut) {
            fs.rmSync(AUTH_DIR, { recursive: true, force: true });
            this.setStatus({
              state: 'disconnected',
              qrDataUrl: undefined,
              accountName: undefined,
              accountHandle: undefined,
              error: 'Logged out from WhatsApp. Scan QR again to reconnect.',
            });
            return;
          }

          // Auto-reconnect on code 515 (immediately after QR scan) and any transient drop
          const delayMs = restartRequired ? 500 : Math.min(1000 * 2 ** this.reconnectAttempt, 15_000);
          this.reconnectAttempt += 1;

          // Only auto-reconnect indefinitely if we already have saved credentials
          if (restartRequired || this.hasSavedSession()) {
            this.setStatus({ state: 'connecting', qrDataUrl: undefined, error: undefined });
            this.reconnectTimer = setTimeout(() => void this.connect(), delayMs);
          } else {
            this.setStatus({
              state: 'disconnected',
              qrDataUrl: undefined,
              error: `WhatsApp connection closed (code ${statusCode ?? 'unknown'}). Click Generate QR Code to retry.`,
            });
          }
        }
      });

      sock.ev.on('contacts.upsert', (contacts: any[]) => {
        for (const c of contacts || []) {
          this.rememberContact(c.id, c.name || c.notify || c.verifiedName, c.lid);
        }
      });

      sock.ev.on('contacts.update', (contacts: any[]) => {
        for (const c of contacts || []) {
          this.rememberContact(c.id, c.name || c.notify || c.verifiedName, c.lid);
        }
      });

      sock.ev.on('chats.upsert', (chats: any[]) => {
        for (const chat of chats || []) {
          this.ingestChatSummary(chat);
        }
      });

      // Sync recent chats & messages when WhatsApp pushes initial history
      sock.ev.on('messaging-history.set', (history: any) => {
        for (const c of history.contacts || []) {
          this.rememberContact(c.id, c.name || c.notify || c.verifiedName, c.lid);
        }

        const chats = history.chats || [];
        for (const chat of chats.slice(0, 40)) {
          this.ingestChatSummary(chat);
        }

        const msgs = history.messages || [];
        for (const raw of msgs.slice(-100)) {
          this.ingestRawMessage(raw);
        }
      });

      // Real-time incoming & outgoing messages (from phone or other linked devices)
      sock.ev.on('messages.upsert', (event: any) => {
        const messages = event.messages || [];
        for (const raw of messages) {
          this.ingestRawMessage(raw);
        }
        if (messages.length > 0 && this.status.state === 'connected') {
          this.setStatus({ lastSyncedAt: new Date().toISOString() });
        }
      });
    } catch (err: any) {
      this.setStatus({
        state: 'error',
        error: err?.message || 'Failed to initialize WhatsApp connector',
      });
    }
  }

  private ingestChatSummary(chat: any): void {
    const rawId: string | undefined = chat?.id;
    if (!rawId || rawId === 'status@broadcast' || rawId.endsWith('@newsletter')) return;
    const jid = rawId.endsWith('@lid') ? this.lidToPn.get(rawId) || rawId : rawId;
    const name = chat.name || chat.subject || this.contactNames.get(jid) || jid.split('@')[0];
    this.rememberContact(jid, chat.name || chat.subject);

    const conv: Conversation = {
      id: `wa:${jid}`,
      platform: 'whatsapp',
      externalId: jid,
      title: name,
      subtitle: `WhatsApp · ${jid.split('@')[0]}`,
      avatarInitials: initialsFrom(name),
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

  private ingestRawMessage(raw: any): void {
    if (!raw?.message || !raw?.key) return;
    const jid = this.resolveCanonicalJid(raw.key);
    if (!jid) return;

    const body = extractMessageBody(raw.message);
    if (!body) return;

    const isMe = Boolean(raw.key.fromMe);
    const isGroup = jid.endsWith('@g.us');
    const convId = `wa:${jid}`;
    const existingConv = getConversation(convId);

    if (!isMe && raw.pushName && !isGroup) {
      this.rememberContact(jid, raw.pushName, raw.key.remoteJid?.endsWith('@lid') ? raw.key.remoteJid : undefined);
    }

    const fallbackNumber = jid.split('@')[0];
    const resolvedTitle = isGroup
      ? existingConv?.title || this.contactNames.get(jid) || `WhatsApp Group (${jid.slice(0, 8)})`
      : existingConv?.title || this.contactNames.get(jid) || (!isMe && raw.pushName) || fallbackNumber;

    const senderName = isMe
      ? 'You'
      : raw.pushName || this.contactNames.get(raw.key.participant || jid) || fallbackNumber;

    const timestamp = raw.messageTimestamp
      ? new Date(Number(raw.messageTimestamp) * 1000).toISOString()
      : new Date().toISOString();

    const conv: Conversation = {
      id: convId,
      platform: 'whatsapp',
      externalId: jid,
      title: resolvedTitle,
      subtitle: `WhatsApp · ${fallbackNumber}`,
      avatarInitials: initialsFrom(resolvedTitle),
      avatarColor: '#1E8E5A',
      isGroup,
      isPinned: existingConv?.isPinned ?? false,
      isMuted: existingConv?.isMuted ?? false,
      isArchived: existingConv?.isArchived ?? false,
      unreadCount: existingConv?.unreadCount ?? (isMe ? 0 : 1),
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
      senderName,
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
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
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
