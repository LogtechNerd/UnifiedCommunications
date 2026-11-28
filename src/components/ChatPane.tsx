import { useEffect, useRef, useState } from 'react';
import {
  ArrowUp,
  Check,
  CheckCheck,
  FileText,
  Info,
  MessageSquare,
  Pin,
  Reply,
  Smile,
  Trash2,
  X,
} from 'lucide-react';
import type { Conversation, EnabledPlatforms, Message, Platform } from '../../shared/types';
import { PLATFORM_META, PlatformIcon } from './PlatformIcon';

const QUICK_REACTIONS = ['👍', '❤️', '🔥', '😂', '🚀'];
const PLATFORMS: Platform[] = ['whatsapp', 'telegram', 'teams', 'linkedin'];

interface Props {
  conversation: Conversation | null;
  messages: Message[];
  typingSender: string | null;
  showDrawer: boolean;
  enabledPlatforms: EnabledPlatforms;
  hasAnyEnabledConversations: boolean;
  onToggleDrawer: () => void;
  onTogglePin: () => void;
  onSendMessage: (body: string, replyTo?: { id: string; senderName: string; body: string }) => Promise<void>;
  onDeleteMessage: (messageId: string) => Promise<void>;
  onToggleReaction: (messageId: string, emoji: string) => void;
  onOpenConnections: () => void;
  onOpenSettings: () => void;
}

function formatMessageTime(iso: string): string {
  return new Date(iso).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}

function formatDayLabel(iso: string): string {
  const d = new Date(iso);
  const now = new Date();
  if (d.toDateString() === now.toDateString()) return 'Today';
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (d.toDateString() === yesterday.toDateString()) return 'Yesterday';
  return d.toLocaleDateString([], { weekday: 'long', month: 'short', day: 'numeric' });
}

export function ChatPane({
  conversation,
  messages,
  typingSender,
  showDrawer,
  enabledPlatforms,
  hasAnyEnabledConversations,
  onToggleDrawer,
  onTogglePin,
  onSendMessage,
  onDeleteMessage,
  onToggleReaction,
  onOpenConnections,
  onOpenSettings,
}: Props) {
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);
  const [replyTo, setReplyTo] = useState<{ id: string; senderName: string; body: string } | null>(null);
  const [showEmojiQuick, setShowEmojiQuick] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const bottomRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [conversation?.id, messages.length, typingSender]);

  useEffect(() => {
    setReplyTo(null);
    setShowEmojiQuick(false);
    setConfirmDeleteId(null);
    setDeletingId(null);
    setSendError(null);
    textareaRef.current?.focus();
  }, [conversation?.id]);

  if (!conversation) {
    const enabledNames = PLATFORMS.filter((p) => enabledPlatforms[p]).map((p) => PLATFORM_META[p].name);
    const noneEnabled = enabledNames.length === 0;

    return (
      <main className="chat-pane">
        <div className="empty-state">
          <MessageSquare size={36} strokeWidth={1.5} color="var(--text-tertiary)" />
          {noneEnabled ? (
            <>
              <h3>All messaging tools are hidden</h3>
              <p>Enable at least one platform in Options to view your conversations here.</p>
              <div className="empty-state-actions">
                <button className="btn-primary" onClick={onOpenSettings}>
                  Open Options
                </button>
              </div>
            </>
          ) : !hasAnyEnabledConversations ? (
            <>
              <h3>No conversations yet</h3>
              <p>
                Connect {enabledNames.join(', ')} to start receiving and sending messages in one inbox.
              </p>
              <div className="empty-state-actions">
                <button className="btn-primary" onClick={onOpenConnections}>
                  Connect Accounts
                </button>
                <button className="btn-secondary" onClick={onOpenSettings}>
                  Options
                </button>
              </div>
            </>
          ) : (
            <>
              <h3>Select a conversation</h3>
              <p>
                Choose any thread from {enabledNames.join(', ')} — or press <strong>⌘K</strong> to jump right in.
              </p>
            </>
          )}
        </div>
      </main>
    );
  }

  const platformMeta = PLATFORM_META[conversation.platform];

  const handleSubmit = async () => {
    const trimmed = draft.trim();
    if (!trimmed || sending) return;
    setSending(true);
    setSendError(null);
    setDraft('');
    const activeReply = replyTo || undefined;
    setReplyTo(null);
    if (textareaRef.current) {
      textareaRef.current.style.height = 'auto';
    }
    try {
      await onSendMessage(trimmed, activeReply);
    } catch (err: any) {
      setDraft(trimmed);
      setReplyTo(activeReply || null);
      setSendError(err?.message || 'Failed to send message.');
    } finally {
      setSending(false);
      textareaRef.current?.focus();
    }
  };

  const handleConfirmDelete = async (messageId: string) => {
    setDeletingId(messageId);
    try {
      await onDeleteMessage(messageId);
      if (replyTo?.id === messageId) {
        setReplyTo(null);
      }
      setConfirmDeleteId(null);
    } catch (err: any) {
      setSendError(err?.message || 'Failed to delete message.');
    } finally {
      setDeletingId(null);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      void handleSubmit();
    }
  };

  const handleInputResize = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    setDraft(e.target.value);
    if (sendError) setSendError(null);
    e.target.style.height = 'auto';
    e.target.style.height = `${Math.min(e.target.scrollHeight, 140)}px`;
  };

  return (
    <main className="chat-pane">
      {/* Translucent macOS-inspired header */}
      <header className="chat-header">
        <div className="chat-header-info">
          <div className="avatar avatar-sm" style={{ background: conversation.avatarColor }}>
            {conversation.avatarInitials}
          </div>
          <div style={{ minWidth: 0 }}>
            <div className="chat-header-title">{conversation.title}</div>
            <div className="chat-header-sub">
              <span className="platform-chip">
                <PlatformIcon platform={conversation.platform} size={11} colored />
                {platformMeta.shortName}
              </span>
              {conversation.presence && (
                <>
                  <span>·</span>
                  <span className={`presence-dot ${conversation.presence}`} />
                  <span style={{ textTransform: 'capitalize' }}>{conversation.presence}</span>
                </>
              )}
            </div>
          </div>
        </div>

        <div className="chat-header-actions">
          <button
            className={`icon-btn ${conversation.isPinned ? 'active' : ''}`}
            onClick={onTogglePin}
            title={conversation.isPinned ? 'Unpin conversation' : 'Pin conversation'}
          >
            <Pin size={16} />
          </button>
          <button
            className={`icon-btn ${showDrawer ? 'active' : ''}`}
            onClick={onToggleDrawer}
            title="Conversation details"
          >
            <Info size={17} />
          </button>
        </div>
      </header>

      {/* Message Timeline */}
      <div className="messages-scroll">
        {messages.map((msg, idx) => {
          const prev = messages[idx - 1];
          const next = messages[idx + 1];
          const dayChanged = !prev || new Date(prev.timestamp).toDateString() !== new Date(msg.timestamp).toDateString();
          const isGroupStart = !prev || prev.senderId !== msg.senderId || dayChanged;
          const isGroupEnd =
            !next ||
            next.senderId !== msg.senderId ||
            new Date(next.timestamp).getTime() - new Date(msg.timestamp).getTime() > 5 * 60_000;

          return (
            <div key={msg.id} style={{ display: 'flex', flexDirection: 'column' }}>
              {dayChanged && (
                <div className="date-divider">
                  <span>{formatDayLabel(msg.timestamp)}</span>
                </div>
              )}

              <div className={`msg-row ${msg.isMe ? 'me' : 'them'} ${isGroupStart ? 'group-start' : ''}`}>
                {!msg.isMe && conversation.isGroup && isGroupStart && (
                  <div className="msg-sender">{msg.senderName}</div>
                )}

                <div className="msg-bubble-wrap">
                  <div className="msg-bubble">
                    {msg.replyTo && (
                      <div className="msg-reply-quote">
                        <div style={{ fontWeight: 600, fontSize: 11 }}>{msg.replyTo.senderName}</div>
                        <div style={{ opacity: 0.85 }}>{msg.replyTo.body}</div>
                      </div>
                    )}

                    {msg.body}

                    {msg.attachments && msg.attachments.length > 0 && (
                      <div>
                        {msg.attachments.map((att) => (
                          <div key={att.id} className="msg-attachment">
                            <FileText size={16} />
                            <div>
                              <div style={{ fontWeight: 550 }}>{att.name}</div>
                              {att.size && <div style={{ fontSize: 11, opacity: 0.75 }}>{att.size}</div>}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Subtle hover quick-actions */}
                  <div className={`msg-hover-actions ${confirmDeleteId === msg.id ? 'confirming' : ''}`}>
                    {confirmDeleteId === msg.id ? (
                      <>
                        <button
                          className="hover-confirm-delete"
                          disabled={deletingId === msg.id}
                          onClick={() => void handleConfirmDelete(msg.id)}
                          title="Confirm delete"
                        >
                          {deletingId === msg.id ? 'Deleting…' : 'Delete'}
                        </button>
                        <button
                          className="hover-action-btn"
                          disabled={deletingId === msg.id}
                          onClick={() => setConfirmDeleteId(null)}
                          title="Cancel"
                          aria-label="Cancel delete"
                        >
                          <X size={13} />
                        </button>
                      </>
                    ) : (
                      <>
                        {QUICK_REACTIONS.slice(0, 3).map((emoji) => (
                          <button
                            key={emoji}
                            className="hover-action-btn"
                            onClick={() => onToggleReaction(msg.id, emoji)}
                            title={`React ${emoji}`}
                          >
                            {emoji}
                          </button>
                        ))}
                        <button
                          className="hover-action-btn"
                          onClick={() =>
                            setReplyTo({
                              id: msg.id,
                              senderName: msg.isMe ? 'You' : msg.senderName,
                              body: msg.body.slice(0, 90),
                            })
                          }
                          title="Reply"
                        >
                          <Reply size={13} />
                        </button>
                        <button
                          className="hover-action-btn danger"
                          onClick={() => setConfirmDeleteId(msg.id)}
                          title="Delete message"
                          aria-label="Delete message"
                        >
                          <Trash2 size={13} />
                        </button>
                      </>
                    )}
                  </div>
                </div>

                {msg.reactions && msg.reactions.length > 0 && (
                  <div className="msg-reactions">
                    {msg.reactions.map((r) => (
                      <button
                        key={r.emoji}
                        className={`reaction-chip ${r.reactedByMe ? 'mine' : ''}`}
                        onClick={() => onToggleReaction(msg.id, r.emoji)}
                      >
                        <span>{r.emoji}</span>
                        <span>{r.count}</span>
                      </button>
                    ))}
                  </div>
                )}

                {isGroupEnd && (
                  <div className="msg-meta">
                    <span>{formatMessageTime(msg.timestamp)}</span>
                    {msg.isMe && (
                      <span>
                        {msg.status === 'read' ? (
                          <CheckCheck size={13} color="var(--accent)" />
                        ) : (
                          <Check size={13} />
                        )}
                      </span>
                    )}
                  </div>
                )}
              </div>
            </div>
          );
        })}

        {typingSender && (
          <div className="typing-indicator">
            <span className="typing-dots">
              <span />
              <span />
              <span />
            </span>
            <span>{typingSender} is typing…</span>
          </div>
        )}

        <div ref={bottomRef} />
      </div>

      {/* Platform-Aware Composer */}
      <div className="composer-area">
        {sendError && (
          <div
            className="callout error"
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 10,
              marginBottom: 8,
              padding: '8px 12px',
            }}
          >
            <span>{sendError}</span>
            <button className="icon-btn" onClick={() => setSendError(null)} aria-label="Dismiss error">
              <X size={14} />
            </button>
          </div>
        )}

        {replyTo && (
          <div className="reply-banner">
            <div style={{ minWidth: 0 }}>
              <div style={{ fontWeight: 600, fontSize: 11.5, color: 'var(--accent)' }}>
                Replying to {replyTo.senderName}
              </div>
              <div
                style={{
                  color: 'var(--text-secondary)',
                  whiteSpace: 'nowrap',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                }}
              >
                {replyTo.body}
              </div>
            </div>
            <button className="icon-btn" onClick={() => setReplyTo(null)} aria-label="Cancel reply">
              <X size={14} />
            </button>
          </div>
        )}

        {showEmojiQuick && (
          <div
            style={{
              display: 'flex',
              gap: 6,
              marginBottom: 8,
              padding: '6px 10px',
              borderRadius: 12,
              background: 'var(--bg-surface-elevated)',
              border: '1px solid var(--border-hairline)',
              width: 'fit-content',
              boxShadow: 'var(--shadow-sm)',
            }}
          >
            {['👍', '❤️', '🔥', '😂', '🚀', '👏', '🙌', '✅', '👀', '🎉'].map((emoji) => (
              <button
                key={emoji}
                style={{ fontSize: 17, padding: '2px 4px', borderRadius: 6 }}
                onClick={() => {
                  setDraft((d) => d + emoji);
                  setShowEmojiQuick(false);
                  textareaRef.current?.focus();
                }}
              >
                {emoji}
              </button>
            ))}
          </div>
        )}

        <div className="composer-box">
          <button
            className="icon-btn"
            onClick={() => setShowEmojiQuick((v) => !v)}
            title="Insert emoji"
            type="button"
          >
            <Smile size={18} />
          </button>

          <textarea
            ref={textareaRef}
            id="composer-input"
            className="composer-textarea"
            rows={1}
            placeholder={`Message ${conversation.title} on ${platformMeta.shortName}…`}
            value={draft}
            onChange={handleInputResize}
            onKeyDown={handleKeyDown}
          />

          <button
            id="composer-send-btn"
            className="send-btn"
            onClick={() => void handleSubmit()}
            disabled={!draft.trim() || sending}
            title={`Send via ${platformMeta.name}`}
          >
            <ArrowUp size={17} strokeWidth={2.4} />
          </button>
        </div>
      </div>
    </main>
  );
}
