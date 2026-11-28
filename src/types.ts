export type Platform = 'whatsapp' | 'telegram' | 'teams' | 'linkedin';

export type EnabledPlatforms = Record<Platform, boolean>;

export interface UnreadEventPayload {
  service: Platform;
  count: number;
  title: string;
}
