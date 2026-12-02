import React, { useEffect, useState, useRef } from 'react';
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
  Phone,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import {
  AndroidSigningFingerprints,
  AuthSetupType,
  ensureAuthPersistence,
  mapPhoneAuthError,
} from '../services/authService';
import { getFirebaseDiagnosticInfo, auth } from '../firebase';
import { RecaptchaVerifier, signInWithPhoneNumber, ConfirmationResult } from 'firebase/auth';
import { PhoneRecaptchaManager } from '../utils/phoneRecaptcha';

type AuthTab = 'phone' | 'google' | 'email';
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

  const [activeTab, setActiveTab] = useState<AuthTab>('phone');
  const [mode, setMode] = useState<AuthMode>('signin');

  // Phone Auth States
  const [phoneNumber, setPhoneNumber] = useState('');
  const [otpCode, setOtpCode] = useState('');
  const [otpSent, setOtpSent] = useState(false);
  const [phoneBusy, setPhoneBusy] = useState(false);
  const [resendCountdown, setResendCountdown] = useState(0);
  const confirmationResultRef = useRef<ConfirmationResult | null>(null);
  const recaptchaManagerRef = useRef<PhoneRecaptchaManager | null>(null);
  const recaptchaContainerRef = useRef<HTMLDivElement>(null);
  const phoneSendInFlightRef = useRef(false);

  // Email / Password States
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
  const [setupType, setSetupType] = useState<AuthSetupType | null>(null);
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

  // Resend OTP countdown timer
  useEffect(() => {
    if (resendCountdown <= 0) return;
    const t = setInterval(() => {
      setResendCountdown((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => clearInterval(t);
  }, [resendCountdown]);

  const clearRecaptcha = () => {
    recaptchaManagerRef.current?.dispose();
  };

  useEffect(() => {
    recaptchaManagerRef.current = new PhoneRecaptchaManager();
    return () => {
      recaptchaManagerRef.current?.dispose();
      recaptchaManagerRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (activeTab !== 'phone') {
      clearRecaptcha();
    }
  }, [activeTab]);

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

  const handleSendOtp = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (phoneSendInFlightRef.current) return;

    setErrorMsg(null);
    setSetupType(null);
    const cleanPhone = phoneNumber.replace(/\D/g, '');
    if (cleanPhone.length !== 10) {
      setErrorMsg('Please enter a valid 10-digit Indian mobile number.');
      return;
    }

    phoneSendInFlightRef.current = true;
    setPhoneBusy(true);
    const formattedPhone = `+91${cleanPhone}`;

    try {
      await ensureAuthPersistence();

      if (!recaptchaContainerRef.current) {
        throw new Error('Verification container is not ready. Please try again.');
      }

      if (!recaptchaManagerRef.current) {
        recaptchaManagerRef.current = new PhoneRecaptchaManager();
      }

      let rejectRecaptchaError: ((err: Error) => void) | null = null;
      const recaptchaAbortPromise = new Promise<never>((_resolve, reject) => {
        rejectRecaptchaError = reject;
      });
      const recaptchaTimeoutId = window.setTimeout(() => {
        rejectRecaptchaError?.(new Error('Verification timed out. Please tap Send OTP again.'));
      }, 45000);

      const verifier = recaptchaManagerRef.current.createFreshVerifier(
        auth,
        recaptchaContainerRef.current,
        RecaptchaVerifier,
        {
          onError: () => {
            rejectRecaptchaError?.(
              Object.assign(new Error('reCAPTCHA verification failed. Please tap Send OTP again.'), {
                code: 'auth/captcha-check-failed',
              })
            );
          },
        }
      );

      let confirmation: ConfirmationResult;
      try {
        confirmation = await Promise.race([
          signInWithPhoneNumber(auth, formattedPhone, verifier),
          recaptchaAbortPromise,
        ]);
      } finally {
        window.clearTimeout(recaptchaTimeoutId);
      }

      confirmationResultRef.current = confirmation;
      setOtpCode('');
      setOtpSent(true);
      setResendCountdown(60);
    } catch (err: any) {
      clearRecaptcha();
      const mapped = mapPhoneAuthError(err);
      console.warn('[Firebase Phone Auth Send Error]', {
        projectId: staticDiag.projectId,
        runtimeOrigin: staticDiag.runtimeOrigin,
        code: mapped.code,
        rawMessage: mapped.rawMessage,
        setupType: mapped.setupType || null,
      });
      setErrorMsg(mapped.message || 'Could not send OTP. Please try again.');
      if (mapped.setupType) {
        setSetupType(mapped.setupType);
      }
    } finally {
      phoneSendInFlightRef.current = false;
      setPhoneBusy(false);
    }
  };

  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (phoneBusy) return;

    setErrorMsg(null);
    setSetupType(null);
    const trimmedOtp = otpCode.trim();
    if (trimmedOtp.length !== 6) {
      setErrorMsg('Please enter the 6-digit OTP code.');
      return;
    }

    if (!confirmationResultRef.current) {
      clearRecaptcha();
      setOtpSent(false);
      setErrorMsg('OTP session expired. Please request a new OTP.');
      return;
    }

    setPhoneBusy(true);
    try {
      await ensureAuthPersistence();
      await confirmationResultRef.current.confirm(trimmedOtp);
      confirmationResultRef.current = null;
      clearRecaptcha();
      navigate(returnTo, { replace: true });
    } catch (err: any) {
      const mapped = mapPhoneAuthError(err);
      console.warn('[Firebase Phone Auth Verify Error]', {
        projectId: staticDiag.projectId,
        code: mapped.code,
        rawMessage: mapped.rawMessage,
      });
      if (mapped.codeExpired) {
        setOtpSent(false);
        confirmationResultRef.current = null;
        clearRecaptcha();
      }
      setErrorMsg(mapped.message || 'Verification failed. Please try again.');
      if (mapped.setupType) {
        setSetupType(mapped.setupType);
      }
    } finally {
      setPhoneBusy(false);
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

  const anyBusy = googleBusy || emailBusy || resetBusy || phoneBusy;

  return (
    <div className="relative min-h-[100dvh] w-full bg-black text-white flex flex-col justify-between overflow-x-hidden select-none">
      {/* Recaptcha container for Phone Auth */}
      <div id="recaptcha-container" ref={recaptchaContainerRef} />

      {/* Atmospheric Cinematic Backdrop */}
      <div aria-hidden="true" className="pointer-events-none fixed inset-0 overflow-hidden">
        <div className="absolute -top-40 left-1/2 -translate-x-1/2 w-[560px] h-[420px] rounded-full bg-red-600/10 blur-[130px]" />
        <div className="absolute -bottom-44 left-1/2 -translate-x-1/2 w-[520px] h-[360px] rounded-full bg-purple-600/10 blur-[140px]" />
      </div>

      <main className="relative z-10 flex-1 flex items-center justify-center px-4 py-8 pt-[max(2rem,env(safe-area-inset-top))] pb-[max(2rem,env(safe-area-inset-bottom))]">
        <div className="w-full max-w-[420px] space-y-6">
          {/* Brand Heading */}
          <div className="flex flex-col items-center text-center space-y-3">
            <h1 className="text-3xl font-black tracking-widest text-[#E50914] uppercase">
              MOVIE BOX
            </h1>
            <div className="space-y-1">
              <h2 className="text-xl sm:text-2xl font-bold tracking-tight text-white">
                {mode === 'forgot'
                  ? 'Reset Password'
                  : mode === 'reset_sent'
                    ? 'Check Your Email'
                    : 'Ready to watch?'}
              </h2>
              <p className="text-xs sm:text-sm text-neutral-400 leading-relaxed">
                {mode === 'forgot'
                  ? 'Enter your account email to receive a password reset link.'
                  : mode === 'reset_sent'
                    ? 'Password reset instructions have been sent.'
                    : 'Choose your preferred sign-in method to start streaming movies & series.'}
              </p>
            </div>
          </div>

          {/* Auth Card */}
          <section className="bg-neutral-900/95 border border-white/10 rounded-3xl p-5 sm:p-6 shadow-2xl space-y-5 backdrop-blur-xl">
            {/* Auth Method Tabs */}
            {mode === 'signin' && (
              <div className="grid grid-cols-3 gap-1.5 p-1 bg-black/60 border border-white/10 rounded-xl">
                <button
                  type="button"
                  onClick={() => {
                    setActiveTab('phone');
                    setErrorMsg(null);
                  }}
                  className={`py-2 px-2 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                    activeTab === 'phone'
                      ? 'bg-[#E50914] text-white shadow'
                      : 'text-neutral-400 hover:text-white'
                  }`}
                >
                  Phone
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setActiveTab('google');
                    setErrorMsg(null);
                  }}
                  className={`py-2 px-2 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                    activeTab === 'google'
                      ? 'bg-[#E50914] text-white shadow'
                      : 'text-neutral-400 hover:text-white'
                  }`}
                >
                  Google
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setActiveTab('email');
                    setErrorMsg(null);
                  }}
                  className={`py-2 px-2 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                    activeTab === 'email'
                      ? 'bg-[#E50914] text-white shadow'
                      : 'text-neutral-400 hover:text-white'
                  }`}
                >
                  Email
                </button>
              </div>
            )}

            {errorMsg && (
              <div
                role="alert"
                className="rounded-2xl bg-red-500/10 border border-red-500/30 p-3.5 space-y-2.5 text-left"
              >
                <div className="flex items-start gap-2.5">
                  <AlertCircle size={17} className="text-red-400 flex-shrink-0 mt-0.5" />
                  <p className="text-xs text-red-200 leading-relaxed font-medium">{errorMsg}</p>
                </div>

                {setupType === 'unauthorized-domain' && currentHost && (
                  <div className="bg-black/50 border border-white/10 rounded-xl p-2.5 space-y-2">
                    <p className="text-[11px] text-neutral-300 leading-relaxed">
                      Add this domain to Firebase Console &rarr; Authentication &rarr; Settings &rarr; Authorized domains for project{' '}
                      <code className="text-amber-300 font-semibold">{staticDiag.projectId}</code>:
                    </p>
                    <div className="flex items-center justify-between gap-2 bg-[#0b0d12] border border-white/10 rounded-lg px-2.5 py-1.5">
                      <code className="text-[11px] text-amber-300 truncate">{currentHost}</code>
                      <button
                        type="button"
                        onClick={() => handleCopyValue('domain', currentHost)}
                        className="px-2 py-1 rounded bg-white/10 hover:bg-white/15 text-[11px] text-white font-medium flex items-center gap-1 flex-shrink-0 cursor-pointer"
                      >
                        {copiedText === 'domain' ? (
                          <Check size={12} className="text-emerald-400" />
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
                          <Check size={12} className="text-emerald-400" />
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
                      <code className="text-amber-300 font-semibold">{staticDiag.projectId}</code>, verify the sign-in provider under{' '}
                      <span className="text-white font-semibold">
                        Firebase Console &rarr; Authentication &rarr; Sign-in method
                      </span>
                      .
                    </p>
                  </div>
                )}

                {setupType === 'sms-region-policy' && (
                  <div className="bg-black/50 border border-white/10 rounded-xl p-2.5">
                    <p className="text-[11px] text-neutral-300 leading-relaxed">
                      Phone sign-in is enabled on{' '}
                      <code className="text-amber-300 font-semibold">{staticDiag.projectId}</code>, but SMS delivery for India (+91) is restricted. Open{' '}
                      <span className="text-white font-semibold">
                        Firebase Console &rarr; Authentication &rarr; Settings &rarr; SMS region policy
                      </span>{' '}
                      and allow India (+91).
                    </p>
                  </div>
                )}

                {(setupType === 'sms-quota' || setupType === 'billing-not-enabled') && (
                  <div className="bg-black/50 border border-white/10 rounded-xl p-2.5">
                    <p className="text-[11px] text-neutral-300 leading-relaxed">
                      {setupType === 'sms-quota'
                        ? `Daily SMS verification quota has been reached on Firebase project ${staticDiag.projectId}. Wait for daily quota reset or use a whitelisted test number.`
                        : `Live SMS dispatch requires Blaze SMS billing/quota configuration on Firebase project ${staticDiag.projectId}.`}
                    </p>
                  </div>
                )}
              </div>
            )}

            {/* PHONE NUMBER LOGIN TAB */}
            {activeTab === 'phone' && mode === 'signin' && (
              <div className="space-y-4">
                {!otpSent ? (
                  <form onSubmit={handleSendOtp} className="space-y-4">
                    <div>
                      <label className="block text-xs font-medium text-neutral-300 mb-1.5">
                        Mobile Number
                      </label>
                      <div className="flex items-center gap-2">
                        <div className="h-12 px-3 bg-black/80 border border-white/15 rounded-xl flex items-center justify-center text-sm font-bold text-white flex-shrink-0">
                          🇮🇳 +91
                        </div>
                        <div className="relative flex-1">
                          <Phone
                            size={16}
                            className="absolute left-3.5 top-1/2 -translate-y-1/2 text-neutral-400 pointer-events-none"
                          />
                          <input
                            type="tel"
                            maxLength={10}
                            value={phoneNumber}
                            onChange={(e) => setPhoneNumber(e.target.value.replace(/\D/g, ''))}
                            placeholder="Enter 10-digit number"
                            disabled={phoneBusy}
                            autoFocus
                            className="w-full h-12 bg-black/80 border border-white/15 focus:border-[#E50914] rounded-xl pl-10 pr-4 text-sm text-white placeholder-neutral-500 focus:outline-none transition-colors"
                          />
                        </div>
                      </div>
                    </div>

                    <button
                      type="submit"
                      disabled={phoneBusy || phoneNumber.length < 10}
                      className="w-full min-h-[48px] py-3 rounded-xl bg-[#E50914] hover:bg-[#b80710] active:scale-[0.99] disabled:opacity-50 text-white font-bold text-sm flex items-center justify-center gap-2 shadow-lg shadow-red-600/30 transition-all cursor-pointer uppercase tracking-wider"
                    >
                      {phoneBusy ? (
                        <>
                          <span className="w-4 h-4 rounded-full border-2 border-white/30 border-t-white animate-spin" />
                          <span>Sending OTP...</span>
                        </>
                      ) : (
                        <>
                          <span>Send OTP</span>
                          <ArrowRight size={17} />
                        </>
                      )}
                    </button>
                  </form>
                ) : (
                  <form onSubmit={handleVerifyOtp} className="space-y-4">
                    <div className="text-center space-y-1">
                      <p className="text-xs text-neutral-300">
                        Enter 6-digit OTP sent to <strong className="text-white">+91 {phoneNumber}</strong>
                      </p>
                      <button
                        type="button"
                        disabled={phoneBusy}
                        onClick={() => {
                          setOtpSent(false);
                          setOtpCode('');
                          setErrorMsg(null);
                          confirmationResultRef.current = null;
                          clearRecaptcha();
                        }}
                        className="text-[11px] text-[#E50914] hover:underline disabled:opacity-50 cursor-pointer"
                      >
                        Change number
                      </button>
                    </div>

                    <div>
                      <input
                        type="text"
                        inputMode="numeric"
                        autoComplete="one-time-code"
                        maxLength={6}
                        value={otpCode}
                        onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, ''))}
                        placeholder="• • • • • •"
                        disabled={phoneBusy}
                        autoFocus
                        className="w-full h-14 bg-black/80 border border-white/20 focus:border-[#E50914] rounded-xl text-center text-2xl font-mono tracking-widest text-white placeholder-neutral-600 focus:outline-none transition-colors"
                      />
                    </div>

                    <button
                      type="submit"
                      disabled={phoneBusy || otpCode.trim().length !== 6}
                      className="w-full min-h-[48px] py-3 rounded-xl bg-[#E50914] hover:bg-[#b80710] active:scale-[0.99] disabled:opacity-50 text-white font-bold text-sm flex items-center justify-center gap-2 shadow-lg shadow-red-600/30 transition-all cursor-pointer uppercase tracking-wider"
                    >
                      {phoneBusy ? (
                        <>
                          <span className="w-4 h-4 rounded-full border-2 border-white/30 border-t-white animate-spin" />
                          <span>Verifying...</span>
                        </>
                      ) : (
                        <span>Verify &amp; Sign In</span>
                      )}
                    </button>

                    <div className="flex items-center justify-between text-xs text-neutral-400 pt-1">
                      <span>Didn&apos;t receive code?</span>
                      {resendCountdown > 0 ? (
                        <span className="text-neutral-500">Resend in {resendCountdown}s</span>
                      ) : (
                        <button
                          type="button"
                          disabled={phoneBusy}
                          onClick={handleSendOtp}
                          className="text-[#E50914] hover:underline disabled:opacity-50 font-semibold cursor-pointer"
                        >
                          Resend OTP
                        </button>
                      )}
                    </div>
                  </form>
                )}
              </div>
            )}

            {/* GOOGLE LOGIN TAB */}
            {activeTab === 'google' && mode === 'signin' && (
              <div className="space-y-4 py-2">
                <p className="text-xs text-neutral-300 text-center leading-relaxed">
                  Sign in instantly using your Google account to sync your watchlist and viewing preferences.
                </p>
                <button
                  type="button"
                  onClick={handleGoogleContinue}
                  disabled={googleBusy}
                  className="w-full min-h-[48px] px-4 py-3 rounded-xl bg-white hover:bg-neutral-100 active:scale-[0.99] disabled:opacity-60 text-neutral-950 font-bold text-sm flex items-center justify-center gap-3 shadow-lg transition-all cursor-pointer"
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
              </div>
            )}

            {/* EMAIL LOGIN / SIGNUP / FORGOT TAB */}
            {(activeTab === 'email' || mode === 'signup' || mode === 'forgot' || mode === 'reset_sent') && (
              <div className="space-y-4">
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

                    <form onSubmit={handleResetSubmit} className="space-y-4" noValidate>
                      <div>
                        <label className="block text-xs font-medium text-neutral-300 mb-1.5">
                          Account Email Address
                        </label>
                        <div className="relative">
                          <Mail size={17} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-neutral-400 pointer-events-none" />
                          <input
                            type="email"
                            autoComplete="email"
                            autoFocus
                            value={email}
                            onChange={(e) => setEmail(e.target.value)}
                            placeholder="name@example.com"
                            disabled={anyBusy}
                            className="w-full h-12 bg-black/80 border border-white/15 focus:border-[#E50914] rounded-xl pl-10 pr-4 text-sm text-white placeholder-neutral-500 focus:outline-none transition-colors"
                          />
                        </div>
                      </div>

                      <button
                        type="submit"
                        disabled={anyBusy}
                        className="w-full min-h-[48px] py-3 rounded-xl bg-[#E50914] hover:bg-[#b80710] text-white font-bold text-sm flex items-center justify-center gap-2 cursor-pointer uppercase tracking-wider shadow-lg shadow-red-600/30"
                      >
                        {resetBusy ? 'Sending Reset Link...' : 'Send Reset Link'}
                      </button>
                    </form>
                  </div>
                )}

                {mode === 'reset_sent' && (
                  <div className="space-y-4 text-center py-2">
                    <div className="w-14 h-14 mx-auto rounded-2xl bg-emerald-500/15 border border-emerald-500/35 flex items-center justify-center text-emerald-400">
                      <CheckCircle2 size={28} />
                    </div>
                    <div className="space-y-1.5">
                      <h3 className="text-base font-bold text-white">Password Reset Email Sent</h3>
                      <p className="text-xs text-neutral-300">
                        Check your inbox at <span className="text-white font-semibold">{resetEmailSentTo}</span>.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => switchMode('signin')}
                      className="w-full min-h-[44px] py-2.5 rounded-xl bg-[#E50914] text-white font-bold text-xs cursor-pointer uppercase tracking-wider"
                    >
                      Return to Sign In
                    </button>
                  </div>
                )}

                {(mode === 'signin' || mode === 'signup') && activeTab === 'email' && (
                  <>
                    <div className="grid grid-cols-2 gap-1.5 p-1 bg-black/60 border border-white/10 rounded-xl mb-3">
                      <button
                        type="button"
                        onClick={() => switchMode('signin')}
                        className={`py-2 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                          mode === 'signin' ? 'bg-[#1c212c] text-white border border-white/10' : 'text-neutral-400 hover:text-white'
                        }`}
                      >
                        Sign In
                      </button>
                      <button
                        type="button"
                        onClick={() => switchMode('signup')}
                        className={`py-2 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                          mode === 'signup' ? 'bg-[#1c212c] text-white border border-white/10' : 'text-neutral-400 hover:text-white'
                        }`}
                      >
                        Create Account
                      </button>
                    </div>

                    <form onSubmit={handleEmailSubmit} className="space-y-3.5" noValidate>
                      {mode === 'signup' && (
                        <div>
                          <label className="block text-xs font-medium text-neutral-300 mb-1.5">Full Name</label>
                          <div className="relative">
                            <UserIcon size={17} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-neutral-400 pointer-events-none" />
                            <input
                              type="text"
                              autoComplete="name"
                              value={fullName}
                              onChange={(e) => setFullName(e.target.value)}
                              placeholder="Enter your name"
                              disabled={anyBusy}
                              className="w-full h-12 bg-black/80 border border-white/15 focus:border-[#E50914] rounded-xl pl-10 pr-4 text-sm text-white placeholder-neutral-500 focus:outline-none transition-colors"
                            />
                          </div>
                        </div>
                      )}

                      <div>
                        <label className="block text-xs font-medium text-neutral-300 mb-1.5">Email Address</label>
                        <div className="relative">
                          <Mail size={17} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-neutral-400 pointer-events-none" />
                          <input
                            type="email"
                            autoComplete="email"
                            value={email}
                            onChange={(e) => setEmail(e.target.value)}
                            placeholder="name@example.com"
                            disabled={anyBusy}
                            className="w-full h-12 bg-black/80 border border-white/15 focus:border-[#E50914] rounded-xl pl-10 pr-4 text-sm text-white placeholder-neutral-500 focus:outline-none transition-colors"
                          />
                        </div>
                      </div>

                      <div>
                        <div className="flex items-center justify-between mb-1.5">
                          <label className="block text-xs font-medium text-neutral-300">Password</label>
                          {mode === 'signin' && (
                            <button
                              type="button"
                              onClick={() => switchMode('forgot')}
                              disabled={anyBusy}
                              className="text-xs font-medium text-[#E50914] hover:underline cursor-pointer"
                            >
                              Forgot password?
                            </button>
                          )}
                        </div>
                        <div className="relative">
                          <Lock size={17} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-neutral-400 pointer-events-none" />
                          <input
                            type={showPassword ? 'text' : 'password'}
                            autoComplete={mode === 'signin' ? 'current-password' : 'new-password'}
                            value={password}
                            onChange={(e) => setPassword(e.target.value)}
                            placeholder="Enter password"
                            disabled={anyBusy}
                            className="w-full h-12 bg-black/80 border border-white/15 focus:border-[#E50914] rounded-xl pl-10 pr-12 text-sm text-white placeholder-neutral-500 focus:outline-none transition-colors"
                          />
                          <button
                            type="button"
                            onClick={() => setShowPassword((prev) => !prev)}
                            className="absolute right-3 top-1/2 -translate-y-1/2 text-neutral-400 hover:text-white"
                          >
                            {showPassword ? <EyeOff size={17} /> : <Eye size={17} />}
                          </button>
                        </div>
                      </div>

                      {mode === 'signup' && (
                        <div>
                          <label className="block text-xs font-medium text-neutral-300 mb-1.5">Confirm Password</label>
                          <div className="relative">
                            <KeyRound size={17} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-neutral-400 pointer-events-none" />
                            <input
                              type={showConfirmPassword ? 'text' : 'password'}
                              autoComplete="new-password"
                              value={confirmPassword}
                              onChange={(e) => setConfirmPassword(e.target.value)}
                              placeholder="Confirm password"
                              disabled={anyBusy}
                              className="w-full h-12 bg-black/80 border border-white/15 focus:border-[#E50914] rounded-xl pl-10 pr-12 text-sm text-white placeholder-neutral-500 focus:outline-none transition-colors"
                            />
                            <button
                              type="button"
                              onClick={() => setShowConfirmPassword((prev) => !prev)}
                              className="absolute right-3 top-1/2 -translate-y-1/2 text-neutral-400 hover:text-white"
                            >
                              {showConfirmPassword ? <EyeOff size={17} /> : <Eye size={17} />}
                            </button>
                          </div>
                        </div>
                      )}

                      <button
                        type="submit"
                        disabled={emailBusy}
                        className="w-full min-h-[48px] py-3 rounded-xl bg-[#E50914] hover:bg-[#b80710] text-white font-bold text-sm flex items-center justify-center gap-2 cursor-pointer uppercase tracking-wider shadow-lg shadow-red-600/30"
                      >
                        {emailBusy ? (
                          <>
                            <span className="w-4 h-4 rounded-full border-2 border-white/30 border-t-white animate-spin" />
                            <span>{mode === 'signin' ? 'Signing In...' : 'Creating Account...'}</span>
                          </>
                        ) : (
                          <span>{mode === 'signin' ? 'Sign In' : 'Create Account'}</span>
                        )}
                      </button>
                    </form>
                  </>
                )}
              </div>
            )}
            {/* Quick Create Account link visible across all tabs */}
            {mode === 'signin' && activeTab !== 'email' && (
              <div className="pt-2 border-t border-white/10 text-center">
                <p className="text-xs text-neutral-400">
                  New to MOVIE BOX?{' '}
                  <button
                    type="button"
                    onClick={() => {
                      setActiveTab('email');
                      switchMode('signup');
                    }}
                    className="text-[#E50914] hover:underline font-bold cursor-pointer"
                  >
                    Create Account
                  </button>
                </p>
              </div>
            )}
          </section>

          {/* Footer Terms */}
          <p className="text-center text-xs text-neutral-500 leading-relaxed px-2">
            By continuing, you agree to MOVIE BOX{' '}
            <button
              type="button"
              onClick={() => setLegalModal('terms')}
              className="text-neutral-300 underline underline-offset-2 hover:text-white cursor-pointer"
            >
              Terms &amp; Conditions
            </button>{' '}
            and{' '}
            <button
              type="button"
              onClick={() => setLegalModal('privacy')}
              className="text-neutral-300 underline underline-offset-2 hover:text-white cursor-pointer"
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
            className="w-full max-w-md bg-neutral-900 border border-white/15 rounded-t-3xl sm:rounded-3xl p-5 sm:p-6 text-white shadow-2xl space-y-4 max-h-[82dvh] overflow-y-auto pb-[max(1.25rem,env(safe-area-inset-bottom))]"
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
                className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-full bg-white/10 hover:bg-white/15 text-neutral-300 hover:text-white cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>

            {legalModal === 'terms' ? (
              <div className="space-y-3 text-xs sm:text-sm text-neutral-300 leading-relaxed">
                <p>
                  Welcome to <strong className="text-white">MOVIE BOX</strong>. By creating an account or signing in, you agree to use the service strictly for personal, non-commercial entertainment.
                </p>
                <p>
                  You are responsible for maintaining the security of your login credentials and any activity associated with your account.
                </p>
              </div>
            ) : (
              <div className="space-y-3 text-xs sm:text-sm text-neutral-300 leading-relaxed">
                <p>
                  <strong className="text-white">MOVIE BOX</strong> uses Firebase Authentication to verify your identity securely via Phone OTP, Google Sign-In, or Email &amp; Password.
                </p>
                <p>
                  We store only your essential account details along with your Watchlist, Likes, and App Preferences.
                </p>
              </div>
            )}

            <button
              type="button"
              onClick={() => setLegalModal(null)}
              className="w-full min-h-[44px] rounded-xl bg-[#E50914] hover:bg-[#b80710] text-white font-bold text-sm cursor-pointer transition-colors"
            >
              Close
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
