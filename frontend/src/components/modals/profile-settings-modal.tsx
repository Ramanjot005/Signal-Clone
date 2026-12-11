"use client";

import { useState, type ChangeEvent, type FormEvent } from "react";
import {
  Camera,
  Loader2,
  LogOut,
  Monitor,
  Moon,
  Palette,
  Sun,
  User as UserIcon,
  X,
} from "lucide-react";

import { UserAvatar } from "@/components/common/user-avatar";
import { useAuth } from "@/components/providers/auth-provider";
import { useTheme, type ThemeMode } from "@/components/providers/theme-provider";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ApiError, authApi } from "@/lib/api";
import { cn } from "@/lib/utils";

interface ProfileSettingsModalProps {
  open: boolean;
  onClose: () => void;
}

export function ProfileSettingsModal({
  open,
  onClose,
}: ProfileSettingsModalProps) {
  const { user, setUser, logout } = useAuth();
  const { theme, setTheme } = useTheme();

  const [tab, setTab] = useState<"profile" | "appearance">("profile");
  const [displayName, setDisplayName] = useState(user?.display_name ?? "");
  const [about, setAbout] = useState(user?.about ?? "");
  const [saving, setSaving] = useState(false);
  const [uploadingAvatar, setUploadingAvatar] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  if (!open || !user) return null;

  async function handleSaveProfile(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    setMessage(null);
    try {
      const updated = await authApi.updateProfile({
        display_name: displayName,
        about,
      });
      setUser(updated);
      setMessage("Profile saved.");
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : "Failed to save profile."
      );
    } finally {
      setSaving(false);
    }
  }

  async function handleAvatarChange(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingAvatar(true);
    setError(null);
    setMessage(null);
    try {
      const updated = await authApi.uploadAvatar(file);
      setUser(updated);
      setMessage("Avatar updated.");
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : "Failed to upload avatar."
      );
    } finally {
      setUploadingAvatar(false);
    }
  }

  const themeOptions: { value: ThemeMode; label: string; icon: typeof Sun }[] =
    [
      { value: "light", label: "Light", icon: Sun },
      { value: "dark", label: "Dark", icon: Moon },
      { value: "system", label: "System", icon: Monitor },
    ];

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Settings"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs"
    >
      <div className="w-full max-w-lg overflow-hidden rounded-2xl border border-border bg-card shadow-xl">
        <div className="flex items-center justify-between border-b border-border px-6 py-4">
          <h2 className="text-base font-semibold">Settings</h2>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            onClick={onClose}
            aria-label="Close settings"
          >
            <X className="size-4" />
          </Button>
        </div>

        <div className="grid grid-cols-2 border-b border-border bg-muted/40 p-1.5">
          <button
            type="button"
            onClick={() => setTab("profile")}
            className={cn(
              "flex items-center justify-center gap-2 rounded-xl py-2 text-xs font-medium transition-colors",
              tab === "profile"
                ? "bg-card text-foreground shadow-xs"
                : "text-muted-foreground hover:text-foreground"
            )}
          >
            <UserIcon className="size-3.5" />
            <span>Profile</span>
          </button>
          <button
            type="button"
            onClick={() => setTab("appearance")}
            className={cn(
              "flex items-center justify-center gap-2 rounded-xl py-2 text-xs font-medium transition-colors",
              tab === "appearance"
                ? "bg-card text-foreground shadow-xs"
                : "text-muted-foreground hover:text-foreground"
            )}
          >
            <Palette className="size-3.5" />
            <span>Appearance &amp; Account</span>
          </button>
        </div>

        <div className="p-6">
          {error ? (
            <p className="mb-4 rounded-xl bg-destructive/10 px-3 py-2 text-xs text-destructive">
              {error}
            </p>
          ) : null}
          {message ? (
            <p className="mb-4 rounded-xl bg-emerald-500/10 px-3 py-2 text-xs text-emerald-600 dark:text-emerald-400">
              {message}
            </p>
          ) : null}

          {tab === "profile" ? (
            <div className="space-y-5">
              <div className="flex items-center gap-4">
                <div className="relative">
                  <UserAvatar
                    name={user.display_name}
                    avatarUrl={user.avatar_url}
                    size="lg"
                  />
                  <label
                    title="Upload new avatar"
                    className="absolute -right-1 -bottom-1 flex size-7 cursor-pointer items-center justify-center rounded-full border border-border bg-background shadow-sm hover:bg-muted"
                  >
                    {uploadingAvatar ? (
                      <Loader2 className="size-3.5 animate-spin" />
                    ) : (
                      <Camera className="size-3.5" />
                    )}
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp,image/gif"
                      className="sr-only"
                      onChange={handleAvatarChange}
                    />
                  </label>
                </div>
                <div className="min-w-0">
                  <p className="truncate text-base font-semibold">
                    {user.display_name}
                  </p>
                  <p className="truncate text-xs text-muted-foreground">
                    {user.username ? `@${user.username}` : ""}
                    {user.username && user.phone_number ? " · " : ""}
                    {user.phone_number ?? ""}
                  </p>
                </div>
              </div>

              <form onSubmit={handleSaveProfile} className="space-y-3.5">
                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-muted-foreground">
                    Display Name
                  </label>
                  <Input
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    required
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-muted-foreground">
                    About
                  </label>
                  <Input
                    value={about}
                    onChange={(e) => setAbout(e.target.value)}
                    placeholder="Write a short status..."
                  />
                </div>

                <Button
                  type="submit"
                  disabled={saving}
                  className="h-10 w-full rounded-xl bg-[var(--signal-blue)] text-white hover:bg-[var(--signal-blue-hover)]"
                >
                  {saving ? (
                    <Loader2 className="size-4 animate-spin" />
                  ) : (
                    "Save Profile"
                  )}
                </Button>
              </form>
            </div>
          ) : (
            <div className="space-y-6">
              <div className="space-y-2.5">
                <p className="text-xs font-semibold tracking-wider text-muted-foreground uppercase">
                  Theme
                </p>
                <div className="grid grid-cols-3 gap-2.5">
                  {themeOptions.map(({ value, label, icon: Icon }) => (
                    <button
                      key={value}
                      type="button"
                      onClick={() => setTheme(value)}
                      className={cn(
                        "flex flex-col items-center justify-center gap-2 rounded-xl border px-3 py-3 text-xs font-medium transition-colors",
                        theme === value
                          ? "border-[var(--signal-blue)] bg-accent text-[var(--signal-blue)]"
                          : "border-border hover:bg-muted"
                      )}
                    >
                      <Icon className="size-4" />
                      <span>{label}</span>
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-2 rounded-xl border border-border bg-muted/40 p-3.5 text-xs">
                <p className="font-semibold">Account Details</p>
                <p className="text-muted-foreground">
                  Phone: {user.phone_number ?? "Not set"}
                </p>
                <p className="text-muted-foreground">
                  Username: {user.username ? `@${user.username}` : "Not set"}
                </p>
              </div>

              <Button
                type="button"
                variant="destructive"
                onClick={async () => {
                  await logout();
                  onClose();
                }}
                className="h-10 w-full rounded-xl"
              >
                <LogOut className="size-4" />
                <span>Sign Out</span>
              </Button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
