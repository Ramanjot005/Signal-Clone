"use client";

import { useEffect, useState } from "react";
import {
  Ban,
  Check,
  Edit3,
  Loader2,
  MessageSquare,
  Search,
  Trash2,
  UserPlus,
  X,
} from "lucide-react";

import { UserAvatar } from "@/components/common/user-avatar";
import { AddContactModal } from "@/components/modals/add-contact-modal";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ApiError, contactsApi, usersApi } from "@/lib/api";
import type { Contact, User } from "@/types";

function formatLastSeen(lastSeenAt: string | null): string {
  if (!lastSeenAt) return "Offline";
  const date = new Date(lastSeenAt);
  return `Last seen ${date.toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
  })}`;
}

interface ContactsPanelProps {
  onStartChat?: (userId: string) => void;
}

export function ContactsPanel({ onStartChat }: ContactsPanelProps) {
  const [contacts, setContacts] = useState<Contact[]>([]);
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState("");
  const [directoryResults, setDirectoryResults] = useState<User[]>([]);
  const [searchingDirectory, setSearchingDirectory] = useState(false);

  const [addModalOpen, setAddModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [nicknameDraft, setNicknameDraft] = useState("");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    contactsApi
      .list()
      .then((list) => {
        if (active) {
          setContacts(list);
          setError(null);
        }
      })
      .catch((err: unknown) => {
        if (active) {
          setError(
            err instanceof ApiError ? err.message : "Failed to load contacts."
          );
        }
      })
      .finally(() => {
        if (active) {
          setLoading(false);
        }
      });

    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    const trimmed = query.trim();
    if (trimmed.length < 2) {
      return;
    }

    let active = true;
    const timer = window.setTimeout(async () => {
      setSearchingDirectory(true);
      try {
        const users = await usersApi.search(trimmed);
        if (active) {
          setDirectoryResults(users);
        }
      } catch {
        if (active) {
          setDirectoryResults([]);
        }
      } finally {
        if (active) {
          setSearchingDirectory(false);
        }
      }
    }, 250);

    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [query]);

  const contactUserIds = new Set(contacts.map((c) => c.contact_user_id));

  const filteredContacts = contacts.filter((c) => {
    const q = query.trim().toLowerCase();
    if (!q) return true;
    return (
      (c.nickname ?? "").toLowerCase().includes(q) ||
      c.user.display_name.toLowerCase().includes(q) ||
      (c.user.username ?? "").toLowerCase().includes(q) ||
      (c.user.phone_number ?? "").toLowerCase().includes(q)
    );
  });

  const addableUsers = directoryResults.filter(
    (u) => !contactUserIds.has(u.id)
  );

  async function handleAddContact(userId: string) {
    setError(null);
    try {
      const created = await contactsApi.add({ contact_user_id: userId });
      setContacts((prev) => [created, ...prev]);
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : "Could not add contact."
      );
    }
  }

  async function handleSaveNickname(contactId: string) {
    setError(null);
    try {
      const updated = await contactsApi.update(contactId, {
        nickname: nicknameDraft,
      });
      setContacts((prev) =>
        prev.map((item) => (item.id === contactId ? updated : item))
      );
      setEditingId(null);
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : "Could not update nickname."
      );
    }
  }

  async function handleToggleBlock(contact: Contact) {
    setError(null);
    try {
      const updated = await contactsApi.update(contact.id, {
        is_blocked: !contact.is_blocked,
      });
      setContacts((prev) =>
        prev.map((item) => (item.id === contact.id ? updated : item))
      );
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : "Could not update contact."
      );
    }
  }

  async function handleDelete(contactId: string) {
    setError(null);
    try {
      await contactsApi.remove(contactId);
      setContacts((prev) => prev.filter((item) => item.id !== contactId));
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : "Could not remove contact."
      );
    }
  }

  return (
    <div className="flex h-full flex-col">
      <div className="space-y-3 border-b border-border px-4 pt-3.5 pb-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <h2 className="text-lg font-semibold tracking-tight">Contacts</h2>
            <Badge variant="secondary">{contacts.length}</Badge>
          </div>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label="Add contact"
            title="Add Contact"
            onClick={() => setAddModalOpen(true)}
            className="rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            <UserPlus className="size-4" />
          </Button>
        </div>

        <div className="relative">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input
            placeholder="Search contacts or find users"
            value={query}
            onChange={(e) => {
              const next = e.target.value;
              setQuery(next);
              if (next.trim().length < 2) {
                setDirectoryResults([]);
              }
            }}
            className="h-8 rounded-full border-transparent bg-muted/80 pl-8.5 text-xs focus-visible:border-border focus-visible:bg-background"
          />
        </div>

        {error ? (
          <p className="text-xs text-destructive">{error}</p>
        ) : null}
      </div>

      <div className="flex-1 space-y-4 overflow-y-auto p-2.5">
        {loading ? (
          <div className="flex items-center justify-center py-8 text-muted-foreground">
            <Loader2 className="size-5 animate-spin" />
          </div>
        ) : (
          <>
            <div className="space-y-1">
              <p className="px-2 text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
                My Contacts
              </p>

              {filteredContacts.length === 0 ? (
                <p className="px-2 py-4 text-xs text-muted-foreground">
                  No matching contacts. Click the add icon above or search by
                  username/phone.
                </p>
              ) : (
                filteredContacts.map((contact) => {
                  const title =
                    contact.nickname || contact.user.display_name;
                  const isEditing = editingId === contact.id;

                  return (
                    <div
                      key={contact.id}
                      className="group flex items-center justify-between gap-2 rounded-xl px-2.5 py-2 transition-colors hover:bg-sidebar-accent"
                    >
                      <div className="flex min-w-0 items-center gap-3">
                        <UserAvatar
                          name={title}
                          avatarUrl={contact.user.avatar_url}
                          isOnline={contact.user.is_online}
                          showPresence
                        />

                        <div className="min-w-0">
                          {isEditing ? (
                            <div className="flex items-center gap-1">
                              <Input
                                value={nicknameDraft}
                                onChange={(e) =>
                                  setNicknameDraft(e.target.value)
                                }
                                placeholder={contact.user.display_name}
                                className="h-7 w-32 px-2 text-xs"
                              />
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon-xs"
                                aria-label="Save nickname"
                                onClick={() => handleSaveNickname(contact.id)}
                              >
                                <Check className="size-3.5 text-emerald-600" />
                              </Button>
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon-xs"
                                aria-label="Cancel edit"
                                onClick={() => setEditingId(null)}
                              >
                                <X className="size-3.5" />
                              </Button>
                            </div>
                          ) : (
                            <div className="flex items-center gap-1.5">
                              <span className="truncate text-[13.5px] font-medium">
                                {title}
                              </span>
                              {contact.is_blocked ? (
                                <Badge variant="destructive">Blocked</Badge>
                              ) : null}
                            </div>
                          )}

                          <p className="truncate text-xs text-muted-foreground">
                            {contact.user.is_online
                              ? "Online"
                              : formatLastSeen(contact.user.last_seen_at)}
                            {contact.user.username
                              ? ` · @${contact.user.username}`
                              : ""}
                          </p>
                        </div>
                      </div>

                      {!isEditing ? (
                        <div className="flex shrink-0 items-center gap-0.5 opacity-80 group-hover:opacity-100">
                          {onStartChat ? (
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon-xs"
                              title="Send message"
                              onClick={() => onStartChat(contact.contact_user_id)}
                            >
                              <MessageSquare className="size-3.5 text-[var(--signal-blue)]" />
                            </Button>
                          ) : null}
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon-xs"
                            title="Edit nickname"
                            onClick={() => {
                              setEditingId(contact.id);
                              setNicknameDraft(contact.nickname ?? "");
                            }}
                          >
                            <Edit3 className="size-3.5" />
                          </Button>
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon-xs"
                            title={
                              contact.is_blocked ? "Unblock user" : "Block user"
                            }
                            onClick={() => handleToggleBlock(contact)}
                          >
                            <Ban
                              className={
                                contact.is_blocked
                                  ? "size-3.5 text-destructive"
                                  : "size-3.5"
                              }
                            />
                          </Button>
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon-xs"
                            title="Remove contact"
                            onClick={() => handleDelete(contact.id)}
                          >
                            <Trash2 className="size-3.5 text-destructive" />
                          </Button>
                        </div>
                      ) : null}
                    </div>
                  );
                })
              )}
            </div>

            {query.trim().length >= 2 ? (
              <div className="space-y-1 border-t border-border pt-3">
                <div className="flex items-center justify-between px-2">
                  <p className="text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
                    Directory Search
                  </p>
                  {searchingDirectory ? (
                    <Loader2 className="size-3.5 animate-spin text-muted-foreground" />
                  ) : null}
                </div>

                {addableUsers.length === 0 && !searchingDirectory ? (
                  <p className="px-2 py-2 text-xs text-muted-foreground">
                    No new users found for &ldquo;{query.trim()}&rdquo;.
                  </p>
                ) : (
                  addableUsers.map((found) => (
                    <div
                      key={found.id}
                      className="flex items-center justify-between gap-2 rounded-xl px-2.5 py-2 hover:bg-sidebar-accent"
                    >
                      <div className="flex min-w-0 items-center gap-3">
                        <UserAvatar
                          name={found.display_name}
                          avatarUrl={found.avatar_url}
                          isOnline={found.is_online}
                          showPresence
                        />
                        <div className="min-w-0">
                          <p className="truncate text-sm font-medium">
                            {found.display_name}
                          </p>
                          <p className="truncate text-xs text-muted-foreground">
                            {found.username ? `@${found.username}` : ""}{" "}
                            {found.phone_number ?? ""}
                          </p>
                        </div>
                      </div>

                      <Button
                        type="button"
                        size="xs"
                        onClick={() => handleAddContact(found.id)}
                        className="rounded-lg bg-[var(--signal-blue)] text-white hover:bg-[var(--signal-blue-hover)]"
                      >
                        <UserPlus className="size-3" />
                        Add
                      </Button>
                    </div>
                  ))
                )}
              </div>
            ) : null}
          </>
        )}
      </div>

      <AddContactModal
        key={addModalOpen ? "add-contact-open" : "add-contact-closed"}
        open={addModalOpen}
        onClose={() => setAddModalOpen(false)}
        onAdded={(created) =>
          setContacts((prev) =>
            prev.some((c) => c.id === created.id) ? prev : [created, ...prev]
          )
        }
      />
    </div>
  );
}
