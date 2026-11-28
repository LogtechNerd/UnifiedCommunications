import { DatabaseSync } from 'node:sqlite';
import path from 'node:path';
import fs from 'node:fs';
import type { Conversation, EnabledPlatforms, Message, Platform, Reaction } from '../shared/types.js';

export const DATA_DIR = process.env.RELAY_DATA_DIR
  ? path.resolve(process.env.RELAY_DATA_DIR)
  : path.resolve(process.cwd(), 'data');
if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

const DB_PATH = path.join(DATA_DIR, 'relay.db');
export const db = new DatabaseSync(DB_PATH);

export function initDb(): void {
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;

    CREATE TABLE IF NOT EXISTS conversations (
      id TEXT PRIMARY KEY,
      platform TEXT NOT NULL,
      external_id TEXT,
      title TEXT NOT NULL,
      subtitle TEXT,
      avatar_initials TEXT NOT NULL,
      avatar_color TEXT NOT NULL,
      is_group INTEGER NOT NULL DEFAULT 0,
      is_pinned INTEGER NOT NULL DEFAULT 0,
      is_muted INTEGER NOT NULL DEFAULT 0,
      is_archived INTEGER NOT NULL DEFAULT 0,
      unread_count INTEGER NOT NULL DEFAULT 0,
      presence TEXT DEFAULT 'offline',
      last_message_preview TEXT NOT NULL DEFAULT '',
      last_message_at TEXT NOT NULL,
      last_message_is_me INTEGER NOT NULL DEFAULT 0,
      participants_count INTEGER,
      is_demo INTEGER NOT NULL DEFAULT 0
    );

    CREATE INDEX IF NOT EXISTS idx_conversations_last_msg ON conversations(last_message_at DESC);
    CREATE INDEX IF NOT EXISTS idx_conversations_platform ON conversations(platform);

    CREATE TABLE IF NOT EXISTS messages (
      id TEXT PRIMARY KEY,
      conversation_id TEXT NOT NULL,
      platform TEXT NOT NULL,
      external_id TEXT,
      sender_id TEXT NOT NULL,
      sender_name TEXT NOT NULL,
      sender_avatar TEXT,
      is_me INTEGER NOT NULL DEFAULT 0,
      body TEXT NOT NULL,
      timestamp TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'sent',
      reply_to_json TEXT,
      attachments_json TEXT,
      reactions_json TEXT,
      FOREIGN KEY (conversation_id) REFERENCES conversations(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_messages_conv_time ON messages(conversation_id, timestamp ASC);

    CREATE TABLE IF NOT EXISTS connector_configs (
      platform TEXT PRIMARY KEY,
      config_json TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS app_settings (
      key TEXT PRIMARY KEY,
      value_json TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    DELETE FROM conversations WHERE is_demo = 1;
  `);
}

function rowToConversation(row: Record<string, unknown>): Conversation {
  return {
    id: String(row.id),
    platform: row.platform as Platform,
    externalId: row.external_id ? String(row.external_id) : undefined,
    title: String(row.title),
    subtitle: row.subtitle ? String(row.subtitle) : undefined,
    avatarInitials: String(row.avatar_initials),
    avatarColor: String(row.avatar_color),
    isGroup: Boolean(row.is_group),
    isPinned: Boolean(row.is_pinned),
    isMuted: Boolean(row.is_muted),
    isArchived: Boolean(row.is_archived),
    unreadCount: Number(row.unread_count),
    presence: (row.presence as Conversation['presence']) || 'offline',
    lastMessagePreview: String(row.last_message_preview),
    lastMessageAt: String(row.last_message_at),
    lastMessageIsMe: Boolean(row.last_message_is_me),
    participantsCount: row.participants_count ? Number(row.participants_count) : undefined,
  };
}

function rowToMessage(row: Record<string, unknown>): Message {
  return {
    id: String(row.id),
    conversationId: String(row.conversation_id),
    platform: row.platform as Platform,
    externalId: row.external_id ? String(row.external_id) : undefined,
    senderId: String(row.sender_id),
    senderName: String(row.sender_name),
    senderAvatar: row.sender_avatar ? String(row.sender_avatar) : undefined,
    isMe: Boolean(row.is_me),
    body: String(row.body),
    timestamp: String(row.timestamp),
    status: row.status as Message['status'],
    replyTo: row.reply_to_json ? JSON.parse(String(row.reply_to_json)) : undefined,
    attachments: row.attachments_json ? JSON.parse(String(row.attachments_json)) : undefined,
    reactions: row.reactions_json ? JSON.parse(String(row.reactions_json)) : [],
  };
}

export function listConversations(includeArchived = false): Conversation[] {
  const stmt = includeArchived
    ? db.prepare(`SELECT * FROM conversations ORDER BY is_pinned DESC, last_message_at DESC`)
    : db.prepare(`SELECT * FROM conversations WHERE is_archived = 0 ORDER BY is_pinned DESC, last_message_at DESC`);
  return (stmt.all() as Record<string, unknown>[]).map(rowToConversation);
}

export function getConversation(id: string): Conversation | undefined {
  const row = db.prepare(`SELECT * FROM conversations WHERE id = ?`).get(id) as Record<string, unknown> | undefined;
  return row ? rowToConversation(row) : undefined;
}

export function upsertConversation(conv: Conversation): void {
  db.prepare(`
    INSERT INTO conversations (
      id, platform, external_id, title, subtitle, avatar_initials, avatar_color,
      is_group, is_pinned, is_muted, is_archived, unread_count, presence,
      last_message_preview, last_message_at, last_message_is_me, participants_count, is_demo
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      title = CASE
        WHEN excluded.title != '' AND excluded.title NOT GLOB '[0-9]*' THEN excluded.title
        WHEN conversations.title = '' OR conversations.title GLOB '[0-9]*' THEN excluded.title
        ELSE conversations.title
      END,
      subtitle = COALESCE(excluded.subtitle, conversations.subtitle),
      presence = COALESCE(excluded.presence, conversations.presence),
      last_message_preview = CASE
        WHEN excluded.last_message_preview != '' AND excluded.last_message_at >= conversations.last_message_at
          THEN excluded.last_message_preview
        ELSE conversations.last_message_preview
      END,
      last_message_at = CASE
        WHEN excluded.last_message_at >= conversations.last_message_at
          THEN excluded.last_message_at
        ELSE conversations.last_message_at
      END,
      last_message_is_me = CASE
        WHEN excluded.last_message_at >= conversations.last_message_at
          THEN excluded.last_message_is_me
        ELSE conversations.last_message_is_me
      END
  `).run(
    conv.id,
    conv.platform,
    conv.externalId ?? null,
    conv.title,
    conv.subtitle ?? null,
    conv.avatarInitials,
    conv.avatarColor,
    conv.isGroup ? 1 : 0,
    conv.isPinned ? 1 : 0,
    conv.isMuted ? 1 : 0,
    conv.isArchived ? 1 : 0,
    conv.unreadCount,
    conv.presence ?? 'offline',
    conv.lastMessagePreview,
    conv.lastMessageAt,
    conv.lastMessageIsMe ? 1 : 0,
    conv.participantsCount ?? null,
    0
  );
}

export function updateConversationFlags(
  id: string,
  patch: Partial<Pick<Conversation, 'isPinned' | 'isMuted' | 'isArchived' | 'unreadCount'>>
): Conversation | undefined {
  const existing = getConversation(id);
  if (!existing) return undefined;
  const updated: Conversation = { ...existing, ...patch };
  db.prepare(`
    UPDATE conversations
    SET is_pinned = ?, is_muted = ?, is_archived = ?, unread_count = ?
    WHERE id = ?
  `).run(
    updated.isPinned ? 1 : 0,
    updated.isMuted ? 1 : 0,
    updated.isArchived ? 1 : 0,
    updated.unreadCount,
    id
  );
  return updated;
}

export function listMessages(conversationId: string, limit = 100): Message[] {
  const rows = db
    .prepare(`SELECT * FROM messages WHERE conversation_id = ? ORDER BY timestamp ASC LIMIT ?`)
    .all(conversationId, limit) as Record<string, unknown>[];
  return rows.map(rowToMessage);
}

export function getMessage(id: string): Message | undefined {
  const row = db.prepare(`SELECT * FROM messages WHERE id = ?`).get(id) as Record<string, unknown> | undefined;
  return row ? rowToMessage(row) : undefined;
}

export function deleteMessage(
  messageId: string
): { deleted: Message; updatedConversation?: Conversation } | undefined {
  const deleted = getMessage(messageId);
  if (!deleted) return undefined;

  db.prepare(`DELETE FROM messages WHERE id = ?`).run(messageId);

  const latest = db
    .prepare(`SELECT body, timestamp, is_me FROM messages WHERE conversation_id = ? ORDER BY timestamp DESC LIMIT 1`)
    .get(deleted.conversationId) as { body: string; timestamp: string; is_me: number } | undefined;

  if (latest) {
    db.prepare(`
      UPDATE conversations
      SET last_message_preview = ?, last_message_at = ?, last_message_is_me = ?
      WHERE id = ?
    `).run(latest.body, latest.timestamp, latest.is_me ? 1 : 0, deleted.conversationId);
  } else {
    db.prepare(`
      UPDATE conversations
      SET last_message_preview = '', last_message_is_me = 0
      WHERE id = ?
    `).run(deleted.conversationId);
  }

  return {
    deleted,
    updatedConversation: getConversation(deleted.conversationId),
  };
}

export function deleteConversation(conversationId: string): boolean {
  const existing = getConversation(conversationId);
  if (!existing) return false;
  db.prepare(`DELETE FROM conversations WHERE id = ?`).run(conversationId);
  return true;
}

export function getMessageByExternalId(externalId: string): Message | undefined {
  const row = db
    .prepare(`SELECT * FROM messages WHERE external_id = ? LIMIT 1`)
    .get(externalId) as Record<string, unknown> | undefined;
  return row ? rowToMessage(row) : undefined;
}

export function insertMessage(msg: Message): void {
  const existed = Boolean(getMessage(msg.id));

  db.prepare(`
    INSERT OR REPLACE INTO messages (
      id, conversation_id, platform, external_id, sender_id, sender_name,
      sender_avatar, is_me, body, timestamp, status, reply_to_json, attachments_json, reactions_json
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    msg.id,
    msg.conversationId,
    msg.platform,
    msg.externalId ?? null,
    msg.senderId,
    msg.senderName,
    msg.senderAvatar ?? null,
    msg.isMe ? 1 : 0,
    msg.body,
    msg.timestamp,
    msg.status,
    msg.replyTo ? JSON.stringify(msg.replyTo) : null,
    msg.attachments ? JSON.stringify(msg.attachments) : null,
    msg.reactions ? JSON.stringify(msg.reactions) : null
  );

  // Keep conversation preview & timestamp in sync without regressing to older history messages
  const conv = getConversation(msg.conversationId);
  if (conv) {
    const isNewer = !conv.lastMessageAt || msg.timestamp >= conv.lastMessageAt;
    const newUnread = !existed && !msg.isMe ? conv.unreadCount + 1 : conv.unreadCount;
    if (isNewer) {
      db.prepare(`
        UPDATE conversations
        SET last_message_preview = ?, last_message_at = ?, last_message_is_me = ?, unread_count = ?
        WHERE id = ?
      `).run(msg.body, msg.timestamp, msg.isMe ? 1 : 0, newUnread, msg.conversationId);
    } else if (newUnread !== conv.unreadCount) {
      db.prepare(`UPDATE conversations SET unread_count = ? WHERE id = ?`).run(newUnread, msg.conversationId);
    }
  }
}

export function toggleMessageReaction(messageId: string, emoji: string): Message | undefined {
  const row = db.prepare(`SELECT * FROM messages WHERE id = ?`).get(messageId) as Record<string, unknown> | undefined;
  if (!row) return undefined;
  const msg = rowToMessage(row);
  const reactions: Reaction[] = msg.reactions ? [...msg.reactions] : [];
  const idx = reactions.findIndex((r) => r.emoji === emoji);
  if (idx >= 0) {
    if (reactions[idx].reactedByMe) {
      reactions[idx].count -= 1;
      reactions[idx].reactedByMe = false;
      if (reactions[idx].count <= 0) reactions.splice(idx, 1);
    } else {
      reactions[idx].count += 1;
      reactions[idx].reactedByMe = true;
    }
  } else {
    reactions.push({ emoji, count: 1, reactedByMe: true });
  }
  db.prepare(`UPDATE messages SET reactions_json = ? WHERE id = ?`).run(JSON.stringify(reactions), messageId);
  return { ...msg, reactions };
}

export function searchAll(query: string): { conversations: Conversation[]; messages: Message[] } {
  const q = `%${query.trim()}%`;
  const conversations = (
    db
      .prepare(`SELECT * FROM conversations WHERE title LIKE ? OR subtitle LIKE ? OR last_message_preview LIKE ? ORDER BY last_message_at DESC LIMIT 20`)
      .all(q, q, q) as Record<string, unknown>[]
  ).map(rowToConversation);

  const messages = (
    db
      .prepare(`SELECT * FROM messages WHERE body LIKE ? OR sender_name LIKE ? ORDER BY timestamp DESC LIMIT 25`)
      .all(q, q) as Record<string, unknown>[]
  ).map(rowToMessage);

  return { conversations, messages };
}

export function saveConnectorConfig(platform: Platform, config: Record<string, unknown>): void {
  db.prepare(`
    INSERT INTO connector_configs (platform, config_json, updated_at)
    VALUES (?, ?, ?)
    ON CONFLICT(platform) DO UPDATE SET config_json = excluded.config_json, updated_at = excluded.updated_at
  `).run(platform, JSON.stringify(config), new Date().toISOString());
}

export function loadConnectorConfig<T = Record<string, unknown>>(platform: Platform): T | undefined {
  const row = db.prepare(`SELECT config_json FROM connector_configs WHERE platform = ?`).get(platform) as
    | { config_json: string }
    | undefined;
  return row ? (JSON.parse(row.config_json) as T) : undefined;
}

export function deleteConnectorConfig(platform: Platform): void {
  db.prepare(`DELETE FROM connector_configs WHERE platform = ?`).run(platform);
}

const DEFAULT_ENABLED_PLATFORMS: EnabledPlatforms = {
  whatsapp: true,
  telegram: true,
  teams: true,
  linkedin: true,
};

export function getEnabledPlatforms(): { platforms: EnabledPlatforms; saved: boolean } {
  const row = db.prepare(`SELECT value_json FROM app_settings WHERE key = ?`).get('enabled_platforms') as
    | { value_json: string }
    | undefined;
  if (!row) {
    return { platforms: { ...DEFAULT_ENABLED_PLATFORMS }, saved: false };
  }
  try {
    const parsed = JSON.parse(row.value_json) as Partial<EnabledPlatforms>;
    return {
      platforms: {
        whatsapp: parsed.whatsapp !== false,
        telegram: parsed.telegram !== false,
        teams: parsed.teams !== false,
        linkedin: parsed.linkedin !== false,
      },
      saved: true,
    };
  } catch {
    return { platforms: { ...DEFAULT_ENABLED_PLATFORMS }, saved: false };
  }
}

export function saveEnabledPlatforms(input: Partial<EnabledPlatforms>): EnabledPlatforms {
  const normalized: EnabledPlatforms = {
    whatsapp: input.whatsapp !== false,
    telegram: input.telegram !== false,
    teams: input.teams !== false,
    linkedin: input.linkedin !== false,
  };
  db.prepare(`
    INSERT INTO app_settings (key, value_json, updated_at)
    VALUES (?, ?, ?)
    ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at
  `).run('enabled_platforms', JSON.stringify(normalized), new Date().toISOString());
  return normalized;
}
