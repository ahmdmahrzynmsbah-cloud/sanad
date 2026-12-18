import React, { useState } from 'react';
import {
  UserCheck,
  UserPlus,
  Clock,
  AlertCircle,
  ShieldAlert,
  CheckCircle2,
  Lock,
  ArrowLeft,
  RefreshCw,
  Phone,
  User as UserIcon,
  KeyRound,
  Eye,
  EyeOff,
  HelpCircle,
  Scale,
  ShieldCheck,
  BookOpen,
  Building2,
  FileCheck2,
  ArrowRight,
  Sparkles,
  Server,
  Mail,
  Send
} from 'lucide-react';
import { User, SystemBranding } from '../types';
import { safeFetchJson } from '../utils/safeApi';
import { normalizeAuthIdentifier } from '../utils/authUtils';
import {
  directLoginUser,
  directRegisterUser,
} from '../services/clientFirestore';

interface AuthModalProps {
  onLoginSuccess: (user: User) => void;
  onGoToAdminLogin?: () => void;
  initialMode?: 'login' | 'register';
  onBackToHome?: () => void;
  branding?: SystemBranding;
}

export const AuthModal: React.FC<AuthModalProps> = ({
  onLoginSuccess,
  onGoToAdminLogin,
  initialMode = 'login',
  onBackToHome,
  branding,
}) => {
  const [mode, setMode] = useState<'login' | 'register' | 'forgot'>(initialMode);

  React.useEffect(() => {
    if (initialMode) {
      setMode(initialMode);
    }
  }, [initialMode]);

  // Common fields
  const [username, setUsername] = useState('');
  const [requestedRole, setRequestedRole] = useState<'beneficiary' | 'user' | 'supervisor'>('beneficiary');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  // Register specific fields
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [regPrefix, setRegPrefix] = useState('');

  // Forgot password specific fields (3-step email OTP flow)
  const [forgotStep, setForgotStep] = useState<'email' | 'code' | 'new-password'>('email');
  const [resetEmail, setResetEmail] = useState('');
  const [resetOtpCode, setResetOtpCode] = useState('');
  const [resetToken, setResetToken] = useState('');
  const [resendCooldown, setResendCooldown] = useState(0);
  const [resetNewPassword, setResetNewPassword] = useState('');
  const [resetConfirmPassword, setResetConfirmPassword] = useState('');
  const [showResetNewPass, setShowResetNewPass] = useState(false);
  const [showResetConfirmPass, setShowResetConfirmPass] = useState(false);

  // UI status states
  const [error, setError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [pendingStatusUser, setPendingStatusUser] = useState<{ username: string } | null>(null);
  const [rejectedUser, setRejectedUser] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  React.useEffect(() => {
    if (resendCooldown <= 0) return;
    const timer = setInterval(() => {
      setResendCooldown((prev) => (prev > 1 ? prev - 1 : 0));
    }, 1000);
    return () => clearInterval(timer);
  }, [resendCooldown]);

  const setCleanError = (rawMsg: string | null) => {
    if (!rawMsg) {
      setError(null);
      return;
    }
    const msg = String(rawMsg);
    if (
      msg.includes('Quota') ||
      msg.includes('quota') ||
      msg.includes('RESOURCE_EXHAUSTED') ||
      msg.includes('Free daily read units') ||
      msg.includes('firestore.googleapis.com') ||
      msg.includes('resource-exhausted')
    ) {
      setError('تعذر استكمال المزامنة السحابية مؤقتاً، يرجى إعادة المحاولة.');
      return;
    }
    setError(msg);
  };

  const resetStates = () => {
    setCleanError(null);
    setSuccessMessage(null);
    setPendingStatusUser(null);
    setRejectedUser(null);
  };

  const resetForgotFlow = (prefillEmail = '') => {
    setForgotStep('email');
    setResetEmail(prefillEmail);
    setResetOtpCode('');
    setResetToken('');
    setResetNewPassword('');
    setResetConfirmPassword('');
    setShowResetNewPass(false);
    setShowResetConfirmPass(false);
    setResendCooldown(0);
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    resetStates();

    const { cleanUsername, raw } = normalizeAuthIdentifier(username);
    const pass = password.trim();

    if (!cleanUsername && !raw) {
      setCleanError('يرجى إدخال اسم المستخدم أو رقم الجوال، وكلمة المرور.');
      return;
    }

    if (!pass) {
      setCleanError('يرجى إدخال كلمة المرور.');
      return;
    }

    const targetIdentifier = cleanUsername || raw;

    setLoading(true);
    try {
      let isFallbackNeeded = false;
      let serverErrorMsg = '';

      try {
        let res: Response | null = null;
        try {
          res = await fetch('/api/auth/login', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            credentials: 'include',
            body: JSON.stringify({ username: targetIdentifier, password: pass }),
          });
        } catch (netErr) {
          // Retry once after a brief pause for high latency mobile connections
          await new Promise((r) => setTimeout(r, 600));
          res = await fetch('/api/auth/login', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            credentials: 'include',
            body: JSON.stringify({ username: targetIdentifier, password: pass }),
          });
        }

        if (res) {
          const parsed = await safeFetchJson<any>(res);
          if (parsed.ok && parsed.data?.user) {
            try {
              localStorage.setItem('pal_tax_user', JSON.stringify(parsed.data.user));
            } catch {}
            onLoginSuccess(parsed.data.user);
            return;
          }

          // Business logic rejection from server (e.g. wrong credentials or pending/frozen)
          if (res.status === 401) {
            setCleanError(parsed.error || 'بيانات الدخول أو كلمة المرور غير صحيحة');
            return;
          }

          if (res.status === 403 && parsed.data) {
            if (parsed.data.status === 'pending') {
              setPendingStatusUser({ username: parsed.data.username || targetIdentifier });
            } else if (parsed.data.status === 'rejected') {
              setRejectedUser(parsed.data.username || targetIdentifier);
            } else {
              setCleanError(parsed.error || parsed.data.error || 'الحساب غير متاح حالياً');
            }
            return;
          }

          // Status is 500, HTML error page, or serverless invocation failure
          isFallbackNeeded = true;
          serverErrorMsg = parsed.error || `خطأ في الخادم (${res.status})`;
        } else {
          isFallbackNeeded = true;
        }
      } catch (fetchErr: any) {
        console.warn('[Auth] API /api/auth/login fetch error, falling back to direct cloud Firestore:', fetchErr);
        isFallbackNeeded = true;
      }

      if (isFallbackNeeded) {
        console.log('[Auth] Attempting direct Cloud Firestore login fallback...');
        const direct = await directLoginUser(targetIdentifier, pass);
        if (direct.ok && direct.user) {
          try {
            localStorage.setItem('pal_tax_user', JSON.stringify(direct.user));
          } catch {}
          onLoginSuccess(direct.user);
          return;
        }

        if (direct.status === 'pending') {
          setPendingStatusUser({ username: direct.user?.username || targetIdentifier });
          return;
        }

        if (direct.status === 'rejected') {
          setRejectedUser(direct.user?.username || targetIdentifier);
          return;
        }

        if (direct.status === 'frozen') {
          setCleanError(direct.error || 'تم تجميد حسابك لانتهاء الفترة التجريبية المحددة.');
          return;
        }

        setCleanError(direct.error || serverErrorMsg || 'بيانات الدخول أو كلمة المرور غير صحيحة.');
      }
    } catch (err: any) {
      console.error('Login error:', err);
      setCleanError(err?.message || 'تعذر تسجيل الدخول، يرجى التحقق من الاتصال بالإنترنت.');
    } finally {
      setLoading(false);
    }
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    resetStates();

    let rawEmail = regPrefix
      .trim()
      .toLowerCase()
      .replace(/[\u200B-\u200D\uFEFF\u200E\u200F\u202A-\u202E\u00A0]/g, '');

    // If typed without '@', automatically append '@gmail.com' for Google account registration
    let targetUsername = rawEmail;
    if (targetUsername && !targetUsername.includes('@')) {
      targetUsername = `${targetUsername}@gmail.com`;
    }

    const cleanPhone = phone.replace(/[\u200B-\u200D\uFEFF\u200E\u200F\u202A-\u202E\u00A0]/g, '').trim();
    const cleanFullName = fullName.replace(/[\u200B-\u200D\uFEFF\u200E\u200F\u202A-\u202E\u00A0]/g, '').trim();

    if (!cleanFullName) {
      setCleanError('يرجى إدخال الاسم الكامل الثلاثي أو الرباعي.');
      return;
    }

    if (!cleanPhone) {
      setCleanError('يرجى إدخال رقم الجوال.');
      return;
    }

    if (!targetUsername || targetUsername.length < 5 || !targetUsername.includes('@')) {
      setCleanError('يرجى إدخال بريد إلكتروني صحيح لحساب Google الخاص بك (مثال: user@gmail.com).');
      return;
    }

    if (!password || password.length < 4) {
      setCleanError('يجب ألا تقل كلمة المرور عن 4 خانات.');
      return;
    }

    setLoading(true);
    try {
      let isFallbackNeeded = false;
      let serverErrorMsg = '';

      try {
        const res = await fetch('/api/auth/register', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'include',
          body: JSON.stringify({
            fullName: cleanFullName,
            phone: cleanPhone,
            username: targetUsername,
            email: targetUsername,
            password,
            role: requestedRole,
          }),
        });

        const parsed = await safeFetchJson<any>(res);
        if (parsed.ok && (res.status === 200 || res.status === 201)) {
          const data = parsed.data;
          if (data?.isAutoApproved) {
            setSuccessMessage(
              'تم إنشاء الحساب واعتماده تلقائياً بنجاح! تم حفظ وتأكيد بياناتك، يمكنك الآن تسجيل الدخول مباشرة.'
            );
            setUsername(targetUsername);
            setPassword('');
            setTimeout(() => {
              setMode('login');
            }, 1600);
          } else {
            setSuccessMessage(
              'تم تقديم طلب التسجيل بنجاح! حسابك حالياً في حالة "قيد المراجعة الإدارية".'
            );
            setPendingStatusUser({ username: targetUsername });
            setPassword('');
          }
          return;
        }

        // Explicit validation error (400)
        if (res.status === 400) {
          setCleanError(parsed.error || 'البيانات المدخلة غير صحيحة أو مستخدمة مسبقاً.');
          return;
        }

        // Status is 500, HTML error page, or serverless invocation failure
        isFallbackNeeded = true;
        serverErrorMsg = parsed.error || `خطأ في الخادم (${res.status})`;
      } catch (fetchErr: any) {
        console.warn('[Auth] API /api/auth/register fetch error, falling back to direct cloud Firestore:', fetchErr);
        isFallbackNeeded = true;
      }

      if (isFallbackNeeded) {
        console.log('[Auth] Attempting direct Cloud Firestore registration fallback...');
        const direct = await directRegisterUser({
          fullName: cleanFullName,
          phone: cleanPhone,
          username: targetUsername,
          password,
          role: requestedRole,
        });

        if (direct.ok) {
          setSuccessMessage(
            direct.message || 'تم إنشاء الحساب بنجاح في قاعدة البيانات السحابية! يمكنك الآن تسجيل الدخول مباشرة.'
          );
          setUsername(targetUsername);
          setPassword('');
          setTimeout(() => {
            setMode('login');
          }, 1600);
          return;
        }

        setCleanError(direct.error || serverErrorMsg || 'تعذر إنشاء الحساب، يرجى المحاولة مرة أخرى.');
      }
    } catch (err: any) {
      console.error('Register error:', err);
      setCleanError(err?.message || 'تعذر الاتصال بالخادم أثناء التسجيل.');
    } finally {
      setLoading(false);
    }
  };

  const handleSendResetCode = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    resetStates();

    const cleanEmail = resetEmail
      .replace(/[\u200B-\u200D\uFEFF\u200E\u200F\u202A-\u202E\u00A0]/g, '')
      .trim()
      .toLowerCase();

    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setCleanError('يرجى إدخال بريدك الإلكتروني المسجل بشكل صحيح (مثال: name@gmail.com).');
      return;
    }

    setLoading(true);
    try {
      const res = await fetch('/api/auth/forgot-password/send-code', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ email: cleanEmail }),
      });

      const parsed = await safeFetchJson<any>(res);
      if (parsed.ok && res.ok) {
        setResetEmail(cleanEmail);
        setResetOtpCode('');
        setForgotStep('code');
        setResendCooldown(60);
        setSuccessMessage(
          parsed.data?.message || `تم إرسال رمز التحقق المكون من 6 أرقام إلى ${cleanEmail}`
        );
        return;
      }

      if (res.status === 429 && parsed.data?.retryAfterSeconds) {
        setResendCooldown(Number(parsed.data.retryAfterSeconds) || 60);
      }
      setCleanError(parsed.error || 'تعذر إرسال رمز التحقق إلى البريد الإلكتروني.');
    } catch (err: any) {
      console.error('Send OTP error:', err);
      setCleanError('تعذر الاتصال بالخادم لإرسال رمز التحقق.');
    } finally {
      setLoading(false);
    }
  };

  const handleVerifyResetCode = async (e: React.FormEvent) => {
    e.preventDefault();
    resetStates();

    const arabicDigits = ['٠', '١', '٢', '٣', '٤', '٥', '٦', '٧', '٨', '٩'];
    const cleanCode = resetOtpCode
      .replace(/[٠-٩]/g, (d) => String(arabicDigits.indexOf(d)))
      .replace(/\D/g, '')
      .trim();

    if (cleanCode.length !== 6) {
      setCleanError('يرجى إدخال رمز التحقق المكون من 6 أرقام.');
      return;
    }

    setLoading(true);
    try {
      const res = await fetch('/api/auth/forgot-password/verify-code', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          email: resetEmail,
          code: cleanCode,
        }),
      });

      const parsed = await safeFetchJson<any>(res);
      if (parsed.ok && res.ok && parsed.data?.resetToken) {
        setResetToken(parsed.data.resetToken);
        setResetOtpCode('');
        setForgotStep('new-password');
        setSuccessMessage('تم التحقق من الرمز بنجاح! أدخل كلمة المرور الجديدة الآن.');
        return;
      }

      setCleanError(parsed.error || 'رمز التحقق غير صحيح أو منتهي الصلاحية.');
    } catch (err: any) {
      console.error('Verify OTP error:', err);
      setCleanError('تعذر الاتصال بالخادم للتحقق من الرمز.');
    } finally {
      setLoading(false);
    }
  };

  const handleCompletePasswordReset = async (e: React.FormEvent) => {
    e.preventDefault();
    resetStates();

    if (!resetNewPassword || resetNewPassword.length < 4) {
      setCleanError('يجب ألا تقل كلمة المرور الجديدة عن 4 خانات.');
      return;
    }

    if (resetNewPassword !== resetConfirmPassword) {
      setCleanError('كلمتا المرور غير متطابقتين، يرجى التأكد.');
      return;
    }

    setLoading(true);
    try {
      const res = await fetch('/api/auth/forgot-password/complete-reset', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          email: resetEmail,
          resetToken,
          newPassword: resetNewPassword,
        }),
      });

      const parsed = await safeFetchJson<any>(res);
      if (parsed.ok && res.ok) {
        const verifiedEmail = resetEmail;
        resetForgotFlow();
        setUsername(verifiedEmail);
        setPassword('');
        setMode('login');
        setSuccessMessage(
          parsed.data?.message || 'تم تغيير كلمة المرور بنجاح! يمكنك الآن تسجيل الدخول بكلمة المرور الجديدة.'
        );
        return;
      }

      setCleanError(parsed.error || 'تعذر حفظ كلمة المرور الجديدة، يرجى إعادة المحاولة.');
    } catch (err: any) {
      console.error('Complete reset password error:', err);
      setCleanError('تعذر الاتصال بالخادم.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="w-full max-w-5xl mx-auto my-1 sm:my-2 px-2.5 sm:px-6">
      {/* Split-Screen Enterprise Government Card */}
      <div className="bg-white rounded-2xl shadow-xl shadow-slate-900/5 border border-slate-200/90 overflow-hidden grid grid-cols-1 lg:grid-cols-12 min-h-[520px]">
        
        {/* RIGHT SIDE: Deep Olive Executive Brand Banner (LG: 5 cols) */}
        <div className="lg:col-span-5 bg-gradient-to-br from-[#0b1f1a] via-[#0f2a24] to-[#081814] text-white p-3.5 sm:p-7 lg:p-9 flex flex-col justify-between relative overflow-hidden border-b lg:border-b-0 lg:border-l border-[#1a3f36]">
          {/* Subtle Ambient Glows & Grid Pattern */}
          <div className="absolute -top-24 -right-24 w-72 h-72 bg-emerald-500/10 rounded-full blur-3xl pointer-events-none"></div>
          <div className="absolute -bottom-24 -left-24 w-72 h-72 bg-[#d4af37]/10 rounded-full blur-3xl pointer-events-none"></div>
          
          {/* Top Brand Block */}
          <div className="relative z-10">
            <div className="flex items-center gap-2.5 sm:gap-3 mb-2 sm:mb-6">
              <div className="w-9 h-9 sm:w-12 sm:h-12 rounded-xl bg-white/10 backdrop-blur-md border border-white/15 flex items-center justify-center shadow-lg text-[#d4af37] shrink-0">
                <Scale className="w-4 h-4 sm:w-6 sm:h-6" />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <span className="text-xs sm:text-base font-bold tracking-tight text-white">{branding?.authPortalHeaderTop || 'دولة فلسطين'}</span>
                  <span className="text-[9px] sm:text-[10px] font-semibold bg-emerald-500/20 text-emerald-300 px-2 py-0.5 rounded-full border border-emerald-500/30">
                    رسمي
                  </span>
                </div>
                <p className="text-[10px] sm:text-xs text-slate-300 font-light mt-0.5">
                  {branding?.authPortalHeaderBottom || 'وزارة المالية • الإدارة العامة للجمارك وضريبة الدخل'}
                </p>
              </div>
            </div>

            <div className="space-y-1 sm:space-y-3 mt-2 sm:mt-8">
              <h2 className="text-base sm:text-2xl lg:text-3xl font-bold tracking-tight text-white leading-snug">
                {(() => {
                  const rawTitle = branding?.authPortalTitle || 'بوابة المستفيدين\nوالاستعلام الجمركي والضريبي';
                  const parts = rawTitle.split('\n');
                  return (
                    <>
                      {parts[0]}
                      {parts.length > 1 && (
                        <>
                          <br className="hidden sm:inline" />
                          <span className="text-[#a7d9c0] mr-1 sm:mr-0">{parts.slice(1).join('\n')}</span>
                        </>
                      )}
                    </>
                  );
                })()}
              </h2>
              <p className="hidden sm:block text-xs sm:text-sm text-slate-300/90 leading-relaxed font-normal">
                {branding?.authPortalDescription || 'منظومة وطنية ذكية توفر فتاوى وحسابات مخصصة استناداً إلى قرارات بقانون واللوائح التنفيذية النافذة في فلسطين.'}
              </p>
            </div>

            {/* Value Points Pill Highlights (Visible on desktop/tablet) */}
            <div className="hidden lg:block mt-5 sm:mt-8 space-y-2.5 sm:space-y-3 pt-4 sm:pt-6 border-t border-white/10">
              <div className="flex items-center gap-2.5 sm:gap-3 text-xs text-slate-200">
                <div className="w-6 h-6 sm:w-7 sm:h-7 rounded-lg bg-emerald-500/15 border border-emerald-500/25 flex items-center justify-center text-emerald-400 shrink-0">
                  <BookOpen className="w-3 sm:w-3.5 h-3 sm:h-3.5" />
                </div>
                <span>{branding?.authPortalFeature1 || 'تشريعات محيّنة ومفهرسة بنصوص المواد الرسمية'}</span>
              </div>
              <div className="flex items-center gap-2.5 sm:gap-3 text-xs text-slate-200">
                <div className="w-6 h-6 sm:w-7 sm:h-7 rounded-lg bg-emerald-500/15 border border-emerald-500/25 flex items-center justify-center text-emerald-400 shrink-0">
                  <ShieldCheck className="w-3 sm:w-3.5 h-3 sm:h-3.5" />
                </div>
                <span>{branding?.authPortalFeature2 || 'تدقيق واعتماد أمني ورقابي للحسابات المصرح لها'}</span>
              </div>
              <div className="flex items-center gap-2.5 sm:gap-3 text-xs text-slate-200">
                <div className="w-6 h-6 sm:w-7 sm:h-7 rounded-lg bg-emerald-500/15 border border-emerald-500/25 flex items-center justify-center text-emerald-400 shrink-0">
                  <Server className="w-3 sm:w-3.5 h-3 sm:h-3.5" />
                </div>
                <span>{branding?.authPortalFeature3 || 'حفظ وتزامن سحابي فوري عبر Cloud Firestore'}</span>
              </div>
            </div>
          </div>

          {/* Bottom Security Assurance (Visible on desktop) */}
          <div className="hidden lg:flex mt-5 sm:mt-8 pt-4 sm:pt-6 border-t border-white/10 relative z-10 items-center justify-between text-[11px] text-slate-400">
            <span className="flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse"></span>
              اتصال مشفر ومؤمّن
            </span>
            <span>بوابة المكلّفين والمراجعين</span>
          </div>
        </div>

        {/* LEFT SIDE: Clean Modern Auth Card (LG: 7 cols) */}
        <div className="lg:col-span-7 bg-white p-4 sm:p-7 lg:p-9 flex flex-col justify-between">
          <div>
            {/* Header with Segmented Control Tab Switcher */}
            {mode !== 'forgot' ? (
              <div className="mb-6">
                <div className="flex items-center justify-between mb-4">
                  <div>
                    <h3 className="text-xl font-bold text-slate-900 tracking-tight">
                      {mode === 'login' ? 'تسجيل الدخول للنظام' : 'تقديم طلب حساب جديد'}
                    </h3>
                    <p className="text-xs text-slate-500 mt-1">
                      {mode === 'login'
                        ? 'أدخل بيانات اعتمادك المعتمدة للمتابعة إلى المساعد الذكي'
                        : 'سجل بياناتك لإرسالها للتدقيق والموافقة من الإدارة'}
                    </p>
                  </div>
                  {onBackToHome && (
                    <button
                      type="button"
                      onClick={onBackToHome}
                      className="px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold rounded-xl flex items-center gap-1.5 transition-colors cursor-pointer"
                    >
                      <ArrowRight className="w-3.5 h-3.5" />
                      <span>الرئيسية</span>
                    </button>
                  )}
                </div>

                {/* Modern Pill / Segmented Control */}
                <div className="p-1 bg-slate-100 rounded-xl flex items-center gap-1 border border-slate-200/80">
                  <button
                    id="auth-tab-login"
                    type="button"
                    onClick={() => {
                      setMode('login');
                      resetStates();
                    }}
                    className={`flex-1 py-2 text-xs sm:text-sm font-bold rounded-lg flex items-center justify-center gap-2 transition-all duration-200 ${
                      mode === 'login'
                        ? 'bg-white text-[#0f2a24] shadow-xs border border-slate-200/70'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <UserCheck className="w-4 h-4" />
                    تسجيل الدخول
                  </button>
                  <button
                    id="auth-tab-register"
                    type="button"
                    onClick={() => {
                      setMode('register');
                      resetStates();
                    }}
                    className={`flex-1 py-2 text-xs sm:text-sm font-bold rounded-lg flex items-center justify-center gap-2 transition-all duration-200 ${
                      mode === 'register'
                        ? 'bg-white text-[#0f2a24] shadow-xs border border-slate-200/70'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <UserPlus className="w-4 h-4" />
                    إنشاء حساب جديد
                  </button>
                </div>
              </div>
            ) : (
              /* Forgot password header */
              <div className="mb-5 pb-4 border-b border-slate-100">
                <div className="flex items-center justify-between mb-3">
                  <div>
                    <h3 className="text-xl font-bold text-slate-900 tracking-tight flex items-center gap-2">
                      <KeyRound className="w-5 h-5 text-[#b08d24]" />
                      استعادة وتعيين كلمة المرور
                    </h3>
                    <p className="text-xs text-slate-500 mt-1">
                      {forgotStep === 'email' && 'أدخل بريدك الإلكتروني لإرسال رمز التحقق السري'}
                      {forgotStep === 'code' && 'أدخل رمز التحقق المكون من 6 أرقام المرسل لبريدك'}
                      {forgotStep === 'new-password' && 'أدخل كلمة المرور الجديدة لتحديث حسابك'}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setMode('login');
                      resetStates();
                      resetForgotFlow();
                    }}
                    className="text-xs text-slate-600 hover:text-[#0f2a24] font-bold flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200/80 transition-colors cursor-pointer"
                  >
                    العودة
                    <ArrowLeft className="w-3.5 h-3.5" />
                  </button>
                </div>

                {/* 3-Step Indicator */}
                <div className="grid grid-cols-3 gap-2 pt-1">
                  <div
                    className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold text-center border transition-colors ${
                      forgotStep === 'email'
                        ? 'bg-[#0f2a24] text-white border-[#0f2a24]'
                        : 'bg-emerald-50 text-emerald-800 border-emerald-200'
                    }`}
                  >
                    1. البريد الإلكتروني
                  </div>
                  <div
                    className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold text-center border transition-colors ${
                      forgotStep === 'code'
                        ? 'bg-[#0f2a24] text-white border-[#0f2a24]'
                        : forgotStep === 'new-password'
                        ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                        : 'bg-slate-50 text-slate-400 border-slate-200'
                    }`}
                  >
                    2. رمز التحقق
                  </div>
                  <div
                    className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold text-center border transition-colors ${
                      forgotStep === 'new-password'
                        ? 'bg-[#0f2a24] text-white border-[#0f2a24]'
                        : 'bg-slate-50 text-slate-400 border-slate-200'
                    }`}
                  >
                    3. كلمة المرور الجديدة
                  </div>
                </div>
              </div>
            )}

            {/* Context Notices & Status Messages */}
            {mode === 'register' && (
              <div className="bg-emerald-50/80 border border-emerald-200/80 rounded-xl p-3.5 text-xs text-emerald-900 mb-5 flex items-start gap-3">
                <div className="w-6 h-6 rounded-md bg-emerald-100 text-emerald-700 flex items-center justify-center shrink-0 mt-0.5">
                  <Clock className="w-3.5 h-3.5" />
                </div>
                <div>
                  <p className="font-bold text-emerald-950">إشعار نظام التدقيق المعتمد:</p>
                  <p className="text-[11px] text-emerald-800 leading-relaxed mt-0.5">
                    تدخل جميع الحسابات المسجلة فورياً في حالة <strong>"قيد المراجعة"</strong>، ويتم تفعيل الوصول بعد مصادقة المسؤول عبر لوحة التحكم.
                  </p>
                </div>
              </div>
            )}

            {/* Pending Status Alert */}
            {pendingStatusUser && (
              <div className="bg-amber-50 border border-amber-200 rounded-xl p-4 mb-5 text-center">
                <div className="w-10 h-10 rounded-full bg-amber-100 text-amber-800 flex items-center justify-center mx-auto mb-2.5">
                  <Clock className="w-5 h-5 animate-pulse" />
                </div>
                <h3 className="text-sm font-bold text-amber-950">الحساب قيد المراجعة والاعتماد</h3>
                <p className="text-xs text-amber-800 mt-1 leading-relaxed max-w-md mx-auto">
                  عزيزي <strong>{pendingStatusUser.username}</strong>، طلبك محفوظ في قاعدة البيانات السحابية وهو الآن بانتظار اعتماد المشرف المعتمد.
                </p>
                <div className="mt-3 pt-3 border-t border-amber-200/70 flex justify-center">
                  <button
                    id="auth-refresh-status-btn"
                    type="button"
                    onClick={handleLogin}
                    className="text-xs font-bold text-amber-900 hover:text-amber-950 flex items-center gap-1.5 py-1.5 px-3.5 bg-white rounded-lg border border-amber-300 shadow-2xs hover:bg-amber-50 transition-colors"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    إعادة فحص حالة الاعتماد الآن
                  </button>
                </div>
              </div>
            )}

            {/* Rejected Status Alert */}
            {rejectedUser && (
              <div className="bg-red-50 border border-red-200 rounded-xl p-4 mb-5 text-center">
                <div className="w-10 h-10 rounded-full bg-red-100 text-red-700 flex items-center justify-center mx-auto mb-2">
                  <ShieldAlert className="w-5 h-5" />
                </div>
                <h3 className="text-sm font-bold text-red-950">تم رفض طلب الاعتماد</h3>
                <p className="text-xs text-red-700 mt-1 leading-relaxed">
                  عذراً <strong>{rejectedUser}</strong>، تم رفض طلب الحساب من قِبل إدارة النظام. يرجى التواصل مع الجهة المختصة.
                </p>
              </div>
            )}

            {/* Error Message */}
            {error && (
              <div className="bg-red-50/90 border border-red-200 text-red-700 px-4 py-3 rounded-xl text-xs flex items-center gap-2.5 mb-4">
                <AlertCircle className="w-4 h-4 shrink-0 text-red-500" />
                <span className="font-medium">{error}</span>
              </div>
            )}

            {/* Success Message */}
            {successMessage && !pendingStatusUser && (
              <div className="bg-emerald-50/90 border border-emerald-200 text-emerald-800 px-4 py-3 rounded-xl text-xs flex items-center gap-2.5 mb-4">
                <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600" />
                <span className="font-medium">{successMessage}</span>
              </div>
            )}

            {/* ================= MODE 1: LOGIN FORM ================= */}
            {mode === 'login' && (
              <form onSubmit={handleLogin} className="space-y-4">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1.5">
                    اسم المستخدم أو رقم الجوال
                  </label>
                  <div className="relative">
                    <input
                      id="auth-username-input"
                      type="text"
                      value={username}
                      onChange={(e) => setUsername(e.target.value)}
                      placeholder="أدخل اسم المستخدم أو رقم الجوال..."
                      className="w-full pl-3.5 pr-10 py-3 bg-slate-50/70 hover:bg-slate-50 border border-slate-200 rounded-xl text-sm text-slate-900 placeholder:text-slate-400 focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0f2a24]/20 focus:border-[#0f2a24] transition-all"
                      required
                    />
                    <UserIcon className="w-4 h-4 text-slate-400 absolute right-3.5 top-3.5 pointer-events-none" />
                  </div>
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label className="block text-xs font-bold text-slate-700">
                      كلمة المرور
                    </label>
                    <button
                      type="button"
                      onClick={() => {
                        setMode('forgot');
                        resetStates();
                        resetForgotFlow(username.includes('@') ? username.trim().toLowerCase() : '');
                      }}
                      className="text-[11px] text-[#0f2a24] hover:text-emerald-800 font-bold hover:underline transition-colors cursor-pointer"
                    >
                      نسيت كلمة المرور؟
                    </button>
                  </div>
                  <div className="relative">
                    <input
                      id="auth-password-input"
                      type={showPassword ? 'text' : 'password'}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="أدخل كلمة المرور..."
                      className="w-full pl-10 pr-10 py-3 bg-slate-50/70 hover:bg-slate-50 border border-slate-200 rounded-xl text-sm text-slate-900 placeholder:text-slate-400 focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0f2a24]/20 focus:border-[#0f2a24] transition-all"
                      required
                    />
                    <Lock className="w-4 h-4 text-slate-400 absolute right-3.5 top-3.5 pointer-events-none" />
                    <button
                      type="button"
                      onClick={() => setShowPassword(!showPassword)}
                      className="absolute left-3.5 top-3.5 text-slate-400 hover:text-slate-600 transition-colors"
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                <button
                  id="auth-submit-btn"
                  type="submit"
                  disabled={loading}
                  className="w-full py-3 px-5 bg-[#0f2a24] hover:bg-[#153a32] active:bg-[#0b1f1a] text-white text-sm font-bold rounded-xl shadow-md shadow-[#0f2a24]/10 transition-all duration-150 flex items-center justify-center gap-2 disabled:opacity-50 mt-3"
                >
                  {loading ? (
                    <>
                      <span className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin"></span>
                      <span>جارِ التحقق من الاعتماد...</span>
                    </>
                  ) : (
                    <>
                      <UserCheck className="w-4 h-4" />
                      <span>تسجيل الدخول للمنظومة</span>
                    </>
                  )}
                </button>
              </form>
            )}

            {/* ================= MODE 2: REGISTER FORM ================= */}
            {mode === 'register' && (
              <form onSubmit={handleRegister} className="space-y-3.5">
                {/* Account Type (Role) */}
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-2">
                    نوع الحساب <span className="text-red-500">*</span>
                  </label>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 p-2 bg-slate-50/80 rounded-xl border border-slate-200">
                    {/* 1. مستفيد (باحث / مخلص) */}
                    <label
                      id="account-type-beneficiary"
                      className={`flex items-center gap-2 p-2.5 rounded-lg border cursor-pointer transition-all ${
                        requestedRole === 'beneficiary'
                          ? 'bg-emerald-50 border-emerald-500 text-emerald-950 font-bold shadow-2xs'
                          : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-100/70'
                      }`}
                    >
                      <input 
                        type="radio" 
                        name="accountTypeRadio"
                        className="text-emerald-600 focus:ring-emerald-500 shrink-0"
                        checked={requestedRole === 'beneficiary'} 
                        onChange={() => {
                          setRequestedRole('beneficiary');
                          setUsername('');
                        }} 
                      />
                      <span className="text-xs font-semibold leading-tight">مستفيد (باحث / مخلص)</span>
                    </label>

                    {/* 2. مستخدم (محاسب او مدقق او صاحب عمل) */}
                    <label
                      id="account-type-user"
                      className={`flex items-center gap-2 p-2.5 rounded-lg border cursor-pointer transition-all ${
                        requestedRole === 'user'
                          ? 'bg-emerald-50 border-emerald-500 text-emerald-950 font-bold shadow-2xs'
                          : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-100/70'
                      }`}
                    >
                      <input 
                        type="radio" 
                        name="accountTypeRadio"
                        className="text-emerald-600 focus:ring-emerald-500 shrink-0"
                        checked={requestedRole === 'user'} 
                        onChange={() => {
                          setRequestedRole('user');
                          setUsername('');
                        }} 
                      />
                      <span className="text-xs font-semibold leading-tight">مستخدم (محاسب أو مدقق أو صاحب عمل)</span>
                    </label>

                    {/* 3. مشرف */}
                    <label
                      id="account-type-supervisor"
                      className={`flex items-center gap-2 p-2.5 rounded-lg border cursor-pointer transition-all ${
                        requestedRole === 'supervisor'
                          ? 'bg-emerald-50 border-emerald-500 text-emerald-950 font-bold shadow-2xs'
                          : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-100/70'
                      }`}
                    >
                      <input 
                        type="radio" 
                        name="accountTypeRadio"
                        className="text-emerald-600 focus:ring-emerald-500 shrink-0"
                        checked={requestedRole === 'supervisor'} 
                        onChange={() => {
                          setRequestedRole('supervisor');
                          if (!regPrefix || regPrefix.includes('@')) {
                            setRegPrefix(`sup_${Math.random().toString(36).substr(2, 4)}@sanadtax.com`);
                          }
                        }} 
                      />
                      <span className="text-xs font-semibold leading-tight">مشرف</span>
                    </label>
                  </div>
                </div>

                {/* Full Name */}
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    الاسم الكامل (الثلاثي أو الرباعي) <span className="text-red-500">*</span>
                  </label>
                  <div className="relative">
                    <input
                      id="register-fullname-input"
                      type="text"
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      placeholder="مثال: أحمد عبد الله خليل"
                      className="w-full pl-3.5 pr-10 py-2.5 bg-slate-50/70 hover:bg-slate-50 border border-slate-200 rounded-xl text-sm text-slate-900 placeholder:text-slate-400 focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0f2a24]/20 focus:border-[#0f2a24] transition-all"
                      required
                    />
                    <UserIcon className="w-4 h-4 text-slate-400 absolute right-3.5 top-3 pointer-events-none" />
                  </div>
                </div>

                {/* Mobile Phone */}
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    رقم الجوال <span className="text-red-500">*</span>
                  </label>
                  <div className="relative">
                    <input
                      id="register-phone-input"
                      type="tel"
                      dir="ltr"
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      placeholder="0599000000 أو 0569000000"
                      className="w-full pl-3.5 pr-10 py-2.5 bg-slate-50/70 hover:bg-slate-50 border border-slate-200 rounded-xl text-sm text-slate-900 placeholder:text-slate-400 focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0f2a24]/20 focus:border-[#0f2a24] transition-all text-right"
                      required
                    />
                    <Phone className="w-4 h-4 text-slate-400 absolute right-3.5 top-3 pointer-events-none" />
                  </div>
                </div>

                {/* Username & Password in Grid on sm */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">
                      حساب Google / البريد الإلكتروني <span className="text-red-500">*</span>
                    </label>
                    <div className="relative flex items-center bg-slate-50/70 hover:bg-slate-50 border border-slate-200 rounded-xl focus-within:bg-white focus-within:ring-2 focus-within:ring-[#0f2a24]/20 focus-within:border-[#0f2a24] transition-all overflow-hidden" dir="ltr">
                      <div className="pl-3 pr-1 text-slate-400 shrink-0 flex items-center">
                        <svg className="w-4 h-4" viewBox="0 0 24 24">
                          <path
                            fill="#EA4335"
                            d="M12 5c1.6 0 3 .6 4.1 1.6l3.1-3.1C17.3 1.7 14.8 1 12 1 7.5 1 3.7 3.6 1.9 7.3l3.7 2.9C6.5 7.1 9 5 12 5z"
                          />
                          <path
                            fill="#4285F4"
                            d="M23.5 12.3c0-.8-.1-1.7-.2-2.3H12v4.6h6.5c-.3 1.5-1.1 2.8-2.4 3.7l3.7 2.9c2.2-2 3.7-5 3.7-8.9z"
                          />
                          <path
                            fill="#FBBC05"
                            d="M5.6 14.8c-.2-.7-.4-1.5-.4-2.3s.2-1.6.4-2.3L1.9 7.3C.7 9.7 0 10.8 0 12s.7 2.3 1.9 4.7l3.7-2.9z"
                          />
                          <path
                            fill="#34A853"
                            d="M12 23c3.2 0 6-1.1 8-3l-3.7-2.9c-1.1.7-2.5 1.2-4.3 1.2-3 0-5.5-2.1-6.4-5.2L1.9 16C3.7 19.7 7.5 23 12 23z"
                          />
                        </svg>
                      </div>
                      <input
                        id="register-username-input"
                        type="email"
                        dir="ltr"
                        value={regPrefix}
                        onChange={(e) => {
                          setRegPrefix(e.target.value);
                        }}
                        placeholder="your_email@gmail.com"
                        className="flex-1 min-w-0 py-2.5 px-2 bg-transparent text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none text-left font-mono"
                        required
                      />
                    </div>
                    <p className="text-[10.5px] text-slate-500 mt-1 font-medium text-right">
                      ادخل حساب جوجل الخاص بك (مثال: <strong className="text-[#0f2a24] font-mono" dir="ltr">{regPrefix.trim() ? (regPrefix.includes('@') ? regPrefix.trim() : regPrefix.trim() + '@gmail.com') : 'user@gmail.com'}</strong>)
                    </p>
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">
                      كلمة المرور <span className="text-red-500">*</span>
                    </label>
                    <div className="relative">
                      <input
                        id="register-password-input"
                        type={showPassword ? 'text' : 'password'}
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder="••••••••"
                        className="w-full pl-9 pr-9 py-2.5 bg-slate-50/70 hover:bg-slate-50 border border-slate-200 rounded-xl text-sm text-slate-900 placeholder:text-slate-400 focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0f2a24]/20 focus:border-[#0f2a24] transition-all"
                        required
                      />
                      <Lock className="w-4 h-4 text-slate-400 absolute right-3 top-3 pointer-events-none" />
                      <button
                        type="button"
                        onClick={() => setShowPassword(!showPassword)}
                        className="absolute left-3 top-3 text-slate-400 hover:text-slate-600 transition-colors"
                      >
                        {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>
                </div>

                <button
                  id="register-submit-btn"
                  type="submit"
                  disabled={loading}
                  className="w-full py-3 px-5 bg-[#0f2a24] hover:bg-[#153a32] active:bg-[#0b1f1a] text-white text-sm font-bold rounded-xl shadow-md shadow-[#0f2a24]/10 transition-all duration-150 flex items-center justify-center gap-2 disabled:opacity-50 mt-3"
                >
                  {loading ? (
                    <>
                      <span className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin"></span>
                      <span>جارِ إرسال طلب الحساب للسحابة...</span>
                    </>
                  ) : (
                    <>
                      <UserPlus className="w-4 h-4" />
                      <span>إرسال طلب الحساب للاعتماد</span>
                    </>
                  )}
                </button>
              </form>
            )}

            {/* ================= MODE 3: FORGOT PASSWORD 3-STEP EMAIL OTP FLOW ================= */}
            {mode === 'forgot' && (
              <div className="space-y-4">
                {forgotStep === 'email' && (
                  <form onSubmit={handleSendResetCode} className="space-y-4">
                    <div className="bg-amber-50/70 border border-amber-200/80 rounded-xl p-3.5 text-xs text-amber-900 leading-relaxed">
                      أدخل البريد الإلكتروني المسجل بحسابك، وسنقوم بإرسال رمز تحقق مكون من 6 أرقام إليه فوراً لإعادة تعيين كلمة المرور.
                    </div>

                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1.5">
                        البريد الإلكتروني المسجل <span className="text-red-500">*</span>
                      </label>
                      <div className="relative">
                        <input
                          id="reset-email-input"
                          type="email"
                          dir="ltr"
                          value={resetEmail}
                          onChange={(e) => setResetEmail(e.target.value)}
                          placeholder="name@gmail.com"
                          className="w-full pl-3.5 pr-10 py-3 bg-slate-50/70 border border-slate-200 rounded-xl text-sm text-slate-900 font-mono text-left focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0f2a24]/20 focus:border-[#0f2a24] transition-all"
                          required
                        />
                        <Mail className="w-4 h-4 text-slate-400 absolute right-3.5 top-3.5 pointer-events-none" />
                      </div>
                    </div>

                    <div className="flex items-center gap-2 pt-1">
                      <button
                        id="reset-send-code-btn"
                        type="submit"
                        disabled={loading}
                        className="flex-1 py-3 px-4 bg-[#0f2a24] hover:bg-[#153a32] text-white text-xs sm:text-sm font-bold rounded-xl shadow-xs transition-colors flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer"
                      >
                        {loading ? (
                          <>
                            <span className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin"></span>
                            <span>جارِ إرسال الرمز...</span>
                          </>
                        ) : (
                          <>
                            <Send className="w-4 h-4 text-emerald-400" />
                            <span>إرسال رمز التحقق إلى البريد</span>
                          </>
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setMode('login');
                          resetStates();
                          resetForgotFlow();
                        }}
                        className="px-4 py-3 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold rounded-xl transition-colors cursor-pointer"
                      >
                        إلغاء
                      </button>
                    </div>
                  </form>
                )}

                {forgotStep === 'code' && (
                  <form onSubmit={handleVerifyResetCode} className="space-y-4">
                    <div className="bg-emerald-50/80 border border-emerald-200 rounded-xl p-3.5 text-xs text-emerald-900 leading-relaxed">
                      تم إرسال رمز التحقق إلى البريد الإلكتروني:
                      <div dir="ltr" className="font-mono font-bold text-[#0f2a24] mt-1 text-left">
                        {resetEmail}
                      </div>
                      <span className="block text-[11px] text-emerald-700 mt-1">
                        تحقق من صندوق الوارد أو الرسائل غير المرغوب فيها (Spam)، ثم أدخل الرمز المكون من 6 أرقام.
                      </span>
                    </div>

                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1.5">
                        رمز التحقق المكون من 6 أرقام <span className="text-red-500">*</span>
                      </label>
                      <div className="relative">
                        <input
                          id="reset-otp-code-input"
                          type="text"
                          inputMode="numeric"
                          dir="ltr"
                          maxLength={6}
                          value={resetOtpCode}
                          onChange={(e) => setResetOtpCode(e.target.value)}
                          placeholder="000000"
                          className="w-full py-3 px-4 bg-slate-50/70 border border-slate-200 rounded-xl text-xl font-mono font-bold tracking-[0.5em] text-center text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0f2a24]/20 focus:border-[#0f2a24] transition-all"
                          required
                        />
                      </div>
                    </div>

                    <div className="flex items-center justify-between text-xs">
                      <button
                        type="button"
                        disabled={resendCooldown > 0 || loading}
                        onClick={() => handleSendResetCode()}
                        className="font-bold text-[#0f2a24] hover:underline disabled:text-slate-400 disabled:no-underline cursor-pointer"
                      >
                        {resendCooldown > 0
                          ? `إعادة إرسال الرمز بعد ${resendCooldown} ثانية`
                          : 'إعادة إرسال الرمز'}
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setForgotStep('email');
                          resetStates();
                        }}
                        className="text-slate-600 hover:text-slate-900 font-semibold cursor-pointer"
                      >
                        تغيير البريد الإلكتروني
                      </button>
                    </div>

                    <button
                      id="reset-verify-code-btn"
                      type="submit"
                      disabled={loading}
                      className="w-full py-3 px-4 bg-[#0f2a24] hover:bg-[#153a32] text-white text-xs sm:text-sm font-bold rounded-xl shadow-xs transition-colors flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer"
                    >
                      {loading ? (
                        <>
                          <span className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin"></span>
                          <span>جارِ التحقق من الرمز...</span>
                        </>
                      ) : (
                        <>
                          <ShieldCheck className="w-4 h-4 text-emerald-400" />
                          <span>تحقق من الرمز</span>
                        </>
                      )}
                    </button>
                  </form>
                )}

                {forgotStep === 'new-password' && (
                  <form onSubmit={handleCompletePasswordReset} className="space-y-4">
                    <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-3.5 text-xs text-emerald-900 flex items-center gap-2">
                      <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                      <span>تم التحقق من البريد الإلكتروني بنجاح. أدخل الآن كلمة المرور الجديدة لحسابك.</span>
                    </div>

                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1.5">
                        كلمة المرور الجديدة <span className="text-red-500">*</span>
                      </label>
                      <div className="relative">
                        <input
                          id="reset-new-password-input"
                          type={showResetNewPass ? 'text' : 'password'}
                          value={resetNewPassword}
                          onChange={(e) => setResetNewPassword(e.target.value)}
                          placeholder="أدخل كلمة المرور الجديدة (4 خانات+)..."
                          className="w-full pl-10 pr-10 py-3 bg-slate-50/70 border border-slate-200 rounded-xl text-sm text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0f2a24]/20 focus:border-[#0f2a24] transition-all"
                          required
                        />
                        <Lock className="w-4 h-4 text-slate-400 absolute right-3.5 top-3.5 pointer-events-none" />
                        <button
                          type="button"
                          onClick={() => setShowResetNewPass(!showResetNewPass)}
                          className="absolute left-3.5 top-3.5 text-slate-400 hover:text-slate-600"
                        >
                          {showResetNewPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                        </button>
                      </div>
                    </div>

                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1.5">
                        تأكيد كلمة المرور الجديدة <span className="text-red-500">*</span>
                      </label>
                      <div className="relative">
                        <input
                          id="reset-confirm-password-input"
                          type={showResetConfirmPass ? 'text' : 'password'}
                          value={resetConfirmPassword}
                          onChange={(e) => setResetConfirmPassword(e.target.value)}
                          placeholder="أعد إدخال كلمة المرور الجديدة..."
                          className="w-full pl-10 pr-10 py-3 bg-slate-50/70 border border-slate-200 rounded-xl text-sm text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0f2a24]/20 focus:border-[#0f2a24] transition-all"
                          required
                        />
                        <Lock className="w-4 h-4 text-slate-400 absolute right-3.5 top-3.5 pointer-events-none" />
                        <button
                          type="button"
                          onClick={() => setShowResetConfirmPass(!showResetConfirmPass)}
                          className="absolute left-3.5 top-3.5 text-slate-400 hover:text-slate-600"
                        >
                          {showResetConfirmPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                        </button>
                      </div>
                    </div>

                    <button
                      id="reset-submit-btn"
                      type="submit"
                      disabled={loading}
                      className="w-full py-3 px-4 bg-[#0f2a24] hover:bg-[#153a32] text-white text-xs sm:text-sm font-bold rounded-xl shadow-xs transition-colors flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer"
                    >
                      {loading ? (
                        <>
                          <span className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin"></span>
                          <span>جارِ حفظ كلمة المرور الجديدة...</span>
                        </>
                      ) : (
                        <>
                          <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                          <span>حفظ كلمة المرور والعودة لتسجيل الدخول</span>
                        </>
                      )}
                    </button>
                  </form>
                )}
              </div>
            )}
          </div>

          {/* Footer: Clean Security Note */}
          <div className="mt-8 pt-4 border-t border-slate-100 flex items-center justify-between text-xs text-slate-400">
            <span className="text-[11px] flex items-center gap-1.5">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500"></span>
              تسجيل دخول آمن ومحمي
            </span>
            <span className="text-[11px] font-medium text-slate-400">الجمارك والضرائب الفلسطينية</span>
          </div>
        </div>
      </div>
    </div>
  );
};
