import { ArrowLeft, ArrowRight, Home, LayoutGrid, Loader2, Play, Power, RotateCw, Search } from 'lucide-react';
import type { ServiceDescriptor } from '../types';
import { PlatformIcon } from './PlatformIcon';

interface Props {
  activeService: ServiceDescriptor | null;
  pageTitle?: string;
  hubSummary?: string;
  hasSleepingChats?: boolean;
  isPreloadingAll?: boolean;
  onPreloadAllChats?: () => void;
  onBack: () => void;
  onForward: () => void;
  onHome: () => void;
  onReload: () => void;
  onHibernate: () => void;
  onOpenPalette: () => void;
}

export function TopBar({
  activeService,
  pageTitle,
  hubSummary = 'All caught up',
  hasSleepingChats = false,
  isPreloadingAll = false,
  onPreloadAllChats,
  onBack,
  onForward,
  onHome,
  onReload,
  onHibernate,
  onOpenPalette,
}: Props) {

  return (
    <header className="topbar">
      <div className="topbar-left">
        {activeService ? (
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
              <button className="icon-btn" onClick={onHome} title={`Reset to ${activeService.name} home`}>
                <Home size={14} />
              </button>
            </div>

            <div className="topbar-divider" />

            <div className="topbar-service">
              <PlatformIcon platform={activeService.provider} size={15} colored />
              <span className="topbar-service-name">{activeService.name}</span>
              {pageTitle && pageTitle !== activeService.name && (
                <span className="topbar-page-title">{pageTitle}</span>
              )}
            </div>
          </>
        ) : (
          <div className="topbar-service">
            <LayoutGrid size={15} color="var(--accent)" />
            <span className="topbar-service-name">Chat Hub</span>
            <span className="topbar-page-title">{hubSummary}</span>
          </div>
        )}
      </div>

      <div className="topbar-right">
        {!activeService && hasSleepingChats && onPreloadAllChats && (
          <button
            className="icon-btn"
            onClick={onPreloadAllChats}
            disabled={isPreloadingAll}
            title="Load sleeping chat apps"
            aria-label="Load sleeping chat apps"
          >
            {isPreloadingAll ? <Loader2 size={14} className="hub-spin" /> : <Play size={14} />}
          </button>
        )}

        <button className="topbar-switcher-btn" onClick={onOpenPalette} title="Quick Switcher (Ctrl+K)">
          <Search size={13} />
          <span>Switch app…</span>
          <kbd>Ctrl K</kbd>
        </button>

        {activeService && (
          <button
            className="icon-btn"
            onClick={onHibernate}
            title={`Sleep ${activeService.shortName} tab to free memory`}
          >
            <Power size={15} />
          </button>
        )}
      </div>
    </header>
  );
}
