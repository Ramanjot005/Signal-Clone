"use client";

import {
  Fragment,
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type KeyboardEvent,
} from "react";
import {
  ArrowLeft,
  ChevronDown,
  FileText,
  Loader2,
  MessageSquarePlus,
  PanelRight,
  Paperclip,
  Phone,
  Search,
  SendHorizontal,
  Smile,
  Video,
  WifiOff,
  X,
} from "lucide-react";

import { MessageBubble } from "@/components/chat/message-bubble";
import { SignalLogo } from "@/components/common/signal-logo";
import { UserAvatar } from "@/components/common/user-avatar";
import { AttachmentPreviewModal } from "@/components/modals/attachment-preview-modal";
import { useAuth } from "@/components/providers/auth-provider";
import { useChat } from "@/components/providers/chat-provider";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ApiError, attachmentsApi, resolveMediaUrl } from "@/lib/api";
import {
  formatDateDivider,
  formatFileSize,
  formatLastSeenLabel,
  getConversationAvatar,
  getConversationTitle,
  getPeerUser,
} from "@/lib/conversation-helpers";
import type { Attachment, Message } from "@/types";

const COMPOSER_EMOJIS = [
  "😀",
  "😂",
  "😊",
  "😍",
  "❤️",
  "👍",
  "🙏",
  "🎉",
  "🔥",
  "👀",
  "👏",
  "🤔",
];

interface ChatViewProps {
  infoDrawerOpen: boolean;
  onOpenInfoDrawer: () => void;
  onNewChat: () => void;
}

export function ChatView({
  infoDrawerOpen,
  onOpenInfoDrawer,
  onNewChat,
}: ChatViewProps) {
  const { user } = useAuth();
  const {
    activeConversation,
    messagesByConv,
    paginationByConv,
    typingByConv,
    wsStatus,
    selectConversation,
    loadOlderMessages,
    sendMessage,
    sendTyping,
    toggleReaction,
    pushToast,
  } = useChat();

  const [draft, setDraft] = useState("");
  const [replyTo, setReplyTo] = useState<Message | null>(null);
  const [stagedAttachments, setStagedAttachments] = useState<Attachment[]>([]);
  const [uploading, setUploading] = useState(false);
  const [emojiOpen, setEmojiOpen] = useState(false);
  const [chatSearchOpen, setChatSearchOpen] = useState(false);
  const [chatSearchQuery, setChatSearchQuery] = useState("");
  const [previewAttachment, setPreviewAttachment] =
    useState<Attachment | null>(null);
  const [highlightedId, setHighlightedId] = useState<string | null>(null);
  const [showScrollBottom, setShowScrollBottom] = useState(false);

  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const typingTimeoutRef = useRef<number | null>(null);
  const isTypingRef = useRef(false);

  const currentUserId = user?.id ?? "";
  const convId = activeConversation?.id ?? null;
  const messages = convId ? (messagesByConv[convId] ?? []) : [];
  const pagination = convId ? paginationByConv[convId] : undefined;
  const typingUsers = convId ? (typingByConv[convId] ?? []) : [];

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [convId, messages.length, typingUsers.length]);

  useEffect(() => {
    return () => {
      if (typingTimeoutRef.current) {
        window.clearTimeout(typingTimeoutRef.current);
      }
      if (isTypingRef.current && convId) {
        isTypingRef.current = false;
        sendTyping(convId, false);
      }
    };
  }, [convId, sendTyping]);

  function handleScroll() {
    const el = scrollContainerRef.current;
    if (!el) return;
    const distanceFromBottom =
      el.scrollHeight - el.scrollTop - el.clientHeight;
    setShowScrollBottom(distanceFromBottom > 240);
  }

  function scrollToLatest() {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }

  function handleJumpToMessage(targetId: string) {
    const el = document.getElementById(`msg-${targetId}`);
    if (!el) {
      pushToast({
        title: "Original message not loaded",
        body: "Load older messages to view the quoted message.",
      });
      return;
    }
    el.scrollIntoView({ behavior: "smooth", block: "center" });
    setHighlightedId(targetId);
    window.setTimeout(() => {
      setHighlightedId((prev) => (prev === targetId ? null : prev));
    }, 1800);
  }

  if (!activeConversation) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center p-8 text-center">
        <div className="max-w-sm space-y-4">
          <div className="mx-auto flex justify-center">
            <SignalLogo className="size-16 rounded-2xl" />
          </div>
          <div className="space-y-1.5">
            <h1 className="text-xl font-semibold tracking-tight">
              Signal Desktop
            </h1>
            <p className="text-sm leading-relaxed text-muted-foreground">
              Select a conversation from the sidebar or start a new direct or
              group chat.
            </p>
          </div>
          <Button
            type="button"
            onClick={onNewChat}
            className="h-10 rounded-xl bg-[var(--signal-blue)] px-5 text-white hover:bg-[var(--signal-blue-hover)]"
          >
            <MessageSquarePlus className="size-4" />
            <span>New Message</span>
          </Button>
        </div>
      </div>
    );
  }

  const title = getConversationTitle(activeConversation, currentUserId);
  const avatarUrl = getConversationAvatar(activeConversation, currentUserId);
  const peer = getPeerUser(activeConversation, currentUserId);

  const typingNames = typingUsers
    .map(
      (uid) =>
        activeConversation.members.find((m) => m.user_id === uid)?.user
          .display_name
    )
    .filter(Boolean) as string[];

  let subtitle = "";
  if (typingNames.length > 0) {
    subtitle =
      activeConversation.type === "group"
        ? `${typingNames.join(", ")} typing...`
        : "typing...";
  } else if (activeConversation.type === "group") {
    subtitle = `${activeConversation.members.length} members`;
  } else if (peer) {
    subtitle = peer.is_online
      ? "Online"
      : formatLastSeenLabel(peer.last_seen_at);
  }

  const visibleMessages = chatSearchQuery.trim()
    ? messages.filter((m) =>
        (m.content ?? "")
          .toLowerCase()
          .includes(chatSearchQuery.trim().toLowerCase())
      )
    : messages;

  async function handleFileSelect(e: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(e.target.files ?? []);
    e.target.value = "";
    if (files.length === 0) return;

    setUploading(true);
    try {
      const uploaded = await Promise.all(
        files.map((file) => attachmentsApi.upload(file))
      );
      setStagedAttachments((prev) => [...prev, ...uploaded]);
    } catch (err) {
      pushToast({
        title: "Upload failed",
        body:
          err instanceof ApiError
            ? err.message
            : "Could not upload attachment.",
        variant: "error",
      });
    } finally {
      setUploading(false);
    }
  }

  function handleDraftChange(value: string) {
    setDraft(value);
    if (!convId) return;

    if (value.trim().length > 0) {
      if (!isTypingRef.current) {
        isTypingRef.current = true;
        sendTyping(convId, true);
      }
      if (typingTimeoutRef.current) {
        window.clearTimeout(typingTimeoutRef.current);
      }
      typingTimeoutRef.current = window.setTimeout(() => {
        isTypingRef.current = false;
        sendTyping(convId, false);
      }, 2500);
    } else if (isTypingRef.current) {
      isTypingRef.current = false;
      sendTyping(convId, false);
    }
  }

  async function handleSend() {
    if (!convId || uploading) return;
    const text = draft.trim();
    if (!text && stagedAttachments.length === 0) return;

    const currentAttachments = stagedAttachments;
    const currentReply = replyTo;

    setDraft("");
    setStagedAttachments([]);
    setReplyTo(null);
    setEmojiOpen(false);

    if (isTypingRef.current) {
      isTypingRef.current = false;
      sendTyping(convId, false);
    }

    await sendMessage(convId, {
      content: text,
      attachments: currentAttachments,
      replyTo: currentReply,
    });
  }

  function handleKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      void handleSend();
    }
  }

  function notifyCallPlaceholder(kind: "Voice" | "Video") {
    pushToast({
      title: `${kind} calling unavailable`,
      body: `${kind} calls are a UI placeholder in this web demo.`,
    });
  }

  return (
    <div className="relative flex h-full flex-col">
      {/* Signal Desktop Chat Header */}
      <header className="flex h-16 shrink-0 items-center justify-between gap-3 border-b border-border bg-card/90 px-4 backdrop-blur-xs">
        <div className="flex min-w-0 items-center gap-3">
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label="Back to chats"
            onClick={() => void selectConversation(null)}
            className="md:hidden"
          >
            <ArrowLeft className="size-4" />
          </Button>

          <button
            type="button"
            onClick={onOpenInfoDrawer}
            className="flex min-w-0 items-center gap-3 rounded-xl py-1 pr-2 text-left transition-colors hover:bg-muted/50"
          >
            <UserAvatar
              name={title}
              avatarUrl={avatarUrl}
              isOnline={peer?.is_online ?? false}
              showPresence={activeConversation.type === "direct"}
            />

            <div className="min-w-0">
              <h2 className="truncate text-[14.5px] font-semibold">{title}</h2>
              <p
                className={
                  typingNames.length > 0
                    ? "truncate text-xs font-medium text-[var(--signal-blue)]"
                    : "truncate text-xs text-muted-foreground"
                }
              >
                {subtitle}
              </p>
            </div>
          </button>
        </div>

        <div className="flex items-center gap-1">
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label="Video call (unavailable placeholder)"
            title="Video calling unavailable in this web clone"
            onClick={() => notifyCallPlaceholder("Video")}
            className="rounded-lg text-muted-foreground/75 hover:text-foreground"
          >
            <Video className="size-4" />
          </Button>

          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label="Voice call (unavailable placeholder)"
            title="Voice calling unavailable in this web clone"
            onClick={() => notifyCallPlaceholder("Voice")}
            className="rounded-lg text-muted-foreground/75 hover:text-foreground"
          >
            <Phone className="size-4" />
          </Button>

          <div className="mx-1 h-4 w-px bg-border" />

          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label="Search in conversation"
            title="Search in conversation"
            onClick={() => {
              setChatSearchOpen((o) => !o);
              setChatSearchQuery("");
            }}
            className={
              chatSearchOpen
                ? "rounded-lg bg-accent text-[var(--signal-blue)]"
                : "rounded-lg text-muted-foreground hover:text-foreground"
            }
          >
            <Search className="size-4" />
          </Button>

          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label="Conversation info"
            title="Conversation details"
            onClick={onOpenInfoDrawer}
            className={
              infoDrawerOpen
                ? "rounded-lg bg-accent text-[var(--signal-blue)]"
                : "rounded-lg text-muted-foreground hover:text-foreground"
            }
          >
            <PanelRight className="size-4" />
          </Button>
        </div>
      </header>

      {/* Reconnecting Banner */}
      {wsStatus === "reconnecting" ? (
        <div className="flex items-center justify-center gap-2 border-b border-amber-500/20 bg-amber-500/12 px-3 py-1.5 text-xs font-medium text-amber-700 dark:text-amber-300">
          <WifiOff className="size-3.5" />
          <span>
            Connection interrupted — reconnecting and syncing missed messages...
          </span>
        </div>
      ) : null}

      {/* In-Chat Search Bar */}
      {chatSearchOpen ? (
        <div className="flex items-center gap-2 border-b border-border bg-muted/40 px-4 py-2">
          <Search className="size-3.5 text-muted-foreground" />
          <Input
            placeholder="Search loaded messages..."
            value={chatSearchQuery}
            onChange={(e) => setChatSearchQuery(e.target.value)}
            className="h-8 border-0 bg-transparent px-1 text-xs focus-visible:ring-0"
            autoFocus
          />
          {chatSearchQuery.trim() ? (
            <span className="shrink-0 text-[11px] text-muted-foreground">
              {visibleMessages.length} match
              {visibleMessages.length === 1 ? "" : "es"}
            </span>
          ) : null}
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            aria-label="Close message search"
            onClick={() => {
              setChatSearchOpen(false);
              setChatSearchQuery("");
            }}
          >
            <X className="size-3.5" />
          </Button>
        </div>
      ) : null}

      {/* Message List */}
      <div
        ref={scrollContainerRef}
        onScroll={handleScroll}
        className="flex-1 overflow-y-auto px-4 py-4 md:px-6"
      >
        {pagination?.hasMore ? (
          <div className="mb-4 flex justify-center">
            <Button
              type="button"
              variant="outline"
              size="xs"
              disabled={pagination.loading}
              onClick={() => void loadOlderMessages(activeConversation.id)}
              className="rounded-full"
            >
              {pagination.loading ? (
                <Loader2 className="size-3 animate-spin" />
              ) : (
                "Load older messages"
              )}
            </Button>
          </div>
        ) : null}

        {pagination?.loading && messages.length === 0 ? (
          <div className="flex items-center justify-center py-12 text-muted-foreground">
            <Loader2 className="size-5 animate-spin" />
          </div>
        ) : visibleMessages.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-16 text-center">
            <p className="text-sm font-medium">
              {chatSearchQuery.trim()
                ? "No matching messages"
                : "No messages yet"}
            </p>
            <p className="mt-1 text-xs text-muted-foreground">
              {chatSearchQuery.trim()
                ? "Try a different keyword."
                : "Say hello to start the conversation."}
            </p>
          </div>
        ) : (
          visibleMessages.map((msg, index) => {
            const prev = index > 0 ? visibleMessages[index - 1] : null;
            const msgDay = new Date(msg.created_at).toDateString();
            const prevDay = prev
              ? new Date(prev.created_at).toDateString()
              : null;
            const showDateDivider = msgDay !== prevDay;
            const showSenderHeader =
              !prev ||
              showDateDivider ||
              prev.message_type === "system" ||
              prev.sender_id !== msg.sender_id;

            return (
              <Fragment key={msg.id}>
                {showDateDivider ? (
                  <div className="my-4 flex justify-center">
                    <span className="rounded-full bg-muted px-3 py-0.5 text-[11px] font-medium text-muted-foreground">
                      {formatDateDivider(msg.created_at)}
                    </span>
                  </div>
                ) : null}
                <MessageBubble
                  message={msg}
                  isOwn={msg.sender_id === currentUserId}
                  isGroup={activeConversation.type === "group"}
                  showSenderHeader={showSenderHeader}
                  isHighlighted={highlightedId === msg.id}
                  currentUserId={currentUserId}
                  onReply={setReplyTo}
                  onToggleReaction={(id, emoji) =>
                    void toggleReaction(id, emoji)
                  }
                  onPreviewAttachment={setPreviewAttachment}
                  onJumpToMessage={handleJumpToMessage}
                />
              </Fragment>
            );
          })
        )}

        {typingNames.length > 0 ? (
          <div className="mt-3 flex items-center gap-2">
            <div className="flex items-center gap-1 rounded-[18px] rounded-bl-[5px] bg-[var(--signal-bubble-in)] px-3.5 py-2.5">
              <span className="size-1.5 animate-bounce rounded-full bg-muted-foreground [animation-delay:-0.3s]" />
              <span className="size-1.5 animate-bounce rounded-full bg-muted-foreground [animation-delay:-0.15s]" />
              <span className="size-1.5 animate-bounce rounded-full bg-muted-foreground" />
            </div>
          </div>
        ) : null}

        <div ref={messagesEndRef} />
      </div>

      {/* Scroll-to-latest Floating Button */}
      {showScrollBottom ? (
        <button
          type="button"
          onClick={scrollToLatest}
          aria-label="Scroll to latest messages"
          className="absolute right-5 bottom-20 z-20 flex size-9 items-center justify-center rounded-full border border-border bg-card text-foreground shadow-md transition-transform hover:scale-105"
        >
          <ChevronDown className="size-4" />
        </button>
      ) : null}

      {/* Message Composer */}
      <footer className="border-t border-border bg-card/80 px-4 py-3">
        {replyTo ? (
          <div className="mb-2 flex items-center justify-between rounded-xl border-l-[3px] border-[var(--signal-blue)] bg-muted/60 px-3 py-1.5 text-xs">
            <div className="min-w-0">
              <p className="font-semibold text-[var(--signal-blue)]">
                Replying to {replyTo.sender_name}
              </p>
              <p className="truncate text-muted-foreground">
                {replyTo.content || "Attachment"}
              </p>
            </div>
            <button
              type="button"
              aria-label="Cancel reply"
              onClick={() => setReplyTo(null)}
              className="rounded-md p-1 text-muted-foreground hover:text-foreground"
            >
              <X className="size-3.5" />
            </button>
          </div>
        ) : null}

        {stagedAttachments.length > 0 || uploading ? (
          <div className="mb-2 flex flex-wrap items-center gap-2">
            {stagedAttachments.map((att) => {
              const isImage = att.mime_type.startsWith("image/");
              const url = resolveMediaUrl(att.url);
              return (
                <div
                  key={att.id}
                  className="flex items-center gap-2 rounded-xl border border-border bg-muted/70 px-2.5 py-1.5 text-xs"
                >
                  {isImage && url ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={url}
                      alt={att.file_name}
                      className="size-7 rounded-md object-cover"
                    />
                  ) : (
                    <FileText className="size-4 text-muted-foreground" />
                  )}
                  <div className="min-w-0">
                    <p className="max-w-36 truncate font-medium">
                      {att.file_name}
                    </p>
                    <p className="text-[10px] text-muted-foreground">
                      {formatFileSize(att.file_size)}
                    </p>
                  </div>
                  <button
                    type="button"
                    aria-label={`Remove ${att.file_name}`}
                    onClick={() =>
                      setStagedAttachments((prev) =>
                        prev.filter((a) => a.id !== att.id)
                      )
                    }
                    className="rounded-full p-0.5 text-muted-foreground hover:text-destructive"
                  >
                    <X className="size-3.5" />
                  </button>
                </div>
              );
            })}
            {uploading ? (
              <div className="flex items-center gap-1.5 rounded-xl border border-border bg-muted/50 px-3 py-1.5 text-xs text-muted-foreground">
                <Loader2 className="size-3.5 animate-spin" />
                <span>Uploading...</span>
              </div>
            ) : null}
          </div>
        ) : null}

        <div className="relative flex items-end gap-2">
          <label
            title="Attach image or file"
            className="flex size-10 shrink-0 cursor-pointer items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
          >
            {uploading ? (
              <Loader2 className="size-5 animate-spin" />
            ) : (
              <Paperclip className="size-5" />
            )}
            <input
              type="file"
              multiple
              disabled={uploading}
              className="sr-only"
              onChange={handleFileSelect}
            />
          </label>

          <div className="relative flex-1">
            {emojiOpen ? (
              <div className="absolute bottom-12 left-0 z-20 grid grid-cols-6 gap-1 rounded-2xl border border-border bg-card p-2 shadow-lg">
                {COMPOSER_EMOJIS.map((emoji) => (
                  <button
                    key={emoji}
                    type="button"
                    onClick={() => {
                      setDraft((prev) => prev + emoji);
                      setEmojiOpen(false);
                    }}
                    className="rounded-lg p-1.5 text-lg leading-none hover:bg-muted"
                  >
                    {emoji}
                  </button>
                ))}
              </div>
            ) : null}

            <div className="flex items-end rounded-2xl border border-border bg-background px-3 py-1.5 focus-within:border-[var(--signal-blue)] focus-within:ring-2 focus-within:ring-[var(--signal-blue)]/20">
              <button
                type="button"
                aria-label="Insert emoji"
                onClick={() => setEmojiOpen((o) => !o)}
                className="mr-2 mb-1 text-muted-foreground hover:text-foreground"
              >
                <Smile className="size-5" />
              </button>

              <textarea
                rows={1}
                placeholder="Signal message"
                value={draft}
                onChange={(e) => handleDraftChange(e.target.value)}
                onKeyDown={handleKeyDown}
                className="max-h-32 min-h-7 flex-1 resize-none bg-transparent py-1 text-sm outline-none placeholder:text-muted-foreground"
              />
            </div>
          </div>

          <Button
            type="button"
            size="icon"
            aria-label="Send message"
            disabled={
              uploading || (!draft.trim() && stagedAttachments.length === 0)
            }
            onClick={() => void handleSend()}
            className="size-10 shrink-0 rounded-full bg-[var(--signal-blue)] text-white hover:bg-[var(--signal-blue-hover)] disabled:opacity-40"
          >
            <SendHorizontal className="size-4" />
          </Button>
        </div>
      </footer>

      <AttachmentPreviewModal
        attachment={previewAttachment}
        onClose={() => setPreviewAttachment(null)}
      />
    </div>
  );
}
