"use client";

import { AlertCircle, MessageSquare, X } from "lucide-react";

import { useChat } from "@/components/providers/chat-provider";
import { cn } from "@/lib/utils";

export function ToastStack() {
  const { toasts, dismissToast, selectConversation } = useChat();
  if (toasts.length === 0) return null;

  return (
    <div
      aria-live="polite"
      className="pointer-events-none fixed right-4 bottom-4 z-50 flex w-80 max-w-[calc(100vw-2rem)] flex-col gap-2"
    >
      {toasts.map((toast) => (
        <div
          key={toast.id}
          onClick={() => {
            if (toast.conversationId) {
              void selectConversation(toast.conversationId);
              dismissToast(toast.id);
            }
          }}
          className={cn(
            "pointer-events-auto flex items-start gap-3 rounded-2xl border bg-card p-3.5 shadow-lg transition-all",
            toast.conversationId && "cursor-pointer hover:bg-accent/50",
            toast.variant === "error"
              ? "border-destructive/40"
              : "border-border"
          )}
        >
          <div
            className={cn(
              "mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-full",
              toast.variant === "error"
                ? "bg-destructive/15 text-destructive"
                : "bg-[var(--signal-blue)]/15 text-[var(--signal-blue)]"
            )}
          >
            {toast.variant === "error" ? (
              <AlertCircle className="size-4" />
            ) : (
              <MessageSquare className="size-4" />
            )}
          </div>

          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-semibold">{toast.title}</p>
            <p className="line-clamp-2 text-xs text-muted-foreground">
              {toast.body}
            </p>
          </div>

          <button
            type="button"
            aria-label="Dismiss notification"
            onClick={(e) => {
              e.stopPropagation();
              dismissToast(toast.id);
            }}
            className="rounded-md p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            <X className="size-3.5" />
          </button>
        </div>
      ))}
    </div>
  );
}
