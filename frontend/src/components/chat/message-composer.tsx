"use client";

import {
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type KeyboardEvent,
} from "react";
import {
  FileText,
  Loader2,
  Paperclip,
  SendHorizontal,
  Smile,
  X,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import { ApiError, attachmentsApi, resolveMediaUrl } from "@/lib/api";
import { formatFileSize } from "@/lib/conversation-helpers";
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

interface MessageComposerProps {
  conversationId: string;
  replyTo: Message | null;
  onClearReply: () => void;
  onSendMessage: (
    conversationId: string,
    payload: {
      content?: string;
      attachments?: Attachment[];
      replyTo?: Message | null;
    }
  ) => Promise<void>;
  onSendTyping: (conversationId: string, isTyping: boolean) => void;
  onError: (title: string, body: string) => void;
}

export function MessageComposer({
  conversationId,
  replyTo,
  onClearReply,
  onSendMessage,
  onSendTyping,
  onError,
}: MessageComposerProps) {
  const [draft, setDraft] = useState("");
  const [stagedAttachments, setStagedAttachments] = useState<Attachment[]>([]);
  const [uploading, setUploading] = useState(false);
  const [emojiOpen, setEmojiOpen] = useState(false);

  const typingTimeoutRef = useRef<number | null>(null);
  const isTypingRef = useRef(false);

  useEffect(() => {
    return () => {
      if (typingTimeoutRef.current) {
        window.clearTimeout(typingTimeoutRef.current);
      }
      if (isTypingRef.current) {
        isTypingRef.current = false;
        onSendTyping(conversationId, false);
      }
    };
  }, [conversationId, onSendTyping]);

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
      onError(
        "Upload failed",
        err instanceof ApiError ? err.message : "Could not upload attachment."
      );
    } finally {
      setUploading(false);
    }
  }

  function handleDraftChange(value: string) {
    setDraft(value);

    if (value.trim().length > 0) {
      if (!isTypingRef.current) {
        isTypingRef.current = true;
        onSendTyping(conversationId, true);
      }
      if (typingTimeoutRef.current) {
        window.clearTimeout(typingTimeoutRef.current);
      }
      typingTimeoutRef.current = window.setTimeout(() => {
        isTypingRef.current = false;
        onSendTyping(conversationId, false);
      }, 2500);
    } else if (isTypingRef.current) {
      isTypingRef.current = false;
      onSendTyping(conversationId, false);
    }
  }

  async function handleSend() {
    if (uploading) return;
    const text = draft.trim();
    if (!text && stagedAttachments.length === 0) return;

    const currentAttachments = stagedAttachments;
    const currentReply = replyTo;

    setDraft("");
    setStagedAttachments([]);
    onClearReply();
    setEmojiOpen(false);

    if (isTypingRef.current) {
      isTypingRef.current = false;
      onSendTyping(conversationId, false);
    }

    await onSendMessage(conversationId, {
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

  return (
    <footer className="border-t border-border bg-card/80 px-4 py-3">
      {replyTo ? (
        <div className="mb-2 flex items-center justify-between rounded-xl border-l-[3px] border-[var(--signal-blue)] bg-muted/60 px-3 py-1.5 text-xs">
          <div className="min-w-0">
            <p className="font-semibold text-[var(--signal-blue)]">
              Replying to {replyTo.sender_name}
            </p>
            <p className="truncate text-muted-foreground">
              {replyTo.is_deleted
                ? "Deleted message"
                : replyTo.content || "Attachment"}
            </p>
          </div>
          <button
            type="button"
            aria-label="Cancel reply"
            onClick={onClearReply}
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
  );
}
