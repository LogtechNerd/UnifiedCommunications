import express from 'express';
import cors from 'cors';
import http from 'node:http';
import { WebSocketServer, WebSocket } from 'ws';
import { randomUUID } from 'node:crypto';
import {
  getConversation,
  initDb,
  insertMessage,
  listConversations,
  listMessages,
  searchAll,
  toggleMessageReaction,
  updateConversationFlags,
  upsertConversation,
} from './db.js';
import { seedDemoDataIfEmpty } from './seed.js';
import { WhatsAppConnector } from './connectors/whatsapp.js';
import { TelegramConnector } from './connectors/telegram.js';
import { TeamsConnector } from './connectors/teams.js';
import { LinkedInConnector } from './connectors/linkedin.js';
import type { BaseConnector } from './connectors/base.js';
import type { ConnectPayload, ConnectorStatus, Conversation, Message, Platform, WsEvent } from '../shared/types.js';

const PORT = Number(process.env.RELAY_PORT) || 3456;

initDb();
seedDemoDataIfEmpty();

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
  res.json({ ok: true, version: '0.1.0', timestamp: new Date().toISOString() });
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

// Messages
app.get('/api/conversations/:id/messages', (req, res) => {
  res.json(listMessages(req.params.id));
});

const DEMO_REPLIES: Record<Platform, string[]> = {
  whatsapp: [
    'Sounds great! See you there.',
    'Perfect — just added it to my calendar 👍',
    'Got it! Will text you when I’m on the way.',
  ],
  telegram: [
    'Nice, pulling the latest commit now to verify.',
    'That makes total sense. Cleanest approach by far.',
    'Awesome, let’s ship it!',
  ],
  teams: [
    'Thanks for the update — I’ll mention it in the standup notes.',
    'Looks solid from my side. Ready to promote to production whenever you are.',
    'Acknowledged! Let’s sync right after lunch if anything pops up.',
  ],
  linkedin: [
    'Appreciate the quick response! Tuesday afternoon works great on my end.',
    'Thanks so much — looking forward to chatting soon.',
  ],
};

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

  // If this is a live conversation and the connector is connected, dispatch to the real platform
  const connector = connectors[conv.platform];
  if (!conv.isDemo && conv.externalId && connector.getStatus().state === 'connected') {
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
  } else {
    msg.status = 'read';
  }

  insertMessage(msg);
  // Clear unread count when replying
  const updatedConv = updateConversationFlags(conv.id, { unreadCount: 0 }) || getConversation(conv.id)!;
  broadcast({ type: 'message:new', payload: msg });
  broadcast({ type: 'conversation:updated', payload: updatedConv });

  res.status(201).json(msg);

  // In demo conversations, simulate a natural typing indicator + reply so the UX feels alive
  if (conv.isDemo) {
    const senderName = conv.isGroup ? 'Team Member' : conv.title;
    setTimeout(() => {
      broadcast({ type: 'typing', payload: { conversationId: conv.id, senderName, isTyping: true } });
    }, 650);

    setTimeout(() => {
      broadcast({ type: 'typing', payload: { conversationId: conv.id, senderName, isTyping: false } });
      const pool = DEMO_REPLIES[conv.platform];
      const replyText = pool[Math.floor(Math.random() * pool.length)];
      const replyMsg: Message = {
        id: randomUUID(),
        conversationId: conv.id,
        platform: conv.platform,
        senderId: `demo-${conv.platform}`,
        senderName,
        isMe: false,
        body: replyText,
        timestamp: new Date().toISOString(),
        status: 'delivered',
        reactions: [],
      };
      insertMessage(replyMsg);
      const afterConv = getConversation(conv.id);
      broadcast({ type: 'message:new', payload: replyMsg });
      if (afterConv) broadcast({ type: 'conversation:updated', payload: afterConv });
    }, 2200);
  }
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

server.listen(PORT, '127.0.0.1', () => {
  console.log(`[Relay Backend] Listening on http://127.0.0.1:${PORT} (WebSocket at /ws)`);
});
