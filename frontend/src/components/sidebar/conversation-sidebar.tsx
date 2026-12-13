"use client";

import { useEffect, useState } from "react";
import {
  Loader2,
  Search,
  SquarePen,
  UsersRound,
  X,
} from "lucide-react";

import { MessageStatusIcon } from "@/components/chat/message-status-icon";
import { SignalLogo } from "@/components/common/signal-logo";
import { UserAvatar } from "@/components/common/user-avatar";
import { useAuth } from "@/components/providers/auth-provider";
import { useChat } from "@/components/providers/chat-provider";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { messagesApi } from "@/lib/api";
import {
  formatShortTime,
  getConversationAvatar,
  getConversationTitle,
  getPeerUser,
} from "@/lib/conversation-helpers";
import { cn } from "@/lib/utils";
import type { Message } from "@/types";

interface ConversationSidebarProps {
  onNewChat: () => void;
  onNewGroup: () => void;
}

export function ConversationSidebar({
  onNewChat,
  onNewGroup,
}: ConversationSidebarProps) {
  const { user } = useAuth();
  const {
    conversations,
    loadingConversations,
    activeConversationId,
    typingByConv,
    selectConversation,
  } = useChat();

  const [query, setQuery] = useState("");
  const [filterMode, setFilterMode] = useState<"all" | "unread">("all");
  const [messageHits, setMessageHits] = useState<Message[]>([]);
  const [searchingMessages, setSearchingMessages] = useState(false);

  const currentUserId = user?.id ?? "";

  useEffect(() => {
    const trimmed = query.trim();
    if (trimmed.length < 2) {
      return;
    }

    let active = true;
    const timer = window.setTimeout(async () => {
      setSearchingMessages(true);
      try {
        const hits = await messagesApi.search(trimmed);
        if (active) setMessageHits(hits);
      } catch {
        if (active) setMessageHits([]);
      } finally {
        if (active) setSearchingMessages(false);
      }
    }, 250);

    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [query]);

  const filteredConversations = conversations.filter((conv) => {
    if (filterMode === "unread" && conv.unread_count === 0) {
      return false;
    }
    const q = query.trim().toLowerCase();
    if (!q) return true;
    const title = getConversationTitle(conv, currentUserId).toLowerCase();
    const preview = (conv.last_message?.content ?? "").toLowerCase();
    return title.includes(q) || preview.includes(q);
  });

  const unreadConversationCount = conversations.filter(
    (c) => c.unread_count > 0
  ).length;

  return (
    <div className="flex h-full flex-col">
      {/* Sidebar Header */}
      <div className="space-y-3 border-b border-border px-4 pt-3.5 pb-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <SignalLogo className="size-7 rounded-lg" />
            <h2 className="text-lg font-semibold tracking-tight">Chats</h2>
          </div>

          <div className="flex items-center gap-1">
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label="New group"
              title="New Group"
              onClick={onNewGroup}
              className="rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground"
            >
              <UsersRound className="size-4" />
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label="New message"
              title="New Message"
              onClick={onNewChat}
              className="rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground"
            >
              <SquarePen className="size-4" />
            </Button>
          </div>
        </div>

        {/* Search Input */}
        <div className="relative">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input
            id="sidebar-chat-search"
            placeholder="Search (Ctrl+K)"
            value={query}
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                setQuery("");
                setMessageHits([]);
                e.currentTarget.blur();
              }
            }}
            onChange={(e) => {
              const next = e.target.value;
              setQuery(next);
              if (next.trim().length < 2) {
                setMessageHits([]);
              }
            }}
            className="h-8 rounded-full border-transparent bg-muted/80 pr-8 pl-8.5 text-xs focus-visible:border-border focus-visible:bg-background"
          />
          {query ? (
            <button
              type="button"
              aria-label="Clear search"
              onClick={() => {
                setQuery("");
                setMessageHits([]);
              }}
              className="absolute top-1/2 right-2.5 -translate-y-1/2 rounded-full p-0.5 text-muted-foreground hover:text-foreground"
            >
              <X className="size-3.5" />
            </button>
          ) : null}
        </div>

        {/* Filter Pills */}
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setFilterMode("all")}
            className={cn(
              "rounded-full px-2.5 py-0.5 text-[11px] font-medium transition-colors",
              filterMode === "all"
                ? "bg-[var(--signal-blue)] text-white"
                : "bg-muted text-muted-foreground hover:text-foreground"
            )}
          >
            All ({conversations.length})
          </button>
          <button
            type="button"
            onClick={() => setFilterMode("unread")}
            className={cn(
              "rounded-full px-2.5 py-0.5 text-[11px] font-medium transition-colors",
              filterMode === "unread"
                ? "bg-[var(--signal-blue)] text-white"
                : "bg-muted text-muted-foreground hover:text-foreground"
            )}
          >
            Unread ({unreadConversationCount})
          </button>
        </div>
      </div>

      {/* Conversation List */}
      <div className="flex-1 overflow-y-auto p-2">
        {loadingConversations ? (
          <div className="flex items-center justify-center py-12 text-muted-foreground">
            <Loader2 className="size-5 animate-spin" />
          </div>
        ) : filteredConversations.length === 0 && messageHits.length === 0 ? (
          <div className="px-4 py-12 text-center">
            <p className="text-sm font-medium">
              {query.trim()
                ? "No matching chats or messages"
                : filterMode === "unread"
                  ? "No unread conversations"
                  : "No conversations yet"}
            </p>
            <p className="mt-1 text-xs text-muted-foreground">
              {query.trim()
                ? "Try searching a different contact or keyword."
                : filterMode === "unread"
                  ? "You are all caught up."
                  : "Start a new 1:1 or group conversation using the compose icon above."}
            </p>
          </div>
        ) : (
          <div className="space-y-0.5">
            {filteredConversations.map((conv) => {
              const title = getConversationTitle(conv, currentUserId);
              const avatarUrl = getConversationAvatar(conv, currentUserId);
              const peer = getPeerUser(conv, currentUserId);
              const isSelected = conv.id === activeConversationId;
              const typingIds = typingByConv[conv.id] ?? [];
              const lastMsg = conv.last_message;
              const isOwnLast = lastMsg?.sender_id === currentUserId;

              let previewText = "No messages yet";
              if (typingIds.length > 0) {
                previewText = "typing...";
              } else if (lastMsg) {
                const body = lastMsg.is_deleted
                  ? "Message deleted"
                  : lastMsg.content ||
                    (lastMsg.attachments.length > 0
                      ? `Attachment: ${lastMsg.attachments[0].file_name}`
                      : "");
                if (lastMsg.message_type === "system") {
                  previewText = body;
                } else if (conv.type === "group") {
                  const prefix = isOwnLast
                    ? "You"
                    : lastMsg.sender_name.split(" ")[0];
                  previewText = `${prefix}: ${body}`;
                } else {
                  previewText = body;
                }
              }

              return (
                <button
                  key={conv.id}
                  type="button"
                  onClick={() => void selectConversation(conv.id)}
                  className={cn(
                    "flex w-full items-center gap-3 rounded-xl px-2.5 py-2.5 text-left transition-colors",
                    isSelected
                      ? "bg-sidebar-accent ring-1 ring-border/70"
                      : "hover:bg-sidebar-accent/55"
                  )}
                >
                  <UserAvatar
                    name={title}
                    avatarUrl={avatarUrl}
                    isOnline={peer?.is_online ?? false}
                    showPresence={conv.type === "direct"}
                  />

                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className={cn(
                          "truncate text-[13.5px]",
                          conv.unread_count > 0 || isSelected
                            ? "font-semibold text-foreground"
                            : "font-medium text-foreground"
                        )}
                      >
                        {title}
                      </span>
                      <span
                        className={cn(
                          "shrink-0 text-[11px] tabular-nums",
                          conv.unread_count > 0
                            ? "font-semibold text-[var(--signal-blue)]"
                            : "text-muted-foreground"
                        )}
                      >
                        {formatShortTime(
                          lastMsg?.created_at ??
                            conv.last_message_at ??
                            conv.created_at
                        )}
                      </span>
                    </div>

                    <div className="mt-0.5 flex items-center justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-1">
                        {isOwnLast &&
                        lastMsg &&
                        lastMsg.message_type !== "system" &&
                        typingIds.length === 0 ? (
                          <MessageStatusIcon status={lastMsg.status} />
                        ) : null}
                        <p
                          className={cn(
                            "truncate text-xs",
                            typingIds.length > 0
                              ? "font-medium text-[var(--signal-blue)]"
                              : conv.unread_count > 0
                                ? "font-medium text-foreground"
                                : "text-muted-foreground"
                          )}
                        >
                          {previewText}
                        </p>
                      </div>

                      {conv.unread_count > 0 ? (
                        <span className="flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full bg-[var(--signal-blue)] px-1.5 text-[11px] font-semibold text-white">
                          {conv.unread_count}
                        </span>
                      ) : null}
                    </div>
                  </div>
                </button>
              );
            })}

            {query.trim().length >= 2 ? (
              <div className="mt-3 border-t border-border pt-3">
                <div className="flex items-center justify-between px-2 pb-1">
                  <span className="text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
                    Messages ({messageHits.length})
                  </span>
                  {searchingMessages ? (
                    <Loader2 className="size-3 animate-spin text-muted-foreground" />
                  ) : null}
                </div>

                {messageHits.map((hit) => {
                  const conv = conversations.find(
                    (c) => c.id === hit.conversation_id
                  );
                  const convName = conv
                    ? getConversationTitle(conv, currentUserId)
                    : "Conversation";
                  return (
                    <button
                      key={hit.id}
                      type="button"
                      onClick={() => void selectConversation(hit.conversation_id)}
                      className="flex w-full flex-col rounded-xl px-2.5 py-2 text-left hover:bg-sidebar-accent/70"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate text-xs font-semibold">
                          {convName}
                        </span>
                        <span className="text-[10px] text-muted-foreground">
                          {formatShortTime(hit.created_at)}
                        </span>
                      </div>
                      <p className="truncate text-xs text-muted-foreground">
                        {hit.sender_name}: {hit.content}
                      </p>
                    </button>
                  );
                })}
              </div>
            ) : null}
          </div>
        )}
      </div>
    </div>
  );
}
