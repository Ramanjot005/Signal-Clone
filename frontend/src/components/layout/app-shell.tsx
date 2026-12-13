"use client";

import type { ReactNode } from "react";
import { LogOut, MessageSquare, Settings, Users } from "lucide-react";

import { SignalLogo } from "@/components/common/signal-logo";
import { ThemeToggle } from "@/components/common/theme-toggle";
import { UserAvatar } from "@/components/common/user-avatar";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { User, WsConnectionStatus } from "@/types";

export type AppSection = "chats" | "contacts";

interface AppShellProps {
  user?: User | null;
  sidebar?: ReactNode;
  children: ReactNode;
  activeSection?: AppSection;
  unreadTotal?: number;
  wsStatus?: WsConnectionStatus;
  mobileShowMain?: boolean;
  onSelectSection?: (section: AppSection) => void;
  onOpenSettings?: () => void;
  onLogout?: () => void;
}

export function AppShell({
  user,
  sidebar,
  children,
  activeSection = "chats",
  unreadTotal = 0,
  wsStatus = "connected",
  mobileShowMain = false,
  onSelectSection,
  onOpenSettings,
  onLogout,
}: AppShellProps) {
  return (
    <div className="flex h-screen w-full overflow-hidden bg-background text-foreground">
      {/* Narrow Signal Desktop Navigation Rail */}
      <aside
        aria-label="Primary navigation"
        className="flex w-[68px] shrink-0 flex-col items-center justify-between border-r border-border bg-[var(--signal-rail)] py-3.5"
      >
        <div className="flex flex-col items-center gap-5">
          {user ? (
            <button
              type="button"
              onClick={onOpenSettings}
              title={`${user.display_name} — Profile & Settings`}
              className="rounded-full transition-transform hover:scale-105 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <UserAvatar
                name={user.display_name}
                avatarUrl={user.avatar_url}
                isOnline={wsStatus === "connected"}
                showPresence
              />
            </button>
          ) : (
            <SignalLogo className="size-10 rounded-2xl" />
          )}

          <nav className="flex flex-col items-center gap-2">
            <div className="relative">
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label="Chats"
                title="Chats"
                onClick={() => onSelectSection?.("chats")}
                className={cn(
                  "size-11 rounded-xl text-muted-foreground hover:bg-background/70 hover:text-foreground",
                  activeSection === "chats" &&
                    "bg-background text-[var(--signal-blue)] shadow-xs"
                )}
              >
                <MessageSquare className="size-5" />
              </Button>
              {unreadTotal > 0 ? (
                <span className="pointer-events-none absolute -top-1 -right-1 flex min-w-4.5 items-center justify-center rounded-full bg-[var(--signal-blue)] px-1 text-[10px] font-semibold text-white ring-2 ring-[var(--signal-rail)]">
                  {unreadTotal > 99 ? "99+" : unreadTotal}
                </span>
              ) : null}
            </div>

            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label="Contacts"
              title="Contacts"
              onClick={() => onSelectSection?.("contacts")}
              className={cn(
                "size-11 rounded-xl text-muted-foreground hover:bg-background/70 hover:text-foreground",
                activeSection === "contacts" &&
                  "bg-background text-[var(--signal-blue)] shadow-xs"
              )}
            >
              <Users className="size-5" />
            </Button>
          </nav>
        </div>

        <div className="flex flex-col items-center gap-1.5">
          <div
            title={
              wsStatus === "connected"
                ? "Real-time sync connected"
                : wsStatus === "reconnecting"
                  ? "Reconnecting..."
                  : "Connecting..."
            }
            className="mb-1 flex items-center gap-1.5 rounded-full px-2 py-1 text-[10px] text-muted-foreground"
          >
            <span
              className={cn(
                "size-2 rounded-full",
                wsStatus === "connected"
                  ? "bg-[var(--signal-online)]"
                  : wsStatus === "reconnecting"
                    ? "animate-pulse bg-amber-500"
                    : "bg-muted-foreground/40"
              )}
            />
          </div>

          <ThemeToggle />

          {onOpenSettings ? (
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label="Settings"
              title="Settings & Profile"
              onClick={onOpenSettings}
              className="size-10 rounded-xl text-muted-foreground hover:bg-background/70 hover:text-foreground"
            >
              <Settings className="size-5" />
            </Button>
          ) : null}

          {onLogout ? (
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label="Sign out"
              title="Sign out"
              onClick={onLogout}
              className="size-10 rounded-xl text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
            >
              <LogOut className="size-5" />
            </Button>
          ) : null}
        </div>
      </aside>

      {/* Conversation / Contacts Sidebar */}
      {sidebar ? (
        <section
          className={cn(
            "min-w-0 flex-1 flex-col overflow-x-hidden border-r border-border bg-sidebar md:flex md:w-[310px] md:flex-none lg:w-[340px]",
            mobileShowMain ? "hidden" : "flex"
          )}
        >
          {sidebar}
        </section>
      ) : null}

      {/* Main Chat Panel */}
      <main
        className={cn(
          "min-w-0 flex-1 flex-col overflow-x-hidden bg-[var(--signal-canvas)] md:flex",
          sidebar && !mobileShowMain ? "hidden" : "flex"
        )}
      >
        {children}
      </main>
    </div>
  );
}
