import { Check, CheckCheck, Clock } from "lucide-react";

import { cn } from "@/lib/utils";
import type { MessageStatus } from "@/types";

interface MessageStatusIconProps {
  status: MessageStatus;
  onBlueBubble?: boolean;
  className?: string;
}

export function MessageStatusIcon({
  status,
  onBlueBubble = false,
  className,
}: MessageStatusIconProps) {
  if (status === "sending") {
    return (
      <Clock
        aria-label="Sending"
        className={cn(
          "size-3.5 shrink-0 opacity-75",
          onBlueBubble ? "text-white/80" : "text-muted-foreground",
          className
        )}
      />
    );
  }
  if (status === "sent") {
    return (
      <Check
        aria-label="Sent"
        className={cn(
          "size-3.5 shrink-0",
          onBlueBubble ? "text-white/80" : "text-muted-foreground",
          className
        )}
      />
    );
  }
  if (status === "delivered") {
    return (
      <CheckCheck
        aria-label="Delivered"
        className={cn(
          "size-3.5 shrink-0",
          onBlueBubble ? "text-white/85" : "text-muted-foreground",
          className
        )}
      />
    );
  }
  return (
    <CheckCheck
      aria-label="Read"
      className={cn(
        "size-3.5 shrink-0",
        onBlueBubble ? "text-sky-200" : "text-[var(--signal-blue)]",
        className
      )}
    />
  );
}
