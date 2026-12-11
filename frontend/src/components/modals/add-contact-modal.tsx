"use client";

import { useState, type FormEvent } from "react";
import { Loader2, Search, UserPlus, X } from "lucide-react";

import { UserAvatar } from "@/components/common/user-avatar";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ApiError, contactsApi, usersApi } from "@/lib/api";
import type { Contact, User } from "@/types";

interface AddContactModalProps {
  open: boolean;
  onClose: () => void;
  onAdded?: (contact: Contact) => void;
}

export function AddContactModal({
  open,
  onClose,
  onAdded,
}: AddContactModalProps) {
  const [identifier, setIdentifier] = useState("");
  const [nickname, setNickname] = useState("");
  const [matches, setMatches] = useState<User[]>([]);
  const [searching, setSearching] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!open) return null;

  async function handleSearchChange(value: string) {
    setIdentifier(value);
    setError(null);
    if (value.trim().length < 2) {
      setMatches([]);
      return;
    }
    setSearching(true);
    try {
      const users = await usersApi.search(value.trim());
      setMatches(users.slice(0, 5));
    } catch {
      setMatches([]);
    } finally {
      setSearching(false);
    }
  }

  async function handleAdd(target: {
    contact_user_id?: string;
    identifier?: string;
  }) {
    setSubmitting(true);
    setError(null);
    try {
      const created = await contactsApi.add({
        ...target,
        nickname: nickname.trim() || undefined,
      });
      onAdded?.(created);
      onClose();
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : "Could not add contact."
      );
    } finally {
      setSubmitting(false);
    }
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!identifier.trim()) return;
    await handleAdd({ identifier: identifier.trim() });
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Add Contact"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs"
    >
      <div className="w-full max-w-md rounded-2xl border border-border bg-card shadow-xl">
        <div className="flex items-center justify-between border-b border-border px-5 py-4">
          <h2 className="text-base font-semibold">Add Contact</h2>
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

        <form onSubmit={handleSubmit} className="space-y-4 p-5">
          {error ? (
            <p className="rounded-xl border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive">
              {error}
            </p>
          ) : null}

          <div className="space-y-1.5">
            <label
              htmlFor="contact-identifier"
              className="text-xs font-medium text-muted-foreground"
            >
              Username or Phone Number
            </label>
            <div className="relative">
              <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                id="contact-identifier"
                placeholder="@bob or +15550102"
                value={identifier}
                onChange={(e) => void handleSearchChange(e.target.value)}
                className="pl-9"
                required
                autoFocus
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="contact-nickname"
              className="text-xs font-medium text-muted-foreground"
            >
              Nickname (optional)
            </label>
            <Input
              id="contact-nickname"
              placeholder="e.g. Bob (Engineering)"
              value={nickname}
              onChange={(e) => setNickname(e.target.value)}
            />
          </div>

          {searching ? (
            <div className="flex items-center gap-2 text-xs text-muted-foreground">
              <Loader2 className="size-3.5 animate-spin" />
              <span>Searching directory...</span>
            </div>
          ) : matches.length > 0 ? (
            <div className="space-y-1 rounded-xl border border-border bg-muted/40 p-2">
              <p className="px-2 text-[11px] font-medium text-muted-foreground">
                Matching users
              </p>
              {matches.map((u) => (
                <button
                  key={u.id}
                  type="button"
                  disabled={submitting}
                  onClick={() => void handleAdd({ contact_user_id: u.id })}
                  className="flex w-full items-center justify-between rounded-lg px-2 py-1.5 text-left hover:bg-accent"
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    <UserAvatar
                      name={u.display_name}
                      avatarUrl={u.avatar_url}
                      size="sm"
                    />
                    <div className="min-w-0">
                      <p className="truncate text-xs font-medium">
                        {u.display_name}
                      </p>
                      <p className="truncate text-[11px] text-muted-foreground">
                        {u.username ? `@${u.username}` : ""}{" "}
                        {u.phone_number ?? ""}
                      </p>
                    </div>
                  </div>
                  <UserPlus className="size-3.5 shrink-0 text-[var(--signal-blue)]" />
                </button>
              ))}
            </div>
          ) : null}

          <div className="flex justify-end gap-2 pt-1">
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button
              type="submit"
              disabled={submitting || !identifier.trim()}
              className="bg-[var(--signal-blue)] text-white hover:bg-[var(--signal-blue-hover)]"
            >
              {submitting ? (
                <Loader2 className="size-4 animate-spin" />
              ) : (
                "Add Contact"
              )}
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}
