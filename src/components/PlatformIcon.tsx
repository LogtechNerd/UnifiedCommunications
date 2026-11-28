import type { Platform } from '../types';

export const ALL_PLATFORMS: Platform[] = ['whatsapp', 'telegram', 'teams', 'linkedin'];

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

interface Props {
  platform: Platform;
  size?: number;
  colored?: boolean;
}

export function PlatformIcon({ platform, size = 18, colored = false }: Props) {
  const fill = colored ? PLATFORM_META[platform].color : 'currentColor';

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
  }
}
