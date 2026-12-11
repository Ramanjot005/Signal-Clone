"use client";

import { useState } from "react";
import { Download, FileText, Reply, SmilePlus } from "lucide-react";

import { MessageStatusIcon } from "@/components/chat/message-status-icon";
import { UserAvatar } from "@/components/common/user-avatar";
import { resolveMediaUrl } from "@/lib/api";
import { formatFileSize } from "@/lib/conversation-helpers";
import { cn } from "@/lib/utils";
import type { Message } from "@/types";

const QUICK_REACTIONS = ["👍", "❤️", "😂", "😮", "😢", "🙏"];

interface MessageBubbleProps {
  message: Message;
  isOwn: boolean;
  isGroup: boolean;
  showSenderHeader: boolean;
  currentUserId: string;
  onReply: (message: Message) => void;
  onToggleReaction: (messageId: string, emoji: string) => void;
}

export function MessageBubble({
  message,
  isOwn,
  isGroup,
  showSenderHeader,
  currentUserId,
  onReply,
  onToggleReaction,
}: MessageBubbleProps) {
  const [pickerOpen, setPickerOpen] = useState(false);

  if (message.message_type === "system") {
    return (
      <div className="my-2 flex justify-center">
        <span className="rounded-full bg-muted/80 px-3 py-1 text-xs text-muted-foreground">
          {message.content}
        </span>
      </div>
    );
  }

  const timeLabel = new Date(message.created_at).toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
  });

  // Group reactions by emoji
  const reactionSummary = new Map<
    string,
    { count: number; reactedByMe: boolean }
  >();
  for (const r of message.reactions) {
    const entry = reactionSummary.get(r.emoji) ?? {
      count: 0,
      reactedByMe: false,
    };
    entry.count += 1;
    if (r.user_id === currentUserId) {
      entry.reactedByMe = true;
    }
    reactionSummary.set(r.emoji, entry);
  }

  return (
    <div
      className={cn(
        "group relative flex items-end gap-2",
        isOwn ? "justify-end" : "justify-start",
        showSenderHeader ? "mt-3" : "mt-0.5"
      )}
    >
      {!isOwn && isGroup ? (
        <div className="w-7 shrink-0">
          {showSenderHeader ? (
            <UserAvatar
              name={message.sender_name}
              avatarUrl={message.sender_avatar_url}
              size="sm"
              className="size-7"
            />
          ) : null}
        </div>
      ) : null}

      <div
        className={cn(
          "relative flex max-w-[78%] min-w-0 flex-col md:max-w-[65%]",
          isOwn ? "items-end" : "items-start"
        )}
      >
        {/* Hover action toolbar */}
        <div
          className={cn(
            "absolute top-1 z-10 flex items-center gap-0.5 rounded-full border border-border bg-card/95 px-1 py-0.5 opacity-0 shadow-sm backdrop-blur-xs transition-opacity group-hover:opacity-100 focus-within:opacity-100",
            isOwn ? "right-full mr-2" : "left-full ml-2"
          )}
        >
          <button
            type="button"
            title="React"
            onClick={() => setPickerOpen((o) => !o)}
            className="rounded-full p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            <SmilePlus className="size-3.5" />
          </button>
          <button
            type="button"
            title="Reply"
            onClick={() => onReply(message)}
            className="rounded-full p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            <Reply className="size-3.5" />
          </button>
        </div>

        {pickerOpen ? (
          <div
            className={cn(
              "absolute -top-10 z-20 flex items-center gap-1 rounded-full border border-border bg-card px-2 py-1 shadow-md",
              isOwn ? "right-0" : "left-0"
            )}
          >
            {QUICK_REACTIONS.map((emoji) => (
              <button
                key={emoji}
                type="button"
                onClick={() => {
                  onToggleReaction(message.id, emoji);
                  setPickerOpen(false);
                }}
                className="rounded-full p-1 text-base leading-none transition-transform hover:scale-125"
              >
                {emoji}
              </button>
            ))}
          </div>
        ) : null}

        <div
          className={cn(
            "rounded-2xl px-3.5 py-2 text-sm shadow-xs",
            isOwn
              ? "rounded-br-md bg-[var(--signal-bubble-out)] text-[var(--signal-bubble-out-foreground)]"
              : "rounded-bl-md bg-[var(--signal-bubble-in)] text-[var(--signal-bubble-in-foreground)]"
          )}
        >
          {!isOwn && isGroup && showSenderHeader ? (
            <p className="mb-0.5 text-xs font-semibold text-[var(--signal-blue)]">
              {message.sender_name}
            </p>
          ) : null}

          {message.reply_to ? (
            <div
              className={cn(
                "mb-1.5 rounded-lg border-l-2 px-2.5 py-1 text-xs",
                isOwn
                  ? "border-white/70 bg-white/15 text-white/90"
                  : "border-[var(--signal-blue)] bg-background/60 text-foreground/80"
              )}
            >
              <p className="font-semibold">{message.reply_to.sender_name}</p>
              <p className="line-clamp-1 opacity-85">
                {message.reply_to.content || "Attachment"}
              </p>
            </div>
          ) : null}

          {message.attachments.length > 0 ? (
            <div className="mb-1.5 space-y-1.5">
              {message.attachments.map((att) => {
                const url = resolveMediaUrl(att.url) ?? "#";
                const isImage = att.mime_type.startsWith("image/");
                if (isImage) {
                  return (
                    <a
                      key={att.id}
                      href={url}
                      target="_blank"
                      rel="noreferrer"
                      className="block overflow-hidden rounded-xl"
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={url}
                        alt={att.file_name}
                        className="max-h-64 max-w-full rounded-xl object-cover"
                      />
                    </a>
                  );
                }
                return (
                  <a
                    key={att.id}
                    href={url}
                    download={att.file_name}
                    className={cn(
                      "flex items-center gap-2.5 rounded-xl px-2.5 py-2 text-xs transition-colors",
                      isOwn
                        ? "bg-white/15 hover:bg-white/20"
                        : "bg-background/70 hover:bg-background"
                    )}
                  >
                    <FileText className="size-4 shrink-0" />
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-medium">{att.file_name}</p>
                      <p className="opacity-75">
                        {formatFileSize(att.file_size)}
                      </p>
                    </div>
                    <Download className="size-4 shrink-0" />
                  </a>
                );
              })}
            </div>
          ) : null}

          {message.content ? (
            <p className="whitespace-pre-wrap break-words [overflow-wrap:anywhere] leading-relaxed">
              {message.content}
            </p>
          ) : null}

          <div
            className={cn(
              "mt-1 flex items-center justify-end gap-1 text-[10px]",
              isOwn ? "text-white/75" : "text-muted-foreground"
            )}
          >
            <span>{timeLabel}</span>
            {isOwn ? (
              <MessageStatusIcon status={message.status} onBlueBubble />
            ) : null}
          </div>
        </div>

        {reactionSummary.size > 0 ? (
          <div
            className={cn(
              "-mt-1.5 flex flex-wrap gap-1 px-1",
              isOwn ? "justify-end" : "justify-start"
            )}
          >
            {Array.from(reactionSummary.entries()).map(([emoji, info]) => (
              <button
                key={emoji}
                type="button"
                onClick={() => onToggleReaction(message.id, emoji)}
                className={cn(
                  "inline-flex items-center gap-1 rounded-full border px-1.5 py-0.5 text-xs shadow-xs transition-colors",
                  info.reactedByMe
                    ? "border-[var(--signal-blue)] bg-accent text-foreground"
                    : "border-border bg-card text-muted-foreground hover:bg-muted"
                )}
              >
                <span>{emoji}</span>
                {info.count > 1 ? (
                  <span className="text-[11px] font-medium">{info.count}</span>
                ) : null}
              </button>
            ))}
          </div>
        ) : null}
      </div>
    </div>
  );
}
