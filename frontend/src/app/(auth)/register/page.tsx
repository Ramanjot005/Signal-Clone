"use client";

import { useEffect, useMemo, useState, type ChangeEvent, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  Camera,
  CheckCircle2,
  Eye,
  EyeOff,
  Info,
  Loader2,
  RefreshCw,
  ShieldCheck,
  Trash2,
} from "lucide-react";

import {
  COUNTRIES,
  CountryCodeSelect,
  type CountryOption,
} from "@/components/auth/country-code-select";
import { OtpInputGroup } from "@/components/auth/otp-input-group";
import { SignalLogo } from "@/components/common/signal-logo";
import { ThemeToggle } from "@/components/common/theme-toggle";
import { useAuth } from "@/components/providers/auth-provider";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ApiError, authApi } from "@/lib/api";

type OnboardingStep = "phone" | "otp" | "profile";

const RESEND_COOLDOWN_SECONDS = 30;

export default function RegisterPage() {
  const router = useRouter();
  const { user, isLoading, setUser } = useAuth();

  const [step, setStep] = useState<OnboardingStep>("phone");

  // Screen 1: Phone number
  const [country, setCountry] = useState<CountryOption>(COUNTRIES[0]);
  const [localPhone, setLocalPhone] = useState("");

  // Screen 2: OTP verification
  const [challengeId, setChallengeId] = useState<string | null>(null);
  const [verifiedPhone, setVerifiedPhone] = useState<string>("");
  const [mockOtpHint, setMockOtpHint] = useState<string | null>(null);
  const [otpCode, setOtpCode] = useState("");
  const [resendSeconds, setResendSeconds] = useState(0);
  const [verificationToken, setVerificationToken] = useState<string | null>(
    null
  );

  // Screen 3: Profile setup
  const [displayName, setDisplayName] = useState("");
  const [username, setUsername] = useState("");
  const [about, setAbout] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [avatarFile, setAvatarFile] = useState<File | null>(null);

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!isLoading && user) {
      router.replace("/");
    }
  }, [isLoading, user, router]);

  useEffect(() => {
    if (resendSeconds <= 0) return;
    const timer = window.setInterval(() => {
      setResendSeconds((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [resendSeconds]);

  const avatarPreviewUrl = useMemo(() => {
    if (!avatarFile) return null;
    return URL.createObjectURL(avatarFile);
  }, [avatarFile]);

  useEffect(() => {
    return () => {
      if (avatarPreviewUrl) {
        URL.revokeObjectURL(avatarPreviewUrl);
      }
    };
  }, [avatarPreviewUrl]);

  const localDigits = localPhone.replace(/\D/g, "");
  const fullPhone = localDigits ? `${country.dialCode}${localDigits}` : "";
  const totalDigits = fullPhone.replace(/\D/g, "").length;
  const isPhoneValid = totalDigits >= 7 && totalDigits <= 15;

  async function requestOtpChallenge(targetPhone: string) {
    setError(null);
    setBusy(true);
    try {
      const res = await authApi.requestOtp(targetPhone);
      setChallengeId(res.challenge_id);
      setVerifiedPhone(res.identifier);
      setMockOtpHint(res.mock_otp);
      setOtpCode("");
      setResendSeconds(RESEND_COOLDOWN_SECONDS);
      setStep("otp");
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : "Could not start verification challenge."
      );
    } finally {
      setBusy(false);
    }
  }

  async function handlePhoneSubmit(e: FormEvent) {
    e.preventDefault();
    if (!isPhoneValid) {
      setError("Please enter a valid phone number (7 to 15 digits total).");
      return;
    }
    await requestOtpChallenge(fullPhone);
  }

  async function handleVerifyOtp(e: FormEvent) {
    e.preventDefault();
    if (!challengeId || otpCode.length !== 6) return;
    setError(null);
    setBusy(true);
    try {
      const res = await authApi.verifyOtp(challengeId, otpCode);
      setVerificationToken(res.verification_token);
      setStep("profile");
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : "OTP verification failed."
      );
    } finally {
      setBusy(false);
    }
  }

  async function handleCompleteRegistration(e: FormEvent) {
    e.preventDefault();
    if (!verificationToken) return;
    setError(null);
    setBusy(true);
    try {
      const res = await authApi.register({
        phone_number: verifiedPhone,
        username: username.trim() ? username.trim().replace(/^@/, "") : undefined,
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

  function handleAvatarPick(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (file) {
      setAvatarFile(file);
    }
  }

  const stepsMeta: { id: OnboardingStep; label: string; num: number }[] = [
    { id: "phone", label: "Phone", num: 1 },
    { id: "otp", label: "Verify", num: 2 },
    { id: "profile", label: "Profile", num: 3 },
  ];

  const activeIdx = stepsMeta.findIndex((s) => s.id === step);

  return (
    <div className="flex min-h-screen flex-col bg-muted/30 text-foreground dark:bg-background">
      <header className="flex items-center justify-between px-6 py-4">
        <Link href="/login" className="flex items-center gap-2.5">
          <SignalLogo className="size-8 rounded-xl" />
          <span className="text-sm font-semibold tracking-tight">Signal</span>
        </Link>
        <ThemeToggle />
      </header>

      <main className="flex flex-1 items-center justify-center px-4 py-6">
        <div className="w-full max-w-[440px] space-y-6 rounded-2xl border border-border bg-card p-7 shadow-sm sm:p-8">
          {/* Step Progress Header */}
          <div className="space-y-4">
            <div className="flex items-center justify-center gap-2">
              {stepsMeta.map((s, idx) => {
                const completed = idx < activeIdx;
                const current = idx === activeIdx;
                return (
                  <div key={s.id} className="flex items-center gap-2">
                    <div
                      className={`flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium ${
                        current
                          ? "bg-[var(--signal-blue)] text-white"
                          : completed
                            ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-400"
                            : "bg-muted text-muted-foreground"
                      }`}
                    >
                      <span>{completed ? "✓" : s.num}</span>
                      <span>{s.label}</span>
                    </div>
                    {idx < stepsMeta.length - 1 ? (
                      <div className="h-px w-4 bg-border" />
                    ) : null}
                  </div>
                );
              })}
            </div>

            <div className="space-y-1 text-center">
              <h1 className="text-xl font-semibold tracking-tight">
                {step === "phone"
                  ? "Enter your phone number"
                  : step === "otp"
                    ? "Verify your number"
                    : "Set up your profile"}
              </h1>
              <p className="text-xs leading-relaxed text-muted-foreground">
                {step === "phone"
                  ? "Choose your country code and enter your phone number to generate a verification code."
                  : step === "otp"
                    ? `Enter the 6-digit mock verification code for ${verifiedPhone}`
                    : "Choose how your name and avatar appear to your Signal contacts."}
              </p>
            </div>
          </div>

          {error ? (
            <div
              role="alert"
              className="rounded-xl border border-destructive/30 bg-destructive/10 px-3.5 py-2.5 text-xs font-medium text-destructive"
            >
              {error}
            </div>
          ) : null}

          {/* SCREEN 1: PHONE NUMBER */}
          {step === "phone" ? (
            <form onSubmit={handlePhoneSubmit} className="space-y-4">
              <div className="space-y-2">
                <label
                  htmlFor="phone-local"
                  className="text-xs font-medium text-muted-foreground"
                >
                  Phone Number
                </label>
                <div className="flex items-center gap-2">
                  <CountryCodeSelect
                    value={country}
                    onChange={setCountry}
                    disabled={busy}
                  />
                  <Input
                    id="phone-local"
                    type="tel"
                    inputMode="tel"
                    placeholder="555 019 9234"
                    value={localPhone}
                    onChange={(e) => {
                      setLocalPhone(e.target.value);
                      if (error) setError(null);
                    }}
                    className="h-11 flex-1 tabular-nums"
                    required
                    autoFocus
                  />
                </div>
                {fullPhone ? (
                  <p className="text-[11px] text-muted-foreground">
                    Formatted identifier:{" "}
                    <span className="font-mono font-medium text-foreground">
                      {fullPhone}
                    </span>
                  </p>
                ) : null}
              </div>

              <div className="flex items-start gap-2.5 rounded-xl border border-border bg-muted/50 p-3 text-xs text-muted-foreground">
                <Info className="mt-0.5 size-4 shrink-0 text-[var(--signal-blue)]" />
                <p className="leading-relaxed">
                  <strong>Mock OTP Mode:</strong> No real SMS is dispatched. The
                  backend issues a temporary 6-digit verification code on the
                  next screen for local testing.
                </p>
              </div>

              <Button
                type="submit"
                disabled={busy || !isPhoneValid}
                className="h-11 w-full rounded-xl bg-[var(--signal-blue)] text-sm font-medium text-white hover:bg-[var(--signal-blue-hover)]"
              >
                {busy ? (
                  <Loader2 className="size-4 animate-spin" />
                ) : (
                  "Continue"
                )}
              </Button>
            </form>
          ) : null}

          {/* SCREEN 2: OTP VERIFICATION */}
          {step === "otp" ? (
            <form onSubmit={handleVerifyOtp} className="space-y-5">
              <div className="flex items-center justify-between rounded-xl border border-border bg-muted/40 px-3.5 py-2.5 text-xs">
                <span className="font-medium tabular-nums">{verifiedPhone}</span>
                <button
                  type="button"
                  onClick={() => {
                    setStep("phone");
                    setError(null);
                    setOtpCode("");
                  }}
                  className="inline-flex items-center gap-1 font-medium text-[var(--signal-blue)] hover:underline"
                >
                  <ArrowLeft className="size-3" />
                  Edit number
                </button>
              </div>

              {mockOtpHint ? (
                <div className="flex items-center justify-between rounded-xl border border-[var(--signal-blue)]/30 bg-accent/60 px-3.5 py-2.5 text-xs">
                  <div className="flex items-center gap-2">
                    <ShieldCheck className="size-4 shrink-0 text-[var(--signal-blue)]" />
                    <span>
                      Mock OTP:{" "}
                      <strong className="font-mono text-sm tracking-wider">
                        {mockOtpHint}
                      </strong>
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setOtpCode(mockOtpHint);
                      setError(null);
                    }}
                    className="rounded-lg bg-[var(--signal-blue)] px-2.5 py-1 text-[11px] font-medium text-white hover:bg-[var(--signal-blue-hover)]"
                  >
                    Autofill
                  </button>
                </div>
              ) : null}

              <OtpInputGroup
                value={otpCode}
                onChange={(next) => {
                  setOtpCode(next);
                  if (error) setError(null);
                }}
                disabled={busy}
                hasError={Boolean(error)}
              />

              <Button
                type="submit"
                disabled={busy || otpCode.length !== 6}
                className="h-11 w-full rounded-xl bg-[var(--signal-blue)] text-sm font-medium text-white hover:bg-[var(--signal-blue-hover)]"
              >
                {busy ? (
                  <Loader2 className="size-4 animate-spin" />
                ) : (
                  "Verify Code"
                )}
              </Button>

              <div className="flex items-center justify-center">
                {resendSeconds > 0 ? (
                  <p className="text-xs text-muted-foreground tabular-nums">
                    Resend code available in {resendSeconds}s
                  </p>
                ) : (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void requestOtpChallenge(verifiedPhone)}
                    className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--signal-blue)] hover:underline disabled:opacity-50"
                  >
                    <RefreshCw className="size-3.5" />
                    Resend OTP Code
                  </button>
                )}
              </div>
            </form>
          ) : null}

          {/* SCREEN 3: PROFILE SETUP */}
          {step === "profile" ? (
            <form onSubmit={handleCompleteRegistration} className="space-y-4">
              <div className="flex items-center justify-between rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs font-medium text-emerald-700 dark:text-emerald-400">
                <span className="flex items-center gap-1.5">
                  <CheckCircle2 className="size-4 shrink-0" />
                  <span>Phone verified: {verifiedPhone}</span>
                </span>
              </div>

              {/* Avatar upload + preview */}
              <div className="flex flex-col items-center gap-2 py-1">
                <div className="relative">
                  {avatarPreviewUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={avatarPreviewUrl}
                      alt="Avatar preview"
                      className="size-20 rounded-full border border-border object-cover shadow-xs"
                    />
                  ) : (
                    <div className="flex size-20 items-center justify-center rounded-full border border-dashed border-border bg-muted text-xl font-semibold text-muted-foreground">
                      {displayName.trim()
                        ? displayName.trim().slice(0, 2).toUpperCase()
                        : "?"}
                    </div>
                  )}

                  <label
                    title="Upload avatar"
                    className="absolute right-0 bottom-0 flex size-7 cursor-pointer items-center justify-center rounded-full bg-[var(--signal-blue)] text-white shadow-sm hover:bg-[var(--signal-blue-hover)]"
                  >
                    <Camera className="size-3.5" />
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp,image/gif"
                      className="sr-only"
                      onChange={handleAvatarPick}
                    />
                  </label>

                  {avatarPreviewUrl ? (
                    <button
                      type="button"
                      title="Remove avatar"
                      onClick={() => setAvatarFile(null)}
                      className="absolute top-0 right-0 flex size-6 items-center justify-center rounded-full border border-border bg-background text-muted-foreground shadow-xs hover:text-destructive"
                    >
                      <Trash2 className="size-3" />
                    </button>
                  ) : null}
                </div>
                <span className="text-[11px] text-muted-foreground">
                  Profile photo (optional)
                </span>
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="display-name"
                  className="text-xs font-medium text-muted-foreground"
                >
                  Display Name *
                </label>
                <Input
                  id="display-name"
                  placeholder="Alex Rivera"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  required
                  autoFocus
                />
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="reg-username"
                  className="text-xs font-medium text-muted-foreground"
                >
                  Username (optional)
                </label>
                <div className="relative">
                  <span className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-sm text-muted-foreground">
                    @
                  </span>
                  <Input
                    id="reg-username"
                    placeholder="alex_rivera"
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    className="pl-7"
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="reg-password"
                  className="text-xs font-medium text-muted-foreground"
                >
                  Account Password * (min 8 characters)
                </label>
                <div className="relative">
                  <Input
                    id="reg-password"
                    type={showPassword ? "text" : "password"}
                    placeholder="Create a strong password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    minLength={8}
                    required
                    className="pr-10"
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

              <div className="space-y-1.5">
                <label
                  htmlFor="reg-about"
                  className="text-xs font-medium text-muted-foreground"
                >
                  About (optional)
                </label>
                <Input
                  id="reg-about"
                  placeholder="Available on Signal"
                  value={about}
                  onChange={(e) => setAbout(e.target.value)}
                />
              </div>

              <Button
                type="submit"
                disabled={busy || !displayName.trim() || password.length < 8}
                className="h-11 w-full rounded-xl bg-[var(--signal-blue)] text-sm font-medium text-white hover:bg-[var(--signal-blue-hover)]"
              >
                {busy ? (
                  <Loader2 className="size-4 animate-spin" />
                ) : (
                  "Complete Registration"
                )}
              </Button>
            </form>
          ) : null}

          <p className="border-t border-border pt-4 text-center text-xs text-muted-foreground">
            Already have an account?{" "}
            <Link
              href="/login"
              className="font-semibold text-[var(--signal-blue)] hover:underline"
            >
              Sign in
            </Link>
          </p>
        </div>
      </main>
    </div>
  );
}
