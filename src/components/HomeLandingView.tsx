import React, { useState, useEffect } from 'react';
import {
  ShieldCheck,
  UserCheck,
  UserPlus,
  Users,
  Globe,
  Handshake,
  ArrowLeft,
  Sparkles,
  Quote,
  ExternalLink,
  MessageSquare,
  Lock,
  Building2,
  FileCheck2,
  CheckCircle2,
  Clock,
  Target,
  Eye,
  PhoneCall,
  Bot
} from 'lucide-react';
import { SystemBranding, User, SubscriptionPlan, Supervisor } from '../types';
import { SubscriptionPlansSection } from './SubscriptionPlansSection';
import { VideosSection } from './VideosSection';
import { useSync } from '../utils/sync';
import { SEED_SUPERVISORS } from '../data/seedData';

interface HomeLandingViewProps {
  branding?: SystemBranding;
  currentUser: User | null;
  subscriptionPlans?: SubscriptionPlan[];
  onNavigateToAuth: (mode: 'login' | 'register') => void;
  onNavigateToSupervisors: () => void;
  onNavigateToRelatedSites: () => void;
  onNavigateToPartners?: () => void;
  onOpenAbout?: () => void;
  onOpenContact?: () => void;
  onOpenSanadIntro?: () => void;
  onNavigateToChat: () => void;
  lawsCount: number;
}

export const HomeLandingView: React.FC<HomeLandingViewProps> = ({
  branding,
  currentUser,
  subscriptionPlans,
  onNavigateToAuth,
  onNavigateToSupervisors,
  onNavigateToRelatedSites,
  onNavigateToPartners,
  onOpenAbout,
  onOpenContact,
  onOpenSanadIntro,
  onNavigateToChat,
  lawsCount,
}) => {
  const [supervisors, setSupervisors] = useState<Supervisor[]>(() => {
    if (typeof window !== 'undefined') {
      try {
        const cached = localStorage.getItem('sanad_cached_supervisors');
        if (cached) {
          const parsed = JSON.parse(cached);
          if (Array.isArray(parsed) && parsed.length > 0) return parsed;
        }
      } catch {}
    }
    return (SEED_SUPERVISORS as unknown as Supervisor[]) || [];
  });

  const [supervisorsTitle, setSupervisorsTitle] = useState(() => {
    try {
      const saved = localStorage.getItem('supervisors_header_settings');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed.title) return parsed.title;
      }
    } catch {}
    return 'هيئة المشرفين والخبراء القانونيين';
  });

  const [supervisorsSubtitle, setSupervisorsSubtitle] = useState(() => {
    try {
      const saved = localStorage.getItem('supervisors_header_settings');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed.subtitle) return parsed.subtitle;
      }
    } catch {}
    return 'استعرض قائمة المشرفين والخبراء المعتمدين في التدقيق والمراجعة التشريعية وتخصصاتهم القانونية والضريبية.';
  });

  const [relatedSitesTitle, setRelatedSitesTitle] = useState(() => {
    try {
      const saved = localStorage.getItem('related_sites_header_settings');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed.title) return parsed.title;
      }
    } catch {}
    return 'دليل المواقع والمنصات ذات الصلة';
  });

  const [relatedSitesSubtitle, setRelatedSitesSubtitle] = useState(() => {
    try {
      const saved = localStorage.getItem('related_sites_header_settings');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed.subtitle) return parsed.subtitle;
      }
    } catch {}
    return 'روابط وبوابات رسمية تابعة لوزارة المالية، ديوان الفتوى والتشريع، والدوائر الاقتصادية والجمركية في فلسطين.';
  });

  const [partnersTitle, setPartnersTitle] = useState(() => {
    try {
      const saved = localStorage.getItem('partners_header_settings');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed.title) return parsed.title;
      }
    } catch {}
    return 'شركاؤنا والمؤسسات الشريكة';
  });

  const [partnersSubtitle, setPartnersSubtitle] = useState(() => {
    try {
      const saved = localStorage.getItem('partners_header_settings');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed.subtitle) return parsed.subtitle;
      }
    } catch {}
    return 'استعرض شبكة الهيئات والجامعات والمؤسسات والشركات الشريكة في نشر الثقافة والوعي القانوني.';
  });

  const loadSectionHeaders = async () => {
    try {
      const [supRes, sitesRes, partnersRes] = await Promise.all([
        fetch(`/api/admin/settings/supervisors-header?_t=${Date.now()}`, { cache: 'no-store' }).catch(() => null),
        fetch(`/api/admin/settings/related-sites-header?_t=${Date.now()}`, { cache: 'no-store' }).catch(() => null),
        fetch(`/api/admin/settings/partners-header?_t=${Date.now()}`, { cache: 'no-store' }).catch(() => null),
      ]);
      if (supRes?.ok) {
        const d = await supRes.json();
        if (d.title) setSupervisorsTitle(d.title);
        if (d.subtitle) setSupervisorsSubtitle(d.subtitle);
        try { localStorage.setItem('supervisors_header_settings', JSON.stringify(d)); } catch {}
      }
      if (sitesRes?.ok) {
        const d = await sitesRes.json();
        if (d.title) setRelatedSitesTitle(d.title);
        if (d.subtitle) setRelatedSitesSubtitle(d.subtitle);
        try { localStorage.setItem('related_sites_header_settings', JSON.stringify(d)); } catch {}
      }
      if (partnersRes?.ok) {
        const d = await partnersRes.json();
        if (d.title) setPartnersTitle(d.title);
        if (d.subtitle) setPartnersSubtitle(d.subtitle);
        try { localStorage.setItem('partners_header_settings', JSON.stringify(d)); } catch {}
      }
    } catch {}
  };

  useEffect(() => {
    if (!branding) return;
    const b: any = branding;
    if (b.supervisorsHeaderTitle) setSupervisorsTitle(b.supervisorsHeaderTitle);
    if (b.supervisorsHeaderSubtitle) setSupervisorsSubtitle(b.supervisorsHeaderSubtitle);
    if (b.relatedSitesHeaderTitle) setRelatedSitesTitle(b.relatedSitesHeaderTitle);
    if (b.relatedSitesHeaderSubtitle) setRelatedSitesSubtitle(b.relatedSitesHeaderSubtitle);
    if (b.partnersHeaderTitle) setPartnersTitle(b.partnersHeaderTitle);
    if (b.partnersHeaderSubtitle) setPartnersSubtitle(b.partnersHeaderSubtitle);
  }, [branding]);

  useSync(['supervisors_header', 'system_settings', 'all'], () => {
    try {
      const saved = localStorage.getItem('supervisors_header_settings');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed.title) setSupervisorsTitle(parsed.title);
        if (parsed.subtitle) setSupervisorsSubtitle(parsed.subtitle);
      }
    } catch {}
    loadSectionHeaders();
  });

  useSync(['related_sites_header', 'system_settings', 'all'], () => {
    try {
      const saved = localStorage.getItem('related_sites_header_settings');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed.title) setRelatedSitesTitle(parsed.title);
        if (parsed.subtitle) setRelatedSitesSubtitle(parsed.subtitle);
      }
    } catch {}
  });

  useSync(['partners_header', 'system_settings', 'all'], () => {
    try {
      const saved = localStorage.getItem('partners_header_settings');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed.title) setPartnersTitle(parsed.title);
        if (parsed.subtitle) setPartnersSubtitle(parsed.subtitle);
      }
    } catch {}
  });

  const loadSupervisors = async () => {
    try {
      const res = await fetch(`/api/supervisors?t=${Date.now()}`, { cache: 'no-store' });
      if (res.ok) {
        const data = await res.json();
        if (data.supervisors && Array.isArray(data.supervisors)) {
          const sorted = [...data.supervisors].sort((a: Supervisor, b: Supervisor) => (a.order || 0) - (b.order || 0));
          setSupervisors(sorted);
          try {
            localStorage.setItem('sanad_cached_supervisors', JSON.stringify(sorted));
          } catch {}
        }
      }
    } catch {}
  };

  useEffect(() => {
    loadSupervisors();
    loadSectionHeaders();
  }, []);

  useSync(['supervisors', 'all'], () => {
    loadSupervisors();
  });
  // Founder details with robust fallbacks
  const founderLabel = branding?.founderLabel || 'مؤسس ومطوّر المنظومة';
  const founderName = branding?.founderName || 'المستشار القانوني أ. محمد ناصر خليل';
  const founderTitle = branding?.founderTitle || 'مستشار السياسات الجمركية والتشريعات الضريبية';
  const founderBio =
    branding?.founderBio ||
    'خبير ومستشار قانوني وتشريعي متخصص في النظم الجمركية والضريبية الفلسطينية وقوانين تشجيع الاستثمار. أسهم في صياغة ومراجعة العديد من مشاريع القرارات بقوانين واللوائح التنفيذية ومذكرات الاستئناف لدى المحاكم الجمركية والضريبية. بادر بتأسيس وتطوير هذه المنصة الرقمية الذكية لتكون مرجعاً موثوقاً وحصناً قانونياً يُمكّن التجار والمكلفين والمستوردين والمواطنين من الإلمام بحقوقهم والتزاماتهم وحوافزهم التشريعية بوضوح وشفافية ودقة متناهية.';
  const founderPhotoUrl =
    branding?.founderPhotoUrl ||
    'https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?w=600&auto=format&fit=crop&q=80';
  const founderQuote =
    branding?.founderQuote ||
    '«الوعي بالقانون والتشريع الضريبي والجمركي هو أولى ركائز العدالة الاقتصادية وبناء دولة المؤسسات وسيادة القانون.»';
  const siteOverview =
    branding?.siteOverview ||
    'منظومة وطنية ذكية متخصصة تعتمد على الذكاء الاصطناعي المعزز بالنصوص القانونية والقرارات بقانون المعمول بها في دولة فلسطين (مثل قانون الجمارك والمكوس رقم 1 لسنة 1962م وتعديلاته، وقرار بقانون رقم 8 لسنة 2011م بشأن ضريبة الدخل وتعديلاته، وقانون ضريبة القيمة المضافة)، لتقديم إجابات قانونية واستشارات موثقة ودقيقة للمكلفين، التجار، المستوردين، والمواطنين على مدار الساعة.';

  const systemName = branding?.systemName || 'مساعد الجمارك والضرائب الفلسطيني';
  const systemSubtitle =
    branding?.systemSubtitle ||
    'دولة فلسطين • وزارة المالية • الإدارة العامة للجمارك وضريبة الدخل';

  // Chatbot Branding & Custom Logo
  const chatbotLogoUrl = branding?.chatbotLogoUrl;
  const chatbotName = branding?.chatbotName || 'المستشار القانوني والمالي سَنَد';
  const chatbotBadge = branding?.chatbotBadge || 'الذكاء الاصطناعي التشريعي 24/7';
  const showChatbotLogo = branding?.showChatbotLogoInHero !== false;
  const logoShape = branding?.chatbotLogoShape || 'horizontal';
  const logoWidth = branding?.chatbotLogoWidth || 'wide';
  const logoBgStyle = branding?.chatbotLogoBgStyle || 'light-card';
  const logoPadding = branding?.chatbotLogoPadding || 'normal';
  const [chatbotLogoError, setChatbotLogoError] = useState(false);

  useEffect(() => {
    setChatbotLogoError(false);
  }, [chatbotLogoUrl]);

  // Helper classes for dynamic logo container sizing
  const getLogoSizeClasses = () => {
    if (logoShape === 'square') {
      switch (logoWidth) {
        case 'compact': return 'w-16 h-16 sm:w-20 sm:h-20';
        case 'medium': return 'w-20 h-20 sm:w-24 sm:h-24';
        case 'extrawide': return 'w-28 h-28 sm:w-36 sm:h-36';
        case 'wide':
        default: return 'w-24 h-24 sm:w-28 sm:h-28 md:w-32 md:h-32';
      }
    }
    // Horizontal / Banner style (perfect for 'سند Tax' style logos)
    switch (logoWidth) {
      case 'compact': return 'w-36 sm:w-44 h-12 sm:h-14';
      case 'medium': return 'w-44 sm:w-56 h-14 sm:h-16 md:h-18';
      case 'extrawide': return 'w-64 sm:w-80 md:w-96 h-18 sm:h-22 md:h-26';
      case 'full': return 'w-full h-20 sm:h-24';
      case 'wide':
      default: return 'w-48 sm:w-60 md:w-72 h-16 sm:h-18 md:h-22';
    }
  };

  // Helper classes for dynamic logo background styling
  const getLogoBgClasses = () => {
    switch (logoBgStyle) {
      case 'transparent':
        return 'bg-transparent border-none shadow-none';
      case 'glass-dark':
        return 'bg-gradient-to-br from-emerald-950/90 via-[#071d15]/80 to-[#030d0a]/90 border border-emerald-500/40 shadow-xl shadow-emerald-950/60 backdrop-blur-md hover:border-emerald-400';
      case 'glow':
        return 'bg-gradient-to-br from-emerald-900/60 to-teal-950/80 border-2 border-emerald-400/80 shadow-[0_0_25px_rgba(16,185,129,0.3)] hover:shadow-[0_0_35px_rgba(16,185,129,0.5)]';
      case 'light-card':
      default:
        return 'bg-slate-50/95 hover:bg-white border-2 border-emerald-600/30 hover:border-emerald-500 shadow-xl shadow-black/30 backdrop-blur-sm';
    }
  };

  // Helper classes for padding
  const getLogoPaddingClasses = () => {
    switch (logoPadding) {
      case 'none': return 'p-0';
      case 'compact': return 'p-1 sm:p-1.5';
      case 'generous': return 'p-3 sm:p-4';
      case 'normal':
      default: return 'p-2 sm:p-2.5';
    }
  };

  return (
    <div className="w-full max-w-7xl mx-auto px-3 sm:px-6 lg:px-8 py-3 sm:py-8 space-y-6 sm:space-y-8 animate-in fade-in duration-300">
      {/* 1. HERO & FOUNDER PRESENTATION: صورة المؤسس ع الشمال واسمه ومعلومات عنه وعن الموقع وأزرار الدخول والتسجيل ع اليمين */}
      <section className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-[#0b1f1a] via-[#102d24] to-[#081814] text-white border border-[#1b4337] shadow-xl p-4 sm:p-8 lg:p-12">
        {/* Subtle Ambient Glows */}
        <div className="absolute -top-24 -right-24 w-96 h-96 bg-emerald-500/10 rounded-full blur-3xl pointer-events-none"></div>
        <div className="absolute -bottom-24 -left-24 w-96 h-96 bg-[#d4af37]/10 rounded-full blur-3xl pointer-events-none"></div>

        <div className="relative z-10 flex flex-col-reverse lg:flex-row items-center lg:items-start justify-between gap-6 sm:gap-8 lg:gap-12">
          
          {/* الجانب الأيمن: اسم المؤسس، لقبه، معلومات عنه، معلومات عن الموقع، وأزرار تسجيل الدخول وإنشاء الحساب */}
          <div className="flex-1 w-full text-right space-y-4">
            {/* National Badge & Chatbot Identity Header Row (Where User Circled in Red) */}
            <div className="flex flex-col-reverse sm:flex-row sm:items-center justify-between gap-3.5 w-full">
              {/* National Badge */}
              <div className="inline-flex flex-wrap items-center gap-1.5 sm:gap-2 px-3.5 py-1.5 rounded-full bg-white/10 border border-white/15 text-white text-xs sm:text-sm font-bold w-fit">
                <span className="w-2.5 h-2.5 rounded-full bg-emerald-400 animate-pulse"></span>
                <span>دولة فلسطين • المنظومة الرقمية الأولى</span>
                <span className="bg-emerald-600/60 text-emerald-100 px-2.5 py-0.5 rounded-full text-xs font-bold">
                  {typeof lawsCount === 'number' ? lawsCount : 0} تشريع وقانون معتمد
                </span>
              </div>

              {/* Top-Left Customizable Hero Logo Container (Exact Red Circled Area) */}
              {showChatbotLogo && (
                <div
                  id="hero-chatbot-branding-badge"
                  onClick={onOpenSanadIntro || onNavigateToChat}
                  className={`group relative ${getLogoSizeClasses()} ${getLogoBgClasses()} ${getLogoPaddingClasses()} rounded-2xl overflow-hidden transition-all duration-300 cursor-pointer shrink-0 flex items-center justify-center hover:scale-[1.03]`}
                  title="المستشار الذكي سَنَد - انقر للمحادثة والاستشارة الفورية"
                >
                  {/* Image/Icon occupying the entire container neatly */}
                  {chatbotLogoUrl && !chatbotLogoError ? (
                    <img
                      src={chatbotLogoUrl}
                      alt={chatbotName}
                      className="w-full h-full object-contain drop-shadow-sm select-none"
                      onError={() => setChatbotLogoError(true)}
                    />
                  ) : (
                    <div className="w-full h-full bg-gradient-to-br from-emerald-600/80 to-teal-800/80 rounded-xl flex items-center justify-center text-white border border-emerald-400/40">
                      <Bot className="w-8 h-8 sm:w-10 sm:h-10 text-emerald-100 drop-shadow" />
                    </div>
                  )}

                  {/* Pulsing Active Indicator in the corner */}
                  <span className="absolute top-1.5 right-1.5 flex h-2 w-2 pointer-events-none">
                    <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-500 opacity-75"></span>
                    <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-400"></span>
                  </span>
                </div>
              )}
            </div>

            {/* Founder Info */}
            <div className="w-full">
              <div className="inline-flex items-center gap-1.5 text-xs sm:text-sm font-bold text-emerald-400 mb-1">
                <Sparkles className="w-4 h-4 text-emerald-400" />
                <span>{founderLabel}</span>
              </div>
              <h1 className="text-2xl sm:text-3xl lg:text-4xl font-black text-white tracking-tight leading-tight">
                {founderName}
              </h1>
              <p className="text-xs sm:text-sm font-semibold text-emerald-300 mt-1">
                {founderTitle}
              </p>
            </div>

            {/* Founder Bio / معلومات عن المؤسس */}
            <div className="p-4 sm:p-5 rounded-2xl bg-black/25 border border-white/10 text-sm sm:text-base text-slate-200 leading-relaxed text-right font-normal">
              <p className="leading-relaxed">{founderBio}</p>
            </div>

            {/* Site Overview / معلومات عن الموقع */}
            <div className="space-y-2 pt-1">
              <div className="flex items-center gap-2 text-sm font-bold text-emerald-400">
                <Building2 className="w-4 h-4 text-emerald-400" />
                <span>عن المنظومة والموقع:</span>
              </div>
              <p className="text-sm sm:text-base text-slate-300 leading-relaxed font-normal text-right">
                {siteOverview}
              </p>
            </div>

            {/* Key Platform Highlights */}
            <div className="flex flex-wrap items-center gap-2 pt-1 text-xs sm:text-sm text-white font-medium">
              <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/10 border border-white/15">
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                <span>حسابات دقيقة بالشيكل</span>
              </span>
              <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/10 border border-white/15">
                <FileCheck2 className="w-3.5 h-3.5 text-emerald-300" />
                <span>إسناد قانوني بأرقام المواد</span>
              </span>
              <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/10 border border-white/15">
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
                <span>حماية وسرية تامة</span>
              </span>
            </div>

            {/* Status indicator if user is already logged in */}
            {currentUser && (
              <div className="inline-flex flex-wrap items-center gap-2 px-3.5 py-2 rounded-xl bg-emerald-950/70 border border-emerald-500/30 text-xs text-emerald-200 w-full sm:w-auto">
                <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse"></span>
                <span>مرحباً بك: <strong className="text-white">{currentUser.fullName || currentUser.username}</strong></span>
                <span className="text-[10px] bg-emerald-500/20 text-emerald-300 px-2 py-0.5 rounded-md font-semibold">
                  {currentUser.status === 'approved' ? 'حساب معتمد' : 'قيد التدقيق'}
                </span>
              </div>
            )}

            {/* REQUIRED BUTTONS: زرار تسجيل دخول وزرار انشاء حساب وزرار المشرفين والمواقع */}
            <div className="pt-2 space-y-3">
              {/* Primary Auth Buttons (Full width on phone, touch-friendly min 46px) */}
              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 sm:gap-4 w-full sm:w-auto">
                {/* زرار تسجيل الدخول */}
                <button
                  id="landing-hero-login-btn"
                  onClick={() => onNavigateToAuth('login')}
                  className="w-full sm:w-auto justify-center px-6 py-3.5 bg-white hover:bg-slate-100 text-slate-900 font-bold text-sm rounded-xl shadow-xs flex items-center gap-2 transition-all transform active:scale-95 cursor-pointer min-h-[46px]"
                >
                  <UserCheck className="w-4 h-4 text-emerald-800" />
                  <span>تسجيل الدخول</span>
                </button>

                {/* زرار إنشاء حساب */}
                <button
                  id="landing-hero-register-btn"
                  onClick={() => onNavigateToAuth('register')}
                  className="w-full sm:w-auto justify-center px-6 py-3.5 bg-emerald-700 hover:bg-emerald-600 text-white font-bold text-sm rounded-xl shadow-xs flex items-center gap-2 transition-all transform active:scale-95 cursor-pointer border border-emerald-500/50 min-h-[46px]"
                >
                  <UserPlus className="w-4 h-4 text-emerald-200" />
                  <span>إنشاء حساب جديد</span>
                </button>
              </div>

              {/* Secondary Navigation Buttons Grid on Mobile */}
              <div className="grid grid-cols-2 sm:flex sm:flex-wrap gap-2 sm:gap-3 w-full">
                {/* Reopen Sanad Welcome Modal */}
                {onOpenSanadIntro && (
                  <button
                    id="landing-hero-ask-sanad-modal-btn"
                    onClick={onOpenSanadIntro}
                    className="col-span-2 sm:col-span-1 justify-center px-4 py-2.5 sm:py-3 bg-emerald-800/80 hover:bg-emerald-700 text-white border border-emerald-600/50 text-xs font-bold rounded-xl flex items-center gap-2 transition-all cursor-pointer min-h-[42px] shadow-xs"
                    title="اسأل سَنَد • المستشار الذكي"
                  >
                    <Sparkles className="w-4 h-4 text-emerald-300" />
                    <span>اسأل سَنَد (المستشار الذكي)</span>
                  </button>
                )}

                {/* Navigation to Supervisors */}
                <button
                  id="landing-hero-supervisors-btn"
                  onClick={onNavigateToSupervisors}
                  className="justify-center px-3 sm:px-4 py-2.5 sm:py-3 bg-white/5 hover:bg-white/10 text-slate-200 hover:text-white border border-white/15 text-xs font-semibold rounded-xl flex items-center gap-1.5 transition-all cursor-pointer min-h-[42px]"
                >
                  <Users className="w-4 h-4 text-emerald-400" />
                  <span>هيئة المشرفين</span>
                </button>

                {/* Navigation to Related Sites */}
                <button
                  id="landing-hero-related-sites-btn"
                  onClick={onNavigateToRelatedSites}
                  className="justify-center px-3 sm:px-4 py-2.5 sm:py-3 bg-white/5 hover:bg-white/10 text-slate-200 hover:text-white border border-white/15 text-xs font-semibold rounded-xl flex items-center gap-1.5 transition-all cursor-pointer min-h-[42px]"
                >
                  <Globe className="w-4 h-4 text-emerald-400" />
                  <span>مواقع ذات صلة</span>
                </button>

                {/* Navigation to About Platform Modal */}
                {onOpenAbout && (
                  <button
                    id="landing-hero-about-btn"
                    onClick={onOpenAbout}
                    className="justify-center px-3 sm:px-4 py-2.5 sm:py-3 bg-white/5 hover:bg-white/10 text-slate-200 hover:text-white border border-white/15 hover:border-emerald-500/50 text-xs font-bold rounded-xl flex items-center gap-1.5 transition-all cursor-pointer shadow-xs min-h-[42px]"
                    title="الرؤية والرسالة"
                  >
                    <Eye className="w-4 h-4 text-emerald-400" />
                    <span>الرؤية والرسالة</span>
                  </button>
                )}

                {/* Navigation to Contact Us View */}
                {onOpenContact && (
                  <button
                    id="landing-hero-contact-btn"
                    onClick={onOpenContact}
                    className="justify-center px-3 sm:px-4 py-2.5 sm:py-3 bg-white/5 hover:bg-white/10 text-slate-200 hover:text-white border border-white/15 hover:border-emerald-500/50 text-xs font-bold rounded-xl flex items-center gap-1.5 transition-all cursor-pointer shadow-xs min-h-[42px]"
                    title="اتصل بنا وتواصل مباشر عبر واتساب"
                  >
                    <PhoneCall className="w-4 h-4 text-emerald-400" />
                    <span>اتصل بنا</span>
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* الجانب الأيسر: صورة المؤسس ع الشمال مع إطار احترافي وشارات واقتباس المؤسس */}
          <div className="w-full lg:w-80 shrink-0 flex flex-col items-center text-center space-y-3 sm:space-y-4">
            <div className="relative group w-full max-w-[220px] sm:max-w-[280px]">
              {/* Photo Frame Container */}
              <div className="relative w-full aspect-square sm:h-72 rounded-2xl overflow-hidden bg-[#091512] border border-white/20 shadow-xl">
                <img
                  src={founderPhotoUrl}
                  alt={founderName}
                  className="w-full h-full object-cover object-top transition duration-500 group-hover:scale-105"
                  onError={(e) => {
                    (e.target as HTMLImageElement).src =
                      'https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?w=600&auto=format&fit=crop&q=80';
                  }}
                />
                <div className="absolute inset-0 bg-gradient-to-t from-black/70 via-black/10 to-transparent"></div>

                {/* Bottom Overlay inside Photo */}
                <div className="absolute bottom-2.5 right-2.5 left-2.5 flex items-center justify-between text-[11px] text-white/95 bg-black/50 backdrop-blur-md px-3 py-1.5 rounded-xl border border-white/10">
                  <span className="flex items-center gap-1.5 font-bold">
                    <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
                    مؤسس المنظومة
                  </span>
                  <span className="text-emerald-400 font-bold">دولة فلسطين</span>
                </div>
              </div>
            </div>

            {/* Founder Quote Card */}
            {founderQuote && (
              <div className="w-full max-w-[260px] sm:max-w-[280px] p-3 sm:p-3.5 bg-black/40 rounded-2xl border border-white/20 relative text-right backdrop-blur-xs">
                <Quote className="w-4 sm:w-5 h-4 sm:h-5 text-emerald-400/80 absolute top-2 left-2.5 rotate-180" />
                <p className="text-xs sm:text-sm text-slate-100 font-medium italic leading-relaxed pr-1 pl-4">
                  {founderQuote}
                </p>
              </div>
            )}
          </div>

        </div>
      </section>

      {/* SUPERVISORS SHOWCASE SECTION (هيئة المشرفين والخبراء المعتمدين في الصفحة الرئيسية) */}
      {supervisors.length > 0 && (
        <section className="bg-white rounded-3xl p-6 sm:p-8 border border-slate-200 shadow-sm relative overflow-hidden text-right">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-6 border-b border-slate-100 pb-5">
            <div className="space-y-1.5 text-right">
              <div className="inline-flex items-center gap-1.5 px-3 py-1 bg-emerald-50 text-emerald-800 text-xs font-bold rounded-full border border-emerald-200">
                <Users className="w-3.5 h-3.5 text-emerald-600" />
                <span>هيئة المشرفين والخبراء المعتمدين</span>
              </div>
              <h3 className="text-xl sm:text-2xl font-black text-slate-900">
                نخبة من المستشارين والخبراء القانونيين والضريبيين
              </h3>
              <p className="text-xs sm:text-sm text-slate-600 font-medium max-w-2xl">
                فريق الإشراف والتدقيق المعتمد لمراجعة التشريعات والسياسات المالية والجمركية وتقديم الدعم التخصصي لكافة المستفيدين.
              </p>
            </div>

            <button
              onClick={onNavigateToSupervisors}
              className="inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-emerald-700 hover:bg-emerald-800 text-white text-xs sm:text-sm font-bold rounded-xl shadow-xs transition-all cursor-pointer self-start sm:self-auto shrink-0"
            >
              <span>استعراض كافة أعضاء الهيئة ({supervisors.length})</span>
              <ArrowLeft className="w-4 h-4" />
            </button>
          </div>

          {/* Grid of Supervisors */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 sm:gap-6">
            {supervisors.slice(0, 6).map((sup) => (
              <div
                key={sup.id}
                onClick={onNavigateToSupervisors}
                className="group p-4 sm:p-5 rounded-2xl bg-slate-50/80 hover:bg-emerald-50/40 border border-slate-200 hover:border-emerald-300 transition-all duration-200 flex flex-col justify-between text-right cursor-pointer hover:shadow-md"
              >
                <div className="flex items-start gap-3.5 mb-3">
                  <div className="relative w-14 h-14 sm:w-16 sm:h-16 rounded-2xl overflow-hidden bg-slate-200 border-2 border-emerald-500/30 shrink-0 shadow-xs">
                    {sup.photoUrl ? (
                      <img
                        src={sup.photoUrl}
                        alt={sup.name}
                        className="w-full h-full object-cover object-top group-hover:scale-105 transition-transform duration-300"
                        onError={(e) => {
                          (e.target as HTMLElement).style.display = 'none';
                        }}
                      />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center bg-gradient-to-br from-emerald-600 to-teal-800 text-white font-black text-xl">
                        {sup.name.slice(0, 1)}
                      </div>
                    )}
                  </div>

                  <div className="space-y-1 min-w-0 flex-1">
                    <h4 className="text-base font-black text-slate-900 group-hover:text-emerald-800 transition-colors truncate">
                      {sup.name}
                    </h4>
                    <p className="text-xs font-semibold text-emerald-700 leading-snug line-clamp-1">
                      {sup.title}
                    </p>
                    {sup.department && (
                      <span className="inline-block px-2 py-0.5 bg-slate-200/80 text-slate-700 text-[10px] font-bold rounded-md">
                        {sup.department}
                      </span>
                    )}
                  </div>
                </div>

                {sup.bio && (
                  <p className="text-xs text-slate-600 line-clamp-2 leading-relaxed mb-3">
                    {sup.bio}
                  </p>
                )}

                <div className="pt-2.5 border-t border-slate-200/60 flex items-center justify-between text-xs font-bold text-emerald-700 group-hover:text-emerald-800">
                  <span>عرض الملف الكامل</span>
                  <ArrowLeft className="w-3.5 h-3.5 group-hover:-translate-x-1 transition-transform" />
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* SUBSCRIPTION PLANS SECTION (خطط وباقات الاشتراك) */}
      <SubscriptionPlansSection
        initialPlans={subscriptionPlans}
        currentUser={currentUser}
        branding={branding}
        onNavigateToAuth={onNavigateToAuth}
        onOpenContact={onOpenContact}
      />

      {/* BOTTOM NAVIGATION TILES: LINK TO SUPERVISORS, RELATED SITES & PARTNERS */}
      <section className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {/* Supervisors Tile */}
        <div
          onClick={onNavigateToSupervisors}
          className="p-5 sm:p-6 bg-white rounded-2xl border-2 border-slate-200 hover:border-emerald-600 shadow-sm hover:shadow-md transition-all cursor-pointer group flex items-start justify-between gap-4"
        >
          <div className="space-y-2 text-right">
            <div className="w-10 h-10 rounded-xl bg-emerald-100 text-emerald-900 border border-emerald-300 flex items-center justify-center font-bold group-hover:bg-emerald-700 group-hover:text-white transition-colors">
              <Users className="w-5 h-5" />
            </div>
            <h4 className="text-base sm:text-lg font-black text-slate-950 group-hover:text-emerald-800 transition-colors">
              {supervisorsTitle}
            </h4>
            <p className="text-xs sm:text-sm text-slate-700 leading-relaxed font-medium">
              {supervisorsSubtitle}
            </p>
          </div>
          <ArrowLeft className="w-5 h-5 text-slate-400 group-hover:text-emerald-700 group-hover:-translate-x-1 transition-all shrink-0 mt-2" />
        </div>

        {/* Related Sites Tile */}
        <div
          onClick={onNavigateToRelatedSites}
          className="p-5 sm:p-6 bg-white rounded-2xl border-2 border-slate-200 hover:border-blue-600 shadow-sm hover:shadow-md transition-all cursor-pointer group flex items-start justify-between gap-4"
        >
          <div className="space-y-2 text-right">
            <div className="w-10 h-10 rounded-xl bg-blue-100 text-blue-900 border border-blue-300 flex items-center justify-center font-bold group-hover:bg-blue-700 group-hover:text-white transition-colors">
              <Globe className="w-5 h-5" />
            </div>
            <h4 className="text-base sm:text-lg font-black text-slate-950 group-hover:text-blue-800 transition-colors">
              {relatedSitesTitle}
            </h4>
            <p className="text-xs sm:text-sm text-slate-700 leading-relaxed font-medium">
              {relatedSitesSubtitle}
            </p>
          </div>
          <ArrowLeft className="w-5 h-5 text-slate-400 group-hover:text-blue-700 group-hover:-translate-x-1 transition-all shrink-0 mt-2" />
        </div>

        {/* Partners Tile */}
        <div
          onClick={onNavigateToPartners}
          className="p-5 sm:p-6 bg-white rounded-2xl border-2 border-slate-200 hover:border-amber-600 shadow-sm hover:shadow-md transition-all cursor-pointer group flex items-start justify-between gap-4"
        >
          <div className="space-y-2 text-right">
            <div className="w-10 h-10 rounded-xl bg-amber-100 text-amber-900 border border-amber-300 flex items-center justify-center font-bold group-hover:bg-amber-600 group-hover:text-white transition-colors">
              <Handshake className="w-5 h-5 text-amber-700 group-hover:text-white" />
            </div>
            <h4 className="text-base sm:text-lg font-black text-slate-950 group-hover:text-amber-800 transition-colors">
              {partnersTitle}
            </h4>
            <p className="text-xs sm:text-sm text-slate-700 leading-relaxed font-medium">
              {partnersSubtitle}
            </p>
          </div>
          <ArrowLeft className="w-5 h-5 text-slate-400 group-hover:text-amber-700 group-hover:-translate-x-1 transition-all shrink-0 mt-2" />
        </div>
      </section>
    </div>
  );
};
