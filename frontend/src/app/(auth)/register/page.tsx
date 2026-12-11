"use client";

import { useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  CheckCircle2,
  Loader2,
  ShieldCheck,
  Upload,
} from "lucide-react";

import { SignalLogo } from "@/components/common/signal-logo";
import { ThemeToggle } from "@/components/common/theme-toggle";
import { useAuth } from "@/components/providers/auth-provider";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ApiError, authApi } from "@/lib/api";

export default function RegisterPage() {
  const router = useRouter();
  const { user, isLoading, setUser } = useAuth();

  // Step 1: OTP verification
  const [username, setUsername] = useState("");
  const [phoneNumber, setPhoneNumber] = useState("");
  const [challengeId, setChallengeId] = useState<string | null>(null);
  const [mockOtpHint, setMockOtpHint] = useState<string | null>(null);
  const [otpCode, setOtpCode] = useState("");
  const [verificationToken, setVerificationToken] = useState<string | null>(
    null
  );

  // Step 2: Profile & credentials
  const [displayName, setDisplayName] = useState("");
  const [about, setAbout] = useState("");
  const [password, setPassword] = useState("");
  const [avatarFile, setAvatarFile] = useState<File | null>(null);

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!isLoading && user) {
      router.replace("/");
    }
  }, [isLoading, user, router]);

  const primaryIdentifier = username.trim() || phoneNumber.trim();

  async function handleRequestOtp() {
    if (!primaryIdentifier) {
      setError("Enter a username or phone number first.");
      return;
    }
    setError(null);
    setBusy(true);
    try {
      const res = await authApi.requestOtp(primaryIdentifier);
      setChallengeId(res.challenge_id);
      setMockOtpHint(res.mock_otp);
      setOtpCode("");
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : "Could not send verification code."
      );
    } finally {
      setBusy(false);
    }
  }

  async function handleVerifyOtp(e: FormEvent) {
    e.preventDefault();
    if (!challengeId) return;
    setError(null);
    setBusy(true);
    try {
      const res = await authApi.verifyOtp(challengeId, otpCode.trim());
      setVerificationToken(res.verification_token);
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : "OTP verification failed."
      );
    } finally {
      setBusy(false);
    }
  }

  async function handleRegister(e: FormEvent) {
    e.preventDefault();
    if (!verificationToken) return;
    setError(null);
    setBusy(true);
    try {
      const res = await authApi.register({
        username: username.trim() || undefined,
        phone_number: phoneNumber.trim() || undefined,
        password,
        display_name: displayName.trim(),
        about: about.trim() || undefined,
        verification_token: verificationToken,
      });

      let finalUser = res.user;
      if (avatarFile) {
        finalUser = await authApi.uploadAvatar(avatarFile);
      }
      setUser(finalUser);
      router.replace("/");
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : "Registration failed."
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex min-h-screen flex-col bg-background text-foreground">
      <header className="flex items-center justify-between px-6 py-4">
        <div className="flex items-center gap-2.5">
          <SignalLogo className="size-8 rounded-xl" />
          <span className="text-sm font-semibold tracking-tight">Signal</span>
        </div>
        <ThemeToggle />
      </header>

      <main className="flex flex-1 items-center justify-center px-4 py-8">
        <div className="w-full max-w-md space-y-6 rounded-2xl border border-border bg-card p-8 shadow-sm">
          <div className="space-y-1.5 text-center">
            <h1 className="text-2xl font-semibold tracking-tight">
              Create Signal Account
            </h1>
            <p className="text-sm text-muted-foreground">
              {verificationToken
                ? "Step 2 of 2: Set up your profile & password"
                : "Step 1 of 2: Verify your username or phone number"}
            </p>
          </div>

          {error ? (
            <div
              role="alert"
              className="rounded-xl border border-destructive/30 bg-destructive/10 px-3.5 py-2.5 text-sm text-destructive"
            >
              {error}
            </div>
          ) : null}

          {!verificationToken ? (
            <form onSubmit={handleVerifyOtp} className="space-y-4">
              <div className="space-y-1.5">
                <label
                  htmlFor="reg-username"
                  className="text-xs font-medium text-muted-foreground"
                >
                  Username (optional if phone provided)
                </label>
                <Input
                  id="reg-username"
                  placeholder="e.g. alex_dev"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  disabled={Boolean(challengeId)}
                />
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="reg-phone"
                  className="text-xs font-medium text-muted-foreground"
                >
                  Phone Number (optional if username provided)
                </label>
                <Input
                  id="reg-phone"
                  placeholder="+15550199"
                  value={phoneNumber}
                  onChange={(e) => setPhoneNumber(e.target.value)}
                  disabled={Boolean(challengeId)}
                />
              </div>

              {!challengeId ? (
                <Button
                  type="button"
                  disabled={busy}
                  onClick={handleRequestOtp}
                  className="h-10 w-full rounded-xl bg-[var(--signal-blue)] text-white hover:bg-[var(--signal-blue)]/90"
                >
                  {busy ? (
                    <Loader2 className="size-4 animate-spin" />
                  ) : (
                    "Send Mock OTP Code"
                  )}
                </Button>
              ) : (
                <div className="space-y-3 rounded-xl border border-border bg-muted/40 p-4">
                  <div className="flex items-center justify-between">
                    <span className="flex items-center gap-1.5 text-xs font-medium">
                      <ShieldCheck className="size-4 text-[var(--signal-blue)]" />
                      Verification Code
                    </span>
                    {mockOtpHint ? (
                      <Badge variant="outline">Dev OTP: {mockOtpHint}</Badge>
                    ) : null}
                  </div>

                  <Input
                    placeholder="Enter 6-digit code"
                    value={otpCode}
                    onChange={(e) => setOtpCode(e.target.value)}
                    maxLength={6}
                    required
                  />

                  <div className="flex gap-2">
                    <Button
                      type="submit"
                      disabled={busy || otpCode.length !== 6}
                      className="h-10 flex-1 rounded-xl bg-[var(--signal-blue)] text-white hover:bg-[var(--signal-blue)]/90"
                    >
                      {busy ? (
                        <Loader2 className="size-4 animate-spin" />
                      ) : (
                        "Verify Code"
                      )}
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      disabled={busy}
                      onClick={handleRequestOtp}
                    >
                      Resend
                    </Button>
                  </div>
                </div>
              )}
            </form>
          ) : (
            <form onSubmit={handleRegister} className="space-y-4">
              <div className="flex items-center gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs font-medium text-emerald-600 dark:text-emerald-400">
                <CheckCircle2 className="size-4 shrink-0" />
                <span>Verified: {primaryIdentifier}</span>
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="display-name"
                  className="text-xs font-medium text-muted-foreground"
                >
                  Display Name
                </label>
                <Input
                  id="display-name"
                  placeholder="Alex Rivera"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  required
                />
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="about"
                  className="text-xs font-medium text-muted-foreground"
                >
                  About / Bio (optional)
                </label>
                <Input
                  id="about"
                  placeholder="Hey there! I am using Signal."
                  value={about}
                  onChange={(e) => setAbout(e.target.value)}
                />
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="reg-password"
                  className="text-xs font-medium text-muted-foreground"
                >
                  Password (min 8 characters)
                </label>
                <Input
                  id="reg-password"
                  type="password"
                  placeholder="Choose a strong password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  minLength={8}
                  required
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-medium text-muted-foreground">
                  Profile Avatar (optional)
                </label>
                <label className="flex cursor-pointer items-center justify-between rounded-xl border border-dashed border-border px-3 py-2.5 text-xs text-muted-foreground hover:bg-muted/40">
                  <span className="truncate">
                    {avatarFile ? avatarFile.name : "Choose PNG, JPG, or WEBP"}
                  </span>
                  <Upload className="size-4 shrink-0" />
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp,image/gif"
                    className="sr-only"
                    onChange={(e) => setAvatarFile(e.target.files?.[0] ?? null)}
                  />
                </label>
              </div>

              <Button
                type="submit"
                disabled={busy}
                className="h-10 w-full rounded-xl bg-[var(--signal-blue)] text-white hover:bg-[var(--signal-blue)]/90"
              >
                {busy ? (
                  <Loader2 className="size-4 animate-spin" />
                ) : (
                  "Complete Registration"
                )}
              </Button>
            </form>
          )}

          <p className="text-center text-sm text-muted-foreground">
            Already have an account?{" "}
            <Link
              href="/login"
              className="font-medium text-[var(--signal-blue)] hover:underline"
            >
              Sign in
            </Link>
          </p>
        </div>
      </main>
    </div>
  );
}
