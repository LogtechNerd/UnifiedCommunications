export type Platform = 'whatsapp' | 'telegram' | 'teams' | 'linkedin';

export type EnabledPlatforms = Record<Platform, boolean>;

export type ConnectorState =
  | 'disconnected'
  | 'connecting'
  | 'awaiting_qr'
  | 'awaiting_code'
  | 'awaiting_password'
  | 'awaiting_device_code'
  | 'connected'
  | 'error';

export interface ConnectorStatus {
  platform: Platform;
  state: ConnectorState;
  accountName?: string;
  accountHandle?: string;
  qrDataUrl?: string;
  deviceCode?: {
    userCode: string;
    verificationUri: string;
    message: string;
  };
  error?: string;
  lastSyncedAt?: string;
}

export interface Reaction {
  emoji: string;
  count: number;
  reactedByMe: boolean;
}

export interface Attachment {
  id: string;
  type: 'image' | 'file' | 'audio' | 'link';
  name: string;
  size?: string;
  url?: string;
  mimeType?: string;
}

export interface Message {
  id: string;
  conversationId: string;
  platform: Platform;
  externalId?: string;
  senderId: string;
  senderName: string;
  senderAvatar?: string;
  isMe: boolean;
  body: string;
  timestamp: string; // ISO string
  status: 'sending' | 'sent' | 'delivered' | 'read' | 'failed';
  replyTo?: {
    id: string;
    senderName: string;
    body: string;
  };
  attachments?: Attachment[];
  reactions?: Reaction[];
}

export interface Conversation {
  id: string;
  platform: Platform;
  externalId?: string;
  title: string;
  subtitle?: string; // e.g., "Product Engineering · Microsoft Teams" or "+1 (415) 555-0192"
  avatarInitials: string;
  avatarColor: string;
  isGroup: boolean;
  isPinned: boolean;
  isMuted: boolean;
  isArchived: boolean;
  unreadCount: number;
  presence?: 'online' | 'away' | 'busy' | 'offline';
  lastMessagePreview: string;
  lastMessageAt: string; // ISO string
  lastMessageIsMe: boolean;
  participantsCount?: number;
}

export type WsEvent =
  | { type: 'message:new'; payload: Message }
  | { type: 'message:updated'; payload: Message }
  | { type: 'message:deleted'; payload: { id: string; conversationId: string } }
  | { type: 'conversation:updated'; payload: Conversation }
  | { type: 'conversation:deleted'; payload: { id: string } }
  | { type: 'connector:status'; payload: ConnectorStatus }
  | { type: 'typing'; payload: { conversationId: string; senderName: string; isTyping: boolean } };

export interface ConnectPayload {
  // WhatsApp: no extra fields needed (QR flow)
  // Telegram:
  apiId?: number;
  apiHash?: string;
  phoneNumber?: string;
  phoneCode?: string;
  password?: string;
  // Teams (Work/School M365):
  mode?: 'graph_device_code' | 'session_token';
  tenantId?: string;
  clientId?: string;
  skypeToken?: string;
  chatServiceUrl?: string;
  // LinkedIn:
  liAt?: string;
  jsessionId?: string;
}
