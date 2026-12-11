"use client";

import { useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowRight,
  AtSign,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Phone,
} from "lucide-react";

import {
  COUNTRIES,
  CountryCodeSelect,
  type CountryOption,
} from "@/components/auth/country-code-select";
import { SignalLogo } from "@/components/common/signal-logo";
import { ThemeToggle } from "@/components/common/theme-toggle";
import { useAuth } from "@/components/providers/auth-provider";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ApiError } from "@/lib/api";

const DEMO_ACCOUNTS = [
  { username: "alice", phone: "+15550101", label: "Alice Chen" },
  { username: "bob", phone: "+15550102", label: "Bob Martinez" },
  { username: "charlie", phone: "+15550103", label: "Charlie Patel" },
  { username: "diana", phone: "+15550104", label: "Diana Brooks" },
  { username: "evan", phone: "+15550105", label: "Evan Wright" },
];

export default function LoginPage() {
  const router = useRouter();
  const { user, isLoading, login } = useAuth();

  const [mode, setMode] = useState<"phone" | "username">("phone");
  const [country, setCountry] = useState<CountryOption>(COUNTRIES[0]);
  const [phoneLocal, setPhoneLocal] = useState("");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!isLoading && user) {
      router.replace("/");
    }
  }, [isLoading, user, router]);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    const identifier =
      mode === "phone"
        ? `${country.dialCode}${phoneLocal.replace(/\D/g, "")}`
        : username.trim().replace(/^@/, "");

    if (!identifier || identifier === country.dialCode) {
      setError(
        mode === "phone"
          ? "Enter your phone number."
          : "Enter your username."
      );
      return;
    }

    setSubmitting(true);
    try {
      await login(identifier, password);
      router.replace("/");
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : "Unable to sign in right now."
      );
    } finally {
      setSubmitting(false);
    }
  }

  function fillDemo(demoUsername: string) {
    setMode("username");
    setUsername(demoUsername);
    setPassword("SignalDemo123!");
    setError(null);
  }

  return (
    <div className="flex min-h-screen flex-col bg-muted/30 text-foreground dark:bg-background">
      <header className="flex items-center justify-between px-6 py-4">
        <div className="flex items-center gap-2.5">
          <SignalLogo className="size-8 rounded-xl" />
          <span className="text-sm font-semibold tracking-tight">Signal</span>
        </div>
        <ThemeToggle />
      </header>

      <main className="flex flex-1 items-center justify-center px-4 py-6">
        <div className="w-full max-w-[440px] space-y-6 rounded-2xl border border-border bg-card p-7 shadow-sm sm:p-8">
          <div className="space-y-1.5 text-center">
            <h1 className="text-xl font-semibold tracking-tight">
              Sign in to Signal
            </h1>
            <p className="text-xs text-muted-foreground">
              Sign in with your phone number or username, or register with mock
              OTP.
            </p>
          </div>

          <div className="grid grid-cols-2 gap-1.5 rounded-xl bg-muted p-1">
            <button
              type="button"
              onClick={() => {
                setMode("phone");
                setError(null);
              }}
              className={`flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-medium transition-colors ${
                mode === "phone"
                  ? "bg-card text-foreground shadow-xs"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              <Phone className="size-3.5" />
              <span>Phone Number</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setMode("username");
                setError(null);
              }}
              className={`flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-medium transition-colors ${
                mode === "username"
                  ? "bg-card text-foreground shadow-xs"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              <AtSign className="size-3.5" />
              <span>Username</span>
            </button>
          </div>

          {error ? (
            <div
              role="alert"
              className="rounded-xl border border-destructive/30 bg-destructive/10 px-3.5 py-2.5 text-xs font-medium text-destructive"
            >
              {error}
            </div>
          ) : null}

          <form onSubmit={handleSubmit} className="space-y-4">
            {mode === "phone" ? (
              <div className="space-y-1.5">
                <label
                  htmlFor="login-phone"
                  className="text-xs font-medium text-muted-foreground"
                >
                  Phone Number
                </label>
                <div className="flex items-center gap-2">
                  <CountryCodeSelect value={country} onChange={setCountry} />
                  <Input
                    id="login-phone"
                    type="tel"
                    inputMode="tel"
                    placeholder="555 0101"
                    value={phoneLocal}
                    onChange={(e) => setPhoneLocal(e.target.value)}
                    className="h-11 flex-1 tabular-nums"
                    autoComplete="tel-national"
                    required
                  />
                </div>
              </div>
            ) : (
              <div className="space-y-1.5">
                <label
                  htmlFor="login-username"
                  className="text-xs font-medium text-muted-foreground"
                >
                  Username
                </label>
                <div className="relative">
                  <span className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-sm text-muted-foreground">
                    @
                  </span>
                  <Input
                    id="login-username"
                    placeholder="alice"
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    className="h-11 pl-7"
                    autoComplete="username"
                    required
                  />
                </div>
              </div>
            )}

            <div className="space-y-1.5">
              <label
                htmlFor="login-password"
                className="text-xs font-medium text-muted-foreground"
              >
                Password
              </label>
              <div className="relative">
                <Input
                  id="login-password"
                  type={showPassword ? "text" : "password"}
                  placeholder="Enter your password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="h-11 pr-10"
                  autoComplete="current-password"
                  required
                />
                <button
                  type="button"
                  aria-label={showPassword ? "Hide password" : "Show password"}
                  onClick={() => setShowPassword((prev) => !prev)}
                  className="absolute top-1/2 right-3 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                >
                  {showPassword ? (
                    <EyeOff className="size-4" />
                  ) : (
                    <Eye className="size-4" />
                  )}
                </button>
              </div>
            </div>

            <Button
              type="submit"
              disabled={submitting}
              className="h-11 w-full rounded-xl bg-[var(--signal-blue)] text-sm font-medium text-white hover:bg-[var(--signal-blue-hover)]"
            >
              {submitting ? (
                <Loader2 className="size-4 animate-spin" />
              ) : (
                <>
                  <span>Sign In</span>
                  <ArrowRight className="size-4" />
                </>
              )}
            </Button>
          </form>

          <div className="space-y-2.5 rounded-xl border border-border bg-muted/40 p-3.5">
            <div className="flex items-center justify-between text-xs">
              <span className="flex items-center gap-1.5 font-medium text-muted-foreground">
                <KeyRound className="size-3.5" />
                <span>Seeded Demo Accounts</span>
              </span>
              <span className="font-mono text-[11px] text-muted-foreground">
                SignalDemo123!
              </span>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {DEMO_ACCOUNTS.map((demo) => (
                <button
                  key={demo.username}
                  type="button"
                  title={`${demo.label} (${demo.phone})`}
                  onClick={() => fillDemo(demo.username)}
                  className="rounded-lg border border-border bg-background px-2.5 py-1 text-xs font-medium transition-colors hover:border-[var(--signal-blue)] hover:bg-accent"
                >
                  @{demo.username}
                </button>
              ))}
            </div>
          </div>

          <p className="border-t border-border pt-4 text-center text-xs text-muted-foreground">
            New to Signal?{" "}
            <Link
              href="/register"
              className="font-semibold text-[var(--signal-blue)] hover:underline"
            >
              Register with phone &amp; OTP
            </Link>
          </p>
        </div>
      </main>
    </div>
  );
}
