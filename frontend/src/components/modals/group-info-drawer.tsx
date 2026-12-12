"use client";

import { useState, type ChangeEvent, type FormEvent } from "react";
import {
  Camera,
  Loader2,
  LogOut,
  Shield,
  ShieldOff,
  Timer,
  UserMinus,
  UserPlus,
  X,
} from "lucide-react";

import { UserAvatar } from "@/components/common/user-avatar";
import { useAuth } from "@/components/providers/auth-provider";
import { useChat } from "@/components/providers/chat-provider";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ApiError, conversationsApi, usersApi } from "@/lib/api";
import {
  formatDisappearingTimer,
  formatLastSeenLabel,
  getConversationAvatar,
  getConversationTitle,
  getPeerUser,
} from "@/lib/conversation-helpers";
import type { User } from "@/types";

const DISAPPEARING_PRESETS: Array<{ label: string; seconds: number | null }> = [
  { label: "Off", seconds: null },
  { label: "30 seconds", seconds: 30 },
  { label: "5 minutes", seconds: 300 },
  { label: "1 hour", seconds: 3600 },
  { label: "1 day", seconds: 86400 },
  { label: "1 week", seconds: 604800 },
];

interface GroupInfoDrawerProps {
  open: boolean;
  onClose: () => void;
}

export function GroupInfoDrawer({ open, onClose }: GroupInfoDrawerProps) {
  const { user } = useAuth();
  const {
    activeConversation,
    wsStatus,
    upsertConversation,
    removeConversationLocal,
    setDisappearingTimer,
    pushToast,
  } = useChat();

  const [editing, setEditing] = useState(false);
  const [nameDraft, setNameDraft] = useState("");
  const [descDraft, setDescDraft] = useState("");
  const [addSearch, setAddSearch] = useState("");
  const [candidates, setCandidates] = useState<User[]>([]);
  const [busy, setBusy] = useState(false);

  if (!open || !activeConversation || !user) return null;

  const conv = activeConversation;
  const title = getConversationTitle(conv, user.id);
  const avatarUrl = getConversationAvatar(conv, user.id);
  const peer = getPeerUser(conv, user.id);
  const myMembership = conv.members.find((m) => m.user_id === user.id);
  const isAdmin = myMembership?.role === "admin";
  const memberIds = new Set(conv.members.map((m) => m.user_id));

  async function handleSaveGroupInfo(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const updated = await conversationsApi.updateGroup(conv.id, {
        name: nameDraft.trim() || undefined,
        description: descDraft,
      });
      upsertConversation(updated);
      setEditing(false);
    } catch (err) {
      pushToast({
        title: "Update failed",
        body: err instanceof ApiError ? err.message : "Could not update group.",
        variant: "error",
      });
    } finally {
      setBusy(false);
    }
  }

  async function handleAvatarUpload(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setBusy(true);
    try {
      const updated = await conversationsApi.uploadGroupAvatar(conv.id, file);
      upsertConversation(updated);
    } catch (err) {
      pushToast({
        title: "Avatar update failed",
        body: err instanceof ApiError ? err.message : "Could not upload image.",
        variant: "error",
      });
    } finally {
      setBusy(false);
    }
  }

  async function handleSearchAdd(query: string) {
    setAddSearch(query);
    if (query.trim().length < 2) {
      setCandidates([]);
      return;
    }
    try {
      const users = await usersApi.search(query.trim());
      setCandidates(users.filter((u) => !memberIds.has(u.id)));
    } catch {
      setCandidates([]);
    }
  }

  async function handleAddMember(userId: string) {
    setBusy(true);
    try {
      const updated = await conversationsApi.addMembers(conv.id, [userId]);
      upsertConversation(updated);
      setCandidates((prev) => prev.filter((u) => u.id !== userId));
      setAddSearch("");
    } catch (err) {
      pushToast({
        title: "Could not add member",
        body: err instanceof ApiError ? err.message : "Operation failed.",
        variant: "error",
      });
    } finally {
      setBusy(false);
    }
  }

  async function handleToggleRole(targetUserId: string, currentRole: "admin" | "member") {
    setBusy(true);
    try {
      const nextRole = currentRole === "admin" ? "member" : "admin";
      const updated = await conversationsApi.updateMemberRole(
        conv.id,
        targetUserId,
        nextRole
      );
      upsertConversation(updated);
    } catch (err) {
      pushToast({
        title: "Role change failed",
        body: err instanceof ApiError ? err.message : "Could not update role.",
        variant: "error",
      });
    } finally {
      setBusy(false);
    }
  }

  async function handleRemoveOrLeave(targetUserId: string) {
    setBusy(true);
    try {
      const res = await conversationsApi.removeMember(conv.id, targetUserId);
      if (targetUserId === user?.id || !res.conversation) {
        removeConversationLocal(conv.id);
        onClose();
      } else {
        upsertConversation(res.conversation);
      }
    } catch (err) {
      pushToast({
        title: "Action failed",
        body: err instanceof ApiError ? err.message : "Could not update membership.",
        variant: "error",
      });
    } finally {
      setBusy(false);
    }
  }

  const canConfigureTimer = conv.type === "direct" || isAdmin;
  const currentTimer = conv.disappearing_timer_seconds ?? null;

  async function handleTimerChange(value: string) {
    const seconds = value === "off" ? null : Number(value);
    setBusy(true);
    try {
      await setDisappearingTimer(conv.id, seconds);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <div
        aria-hidden="true"
        onClick={onClose}
        className="fixed inset-0 z-30 bg-black/25 backdrop-blur-[1px] xl:hidden"
      />
      <aside
        aria-label="Conversation details"
        className="fixed inset-y-0 right-0 z-40 flex h-screen max-h-screen w-80 max-w-full shrink-0 flex-col border-l border-border bg-card shadow-xl xl:static xl:h-full xl:shadow-none"
      >
      <div className="flex items-center justify-between border-b border-border px-4 py-3.5">
        <h3 className="text-sm font-semibold">
          {conv.type === "group" ? "Group Info" : "Contact Info"}
        </h3>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          onClick={onClose}
          aria-label="Close info drawer"
        >
          <X className="size-4" />
        </Button>
      </div>

      <div className="flex-1 space-y-5 overflow-y-auto p-4">
        <div className="flex flex-col items-center text-center">
          <div className="relative">
            <UserAvatar
              name={title}
              avatarUrl={avatarUrl}
              isOnline={peer?.is_online ?? false}
              showPresence={conv.type === "direct"}
              size="lg"
            />
            {conv.type === "group" && isAdmin ? (
              <label
                title="Change group avatar"
                className="absolute -right-1 -bottom-1 flex size-7 cursor-pointer items-center justify-center rounded-full border border-border bg-background shadow-sm hover:bg-muted"
              >
                {busy ? (
                  <Loader2 className="size-3.5 animate-spin" />
                ) : (
                  <Camera className="size-3.5" />
                )}
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/gif"
                  className="sr-only"
                  onChange={handleAvatarUpload}
                />
              </label>
            ) : null}
          </div>

          <h4 className="mt-3 text-base font-semibold">{title}</h4>

          {conv.type === "direct" && peer ? (
            <div className="mt-1 space-y-1 text-xs text-muted-foreground">
              <p>
                {peer.username ? `@${peer.username}` : ""}{" "}
                {peer.phone_number ?? ""}
              </p>
              <p>
                {peer.is_online
                  ? "Online"
                  : formatLastSeenLabel(peer.last_seen_at)}
              </p>
              {peer.about ? (
                <p className="pt-2 text-foreground/80">{peer.about}</p>
              ) : null}
            </div>
          ) : (
            <div className="mt-1 space-y-2 text-xs text-muted-foreground">
              <p>{conv.members.length} members</p>
              {conv.description ? (
                <p className="text-foreground/80">{conv.description}</p>
              ) : null}
              {isAdmin && !editing ? (
                <Button
                  type="button"
                  variant="outline"
                  size="xs"
                  onClick={() => {
                    setNameDraft(conv.name ?? "");
                    setDescDraft(conv.description ?? "");
                    setEditing(true);
                  }}
                >
                  Edit Group Details
                </Button>
              ) : null}
            </div>
          )}
        </div>

        {conv.type === "group" && editing ? (
          <form
            onSubmit={handleSaveGroupInfo}
            className="space-y-2 rounded-xl border border-border bg-muted/40 p-3"
          >
            <Input
              value={nameDraft}
              onChange={(e) => setNameDraft(e.target.value)}
              placeholder="Group name"
              required
            />
            <Input
              value={descDraft}
              onChange={(e) => setDescDraft(e.target.value)}
              placeholder="Description"
            />
            <div className="flex gap-2">
              <Button type="submit" size="xs" disabled={busy}>
                Save
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="xs"
                onClick={() => setEditing(false)}
              >
                Cancel
              </Button>
            </div>
          </form>
        ) : null}

        <div className="space-y-2 border-t border-border pt-4">
          <div className="flex items-center justify-between gap-2">
            <span className="flex items-center gap-1.5 text-xs font-medium">
              <Timer className="size-3.5 text-[var(--signal-blue)]" />
              <span>Disappearing Messages</span>
            </span>
            <span className="text-xs text-muted-foreground">
              {formatDisappearingTimer(currentTimer)}
            </span>
          </div>
          {canConfigureTimer ? (
            <select
              aria-label="Disappearing messages timer"
              disabled={busy}
              value={currentTimer === null ? "off" : String(currentTimer)}
              onChange={(e) => void handleTimerChange(e.target.value)}
              className="h-8 w-full rounded-lg border border-border bg-background px-2.5 text-xs outline-none focus:border-[var(--signal-blue)]"
            >
              {DISAPPEARING_PRESETS.map((preset) => (
                <option
                  key={preset.label}
                  value={preset.seconds === null ? "off" : String(preset.seconds)}
                >
                  {preset.label}
                </option>
              ))}
            </select>
          ) : (
            <p className="text-[11px] text-muted-foreground">
              Only group administrators can change this timer.
            </p>
          )}
        </div>

        {conv.type === "group" ? (
          <>
            {isAdmin ? (
              <div className="space-y-2 border-t border-border pt-4">
                <p className="text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
                  Add Members
                </p>
                <Input
                  placeholder="Search user to add..."
                  value={addSearch}
                  onChange={(e) => void handleSearchAdd(e.target.value)}
                  className="h-8 text-xs"
                />
                {candidates.map((cand) => (
                  <div
                    key={cand.id}
                    className="flex items-center justify-between rounded-lg px-2 py-1.5 hover:bg-muted/60"
                  >
                    <span className="truncate text-xs font-medium">
                      {cand.display_name}
                    </span>
                    <Button
                      type="button"
                      size="xs"
                      disabled={busy}
                      onClick={() => void handleAddMember(cand.id)}
                    >
                      <UserPlus className="size-3" />
                      Add
                    </Button>
                  </div>
                ))}
              </div>
            ) : null}

            <div className="space-y-2 border-t border-border pt-4">
              <p className="text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
                Members ({conv.members.length})
              </p>

              <div className="space-y-1">
                {conv.members.map((member) => (
                  <div
                    key={member.user_id}
                    className="flex items-center justify-between gap-2 rounded-xl px-2 py-1.5 hover:bg-muted/50"
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      <UserAvatar
                        name={member.user.display_name}
                        avatarUrl={member.user.avatar_url}
                        isOnline={
                          member.user_id === user.id
                            ? wsStatus === "connected"
                            : member.user.is_online
                        }
                        showPresence
                        size="sm"
                      />
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="truncate text-xs font-medium">
                            {member.user.display_name}
                            {member.user_id === user.id ? " (You)" : ""}
                          </span>
                          {member.role === "admin" ? (
                            <Badge variant="secondary">Admin</Badge>
                          ) : null}
                        </div>
                        <p className="truncate text-[11px] text-muted-foreground">
                          {member.user.username
                            ? `@${member.user.username}`
                            : member.user.phone_number}
                        </p>
                      </div>
                    </div>

                    {isAdmin && member.user_id !== user.id ? (
                      <div className="flex shrink-0 items-center gap-0.5">
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon-xs"
                          disabled={busy}
                          title={
                            member.role === "admin"
                              ? "Demote from admin"
                              : "Make admin"
                          }
                          onClick={() =>
                            void handleToggleRole(member.user_id, member.role)
                          }
                        >
                          {member.role === "admin" ? (
                            <ShieldOff className="size-3.5" />
                          ) : (
                            <Shield className="size-3.5" />
                          )}
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon-xs"
                          disabled={busy}
                          title="Remove from group"
                          onClick={() =>
                            void handleRemoveOrLeave(member.user_id)
                          }
                        >
                          <UserMinus className="size-3.5 text-destructive" />
                        </Button>
                      </div>
                    ) : null}
                  </div>
                ))}
              </div>
            </div>

            <div className="border-t border-border pt-4">
              <Button
                type="button"
                variant="destructive"
                disabled={busy}
                onClick={() => void handleRemoveOrLeave(user.id)}
                className="w-full rounded-xl"
              >
                <LogOut className="size-4" />
                <span>Leave Group</span>
              </Button>
            </div>
          </>
        ) : null}
      </div>
    </aside>
    </>
  );
}
