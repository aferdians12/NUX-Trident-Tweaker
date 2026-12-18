import React, { useState } from "react";
import { Loader2, LogIn, Mail, X } from "lucide-react";
import { signInWithEmail, signInWithGoogle, signUpWithEmail } from "../../../src/lib/communityApi";
import { isSupabaseConfigured } from "../../../src/lib/supabase";

interface CommunityAuthModalProps {
  open: boolean;
  onClose: () => void;
  onAuthenticated: () => void;
}

export const CommunityAuthModal: React.FC<CommunityAuthModalProps> = ({
  open,
  onClose,
  onAuthenticated,
}) => {
  const [mode, setMode] = useState<"signin" | "signup">("signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loadingGoogle, setLoadingGoogle] = useState(false);
  const [loadingEmail, setLoadingEmail] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);

  if (!open) return null;

  const handleGoogle = async () => {
    setErrorMsg(null);
    setInfoMsg(null);
    setLoadingGoogle(true);
    try {
      await signInWithGoogle();
      setInfoMsg("Complete sign-in in your browser, then return to the app.");
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setLoadingGoogle(false);
    }
  };

  const handleEmailSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setInfoMsg(null);
    if (!email.trim() || !password) {
      setErrorMsg("Enter both email and password.");
      return;
    }
    setLoadingEmail(true);
    try {
      if (mode === "signup") {
        await signUpWithEmail(email.trim(), password);
        setInfoMsg("Account created! Check your email if confirmation is enabled, or sign in.");
        setMode("signin");
      } else {
        await signInWithEmail(email.trim(), password);
        onAuthenticated();
        onClose();
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setLoadingEmail(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Sign in to Community Presets"
      data-testid="community-auth-modal"
      className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-3"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-[min(calc(100%-24px),460px)] max-h-[90dvh] overflow-y-auto rounded-2xl bg-[#141821] border border-white/[0.12] shadow-2xl text-xs text-[#E2E8F0]">
        <div className="px-5 py-3.5 bg-[#1B202C] border-b border-white/[0.08] flex items-center justify-between">
          <div className="flex items-center gap-2">
            <LogIn className="w-4 h-4 text-sky-400" />
            <h2 className="text-sm font-semibold text-[#F8FAFC]">Community Account</h2>
          </div>
          <button
            type="button"
            aria-label="Close sign in dialog"
            onClick={onClose}
            className="min-w-[36px] min-h-[36px] rounded-lg flex items-center justify-center text-[#94A3B8] hover:text-white hover:bg-white/[0.08]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          {!isSupabaseConfigured && (
            <div className="p-3 rounded-lg bg-amber-500/15 border border-amber-500/35 text-amber-200">
              Supabase is not configured yet. Add <code className="font-mono">VITE_SUPABASE_URL</code> and{" "}
              <code className="font-mono">VITE_SUPABASE_ANON_KEY</code> to <code className="font-mono">.env</code>.
            </div>
          )}

          {errorMsg && (
            <div role="alert" className="p-3 rounded-lg bg-rose-500/15 border border-rose-500/35 text-rose-200">
              {errorMsg}
            </div>
          )}
          {infoMsg && (
            <div className="p-3 rounded-lg bg-sky-500/15 border border-sky-500/35 text-sky-200">
              {infoMsg}
            </div>
          )}

          {/* Primary Google OAuth button */}
          <button
            type="button"
            data-testid="auth-google-btn"
            disabled={loadingGoogle || !isSupabaseConfigured}
            onClick={() => void handleGoogle()}
            className="w-full min-h-[44px] px-4 py-2.5 rounded-xl bg-white hover:bg-slate-100 text-[#0F172A] font-semibold text-xs flex items-center justify-center gap-2.5 transition-colors disabled:opacity-50"
          >
            {loadingGoogle ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <svg viewBox="0 0 24 24" className="w-4 h-4" aria-hidden="true">
                <path
                  fill="#4285F4"
                  d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17z"
                />
                <path
                  fill="#34A853"
                  d="M12 24c3.3 0 6.08-1.09 8.1-2.96l-3.88-3.05c-1.09.73-2.48 1.16-4.22 1.16-3.24 0-5.99-2.19-6.97-5.13H1.03v3.14C3.05 21.18 7.21 24 12 24z"
                />
                <path
                  fill="#FBBC05"
                  d="M5.03 14.02A7.18 7.18 0 0 1 4.65 12c0-.7.13-1.38.38-2.02V6.84H1.03A11.98 11.98 0 0 0 0 12c0 1.94.46 3.77 1.03 5.16l4-3.14z"
                />
                <path
                  fill="#EA4335"
                  d="M12 4.75c1.8 0 3.41.62 4.68 1.84l3.51-3.51C18.07 1.19 15.3 0 12 0 7.21 0 3.05 2.82 1.03 6.84l4 3.14C6.01 6.94 8.76 4.75 12 4.75z"
                />
              </svg>
            )}
            <span>Continue with Google</span>
          </button>

          <div className="flex items-center gap-3 text-[11px] text-[#64748B]">
            <div className="flex-1 h-px bg-white/[0.08]" />
            <span>or email &amp; password</span>
            <div className="flex-1 h-px bg-white/[0.08]" />
          </div>

          <form onSubmit={handleEmailSubmit} className="space-y-3">
            <div>
              <label className="block text-[11px] text-[#94A3B8] mb-1">Email</label>
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                className="w-full min-h-[40px] px-3 py-1.5 rounded-lg bg-[#0D1016] border border-white/[0.1] text-xs text-[#F8FAFC]"
              />
            </div>
            <div>
              <label className="block text-[11px] text-[#94A3B8] mb-1">Password</label>
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="At least 6 characters"
                className="w-full min-h-[40px] px-3 py-1.5 rounded-lg bg-[#0D1016] border border-white/[0.1] text-xs text-[#F8FAFC]"
              />
            </div>

            <button
              type="submit"
              disabled={loadingEmail || !isSupabaseConfigured}
              className="w-full min-h-[42px] px-4 py-2 rounded-xl bg-[#2B72C6] hover:bg-[#3582DE] text-white font-semibold flex items-center justify-center gap-2 disabled:opacity-50"
            >
              {loadingEmail ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Mail className="w-3.5 h-3.5" />}
              <span>{mode === "signup" ? "Create Account" : "Sign In with Email"}</span>
            </button>
          </form>

          <div className="text-center text-[11px] text-[#94A3B8]">
            {mode === "signin" ? (
              <button type="button" onClick={() => setMode("signup")} className="underline hover:text-white">
                Need an account? Sign up
              </button>
            ) : (
              <button type="button" onClick={() => setMode("signin")} className="underline hover:text-white">
                Already have an account? Sign in
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
