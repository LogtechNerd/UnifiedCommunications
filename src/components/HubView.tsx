import { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  Loader2,
  MessageSquare,
  Moon,
  Play,
  Power,
  RotateCw,
  Settings,
} from 'lucide-react';
import type { ServiceDescriptor, ServiceLoadStatus } from '../types';
import { PlatformIcon } from './PlatformIcon';

interface Props {
  chatServices: ServiceDescriptor[];
  visibleServices: ServiceDescriptor[];
  loadedServices: string[];
  unreadByService: Record<string, number>;
  unreadIndicatorByService: Record<string, boolean>;
  serviceStatusById: Record<string, ServiceLoadStatus>;
  lastActivityByService: Record<string, number>;
  inTauri: boolean;
  isPreloadingAll: boolean;
  onSelectService: (serviceId: string) => void;
  onPreloadService: (serviceId: string, url?: string) => void;
  onPreloadAllChats: () => void;
  onReloadService: (serviceId: string) => void;
  onHibernateService: (serviceId: string) => void;
  onOpenSettings: () => void;
}

function formatRelativeTime(timestamp: number | undefined, now: number): string | null {
  if (!timestamp) return null;
  const diffSec = Math.max(0, Math.floor((now - timestamp) / 1000));
  if (diffSec < 45) return 'Just now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDay = Math.floor(diffHr / 24);
  return `${diffDay}d ago`;
}

function formatList(names: string[]): string {
  if (names.length === 0) return '';
  if (names.length === 1) return names[0];
  if (names.length === 2) return `${names[0]} and ${names[1]}`;
  return `${names.slice(0, -1).join(', ')}, and ${names[names.length - 1]}`;
}

export function HubView({
  chatServices,
  visibleServices,
  loadedServices,
  unreadByService,
  unreadIndicatorByService,
  serviceStatusById,
  lastActivityByService,
  inTauri,
  isPreloadingAll,
  onSelectService,
  onPreloadService,
  onPreloadAllChats,
  onReloadService,
  onHibernateService,
  onOpenSettings,
}: Props) {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(id);
  }, []);

  const shortcutIndexById = useMemo(() => {
    const map = new Map<string, number>();
    visibleServices.forEach((s, idx) => map.set(s.id, idx));
    return map;
  }, [visibleServices]);

  const defaultOrderById = useMemo(() => {
    const map = new Map<string, number>();
    chatServices.forEach((s, idx) => map.set(s.id, idx));
    return map;
  }, [chatServices]);

  const sortedChats = useMemo(() => {
    return [...chatServices].sort((a, b) => {
      const aUnread = unreadByService[a.id] || 0;
      const bUnread = unreadByService[b.id] || 0;
      const aInd = unreadIndicatorByService[a.id] === true;
      const bInd = unreadIndicatorByService[b.id] === true;
      const aStatus = serviceStatusById[a.id] ?? 'idle';
      const bStatus = serviceStatusById[b.id] ?? 'idle';

      const rank = (unread: number, hasInd: boolean, status: ServiceLoadStatus) => {
        if (unread > 0) return 0;
        if (hasInd) return 1;
        if (status === 'auth_required') return 2;
        return 3;
      };

      const rA = rank(aUnread, aInd, aStatus);
      const rB = rank(bUnread, bInd, bStatus);
      if (rA !== rB) return rA - rB;

      if (rA === 0 && bUnread !== aUnread) {
        return bUnread - aUnread;
      }

      if (rA === 0 || rA === 1) {
        const aTime = lastActivityByService[a.id] || 0;
        const bTime = lastActivityByService[b.id] || 0;
        if (bTime !== aTime) return bTime - aTime;
      }

      return (defaultOrderById.get(a.id) ?? 0) - (defaultOrderById.get(b.id) ?? 0);
    });
  }, [
    chatServices,
    unreadByService,
    unreadIndicatorByService,
    serviceStatusById,
    lastActivityByService,
    defaultOrderById,
  ]);

  const totalUnread = chatServices.reduce((sum, s) => sum + (unreadByService[s.id] || 0), 0);
  const unreadApps = sortedChats.filter((s) => (unreadByService[s.id] || 0) > 0);
  const indicatorApps = sortedChats.filter(
    (s) => (unreadByService[s.id] || 0) === 0 && unreadIndicatorByService[s.id] === true
  );
  const authApps = sortedChats.filter((s) => serviceStatusById[s.id] === 'auth_required');
  const loadingApps = sortedChats.filter((s) => serviceStatusById[s.id] === 'loading');
  const sleepingApps = chatServices.filter(
    (s) => !loadedServices.includes(s.id) && serviceStatusById[s.id] !== 'loading'
  );
  const anyLoaded = chatServices.some((s) => loadedServices.includes(s.id));

  const topActionableApp = unreadApps[0] ?? indicatorApps[0] ?? null;

  let summaryHeadline = 'All caught up';
  let summaryDetail = 'No unread messages across your chat apps.';

  if (totalUnread > 0) {
    const noun = totalUnread === 1 ? 'unread message' : 'unread messages';
    summaryHeadline = `${totalUnread} ${noun}`;
    const activeNames = [...unreadApps, ...indicatorApps].map((s) => s.shortName);
    summaryDetail = `Across ${formatList(activeNames)}`;
  } else if (indicatorApps.length > 0) {
    summaryHeadline = 'New chat activity';
    summaryDetail = `New activity in ${formatList(indicatorApps.map((s) => s.shortName))}`;
  } else if (loadingApps.length > 0) {
    summaryHeadline = 'Syncing your chat apps…';
    summaryDetail = 'Loading enabled messaging tabs in the background.';
  } else if (authApps.length > 0) {
    summaryHeadline = 'Sign in to check all chats';
    summaryDetail = `Sign-in required for ${formatList(authApps.map((s) => s.shortName))}.`;
  } else if (!anyLoaded && chatServices.length > 0) {
    summaryHeadline = 'Chat apps are sleeping';
    summaryDetail = 'Load them in the background or open any app below.';
  }

  if (chatServices.length === 0) {
    return (
      <div className="hub-container">
        <div className="empty-state">
          <MessageSquare size={36} strokeWidth={1.5} color="var(--text-tertiary)" />
          <h3>No chat apps enabled</h3>
          <p>
            All messaging platforms are currently hidden. Enable WhatsApp, Telegram, Teams, or LinkedIn in Options to see them in the Chat Hub.
          </p>
          <button className="btn-primary" style={{ marginTop: 16 }} onClick={onOpenSettings}>
            <Settings size={15} /> Open Options
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="hub-container">
      <div className="hub-inner">
        <header className="hub-header">
          <div className="hub-header-text">
            <h1 className="hub-title">Chat Hub</h1>
            <p className="hub-subtitle">
              <strong className={totalUnread > 0 || indicatorApps.length > 0 ? 'hub-subtitle-highlight' : ''}>
                {summaryHeadline}
              </strong>
              <span className="hub-subtitle-sep">·</span>
              <span>{summaryDetail}</span>
            </p>
          </div>

          <div className="hub-actions">
            {topActionableApp && (
              <button
                type="button"
                className="btn-primary"
                onClick={() => onSelectService(topActionableApp.id)}
              >
                Open {topActionableApp.shortName}
                <ArrowRight size={15} />
              </button>
            )}
            {inTauri && sleepingApps.length > 0 && (
              <button
                type="button"
                className="btn-secondary"
                onClick={onPreloadAllChats}
                disabled={isPreloadingAll}
              >
                {isPreloadingAll ? (
                  <Loader2 size={14} className="hub-spin" />
                ) : (
                  <Play size={14} />
                )}
                {anyLoaded ? 'Load Sleeping' : 'Load Chat Apps'}
              </button>
            )}
          </div>
        </header>

        <div className="hub-grid">
          {sortedChats.map((service) => {
            const isLoaded = loadedServices.includes(service.id);
            const unread = unreadByService[service.id] || 0;
            const hasIndicator = unreadIndicatorByService[service.id] === true;
            const status = serviceStatusById[service.id] ?? 'idle';
            const shortcutIdx = shortcutIndexById.get(service.id);
            const relTime = formatRelativeTime(lastActivityByService[service.id], now);

            let cardStateClass = '';
            if (unread > 0 || hasIndicator) cardStateClass = 'hub-card-unread';
            else if (status === 'auth_required') cardStateClass = 'hub-card-auth';

            let statusText: string;
            let badge: React.ReactNode;

            if (unread > 0) {
              statusText = relTime ? `New activity ${relTime}` : 'Unread messages waiting';
              badge = (
                <span className="hub-badge hub-badge-unread">
                  {unread > 99 ? '99+' : unread} unread
                </span>
              );
            } else if (hasIndicator) {
              statusText = relTime ? `Activity ${relTime}` : 'Unread activity detected';
              badge = <span className="hub-badge hub-badge-unread">New activity</span>;
            } else if (status === 'auth_required') {
              statusText = 'Sign in required to check unread messages';
              badge = (
                <span className="hub-badge hub-badge-auth">
                  <AlertCircle size={12} />
                  Sign in
                </span>
              );
            } else if (status === 'loading') {
              statusText = 'Starting background session…';
              badge = (
                <span className="hub-badge hub-badge-loading">
                  <Loader2 size={12} className="hub-spin" />
                  Connecting…
                </span>
              );
            } else if (!isLoaded) {
              statusText = 'Not running — click to open';
              badge = (
                <span className="hub-badge hub-badge-idle">
                  <Moon size={12} />
                  Sleeping
                </span>
              );
            } else {
              statusText = 'Running in background · No unread messages';
              badge = (
                <span className="hub-badge hub-badge-ready">
                  <CheckCircle2 size={12} />
                  Caught up
                </span>
              );
            }

            return (
              <article key={service.id} className={`hub-card ${cardStateClass}`}>
                <button
                  type="button"
                  className="hub-card-main"
                  onClick={() => onSelectService(service.id)}
                  aria-label={`Open ${service.name}`}
                >
                  <div className="hub-card-top">
                    <div className="hub-card-identity">
                      <div
                        className="hub-card-icon"
                        style={{
                          backgroundColor: `${service.color}1a`,
                          borderColor: `${service.color}30`,
                        }}
                      >
                        <PlatformIcon platform={service.provider} size={22} colored />
                      </div>
                      <div className="hub-card-titles">
                        <span className="hub-card-name">{service.name}</span>
                        <span className="hub-card-meta">{statusText}</span>
                      </div>
                    </div>
                    {badge}
                  </div>
                </button>

                <div className="hub-card-footer">
                  <button
                    type="button"
                    className="hub-card-open-hint"
                    onClick={() => onSelectService(service.id)}
                  >
                    {shortcutIdx !== undefined && shortcutIdx < 9 && (
                      <span className="kbd-hint">Ctrl+{shortcutIdx + 1}</span>
                    )}
                    <span className="hub-open-label">
                      Open <ArrowRight size={13} />
                    </span>
                  </button>

                  <div className="hub-card-actions">
                    {isLoaded ? (
                      <>
                        <button
                          type="button"
                          className="icon-btn"
                          onClick={() => onReloadService(service.id)}
                          title={`Reload ${service.shortName}`}
                          aria-label={`Reload ${service.name}`}
                        >
                          <RotateCw size={14} />
                        </button>
                        <button
                          type="button"
                          className="icon-btn"
                          onClick={() => onHibernateService(service.id)}
                          title={`Sleep ${service.shortName} tab to free memory`}
                          aria-label={`Sleep ${service.name}`}
                        >
                          <Power size={14} />
                        </button>
                      </>
                    ) : (
                      inTauri &&
                      status !== 'loading' && (
                        <button
                          type="button"
                          className="icon-btn"
                          onClick={() => onPreloadService(service.id, service.url)}
                          title={`Load ${service.shortName} in background`}
                          aria-label={`Load ${service.name} in background`}
                        >
                          <Play size={14} />
                        </button>
                      )
                    )}
                  </div>
                </div>
              </article>
            );
          })}
        </div>

        <p className="hub-footnote">
          Email accounts stay on demand and are not included in the Chat Hub.
        </p>

        {!inTauri && (
          <div className="callout hub-preview-callout">
            In the Relay desktop app, enabled chat apps auto-load in the background and push live unread counts and sign-in status here.
          </div>
        )}
      </div>
    </div>
  );
}
