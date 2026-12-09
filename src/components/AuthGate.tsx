import React, { useState } from 'react';
import {
  GoogleAuthProvider,
  signInWithPopup,
  signInWithEmailAndPassword,
  signOut,
  type User,
} from 'firebase/auth';
import { Lock, Mail, LogOut, ShieldAlert, Copy, Check } from 'lucide-react';
import { auth, googleProvider, FIREBASE_PROJECT_ID } from '../firebase';
import { BOOTSTRAPPED_ADMIN_EMAIL } from '../types';
import { setDriveAuthSession } from '../utils/googleDrive';

interface LoginScreenProps {
  authError: string | null;
}

export function LoginScreen({ authError }: LoginScreenProps) {
  const [mode, setMode] = useState<'google' | 'email'>('google');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);

  const handleGoogleLogin = async () => {
    setLocalError(null);
    setLoading(true);
    try {
      const result = await signInWithPopup(auth, googleProvider);
      const credential = GoogleAuthProvider.credentialFromResult(result);
      if (credential?.accessToken) {
        setDriveAuthSession(credential.accessToken, {
          email: result.user.email,
          displayName: result.user.displayName,
          photoUrl: result.user.photoURL,
        });
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Google sign-in failed.';
      setLocalError(msg);
    } finally {
      setLoading(false);
    }
  };

  const handleEmailLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLocalError(null);
    if (!email.trim() || !password) {
      setLocalError('Enter both email address and password.');
      return;
    }
    setLoading(true);
    try {
      await signInWithEmailAndPassword(auth, email.trim(), password);
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Email sign-in failed. Verify Email/Password auth is enabled in Firebase Console.';
      setLocalError(msg);
    } finally {
      setLoading(false);
    }
  };

  const displayedError = localError || authError;

  return (
    <div className="min-h-screen bg-[#0B0F17] text-slate-100 flex items-center justify-center p-6">
      <div className="w-full max-w-md rounded-xl border border-slate-800 bg-[#111827] p-8 space-y-6">
        <div className="space-y-2">
          <div className="flex items-center gap-2.5 text-slate-400 text-xs font-mono">
            <Lock className="w-3.5 h-3.5 text-blue-400" />
            <span>{FIREBASE_PROJECT_ID}</span>
          </div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-100">
            You Prompt Admin
          </h1>
          <p className="text-sm text-slate-400 leading-relaxed">
            Sign in with an authorized administrator account to manage prompts, dynamic categories, AdMob units, and app configuration.
          </p>
        </div>

        {/* Auth method switcher */}
        <div className="grid grid-cols-2 gap-1 p-1 rounded-lg bg-[#0B0F17] border border-slate-800">
          <button
            type="button"
            onClick={() => {
              setMode('google');
              setLocalError(null);
            }}
            className={`px-3 py-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
              mode === 'google'
                ? 'bg-slate-800 text-slate-100'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            Google Sign-In
          </button>
          <button
            type="button"
            onClick={() => {
              setMode('email');
              setLocalError(null);
            }}
            className={`px-3 py-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
              mode === 'email'
                ? 'bg-slate-800 text-slate-100'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            Email &amp; Password
          </button>
        </div>

        {displayedError && (
          <div className="rounded-lg border border-red-500/30 bg-red-500/10 px-4 py-3 text-xs text-red-200 leading-relaxed">
            {displayedError}
          </div>
        )}

        {mode === 'google' ? (
          <div className="space-y-4">
            <button
              type="button"
              disabled={loading}
              onClick={handleGoogleLogin}
              className="w-full flex items-center justify-center gap-3 px-4 py-2.5 rounded-lg bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-sm font-medium text-white transition-colors whitespace-nowrap"
            >
              <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                <path
                  fill="currentColor"
                  d="M21.35 11.1h-9.17v2.73h6.51c-.33 3.81-3.5 5.44-6.5 5.44C8.36 19.27 5 16.25 5 12c0-4.1 3.2-7.27 7.2-7.27 3.09 0 4.9 1.97 4.9 1.97L19 4.72S16.56 2 12.1 2C6.42 2 2.03 6.8 2.03 12c0 5.05 4.13 10 10.22 10 5.35 0 9.25-3.67 9.25-9.09 0-1.15-.15-1.81-.15-1.81Z"
                />
              </svg>
              {loading ? 'Signing in...' : 'Continue with Google'}
            </button>
            <p className="text-xs text-slate-500 leading-relaxed">
              Primary admin account (<span className="font-mono text-slate-400">{BOOTSTRAPPED_ADMIN_EMAIL}</span>) is authorized automatically after Google verification.
            </p>
          </div>
        ) : (
          <form onSubmit={handleEmailLogin} className="space-y-4">
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1.5">
                Admin Email
              </label>
              <div className="relative">
                <Mail className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="admin@example.com"
                  className="w-full rounded-lg border border-slate-700 bg-[#0B0F17] pl-9 pr-3 py-2 text-sm text-slate-100 placeholder:text-slate-600 focus:border-blue-500 focus:outline-none"
                />
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1.5">
                Password
              </label>
              <input
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Enter your password"
                className="w-full rounded-lg border border-slate-700 bg-[#0B0F17] px-3 py-2 text-sm text-slate-100 placeholder:text-slate-600 focus:border-blue-500 focus:outline-none"
              />
            </div>
            <button
              type="submit"
              disabled={loading}
              className="w-full px-4 py-2.5 rounded-lg bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-sm font-medium text-white transition-colors whitespace-nowrap"
            >
              {loading ? 'Signing in...' : 'Sign in with Email'}
            </button>
            <p className="text-xs text-slate-500 leading-relaxed">
              Note: Email/Password sign-in requires enabling the Email/Password provider under Authentication &rarr; Sign-in method in the Firebase Console, and registering the user&apos;s UID in <span className="font-mono text-slate-400">admins/&#123;uid&#125;</span> if using a different email.
            </p>
          </form>
        )}
      </div>
    </div>
  );
}

export function UnauthorizedScreen({ user }: { user: User }) {
  const [copied, setCopied] = useState(false);

  const handleCopyUid = () => {
    void navigator.clipboard.writeText(user.uid);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div className="min-h-screen bg-[#0B0F17] text-slate-100 flex items-center justify-center p-6">
      <div className="w-full max-w-lg rounded-xl border border-slate-800 bg-[#111827] p-8 space-y-6">
        <div className="flex items-start gap-3.5">
          <div className="p-2.5 rounded-lg bg-amber-500/10 text-amber-400 shrink-0">
            <ShieldAlert className="w-5 h-5" />
          </div>
          <div>
            <h1 className="text-xl font-semibold text-slate-100">
              Administrator Access Required
            </h1>
            <p className="mt-1.5 text-sm text-slate-400 leading-relaxed">
              Your account is authenticated, but it is not listed as an administrator for <span className="font-mono text-slate-300">{FIREBASE_PROJECT_ID}</span>.
            </p>
          </div>
        </div>

        <div className="rounded-lg border border-slate-800 bg-[#0B0F17] p-4 space-y-2.5 text-xs">
          <div className="flex items-center justify-between gap-3">
            <span className="text-slate-500">Signed in email</span>
            <span className="font-mono text-slate-200">{user.email || 'No email'}</span>
          </div>
          <div className="flex items-center justify-between gap-3">
            <span className="text-slate-500">Email verified</span>
            <span className="font-mono text-slate-200">
              {user.emailVerified ? 'Yes' : 'No'}
            </span>
          </div>
          <div className="flex items-center justify-between gap-3">
            <span className="text-slate-500">Firebase UID</span>
            <div className="flex items-center gap-2 min-w-0">
              <span className="font-mono text-slate-200 truncate">{user.uid}</span>
              <button
                type="button"
                onClick={handleCopyUid}
                className="inline-flex items-center gap-1 px-2 py-1 rounded border border-slate-700 text-slate-300 hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
              >
                {copied ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                {copied ? 'Copied' : 'Copy'}
              </button>
            </div>
          </div>
        </div>

        <p className="text-xs text-slate-400 leading-relaxed">
          Sign in with <span className="font-mono text-slate-200">{BOOTSTRAPPED_ADMIN_EMAIL}</span> via Google, or ask an existing admin to add your UID to the <span className="font-mono text-slate-200">admins</span> collection.
        </p>

        <div className="flex items-center justify-end">
          <button
            type="button"
            onClick={() => void signOut(auth)}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-slate-700 hover:bg-slate-800 text-sm font-medium text-slate-200 transition-colors whitespace-nowrap shrink-0"
          >
            <LogOut className="w-4 h-4" />
            Sign Out
          </button>
        </div>
      </div>
    </div>
  );
}
