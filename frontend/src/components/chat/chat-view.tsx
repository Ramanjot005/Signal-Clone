"use client";

import {
  Fragment,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import {
  ArrowLeft,
  ChevronDown,
  Loader2,
  MessageSquarePlus,
  PanelRight,
  Phone,
  Search,
  Timer,
  Video,
  WifiOff,
  X,
} from "lucide-react";

import { MessageBubble } from "@/components/chat/message-bubble";
import { MessageComposer } from "@/components/chat/message-composer";
import { SignalLogo } from "@/components/common/signal-logo";
import { UserAvatar } from "@/components/common/user-avatar";
import { AttachmentPreviewModal } from "@/components/modals/attachment-preview-modal";
import { useAuth } from "@/components/providers/auth-provider";
import { useChat } from "@/components/providers/chat-provider";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  formatDateDivider,
  formatDisappearingTimer,
  formatLastSeenLabel,
  getConversationAvatar,
  getConversationTitle,
  getPeerUser,
} from "@/lib/conversation-helpers";
import type { Attachment, Message } from "@/types";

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
    editMessage,
    deleteMessage,
    pushToast,
  } = useChat();

  const [replyTo, setReplyTo] = useState<Message | null>(null);
  const [chatSearchOpen, setChatSearchOpen] = useState(false);
  const [chatSearchQuery, setChatSearchQuery] = useState("");
  const [previewAttachment, setPreviewAttachment] =
    useState<Attachment | null>(null);
  const [highlightedId, setHighlightedId] = useState<string | null>(null);
  const [showScrollBottom, setShowScrollBottom] = useState(false);

  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const prevConvIdRef = useRef<string | null>(null);
  const prevLastMsgIdRef = useRef<string | null>(null);

  const currentUserId = user?.id ?? "";
  const convId = activeConversation?.id ?? null;
  const messages = convId ? (messagesByConv[convId] ?? []) : [];
  const pagination = convId ? paginationByConv[convId] : undefined;
  const typingUsers = convId ? (typingByConv[convId] ?? []) : [];
  const lastMsgId = messages.length > 0 ? messages[messages.length - 1].id : null;

  useEffect(() => {
    const convChanged = prevConvIdRef.current !== convId;
    const newTailMessage = lastMsgId !== null && prevLastMsgIdRef.current !== lastMsgId;
    prevConvIdRef.current = convId;
    prevLastMsgIdRef.current = lastMsgId;

    if (convChanged || newTailMessage || typingUsers.length > 0) {
      messagesEndRef.current?.scrollIntoView({
        behavior: convChanged ? "auto" : "smooth",
      });
    }
  }, [convId, lastMsgId, typingUsers.length]);

  const handleToggleReaction = useCallback(
    (id: string, emoji: string) => {
      void toggleReaction(id, emoji);
    },
    [toggleReaction]
  );

  const handleClearReply = useCallback(() => {
    setReplyTo(null);
  }, []);

  const handleComposerError = useCallback(
    (title: string, body: string) => {
      pushToast({ title, body, variant: "error" });
    },
    [pushToast]
  );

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

  const handleJumpToMessage = useCallback(
    (targetId: string) => {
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
    },
    [pushToast]
  );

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

  function notifyCallPlaceholder(kind: "Voice" | "Video") {
    pushToast({
      title: `${kind} calling — Coming Soon`,
      body: `${kind} calls are not implemented yet in this Signal web clone.`,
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
          {activeConversation.disappearing_timer_seconds ? (
            <button
              type="button"
              onClick={onOpenInfoDrawer}
              title={`Disappearing messages: ${formatDisappearingTimer(activeConversation.disappearing_timer_seconds)}`}
              className="mr-1 inline-flex items-center gap-1 rounded-full border border-border bg-muted/60 px-2 py-0.5 text-[11px] font-medium text-muted-foreground hover:bg-muted hover:text-foreground"
            >
              <Timer className="size-3 text-[var(--signal-blue)]" />
              <span>
                {formatDisappearingTimer(
                  activeConversation.disappearing_timer_seconds,
                  true
                )}
              </span>
            </button>
          ) : null}

          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label="Video call (Coming Soon)"
            title="Video calls — Coming Soon"
            onClick={() => notifyCallPlaceholder("Video")}
            className="rounded-lg text-muted-foreground/75 hover:text-foreground"
          >
            <Video className="size-4" />
          </Button>

          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label="Voice call (Coming Soon)"
            title="Voice calls — Coming Soon"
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
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                e.stopPropagation();
                setChatSearchOpen(false);
                setChatSearchQuery("");
              }
            }}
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
                  onToggleReaction={handleToggleReaction}
                  onEdit={editMessage}
                  onDelete={deleteMessage}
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
      <MessageComposer
        conversationId={activeConversation.id}
        replyTo={replyTo}
        onClearReply={handleClearReply}
        onSendMessage={sendMessage}
        onSendTyping={sendTyping}
        onError={handleComposerError}
      />

      <AttachmentPreviewModal
        attachment={previewAttachment}
        onClose={() => setPreviewAttachment(null)}
      />
    </div>
  );
}
