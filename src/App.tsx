import { useCallback, useEffect, useMemo, useState } from 'react';
import { ExternalLink, Layers, MailPlus, Settings } from 'lucide-react';
import type { EmailAccount, EmailProvider, EnabledPlatforms, Platform, ServiceDescriptor } from './types';
import {
  appendClientLog,
  hibernateService,
  isTauriRuntime,
  listenServiceUnread,
  navigateService,
  reloadService,
  removeService,
  resetServiceData,
  resetServiceHome,
  setOverlayOpen,
  switchService,
} from './bridge';
import { ALL_EMAIL_PROVIDERS, ALL_PLATFORMS, EMAIL_PROVIDER_META, PLATFORM_META, PlatformIcon } from './components/PlatformIcon';
import { SidebarRail } from './components/SidebarRail';
import { TopBar } from './components/TopBar';
import { SettingsModal } from './components/SettingsModal';
import { CommandPalette } from './components/CommandPalette';
import { AddEmailModal } from './components/AddEmailModal';

const ENABLED_STORAGE_KEY = 'relay-enabled-platforms-v2';
const EMAIL_ACCOUNTS_STORAGE_KEY = 'relay-email-accounts-v1';
const ACTIVE_STORAGE_KEY = 'relay-active-platform-v2';

const DEFAULT_ENABLED: EnabledPlatforms = {
  whatsapp: true,
  telegram: true,
  teams: true,
  linkedin: true,
};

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
    return parsed.filter(
      (item): item is EmailAccount =>
        item &&
        typeof item.id === 'string' &&
        typeof item.name === 'string' &&
        typeof item.provider === 'string' &&
        ALL_EMAIL_PROVIDERS.includes(item.provider as EmailProvider)
    ).map((item) => ({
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

export function App() {
  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    return localStorage.getItem('relay-theme') === 'dark' ? 'dark' : 'light';
  });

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

  const [activeServiceId, setActiveServiceId] = useState<string | null>(() =>
    loadInitialServiceId(buildServices(loadEnabledPlatforms(), loadEmailAccounts()))
  );
  const [loadedServices, setLoadedServices] = useState<string[]>([]);
  const [unreadByService, setUnreadByService] = useState<Record<string, number>>({});
  const [titlesByService, setTitlesByService] = useState<Record<string, string>>({});
  const [showSettings, setShowSettings] = useState(false);
  const [showPalette, setShowPalette] = useState(false);
  const [showAddEmail, setShowAddEmail] = useState(false);
  const [webviewError, setWebviewError] = useState<string | null>(null);

  const inTauri = isTauriRuntime();
  const activeService = useMemo(
    () => allServices.find((s) => s.id === activeServiceId) ?? null,
    [allServices, activeServiceId]
  );

  // Sync theme
  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    localStorage.setItem('relay-theme', theme);
  }, [theme]);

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
    void listenServiceUnread(({ service, count, title }) => {
      setUnreadByService((prev) => (prev[service] === count ? prev : { ...prev, [service]: count }));
      setTitlesByService((prev) => (prev[service] === title ? prev : { ...prev, [service]: title }));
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

  const handleSelectService = useCallback(
    async (serviceId: string, urlOverride?: string) => {
      setWebviewError(null);
      setActiveServiceId(serviceId);
      localStorage.setItem(ACTIVE_STORAGE_KEY, serviceId);
      const targetUrl = urlOverride ?? allServices.find((s) => s.id === serviceId)?.url;
      try {
        const loaded = await switchService(serviceId, targetUrl);
        setLoadedServices(loaded);
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : String(err);
        void appendClientLog('ERROR', `switchService(${serviceId}) failed: ${msg}`);
        setWebviewError(msg);
      }
    },
    [allServices]
  );

  // Launch initial service on mount
  useEffect(() => {
    if (activeServiceId) {
      void handleSelectService(activeServiceId);
    }
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Global keyboard shortcuts: Ctrl+K, Ctrl+1..9, Ctrl+R
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey)) return;
      const key = e.key.toLowerCase();
      if (key === 'k') {
        e.preventDefault();
        setShowPalette((prev) => !prev);
      } else if (key === 'r' && activeServiceId) {
        e.preventDefault();
        void reloadService(activeServiceId);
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
  }, [activeServiceId, visibleServices, handleSelectService]);

  const handleTogglePlatform = async (platform: Platform) => {
    const nextEnabled = !enabledPlatforms[platform];
    const nextMap: EnabledPlatforms = { ...enabledPlatforms, [platform]: nextEnabled };
    setEnabledPlatforms(nextMap);

    if (!nextEnabled) {
      const loaded = await hibernateService(platform);
      setLoadedServices(loaded);
      setUnreadByService((prev) => ({ ...prev, [platform]: 0 }));
      if (activeServiceId === platform) {
        const nextServices = buildServices(nextMap, emailAccounts);
        const fallback = nextServices.find((s) => s.enabled) ?? null;
        setActiveServiceId(fallback?.id ?? null);
        if (fallback) {
          void handleSelectService(fallback.id, fallback.url);
        }
      }
    } else if (!activeServiceId) {
      void handleSelectService(platform, PLATFORM_META[platform].url);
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
      setUnreadByService((prev) => ({ ...prev, [accountId]: 0 }));
      if (activeServiceId === accountId) {
        const nextServices = buildServices(enabledPlatforms, nextAccounts);
        const fallback = nextServices.find((s) => s.enabled) ?? null;
        setActiveServiceId(fallback?.id ?? null);
        if (fallback) {
          void handleSelectService(fallback.id, fallback.url);
        }
      }
    } else if (!activeServiceId) {
      void handleSelectService(accountId, EMAIL_PROVIDER_META[target.provider].url);
    }
  };

  const handleRemoveEmailAccount = async (accountId: string) => {
    const nextAccounts = emailAccounts.filter((a) => a.id !== accountId);
    setEmailAccounts(nextAccounts);

    const loaded = await removeService(accountId);
    setLoadedServices(loaded);
    setUnreadByService((prev) => {
      const copy = { ...prev };
      delete copy[accountId];
      return copy;
    });
    setTitlesByService((prev) => {
      const copy = { ...prev };
      delete copy[accountId];
      return copy;
    });

    if (activeServiceId === accountId) {
      const nextServices = buildServices(enabledPlatforms, nextAccounts);
      const fallback = nextServices.find((s) => s.enabled) ?? null;
      setActiveServiceId(fallback?.id ?? null);
      if (fallback) {
        void handleSelectService(fallback.id, fallback.url);
      }
    }
  };

  const handleHibernate = async (serviceId: string) => {
    const loaded = await hibernateService(serviceId);
    setLoadedServices(loaded);
    setUnreadByService((prev) => ({ ...prev, [serviceId]: 0 }));
    if (activeServiceId === serviceId) {
      const next = visibleServices.find((s) => s.id !== serviceId && loaded.includes(s.id)) ?? null;
      setActiveServiceId(next?.id ?? null);
      if (next) {
        void handleSelectService(next.id, next.url);
      }
    }
  };

  const handleResetServiceData = async (serviceId: string) => {
    const loaded = await resetServiceData(serviceId);
    setLoadedServices(loaded);
    setUnreadByService((prev) => ({ ...prev, [serviceId]: 0 }));
    setTitlesByService((prev) => {
      const copy = { ...prev };
      delete copy[serviceId];
      return copy;
    });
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
        theme={theme}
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
          onBack={() => activeServiceId && void navigateService(activeServiceId, 'back')}
          onForward={() => activeServiceId && void navigateService(activeServiceId, 'forward')}
          onHome={() => activeService && void resetServiceHome(activeService.id, activeService.url)}
          onReload={() => activeServiceId && void reloadService(activeServiceId)}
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
            <div className="empty-state">
              <Layers size={36} strokeWidth={1.5} color="var(--text-tertiary)" />
              <h3>Select an app or email account</h3>
              <p>
                {visibleServices.length === 0
                  ? 'All apps are currently hidden. Enable one in Options or add an email account.'
                  : 'Choose a messaging app or email account from the sidebar, or connect Gmail, Google Workspace, or Outlook.'}
              </p>
              <div style={{ display: 'flex', gap: 10, marginTop: 16 }}>
                <button className="btn-primary" onClick={() => setShowAddEmail(true)}>
                  <MailPlus size={15} /> Add Email Account
                </button>
                <button className="btn-secondary" onClick={() => setShowSettings(true)}>
                  <Settings size={15} /> Open Options
                </button>
              </div>
            </div>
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
          onTogglePlatform={(p) => void handleTogglePlatform(p)}
          onToggleEmailAccount={(id) => void handleToggleEmailAccount(id)}
          onUpdateEmailAccount={handleUpdateEmailAccount}
          onRemoveEmailAccount={(id) => void handleRemoveEmailAccount(id)}
          onOpenAddEmail={() => setShowAddEmail(true)}
          onReloadService={(id) => void reloadService(id)}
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
          theme={theme}
          onSelectService={(id) => void handleSelectService(id)}
          onOpenAddEmail={() => setShowAddEmail(true)}
          onReloadActive={() => activeServiceId && void reloadService(activeServiceId)}
          onOpenSettings={() => setShowSettings(true)}
          onToggleTheme={() => setTheme((t) => (t === 'light' ? 'dark' : 'light'))}
          onClose={() => setShowPalette(false)}
        />
      )}
    </div>
  );
}

export default App;
