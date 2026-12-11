"use client";

import { useState } from "react";

import { resolveMediaUrl } from "@/lib/api";
import { cn } from "@/lib/utils";

const AVATAR_PALETTE = [
  "bg-blue-600",
  "bg-emerald-600",
  "bg-violet-600",
  "bg-amber-600",
  "bg-rose-600",
  "bg-cyan-600",
  "bg-indigo-600",
];

function pickColor(seed: string): string {
  let hash = 0;
  for (let i = 0; i < seed.length; i += 1) {
    hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  }
  return AVATAR_PALETTE[hash % AVATAR_PALETTE.length];
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

interface UserAvatarProps {
  name: string;
  avatarUrl?: string | null;
  isOnline?: boolean;
  showPresence?: boolean;
  size?: "sm" | "md" | "lg";
  className?: string;
}

export function UserAvatar({
  name,
  avatarUrl,
  isOnline = false,
  showPresence = false,
  size = "md",
  className,
}: UserAvatarProps) {
  const resolved = resolveMediaUrl(avatarUrl);
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const showImage = Boolean(resolved) && failedUrl !== resolved;

  const sizeClass =
    size === "sm"
      ? "size-8 text-xs"
      : size === "lg"
        ? "size-14 text-lg"
        : "size-10 text-sm";

  return (
    <div className={cn("relative inline-flex shrink-0", className)}>
      {showImage && resolved ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={resolved}
          alt={name}
          onError={() => setFailedUrl(resolved)}
          className={cn(
            "rounded-full object-cover ring-1 ring-border",
            sizeClass
          )}
        />
      ) : (
        <div
          className={cn(
            "flex items-center justify-center rounded-full font-semibold text-white select-none",
            pickColor(name),
            sizeClass
          )}
        >
          {getInitials(name)}
        </div>
      )}
      {showPresence ? (
        <span
          aria-label={isOnline ? "Online" : "Offline"}
          className={cn(
            "absolute right-0 bottom-0 block size-2.5 rounded-full ring-2 ring-background",
            isOnline ? "bg-[var(--signal-online)]" : "bg-muted-foreground/40"
          )}
        />
      ) : null}
    </div>
  );
}
