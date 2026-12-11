"use client";

import type { ReactNode } from "react";
import { MessageSquare, Settings, ShieldCheck, Users } from "lucide-react";

import { SignalLogo } from "@/components/common/signal-logo";
import { ThemeToggle } from "@/components/common/theme-toggle";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

interface AppShellProps {
  sidebar?: ReactNode;
  children: ReactNode;
  activeSection?: "chats" | "contacts" | "settings";
}

export function AppShell({
  sidebar,
  children,
  activeSection = "chats",
}: AppShellProps) {
  return (
    <div className="flex h-screen w-full overflow-hidden bg-background text-foreground">
      {/* Left Desktop Navigation Rail */}
      <aside
        aria-label="Primary navigation"
        className="flex w-16 shrink-0 flex-col items-center justify-between border-r border-border bg-[var(--signal-rail)] py-3"
      >
        <div className="flex flex-col items-center gap-4">
          <SignalLogo className="size-10 rounded-2xl" />

          <nav className="flex flex-col items-center gap-2 pt-2">
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label="Chats"
              className={cn(
                "size-10 rounded-xl",
                activeSection === "chats" &&
                  "bg-accent text-[var(--signal-blue)]"
              )}
            >
              <MessageSquare className="size-5" />
            </Button>

            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label="Contacts"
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
          <div
            title="Private session foundation"
            className="flex size-8 items-center justify-center rounded-lg text-muted-foreground"
          >
            <ShieldCheck className="size-4" />
          </div>
          <ThemeToggle />
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label="Settings"
            className={cn(
              "size-10 rounded-xl text-muted-foreground",
              activeSection === "settings" &&
                "bg-accent text-[var(--signal-blue)]"
            )}
          >
            <Settings className="size-5" />
          </Button>
        </div>
      </aside>

      {/* Optional Conversation/Navigation Sidebar */}
      {sidebar ? (
        <section className="hidden w-80 shrink-0 flex-col border-r border-border bg-sidebar md:flex">
          {sidebar}
        </section>
      ) : null}

      {/* Main Content Stage */}
      <main className="flex min-w-0 flex-1 flex-col bg-[var(--signal-canvas)]">
        {children}
      </main>
    </div>
  );
}
