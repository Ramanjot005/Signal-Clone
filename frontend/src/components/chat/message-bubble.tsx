"use client";

import { memo, useState, type KeyboardEvent } from "react";
import {
  Ban,
  Check,
  Download,
  FileText,
  Pencil,
  Reply,
  SmilePlus,
  Timer,
  Trash2,
  X,
} from "lucide-react";

import { MessageStatusIcon } from "@/components/chat/message-status-icon";
import { UserAvatar } from "@/components/common/user-avatar";
import { resolveMediaUrl } from "@/lib/api";
import { formatFileSize } from "@/lib/conversation-helpers";
import { cn } from "@/lib/utils";
import type { Attachment, Message } from "@/types";

const QUICK_REACTIONS = ["👍", "❤️", "😂", "😮", "😢", "🙏"];

const SENDER_NAME_COLORS = [
  "text-blue-600 dark:text-blue-400",
  "text-emerald-600 dark:text-emerald-400",
  "text-violet-600 dark:text-violet-400",
  "text-amber-600 dark:text-amber-400",
  "text-rose-600 dark:text-rose-400",
  "text-cyan-600 dark:text-cyan-400",
];

function getSenderColor(seed: string): string {
  let hash = 0;
  for (let i = 0; i < seed.length; i += 1) {
    hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  }
  return SENDER_NAME_COLORS[hash % SENDER_NAME_COLORS.length];
}

interface MessageBubbleProps {
  message: Message;
  isOwn: boolean;
  isGroup: boolean;
  showSenderHeader: boolean;
  isHighlighted?: boolean;
  currentUserId: string;
  onReply: (message: Message) => void;
  onToggleReaction: (messageId: string, emoji: string) => void;
  onEdit?: (messageId: string, content: string) => Promise<void>;
  onDelete?: (messageId: string) => Promise<void>;
  onPreviewAttachment: (attachment: Attachment) => void;
  onJumpToMessage?: (messageId: string) => void;
}

export const MessageBubble = memo(function MessageBubble({
  message,
  isOwn,
  isGroup,
  showSenderHeader,
  isHighlighted = false,
  currentUserId,
  onReply,
  onToggleReaction,
  onEdit,
  onDelete,
  onPreviewAttachment,
  onJumpToMessage,
}: MessageBubbleProps) {
  const [pickerOpen, setPickerOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  const [editDraft, setEditDraft] = useState("");
  const [savingEdit, setSavingEdit] = useState(false);

  if (message.message_type === "system") {
    return (
      <div className="my-2.5 flex justify-center">
        <span className="rounded-full bg-muted px-3 py-1 text-[11px] font-medium text-muted-foreground">
          {message.content}
        </span>
      </div>
    );
  }

  const timeLabel = new Date(message.created_at).toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
  });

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

  const isOptimistic = message.id.startsWith("optimistic-");
  const canModify = isOwn && !message.is_deleted && !isOptimistic;

  function startEdit() {
    setEditDraft(message.content ?? "");
    setEditing(true);
    setPickerOpen(false);
  }

  async function saveEdit() {
    const cleaned = editDraft.trim();
    if (!cleaned || !onEdit) {
      setEditing(false);
      return;
    }
    if (cleaned === (message.content ?? "").trim()) {
      setEditing(false);
      return;
    }
    setSavingEdit(true);
    try {
      await onEdit(message.id, cleaned);
      setEditing(false);
    } finally {
      setSavingEdit(false);
    }
  }

  function handleEditKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      void saveEdit();
    } else if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      setEditing(false);
    }
  }

  return (
    <div
      id={`msg-${message.id}`}
      className={cn(
        "group relative flex items-end gap-2 rounded-xl px-1 transition-colors",
        isOwn ? "justify-end" : "justify-start",
        showSenderHeader ? "mt-3" : "mt-0.5",
        isHighlighted && "bg-[var(--signal-blue)]/10"
      )}
    >
      {!isOwn && isGroup ? (
        <div className="w-8 shrink-0">
          {showSenderHeader ? (
            <UserAvatar
              name={message.sender_name}
              avatarUrl={message.sender_avatar_url}
              size="sm"
            />
          ) : null}
        </div>
      ) : null}

      <div
        className={cn(
          "relative flex max-w-[78%] min-w-0 flex-col md:max-w-[64%]",
          isOwn ? "items-end" : "items-start"
        )}
      >
        {/* Hover/Focus Action Toolbar */}
        {!message.is_deleted && !editing ? (
          <div
            className={cn(
              "absolute top-1 z-10 flex items-center gap-0.5 rounded-full border border-border bg-card/95 px-1 py-0.5 opacity-0 shadow-sm backdrop-blur-xs transition-opacity group-hover:opacity-100 focus-within:opacity-100",
              isOwn ? "right-full mr-2" : "left-full ml-2"
            )}
          >
            <button
              type="button"
              title="React"
              aria-label="Add reaction"
              onClick={() => setPickerOpen((o) => !o)}
              className="rounded-full p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
            >
              <SmilePlus className="size-3.5" />
            </button>
            <button
              type="button"
              title="Reply"
              aria-label="Reply to message"
              onClick={() => onReply(message)}
              className="rounded-full p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
            >
              <Reply className="size-3.5" />
            </button>
            {canModify && message.content !== null && onEdit ? (
              <button
                type="button"
                title="Edit message"
                aria-label="Edit message"
                onClick={startEdit}
                className="rounded-full p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
              >
                <Pencil className="size-3.5" />
              </button>
            ) : null}
            {canModify && onDelete ? (
              <button
                type="button"
                title="Delete message"
                aria-label="Delete message"
                onClick={() => void onDelete(message.id)}
                className="rounded-full p-1 text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
              >
                <Trash2 className="size-3.5" />
              </button>
            ) : null}
          </div>
        ) : null}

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
            "rounded-[18px] px-3.5 py-2 text-[14px] shadow-2xs",
            isOwn
              ? "rounded-br-[5px] bg-[var(--signal-bubble-out)] text-[var(--signal-bubble-out-foreground)]"
              : "rounded-bl-[5px] bg-[var(--signal-bubble-in)] text-[var(--signal-bubble-in-foreground)]"
          )}
        >
          {!isOwn && isGroup && showSenderHeader ? (
            <p
              className={cn(
                "mb-0.5 text-xs font-semibold",
                getSenderColor(message.sender_id ?? message.sender_name)
              )}
            >
              {message.sender_name}
            </p>
          ) : null}

          {message.reply_to ? (
            <button
              type="button"
              onClick={() =>
                message.reply_to && onJumpToMessage?.(message.reply_to.id)
              }
              className={cn(
                "mb-1.5 block w-full rounded-lg border-l-[3px] px-2.5 py-1 text-left text-xs transition-opacity hover:opacity-90",
                isOwn
                  ? "border-white/80 bg-white/15 text-white/95"
                  : "border-[var(--signal-blue)] bg-background/70 text-foreground/85"
              )}
            >
              <p className="font-semibold">{message.reply_to.sender_name}</p>
              <p className="line-clamp-1 opacity-85">
                {message.reply_to.is_deleted
                  ? "Deleted message"
                  : message.reply_to.content || "Attachment"}
              </p>
            </button>
          ) : null}

          {message.is_deleted ? (
            <p className="flex items-center gap-1.5 text-[13px] italic opacity-75">
              <Ban className="size-3.5 shrink-0" />
              <span>This message was deleted</span>
            </p>
          ) : (
            <>
              {message.attachments.length > 0 ? (
                <div className="mb-1.5 space-y-1.5">
                  {message.attachments.map((att) => {
                    const url = resolveMediaUrl(att.url) ?? "#";
                    const isImage = att.mime_type.startsWith("image/");
                    if (isImage) {
                      return (
                        <button
                          key={att.id}
                          type="button"
                          onClick={() => onPreviewAttachment(att)}
                          className="block overflow-hidden rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        >
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img
                            src={url}
                            alt={att.file_name}
                            className="max-h-64 max-w-full rounded-xl object-cover transition-transform hover:scale-[1.01]"
                          />
                        </button>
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
                            ? "bg-white/15 hover:bg-white/25"
                            : "bg-background/80 hover:bg-background"
                        )}
                      >
                        <FileText className="size-4 shrink-0" />
                        <div className="min-w-0 flex-1">
                          <p className="truncate font-medium">
                            {att.file_name}
                          </p>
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

              {editing ? (
                <div className="min-w-48 space-y-1.5">
                  <textarea
                    rows={2}
                    value={editDraft}
                    onChange={(e) => setEditDraft(e.target.value)}
                    onKeyDown={handleEditKeyDown}
                    disabled={savingEdit}
                    autoFocus
                    aria-label="Edit message text"
                    className={cn(
                      "w-full resize-none rounded-lg border px-2 py-1 text-sm outline-none",
                      isOwn
                        ? "border-white/30 bg-white/15 text-white placeholder:text-white/60"
                        : "border-border bg-background text-foreground"
                    )}
                  />
                  <div className="flex items-center justify-end gap-1">
                    <button
                      type="button"
                      onClick={() => setEditing(false)}
                      disabled={savingEdit}
                      aria-label="Cancel edit"
                      className="inline-flex items-center gap-0.5 rounded-md px-2 py-0.5 text-[11px] opacity-85 hover:opacity-100"
                    >
                      <X className="size-3" />
                      <span>Cancel</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void saveEdit()}
                      disabled={savingEdit || !editDraft.trim()}
                      aria-label="Save edit"
                      className={cn(
                        "inline-flex items-center gap-0.5 rounded-md px-2 py-0.5 text-[11px] font-medium",
                        isOwn
                          ? "bg-white/25 text-white hover:bg-white/35"
                          : "bg-[var(--signal-blue)] text-white"
                      )}
                    >
                      <Check className="size-3" />
                      <span>Save</span>
                    </button>
                  </div>
                </div>
              ) : message.content ? (
                <p className="whitespace-pre-wrap break-words [overflow-wrap:anywhere] leading-[1.42]">
                  {message.content}
                </p>
              ) : null}
            </>
          )}

          <div
            className={cn(
              "mt-1 flex items-center justify-end gap-1 text-[10.5px] tabular-nums",
              isOwn ? "text-white/80" : "text-muted-foreground"
            )}
          >
            {message.expires_at ? (
              <span title="Disappearing message" className="inline-flex">
                <Timer className="size-3 opacity-80" />
              </span>
            ) : null}
            {message.edited_at && !message.is_deleted ? (
              <span className="text-[10px] opacity-80">Edited</span>
            ) : null}
            <span>{timeLabel}</span>
            {isOwn && !message.is_deleted ? (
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
                  "inline-flex items-center gap-1 rounded-full border px-1.5 py-0.5 text-xs shadow-2xs transition-colors",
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
});
