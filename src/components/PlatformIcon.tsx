import type { EmailProvider, Platform, ServiceProvider } from '../types';

export const ALL_PLATFORMS: Platform[] = ['whatsapp', 'telegram', 'teams', 'linkedin'];

export const ALL_EMAIL_PROVIDERS: EmailProvider[] = [
  'gmail',
  'google_workspace',
  'outlook_work',
  'outlook_personal',
];

export const PLATFORM_META: Record<
  Platform,
  { name: string; shortName: string; color: string; url: string; description: string }
> = {
  whatsapp: {
    name: 'WhatsApp',
    shortName: 'WhatsApp',
    color: '#1FA855',
    url: 'https://web.whatsapp.com',
    description: 'Full WhatsApp Web with history, media, voice notes & calls',
  },
  telegram: {
    name: 'Telegram',
    shortName: 'Telegram',
    color: '#0088CC',
    url: 'https://web.telegram.org/a/',
    description: 'Telegram Web A with folders, channels, media & instant sync',
  },
  teams: {
    name: 'Microsoft Teams',
    shortName: 'Teams',
    color: '#5B62D6',
    url: 'https://teams.microsoft.com',
    description: 'Work & school Microsoft 365 Teams with SSO, meetings & calling',
  },
  linkedin: {
    name: 'LinkedIn',
    shortName: 'LinkedIn',
    color: '#0A66C2',
    url: 'https://www.linkedin.com/messaging/',
    description: 'LinkedIn Messaging, InMail & connection notifications',
  },
};

export const EMAIL_PROVIDER_META: Record<
  EmailProvider,
  {
    name: string;
    defaultAccountName: string;
    defaultShortLabel: string;
    color: string;
    url: string;
    hostLabel: string;
    description: string;
  }
> = {
  gmail: {
    name: 'Gmail',
    defaultAccountName: 'Personal Gmail',
    defaultShortLabel: 'Pers',
    color: '#EA4335',
    url: 'https://mail.google.com/mail/',
    hostLabel: 'mail.google.com',
    description: 'Personal Gmail web inbox in an isolated session',
  },
  google_workspace: {
    name: 'Google Workspace',
    defaultAccountName: 'Work Gmail',
    defaultShortLabel: 'Work',
    color: '#1A73E8',
    url: 'https://mail.google.com/mail/',
    hostLabel: 'mail.google.com',
    description: 'Professional Google Workspace Mail in its own isolated profile',
  },
  outlook_work: {
    name: 'Outlook (Work / 365)',
    defaultAccountName: 'Work Outlook',
    defaultShortLabel: 'Work',
    color: '#0078D4',
    url: 'https://outlook.office.com/mail/',
    hostLabel: 'outlook.office.com',
    description: 'Professional Microsoft 365 Outlook with corporate SSO',
  },
  outlook_personal: {
    name: 'Outlook (Personal)',
    defaultAccountName: 'Personal Outlook',
    defaultShortLabel: 'Pers',
    color: '#0F6CBD',
    url: 'https://outlook.live.com/mail/',
    hostLabel: 'outlook.live.com',
    description: 'Personal Outlook.com / Live / Hotmail web inbox',
  },
};

export function getProviderColor(provider: ServiceProvider): string {
  if (provider in PLATFORM_META) {
    return PLATFORM_META[provider as Platform].color;
  }
  return EMAIL_PROVIDER_META[provider as EmailProvider].color;
}

interface Props {
  platform: ServiceProvider;
  size?: number;
  colored?: boolean;
}

export function PlatformIcon({ platform, size = 18, colored = false }: Props) {
  const fill = colored ? getProviderColor(platform) : 'currentColor';

  switch (platform) {
    case 'whatsapp':
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path
            d="M12 2.25C6.62 2.25 2.25 6.62 2.25 12c0 1.88.54 3.63 1.46 5.12L2.5 21.75l4.77-1.22A9.7 9.7 0 0 0 12 21.75c5.38 0 9.75-4.37 9.75-9.75S17.38 2.25 12 2.25Zm5.3 13.78c-.23.64-1.32 1.22-1.83 1.3-.47.07-1.08.1-1.74-.11-.4-.13-.92-.3-1.58-.59-2.78-1.2-4.6-4.01-4.74-4.2-.14-.19-1.13-1.5-1.13-2.86 0-1.36.71-2.03.96-2.31.25-.28.55-.35.73-.35h.53c.17 0 .4-.06.62.47.23.55.78 1.91.85 2.05.07.14.11.3.02.49-.09.19-.14.3-.27.46-.14.16-.29.36-.41.48-.14.14-.28.29-.12.56.16.28.72 1.18 1.54 1.92 1.06.95 1.95 1.24 2.23 1.38.28.14.44.12.6-.07.16-.19.7-.82.89-1.1.18-.28.37-.23.62-.14.25.09 1.61.76 1.88.9.28.14.46.21.53.32.07.12.07.68-.16 1.32Z"
            fill={fill}
          />
        </svg>
      );

    case 'telegram':
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path
            d="M21.42 3.74a1.2 1.2 0 0 0-1.23-.15L2.77 10.67a1.15 1.15 0 0 0 .08 2.15l4.38 1.46 1.69 5.26a1 1 0 0 0 1.66.4l2.44-2.4 4.44 3.27a1.2 1.2 0 0 0 1.88-.72l2.63-15.16a1.2 1.2 0 0 0-.55-1.19Zm-3.65 3.69-7.9 7.12-.32 3.1-1.3-4.05 9.52-6.17Z"
            fill={fill}
          />
        </svg>
      );

    case 'teams':
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <circle cx="17.5" cy="7" r="2.25" fill={fill} opacity="0.75" />
          <path
            d="M15.5 10.5h4.25A1.75 1.75 0 0 1 21.5 12.25v3.25a3.5 3.5 0 0 1-3.5 3.5h-.5v-8.5Z"
            fill={fill}
            opacity="0.75"
          />
          <rect x="2.5" y="6" width="12.5" height="12.5" rx="2.75" fill={fill} />
          <path d="M6.25 9.5h5v1.35H9.48V15.5H8.02v-4.65H6.25V9.5Z" fill="#FFFFFF" />
        </svg>
      );

    case 'linkedin':
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path
            d="M19.5 3h-15A1.5 1.5 0 0 0 3 4.5v15A1.5 1.5 0 0 0 4.5 21h15a1.5 1.5 0 0 0 1.5-1.5v-15A1.5 1.5 0 0 0 19.5 3ZM8.34 18.34H5.67V9.75h2.67v8.59ZM7 8.58a1.55 1.55 0 1 1 0-3.1 1.55 1.55 0 0 1 0 3.1Zm11.34 9.76h-2.67v-4.18c0-1-.02-2.28-1.39-2.28-1.39 0-1.6 1.09-1.6 2.21v4.25h-2.67V9.75h2.56v1.17h.04c.36-.67 1.23-1.39 2.53-1.39 2.71 0 3.21 1.78 3.21 4.1v4.71Z"
            fill={fill}
          />
        </svg>
      );

    case 'gmail':
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
          {colored ? (
            <>
              <path
                d="M3.5 19.5h3.25V11.2L2.5 8.1v9.9c0 .83.67 1.5 1.5 1.5Z"
                fill="#4285F4"
              />
              <path
                d="M17.25 19.5h3.25c.83 0 1.5-.67 1.5-1.5V8.1l-4.75 3.1v8.3Z"
                fill="#34A853"
              />
              <path
                d="M17.25 6.35v4.85L22 8.1V6.5c0-1.85-2.12-2.9-3.6-1.8l-1.15.86v.79Z"
                fill="#FBBC05"
              />
              <path
                d="M6.75 11.2V6.35L12 10.28l5.25-3.93v4.85L12 15.13 6.75 11.2Z"
                fill="#EA4335"
              />
              <path
                d="M2.5 6.5v1.6l4.25 3.1V6.35L5.6 5.49C4.12 4.39 2.5 5.44 2.5 6.5Z"
                fill="#C5221F"
              />
            </>
          ) : (
            <path
              d="M20 4.5H4A1.75 1.75 0 0 0 2.25 6.25v11.5c0 .97.78 1.75 1.75 1.75h16c.97 0 1.75-.78 1.75-1.75V6.25C21.75 5.28 20.97 4.5 20 4.5Zm0 3.35-8 5.4-8-5.4V6.25l8 5.4 8-5.4v1.6Z"
              fill={fill}
            />
          )}
        </svg>
      );

    case 'google_workspace':
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <rect
            x="2.25"
            y="4.5"
            width="19.5"
            height="15"
            rx="2.75"
            fill={colored ? '#1A73E8' : fill}
            opacity={colored ? 1 : 0.9}
          />
          <path
            d="M4.5 7.25 12 12.6l7.5-5.35"
            stroke="#FFFFFF"
            strokeWidth="1.9"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          {colored && (
            <>
              <circle cx="18.75" cy="17.75" r="3.75" fill="#FFFFFF" />
              <circle cx="18.75" cy="17.75" r="2.75" fill="#34A853" />
              <path
                d="M17.55 17.75l.85.85 1.65-1.7"
                stroke="#FFFFFF"
                strokeWidth="1.25"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </>
          )}
        </svg>
      );

    case 'outlook_work':
    case 'outlook_personal':
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path
            d="M11 6.25h9.25c.69 0 1.25.56 1.25 1.25v9.5c0 .69-.56 1.25-1.25 1.25H11v-12Z"
            fill={fill}
            opacity="0.72"
          />
          <path
            d="M11 8.1 16.25 11.75 21.5 8.1"
            stroke="#FFFFFF"
            strokeWidth="1.35"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <rect x="2.5" y="5.25" width="11.5" height="13.5" rx="2.4" fill={fill} />
          <ellipse cx="8.25" cy="12" rx="2.9" ry="3.4" stroke="#FFFFFF" strokeWidth="1.8" />
        </svg>
      );
  }
}
