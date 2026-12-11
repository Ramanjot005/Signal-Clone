"use client";

import type { ReactNode } from "react";
import { LogOut, MessageSquare, Settings, Users } from "lucide-react";

import { SignalLogo } from "@/components/common/signal-logo";
import { ThemeToggle } from "@/components/common/theme-toggle";
import { UserAvatar } from "@/components/common/user-avatar";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { User } from "@/types";

export type AppSection = "chats" | "contacts";

interface AppShellProps {
  user?: User | null;
  sidebar?: ReactNode;
  children: ReactNode;
  activeSection?: AppSection;
  unreadTotal?: number;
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
  mobileShowMain = false,
  onSelectSection,
  onOpenSettings,
  onLogout,
}: AppShellProps) {
  return (
    <div className="flex h-screen w-full overflow-hidden bg-background text-foreground">
      {/* Left Desktop Navigation Rail */}
      <aside
        aria-label="Primary navigation"
        className="flex w-16 shrink-0 flex-col items-center justify-between border-r border-border bg-[var(--signal-rail)] py-3"
      >
        <div className="flex flex-col items-center gap-4">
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
                isOnline={user.is_online}
                showPresence
              />
            </button>
          ) : (
            <SignalLogo className="size-10 rounded-2xl" />
          )}

          <nav className="flex flex-col items-center gap-2 pt-2">
            <div className="relative">
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label="Chats"
                title="Chats"
                onClick={() => onSelectSection?.("chats")}
                className={cn(
                  "size-10 rounded-xl text-muted-foreground",
                  activeSection === "chats" &&
                    "bg-accent text-[var(--signal-blue)]"
                )}
              >
                <MessageSquare className="size-5" />
              </Button>
              {unreadTotal > 0 ? (
                <span className="pointer-events-none absolute -top-1 -right-1 flex min-w-4.5 items-center justify-center rounded-full bg-[var(--signal-blue)] px-1 text-[10px] font-semibold text-white">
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
                "size-10 rounded-xl text-muted-foreground",
                activeSection === "contacts" &&
                  "bg-accent text-[var(--signal-blue)]"
              )}
            >
              <Users className="size-5" />
            </Button>
          </nav>
        </div>

        <div className="flex flex-col items-center gap-2">
          <ThemeToggle />
          {onOpenSettings ? (
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label="Settings"
              title="Profile & Settings"
              onClick={onOpenSettings}
              className="size-10 rounded-xl text-muted-foreground hover:text-foreground"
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
              className="size-10 rounded-xl text-muted-foreground hover:text-destructive"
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
            "w-full shrink-0 flex-col border-r border-border bg-sidebar md:flex md:w-80 lg:w-96",
            mobileShowMain ? "hidden" : "flex"
          )}
        >
          {sidebar}
        </section>
      ) : null}

      {/* Main Content Stage */}
      <main
        className={cn(
          "min-w-0 flex-1 flex-col bg-[var(--signal-canvas)] md:flex",
          sidebar && !mobileShowMain ? "hidden" : "flex"
        )}
      >
        {children}
      </main>
    </div>
  );
}
