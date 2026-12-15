import React, { useState } from 'react';
import { Camera, Check, LogIn, LogOut, Pencil, X } from 'lucide-react';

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
  onUpdateProfile?: (displayName: string, photoURL: string) => Promise<void> | void;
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
  onUpdateProfile,
}) => {
  const [emailInput, setEmailInput] = useState('');
  const [passwordInput, setPasswordInput] = useState('');
  const [emailBusy, setEmailBusy] = useState(false);
  const [emailSuccess, setEmailSuccess] = useState<string | null>(null);
  const [editingProfile, setEditingProfile] = useState(false);
  const [nameInput, setNameInput] = useState('');
  const [photoInput, setPhotoInput] = useState('');
  const [profileBusy, setProfileBusy] = useState(false);

  const startEditProfile = () => {
    setNameInput(user?.displayName || '');
    setPhotoInput(user?.photoURL || '');
    setEditingProfile(true);
  };

  const handlePhotoFile = (file: File | undefined) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const size = 256;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        const scale = Math.max(size / img.width, size / img.height);
        const w = img.width * scale;
        const h = img.height * scale;
        ctx.drawImage(img, (size - w) / 2, (size - h) / 2, w, h);
        setPhotoInput(canvas.toDataURL('image/jpeg', 0.82));
      };
      img.src = String(reader.result || '');
    };
    reader.readAsDataURL(file);
  };

  const saveProfile = async () => {
    if (!onUpdateProfile || profileBusy) return;
    setProfileBusy(true);
    try {
      await onUpdateProfile(nameInput.trim(), photoInput);
      setEditingProfile(false);
    } finally {
      setProfileBusy(false);
    }
  };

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
    <div className="p-4 rounded-2xl border border-white/10 bg-white/5 space-y-3">
      <div className="text-xs font-bold text-slate-900 dark:text-white">
        Sinkronisasi Awan (Playlist & Favorit)
      </div>

      {authBannerError && (
        <div className="text-[11px] text-rose-500">{authBannerError}</div>
      )}

      {user ? (
        <div className="space-y-3">
          <div className="flex items-center gap-3">
            <span className="w-14 h-14 rounded-full overflow-hidden bg-neutral-800 border border-white/15 flex items-center justify-center text-xl font-bold text-white/80 shrink-0">
              {user.photoURL ? (
                <img src={user.photoURL} alt="" className="w-full h-full object-cover" />
              ) : (
                (user.displayName || user.email || '?').trim().charAt(0).toUpperCase()
              )}
            </span>
            <div className="min-w-0 flex-1">
              <div className="text-base font-bold text-white truncate">
                {user.displayName || user.email}
              </div>
              <div className="text-xs text-white/50 truncate">{user.email}</div>
              <div className="text-[11px] text-emerald-400 mt-0.5">
                Tersambung ke Awan
                {typeof cloudPlaylistCount === 'number' &&
                  ` • ${cloudPlaylistCount} playlist tersimpan`}
              </div>
            </div>
          </div>
          {editingProfile ? (
            <div className="space-y-3 rounded-2xl bg-black/25 border border-white/10 p-3">
              <div className="flex items-center gap-3">
                <label className="relative w-16 h-16 rounded-full overflow-hidden bg-neutral-800 border border-white/20 flex items-center justify-center cursor-pointer shrink-0 group">
                  {photoInput ? (
                    <img src={photoInput} alt="" className="w-full h-full object-cover" />
                  ) : (
                    <Camera className="w-6 h-6 text-white/60" />
                  )}
                  <span className="absolute inset-x-0 bottom-0 bg-black/65 text-[9px] font-bold text-white text-center py-0.5">
                    Ganti foto
                  </span>
                  <input
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(e) => handlePhotoFile(e.target.files?.[0])}
                  />
                </label>
                <div className="flex-1 min-w-0">
                  <label className="text-[11px] font-bold text-white/50">Nama akun</label>
                  <input
                    type="text"
                    value={nameInput}
                    onChange={(e) => setNameInput(e.target.value)}
                    placeholder="Nama tampilanmu"
                    maxLength={40}
                    className="mt-1 w-full px-3 py-2.5 rounded-xl bg-white/5 border border-white/15 focus:border-emerald-400 text-sm text-white placeholder-white/35 outline-none"
                  />
                </div>
              </div>
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={profileBusy || !nameInput.trim()}
                  onClick={saveProfile}
                  className="flex-1 py-2.5 rounded-full bg-emerald-500 text-black text-xs font-black disabled:opacity-40 cursor-pointer inline-flex items-center justify-center gap-1.5"
                >
                  <Check className="w-3.5 h-3.5" /> Simpan Profil
                </button>
                <button
                  type="button"
                  onClick={() => setEditingProfile(false)}
                  className="px-4 py-2.5 rounded-full border border-white/20 text-white text-xs font-bold cursor-pointer inline-flex items-center gap-1"
                >
                  <X className="w-3.5 h-3.5" /> Batal
                </button>
              </div>
            </div>
          ) : (
            <div className="flex gap-2">
              {onUpdateProfile && (
                <button
                  type="button"
                  onClick={startEditProfile}
                  className="flex-1 py-2.5 rounded-full bg-white text-black text-xs font-black cursor-pointer inline-flex items-center justify-center gap-1.5"
                >
                  <Pencil className="w-3.5 h-3.5" /> Edit Profil
                </button>
              )}
              <button
                type="button"
                onClick={onSignOut}
                className="px-4 py-2.5 rounded-full bg-rose-500/15 text-rose-300 text-xs font-bold hover:bg-rose-500/25 transition-colors cursor-pointer inline-flex items-center gap-1.5"
              >
                <LogOut className="w-3.5 h-3.5" /> Keluar
              </button>
            </div>
          )}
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
