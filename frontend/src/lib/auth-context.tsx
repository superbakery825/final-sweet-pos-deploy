/**
 * Authentication & Role-Based Access Control (RBAC) Context
 * ==========================================================
 * Provides application-wide authentication state, active user profile,
 * granular permissions verification, session login/logout handlers,
 * and route protection wrappers.
 */

import { createContext, useContext, useEffect, useMemo, useState, useRef, type ReactNode } from "react";
import { useLocation } from "wouter";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ArrowRight, Building2, Eye, EyeOff, LockKeyhole, UserRound, Clock, ShieldAlert } from "lucide-react";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";

// ============================================================================
// Types & Interfaces
// ============================================================================

/**
 * Authenticated user profile representation returned from /api/auth/me.
 */
export type AuthUser = {
  id: number;
  username: string;
  displayName: string;
  isActive: boolean;
  roleNames: string[];
  permissions: string[];
};

/**
 * Global authentication context contract.
 */
type AuthContextValue = {
  user: AuthUser | null;
  loading: boolean;
  hasPermission: (permission: string) => boolean;
  refresh: () => Promise<void>;
  logout: () => Promise<void>;
};

// ============================================================================
// Constants & Configuration
// ============================================================================

const AuthContext = createContext<AuthContextValue | null>(null);
const DEFAULT_COMPANY_NAME = "Super Bakery & Confectionery Store";

/**
 * Normalizes company display name falling back to system default.
 */
function getLoginCompanyName(value?: string | null): string {
  return value === "SUPER BAKERY" || value === "Super Bakery" || !value
    ? DEFAULT_COMPANY_NAME
    : value;
}

/**
 * Checks whether an authenticated user has a specific permission.
 * Users with the "admin" role automatically bypass permission checks.
 */
export function hasAuthPermission(user: AuthUser | null, permission: string): boolean {
  return !!user && (user.roleNames.includes("admin") || user.permissions.includes(permission));
}

/**
 * Reads the session-bound CSRF token from the XSRF-TOKEN cookie.
 */
function getCsrfToken(): string | null {
  if (typeof document === "undefined") return null;
  const match = document.cookie.match(new RegExp("(^|;\\s*)XSRF-TOKEN=([^;]*)"));
  return match ? decodeURIComponent(match[2]) : null;
}

/**
 * Internal JSON fetcher with error deserialization and credentials support.
 */
async function getJson(path: string, options?: RequestInit) {
  const method = (options?.method || "GET").toUpperCase();
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    ...(options?.headers as Record<string, string> || {}),
  };

  if (["POST", "PUT", "PATCH", "DELETE"].includes(method)) {
    const csrfToken = getCsrfToken();
    if (csrfToken) {
      headers["X-CSRF-Token"] = csrfToken;
    }
  }

  const response = await fetch(path, {
    credentials: "include",
    ...options,
    headers,
  });

  const result = await response.json().catch(() => ({}));

  if (!response.ok) {
    const errorMsg = result.detail || result.message || "Request failed";
    // For FastAPI validation errors (which return detail as an array of issues)
    if (Array.isArray(errorMsg)) {
      throw new Error(errorMsg.map((e: any) => e.msg).join(", "));
    }
    throw new Error(typeof errorMsg === "string" ? errorMsg : JSON.stringify(errorMsg));
  }

  return result;
}

// ============================================================================
// AuthCard Component (Login & First-time Admin Setup Form)
// ============================================================================

function AuthCard({
  mode,
  onComplete,
}: {
  mode: "login" | "setup";
  onComplete: (user: AuthUser) => void;
}) {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [passwordConfirm, setPasswordConfirm] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [branding, setBranding] = useState<{ companyName: string; logo: string | null }>({
    companyName: DEFAULT_COMPANY_NAME,
    logo: null,
  });

  const isSetup = mode === "setup";

  // Fetch company branding (name and logo) for the auth screen
  useEffect(() => {
    fetch("/api/auth/branding")
      .then(async (response) => {
        if (!response.ok) return [];
        return response.json();
      })
      .then((data) =>
        setBranding({
          companyName: getLoginCompanyName(data.companyName),
          logo: data.logo || null,
        })
      )
      .catch(() => undefined);
  }, []);

  // Handle authentication submission (setup or login)
  const submit = async () => {
    setError("");
    setSaving(true);
    try {
      const user = await getJson(`/api/auth/${isSetup ? "setup" : "login"}`, {
        method: "POST",
        body: JSON.stringify(
          isSetup ? { username, password, passwordConfirm } : { username, password }
        ),
      });
      onComplete(user);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-white p-3 font-sans sm:p-6 lg:p-10">
      <main className="flex min-h-[min(760px,calc(100vh-1.5rem))] w-full max-w-6xl overflow-hidden rounded-[24px] bg-white shadow-[0_20px_60px_-15px_rgba(0,0,0,0.12)] border border-slate-200/80 sm:min-h-[min(760px,calc(100vh-3rem))] lg:flex-row">
        {/* Visual Brand Left Panel */}
        <section className="relative flex min-h-[290px] w-full flex-col items-center justify-center overflow-hidden bg-slate-900 px-6 py-12 text-center text-white lg:min-h-0 lg:w-[47%] lg:px-12 border-b lg:border-b-0 lg:border-r border-slate-800">
          <div className="absolute -left-24 -top-24 h-64 w-64 rounded-full bg-blue-500/10" />
          <div className="absolute -bottom-32 -right-16 h-80 w-80 rounded-full border-[28px] border-blue-500/10" />
          <div className="absolute bottom-10 left-12 h-3 w-3 rounded-full bg-sky-400/80" />
          <div className="absolute right-20 top-16 h-2 w-2 rounded-full bg-white/30" />

          <div className="relative z-10 flex max-w-sm flex-col items-center">
            <div className="mb-7 flex h-24 w-24 items-center justify-center overflow-hidden rounded-2xl border border-slate-700 bg-slate-800 shadow-xl">
              {branding.logo ? (
                <img
                  src={branding.logo}
                  alt={`${branding.companyName} logo`}
                  className="h-full w-full object-contain p-2"
                />
              ) : (
                <Building2 className="h-11 w-11 text-blue-400" strokeWidth={1.8} />
              )}
            </div>
            <p className="mb-3 text-xs font-semibold uppercase tracking-[0.28em] text-blue-400">
              Welcome to
            </p>
            <h1 className="text-3xl font-bold tracking-tight text-white sm:text-4xl">{branding.companyName}</h1>
            <p className="mt-4 max-w-xs text-sm leading-6 text-slate-300">
              {isSetup
                ? "Set up your secure workspace and start managing your operations with confidence."
                : "Point of Sale & Business Management System."}
            </p>
            <div className="mt-8 h-1 w-12 rounded-full bg-blue-500" />
          </div>
        </section>

        {/* Form Input Right Panel */}
        <section className="flex w-full flex-1 items-center justify-center bg-white px-6 py-10 sm:px-12 lg:w-[53%] lg:px-16">
          <div className="w-full max-w-md">
            <div className="mb-8">
              <p className="mb-2 text-xs font-bold tracking-wider uppercase text-blue-600">
                {isSetup ? "GET STARTED" : "SECURE ACCESS"}
              </p>
              <h2 className="text-3xl font-bold tracking-tight text-slate-900">
                {isSetup ? "Create your account" : "Sign in"}
              </h2>
              <p className="mt-2 text-sm text-slate-500">
                {isSetup
                  ? "Create the first administrator account to continue."
                  : "Enter your credentials to continue to your dashboard."}
              </p>
            </div>

            <form
              onSubmit={(event) => {
                event.preventDefault();
                submit();
              }}
              className="space-y-5"
            >
              {/* Username Input */}
              <div className="space-y-2">
                <Label htmlFor="auth-username" className="text-sm font-semibold text-slate-700">
                  Username
                </Label>
                <div className="relative">
                  <UserRound className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <Input
                    id="auth-username"
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    autoComplete="username"
                    placeholder="Enter your username"
                    className="h-12 rounded-xl border-slate-200 bg-slate-50/70 pl-11 text-slate-900 shadow-none transition focus-visible:border-blue-500 focus-visible:ring-blue-500/20"
                    data-testid="input-auth-username"
                  />
                </div>
              </div>

              {/* Password Input */}
              <div className="space-y-2">
                <Label htmlFor="auth-password" className="text-sm font-semibold text-slate-700">
                  Password
                </Label>
                <div className="relative">
                  <LockKeyhole className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <Input
                    id="auth-password"
                    type={showPassword ? "text" : "password"}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    autoComplete={isSetup ? "new-password" : "current-password"}
                    placeholder={isSetup ? "At least 8 characters" : "Enter your password"}
                    className="h-12 rounded-xl border-slate-200 bg-slate-50/70 pl-11 pr-11 text-slate-900 shadow-none transition focus-visible:border-blue-500 focus-visible:ring-blue-500/20"
                    data-testid="input-auth-password"
                  />
                  <button
                    type="button"
                    aria-label={showPassword ? "Hide password" : "Show password"}
                    onClick={() => setShowPassword((visible) => !visible)}
                    className="absolute right-3.5 top-1/2 -translate-y-1/2 text-slate-400 transition hover:text-slate-700"
                  >
                    {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>

              {/* Confirm Password (Setup mode only) */}
              {isSetup && (
                <div className="space-y-2">
                  <Label
                    htmlFor="auth-password-confirm"
                    className="text-sm font-semibold text-slate-700"
                  >
                    Confirm password
                  </Label>
                  <div className="relative">
                    <LockKeyhole className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                    <Input
                      id="auth-password-confirm"
                      type={showPassword ? "text" : "password"}
                      value={passwordConfirm}
                      onChange={(e) => setPasswordConfirm(e.target.value)}
                      autoComplete="new-password"
                      placeholder="Re-enter your password"
                      className="h-12 rounded-xl border-slate-200 bg-slate-50/70 pl-11 text-slate-900 shadow-none transition focus-visible:border-blue-500 focus-visible:ring-blue-500/20"
                      data-testid="input-auth-password-confirm"
                    />
                  </div>
                </div>
              )}

              {/* Error Alert */}
              {error && (
                <div className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">
                  {error}
                </div>
              )}

              {/* Submit Button */}
              <Button
                type="submit"
                className="h-12 w-full rounded-xl bg-blue-600 text-base font-semibold text-white shadow-lg shadow-blue-500/25 transition hover:bg-blue-700 hover:shadow-xl hover:shadow-blue-500/30"
                disabled={
                  saving ||
                  !username ||
                  !password ||
                  (isSetup && (!passwordConfirm || password !== passwordConfirm))
                }
                data-testid="button-auth-submit"
              >
                {saving ? "Please wait..." : isSetup ? "Create Administrator" : "Sign In"}
                {!saving && <ArrowRight className="ml-2 h-4 w-4" />}
              </Button>
            </form>

            <p className="mt-8 text-center text-xs text-slate-400">
              © {new Date().getFullYear()} {branding.companyName}
            </p>
          </div>
        </section>
      </main>
    </div>
  );
}

// ============================================================================
// AuthProvider Component
// ============================================================================

/**
 * Root Authentication Provider.
 * Checks /api/auth/status to detect initial setup requirements,
 * checks /api/auth/me to maintain current session, and renders
 * setup/login interfaces when unauthenticated.
 */
export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [loading, setLoading] = useState(true);
  const [setupRequired, setSetupRequired] = useState(false);

  const refresh = async () => {
    const status = await getJson("/api/auth/status");
    setSetupRequired(status.setupRequired);
    if (status.setupRequired) {
      setUser(null);
      return;
    }
    try {
      setUser(await getJson("/api/auth/me"));
    } catch {
      setUser(null);
    }
  };

  // RISK-NEW-01: Activity-Aware Session Tracking State
  const [warningOpen, setWarningOpen] = useState(false);
  const [secondsRemaining, setSecondsRemaining] = useState(120);
  const lastActivityRef = useRef<number>(Date.now());
  const channelRef = useRef<BroadcastChannel | null>(null);

  // Mark meaningful user interaction (clicks, keypresses, touches, scrolls) throttled
  const markUserActivity = () => {
    const now = Date.now();
    // Throttle activity updates to at most once every 5 seconds to prevent performance drag
    if (now - lastActivityRef.current > 5000) {
      lastActivityRef.current = now;
      if (channelRef.current) {
        channelRef.current.postMessage({ type: "USER_ACTIVITY", timestamp: now });
      }
    }
  };

  // Continue session action from warning modal
  const handleContinueSession = async () => {
    lastActivityRef.current = Date.now();
    setWarningOpen(false);
    try {
      await getJson("/api/auth/ping-activity", { method: "POST" });
      await getJson("/api/auth/refresh", { method: "POST" });
    } catch {
      setUser(null);
    }
  };

  useEffect(() => {
    refresh().finally(() => setLoading(false));

    // Cross-tab coordination channel
    if (typeof BroadcastChannel !== "undefined") {
      channelRef.current = new BroadcastChannel("sweet_pos_auth_sync");
      channelRef.current.onmessage = (event) => {
        if (event.data?.type === "USER_ACTIVITY") {
          lastActivityRef.current = Math.max(lastActivityRef.current, event.data.timestamp);
          setWarningOpen(false);
        } else if (event.data?.type === "LOGOUT") {
          setUser(null);
          import("@/lib/queryClient").then(({ queryClient }) => queryClient.clear()).catch(() => {});
        }
      };
    }

    // Meaningful user interaction listeners
    const activityEvents = ["mousedown", "keydown", "touchstart", "click"];
    activityEvents.forEach((ev) => window.addEventListener(ev, markUserActivity, { passive: true }));

    // Heartbeat & Idle Watchdog (Checks every 15 seconds)
    // 30 min idle timeout = 1800s. Warning displays at 28 min (1680s).
    const watchdogTimer = setInterval(async () => {
      const now = Date.now();
      const elapsedSeconds = Math.floor((now - lastActivityRef.current) / 1000);

      // 1. Session completely expired due to inactivity (>30 min)
      if (elapsedSeconds >= 30 * 60) {
        setWarningOpen(false);
        try {
          await getJson("/api/auth/logout", { method: "POST" });
        } catch {
          // ignore
        }
        setUser(null);
        import("@/lib/queryClient").then(({ queryClient }) => queryClient.clear()).catch(() => {});
        if (channelRef.current) {
          channelRef.current.postMessage({ type: "LOGOUT" });
        }
        return;
      }

      // 2. Inactivity warning threshold reached (between 28m and 30m)
      if (elapsedSeconds >= 28 * 60) {
        const remaining = Math.max(1, 30 * 60 - elapsedSeconds);
        setSecondsRemaining(remaining);
        setWarningOpen(true);
      } else {
        setWarningOpen(false);
      }

      // 3. Periodic active keep-alive (every 10 min, ONLY IF employee is actively using terminal)
      // If idle for more than 10 minutes, do NOT refresh (prevents unattended overnight renewal)
      if (elapsedSeconds < 10 * 60) {
        // Refresh every 10 min window
        const minuteMod = new Date().getMinutes() % 10;
        if (minuteMod === 0) {
          try {
            await getJson("/api/auth/refresh", { method: "POST" });
          } catch {
            // Expired or revoked on server
          }
        }
      }
    }, 15000);

    return () => {
      activityEvents.forEach((ev) => window.removeEventListener(ev, markUserActivity));
      clearInterval(watchdogTimer);
      if (channelRef.current) {
        channelRef.current.close();
      }
    };
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      loading,
      hasPermission: (permission) => hasAuthPermission(user, permission),
      refresh,
      logout: async () => {
        await getJson("/api/auth/logout", { method: "POST" });
        if (channelRef.current) {
          channelRef.current.postMessage({ type: "LOGOUT" });
        }
        setUser(null);
        import("@/lib/queryClient").then(({ queryClient }) => queryClient.clear()).catch(() => {});
      },
    }),
    [loading, user]
  );

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center text-muted-foreground">
        Loading secure workspace...
      </div>
    );
  }

  if (setupRequired) {
    return (
      <AuthCard
        mode="setup"
        onComplete={(nextUser) => {
          setUser(nextUser);
          setSetupRequired(false);
        }}
      />
    );
  }

  if (!user) {
    return <AuthCard mode="login" onComplete={setUser} />;
  }

  return (
    <AuthContext.Provider value={value}>
      {children}

      {/* RISK-NEW-01: Session Inactivity Warning Modal */}
      <AlertDialog open={warningOpen} onOpenChange={setWarningOpen}>
        <AlertDialogContent className="max-w-md">
          <AlertDialogHeader>
            <div className="flex items-center gap-2 text-amber-600">
              <Clock className="h-6 w-6" />
              <AlertDialogTitle className="text-xl">Your session is about to expire</AlertDialogTitle>
            </div>
            <AlertDialogDescription className="text-sm text-slate-600 pt-2">
              You have been inactive. For store security, your session will automatically log out in approximately{" "}
              <span className="font-bold text-amber-700">{secondsRemaining} seconds</span>.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter className="mt-4 gap-2">
            <AlertDialogCancel
              onClick={async () => {
                await getJson("/api/auth/logout", { method: "POST" });
                if (channelRef.current) {
                  channelRef.current.postMessage({ type: "LOGOUT" });
                }
                setUser(null);
                import("@/lib/queryClient").then(({ queryClient }) => queryClient.clear()).catch(() => {});
              }}
              className="text-slate-600 hover:bg-slate-100"
            >
              Log Out
            </AlertDialogCancel>
            <AlertDialogAction
              onClick={handleContinueSession}
              className="bg-blue-600 text-white hover:bg-blue-700"
            >
              Continue Session
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </AuthContext.Provider>
  );
}

// ============================================================================
// Auth Hooks & Guard Wrappers
// ============================================================================

/**
 * Hook to access authentication context methods and state.
 */
export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error("useAuth must be used inside AuthProvider");
  }
  return context;
}

/**
 * Standard access denied boundary screen for unauthorized routes.
 */
export function PermissionDenied() {
  const [, navigate] = useLocation();
  return (
    <div className="flex min-h-96 flex-col items-center justify-center gap-3 p-8 text-center">
      <h1 className="text-2xl font-bold">Access denied</h1>
      <p className="text-muted-foreground">
        Your account is not authorized to view this screen.
      </p>
      <Button variant="outline" onClick={() => navigate("/")}>
        Return to Dashboard
      </Button>
    </div>
  );
}

/**
 * Route protection wrapper requiring a specific permission key.
 */
export function PermissionRoute({
  permission,
  children,
}: {
  permission: string;
  children: ReactNode;
}) {
  const { hasPermission } = useAuth();
  return hasPermission(permission) ? <>{children}</> : <PermissionDenied />;
}
