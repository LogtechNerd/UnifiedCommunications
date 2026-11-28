import { EventEmitter } from 'node:events';
import type { ConnectPayload, ConnectorStatus, Conversation, Message, Platform } from '../../shared/types.js';

export interface ConnectorEvents {
  status: [ConnectorStatus];
  message: [Message];
  conversation: [Conversation];
}

export abstract class BaseConnector extends EventEmitter {
  public readonly platform: Platform;
  protected status: ConnectorStatus;

  constructor(platform: Platform) {
    super();
    this.platform = platform;
    this.status = {
      platform,
      state: 'disconnected',
      demoMode: true,
    };
  }

  public getStatus(): ConnectorStatus {
    return { ...this.status };
  }

  protected setStatus(patch: Partial<ConnectorStatus>): void {
    this.status = { ...this.status, ...patch, platform: this.platform };
    this.emit('status', this.getStatus());
  }

  public abstract connect(payload?: ConnectPayload): Promise<void>;
  public abstract disconnect(): Promise<void>;
  public abstract sendMessage(externalChatId: string, body: string): Promise<string | undefined>;
}
