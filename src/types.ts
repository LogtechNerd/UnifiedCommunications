export type Platform = 'whatsapp' | 'telegram' | 'teams' | 'linkedin';

export type EmailProvider =
  | 'gmail'
  | 'google_workspace'
  | 'outlook_work'
  | 'outlook_personal';

export type ServiceProvider = Platform | EmailProvider;

export type EnabledPlatforms = Record<Platform, boolean>;

export interface EmailAccount {
  id: string;
  provider: EmailProvider;
  name: string;
  shortLabel: string;
  enabled: boolean;
}

export interface ServiceDescriptor {
  id: string;
  kind: 'messaging' | 'email';
  provider: ServiceProvider;
  name: string;
  shortName: string;
  shortLabel?: string;
  color: string;
  url: string;
  description: string;
  enabled: boolean;
}

export type ServiceLoadStatus = 'idle' | 'loading' | 'ready' | 'auth_required';

export interface UnreadEventPayload {
  service: string;
  count: number;
  hasIndicator: boolean;
  title: string;
}

export interface ServiceStatusPayload {
  service: string;
  status: 'loading' | 'ready' | 'auth_required';
  host: string;
}
