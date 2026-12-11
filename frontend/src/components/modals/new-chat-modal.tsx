"use client";

import { useEffect, useState } from "react";
import { Loader2, Search, UserPlus, UsersRound, X } from "lucide-react";

import { UserAvatar } from "@/components/common/user-avatar";
import { useChat } from "@/components/providers/chat-provider";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ApiError, contactsApi, usersApi } from "@/lib/api";
import type { Contact, User } from "@/types";

interface NewChatModalProps {
  open: boolean;
  onClose: () => void;
  onSwitchToGroup: () => void;
  onSwitchToAddContact: () => void;
}

export function NewChatModal({
  open,
  onClose,
  onSwitchToGroup,
  onSwitchToAddContact,
}: NewChatModalProps) {
  const { openDirectChat, pushToast } = useChat();
  const [contacts, setContacts] = useState<Contact[]>([]);
  const [query, setQuery] = useState("");
  const [searchResults, setSearchResults] = useState<User[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!open) return;
    let active = true;
    contactsApi
      .list()
      .then((list) => {
        if (active) setContacts(list);
      })
      .catch(() => {
        if (active) setContacts([]);
      });
    return () => {
      active = false;
    };
  }, [open]);

  useEffect(() => {
    const trimmed = query.trim();
    if (!open || trimmed.length < 2) return;

    let active = true;
    const timer = window.setTimeout(async () => {
      setLoading(true);
      try {
        const users = await usersApi.search(trimmed);
        if (active) setSearchResults(users);
      } catch {
        if (active) setSearchResults([]);
      } finally {
        if (active) setLoading(false);
      }
    }, 200);

    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [open, query]);

  if (!open) return null;

  const q = query.trim().toLowerCase();
  const matchingContacts = contacts
    .map((c) => c.user)
    .filter(
      (u) =>
        !q ||
        u.display_name.toLowerCase().includes(q) ||
        (u.username ?? "").toLowerCase().includes(q) ||
        (u.phone_number ?? "").toLowerCase().includes(q)
    );

  const contactIds = new Set(matchingContacts.map((u) => u.id));
  const extraUsers = searchResults.filter((u) => !contactIds.has(u.id));
  const combined = [...matchingContacts, ...extraUsers];

  async function handleSelectUser(userId: string) {
    try {
      await openDirectChat(userId);
      onClose();
    } catch (err) {
      pushToast({
        title: "Could not open chat",
        body: err instanceof ApiError ? err.message : "Try again.",
        variant: "error",
      });
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="New Message"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs"
    >
      <div className="flex max-h-[82vh] w-full max-w-md flex-col rounded-2xl border border-border bg-card shadow-xl">
        <div className="flex items-center justify-between border-b border-border px-5 py-4">
          <h2 className="text-base font-semibold">New Conversation</h2>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            onClick={onClose}
            aria-label="Close"
          >
            <X className="size-4" />
          </Button>
        </div>

        <div className="space-y-2.5 border-b border-border p-4">
          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              placeholder="Search contacts or username/phone..."
              value={query}
              onChange={(e) => {
                const next = e.target.value;
                setQuery(next);
                if (next.trim().length < 2) setSearchResults([]);
              }}
              className="pl-9"
              autoFocus
            />
          </div>

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => {
                onClose();
                onSwitchToGroup();
              }}
              className="flex items-center justify-center gap-2 rounded-xl border border-border bg-muted/40 px-3 py-2 text-xs font-medium text-[var(--signal-blue)] transition-colors hover:bg-accent"
            >
              <UsersRound className="size-4" />
              <span>New Group</span>
            </button>
            <button
              type="button"
              onClick={() => {
                onClose();
                onSwitchToAddContact();
              }}
              className="flex items-center justify-center gap-2 rounded-xl border border-border bg-muted/40 px-3 py-2 text-xs font-medium text-foreground transition-colors hover:bg-accent"
            >
              <UserPlus className="size-4" />
              <span>Add Contact</span>
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-2">
          {loading ? (
            <div className="flex justify-center py-6 text-muted-foreground">
              <Loader2 className="size-4 animate-spin" />
            </div>
          ) : combined.length === 0 ? (
            <p className="py-8 text-center text-xs text-muted-foreground">
              No users found.
            </p>
          ) : (
            combined.map((u) => (
              <button
                key={u.id}
                type="button"
                onClick={() => void handleSelectUser(u.id)}
                className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left transition-colors hover:bg-accent/60"
              >
                <UserAvatar
                  name={u.display_name}
                  avatarUrl={u.avatar_url}
                  isOnline={u.is_online}
                  showPresence
                />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium">
                    {u.display_name}
                  </p>
                  <p className="truncate text-xs text-muted-foreground">
                    {u.username ? `@${u.username}` : ""}{" "}
                    {u.phone_number ?? ""}
                  </p>
                </div>
              </button>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
