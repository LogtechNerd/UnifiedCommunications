import express from 'express';
import cors from 'cors';
import http from 'node:http';
import { WebSocketServer, WebSocket } from 'ws';
import { randomUUID } from 'node:crypto';
import {
  deleteConversation,
  deleteMessage,
  getConversation,
  getEnabledPlatforms,
  getMessage,
  initDb,
  insertMessage,
  listConversations,
  listMessages,
  saveEnabledPlatforms,
  searchAll,
  toggleMessageReaction,
  updateConversationFlags,
  upsertConversation,
} from './db.js';
import { WhatsAppConnector } from './connectors/whatsapp.js';
import { TelegramConnector } from './connectors/telegram.js';
import { TeamsConnector } from './connectors/teams.js';
import { LinkedInConnector } from './connectors/linkedin.js';
import type { BaseConnector } from './connectors/base.js';
import type { ConnectPayload, ConnectorStatus, Conversation, Message, Platform, WsEvent } from '../shared/types.js';

const PORT = Number(process.env.RELAY_PORT) || 3456;

initDb();

const app = express();
app.use(cors());
app.use(express.json({ limit: '4mb' }));

const server = http.createServer(app);
const wss = new WebSocketServer({ server, path: '/ws' });

function broadcast(event: WsEvent): void {
  const payload = JSON.stringify(event);
  for (const client of wss.clients) {
    if (client.readyState === WebSocket.OPEN) {
      client.send(payload);
    }
  }
}

const connectors: Record<Platform, BaseConnector> = {
  whatsapp: new WhatsAppConnector(),
  telegram: new TelegramConnector(),
  teams: new TeamsConnector(),
  linkedin: new LinkedInConnector(),
};

for (const connector of Object.values(connectors)) {
  connector.on('status', (status: ConnectorStatus) => {
    broadcast({ type: 'connector:status', payload: status });
  });
  connector.on('conversation', (conv: Conversation) => {
    upsertConversation(conv);
    const saved = getConversation(conv.id) || conv;
    broadcast({ type: 'conversation:updated', payload: saved });
  });
  connector.on('message', (msg: Message) => {
    insertMessage(msg);
    broadcast({ type: 'message:new', payload: msg });
    const updatedConv = getConversation(msg.conversationId);
    if (updatedConv) {
      broadcast({ type: 'conversation:updated', payload: updatedConv });
    }
  });
}

// Health check
app.get('/api/health', (_req, res) => {
  res.json({ ok: true, version: '0.3.0', timestamp: new Date().toISOString() });
});

// Conversations
app.get('/api/conversations', (req, res) => {
  const includeArchived = req.query.archived === 'true';
  res.json(listConversations(includeArchived));
});

app.patch('/api/conversations/:id', (req, res) => {
  const updated = updateConversationFlags(req.params.id, req.body);
  if (!updated) {
    res.status(404).json({ error: 'Conversation not found' });
    return;
  }
  broadcast({ type: 'conversation:updated', payload: updated });
  res.json(updated);
});

app.delete('/api/conversations/:id', (req, res) => {
  const deleted = deleteConversation(req.params.id);
  if (!deleted) {
    res.status(404).json({ error: 'Conversation not found' });
    return;
  }
  broadcast({ type: 'conversation:deleted', payload: { id: req.params.id } });
  res.json({ ok: true, id: req.params.id });
});

// Messages
app.get('/api/conversations/:id/messages', (req, res) => {
  res.json(listMessages(req.params.id));
});

app.post('/api/conversations/:id/messages', async (req, res) => {
  const conv = getConversation(req.params.id);
  if (!conv) {
    res.status(404).json({ error: 'Conversation not found' });
    return;
  }

  const body = String(req.body.body || '').trim();
  if (!body) {
    res.status(400).json({ error: 'Message body is required' });
    return;
  }

  const connector = connectors[conv.platform];
  if (!conv.externalId || connector.getStatus().state !== 'connected') {
    res.status(503).json({
      error: `${conv.platform} is not connected. Reconnect in Platform Connections to send messages.`,
    });
    return;
  }

  const msg: Message = {
    id: randomUUID(),
    conversationId: conv.id,
    platform: conv.platform,
    senderId: 'me',
    senderName: 'You',
    isMe: true,
    body,
    timestamp: new Date().toISOString(),
    status: 'sent',
    replyTo: req.body.replyTo,
    reactions: [],
  };

  try {
    const extId = await connector.sendMessage(conv.externalId, body);
    msg.externalId = extId;
    msg.status = 'delivered';
  } catch (err: any) {
    msg.status = 'failed';
    insertMessage(msg);
    broadcast({ type: 'message:new', payload: msg });
    res.status(502).json({ error: err?.message || 'Platform delivery failed', message: msg });
    return;
  }

  insertMessage(msg);
  // Clear unread count when replying
  const updatedConv = updateConversationFlags(conv.id, { unreadCount: 0 }) || getConversation(conv.id)!;
  broadcast({ type: 'message:new', payload: msg });
  broadcast({ type: 'conversation:updated', payload: updatedConv });

  res.status(201).json(msg);
});

app.delete('/api/messages/:id', async (req, res) => {
  const msg = getMessage(req.params.id);
  if (!msg) {
    res.status(404).json({ error: 'Message not found' });
    return;
  }

  const conv = getConversation(msg.conversationId);
  let remoteDeleted = false;
  const connector = connectors[msg.platform];
  if (
    req.query.remote !== 'false' &&
    conv?.externalId &&
    msg.externalId &&
    connector.getStatus().state === 'connected'
  ) {
    try {
      remoteDeleted = await connector.deleteMessage(conv.externalId, msg.externalId, msg.isMe);
    } catch (err) {
      console.warn(`[Relay Backend] Remote delete failed for ${msg.platform}/${msg.id}:`, err);
    }
  }

  const result = deleteMessage(msg.id);
  broadcast({ type: 'message:deleted', payload: { id: msg.id, conversationId: msg.conversationId } });
  if (result?.updatedConversation) {
    broadcast({ type: 'conversation:updated', payload: result.updatedConversation });
  }

  res.json({ ok: true, id: msg.id, conversationId: msg.conversationId, remoteDeleted });
});

// Reactions
app.post('/api/messages/:id/reactions', (req, res) => {
  const emoji = String(req.body.emoji || '');
  if (!emoji) {
    res.status(400).json({ error: 'Emoji is required' });
    return;
  }
  const updated = toggleMessageReaction(req.params.id, emoji);
  if (!updated) {
    res.status(404).json({ error: 'Message not found' });
    return;
  }
  broadcast({ type: 'message:updated', payload: updated });
  res.json(updated);
});

// Universal Search
app.get('/api/search', (req, res) => {
  const q = String(req.query.q || '').trim();
  if (!q) {
    res.json({ conversations: [], messages: [] });
    return;
  }
  res.json(searchAll(q));
});

// Settings
app.get('/api/settings/platforms', (_req, res) => {
  res.json(getEnabledPlatforms());
});

app.put('/api/settings/platforms', (req, res) => {
  const platforms = saveEnabledPlatforms(req.body || {});
  res.json({ platforms, saved: true });
});

// Connectors
app.get('/api/connectors', (_req, res) => {
  const statuses: ConnectorStatus[] = Object.values(connectors).map((c) => c.getStatus());
  res.json(statuses);
});

app.post('/api/connectors/:platform/connect', async (req, res) => {
  const platform = req.params.platform as Platform;
  const connector = connectors[platform];
  if (!connector) {
    res.status(404).json({ error: 'Unknown platform' });
    return;
  }
  // Run connect asynchronously so interactive flows (QR, OTP, Device Code) stream via WebSocket
  void connector.connect(req.body as ConnectPayload);
  res.json(connector.getStatus());
});

app.post('/api/connectors/:platform/disconnect', async (req, res) => {
  const platform = req.params.platform as Platform;
  const connector = connectors[platform];
  if (!connector) {
    res.status(404).json({ error: 'Unknown platform' });
    return;
  }
  await connector.disconnect();
  res.json(connector.getStatus());
});

// Keep WebSocket connections alive on Windows WebView2
setInterval(() => {
  for (const client of wss.clients) {
    if (client.readyState === WebSocket.OPEN) {
      client.ping();
    }
  }
}, 25_000);

server.listen(PORT, '127.0.0.1', () => {
  console.log(`[Relay Backend] Listening on http://127.0.0.1:${PORT} (WebSocket at /ws)`);

  // Automatically restore saved WhatsApp session on app launch so messages stream immediately
  const wa = connectors.whatsapp as WhatsAppConnector;
  if (wa.hasSavedSession()) {
    console.log('[Relay Backend] Restoring saved WhatsApp session...');
    void wa.connect();
  }
});
