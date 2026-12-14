import { initializeApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  signInWithCredential,
  signInWithPopup,
  signInWithRedirect,
  getRedirectResult,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  sendPasswordResetEmail,
  signOut as fbSignOut,
} from 'firebase/auth';
import { getFirestore, doc, getDocFromServer } from 'firebase/firestore';
import firebaseConfig from '../firebase-applet-config.json';
import { dbg } from './services/debugLog';

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

async function testConnection() {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}

testConnection();

// =====================================================================
// v94 — login Google lewat Google Identity Services (GIS).
// Alasan: signInWithPopup membuka halaman handler Firebase, jadi pop-up
// Google menampilkan "Lanjutkan ke gen-lang-client-....firebaseapp.com"
// (authDomain), bukan nama aplikasi. Mengubah Public-facing name Firebase
// dan App name di OAuth consent screen (sudah "MallSound") TIDAK mengubah
// baris itu. Lewat GIS, pop-up menampilkan nama dari OAuth consent screen
// ("MallSound").
// Alur: (1) One Tap GIS → ID token → signInWithCredential; (2) kalau One
// Tap tidak tampil/ditutup → pop-up OAuth2 GIS → access token →
// signInWithCredential; (3) kalau script GIS gagal dimuat ATAU GIS tidak
// menghasilkan kredensial → fallback ke signInWithPopup lama (login tetap
// berfungsi, hanya namanya kembali ke domain authDomain).
// Client ID Web di bawah ini PUBLIK (bukan rahasia) — tidak ada client
// secret yang dipakai atau disimpan di mana pun.
// Catatan: OAuth client ini juga harus mengizinkan origin aplikasi
// (mallz12.my.id, mallsound.vercel.app) di "Authorized JavaScript origins"
// di Google Cloud Console — kalau belum, GIS mengembalikan
// "unregistered_origin" dan alur jatuh ke fallback (3) supaya login tetap
// bisa; periksa console kalau pop-up GIS tidak pernah muncul.
// =====================================================================
const GOOGLE_WEB_CLIENT_ID =
  '138096241360-0671v9nrv1iiufoqt575hs62e60s45k0.apps.googleusercontent.com';
const GIS_SCRIPT_URL = 'https://accounts.google.com/gsi/client';

interface GisPromptMoment {
  isDisplayed: () => boolean;
  isNotDisplayed: () => boolean;
  isSkippedMoment: () => boolean;
  isDismissedMoment: () => boolean;
  getNotDisplayedReason: () => string;
  getSkippedReason: () => string;
  getDismissedReason: () => string;
}

declare global {
  interface Window {
    google?: {
      accounts: {
        id: {
          initialize: (config: {
            client_id: string;
            callback: (response: { credential?: string }) => void;
            auto_select?: boolean;
            cancel_on_tap_outside?: boolean;
            context?: string;
          }) => void;
          prompt: (cb?: (notification: GisPromptMoment) => void) => void;
          cancel: () => void;
        };
        oauth2: {
          initTokenClient: (config: {
            client_id: string;
            scope: string;
            callback: (response: {
              access_token?: string;
              error?: string;
            }) => void;
          }) => { requestAccessToken: (opts?: { prompt?: string }) => void };
        };
      };
    };
  }
}

let gisScriptPromise: Promise<boolean> | null = null;

// Muat script GIS secara malas (lazy) — hanya saat tombol Google ditekan,
// supaya tidak memperlambat load awal. Hasil di-cache per sesi.
function loadGisScript(): Promise<boolean> {
  if (typeof window === 'undefined') return Promise.resolve(false);
  if (window.google?.accounts?.id) return Promise.resolve(true);
  if (gisScriptPromise) return gisScriptPromise;
  gisScriptPromise = new Promise<boolean>((resolve) => {
    let done = false;
    const finish = (ok: boolean) => {
      if (!done) {
        done = true;
        resolve(ok);
      }
    };
    const tag = document.createElement('script');
    tag.src = GIS_SCRIPT_URL;
    tag.async = true;
    tag.defer = true;
    tag.onload = () => finish(Boolean(window.google?.accounts?.id));
    tag.onerror = () => finish(false);
    document.head.appendChild(tag);
    // Pengaman: jangan gantung selamanya kalau CDN lambat.
    window.setTimeout(() => finish(Boolean(window.google?.accounts?.id)), 10000);
  });
  return gisScriptPromise;
}

// One Tap: kartu "Sign in with Google" (ID token). Resolve ID token, atau
// null kalau One Tap tidak tampil / ditutup pengguna / gagal.
function tryOneTap(): Promise<string | null> {
  return new Promise((resolve) => {
    const google = window.google;
    if (!google) {
      resolve(null);
      return;
    }
    let settled = false;
    const done = (v: string | null) => {
      if (!settled) {
        settled = true;
        resolve(v);
      }
    };
    try {
      google.accounts.id.initialize({
        client_id: GOOGLE_WEB_CLIENT_ID,
        callback: (response) => {
          if (response?.credential) done(response.credential);
          else done(null);
        },
        auto_select: false,
        cancel_on_tap_outside: false,
        context: 'signin',
      });
      google.accounts.id.prompt((notification) => {
        try {
          // isDisplayed: biarkan callback credential yang menyelesaikan.
          if (
            notification.isNotDisplayed() ||
            notification.isSkippedMoment() ||
            notification.isDismissedMoment()
          ) {
            done(null);
          }
        } catch {
          done(null);
        }
      });
      // Pengaman terakhir (jarang): kalau tidak ada kabar sama sekali.
      window.setTimeout(() => done(null), 120000);
    } catch {
      done(null);
    }
  });
}

// Pop-up OAuth2 GIS (access token). Dipakai kalau One Tap tidak bisa tampil
// (mis. baru saja ditutup, atau belum ada sesi Google). Pop-up ini
// menampilkan nama aplikasi "MallSound" dari OAuth consent screen.
// Resolve access token, null kalau gagal teknis; throw Error ramah kalau
// pengguna menutup pop-up (itu pembatalan yang jelas — jangan buka pop-up
// lain setelahnya).
function tryTokenClient(): Promise<string | null> {
  return new Promise((resolve, reject) => {
    const google = window.google;
    if (!google) {
      resolve(null);
      return;
    }
    let settled = false;
    const doneOk = (v: string | null) => {
      if (!settled) {
        settled = true;
        resolve(v);
      }
    };
    const doneCancel = () => {
      if (!settled) {
        settled = true;
        reject(new Error('Login Google dibatalkan'));
      }
    };
    try {
      const client = google.accounts.oauth2.initTokenClient({
        client_id: GOOGLE_WEB_CLIENT_ID,
        scope: 'openid email profile',
        callback: (response) => {
          if (response?.access_token) doneOk(response.access_token);
          else if (
            response?.error === 'popup_closed_by_user' ||
            response?.error === 'access_denied'
          ) {
            doneCancel();
          } else {
            doneOk(null);
          }
        },
      });
      client.requestAccessToken({ prompt: 'select_account' });
      // Pengaman: kalau callback tidak pernah dipanggil.
      window.setTimeout(() => doneOk(null), 120000);
    } catch {
      doneOk(null);
    }
  });
}

// Di dalam APK Android (WebView), pop-up login Google tidak bisa
// diandalkan: keyboard tidak muncul di jendela pop-up dan hasil login
// dari pop-up gagal kembali ke halaman utama (error setelah masuk),
// sehingga data playlist/favorit tidak termuat. Jalur yang benar di
// WebView adalah redirect satu jendela: halaman berpindah ke Google
// lalu kembali ke MallSound, dan hasilnya diambil getRedirectResult.
export const isInMallSoundApk =
  typeof navigator !== 'undefined' &&
  navigator.userAgent.includes('MallSoundAndroid');

export async function completeGoogleRedirectSignIn() {
  // Dipanggil sekali saat aplikasi dimuat; no-op kalau tidak ada
  // hasil redirect yang menunggu.
  return getRedirectResult(auth);
}

export async function signInWithGoogle() {
  if (isInMallSoundApk) {
    await signInWithRedirect(auth, googleProvider);
    // Halaman sedang berpindah ke Google; jangan selesaikan promise
    // ini supaya tidak ada banner error sesaat sebelum navigasi.
    return new Promise<never>(() => {});
  }
  const gisOk = await loadGisScript();
  if (gisOk && window.google?.accounts) {
    // 1) One Tap (ID token).
    const idToken = await tryOneTap().catch(() => null);
    if (idToken) {
      return signInWithCredential(
        auth,
        GoogleAuthProvider.credential(idToken)
      );
    }
    // 2) Pop-up OAuth2 GIS (access token) — kalau One Tap tidak tampil.
    try {
      const accessToken = await tryTokenClient();
      if (accessToken) {
        return signInWithCredential(
          auth,
          GoogleAuthProvider.credential(null, accessToken)
        );
      }
    } catch (err) {
      // Pengguna menutup pop-up GIS — sampaikan dengan ramah, jangan
      // fallback ke pop-up lain (pengguna sudah jelas membatalkan).
      throw err;
    }
    // GIS tersedia tapi tidak menghasilkan kredensial (mis. origin aplikasi
    // belum terdaftar di OAuth client) — jatuh ke cara lama supaya login
    // tetap bisa.
    dbg('GIS tidak menghasilkan kredensial, fallback ke signInWithPopup');
  } else {
    dbg('Script GIS gagal dimuat, fallback ke signInWithPopup');
  }
  // 3) Fallback terakhir: cara lama (pop-up Firebase; nama yang tampil
  // domain authDomain, tapi login tetap berfungsi).
  try {
    return await signInWithPopup(auth, googleProvider);
  } catch (err) {
    const code = (err as { code?: string })?.code ?? '';
    if (
      code === 'auth/popup-closed-by-user' ||
      code === 'auth/cancelled-popup-request'
    ) {
      throw new Error('Login Google dibatalkan');
    }
    if (code === 'auth/popup-blocked') {
      // v119: browser (mis. Lemur) memblokir pop-up login. Pesan mentah
      // Firebase tidak membantu; beri tahu cara mengizinkannya.
      throw new Error(
        'Pop-up login diblokir browser. Ketuk "Selalu tampilkan" pada pemberitahuan pop-up di atas, lalu ketuk Masuk dengan Google lagi.',
      );
    }
    throw err;
  }
}

// v90 — login email: masuk ke state `user` yang sama seperti login Google,
// jadi sinkronisasi Firestore (playlist & favorit) langsung ikut jalan.
export async function signInWithEmail(email: string, password: string) {
  return signInWithEmailAndPassword(auth, email, password);
}

export async function signUpWithEmail(email: string, password: string) {
  return createUserWithEmailAndPassword(auth, email, password);
}

export async function sendPasswordReset(email: string) {
  return sendPasswordResetEmail(auth, email);
}

export async function signOutUser() {
  return fbSignOut(auth);
}
