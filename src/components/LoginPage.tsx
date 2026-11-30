import React, { useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  Eye,
  EyeOff,
  Mail,
  Lock,
  User as UserIcon,
  AlertCircle,
  CheckCircle2,
  X,
  Copy,
  Check,
  ArrowRight,
  ArrowLeft,
  KeyRound,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { AndroidSigningFingerprints } from '../services/authService';
import { getFirebaseDiagnosticInfo } from '../firebase';

type AuthMode = 'signin' | 'signup' | 'forgot' | 'reset_sent';
type LegalModalType = 'terms' | 'privacy' | null;

function resolveSafeReturnPath(rawFrom: unknown): string {
  if (typeof rawFrom !== 'string') return '/';
  const trimmed = rawFrom.trim();
  if (!trimmed.startsWith('/') || trimmed.startsWith('//') || trimmed.startsWith('/login')) {
    return '/';
  }
  return trimmed;
}

export default function LoginPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const returnTo = resolveSafeReturnPath((location.state as any)?.from);

  const {
    user,
    signInWithGoogle,
    signInWithEmailPassword,
    signUpWithEmailPassword,
    sendPasswordReset,
  } = useAuth();

  const [mode, setMode] = useState<AuthMode>('signin');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);

  const [googleBusy, setGoogleBusy] = useState(false);
  const [emailBusy, setEmailBusy] = useState(false);
  const [resetBusy, setResetBusy] = useState(false);

  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [resetEmailSentTo, setResetEmailSentTo] = useState<string>('');
  const [setupType, setSetupType] = useState<
    'unauthorized-domain' | 'operation-not-allowed' | 'popup-blocked' | 'android-sha1' | null
  >(null);
  const [androidFingerprints, setAndroidFingerprints] =
    useState<AndroidSigningFingerprints | null>(null);
  const [copiedText, setCopiedText] = useState<string | null>(null);
  const [legalModal, setLegalModal] = useState<LegalModalType>(null);

  const staticDiag = getFirebaseDiagnosticInfo();
  const currentHost = staticDiag.runtimeHostname;

  useEffect(() => {
    if (user) {
      navigate(returnTo, { replace: true });
    }
  }, [user, navigate, returnTo]);

  const switchMode = (nextMode: AuthMode) => {
    setMode(nextMode);
    setErrorMsg(null);
    setSetupType(null);
    setAndroidFingerprints(null);
  };

  const handleCopyValue = (key: string, value: string) => {
    if (!value) return;
    try {
      navigator.clipboard.writeText(value);
      setCopiedText(key);
      setTimeout(() => setCopiedText(null), 2000);
    } catch {}
  };

  const handleGoogleContinue = async () => {
    setErrorMsg(null);
    setSetupType(null);
    setAndroidFingerprints(null);
    setGoogleBusy(true);

    try {
      const res = await signInWithGoogle();
      if (res.redirectStarted) {
        return;
      }
      if (res.user) {
        navigate(returnTo, { replace: true });
        return;
      }
      if (res.cancelled) {
        setErrorMsg('Google sign-in was cancelled. Select an account to continue.');
      } else if (res.errorMessage) {
        setErrorMsg(res.errorMessage);
        if (res.setupType) {
          setSetupType(res.setupType);
        }
        if (res.androidFingerprints) {
          setAndroidFingerprints(res.androidFingerprints);
        }
      }
    } catch {
      setErrorMsg('Unable to start Google Sign-In. Please try again.');
    } finally {
      setGoogleBusy(false);
    }
  };

  const handleEmailSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSetupType(null);

    const trimmedEmail = email.trim();
    if (!trimmedEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      setErrorMsg('Please enter a valid email address.');
      return;
    }

    if (mode === 'signup') {
      if (!fullName.trim()) {
        setErrorMsg('Please enter your name to create an account.');
        return;
      }
      if (password.length < 6) {
        setErrorMsg('Password must be at least 6 characters long.');
        return;
      }
      if (password !== confirmPassword) {
        setErrorMsg('Passwords do not match.');
        return;
      }
    } else if (!password) {
      setErrorMsg('Please enter your password.');
      return;
    }

    setEmailBusy(true);
    try {
      const res =
        mode === 'signin'
          ? await signInWithEmailPassword(trimmedEmail, password)
          : await signUpWithEmailPassword(fullName.trim(), trimmedEmail, password);

      if (res.user) {
        navigate(returnTo, { replace: true });
        return;
      }

      if (res.errorMessage) {
        setErrorMsg(res.errorMessage);
        if (res.setupType) {
          setSetupType(res.setupType);
        }
      }
    } catch {
      setErrorMsg('Authentication request failed. Please try again.');
    } finally {
      setEmailBusy(false);
    }
  };

  const handleResetSubmit = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    setErrorMsg(null);
    setSetupType(null);

    const trimmedEmail = (mode === 'reset_sent' ? resetEmailSentTo : email).trim();
    if (!trimmedEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      setErrorMsg('Please enter a valid email address.');
      return;
    }

    setResetBusy(true);
    try {
      const res = await sendPasswordReset(trimmedEmail);
      if (res.errorMessage) {
        setErrorMsg(res.errorMessage);
      } else {
        setResetEmailSentTo(trimmedEmail);
        setMode('reset_sent');
      }
    } catch {
      setErrorMsg('Could not send password reset email right now.');
    } finally {
      setResetBusy(false);
    }
  };

  const anyBusy = googleBusy || emailBusy || resetBusy;

  return (
    <div className="relative min-h-[100dvh] w-full bg-[#06070a] text-white flex flex-col justify-between overflow-x-hidden select-none">
      {/* Subtle atmospheric backdrop matching MOVIE PORTAL cinema identity */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 overflow-hidden"
      >
        <div className="absolute -top-40 left-1/2 -translate-x-1/2 w-[560px] h-[420px] rounded-full bg-amber-500/10 blur-[130px]" />
        <div className="absolute -bottom-44 left-1/2 -translate-x-1/2 w-[520px] h-[360px] rounded-full bg-[#00d664]/8 blur-[140px]" />
      </div>

      {/* Main Content Container */}
      <main className="relative z-10 flex-1 flex items-center justify-center px-4 py-8 pt-[max(2rem,env(safe-area-inset-top))] pb-[max(2rem,env(safe-area-inset-bottom))]">
        <div className="w-full max-w-[420px] space-y-6">
          {/* App Identity & Heading */}
          <div className="flex flex-col items-center text-center space-y-3">
            <div className="w-20 h-20 rounded-2xl overflow-hidden bg-black border border-white/15 shadow-2xl shadow-amber-500/15 flex items-center justify-center">
              <img
                src="/assets/icons/master_icon.png"
                alt="MOVIE PORTAL"
                className="w-full h-full object-contain"
              />
            </div>

            <div className="space-y-1">
              <p className="text-xs font-extrabold uppercase tracking-[0.26em] text-amber-400">
                MOVIE PORTAL
              </p>
              <h1 className="text-2xl sm:text-[28px] font-bold tracking-tight text-white">
                {mode === 'forgot'
                  ? 'Reset Password'
                  : mode === 'reset_sent'
                    ? 'Check Your Email'
                    : 'Welcome to Movie App'}
              </h1>
              <p className="text-sm text-neutral-400 leading-relaxed">
                {mode === 'forgot'
                  ? 'Enter your account email and we will send a password reset link.'
                  : mode === 'reset_sent'
                    ? 'Your in-app password reset request has been processed.'
                    : 'Sign in or create an account to stream movies, sync your watchlist, and manage downloads.'}
              </p>
            </div>
          </div>

          {/* Auth Card */}
          <section className="bg-[#11141b]/95 border border-white/10 rounded-3xl p-5 sm:p-6 shadow-2xl space-y-5 backdrop-blur-xl">
            {/* FORGOT PASSWORD SCREEN (IN-APP) */}
            {mode === 'forgot' && (
              <div className="space-y-4">
                <button
                  type="button"
                  onClick={() => switchMode('signin')}
                  disabled={anyBusy}
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-neutral-300 hover:text-white cursor-pointer py-1"
                >
                  <ArrowLeft size={15} />
                  <span>Back to Sign In</span>
                </button>

                {errorMsg && (
                  <div
                    role="alert"
                    className="rounded-2xl bg-red-500/10 border border-red-500/30 p-3.5 flex items-start gap-2.5"
                  >
                    <AlertCircle size={17} className="text-red-400 flex-shrink-0 mt-0.5" />
                    <p className="text-xs text-red-200 leading-relaxed font-medium">
                      {errorMsg}
                    </p>
                  </div>
                )}

                <form onSubmit={handleResetSubmit} className="space-y-4" noValidate>
                  <div>
                    <label
                      htmlFor="forgot-email"
                      className="block text-xs font-medium text-neutral-300 mb-1.5"
                    >
                      Account Email Address
                    </label>
                    <div className="relative">
                      <Mail
                        size={17}
                        className="absolute left-3.5 top-1/2 -translate-y-1/2 text-neutral-400 pointer-events-none"
                      />
                      <input
                        id="forgot-email"
                        type="email"
                        autoComplete="email"
                        inputMode="email"
                        autoFocus
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder="name@example.com"
                        disabled={anyBusy}
                        className="w-full h-12 bg-[#090b10] border border-white/12 focus:border-[#00d664] rounded-xl pl-10 pr-4 text-sm text-white placeholder-neutral-500 focus:outline-none transition-colors"
                      />
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={anyBusy}
                    className="w-full min-h-[48px] px-4 py-3 rounded-xl bg-[#00d664] hover:bg-[#00bf59] active:scale-[0.99] disabled:opacity-60 text-black font-bold text-sm sm:text-[15px] flex items-center justify-center gap-2 shadow-lg shadow-[#00d664]/15 transition-all cursor-pointer"
                  >
                    {resetBusy ? (
                      <>
                        <span className="w-4 h-4 rounded-full border-2 border-black/30 border-t-black animate-spin" />
                        <span>Sending Reset Link...</span>
                      </>
                    ) : (
                      <>
                        <span>Send Reset Link</span>
                        <ArrowRight size={17} />
                      </>
                    )}
                  </button>
                </form>
              </div>
            )}

            {/* PASSWORD RESET CONFIRMATION SCREEN (IN-APP) */}
            {mode === 'reset_sent' && (
              <div className="space-y-4 text-center py-2">
                <div className="w-14 h-14 mx-auto rounded-2xl bg-[#00d664]/15 border border-[#00d664]/35 flex items-center justify-center text-[#00d664]">
                  <CheckCircle2 size={28} />
                </div>

                <div className="space-y-1.5">
                  <h2 className="text-base sm:text-lg font-bold text-white">
                    Password Reset Email Sent
                  </h2>
                  <p className="text-xs sm:text-sm text-neutral-300 leading-relaxed">
                    We sent instructions to reset your password to{' '}
                    <span className="text-white font-semibold">{resetEmailSentTo}</span>.
                  </p>
                  <p className="text-xs text-neutral-400 leading-relaxed">
                    Open the email on your phone or inbox (check spam if not visible), set your new password, then sign in below.
                  </p>
                </div>

                {errorMsg && (
                  <div
                    role="alert"
                    className="rounded-2xl bg-red-500/10 border border-red-500/30 p-3 text-xs text-red-200 text-left"
                  >
                    {errorMsg}
                  </div>
                )}

                <div className="space-y-2.5 pt-1">
                  <button
                    type="button"
                    onClick={() => switchMode('signin')}
                    className="w-full min-h-[48px] px-4 py-3 rounded-xl bg-[#00d664] hover:bg-[#00bf59] text-black font-bold text-sm flex items-center justify-center gap-2 cursor-pointer transition-colors"
                  >
                    <span>Return to Sign In</span>
                    <ArrowRight size={16} />
                  </button>

                  <button
                    type="button"
                    disabled={resetBusy}
                    onClick={() => handleResetSubmit()}
                    className="w-full min-h-[44px] px-4 py-2.5 rounded-xl bg-[#181c26] hover:bg-[#202532] border border-white/10 text-neutral-200 font-semibold text-xs sm:text-sm cursor-pointer transition-colors disabled:opacity-60"
                  >
                    {resetBusy ? 'Resending...' : 'Resend Reset Email'}
                  </button>
                </div>
              </div>
            )}

            {/* SIGN IN / CREATE ACCOUNT SCREEN */}
            {(mode === 'signin' || mode === 'signup') && (
              <>
                {/* Google Sign-In CTA */}
                <button
                  type="button"
                  onClick={handleGoogleContinue}
                  disabled={anyBusy}
                  className="w-full min-h-[48px] px-4 py-3 rounded-xl bg-white hover:bg-neutral-100 active:scale-[0.99] disabled:opacity-60 text-neutral-950 font-semibold text-sm sm:text-[15px] flex items-center justify-center gap-3 shadow-lg transition-all cursor-pointer"
                >
                  {googleBusy ? (
                    <>
                      <span className="w-5 h-5 rounded-full border-2 border-neutral-400 border-t-neutral-950 animate-spin" />
                      <span>Connecting to Google...</span>
                    </>
                  ) : (
                    <>
                      <svg className="w-5 h-5 flex-shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                        <path
                          fill="#4285F4"
                          d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
                        />
                        <path
                          fill="#34A853"
                          d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
                        />
                        <path
                          fill="#FBBC05"
                          d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
                        />
                        <path
                          fill="#EA4335"
                          d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
                        />
                      </svg>
                      <span>Continue with Google</span>
                    </>
                  )}
                </button>

                {/* Divider */}
                <div className="flex items-center gap-3">
                  <div className="h-px flex-1 bg-white/10" />
                  <span className="text-xs font-medium text-neutral-400 uppercase tracking-wider">
                    or
                  </span>
                  <div className="h-px flex-1 bg-white/10" />
                </div>

                {/* Sign In / Create New Account Segmented Switch */}
                <div
                  role="tablist"
                  aria-label="Authentication mode"
                  className="grid grid-cols-2 gap-1.5 p-1 bg-[#090b10] border border-white/10 rounded-xl"
                >
                  <button
                    type="button"
                    role="tab"
                    aria-selected={mode === 'signin'}
                    onClick={() => switchMode('signin')}
                    className={`min-h-[44px] px-3 rounded-lg text-xs sm:text-sm font-semibold transition-all cursor-pointer ${
                      mode === 'signin'
                        ? 'bg-[#1c212c] text-white shadow-sm border border-white/10'
                        : 'text-neutral-400 hover:text-neutral-200'
                    }`}
                  >
                    Sign In
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={mode === 'signup'}
                    onClick={() => switchMode('signup')}
                    className={`min-h-[44px] px-3 rounded-lg text-xs sm:text-sm font-semibold transition-all cursor-pointer ${
                      mode === 'signup'
                        ? 'bg-[#1c212c] text-white shadow-sm border border-white/10'
                        : 'text-neutral-400 hover:text-neutral-200'
                    }`}
                  >
                    Create New Account
                  </button>
                </div>

                {/* Error / Setup Alert */}
                {errorMsg && (
                  <div
                    role="alert"
                    className="rounded-2xl bg-red-500/10 border border-red-500/30 p-3.5 space-y-2.5 text-left"
                  >
                    <div className="flex items-start gap-2.5">
                      <AlertCircle size={17} className="text-red-400 flex-shrink-0 mt-0.5" />
                      <p className="text-xs text-red-200 leading-relaxed font-medium">
                        {errorMsg}
                      </p>
                    </div>

                    {setupType === 'unauthorized-domain' && currentHost && (
                      <div className="bg-black/50 border border-white/10 rounded-xl p-2.5 space-y-2">
                        <p className="text-[11px] text-neutral-300 leading-relaxed">
                          This app is connected to Firebase project{' '}
                          <code className="text-amber-300 font-semibold">
                            {staticDiag.projectId}
                          </code>
                          . Make sure you selected{' '}
                          <span className="text-white font-semibold">
                            {staticDiag.projectId}
                          </span>{' '}
                          in Firebase Console &rarr; Authentication &rarr; Settings &rarr; Authorized domains and added:
                        </p>
                        <div className="flex items-center justify-between gap-2 bg-[#0b0d12] border border-white/10 rounded-lg px-2.5 py-1.5">
                          <code className="text-[11px] text-amber-300 truncate">{currentHost}</code>
                          <button
                            type="button"
                            onClick={() => handleCopyValue('domain', currentHost)}
                            className="px-2 py-1 rounded bg-white/10 hover:bg-white/15 text-[11px] text-white font-medium flex items-center gap-1 flex-shrink-0 cursor-pointer"
                          >
                            {copiedText === 'domain' ? (
                              <Check size={12} className="text-[#00d664]" />
                            ) : (
                              <Copy size={12} />
                            )}
                            <span>{copiedText === 'domain' ? 'Copied' : 'Copy'}</span>
                          </button>
                        </div>
                      </div>
                    )}

                    {setupType === 'android-sha1' && androidFingerprints?.sha1 && (
                      <div className="bg-black/50 border border-white/10 rounded-xl p-2.5 space-y-2">
                        <p className="text-[11px] text-neutral-300 leading-relaxed">
                          Register Android app{' '}
                          <code className="text-white">
                            {androidFingerprints.packageName || 'com.moviebox.stream.app'}
                          </code>{' '}
                          with this SHA-1 in Firebase Console &rarr; Project Settings:
                        </p>
                        <div className="flex items-center justify-between gap-2 bg-[#0b0d12] border border-white/10 rounded-lg px-2.5 py-1.5">
                          <code className="text-[10px] text-amber-300 truncate">
                            {androidFingerprints.sha1}
                          </code>
                          <button
                            type="button"
                            onClick={() => handleCopyValue('sha1', androidFingerprints.sha1 || '')}
                            className="px-2 py-1 rounded bg-white/10 hover:bg-white/15 text-[11px] text-white font-medium flex items-center gap-1 flex-shrink-0 cursor-pointer"
                          >
                            {copiedText === 'sha1' ? (
                              <Check size={12} className="text-[#00d664]" />
                            ) : (
                              <Copy size={12} />
                            )}
                            <span>{copiedText === 'sha1' ? 'Copied' : 'Copy'}</span>
                          </button>
                        </div>
                      </div>
                    )}

                    {setupType === 'operation-not-allowed' && (
                      <div className="bg-black/50 border border-white/10 rounded-xl p-2.5">
                        <p className="text-[11px] text-neutral-300 leading-relaxed">
                          In Firebase project{' '}
                          <code className="text-amber-300 font-semibold">
                            {staticDiag.projectId}
                          </code>
                          , enable <span className="text-white font-semibold">Google</span> and{' '}
                          <span className="text-white font-semibold">Email/Password</span> under{' '}
                          <span className="text-white font-semibold">
                            Firebase Console &rarr; Authentication &rarr; Sign-in method
                          </span>
                          .
                        </p>
                      </div>
                    )}
                  </div>
                )}

                {/* Email / Password Form */}
                <form onSubmit={handleEmailSubmit} className="space-y-3.5" noValidate>
                  {mode === 'signup' && (
                    <div>
                      <label
                        htmlFor="auth-fullname"
                        className="block text-xs font-medium text-neutral-300 mb-1.5"
                      >
                        Full Name
                      </label>
                      <div className="relative">
                        <UserIcon
                          size={17}
                          className="absolute left-3.5 top-1/2 -translate-y-1/2 text-neutral-400 pointer-events-none"
                        />
                        <input
                          id="auth-fullname"
                          type="text"
                          autoComplete="name"
                          value={fullName}
                          onChange={(e) => setFullName(e.target.value)}
                          placeholder="Enter your full name"
                          disabled={anyBusy}
                          className="w-full h-12 bg-[#090b10] border border-white/12 focus:border-[#00d664] rounded-xl pl-10 pr-4 text-sm text-white placeholder-neutral-500 focus:outline-none transition-colors"
                        />
                      </div>
                    </div>
                  )}

                  <div>
                    <label
                      htmlFor="auth-email"
                      className="block text-xs font-medium text-neutral-300 mb-1.5"
                    >
                      Email Address
                    </label>
                    <div className="relative">
                      <Mail
                        size={17}
                        className="absolute left-3.5 top-1/2 -translate-y-1/2 text-neutral-400 pointer-events-none"
                      />
                      <input
                        id="auth-email"
                        type="email"
                        autoComplete="email"
                        inputMode="email"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder="name@example.com"
                        disabled={anyBusy}
                        className="w-full h-12 bg-[#090b10] border border-white/12 focus:border-[#00d664] rounded-xl pl-10 pr-4 text-sm text-white placeholder-neutral-500 focus:outline-none transition-colors"
                      />
                    </div>
                  </div>

                  <div>
                    <div className="flex items-center justify-between mb-1.5">
                      <label
                        htmlFor="auth-password"
                        className="block text-xs font-medium text-neutral-300"
                      >
                        Password
                      </label>
                      {mode === 'signin' && (
                        <button
                          type="button"
                          onClick={() => switchMode('forgot')}
                          disabled={anyBusy}
                          className="text-xs font-medium text-[#00d664] hover:text-[#2de38a] cursor-pointer py-1"
                        >
                          Forgot password?
                        </button>
                      )}
                    </div>
                    <div className="relative">
                      <Lock
                        size={17}
                        className="absolute left-3.5 top-1/2 -translate-y-1/2 text-neutral-400 pointer-events-none"
                      />
                      <input
                        id="auth-password"
                        type={showPassword ? 'text' : 'password'}
                        autoComplete={mode === 'signin' ? 'current-password' : 'new-password'}
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder={
                          mode === 'signup'
                            ? 'Create a password (min. 6 chars)'
                            : 'Enter your password'
                        }
                        disabled={anyBusy}
                        className="w-full h-12 bg-[#090b10] border border-white/12 focus:border-[#00d664] rounded-xl pl-10 pr-12 text-sm text-white placeholder-neutral-500 focus:outline-none transition-colors"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((prev) => !prev)}
                        aria-label={showPassword ? 'Hide password' : 'Show password'}
                        className="absolute right-1 top-1/2 -translate-y-1/2 min-w-[44px] min-h-[44px] flex items-center justify-center text-neutral-400 hover:text-white cursor-pointer"
                      >
                        {showPassword ? <EyeOff size={17} /> : <Eye size={17} />}
                      </button>
                    </div>
                  </div>

                  {mode === 'signup' && (
                    <div>
                      <label
                        htmlFor="auth-confirm-password"
                        className="block text-xs font-medium text-neutral-300 mb-1.5"
                      >
                        Confirm Password
                      </label>
                      <div className="relative">
                        <KeyRound
                          size={17}
                          className="absolute left-3.5 top-1/2 -translate-y-1/2 text-neutral-400 pointer-events-none"
                        />
                        <input
                          id="auth-confirm-password"
                          type={showConfirmPassword ? 'text' : 'password'}
                          autoComplete="new-password"
                          value={confirmPassword}
                          onChange={(e) => setConfirmPassword(e.target.value)}
                          placeholder="Re-enter your password"
                          disabled={anyBusy}
                          className="w-full h-12 bg-[#090b10] border border-white/12 focus:border-[#00d664] rounded-xl pl-10 pr-12 text-sm text-white placeholder-neutral-500 focus:outline-none transition-colors"
                        />
                        <button
                          type="button"
                          onClick={() => setShowConfirmPassword((prev) => !prev)}
                          aria-label={
                            showConfirmPassword ? 'Hide confirm password' : 'Show confirm password'
                          }
                          className="absolute right-1 top-1/2 -translate-y-1/2 min-w-[44px] min-h-[44px] flex items-center justify-center text-neutral-400 hover:text-white cursor-pointer"
                        >
                          {showConfirmPassword ? <EyeOff size={17} /> : <Eye size={17} />}
                        </button>
                      </div>
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={anyBusy}
                    className="w-full min-h-[48px] mt-1 px-4 py-3 rounded-xl bg-[#00d664] hover:bg-[#00bf59] active:scale-[0.99] disabled:opacity-60 text-black font-bold text-sm sm:text-[15px] flex items-center justify-center gap-2 shadow-lg shadow-[#00d664]/15 transition-all cursor-pointer"
                  >
                    {emailBusy ? (
                      <>
                        <span className="w-4 h-4 rounded-full border-2 border-black/30 border-t-black animate-spin" />
                        <span>
                          {mode === 'signin' ? 'Signing In...' : 'Creating Account...'}
                        </span>
                      </>
                    ) : (
                      <>
                        <span>{mode === 'signin' ? 'Sign In' : 'Create New Account'}</span>
                        <ArrowRight size={17} />
                      </>
                    )}
                  </button>
                </form>
              </>
            )}
          </section>

          {/* Terms & Conditions and Privacy Policy */}
          <p className="text-center text-xs text-neutral-400 leading-relaxed px-2">
            By continuing, you agree to MOVIE PORTAL&apos;s{' '}
            <button
              type="button"
              onClick={() => setLegalModal('terms')}
              className="text-neutral-200 underline underline-offset-2 hover:text-white font-medium cursor-pointer py-1"
            >
              Terms &amp; Conditions
            </button>{' '}
            and{' '}
            <button
              type="button"
              onClick={() => setLegalModal('privacy')}
              className="text-neutral-200 underline underline-offset-2 hover:text-white font-medium cursor-pointer py-1"
            >
              Privacy Policy
            </button>
            .
          </p>
        </div>
      </main>

      {/* Terms & Privacy Modal */}
      {legalModal && (
        <div
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setLegalModal(null)}
        >
          <div
            className="w-full max-w-md bg-[#12151c] border border-white/15 rounded-t-3xl sm:rounded-3xl p-5 sm:p-6 text-white shadow-2xl space-y-4 max-h-[82dvh] overflow-y-auto pb-[max(1.25rem,env(safe-area-inset-bottom))]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-3">
              <h2 className="text-base sm:text-lg font-bold text-white">
                {legalModal === 'terms' ? 'Terms & Conditions' : 'Privacy Policy'}
              </h2>
              <button
                type="button"
                onClick={() => setLegalModal(null)}
                aria-label="Close"
                className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-full bg-white/10 hover:bg-white/15 text-neutral-300 hover:text-white cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>

            {legalModal === 'terms' ? (
              <div className="space-y-3 text-xs sm:text-sm text-neutral-300 leading-relaxed">
                <p>
                  Welcome to <strong className="text-white">MOVIE PORTAL</strong>. By creating an account or signing in, you agree to use the service strictly for personal, non-commercial entertainment.
                </p>
                <p>
                  You are responsible for maintaining the security of your login credentials and any activity associated with your account.
                </p>
                <p>
                  Offline downloads and watchlist preferences are provided for personal convenience across your authenticated sessions.
                </p>
              </div>
            ) : (
              <div className="space-y-3 text-xs sm:text-sm text-neutral-300 leading-relaxed">
                <p>
                  <strong className="text-white">MOVIE PORTAL</strong> uses Firebase Authentication to verify your identity securely via Google Sign-In or Email &amp; Password.
                </p>
                <p>
                  We store only your essential profile details (user ID, email address, display name, and avatar if provided) along with your Watchlist, Likes, Ratings, and App Preferences.
                </p>
                <p>
                  Your offline downloaded media remains stored locally on your device under your control. You may sign out at any time from your Profile or Settings screen.
                </p>
              </div>
            )}

            <button
              type="button"
              onClick={() => setLegalModal(null)}
              className="w-full min-h-[44px] rounded-xl bg-[#00d664] hover:bg-[#00bf59] text-black font-bold text-sm cursor-pointer transition-colors"
            >
              Close
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
