import type { Conversation, User } from "@/types";

export function getPeerUser(
  conversation: Conversation,
  currentUserId: string
): User | null {
  if (conversation.type !== "direct") return null;
  const other = conversation.members.find((m) => m.user_id !== currentUserId);
  return other?.user ?? conversation.members[0]?.user ?? null;
}

export function getConversationTitle(
  conversation: Conversation,
  currentUserId: string
): string {
  if (conversation.type === "group") {
    return conversation.name || "Untitled Group";
  }
  const peer = getPeerUser(conversation, currentUserId);
  return peer?.display_name ?? "Direct Message";
}

export function getConversationAvatar(
  conversation: Conversation,
  currentUserId: string
): string | null {
  if (conversation.type === "group") {
    return conversation.avatar_url;
  }
  return getPeerUser(conversation, currentUserId)?.avatar_url ?? null;
}

export function formatShortTime(iso: string | null | undefined): string {
  if (!iso) return "";
  const date = new Date(iso);
  const now = new Date();
  const sameDay =
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate();

  if (sameDay) {
    return date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  }

  const diffDays = Math.floor(
    (now.getTime() - date.getTime()) / (1000 * 60 * 60 * 24)
  );
  if (diffDays < 7) {
    return date.toLocaleDateString([], { weekday: "short" });
  }
  return date.toLocaleDateString([], { month: "short", day: "numeric" });
}

export function formatDateDivider(iso: string): string {
  const date = new Date(iso);
  const now = new Date();
  const startOfToday = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate()
  );
  const startOfMsg = new Date(
    date.getFullYear(),
    date.getMonth(),
    date.getDate()
  );
  const diffDays = Math.round(
    (startOfToday.getTime() - startOfMsg.getTime()) / (1000 * 60 * 60 * 24)
  );
  if (diffDays === 0) return "Today";
  if (diffDays === 1) return "Yesterday";
  return date.toLocaleDateString([], {
    weekday: "short",
    month: "short",
    day: "numeric",
  });
}

export function formatLastSeenLabel(lastSeenAt: string | null): string {
  if (!lastSeenAt) return "Offline";
  const date = new Date(lastSeenAt);
  return `Last seen ${formatShortTime(lastSeenAt)} (${date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })})`;
}

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
