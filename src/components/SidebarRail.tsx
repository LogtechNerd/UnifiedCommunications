import { Inbox, Moon, Plug, Search, Settings, Sun } from 'lucide-react';
import type { ConnectorStatus, EnabledPlatforms, Platform } from '../../shared/types';
import { PLATFORM_META, PlatformIcon } from './PlatformIcon';

const PLATFORMS: Platform[] = ['whatsapp', 'telegram', 'teams', 'linkedin'];

interface Props {
  activePlatform: Platform | 'all';
  enabledPlatforms: EnabledPlatforms;
  onSelectPlatform: (p: Platform | 'all') => void;
  unreadByPlatform: Record<Platform | 'all', number>;
  connectors: Record<Platform, ConnectorStatus>;
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
  onOpenConnections: () => void;
  onOpenSettings: () => void;
  onOpenPalette: () => void;
}

export function SidebarRail({
  activePlatform,
  enabledPlatforms,
  onSelectPlatform,
  unreadByPlatform,
  connectors,
  theme,
  onToggleTheme,
  onOpenConnections,
  onOpenSettings,
  onOpenPalette,
}: Props) {
  const visiblePlatforms = PLATFORMS.filter((platform) => enabledPlatforms[platform]);

  return (
    <nav className="sidebar-rail" aria-label="Platforms">
      <div className="brand-mark" title="Relay">
        R
      </div>

      <button
        id="rail-all-inbox"
        className={`rail-btn ${activePlatform === 'all' ? 'active' : ''}`}
        onClick={() => onSelectPlatform('all')}
        title="Unified Inbox"
      >
        <Inbox size={20} strokeWidth={1.9} />
        {unreadByPlatform.all > 0 && <span className="rail-badge">{unreadByPlatform.all}</span>}
      </button>

      {visiblePlatforms.length > 0 && <div className="rail-divider" />}

      {visiblePlatforms.map((platform) => {
        const isActive = activePlatform === platform;
        const unread = unreadByPlatform[platform] || 0;
        const connected = connectors[platform]?.state === 'connected';
        return (
          <button
            key={platform}
            id={`rail-platform-${platform}`}
            className={`rail-btn ${isActive ? 'active' : ''}`}
            onClick={() => onSelectPlatform(platform)}
            title={`${PLATFORM_META[platform].name}${connected ? ' (Connected)' : ' (Not connected)'}`}
          >
            <PlatformIcon platform={platform} size={20} colored={isActive} />
            {unread > 0 && <span className="rail-badge">{unread}</span>}
            {connected && <span className="rail-status-dot" />}
          </button>
        );
      })}

      <div className="rail-spacer" />

      <button
        id="rail-search"
        className="rail-btn"
        onClick={onOpenPalette}
        title="Quick Switcher (⌘K)"
      >
        <Search size={19} strokeWidth={1.9} />
      </button>

      <button
        id="rail-connections"
        className="rail-btn"
        onClick={onOpenConnections}
        title="Manage Platform Connections"
      >
        <Plug size={19} strokeWidth={1.9} />
      </button>

      <button
        id="rail-settings"
        className="rail-btn"
        onClick={onOpenSettings}
        title="Options"
      >
        <Settings size={19} strokeWidth={1.9} />
      </button>

      <button
        id="rail-theme"
        className="rail-btn"
        onClick={onToggleTheme}
        title={`Switch to ${theme === 'light' ? 'Dark' : 'Light'} Mode`}
      >
        {theme === 'light' ? <Moon size={19} strokeWidth={1.9} /> : <Sun size={19} strokeWidth={1.9} />}
      </button>
    </nav>
  );
}
