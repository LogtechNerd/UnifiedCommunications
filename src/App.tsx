import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  ConnectPayload,
  ConnectorStatus,
  Conversation,
  EnabledPlatforms,
  Message,
  Platform,
  WsEvent,
} from '../shared/types';
import { api, createRealtimeSocket } from './api';
import { SidebarRail } from './components/SidebarRail';
import { ConversationList, type ListFilter } from './components/ConversationList';
import { ChatPane } from './components/ChatPane';
import { ContactDrawer } from './components/ContactDrawer';
import { ConnectionsModal } from './components/ConnectionsModal';
import { SettingsModal } from './components/SettingsModal';
import { CommandPalette } from './components/CommandPalette';

const ENABLED_PLATFORMS_STORAGE_KEY = 'relay-enabled-platforms';

const DEFAULT_ENABLED_PLATFORMS: EnabledPlatforms = {
  whatsapp: true,
  telegram: true,
  teams: true,
  linkedin: true,
};

const DEFAULT_CONNECTORS: Record<Platform, ConnectorStatus> = {
  whatsapp: { platform: 'whatsapp', state: 'disconnected' },
  telegram: { platform: 'telegram', state: 'disconnected' },
  teams: { platform: 'teams', state: 'disconnected' },
  linkedin: { platform: 'linkedin', state: 'disconnected' },
};

function loadSavedEnabledPlatforms(): EnabledPlatforms {
  try {
    const raw = localStorage.getItem(ENABLED_PLATFORMS_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_ENABLED_PLATFORMS };
    const parsed = JSON.parse(raw) as Partial<EnabledPlatforms>;
    return {
      whatsapp: parsed.whatsapp !== false,
      telegram: parsed.telegram !== false,
      teams: parsed.teams !== false,
      linkedin: parsed.linkedin !== false,
    };
  } catch {
    return { ...DEFAULT_ENABLED_PLATFORMS };
  }
}

export function App() {
  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    const saved = localStorage.getItem('relay-theme');
    return saved === 'dark' ? 'dark' : 'light';
  });

  const [enabledPlatforms, setEnabledPlatforms] = useState<EnabledPlatforms>(loadSavedEnabledPlatforms);
  const enabledPlatformsRef = useRef(enabledPlatforms);

  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [messagesByConv, setMessagesByConv] = useState<Record<string, Message[]>>({});
  const [typingByConv, setTypingByConv] = useState<Record<string, string | null>>({});
  const [connectors, setConnectors] = useState<Record<Platform, ConnectorStatus>>(DEFAULT_CONNECTORS);

  const [activePlatform, setActivePlatform] = useState<Platform | 'all'>('all');
  const [listFilter, setListFilter] = useState<ListFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [showDrawer, setShowDrawer] = useState(false);
  const [showConnections, setShowConnections] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [showPalette, setShowPalette] = useState(false);

  // Sync theme to document root
  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    localStorage.setItem('relay-theme', theme);
  }, [theme]);

  // Persist enabled platforms locally
  useEffect(() => {
    enabledPlatformsRef.current = enabledPlatforms;
    localStorage.setItem(ENABLED_PLATFORMS_STORAGE_KEY, JSON.stringify(enabledPlatforms));
  }, [enabledPlatforms]);

  // Global ⌘K / Ctrl+K shortcut
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setShowPalette((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const refreshData = useCallback(async () => {
    try {
      const [convs, statuses, platformSettings] = await Promise.all([
        api.getConversations(),
        api.getConnectors(),
        api.getEnabledPlatforms(),
      ]);

      let effectiveEnabled = enabledPlatformsRef.current;
      if (platformSettings) {
        if (platformSettings.saved) {
          effectiveEnabled = platformSettings.platforms;
          setEnabledPlatforms(platformSettings.platforms);
        } else if (localStorage.getItem(ENABLED_PLATFORMS_STORAGE_KEY)) {
          void api.saveEnabledPlatforms(effectiveEnabled);
        }
      }

      setConversations(convs);
      setSelectedId((prev) => {
        if (prev && convs.some((c) => c.id === prev && effectiveEnabled[c.platform])) {
          return prev;
        }
        return convs.find((c) => effectiveEnabled[c.platform])?.id ?? null;
      });

      const map = { ...DEFAULT_CONNECTORS };
      for (const s of statuses) map[s.platform] = s;
      setConnectors(map);
    } catch (err) {
      console.error('Failed to load initial data:', err);
    }
  }, []);

  // Initial load
  useEffect(() => {
    void refreshData();
  }, [refreshData]);

  // Load messages whenever selected conversation changes
  useEffect(() => {
    if (!selectedId) return;
    void (async () => {
      try {
        const msgs = await api.getMessages(selectedId);
        setMessagesByConv((prev) => ({ ...prev, [selectedId]: msgs }));
      } catch (err) {
        console.error('Failed to load messages:', err);
      }
    })();
  }, [selectedId]);

  const selectedIdRef = useRef<string | null>(selectedId);
  useEffect(() => {
    selectedIdRef.current = selectedId;
  }, [selectedId]);

  // Real-time WebSocket subscription
  useEffect(() => {
    const disconnect = createRealtimeSocket(
      (event: WsEvent) => {
        if (event.type === 'message:new') {
          const msg = event.payload;
          setMessagesByConv((prev) => {
            const existing = prev[msg.conversationId] || [];
            if (existing.some((m) => m.id === msg.id || (msg.externalId && m.externalId === msg.externalId))) {
              return prev;
            }
            const next = [...existing, msg].sort(
              (a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime()
            );
            return { ...prev, [msg.conversationId]: next };
          });
          if (selectedIdRef.current === msg.conversationId && !msg.isMe) {
            void api.updateConversation(msg.conversationId, { unreadCount: 0 }).catch(() => {});
          }
        } else if (event.type === 'message:updated') {
          const msg = event.payload;
          setMessagesByConv((prev) => {
            const existing = prev[msg.conversationId] || [];
            return {
              ...prev,
              [msg.conversationId]: existing.map((m) => (m.id === msg.id ? msg : m)),
            };
          });
        } else if (event.type === 'message:deleted') {
          const { id, conversationId } = event.payload;
          setMessagesByConv((prev) => {
            const existing = prev[conversationId];
            if (!existing) return prev;
            return {
              ...prev,
              [conversationId]: existing.filter((m) => m.id !== id),
            };
          });
        } else if (event.type === 'conversation:updated') {
          const updated =
            selectedIdRef.current === event.payload.id
              ? { ...event.payload, unreadCount: 0 }
              : event.payload;
          setConversations((prev) => {
            const exists = prev.some((c) => c.id === updated.id);
            const next = exists
              ? prev.map((c) => (c.id === updated.id ? updated : c))
              : [updated, ...prev];
            return next
              .filter((c) => !c.isArchived)
              .sort((a, b) => {
                if (a.isPinned !== b.isPinned) return a.isPinned ? -1 : 1;
                return new Date(b.lastMessageAt).getTime() - new Date(a.lastMessageAt).getTime();
              });
          });
        } else if (event.type === 'conversation:deleted') {
          const { id } = event.payload;
          setConversations((prev) => prev.filter((c) => c.id !== id));
          setMessagesByConv((prev) => {
            if (!(id in prev)) return prev;
            const next = { ...prev };
            delete next[id];
            return next;
          });
          setSelectedId((prev) => (prev === id ? null : prev));
        } else if (event.type === 'connector:status') {
          const status = event.payload;
          setConnectors((prev) => ({ ...prev, [status.platform]: status }));
        } else if (event.type === 'typing') {
          const { conversationId, senderName, isTyping } = event.payload;
          setTypingByConv((prev) => ({ ...prev, [conversationId]: isTyping ? senderName : null }));
        }
      },
      () => {
        void refreshData();
        if (selectedIdRef.current) {
          const activeId = selectedIdRef.current;
          void api.getMessages(activeId).then((msgs) => {
            setMessagesByConv((prev) => ({ ...prev, [activeId]: msgs }));
          });
        }
      }
    );
    return disconnect;
  }, [refreshData]);

  const handleSelectConversation = useCallback(async (conv: Conversation) => {
    setSelectedId(conv.id);
    if (conv.unreadCount > 0) {
      setConversations((prev) => prev.map((c) => (c.id === conv.id ? { ...c, unreadCount: 0 } : c)));
      try {
        await api.updateConversation(conv.id, { unreadCount: 0 });
      } catch {
        // Ignore
      }
    }
  }, []);

  const enabledConversations = useMemo(
    () => conversations.filter((c) => enabledPlatforms[c.platform]),
    [conversations, enabledPlatforms]
  );

  const allPlatformsHidden = useMemo(
    () => !Object.values(enabledPlatforms).some(Boolean),
    [enabledPlatforms]
  );

  const selectedConversation = useMemo(
    () => enabledConversations.find((c) => c.id === selectedId) || null,
    [enabledConversations, selectedId]
  );

  const visibleConversations = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return enabledConversations.filter((c) => {
      if (activePlatform !== 'all' && c.platform !== activePlatform) return false;
      if (listFilter === 'unread' && c.unreadCount === 0) return false;
      if (listFilter === 'pinned' && !c.isPinned) return false;
      if (q) {
        const hit =
          c.title.toLowerCase().includes(q) ||
          (c.subtitle || '').toLowerCase().includes(q) ||
          c.lastMessagePreview.toLowerCase().includes(q);
        if (!hit) return false;
      }
      return true;
    });
  }, [enabledConversations, activePlatform, listFilter, searchQuery]);

  const unreadByPlatform = useMemo(() => {
    const counts: Record<Platform | 'all', number> = {
      all: 0,
      whatsapp: 0,
      telegram: 0,
      teams: 0,
      linkedin: 0,
    };
    for (const c of enabledConversations) {
      counts.all += c.unreadCount;
      counts[c.platform] += c.unreadCount;
    }
    return counts;
  }, [enabledConversations]);

  const handleTogglePlatform = useCallback(
    (platform: Platform) => {
      const nextValue = !enabledPlatforms[platform];
      const next: EnabledPlatforms = { ...enabledPlatforms, [platform]: nextValue };
      setEnabledPlatforms(next);
      void api.saveEnabledPlatforms(next).catch(() => {});

      if (!nextValue) {
        if (activePlatform === platform) {
          setActivePlatform('all');
        }
        if (selectedConversation?.platform === platform) {
          setSelectedId(null);
          setShowDrawer(false);
        }
      }
    },
    [enabledPlatforms, activePlatform, selectedConversation]
  );

  const handleEnableAllPlatforms = useCallback(() => {
    const next = { ...DEFAULT_ENABLED_PLATFORMS };
    setEnabledPlatforms(next);
    void api.saveEnabledPlatforms(next).catch(() => {});
  }, []);

  const handleSendMessage = async (
    body: string,
    replyTo?: { id: string; senderName: string; body: string }
  ) => {
    if (!selectedConversation) return;
    await api.sendMessage(selectedConversation.id, body, replyTo);
  };

  const handleDeleteMessage = async (messageId: string) => {
    if (!selectedConversation) return;
    const convId = selectedConversation.id;
    await api.deleteMessage(messageId);
    setMessagesByConv((prev) => ({
      ...prev,
      [convId]: (prev[convId] || []).filter((m) => m.id !== messageId),
    }));
  };

  const handleToggleReaction = async (messageId: string, emoji: string) => {
    try {
      await api.toggleReaction(messageId, emoji);
    } catch {
      // Ignore
    }
  };

  const handleTogglePin = async () => {
    if (!selectedConversation) return;
    await api.updateConversation(selectedConversation.id, { isPinned: !selectedConversation.isPinned });
  };

  const handleToggleMute = async () => {
    if (!selectedConversation) return;
    await api.updateConversation(selectedConversation.id, { isMuted: !selectedConversation.isMuted });
  };

  const handleArchive = async () => {
    if (!selectedConversation) return;
    await api.updateConversation(selectedConversation.id, { isArchived: true });
    setSelectedId(null);
    setShowDrawer(false);
  };

  const handleDeleteConversation = async () => {
    if (!selectedConversation) return;
    const targetId = selectedConversation.id;
    await api.deleteConversation(targetId);
    setConversations((prev) => prev.filter((c) => c.id !== targetId));
    setMessagesByConv((prev) => {
      const next = { ...prev };
      delete next[targetId];
      return next;
    });
    setSelectedId(null);
    setShowDrawer(false);
  };

  const handleRefreshConnectors = useCallback(async () => {
    try {
      const statuses = await api.getConnectors();
      const map = { ...DEFAULT_CONNECTORS };
      for (const s of statuses) map[s.platform] = s;
      setConnectors(map);
    } catch {
      // Ignore
    }
  }, []);

  const handleConnect = async (platform: Platform, payload?: ConnectPayload) => {
    const status = await api.connectPlatform(platform, payload);
    setConnectors((prev) => ({ ...prev, [platform]: status }));
  };

  const handleDisconnect = async (platform: Platform) => {
    const status = await api.disconnectPlatform(platform);
    setConnectors((prev) => ({ ...prev, [platform]: status }));
  };

  return (
    <div className="app-shell">
      <SidebarRail
        activePlatform={activePlatform}
        enabledPlatforms={enabledPlatforms}
        onSelectPlatform={setActivePlatform}
        unreadByPlatform={unreadByPlatform}
        connectors={connectors}
        theme={theme}
        onToggleTheme={() => setTheme((t) => (t === 'light' ? 'dark' : 'light'))}
        onOpenConnections={() => setShowConnections(true)}
        onOpenSettings={() => setShowSettings(true)}
        onOpenPalette={() => setShowPalette(true)}
      />

      <ConversationList
        conversations={visibleConversations}
        selectedId={selectedId}
        activePlatform={activePlatform}
        filter={listFilter}
        searchQuery={searchQuery}
        hasAnyEnabledConversations={enabledConversations.length > 0}
        allPlatformsHidden={allPlatformsHidden}
        onSelect={(c) => void handleSelectConversation(c)}
        onFilterChange={setListFilter}
        onSearchChange={setSearchQuery}
        onOpenConnections={() => setShowConnections(true)}
        onOpenSettings={() => setShowSettings(true)}
      />

      <ChatPane
        conversation={selectedConversation}
        messages={selectedId ? messagesByConv[selectedId] || [] : []}
        typingSender={selectedId ? typingByConv[selectedId] || null : null}
        showDrawer={showDrawer}
        enabledPlatforms={enabledPlatforms}
        hasAnyEnabledConversations={enabledConversations.length > 0}
        onToggleDrawer={() => setShowDrawer((v) => !v)}
        onTogglePin={() => void handleTogglePin()}
        onSendMessage={handleSendMessage}
        onDeleteMessage={handleDeleteMessage}
        onToggleReaction={(id, emoji) => void handleToggleReaction(id, emoji)}
        onOpenConnections={() => setShowConnections(true)}
        onOpenSettings={() => setShowSettings(true)}
      />

      {showDrawer && selectedConversation && (
        <ContactDrawer
          key={selectedConversation.id}
          conversation={selectedConversation}
          onTogglePin={() => void handleTogglePin()}
          onToggleMute={() => void handleToggleMute()}
          onArchive={() => void handleArchive()}
          onDelete={handleDeleteConversation}
        />
      )}

      {showConnections && (
        <ConnectionsModal
          connectors={connectors}
          enabledPlatforms={enabledPlatforms}
          onTogglePlatform={handleTogglePlatform}
          onConnect={handleConnect}
          onDisconnect={handleDisconnect}
          onRefreshConnectors={handleRefreshConnectors}
          onClose={() => setShowConnections(false)}
        />
      )}

      {showSettings && (
        <SettingsModal
          enabledPlatforms={enabledPlatforms}
          connectors={connectors}
          theme={theme}
          onTogglePlatform={handleTogglePlatform}
          onEnableAllPlatforms={handleEnableAllPlatforms}
          onToggleTheme={() => setTheme((t) => (t === 'light' ? 'dark' : 'light'))}
          onOpenConnections={() => setShowConnections(true)}
          onClose={() => setShowSettings(false)}
        />
      )}

      {showPalette && (
        <CommandPalette
          conversations={enabledConversations}
          theme={theme}
          onSelectConversation={(c) => void handleSelectConversation(c)}
          onOpenConnections={() => setShowConnections(true)}
          onOpenSettings={() => setShowSettings(true)}
          onToggleTheme={() => setTheme((t) => (t === 'light' ? 'dark' : 'light'))}
          onClose={() => setShowPalette(false)}
        />
      )}
    </div>
  );
}

export default App;
