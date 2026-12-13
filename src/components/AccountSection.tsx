import React, { useState } from 'react';
import { LogIn, LogOut } from 'lucide-react';

export interface AccountSectionProps {
  user?: { displayName: string | null; email: string | null; photoURL: string | null } | null;
  authBannerError?: string | null;
  onGoogleSignIn: () => void;
  onEmailSignIn?: (email: string, password: string) => Promise<void> | void;
  onEmailSignUp?: (email: string, password: string) => Promise<void> | void;
  onEmailResetPassword?: (email: string) => Promise<void> | void;
  onSignOut: () => void;
  /** v120 — jumlah playlist yang sudah tersimpan di akun (cloud). */
  cloudPlaylistCount?: number;
}

/**
 * v91 — Kotak akun bersama (dipakai SettingsModal & halaman Profil).
 * Perilaku identik dengan kotak "Sinkronisasi Awan" SettingsModal v90:
 * belum login → tombol Google + form email (Masuk/Daftar + "Lupa password?"
 * + pesan sukses hijau lokal); sudah login → nama/email + "Tersambung ke
 * Awan" + tombol Keluar. Flat, tanpa shadow/glow/gradient.
 */
export const AccountSection: React.FC<AccountSectionProps> = ({
  user,
  authBannerError,
  onGoogleSignIn,
  onEmailSignIn,
  onEmailSignUp,
  onEmailResetPassword,
  onSignOut,
  cloudPlaylistCount,
}) => {
  const [emailInput, setEmailInput] = useState('');
  const [passwordInput, setPasswordInput] = useState('');
  const [emailBusy, setEmailBusy] = useState(false);
  const [emailSuccess, setEmailSuccess] = useState<string | null>(null);

  const handleEmailAction = async (action: 'signin' | 'signup' | 'reset') => {
    if (emailBusy) return;
    setEmailSuccess(null);
    setEmailBusy(true);
    try {
      if (action === 'reset') {
        await onEmailResetPassword?.(emailInput.trim());
        setEmailSuccess('Link reset kata sandi dikirim ke email');
      } else if (action === 'signin') {
        await onEmailSignIn?.(emailInput.trim(), passwordInput);
      } else {
        await onEmailSignUp?.(emailInput.trim(), passwordInput);
      }
    } finally {
      setEmailBusy(false);
    }
  };

  return (
    <div className="p-4 rounded-2xl border border-slate-200 dark:border-zinc-800 bg-slate-50/60 dark:bg-zinc-900/50 space-y-3">
      <div className="text-xs font-bold text-slate-900 dark:text-white">
        Sinkronisasi Awan (Playlist & Favorit)
      </div>

      {authBannerError && (
        <div className="text-[11px] text-rose-500">{authBannerError}</div>
      )}

      {user ? (
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="text-xs font-semibold text-slate-900 dark:text-white truncate">
              {user.displayName || user.email}
            </div>
            <div className="text-[11px] text-emerald-500">
              Tersambung ke Awan
              {typeof cloudPlaylistCount === 'number' &&
                ` • ${cloudPlaylistCount} playlist tersimpan di akun`}
            </div>
          </div>
          <button
            type="button"
            onClick={onSignOut}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium bg-rose-500/10 text-rose-500 hover:bg-rose-500/20 transition-colors cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Keluar</span>
          </button>
        </div>
      ) : (
        <div className="space-y-2.5">
          <button
            type="button"
            onClick={onGoogleSignIn}
            className="w-full flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-bold transition-colors cursor-pointer"
          >
            <LogIn className="w-4 h-4" />
            <span>Masuk dengan Google</span>
          </button>

          {/* v90 — masuk / daftar pakai email */}
          <div className="flex items-center gap-2 pt-1">
            <div className="h-px flex-1 bg-slate-200 dark:bg-zinc-800" />
            <span className="text-[10px] text-slate-400 dark:text-zinc-500">
              atau pakai email
            </span>
            <div className="h-px flex-1 bg-slate-200 dark:bg-zinc-800" />
          </div>

          <input
            type="email"
            value={emailInput}
            onChange={(e) => {
              setEmailInput(e.target.value);
              setEmailSuccess(null);
            }}
            placeholder="Email"
            autoComplete="email"
            className="w-full px-3 py-2.5 rounded-xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 text-xs text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-zinc-500 outline-none focus:border-amber-500"
          />
          <input
            type="password"
            value={passwordInput}
            onChange={(e) => {
              setPasswordInput(e.target.value);
              setEmailSuccess(null);
            }}
            placeholder="Kata sandi (min. 6 karakter)"
            autoComplete="current-password"
            className="w-full px-3 py-2.5 rounded-xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 text-xs text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-zinc-500 outline-none focus:border-amber-500"
          />

          {emailSuccess && (
            <div className="text-[11px] text-emerald-500">{emailSuccess}</div>
          )}

          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => handleEmailAction('signin')}
              disabled={emailBusy}
              className="flex-1 py-2.5 px-4 rounded-xl bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-slate-950 text-xs font-bold transition-colors cursor-pointer"
            >
              Masuk
            </button>
            <button
              type="button"
              onClick={() => handleEmailAction('signup')}
              disabled={emailBusy}
              className="flex-1 py-2.5 px-4 rounded-xl border border-slate-200 dark:border-zinc-800 hover:border-amber-500 bg-slate-50/60 dark:bg-zinc-900/50 text-xs font-bold text-slate-900 dark:text-white transition-colors cursor-pointer disabled:opacity-50"
            >
              Daftar
            </button>
          </div>

          <button
            type="button"
            onClick={() => handleEmailAction('reset')}
            disabled={emailBusy}
            className="w-full text-center text-[11px] text-amber-600 dark:text-amber-400 hover:underline cursor-pointer disabled:opacity-50"
          >
            Lupa password?
          </button>
        </div>
      )}
    </div>
  );
};
