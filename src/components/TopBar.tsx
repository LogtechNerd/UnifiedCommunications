import { ArrowLeft, ArrowRight, Home, Power, RotateCw, Search } from 'lucide-react';
import type { Platform } from '../types';
import { PLATFORM_META, PlatformIcon } from './PlatformIcon';

interface Props {
  activePlatform: Platform | null;
  pageTitle?: string;
  onBack: () => void;
  onForward: () => void;
  onHome: () => void;
  onReload: () => void;
  onHibernate: () => void;
  onOpenPalette: () => void;
}

export function TopBar({
  activePlatform,
  pageTitle,
  onBack,
  onForward,
  onHome,
  onReload,
  onHibernate,
  onOpenPalette,
}: Props) {
  const meta = activePlatform ? PLATFORM_META[activePlatform] : null;

  return (
    <header className="topbar">
      <div className="topbar-left">
        {activePlatform && meta ? (
          <>
            <div className="topbar-nav-group">
              <button className="icon-btn" onClick={onBack} title="Back">
                <ArrowLeft size={15} />
              </button>
              <button className="icon-btn" onClick={onForward} title="Forward">
                <ArrowRight size={15} />
              </button>
              <button className="icon-btn" onClick={onReload} title="Reload (Ctrl+R)">
                <RotateCw size={14} />
              </button>
              <button className="icon-btn" onClick={onHome} title={`Reset to ${meta.name} home`}>
                <Home size={14} />
              </button>
            </div>

            <div className="topbar-divider" />

            <div className="topbar-service">
              <PlatformIcon platform={activePlatform} size={15} colored />
              <span className="topbar-service-name">{meta.name}</span>
              {pageTitle && pageTitle !== meta.name && (
                <span className="topbar-page-title">{pageTitle}</span>
              )}
            </div>
          </>
        ) : (
          <span className="topbar-service-name">Relay</span>
        )}
      </div>

      <div className="topbar-right">
        <button className="topbar-switcher-btn" onClick={onOpenPalette} title="Quick Switcher (Ctrl+K)">
          <Search size={13} />
          <span>Switch app…</span>
          <kbd>Ctrl K</kbd>
        </button>

        {activePlatform && (
          <button
            className="icon-btn"
            onClick={onHibernate}
            title={`Sleep ${meta?.shortName} tab to free memory`}
          >
            <Power size={15} />
          </button>
        )}
      </div>
    </header>
  );
}
