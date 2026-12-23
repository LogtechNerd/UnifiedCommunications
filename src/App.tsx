import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ExternalLink } from 'lucide-react';
import type {
  EmailAccount,
  EmailProvider,
  EnabledPlatforms,
  Platform,
  ServiceDescriptor,
  ServiceLoadStatus,
} from './types';
import {
  appendClientLog,
  hibernateService,
  isTauriRuntime,
  listenServiceStatus,
  listenServiceUnread,
  navigateService,
  preloadService,
  reloadService,
  removeService,
  resetServiceData,
  resetServiceHome,
  setOverlayOpen,
  showHub,
  switchService,
} from './bridge';
import {
  ALL_EMAIL_PROVIDERS,
  ALL_PLATFORMS,
  EMAIL_PROVIDER_META,
  PLATFORM_META,
  PlatformIcon,
} from './components/PlatformIcon';
import { SidebarRail } from './components/SidebarRail';
import { TopBar } from './components/TopBar';
import { HubView } from './components/HubView';
import { SettingsModal } from './components/SettingsModal';
import { CommandPalette } from './components/CommandPalette';
import { AddEmailModal } from './components/AddEmailModal';

const ENABLED_STORAGE_KEY = 'relay-enabled-platforms-v2';
const EMAIL_ACCOUNTS_STORAGE_KEY = 'relay-email-accounts-v1';
const ACTIVE_STORAGE_KEY = 'relay-active-platform-v2';
const START_ON_HUB_STORAGE_KEY = 'relay-start-on-hub-v1';
const AUTOLOAD_CHATS_STORAGE_KEY = 'relay-autoload-chats-v1';
const PRELOAD_STAGGER_MS = 350;

const DEFAULT_ENABLED: EnabledPlatforms = {
  whatsapp: true,
  telegram: true,
  teams: true,
  linkedin: true,
};

function loadBooleanPreference(key: string, defaultValue: boolean): boolean {
  try {
    const raw = localStorage.getItem(key);
    if (raw === null) return defaultValue;
    return raw === 'true';
  } catch {
    return defaultValue;
  }
}

function loadEnabledPlatforms(): EnabledPlatforms {
  try {
    const raw = localStorage.getItem(ENABLED_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_ENABLED };
    const parsed = JSON.parse(raw) as Partial<EnabledPlatforms>;
    return {
      whatsapp: parsed.whatsapp !== false,
      telegram: parsed.telegram !== false,
      teams: parsed.teams !== false,
      linkedin: parsed.linkedin !== false,
    };
  } catch {
    return { ...DEFAULT_ENABLED };
  }
}

function loadEmailAccounts(): EmailAccount[] {
  try {
    const raw = localStorage.getItem(EMAIL_ACCOUNTS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (item): item is EmailAccount =>
          item &&
          typeof item.id === 'string' &&
          typeof item.name === 'string' &&
          typeof item.provider === 'string' &&
          ALL_EMAIL_PROVIDERS.includes(item.provider as EmailProvider)
      )
      .map((item) => ({
        id: item.id,
        provider: item.provider,
        name: item.name,
        shortLabel: typeof item.shortLabel === 'string' ? item.shortLabel : '',
        enabled: item.enabled !== false,
      }));
  } catch {
    return [];
  }
}

function buildServices(
  enabledPlatforms: EnabledPlatforms,
  emailAccounts: EmailAccount[]
): ServiceDescriptor[] {
  const messaging: ServiceDescriptor[] = ALL_PLATFORMS.map((p) => {
    const meta = PLATFORM_META[p];
    return {
      id: p,
      kind: 'messaging',
      provider: p,
      name: meta.name,
      shortName: meta.shortName,
      color: meta.color,
      url: meta.url,
      description: meta.description,
      enabled: enabledPlatforms[p],
    };
  });

  const email: ServiceDescriptor[] = emailAccounts.map((acc) => {
    const meta = EMAIL_PROVIDER_META[acc.provider];
    return {
      id: acc.id,
      kind: 'email',
      provider: acc.provider,
      name: acc.name,
      shortName: acc.name,
      shortLabel: acc.shortLabel,
      color: meta.color,
      url: meta.url,
      description: meta.description,
      enabled: acc.enabled,
    };
  });

  return [...messaging, ...email];
}

function loadInitialServiceId(services: ServiceDescriptor[]): string | null {
  const saved = localStorage.getItem(ACTIVE_STORAGE_KEY);
  if (saved && services.some((s) => s.id === saved && s.enabled)) {
    return saved;
  }
  return services.find((s) => s.enabled)?.id ?? null;
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

function omitKey<T>(record: Record<string, T>, key: string): Record<string, T> {
  if (!(key in record)) return record;
  const copy = { ...record };
  delete copy[key];
  return copy;
}

export function App() {
  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    return localStorage.getItem('relay-theme') === 'dark' ? 'dark' : 'light';
  });

  const [startOnHub, setStartOnHub] = useState<boolean>(() =>
    loadBooleanPreference(START_ON_HUB_STORAGE_KEY, true)
  );
  const [autoLoadChats, setAutoLoadChats] = useState<boolean>(() =>
    loadBooleanPreference(AUTOLOAD_CHATS_STORAGE_KEY, true)
  );

  const [enabledPlatforms, setEnabledPlatforms] = useState<EnabledPlatforms>(loadEnabledPlatforms);
  const [emailAccounts, setEmailAccounts] = useState<EmailAccount[]>(loadEmailAccounts);

  const allServices = useMemo(
    () => buildServices(enabledPlatforms, emailAccounts),
    [enabledPlatforms, emailAccounts]
  );

  const visibleServices = useMemo(
    () => allServices.filter((s) => s.enabled),
    [allServices]
  );

  const visibleChatServices = useMemo(
    () => visibleServices.filter((s) => s.kind === 'messaging'),
    [visibleServices]
  );

  const [activeServiceId, setActiveServiceId] = useState<string | null>(() => {
    if (loadBooleanPreference(START_ON_HUB_STORAGE_KEY, true)) {
      return null;
    }
    return loadInitialServiceId(buildServices(loadEnabledPlatforms(), loadEmailAccounts()));
  });
  const [loadedServices, setLoadedServices] = useState<string[]>([]);
  const [unreadByService, setUnreadByService] = useState<Record<string, number>>({});
  const [unreadIndicatorByService, setUnreadIndicatorByService] = useState<Record<string, boolean>>({});
  const [serviceStatusById, setServiceStatusById] = useState<Record<string, ServiceLoadStatus>>({});
  const [lastActivityByService, setLastActivityByService] = useState<Record<string, number>>({});
  const [titlesByService, setTitlesByService] = useState<Record<string, string>>({});
  const [isPreloadingAll, setIsPreloadingAll] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [showPalette, setShowPalette] = useState(false);
  const [showAddEmail, setShowAddEmail] = useState(false);
  const [webviewError, setWebviewError] = useState<string | null>(null);

  const unreadRef = useRef<Record<string, number>>({});
  const indicatorRef = useRef<Record<string, boolean>>({});
  const loadedServicesRef = useRef<string[]>([]);

  useEffect(() => {
    loadedServicesRef.current = loadedServices;
  }, [loadedServices]);

  const inTauri = isTauriRuntime();
  const activeService = useMemo(
    () => allServices.find((s) => s.id === activeServiceId) ?? null,
    [allServices, activeServiceId]
  );

  const totalChatUnread = useMemo(
    () => visibleChatServices.reduce((sum, s) => sum + (unreadByService[s.id] || 0), 0),
    [visibleChatServices, unreadByService]
  );

  const unreadChatAppCount = useMemo(
    () => visibleChatServices.filter((s) => (unreadByService[s.id] || 0) > 0).length,
    [visibleChatServices, unreadByService]
  );

  const hasChatIndicator = useMemo(
    () =>
      visibleChatServices.some(
        (s) => (unreadByService[s.id] || 0) === 0 && unreadIndicatorByService[s.id] === true
      ),
    [visibleChatServices, unreadByService, unreadIndicatorByService]
  );

  const hasSleepingChats = useMemo(
    () =>
      inTauri &&
      visibleChatServices.some(
        (s) => !loadedServices.includes(s.id) && serviceStatusById[s.id] !== 'loading'
      ),
    [inTauri, visibleChatServices, loadedServices, serviceStatusById]
  );

  const hubSummary = useMemo(() => {
    if (visibleChatServices.length === 0) return 'No chat apps enabled';
    if (totalChatUnread > 0) {
      return `${totalChatUnread} unread across ${unreadChatAppCount} chat ${unreadChatAppCount === 1 ? 'app' : 'apps'}`;
    }
    if (hasChatIndicator) return 'New chat activity';
    if (visibleChatServices.some((s) => serviceStatusById[s.id] === 'loading')) {
      return 'Syncing chat apps…';
    }
    if (visibleChatServices.some((s) => serviceStatusById[s.id] === 'auth_required')) {
      return 'Sign in required';
    }
    if (!visibleChatServices.some((s) => loadedServices.includes(s.id))) {
      return 'Chat apps are sleeping';
    }
    return 'All caught up';
  }, [
    visibleChatServices,
    totalChatUnread,
    unreadChatAppCount,
    hasChatIndicator,
    serviceStatusById,
    loadedServices,
  ]);

  // Sync theme
  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    localStorage.setItem('relay-theme', theme);
  }, [theme]);

  // Persist Hub preferences
  useEffect(() => {
    localStorage.setItem(START_ON_HUB_STORAGE_KEY, String(startOnHub));
  }, [startOnHub]);

  useEffect(() => {
    localStorage.setItem(AUTOLOAD_CHATS_STORAGE_KEY, String(autoLoadChats));
  }, [autoLoadChats]);

  // Persist enabled platforms
  useEffect(() => {
    localStorage.setItem(ENABLED_STORAGE_KEY, JSON.stringify(enabledPlatforms));
  }, [enabledPlatforms]);

  // Persist email accounts
  useEffect(() => {
    localStorage.setItem(EMAIL_ACCOUNTS_STORAGE_KEY, JSON.stringify(emailAccounts));
  }, [emailAccounts]);

  // Hide native child webviews whenever a modal overlay is open so HTML modals render cleanly above
  useEffect(() => {
    void setOverlayOpen(showSettings || showPalette || showAddEmail);
  }, [showSettings, showPalette, showAddEmail]);

  // Listen for live unread badge updates from child webview document titles
  useEffect(() => {
    let unlisten: (() => void) | undefined;
    void listenServiceUnread(({ service, count, hasIndicator, title }) => {
      const prevCount = unreadRef.current[service] ?? 0;
      const prevIndicator = indicatorRef.current[service] === true;
      unreadRef.current[service] = count;
      indicatorRef.current[service] = hasIndicator;

      setUnreadByService((prev) => (prev[service] === count ? prev : { ...prev, [service]: count }));
      setUnreadIndicatorByService((prev) =>
        prev[service] === hasIndicator ? prev : { ...prev, [service]: hasIndicator }
      );
      setTitlesByService((prev) => (prev[service] === title ? prev : { ...prev, [service]: title }));

      if (count > prevCount || (!prevIndicator && hasIndicator)) {
        const now = Date.now();
        setLastActivityByService((prev) => ({ ...prev, [service]: now }));
      }
    }).then((fn) => {
      unlisten = fn;
    });
    return () => unlisten?.();
  }, []);

  // Listen for child webview page load / auth redirect status updates
  useEffect(() => {
    let unlisten: (() => void) | undefined;
    void listenServiceStatus(({ service, status }) => {
      setServiceStatusById((prev) => (prev[service] === status ? prev : { ...prev, [service]: status }));
    }).then((fn) => {
      unlisten = fn;
    });
    return () => unlisten?.();
  }, []);

  // Capture frontend errors into relay.log
  useEffect(() => {
    const onError = (e: ErrorEvent) => {
      void appendClientLog('ERROR', `window.error: ${e.message}`);
    };
    const onRejection = (e: PromiseRejectionEvent) => {
      void appendClientLog('ERROR', `unhandledrejection: ${String(e.reason)}`);
    };
    window.addEventListener('error', onError);
    window.addEventListener('unhandledrejection', onRejection);
    return () => {
      window.removeEventListener('error', onError);
      window.removeEventListener('unhandledrejection', onRejection);
    };
  }, []);

  // Prevent accidental file drops on the shell chrome (sidebar/top bar) from navigating to file://
  useEffect(() => {
    const onDragOver = (e: DragEvent) => {
      e.preventDefault();
      if (e.dataTransfer) {
        e.dataTransfer.dropEffect = 'none';
      }
    };
    const onDrop = (e: DragEvent) => {
      e.preventDefault();
    };
    window.addEventListener('dragover', onDragOver);
    window.addEventListener('drop', onDrop);
    return () => {
      window.removeEventListener('dragover', onDragOver);
      window.removeEventListener('drop', onDrop);
    };
  }, []);

  const clearServiceTracking = useCallback((serviceId: string, resetTitle = false) => {
    unreadRef.current[serviceId] = 0;
    indicatorRef.current[serviceId] = false;
    setUnreadByService((prev) => ({ ...prev, [serviceId]: 0 }));
    setUnreadIndicatorByService((prev) => ({ ...prev, [serviceId]: false }));
    setServiceStatusById((prev) => ({ ...prev, [serviceId]: 'idle' }));
    setLastActivityByService((prev) => omitKey(prev, serviceId));
    if (resetTitle) {
      setTitlesByService((prev) => omitKey(prev, serviceId));
    }
  }, []);

  const handleSelectHub = useCallback(async () => {
    setWebviewError(null);
    setActiveServiceId(null);
    try {
      await showHub();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      void appendClientLog('ERROR', `showHub failed: ${msg}`);
    }
  }, []);

  const handleSelectService = useCallback(
    async (serviceId: string, urlOverride?: string) => {
      setWebviewError(null);
      setActiveServiceId(serviceId);
      localStorage.setItem(ACTIVE_STORAGE_KEY, serviceId);
      const targetUrl = urlOverride ?? allServices.find((s) => s.id === serviceId)?.url;
      setServiceStatusById((prev) => {
        const cur = prev[serviceId];
        if (cur === 'ready' || cur === 'auth_required') return prev;
        return { ...prev, [serviceId]: 'loading' };
      });
      try {
        const loaded = await switchService(serviceId, targetUrl);
        setLoadedServices(loaded);
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : String(err);
        void appendClientLog('ERROR', `switchService(${serviceId}) failed: ${msg}`);
        setServiceStatusById((prev) => ({ ...prev, [serviceId]: 'idle' }));
        setWebviewError(msg);
      }
    },
    [allServices]
  );

  const handlePreloadService = useCallback(
    async (serviceId: string, urlOverride?: string) => {
      if (!inTauri) return;
      const targetUrl = urlOverride ?? allServices.find((s) => s.id === serviceId)?.url;
      setServiceStatusById((prev) => {
        const cur = prev[serviceId];
        if (cur === 'ready' || cur === 'auth_required') return prev;
        return { ...prev, [serviceId]: 'loading' };
      });
      try {
        const loaded = await preloadService(serviceId, targetUrl);
        setLoadedServices(loaded);
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : String(err);
        void appendClientLog('ERROR', `preloadService(${serviceId}) failed: ${msg}`);
        setServiceStatusById((prev) => ({ ...prev, [serviceId]: 'idle' }));
      }
    },
    [allServices, inTauri]
  );

  const handlePreloadAllChats = useCallback(async () => {
    if (!inTauri || isPreloadingAll) return;
    const toLoad = visibleChatServices.filter((s) => !loadedServicesRef.current.includes(s.id));
    if (toLoad.length === 0) return;

    setIsPreloadingAll(true);
    try {
      for (let i = 0; i < toLoad.length; i += 1) {
        const svc = toLoad[i];
        await handlePreloadService(svc.id, svc.url);
        if (i < toLoad.length - 1) {
          await delay(PRELOAD_STAGGER_MS);
        }
      }
    } finally {
      setIsPreloadingAll(false);
    }
  }, [inTauri, isPreloadingAll, visibleChatServices, handlePreloadService]);

  const handleReloadService = useCallback(async (serviceId: string) => {
    setServiceStatusById((prev) => ({ ...prev, [serviceId]: 'loading' }));
    try {
      await reloadService(serviceId);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      void appendClientLog('ERROR', `reloadService(${serviceId}) failed: ${msg}`);
      setServiceStatusById((prev) => ({ ...prev, [serviceId]: 'idle' }));
    }
  }, []);

  // Launch initial view (Hub or last active service) and optionally preload enabled chat apps
  useEffect(() => {
    let cancelled = false;
    const initialActiveId = activeServiceId;

    if (initialActiveId) {
      void handleSelectService(initialActiveId);
    } else {
      void showHub();
    }

    if (autoLoadChats && inTauri) {
      const chatTargets = visibleChatServices.filter((s) => s.id !== initialActiveId);
      if (chatTargets.length > 0) {
        void (async () => {
          setIsPreloadingAll(true);
          try {
            // Brief initial pause so the Hub/active shell paints before spawning background webviews
            await delay(150);
            for (let i = 0; i < chatTargets.length; i += 1) {
              if (cancelled) break;
              const svc = chatTargets[i];
              await handlePreloadService(svc.id, svc.url);
              if (i < chatTargets.length - 1 && !cancelled) {
                await delay(PRELOAD_STAGGER_MS);
              }
            }
          } finally {
            if (!cancelled) {
              setIsPreloadingAll(false);
            }
          }
        })();
      }
    }

    return () => {
      cancelled = true;
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Global keyboard shortcuts: Ctrl+0 (Hub), Ctrl+K, Ctrl+1..9, Ctrl+R
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey)) return;
      const key = e.key.toLowerCase();
      if (key === 'k') {
        e.preventDefault();
        setShowPalette((prev) => !prev);
      } else if (key === '0') {
        e.preventDefault();
        void handleSelectHub();
      } else if (key === 'r' && activeServiceId) {
        e.preventDefault();
        void handleReloadService(activeServiceId);
      } else if (/^[1-9]$/.test(key)) {
        const idx = Number(key) - 1;
        const target = visibleServices[idx];
        if (target) {
          e.preventDefault();
          void handleSelectService(target.id);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeServiceId, visibleServices, handleSelectHub, handleSelectService, handleReloadService]);

  const handleTogglePlatform = async (platform: Platform) => {
    const nextEnabled = !enabledPlatforms[platform];
    const nextMap: EnabledPlatforms = { ...enabledPlatforms, [platform]: nextEnabled };
    setEnabledPlatforms(nextMap);

    if (!nextEnabled) {
      const loaded = await hibernateService(platform);
      setLoadedServices(loaded);
      clearServiceTracking(platform);
      if (activeServiceId === platform) {
        const nextServices = buildServices(nextMap, emailAccounts);
        const fallback = nextServices.find((s) => s.enabled) ?? null;
        if (fallback) {
          void handleSelectService(fallback.id, fallback.url);
        } else {
          void handleSelectHub();
        }
      }
    } else if (autoLoadChats && inTauri) {
      void handlePreloadService(platform, PLATFORM_META[platform].url);
    }
  };

  const handleAddEmailAccount = (provider: EmailProvider, name: string, shortLabel: string) => {
    const slug = provider.replace(/_/g, '-');
    const id = `email-${slug}-${Date.now().toString(36)}`;
    const newAccount: EmailAccount = {
      id,
      provider,
      name,
      shortLabel,
      enabled: true,
    };
    setEmailAccounts((prev) => [...prev, newAccount]);
    void handleSelectService(id, EMAIL_PROVIDER_META[provider].url);
  };

  const handleUpdateEmailAccount = (
    accountId: string,
    updates: { name: string; shortLabel: string }
  ) => {
    setEmailAccounts((prev) =>
      prev.map((a) =>
        a.id === accountId
          ? {
              ...a,
              name: updates.name.trim() || EMAIL_PROVIDER_META[a.provider].defaultAccountName,
              shortLabel: updates.shortLabel.trim().slice(0, 5),
            }
          : a
      )
    );
  };

  const handleToggleEmailAccount = async (accountId: string) => {
    const target = emailAccounts.find((a) => a.id === accountId);
    if (!target) return;
    const nextEnabled = !target.enabled;
    const nextAccounts = emailAccounts.map((a) =>
      a.id === accountId ? { ...a, enabled: nextEnabled } : a
    );
    setEmailAccounts(nextAccounts);

    if (!nextEnabled) {
      const loaded = await hibernateService(accountId);
      setLoadedServices(loaded);
      clearServiceTracking(accountId);
      if (activeServiceId === accountId) {
        const nextServices = buildServices(enabledPlatforms, nextAccounts);
        const fallback = nextServices.find((s) => s.enabled) ?? null;
        if (fallback) {
          void handleSelectService(fallback.id, fallback.url);
        } else {
          void handleSelectHub();
        }
      }
    }
  };

  const handleRemoveEmailAccount = async (accountId: string) => {
    const nextAccounts = emailAccounts.filter((a) => a.id !== accountId);
    setEmailAccounts(nextAccounts);

    const loaded = await removeService(accountId);
    setLoadedServices(loaded);
    clearServiceTracking(accountId, true);

    if (activeServiceId === accountId) {
      const nextServices = buildServices(enabledPlatforms, nextAccounts);
      const fallback = nextServices.find((s) => s.enabled) ?? null;
      if (fallback) {
        void handleSelectService(fallback.id, fallback.url);
      } else {
        void handleSelectHub();
      }
    }
  };

  const handleHibernate = async (serviceId: string) => {
    const loaded = await hibernateService(serviceId);
    setLoadedServices(loaded);
    clearServiceTracking(serviceId);
    if (activeServiceId === serviceId) {
      setActiveServiceId(null);
      void showHub();
    }
  };

  const handleResetServiceData = async (serviceId: string) => {
    const loaded = await resetServiceData(serviceId);
    setLoadedServices(loaded);
    clearServiceTracking(serviceId, true);
    if (activeServiceId === serviceId) {
      const target = allServices.find((s) => s.id === serviceId);
      if (target) {
        void handleSelectService(target.id, target.url);
      }
    }
  };

  return (
    <div className="app-shell">
      <SidebarRail
        activeServiceId={activeServiceId}
        visibleServices={visibleServices}
        loadedServices={loadedServices}
        unreadByService={unreadByService}
        unreadIndicatorByService={unreadIndicatorByService}
        totalChatUnread={totalChatUnread}
        hasChatIndicator={hasChatIndicator}
        theme={theme}
        onSelectHub={() => void handleSelectHub()}
        onSelectService={(id) => void handleSelectService(id)}
        onOpenAddEmail={() => setShowAddEmail(true)}
        onToggleTheme={() => setTheme((t) => (t === 'light' ? 'dark' : 'light'))}
        onOpenSettings={() => setShowSettings(true)}
        onOpenPalette={() => setShowPalette(true)}
      />

      <div className="main-area">
        <TopBar
          activeService={activeService}
          pageTitle={activeServiceId ? titlesByService[activeServiceId] : undefined}
          hubSummary={hubSummary}
          hasSleepingChats={hasSleepingChats}
          isPreloadingAll={isPreloadingAll}
          onPreloadAllChats={() => void handlePreloadAllChats()}
          onBack={() => activeServiceId && void navigateService(activeServiceId, 'back')}
          onForward={() => activeServiceId && void navigateService(activeServiceId, 'forward')}
          onHome={() => activeService && void resetServiceHome(activeService.id, activeService.url)}
          onReload={() => activeServiceId && void handleReloadService(activeServiceId)}
          onHibernate={() => activeServiceId && void handleHibernate(activeServiceId)}
          onOpenPalette={() => setShowPalette(true)}
        />

        <main className="viewport-canvas">
          {webviewError ? (
            <div className="empty-state">
              <h3>Could not load {activeService?.name}</h3>
              <p>{webviewError}</p>
              {activeService && (
                <button
                  className="btn-primary"
                  style={{ marginTop: 14 }}
                  onClick={() => void handleSelectService(activeService.id, activeService.url)}
                >
                  Try Again
                </button>
              )}
            </div>
          ) : !activeService ? (
            <HubView
              chatServices={visibleChatServices}
              visibleServices={visibleServices}
              loadedServices={loadedServices}
              unreadByService={unreadByService}
              unreadIndicatorByService={unreadIndicatorByService}
              serviceStatusById={serviceStatusById}
              lastActivityByService={lastActivityByService}
              inTauri={inTauri}
              isPreloadingAll={isPreloadingAll}
              onSelectService={(id) => void handleSelectService(id)}
              onPreloadService={(id, url) => void handlePreloadService(id, url)}
              onPreloadAllChats={() => void handlePreloadAllChats()}
              onReloadService={(id) => void handleReloadService(id)}
              onHibernateService={(id) => void handleHibernate(id)}
              onOpenSettings={() => setShowSettings(true)}
            />
          ) : !inTauri ? (
            <div className="empty-state">
              <PlatformIcon platform={activeService.provider} size={42} colored />
              <h3>{activeService.name}</h3>
              <p>
                In the Relay desktop app, <strong>{activeService.url}</strong> loads natively right here
                with its own isolated, persistent session.
              </p>
              <a
                href={activeService.url}
                target="_blank"
                rel="noreferrer"
                className="btn-primary"
                style={{ marginTop: 16, textDecoration: 'none' }}
              >
                Open {activeService.name} <ExternalLink size={14} />
              </a>
            </div>
          ) : (
            <div className="empty-state">
              <PlatformIcon platform={activeService.provider} size={36} colored />
              <h3>Loading {activeService.name}…</h3>
              <p>Your session is persisted locally in an isolated profile for instant sign-in next time.</p>
            </div>
          )}
        </main>
      </div>

      {showSettings && (
        <SettingsModal
          enabledPlatforms={enabledPlatforms}
          emailAccounts={emailAccounts}
          loadedServices={loadedServices}
          startOnHub={startOnHub}
          autoLoadChats={autoLoadChats}
          onToggleStartOnHub={() => setStartOnHub((v) => !v)}
          onToggleAutoLoadChats={() => setAutoLoadChats((v) => !v)}
          onTogglePlatform={(p) => void handleTogglePlatform(p)}
          onToggleEmailAccount={(id) => void handleToggleEmailAccount(id)}
          onUpdateEmailAccount={handleUpdateEmailAccount}
          onRemoveEmailAccount={(id) => void handleRemoveEmailAccount(id)}
          onOpenAddEmail={() => setShowAddEmail(true)}
          onReloadService={(id) => void handleReloadService(id)}
          onHibernateService={(id) => void handleHibernate(id)}
          onResetServiceData={(id) => void handleResetServiceData(id)}
          onClose={() => setShowSettings(false)}
        />
      )}

      {showAddEmail && (
        <AddEmailModal
          onAdd={handleAddEmailAccount}
          onClose={() => setShowAddEmail(false)}
        />
      )}

      {showPalette && (
        <CommandPalette
          visibleServices={visibleServices}
          activeService={activeService}
          unreadByService={unreadByService}
          totalChatUnread={totalChatUnread}
          hasChatIndicator={hasChatIndicator}
          theme={theme}
          onSelectHub={() => void handleSelectHub()}
          onSelectService={(id) => void handleSelectService(id)}
          onOpenAddEmail={() => setShowAddEmail(true)}
          onReloadActive={() => activeServiceId && void handleReloadService(activeServiceId)}
          onOpenSettings={() => setShowSettings(true)}
          onToggleTheme={() => setTheme((t) => (t === 'light' ? 'dark' : 'light'))}
          onClose={() => setShowPalette(false)}
        />
      )}
    </div>
  );
}

export default App;
