import { BellOff, Pin, Plug, Search } from 'lucide-react';
import type { Conversation, Platform } from '../../shared/types';
import { PLATFORM_META, PlatformMicroBadge } from './PlatformIcon';

export type ListFilter = 'all' | 'unread' | 'pinned';

interface Props {
  conversations: Conversation[];
  selectedId: string | null;
  activePlatform: Platform | 'all';
  filter: ListFilter;
  searchQuery: string;
  hasAnyEnabledConversations: boolean;
  allPlatformsHidden: boolean;
  onSelect: (conv: Conversation) => void;
  onFilterChange: (f: ListFilter) => void;
  onSearchChange: (q: string) => void;
  onOpenConnections: () => void;
  onOpenSettings: () => void;
}

function formatRelativeTime(iso: string): string {
  const date = new Date(iso);
  const now = new Date();
  const diffMs = now.getTime() - date.getTime();
  const diffMins = Math.floor(diffMs / 60_000);
  if (diffMins < 1) return 'Now';
  if (diffMins < 60) return `${diffMins}m`;
  const isToday = date.toDateString() === now.toDateString();
  if (isToday) {
    return date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  }
  const diffDays = Math.floor(diffMs / 86_400_000);
  if (diffDays === 1) return 'Yesterday';
  if (diffDays < 7) return date.toLocaleDateString([], { weekday: 'short' });
  return date.toLocaleDateString([], { month: 'short', day: 'numeric' });
}

export function ConversationList({
  conversations,
  selectedId,
  activePlatform,
  filter,
  searchQuery,
  hasAnyEnabledConversations,
  allPlatformsHidden,
  onSelect,
  onFilterChange,
  onSearchChange,
  onOpenConnections,
  onOpenSettings,
}: Props) {
  const heading = activePlatform === 'all' ? 'Inbox' : PLATFORM_META[activePlatform].name;

  const pinned = conversations.filter((c) => c.isPinned);
  const regular = conversations.filter((c) => !c.isPinned);

  const renderItem = (conv: Conversation) => {
    const selected = conv.id === selectedId;
    const unread = conv.unreadCount > 0;
    return (
      <button
        key={conv.id}
        id={`conv-${conv.id}`}
        className={`conv-item ${selected ? 'selected' : ''} ${unread ? 'unread' : ''}`}
        onClick={() => onSelect(conv)}
      >
        <div className="avatar-wrap">
          <div className="avatar" style={{ background: conv.avatarColor }}>
            {conv.avatarInitials}
          </div>
          <PlatformMicroBadge platform={conv.platform} />
        </div>

        <div className="conv-body">
          <div className="conv-row-top">
            <span className="conv-name">{conv.title}</span>
            <span className="conv-time">{formatRelativeTime(conv.lastMessageAt)}</span>
          </div>
          <div className="conv-row-bottom">
            <span className="conv-preview">
              {conv.lastMessageIsMe ? 'You: ' : ''}
              {conv.lastMessagePreview || 'No messages yet'}
            </span>
            <div style={{ display: 'flex', alignItems: 'center', gap: 5, flexShrink: 0 }}>
              {conv.isMuted && <BellOff size={12} color="var(--text-tertiary)" />}
              {conv.isPinned && !unread && <Pin size={11} color="var(--text-tertiary)" />}
              {unread && <span className="unread-pill">{conv.unreadCount}</span>}
            </div>
          </div>
        </div>
      </button>
    );
  };

  return (
    <aside className="conv-pane" aria-label="Conversations">
      <div className="conv-header">
        <div className="conv-header-top">
          <h1 className="conv-title">{heading}</h1>
          <button
            className="icon-btn"
            onClick={onOpenConnections}
            title="Connect Accounts"
            aria-label="Connect Accounts"
          >
            <Plug size={16} />
          </button>
        </div>

        <div className="search-box">
          <Search size={14} />
          <input
            id="conv-search-input"
            className="search-input"
            type="text"
            placeholder="Search messages or people…"
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
          />
          <span className="kbd-hint">⌘K</span>
        </div>

        <div className="filter-pills">
          {(['all', 'unread', 'pinned'] as ListFilter[]).map((f) => (
            <button
              key={f}
              className={`filter-pill ${filter === f ? 'active' : ''}`}
              onClick={() => onFilterChange(f)}
            >
              {f === 'all' ? 'All' : f === 'unread' ? 'Unread' : 'Pinned'}
            </button>
          ))}
        </div>
      </div>

      <div className="conv-scroll">
        {conversations.length === 0 ? (
          <div className="empty-state" style={{ padding: '48px 16px' }}>
            {allPlatformsHidden ? (
              <>
                <p style={{ marginBottom: 12 }}>All messaging tools are hidden.</p>
                <button className="btn-secondary" onClick={onOpenSettings}>
                  Open Options
                </button>
              </>
            ) : !hasAnyEnabledConversations ? (
              <>
                <p style={{ marginBottom: 12 }}>No conversations yet. Connect an account to sync your chats.</p>
                <button className="btn-primary" onClick={onOpenConnections}>
                  Connect Accounts
                </button>
              </>
            ) : (
              <p>No conversations match this filter.</p>
            )}
          </div>
        ) : (
          <>
            {pinned.length > 0 && (
              <>
                <div className="conv-section-label">Pinned</div>
                {pinned.map(renderItem)}
              </>
            )}
            {regular.length > 0 && (
              <>
                {pinned.length > 0 && <div className="conv-section-label">Recent</div>}
                {regular.map(renderItem)}
              </>
            )}
          </>
        )}
      </div>
    </aside>
  );
}
