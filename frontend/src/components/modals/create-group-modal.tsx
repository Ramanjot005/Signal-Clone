"use client";

import { useEffect, useState, type FormEvent } from "react";
import { Check, Loader2, Search, X } from "lucide-react";

import { UserAvatar } from "@/components/common/user-avatar";
import { useChat } from "@/components/providers/chat-provider";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ApiError, contactsApi, usersApi } from "@/lib/api";
import type { User } from "@/types";

interface CreateGroupModalProps {
  open: boolean;
  onClose: () => void;
}

export function CreateGroupModal({ open, onClose }: CreateGroupModalProps) {
  const { createGroupChat } = useChat();
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [query, setQuery] = useState("");
  const [contacts, setContacts] = useState<User[]>([]);
  const [searchResults, setSearchResults] = useState<User[]>([]);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    let active = true;
    contactsApi
      .list()
      .then((list) => {
        if (active) setContacts(list.map((c) => c.user));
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
      try {
        const users = await usersApi.search(trimmed);
        if (active) setSearchResults(users);
      } catch {
        if (active) setSearchResults([]);
      }
    }, 200);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [open, query]);

  if (!open) return null;

  const contactIds = new Set(contacts.map((u) => u.id));
  const merged = [
    ...contacts,
    ...searchResults.filter((u) => !contactIds.has(u.id)),
  ].filter((u) => {
    const q = query.trim().toLowerCase();
    if (!q) return true;
    return (
      u.display_name.toLowerCase().includes(q) ||
      (u.username ?? "").toLowerCase().includes(q)
    );
  });

  function toggleMember(userId: string) {
    setSelectedIds((prev) =>
      prev.includes(userId)
        ? prev.filter((id) => id !== userId)
        : [...prev, userId]
    );
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!name.trim()) return;
    setSubmitting(true);
    setError(null);
    try {
      await createGroupChat({
        name: name.trim(),
        description: description.trim() || undefined,
        member_ids: selectedIds,
      });
      onClose();
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : "Could not create group."
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Create Group"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs"
    >
      <form
        onSubmit={handleSubmit}
        className="flex max-h-[85vh] w-full max-w-md flex-col rounded-2xl border border-border bg-card shadow-xl"
      >
        <div className="flex items-center justify-between border-b border-border px-5 py-4">
          <h2 className="text-base font-semibold">New Group</h2>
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

        <div className="space-y-3 border-b border-border p-4">
          {error ? (
            <p className="rounded-lg bg-destructive/10 px-3 py-2 text-xs text-destructive">
              {error}
            </p>
          ) : null}

          <Input
            placeholder="Group name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            required
          />
          <Input
            placeholder="Description (optional)"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
          />
          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              placeholder="Add members by name or username..."
              value={query}
              onChange={(e) => {
                const next = e.target.value;
                setQuery(next);
                if (next.trim().length < 2) setSearchResults([]);
              }}
              className="pl-9"
            />
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-2">
          {merged.map((u) => {
            const selected = selectedIds.includes(u.id);
            return (
              <button
                key={u.id}
                type="button"
                onClick={() => toggleMember(u.id)}
                className="flex w-full items-center justify-between rounded-xl px-3 py-2 text-left hover:bg-accent/60"
              >
                <div className="flex min-w-0 items-center gap-3">
                  <UserAvatar
                    name={u.display_name}
                    avatarUrl={u.avatar_url}
                    size="sm"
                  />
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium">
                      {u.display_name}
                    </p>
                    <p className="truncate text-xs text-muted-foreground">
                      {u.username ? `@${u.username}` : u.phone_number}
                    </p>
                  </div>
                </div>
                <div
                  className={`flex size-5 items-center justify-center rounded-full border ${
                    selected
                      ? "border-[var(--signal-blue)] bg-[var(--signal-blue)] text-white"
                      : "border-muted-foreground/40"
                  }`}
                >
                  {selected ? <Check className="size-3" /> : null}
                </div>
              </button>
            );
          })}
        </div>

        <div className="flex items-center justify-between border-t border-border px-5 py-3">
          <span className="text-xs text-muted-foreground">
            {selectedIds.length} selected
          </span>
          <Button
            type="submit"
            disabled={submitting || !name.trim()}
            className="rounded-xl bg-[var(--signal-blue)] text-white hover:bg-[var(--signal-blue)]/90"
          >
            {submitting ? (
              <Loader2 className="size-4 animate-spin" />
            ) : (
              "Create Group"
            )}
          </Button>
        </div>
      </form>
    </div>
  );
}
