import { useCallback, useEffect, useMemo, useState } from 'react';
import { ExternalLink, Layers, Settings } from 'lucide-react';
import type { EnabledPlatforms, Platform } from './types';
import {
  appendClientLog,
  hibernateService,
  isTauriRuntime,
  listenServiceUnread,
  navigateService,
  reloadService,
  resetServiceHome,
  setOverlayOpen,
  switchService,
} from './bridge';
import { ALL_PLATFORMS, PLATFORM_META, PlatformIcon } from './components/PlatformIcon';
import { SidebarRail } from './components/SidebarRail';
import { TopBar } from './components/TopBar';
import { SettingsModal } from './components/SettingsModal';
import { CommandPalette } from './components/CommandPalette';

const ENABLED_STORAGE_KEY = 'relay-enabled-platforms-v2';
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

function loadInitialPlatform(enabled: EnabledPlatforms): Platform | null {
  const saved = localStorage.getItem(ACTIVE_STORAGE_KEY) as Platform | null;
  if (saved && ALL_PLATFORMS.includes(saved) && enabled[saved]) {
    return saved;
  }
  return ALL_PLATFORMS.find((p) => enabled[p]) ?? null;
}

export function App() {
  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    return localStorage.getItem('relay-theme') === 'dark' ? 'dark' : 'light';
  });

  const [enabledPlatforms, setEnabledPlatforms] = useState<EnabledPlatforms>(loadEnabledPlatforms);
  const [activePlatform, setActivePlatform] = useState<Platform | null>(() =>
    loadInitialPlatform(loadEnabledPlatforms())
  );
  const [loadedPlatforms, setLoadedPlatforms] = useState<Platform[]>([]);
  const [unreadByPlatform, setUnreadByPlatform] = useState<Record<Platform, number>>({
    whatsapp: 0,
    telegram: 0,
    teams: 0,
    linkedin: 0,
  });
  const [titlesByPlatform, setTitlesByPlatform] = useState<Partial<Record<Platform, string>>>({});
  const [showSettings, setShowSettings] = useState(false);
  const [showPalette, setShowPalette] = useState(false);
  const [webviewError, setWebviewError] = useState<string | null>(null);

  const inTauri = isTauriRuntime();
  const visiblePlatforms = useMemo(
    () => ALL_PLATFORMS.filter((p) => enabledPlatforms[p]),
    [enabledPlatforms]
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

  // Hide native child webviews whenever a modal overlay is open so HTML modals render cleanly above
  useEffect(() => {
    void setOverlayOpen(showSettings || showPalette);
  }, [showSettings, showPalette]);

  // Listen for live unread badge updates from child webview document titles
  useEffect(() => {
    let unlisten: (() => void) | undefined;
    void listenServiceUnread(({ service, count, title }) => {
      setUnreadByPlatform((prev) => (prev[service] === count ? prev : { ...prev, [service]: count }));
      setTitlesByPlatform((prev) => (prev[service] === title ? prev : { ...prev, [service]: title }));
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

  const handleSelectPlatform = useCallback(async (platform: Platform) => {
    setWebviewError(null);
    setActivePlatform(platform);
    localStorage.setItem(ACTIVE_STORAGE_KEY, platform);
    try {
      const loaded = await switchService(platform);
      setLoadedPlatforms(loaded);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      void appendClientLog('ERROR', `switchService(${platform}) failed: ${msg}`);
      setWebviewError(msg);
    }
  }, []);

  // Launch initial platform on mount
  useEffect(() => {
    if (activePlatform) {
      void handleSelectPlatform(activePlatform);
    }
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Global keyboard shortcuts: Ctrl+K, Ctrl+1..4, Ctrl+R
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey)) return;
      const key = e.key.toLowerCase();
      if (key === 'k') {
        e.preventDefault();
        setShowPalette((prev) => !prev);
      } else if (key === 'r' && activePlatform) {
        e.preventDefault();
        void reloadService(activePlatform);
      } else if (['1', '2', '3', '4'].includes(key)) {
        const idx = Number(key) - 1;
        const target = visiblePlatforms[idx];
        if (target) {
          e.preventDefault();
          void handleSelectPlatform(target);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activePlatform, visiblePlatforms, handleSelectPlatform]);

  const handleTogglePlatform = async (platform: Platform) => {
    const nextEnabled = !enabledPlatforms[platform];
    const nextMap: EnabledPlatforms = { ...enabledPlatforms, [platform]: nextEnabled };
    setEnabledPlatforms(nextMap);

    if (!nextEnabled) {
      const loaded = await hibernateService(platform);
      setLoadedPlatforms(loaded);
      setUnreadByPlatform((prev) => ({ ...prev, [platform]: 0 }));
      if (activePlatform === platform) {
        const fallback = ALL_PLATFORMS.find((p) => nextMap[p]) ?? null;
        setActivePlatform(fallback);
        if (fallback) {
          void handleSelectPlatform(fallback);
        }
      }
    } else if (!activePlatform) {
      void handleSelectPlatform(platform);
    }
  };

  const handleHibernate = async (platform: Platform) => {
    const loaded = await hibernateService(platform);
    setLoadedPlatforms(loaded);
    setUnreadByPlatform((prev) => ({ ...prev, [platform]: 0 }));
    if (activePlatform === platform) {
      const next = visiblePlatforms.find((p) => p !== platform && loaded.includes(p)) ?? null;
      setActivePlatform(next);
      if (next) {
        void handleSelectPlatform(next);
      }
    }
  };

  const activeMeta = activePlatform ? PLATFORM_META[activePlatform] : null;

  return (
    <div className="app-shell">
      <SidebarRail
        activePlatform={activePlatform}
        enabledPlatforms={enabledPlatforms}
        loadedPlatforms={loadedPlatforms}
        unreadByPlatform={unreadByPlatform}
        theme={theme}
        onSelectPlatform={(p) => void handleSelectPlatform(p)}
        onToggleTheme={() => setTheme((t) => (t === 'light' ? 'dark' : 'light'))}
        onOpenSettings={() => setShowSettings(true)}
        onOpenPalette={() => setShowPalette(true)}
      />

      <div className="main-area">
        <TopBar
          activePlatform={activePlatform}
          pageTitle={activePlatform ? titlesByPlatform[activePlatform] : undefined}
          onBack={() => activePlatform && void navigateService(activePlatform, 'back')}
          onForward={() => activePlatform && void navigateService(activePlatform, 'forward')}
          onHome={() => activePlatform && void resetServiceHome(activePlatform)}
          onReload={() => activePlatform && void reloadService(activePlatform)}
          onHibernate={() => activePlatform && void handleHibernate(activePlatform)}
          onOpenPalette={() => setShowPalette(true)}
        />

        <main className="viewport-canvas">
          {webviewError ? (
            <div className="empty-state">
              <h3>Could not load {activeMeta?.name}</h3>
              <p>{webviewError}</p>
              {activePlatform && (
                <button className="btn-primary" style={{ marginTop: 14 }} onClick={() => void handleSelectPlatform(activePlatform)}>
                  Try Again
                </button>
              )}
            </div>
          ) : !activePlatform ? (
            <div className="empty-state">
              <Layers size={36} strokeWidth={1.5} color="var(--text-tertiary)" />
              <h3>Select a communication app</h3>
              <p>
                {visiblePlatforms.length === 0
                  ? 'All platforms are currently hidden. Enable one or more in Options.'
                  : 'Choose WhatsApp, Telegram, Microsoft Teams, or LinkedIn from the sidebar.'}
              </p>
              <button className="btn-primary" style={{ marginTop: 16 }} onClick={() => setShowSettings(true)}>
                <Settings size={15} /> Open Options
              </button>
            </div>
          ) : !inTauri ? (
            <div className="empty-state">
              <PlatformIcon platform={activePlatform} size={42} colored />
              <h3>{activeMeta?.name}</h3>
              <p>
                In the Relay desktop app, <strong>{activeMeta?.url}</strong> loads natively right here with full
                calling, history, and persistent sign-in.
              </p>
              <a
                href={activeMeta?.url}
                target="_blank"
                rel="noreferrer"
                className="btn-primary"
                style={{ marginTop: 16, textDecoration: 'none' }}
              >
                Open {activeMeta?.name} <ExternalLink size={14} />
              </a>
            </div>
          ) : (
            <div className="empty-state">
              <PlatformIcon platform={activePlatform} size={36} colored />
              <h3>Loading {activeMeta?.name}…</h3>
              <p>Your session is persisted locally for instant sign-in next time.</p>
            </div>
          )}
        </main>
      </div>

      {showSettings && (
        <SettingsModal
          enabledPlatforms={enabledPlatforms}
          loadedPlatforms={loadedPlatforms}
          onTogglePlatform={(p) => void handleTogglePlatform(p)}
          onReloadPlatform={(p) => void reloadService(p)}
          onHibernatePlatform={(p) => void handleHibernate(p)}
          onClose={() => setShowSettings(false)}
        />
      )}

      {showPalette && (
        <CommandPalette
          enabledPlatforms={enabledPlatforms}
          activePlatform={activePlatform}
          unreadByPlatform={unreadByPlatform}
          theme={theme}
          onSelectPlatform={(p) => void handleSelectPlatform(p)}
          onReloadActive={() => activePlatform && void reloadService(activePlatform)}
          onOpenSettings={() => setShowSettings(true)}
          onToggleTheme={() => setTheme((t) => (t === 'light' ? 'dark' : 'light'))}
          onClose={() => setShowPalette(false)}
        />
      )}
    </div>
  );
}

export default App;
