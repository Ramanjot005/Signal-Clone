"use client";

import { useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowRight,
  AtSign,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Phone,
} from "lucide-react";

import {
  CountryCodeSelect,
  DEFAULT_COUNTRY,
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

const USERNAME_RE = /^[a-zA-Z0-9_]{3,32}$/;
const E164_PHONE_RE = /^\+[1-9]\d{6,14}$/;

function sanitizePhoneInput(value: string): string {
  return value.replace(/[^\d\s()-]/g, "");
}

export default function LoginPage() {
  const router = useRouter();
  const { user, isLoading, login } = useAuth();

  const [mode, setMode] = useState<"phone" | "username">("phone");
  const [country, setCountry] = useState<CountryOption>(DEFAULT_COUNTRY);
  const [phoneLocal, setPhoneLocal] = useState("");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);

  const [showDemo, setShowDemo] = useState(false);
  const [revealDemoPassword, setRevealDemoPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  useEffect(() => {
    if (!isLoading && user) {
      router.replace("/");
    }
  }, [isLoading, user, router]);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (submitting) return;
    setError(null);
    setSuccess(null);

    let identifier = "";
    if (mode === "phone") {
      if (/[a-zA-Z@]/.test(phoneLocal)) {
        setError(
          "Phone login accepts digits only. Switch to Username to sign in with a username."
        );
        return;
      }
      const digits = phoneLocal.replace(/\D/g, "");
      if (!digits) {
        setError("Enter your phone number.");
        return;
      }
      const candidate = `${country.dialCode}${digits}`;
      if (!E164_PHONE_RE.test(candidate)) {
        setError("Enter a valid phone number (7 to 15 digits total).");
        return;
      }
      identifier = candidate;
    } else {
      const cleaned = username.trim().replace(/^@/, "");
      if (!cleaned) {
        setError("Enter your username.");
        return;
      }
      if (!USERNAME_RE.test(cleaned)) {
        setError(
          "Username must be 3 to 32 characters (letters, numbers, or underscores)."
        );
        return;
      }
      identifier = cleaned.toLowerCase();
    }

    if (!password) {
      setError("Enter your password.");
      return;
    }

    setSubmitting(true);
    try {
      const signedInUser = await login(identifier, password);
      setSuccess(`Signed in as ${signedInUser.display_name}. Redirecting...`);
      window.setTimeout(() => setSuccess(null), 1200);
      router.replace("/");
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : "Unable to sign in right now. Please check your connection and try again."
      );
    } finally {
      setSubmitting(false);
    }
  }

  function fillDemo(demoUsername: string) {
    if (submitting) return;
    setMode("username");
    setUsername(demoUsername);
    setPassword("SignalDemo123!");
    setError(null);
    setSuccess(null);
  }

  function switchMode(nextMode: "phone" | "username") {
    if (submitting) return;
    setMode(nextMode);
    setError(null);
    setSuccess(null);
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
              Sign in with your phone number or username, or create a new
              account.
            </p>
          </div>

          <div
            role="tablist"
            aria-label="Sign in method"
            className="grid grid-cols-2 gap-1.5 rounded-xl bg-muted p-1"
          >
            <button
              type="button"
              role="tab"
              aria-selected={mode === "phone"}
              disabled={submitting}
              onClick={() => switchMode("phone")}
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
              role="tab"
              aria-selected={mode === "username"}
              disabled={submitting}
              onClick={() => switchMode("username")}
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

          {success ? (
            <div
              role="status"
              className="flex items-center gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3.5 py-2.5 text-xs font-medium text-emerald-700 dark:text-emerald-400"
            >
              <CheckCircle2 className="size-4 shrink-0" />
              <span>{success}</span>
            </div>
          ) : null}

          <form onSubmit={handleSubmit} noValidate className="space-y-4">
            {mode === "phone" ? (
              <div className="space-y-1.5">
                <label
                  htmlFor="login-phone"
                  className="text-xs font-medium text-muted-foreground"
                >
                  Phone Number
                </label>
                <div className="flex items-center gap-2">
                  <CountryCodeSelect
                    value={country}
                    onChange={setCountry}
                    disabled={submitting}
                  />
                  <Input
                    key="login-phone-input"
                    id="login-phone"
                    name="phone_national"
                    type="tel"
                    inputMode="numeric"
                    placeholder="98765 43210"
                    value={phoneLocal}
                    onChange={(e) => {
                      setPhoneLocal(sanitizePhoneInput(e.target.value));
                      if (error) setError(null);
                    }}
                    disabled={submitting}
                    className="h-11 flex-1 tabular-nums"
                    autoComplete="off"
                    data-lpignore="true"
                    data-1p-ignore="true"
                    data-form-type="other"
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
                    key="login-username-input"
                    id="login-username"
                    name="username"
                    type="text"
                    placeholder="alice"
                    value={username}
                    onChange={(e) => {
                      setUsername(e.target.value);
                      if (error) setError(null);
                    }}
                    disabled={submitting}
                    className="h-11 pl-7"
                    autoComplete="username"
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
                  name="password"
                  type={showPassword ? "text" : "password"}
                  placeholder="Enter your password"
                  value={password}
                  onChange={(e) => {
                    setPassword(e.target.value);
                    if (error) setError(null);
                  }}
                  disabled={submitting}
                  className="h-11 pr-10"
                  autoComplete="current-password"
                />
                <button
                  type="button"
                  aria-label={showPassword ? "Hide password" : "Show password"}
                  onClick={() => setShowPassword((prev) => !prev)}
                  disabled={submitting}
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
                <>
                  <Loader2 className="size-4 animate-spin" />
                  <span>Signing in...</span>
                </>
              ) : (
                <>
                  <span>Sign In</span>
                  <ArrowRight className="size-4" />
                </>
              )}
            </Button>
          </form>

          <div className="rounded-xl border border-border bg-muted/40">
            <button
              type="button"
              aria-expanded={showDemo}
              onClick={() => setShowDemo((prev) => !prev)}
              className="flex w-full items-center justify-between px-3.5 py-2.5 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground"
            >
              <span className="flex items-center gap-1.5">
                <KeyRound className="size-3.5" />
                <span>Show demo credentials</span>
              </span>
              {showDemo ? (
                <ChevronUp className="size-3.5" />
              ) : (
                <ChevronDown className="size-3.5" />
              )}
            </button>

            {showDemo ? (
              <div className="space-y-2.5 border-t border-border px-3.5 pt-2.5 pb-3.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-muted-foreground">Shared password:</span>
                  <div className="flex items-center gap-1.5">
                    <span className="font-mono text-[11px] text-foreground">
                      {revealDemoPassword ? "SignalDemo123!" : "••••••••••••••"}
                    </span>
                    <button
                      type="button"
                      onClick={() => setRevealDemoPassword((prev) => !prev)}
                      className="text-[11px] font-medium text-[var(--signal-blue)] hover:underline"
                    >
                      {revealDemoPassword ? "Hide" : "Reveal"}
                    </button>
                  </div>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {DEMO_ACCOUNTS.map((demo) => (
                    <button
                      key={demo.username}
                      type="button"
                      disabled={submitting}
                      title={`${demo.label} (${demo.phone})`}
                      onClick={() => fillDemo(demo.username)}
                      className="rounded-lg border border-border bg-background px-2.5 py-1 text-xs font-medium transition-colors hover:border-[var(--signal-blue)] hover:bg-accent"
                    >
                      @{demo.username}
                    </button>
                  ))}
                </div>
              </div>
            ) : null}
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
