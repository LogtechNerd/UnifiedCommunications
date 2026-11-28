import { Moon, Search, Settings, Sun } from 'lucide-react';
import type { EnabledPlatforms, Platform } from '../types';
import { ALL_PLATFORMS, PLATFORM_META, PlatformIcon } from './PlatformIcon';

interface Props {
  activePlatform: Platform | null;
  enabledPlatforms: EnabledPlatforms;
  loadedPlatforms: Platform[];
  unreadByPlatform: Record<Platform, number>;
  theme: 'light' | 'dark';
  onSelectPlatform: (p: Platform) => void;
  onToggleTheme: () => void;
  onOpenSettings: () => void;
  onOpenPalette: () => void;
}

export function SidebarRail({
  activePlatform,
  enabledPlatforms,
  loadedPlatforms,
  unreadByPlatform,
  theme,
  onSelectPlatform,
  onToggleTheme,
  onOpenSettings,
  onOpenPalette,
}: Props) {
  const visiblePlatforms = ALL_PLATFORMS.filter((p) => enabledPlatforms[p]);

  return (
    <nav className="sidebar-rail" aria-label="Communication Platforms">
      <div className="brand-mark" title="Relay">
        R
      </div>

      <div className="rail-divider" />

      {visiblePlatforms.map((platform, idx) => {
        const isActive = activePlatform === platform;
        const isLoaded = loadedPlatforms.includes(platform);
        const unread = unreadByPlatform[platform] || 0;
        const meta = PLATFORM_META[platform];

        return (
          <button
            key={platform}
            id={`rail-platform-${platform}`}
            className={`rail-btn ${isActive ? 'active' : ''}`}
            onClick={() => onSelectPlatform(platform)}
            title={`${meta.name} (Ctrl+${idx + 1})${isLoaded ? ' · Running' : ''}`}
          >
            {isActive && <span className="rail-active-pill" />}
            <PlatformIcon platform={platform} size={21} colored={isActive || isLoaded} />
            {unread > 0 && (
              <span className="rail-badge">{unread > 99 ? '99+' : unread}</span>
            )}
            {isLoaded && unread === 0 && <span className="rail-status-dot" />}
          </button>
        );
      })}

      <div className="rail-spacer" />

      <button
        id="rail-search"
        className="rail-btn"
        onClick={onOpenPalette}
        title="Quick Switcher (Ctrl+K)"
      >
        <Search size={19} strokeWidth={1.9} />
      </button>

      <button
        id="rail-settings"
        className="rail-btn"
        onClick={onOpenSettings}
        title="Options & Platforms"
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
