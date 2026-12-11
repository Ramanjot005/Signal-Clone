"use client";

import { useEffect, useState } from "react";
import { CheckCircle2, Lock, Radio, ServerCrash } from "lucide-react";

import { SignalLogo } from "@/components/common/signal-logo";
import { AppShell } from "@/components/layout/app-shell";
import { Button } from "@/components/ui/button";
import { env } from "@/lib/env";

interface HealthResponse {
  status: string;
  database: string;
  environment: string;
}

export default function HomePage() {
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    fetch(`${env.apiUrl}/health`)
      .then(async (res) => {
        if (!res.ok) {
          throw new Error(`HTTP ${res.status}`);
        }
        return (await res.json()) as HealthResponse;
      })
      .then((data) => {
        if (active) {
          setHealth(data);
          setError(null);
        }
      })
      .catch((err: unknown) => {
        if (active) {
          setError(err instanceof Error ? err.message : "Backend offline");
        }
      });

    return () => {
      active = false;
    };
  }, []);

  const sidebarPlaceholder = (
    <div className="flex h-full flex-col justify-between p-4">
      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-semibold tracking-tight">Chats</h2>
          <span className="rounded-full bg-accent px-2 py-0.5 text-xs font-medium text-[var(--signal-blue)]">
            Phase 1
          </span>
        </div>
        <p className="text-xs leading-relaxed text-muted-foreground">
          Design system, Tailwind v4 tokens, shadcn/ui primitives, Lucide icons,
          and theme foundations are configured.
        </p>
      </div>
      <div className="rounded-xl border border-border bg-card p-3 text-xs text-muted-foreground">
        Authentication, contacts, and real-time chat views will be connected in
        subsequent phases.
      </div>
    </div>
  );

  return (
    <AppShell sidebar={sidebarPlaceholder} activeSection="chats">
      <div className="flex flex-1 items-center justify-center p-6">
        <div className="w-full max-w-md space-y-6 rounded-2xl border border-border bg-card p-8 text-center shadow-sm">
          <div className="flex justify-center">
            <SignalLogo className="size-14 rounded-2xl" />
          </div>

          <div className="space-y-2">
            <h1 className="text-2xl font-semibold tracking-tight">
              Signal Desktop Clone
            </h1>
            <p className="text-sm text-muted-foreground">
              Phase 1 frontend foundation ready with Next.js App Router,
              Tailwind CSS, shadcn/ui, Lucide icons, and light/dark themes.
            </p>
          </div>

          <div className="rounded-xl border border-border bg-muted/50 p-4 text-left text-sm">
            <div className="flex items-center justify-between">
              <span className="flex items-center gap-2 font-medium">
                <Radio className="size-4 text-[var(--signal-blue)]" />
                Backend API Status
              </span>
              {health ? (
                <span className="inline-flex items-center gap-1 text-xs font-medium text-[var(--signal-online)]">
                  <CheckCircle2 className="size-3.5" />
                  {health.status.toUpperCase()} ({health.database})
                </span>
              ) : error ? (
                <span className="inline-flex items-center gap-1 text-xs font-medium text-destructive">
                  <ServerCrash className="size-3.5" />
                  Unreachable ({error})
                </span>
              ) : (
                <span className="text-xs text-muted-foreground">
                  Checking...
                </span>
              )}
            </div>
          </div>

          <div className="flex items-center justify-center gap-2 text-xs text-muted-foreground">
            <Lock className="size-3.5" />
            <span>Phase 2 will add Auth, OTP verification &amp; Contacts</span>
          </div>

          <div className="flex justify-center gap-3">
            <Button type="button" variant="default" disabled>
              Chat Workspace (Next Phase)
            </Button>
          </div>
        </div>
      </div>
    </AppShell>
  );
}
