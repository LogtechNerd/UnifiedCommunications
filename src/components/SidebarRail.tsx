import { Moon, Plus, Search, Settings, Sun } from 'lucide-react';
import type { ServiceDescriptor } from '../types';
import { PlatformIcon } from './PlatformIcon';

interface Props {
  activeServiceId: string | null;
  visibleServices: ServiceDescriptor[];
  loadedServices: string[];
  unreadByService: Record<string, number>;
  theme: 'light' | 'dark';
  onSelectService: (serviceId: string) => void;
  onOpenAddEmail: () => void;
  onToggleTheme: () => void;
  onOpenSettings: () => void;
  onOpenPalette: () => void;
}

export function SidebarRail({
  activeServiceId,
  visibleServices,
  loadedServices,
  unreadByService,
  theme,
  onSelectService,
  onOpenAddEmail,
  onToggleTheme,
  onOpenSettings,
  onOpenPalette,
}: Props) {
  const messagingServices = visibleServices.filter((s) => s.kind === 'messaging');
  const emailServices = visibleServices.filter((s) => s.kind === 'email');

  const renderServiceButton = (service: ServiceDescriptor, shortcutIdx: number) => {
    const isActive = activeServiceId === service.id;
    const isLoaded = loadedServices.includes(service.id);
    const unread = unreadByService[service.id] || 0;
    const shortcutHint = shortcutIdx < 9 ? ` (Ctrl+${shortcutIdx + 1})` : '';

    return (
      <button
        key={service.id}
        id={`rail-service-${service.id}`}
        className={`rail-btn ${isActive ? 'active' : ''} ${service.kind === 'email' && service.shortLabel ? 'rail-btn-labeled' : ''}`}
        onClick={() => onSelectService(service.id)}
        title={`${service.name}${shortcutHint}${isLoaded ? ' · Running' : ''}`}
      >
        {isActive && <span className="rail-active-pill" />}
        <PlatformIcon
          platform={service.provider}
          size={service.kind === 'email' && service.shortLabel ? 19 : 21}
          colored={isActive || isLoaded}
        />
        {service.kind === 'email' && service.shortLabel && (
          <span className="rail-email-tag">{service.shortLabel}</span>
        )}
        {unread > 0 && (
          <span className="rail-badge">{unread > 99 ? '99+' : unread}</span>
        )}
        {isLoaded && unread === 0 && <span className="rail-status-dot" />}
      </button>
    );
  };

  return (
    <nav className="sidebar-rail" aria-label="Communication Platforms & Email Accounts">
      <div className="brand-mark" title="Relay">
        R
      </div>

      <div className="rail-divider" />

      <div className="rail-services">
        {messagingServices.map((service, idx) => renderServiceButton(service, idx))}

        {messagingServices.length > 0 && <div className="rail-divider" />}

        {emailServices.map((service, idx) =>
          renderServiceButton(service, messagingServices.length + idx)
        )}

        <button
          id="rail-add-email"
          className="rail-btn rail-add-btn"
          onClick={onOpenAddEmail}
          title="Add Email Account (Gmail, Google Workspace, Outlook)"
        >
          <Plus size={18} strokeWidth={2} />
        </button>
      </div>

      <div className="rail-divider" />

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
        title="Options, Accounts & Diagnostics"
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
