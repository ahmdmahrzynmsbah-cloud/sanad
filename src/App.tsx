import React, { useState, useEffect, useRef, useCallback, Suspense } from 'react';
import { Header, ActiveView } from './components/Header';
import { AuthModal } from './components/AuthModal';
import { AdminLogin } from './components/AdminLogin';
import { HomeLandingView } from './components/HomeLandingView';
import { SupervisorsView } from './components/SupervisorsView';
import { RelatedSitesView } from './components/RelatedSitesView';
import { PartnersView } from './components/PartnersView';
import { AboutPlatformView } from './components/AboutPlatformView';
import { ContactUsView } from './components/ContactUsView';
import { ProfessionalsDirectoryView } from './components/ProfessionalsDirectoryView';
import { MobileBottomNav } from './components/MobileBottomNav';
import { ModuleErrorBoundary } from './components/common/ModuleErrorBoundary';
import { User, SystemBranding, PlatformAboutData, ContactInfo } from './types';
import { Scale, ShieldAlert, Clock, LogOut, ArrowRight, BookOpen, Loader2 } from 'lucide-react';
import { initGlobalSync, useSync } from './utils/sync';
import { lazyWithRetry } from './utils/lazyWithRetry';
import {
  directFetchBrandingFromFirestore,
  directFetchPlatformAboutFromFirestore,
  directFetchContactInfoFromFirestore,
  subscribeToUserInFirestore,
  subscribeToAdminInFirestore,
} from './services/clientFirestore';

// Lazy loading heavy modular components with automatic retry on transient module fetch errors
const AdminPortal = lazyWithRetry(() => import('./components/AdminPortal'), 'AdminPortal');
const ChatPortal = lazyWithRetry(() => import('./components/ChatPortal'), 'ChatPortal');
const SanadWelcomeModal = lazyWithRetry(() => import('./components/SanadWelcomeModal'), 'SanadWelcomeModal');
const SubmitLawModal = lazyWithRetry(() => import('./components/SubmitLawModal'), 'SubmitLawModal');

// Elegant Minimalist Suspense Fallback
const ModuleLoadingFallback: React.FC<{ label?: string }> = ({ label = 'جاري تحميل الوحدة...' }) => (
  <div className="flex flex-col items-center justify-center min-h-[360px] p-8 text-center" aria-live="polite">
    <div className="w-12 h-12 rounded-2xl bg-emerald-900/10 border border-emerald-900/20 flex items-center justify-center text-emerald-800 mb-3 shadow-xs">
      <Loader2 className="w-6 h-6 animate-spin" />
    </div>
    <p className="text-sm font-semibold text-slate-800">{label}</p>
    <p className="text-xs text-slate-500 mt-1">يرجى الانتظار لحظات...</p>
  </div>
);

// System Data Clean Version - Synchronously flushes stale cached users/laws/supervisors/evaluations in user browsers
const SYSTEM_WIPE_VERSION = 'v7_zero_evaluations_clean_2026';
if (typeof window !== 'undefined') {
  try {
    const currentVer = localStorage.getItem('sanad_wipe_version');
    if (currentVer !== SYSTEM_WIPE_VERSION) {
      const keysToPurge = [
        'sanad_cached_users',
        'sanad_cached_laws',
        'sanad_cached_supervisors',
        'sanad_cached_related_sites',
        'sanad_cached_partners',
        'sanad_cached_professionals',
        'admin_cached_plans',
        'sanad_deleted_law_ids',
        'sanad_deleted_plan_ids',
        'sanad_registered_users',
        'sanad_mock_users',
        'pal_laws_count',
        'pal_custom_laws',
        'sanad_user_reference_evaluations',
        'sanad_reference_stats_cache',
      ];
      keysToPurge.forEach((k) => localStorage.removeItem(k));
      localStorage.setItem('sanad_wipe_version', SYSTEM_WIPE_VERSION);
      localStorage.setItem('pal_laws_count', '0');
    }
  } catch {}
}

export default function App() {
  const [branding, setBranding] = useState<SystemBranding | undefined>(() => {
    try {
      const cached = localStorage.getItem('sanad_custom_branding');
      return cached ? JSON.parse(cached) : undefined;
    } catch {
      return undefined;
    }
  });
  const [platformAbout, setPlatformAbout] = useState<PlatformAboutData | null>(null);
  const [contactInfo, setContactInfo] = useState<ContactInfo | null>(null);
  const [authInitialMode, setAuthInitialMode] = useState<'login' | 'register'>('login');
  const [currentUser, setCurrentUser] = useState<User | null>(() => {
    try {
      const saved = localStorage.getItem('pal_tax_user');
      return saved ? JSON.parse(saved) : null;
    } catch {
      return null;
    }
  });

  const currentUserRef = useRef<User | null>(currentUser);
  useEffect(() => {
    currentUserRef.current = currentUser;
  }, [currentUser]);

  const [currentAdmin, setCurrentAdmin] = useState<{ username: string; role: string } | null>(() => {
    try {
      const saved = localStorage.getItem('pal_tax_admin');
      return saved ? JSON.parse(saved) : null;
    } catch {
      return null;
    }
  });

  const [activeView, setActiveView] = useState<ActiveView>(() => {
    try {
      const savedAdmin = localStorage.getItem('pal_tax_admin');
      if (savedAdmin) return 'admin-portal';

      const savedUser = localStorage.getItem('pal_tax_user');
      if (savedUser) {
        const u = JSON.parse(savedUser);
        if (u.status === 'approved') return 'chat';
      }
    } catch {}
    return 'home';
  });

  const activeViewRef = useRef<ActiveView>(activeView);
  useEffect(() => {
    activeViewRef.current = activeView;
  }, [activeView]);

  const [lawsCount, setLawsCount] = useState<number>(() => {
    try {
      const saved = localStorage.getItem('pal_laws_count');
      return saved ? parseInt(saved, 10) : 0;
    } catch {
      return 0;
    }
  });
  const [showWelcomeModal, setShowWelcomeModal] = useState<boolean>(() => {
    return localStorage.getItem('sanad_welcome_seen') !== 'true';
  });
  const [showSubmitLawModal, setShowSubmitLawModal] = useState<boolean>(false);

  const handleQuestionFromWelcomeModal = (questionText: string) => {
    if (!questionText.trim()) return;
    try {
      sessionStorage.setItem('sanad_initial_prompt', questionText.trim());
    } catch {}

    if (currentUser && currentUser.status === 'approved') {
      setActiveView('chat');
    } else {
      setAuthInitialMode('login');
      setActiveView('auth');
    }
  };

  const hasCustomBrandingData = (b: any): boolean => {
    if (!b || typeof b !== 'object') return false;
    return Boolean(
      b.logoUrl ||
      b.chatbotLogoUrl ||
      (b.systemName && b.systemName !== 'مساعد الجمارك والضرائب' && b.systemName !== 'مساعد الجمارك والضرائب الفلسطيني') ||
      (b.founderLabel && b.founderLabel !== 'مؤسس ومطوّر المنظومة') ||
      (b.founderName && b.founderName !== 'المستشار القانوني أ. محمد ناصر خليل') ||
      (b.founderTitle && b.founderTitle !== 'مستشار السياسات الجمركية والتشريعات الضريبية') ||
      Boolean(b.founderBio && String(b.founderBio).trim().length > 0 && !String(b.founderBio).includes('خبير ومستشار قانوني وتشريعي متخصص في النظم الجمركية والضريبية الفلسطينية وقوانين تشجيع الاستثمار'))
    );
  };

  const pickFreshestRecord = <T extends { updatedAt?: string }>(
    apiData: T | null | undefined,
    cloudData: T | null | undefined,
    isCustomized?: (item: T) => boolean
  ): T | null => {
    if (!apiData && !cloudData) return null;
    if (!apiData) return cloudData || null;
    if (!cloudData) return apiData;

    const apiCustom = isCustomized ? isCustomized(apiData) : false;
    const cloudCustom = isCustomized ? isCustomized(cloudData) : false;
    if (cloudCustom && !apiCustom) return cloudData;
    if (apiCustom && !cloudCustom) return apiData;

    const apiTs = apiData.updatedAt ? new Date(apiData.updatedAt).getTime() : 0;
    const cloudTs = cloudData.updatedAt ? new Date(cloudData.updatedAt).getTime() : 0;
    if (cloudTs > apiTs) return cloudData;
    return apiData;
  };

  // Fetch Laws count (compares API with Firestore fallback so cold-starts never lock count at 0)
  const fetchLawsCount = useCallback(async () => {
    const [apiCount, firestoreLaws] = await Promise.all([
      fetch(`/api/laws?_t=${Date.now()}`, { cache: 'no-store' })
        .then(async (res) => {
          if (!res.ok) return null;
          const data = await res.json();
          return Array.isArray(data.laws) ? data.laws.length : null;
        })
        .catch(() => null),
      import('./services/clientFirestore')
        .then(({ directFetchLawsFromFirestore }) => directFetchLawsFromFirestore())
        .catch(() => null),
    ]);

    const fsCount = Array.isArray(firestoreLaws) ? firestoreLaws.length : null;
    const finalCount =
      apiCount !== null && (apiCount > 0 || fsCount === null || fsCount === 0)
        ? apiCount
        : (fsCount ?? apiCount ?? 0);

    setLawsCount(finalCount);
    try {
      localStorage.setItem('pal_laws_count', String(finalCount));
    } catch {}
  }, []);

  // Fetch System Branding from both API and Cloud Firestore, picking freshest/non-default record
  const fetchBranding = useCallback(async () => {
    const [apiData, directData] = await Promise.all([
      fetch(`/api/system/branding?_t=${Date.now()}`, { cache: 'no-store' })
        .then(async (res) => (res.ok ? await res.json() : null))
        .catch(() => null),
      directFetchBrandingFromFirestore().catch(() => null),
    ]);

    const best = pickFreshestRecord(apiData, directData, hasCustomBrandingData);
    if (best && (best.systemName || best.logoUrl || best.chatbotLogoUrl || best.founderName)) {
      setBranding((prev) => {
        const merged = { ...(prev || {}), ...best };
        if (merged.systemName) {
          document.title = merged.systemName;
        }
        try {
          localStorage.setItem('sanad_custom_branding', JSON.stringify(merged));
        } catch {}
        return merged;
      });
      return;
    }

    // Fallback to localStorage only when both network sources failed
    try {
      const cached = localStorage.getItem('sanad_custom_branding');
      if (cached) {
        const parsed = JSON.parse(cached);
        if (parsed && parsed.systemName) {
          setBranding(parsed);
          document.title = parsed.systemName;
        }
      }
    } catch {}
  }, []);

  // Fetch Platform About
  const fetchPlatformAbout = useCallback(async () => {
    const [apiData, directData] = await Promise.all([
      fetch(`/api/system/about?_t=${Date.now()}`, { cache: 'no-store' })
        .then(async (res) => (res.ok ? await res.json() : null))
        .catch(() => null),
      directFetchPlatformAboutFromFirestore().catch(() => null),
    ]);

    const best = pickFreshestRecord(apiData, directData);
    if (best && (best.overviewContent || best.pageHeaderTitle)) {
      setPlatformAbout(best);
      try {
        localStorage.setItem('sanad_platform_about', JSON.stringify(best));
        localStorage.setItem('sanad_about_data', JSON.stringify(best));
      } catch {}
      return;
    }

    try {
      const cached = localStorage.getItem('sanad_platform_about') || localStorage.getItem('sanad_about_data');
      if (cached) {
        setPlatformAbout(JSON.parse(cached));
      }
    } catch {}
  }, []);

  // Fetch Contact Info
  const fetchContactInfo = useCallback(async () => {
    const [apiData, directData] = await Promise.all([
      fetch(`/api/system/contact?_t=${Date.now()}`, { cache: 'no-store' })
        .then(async (res) => {
          if (!res.ok) return null;
          const data = await res.json();
          return data?.contactInfo || null;
        })
        .catch(() => null),
      directFetchContactInfoFromFirestore().catch(() => null),
    ]);

    const best = pickFreshestRecord(apiData, directData);
    if (best) {
      setContactInfo(best);
      try {
        localStorage.setItem('sanad_contact_info', JSON.stringify(best));
      } catch {}
      return;
    }

    try {
      const cached = localStorage.getItem('sanad_contact_info');
      if (cached) {
        setContactInfo(JSON.parse(cached));
      }
    } catch {}
  }, []);

  const fetchCurrentUser = useCallback(async () => {
    const userToSync = currentUserRef.current;
    if (!userToSync) return;
    try {
      const res = await fetch(`/api/users/by-username/${encodeURIComponent(userToSync.username)}?_t=${Date.now()}`, {
        cache: 'no-store',
      });
      if (res.ok) {
        const data = await res.json();
        if (data.user) {
          setCurrentUser(data.user);
          localStorage.setItem('pal_tax_user', JSON.stringify(data.user));
          
          const currentView = activeViewRef.current;
          // Redirect pending users to chat if they just got approved
          if (currentView === 'auth' && data.user.status === 'approved') {
            setActiveView('chat');
          }
          // Redirect active users out of chat if they got frozen or rejected
          if (currentView === 'chat' && data.user.status !== 'approved') {
            setActiveView('auth');
          }
        }
      }
    } catch (e) {
      console.warn('Failed to sync current user', e);
    }
  }, []);

  useEffect(() => {
    const cleanupSync = initGlobalSync();
    
    // Fetch initial data in the background without blocking the UI
    fetchLawsCount();
    fetchBranding();
    fetchPlatformAbout();
    fetchContactInfo();

    const handleLocalBrandingEvent = (e: any) => {
      if (e?.detail && typeof e.detail === 'object') {
        setBranding((prev) => ({ ...(prev || {}), ...e.detail }));
        if (e.detail.systemName) {
          document.title = e.detail.systemName;
        }
      } else {
        fetchBranding();
      }
    };
    const handleStorageUpdate = (e: StorageEvent) => {
      if (e.key === 'sanad_custom_branding' && e.newValue) {
        try {
          const parsed = JSON.parse(e.newValue);
          if (parsed && parsed.systemName) {
            setBranding(parsed);
            document.title = parsed.systemName;
          }
        } catch {}
      }
    };
    window.addEventListener('sanad_branding_updated', handleLocalBrandingEvent);
    window.addEventListener('storage', handleStorageUpdate);
    
    return () => {
      window.removeEventListener('sanad_branding_updated', handleLocalBrandingEvent);
      window.removeEventListener('storage', handleStorageUpdate);
      cleanupSync();
    };
  }, [fetchLawsCount, fetchBranding, fetchPlatformAbout, fetchContactInfo]);

  // Realtime Firestore onSnapshot listener for currentUser and currentAdmin
  useEffect(() => {
    const userIdentifier = currentUser?.id || currentUser?.username;
    const adminIdentifier = currentAdmin?.username;

    if (!userIdentifier && !adminIdentifier) return;

    let unsubUser: (() => void) | null = null;
    let unsubAdmin: (() => void) | null = null;

    if (userIdentifier) {
      unsubUser = subscribeToUserInFirestore(userIdentifier, (updatedUser) => {
        if (updatedUser) {
          setCurrentUser(updatedUser);
          try {
            localStorage.setItem('pal_tax_user', JSON.stringify(updatedUser));
          } catch {}

          const currentView = activeViewRef.current;
          // Auto redirect pending user to chat upon approval
          if (currentView === 'auth' && updatedUser.status === 'approved') {
            setActiveView('chat');
          }
          // Auto redirect active users out of chat if frozen or rejected
          if (currentView === 'chat' && updatedUser.status !== 'approved') {
            setActiveView('auth');
          }
        }
      });
    }

    if (adminIdentifier) {
      unsubAdmin = subscribeToAdminInFirestore(adminIdentifier, (updatedAdmin) => {
        if (updatedAdmin) {
          setCurrentAdmin((prev) => (prev ? { ...prev, ...updatedAdmin } : updatedAdmin));
          try {
            const saved = localStorage.getItem('pal_tax_admin');
            const parsed = saved ? JSON.parse(saved) : {};
            localStorage.setItem('pal_tax_admin', JSON.stringify({ ...parsed, ...updatedAdmin }));
          } catch {}
        }
      });
    }

    return () => {
      if (unsubUser) unsubUser();
      if (unsubAdmin) unsubAdmin();
    };
  }, [currentUser?.id, currentUser?.username, currentAdmin?.username]);

  useSync(['users', 'all'], () => {
    fetchCurrentUser();
  });

  useSync(['laws', 'system_settings', 'branding', 'platform_about', 'contact_info', 'supervisors', 'partners', 'related_sites', 'videos', 'all'], () => {
    fetchLawsCount();
    fetchBranding();
    fetchPlatformAbout();
    fetchContactInfo();
  });

  const handleUserLoginSuccess = (user: User) => {
    setCurrentUser(user);
    localStorage.setItem('pal_tax_user', JSON.stringify(user));
    
    if (user.status === 'approved') {
      if (user.role === 'admin' || user.role === 'supervisor') {
        const adminData = {
          username: user.username,
          role: user.role,
          fullName: user.fullName || (user.role === 'admin' ? 'مسؤول النظام العام' : 'مشرف إداري'),
        };
        setCurrentAdmin(adminData);
        localStorage.setItem('pal_tax_admin', JSON.stringify(adminData));
        setActiveView('admin-portal');
      } else {
        setActiveView('chat');
      }
    } else {
      setActiveView('auth');
    }
  };

  const handleAdminLoginSuccess = (admin: { username: string; role: string }) => {
    setCurrentAdmin(admin);
    localStorage.setItem('pal_tax_admin', JSON.stringify(admin));
    setActiveView('admin-portal');
  };

  const handleLogout = () => {
    setCurrentUser(null);
    setCurrentAdmin(null);
    localStorage.removeItem('pal_tax_user');
    localStorage.removeItem('pal_tax_admin');
    setActiveView('home');
  };

  const getEffectiveUser = (): User => {
    if (currentUser) {
      return currentUser;
    }
    return {
      id: 'admin-session-' + (currentAdmin?.username || 'admin'),
      username: currentAdmin?.username || 'admin',
      fullName: currentAdmin?.username || 'مسؤول النظام',
      phone: '',
      role: (currentAdmin?.role as any) || 'admin',
      status: 'approved',
      subscriptionStatus: 'active',
      isSubscribed: true,
      createdAt: new Date().toISOString(),
    };
  };

  const hasChatAccess = Boolean(
    currentAdmin ||
    (currentUser &&
      currentUser.status === 'approved' &&
      currentUser.subscriptionStatus !== 'frozen' &&
      !currentUser.isFrozen)
  );

  const isFullChatView = activeView === 'chat' && hasChatAccess;

  return (
    <div
      className={`bg-[#f4f7f5] text-slate-900 flex flex-col font-['IBM_Plex_Sans_Arabic',sans-serif] ${
        isFullChatView ? 'h-[100dvh] max-h-[100dvh] w-full overflow-hidden' : 'min-h-[100dvh] w-full'
      }`}
    >
      {/* Official State Header */}
      <Header
        currentUser={currentUser}
        currentAdmin={currentAdmin}
        activeView={activeView}
        setActiveView={setActiveView}
        onOpenAuth={(mode) => {
          setAuthInitialMode(mode);
          setActiveView('auth');
        }}
        onLogout={handleLogout}
        lawsCount={lawsCount}
        branding={branding}
      />

      {/* Main Content Area */}
      <main className={`flex-1 flex flex-col ${isFullChatView ? 'min-h-0 overflow-hidden p-0' : 'justify-center py-2 sm:py-4 pb-24 xl:pb-4'}`}>
        {/* VIEW 0: Public Landing Page (عن الموقع والمؤسس وزرارين تسجيل دخول وإنشاء حساب) */}
        {activeView === 'home' && (
          <div className="w-full">
            <HomeLandingView
              branding={branding}
              onNavigateToAuth={(mode) => {
                setAuthInitialMode(mode);
                setActiveView('auth');
              }}
              onNavigateToSupervisors={() => setActiveView('supervisors')}
              onNavigateToRelatedSites={() => setActiveView('related-sites')}
              onNavigateToPartners={() => setActiveView('partners')}
              onOpenAbout={() => setActiveView('about')}
              onOpenContact={() => setActiveView('contact')}
              onOpenSanadIntro={() => setShowWelcomeModal(true)}
              onNavigateToChat={() => {
                if (currentUser && currentUser.status === 'approved') {
                  setActiveView('chat');
                } else if (currentUser) {
                  setActiveView('chat');
                } else {
                  setAuthInitialMode('login');
                  setActiveView('auth');
                }
              }}
              currentUser={currentUser}
              lawsCount={lawsCount}
            />
          </div>
        )}

        {/* VIEW 0.1: Public Supervisors Page (المشرفين) */}
        {activeView === 'supervisors' && (
          <div className="w-full">
            <SupervisorsView
              onBackToHome={() => setActiveView('home')}
              onNavigateToAuth={(mode) => {
                setAuthInitialMode(mode);
                setActiveView('auth');
              }}
            />
          </div>
        )}

        {/* VIEW 0.2: Public Related Sites Page (مواقع ذات صلة) */}
        {activeView === 'related-sites' && (
          <div className="w-full">
            <RelatedSitesView
              onBackToHome={() => setActiveView('home')}
              onGoToProfessionalsDirectory={() => setActiveView('professionals-directory')}
              onGoToAdminPortal={() => setActiveView('admin-portal')}
              isAdmin={Boolean(currentAdmin || currentUser?.role === 'admin' || currentUser?.role === 'supervisor')}
            />
          </div>
        )}

        {/* VIEW 0.22: Professional Directory Page (دليل المحاسبين والمدققين والمكاتب) */}
        {activeView === 'professionals-directory' && (
          <div className="w-full">
            <ProfessionalsDirectoryView
              onBackToHome={() => setActiveView('home')}
              onGoToAdminPortal={() => setActiveView('admin-portal')}
              isAdmin={Boolean(currentAdmin || currentUser?.role === 'admin' || currentUser?.role === 'supervisor')}
            />
          </div>
        )}

        {/* VIEW 0.25: Public Partners Page (شركاؤنا) */}
        {activeView === 'partners' && (
          <div className="w-full">
            <PartnersView
              onBackToHome={() => setActiveView('home')}
            />
          </div>
        )}

        {/* VIEW 0.3: Public About Platform Page (الرؤية والرسالة) */}
        {activeView === 'about' && (
          <div className="w-full">
            <AboutPlatformView
              aboutData={platformAbout}
              isAdmin={Boolean(currentAdmin || currentUser?.role === 'admin' || currentUser?.role === 'supervisor')}
              isLoggedIn={Boolean(currentUser || currentAdmin)}
              onUpdateAbout={(newAbout) => setPlatformAbout(newAbout)}
              onOpenLogin={() => {
                setAuthInitialMode('login');
                setActiveView('auth');
              }}
              onOpenRegister={() => {
                setAuthInitialMode('register');
                setActiveView('auth');
              }}
            />
          </div>
        )}

        {/* VIEW 0.4: Public Contact Us Page (اتصل بنا) */}
        {activeView === 'contact' && (
          <div className="w-full">
            <ContactUsView
              contactData={contactInfo}
              onBackToHome={() => setActiveView('home')}
            />
          </div>
        )}

        {/* VIEW 1: Regular User Login / Register */}
        {activeView === 'auth' && (
          <div className="w-full">
            <AuthModal
              onLoginSuccess={handleUserLoginSuccess}
              onGoToAdminLogin={() => setActiveView('admin-login')}
              initialMode={authInitialMode}
              onBackToHome={() => setActiveView('home')}
              branding={branding}
            />
          </div>
        )}

        {/* VIEW 2: Separate Admin Login */}
        {activeView === 'admin-login' && (
          <div className="w-full">
            <AdminLogin
              onAdminLoginSuccess={handleAdminLoginSuccess}
              onBackToUserAuth={() => {
                setAuthInitialMode('login');
                setActiveView('auth');
              }}
            />
          </div>
        )}

        {/* VIEW 3: Admin Portal */}
        {activeView === 'admin-portal' && (
          <div>
            {currentAdmin ? (
              <ModuleErrorBoundary moduleLabel="لوحة تحكم المسؤول" onBackHome={() => setActiveView('home')}>
                <Suspense fallback={<ModuleLoadingFallback label="جاري تحميل لوحة تحكم إدارة المنظومة..." />}>
                  <AdminPortal
                    currentAdmin={currentAdmin}
                    onAdminUpdated={(updatedAdmin) => {
                      setCurrentAdmin(updatedAdmin);
                      try {
                        localStorage.setItem('pal_tax_admin', JSON.stringify(updatedAdmin));
                      } catch {}
                      setCurrentUser((prev) => {
                        if (prev && (prev.id === 'admin_master' || prev.role === 'admin')) {
                          const nextUser = { ...prev, username: updatedAdmin.username };
                          try {
                            localStorage.setItem('pal_tax_user', JSON.stringify(nextUser));
                          } catch {}
                          return nextUser;
                        }
                        return prev;
                      });
                    }}
                    onLawsUpdated={fetchLawsCount}
                    onBrandingUpdated={(newBranding) => {
                      setBranding(newBranding);
                      if (newBranding.systemName) {
                        document.title = newBranding.systemName;
                      }
                    }}
                    onAboutUpdated={(newAbout) => {
                      setPlatformAbout(newAbout);
                    }}
                    onContactUpdated={(newContact) => {
                      setContactInfo(newContact);
                    }}
                  />
                </Suspense>
              </ModuleErrorBoundary>
            ) : (
              <div className="max-w-md mx-auto my-12 p-6 bg-white rounded-xl border border-red-200 text-center shadow-xs">
                <ShieldAlert className="w-12 h-12 text-red-500 mx-auto mb-3" />
                <h3 className="text-base font-bold text-gray-900">يتطلب تسجيل دخول المسؤول</h3>
                <p className="text-xs text-gray-600 mt-1 mb-4">
                  هذه الصفحة مخصصة فقط لمسؤول النظام المعتمد.
                </p>
                <button
                  onClick={() => {
                    setAuthInitialMode('login');
                    setActiveView('auth');
                  }}
                  className="px-4 py-2 bg-[#12281e] text-white text-xs font-bold rounded-lg cursor-pointer"
                >
                  الانتقال إلى تسجيل الدخول
                </button>
              </div>
            )}
          </div>
        )}

        {/* VIEW 4: Chat Portal for Approved / Subscribed Users */}
        {activeView === 'chat' && (
          <div className={isFullChatView ? 'h-full w-full min-h-0 overflow-hidden flex flex-col' : ''}>
            {!currentUser && !currentAdmin ? (
              <div className="max-w-lg mx-auto my-12 p-6 sm:p-8 bg-white rounded-2xl border border-emerald-200 text-center shadow-md">
                <div className="w-16 h-16 rounded-2xl bg-emerald-100 text-emerald-800 flex items-center justify-center mx-auto mb-4 border border-emerald-200 shadow-xs">
                  <ShieldAlert className="w-8 h-8" />
                </div>
                <h3 className="text-lg font-bold text-slate-900">خدمة مخصصة للمشتركين والأعضاء</h3>
                <p className="text-xs sm:text-sm text-slate-600 mt-2 leading-relaxed">
                  للوصول إلى المستشار الذكي (سَنَد)، يجب أن تكون مشتركاً أو مسجلاً في المنظومة. يرجى تسجيل الدخول بحسابك أو إنشاء حساب جديد والاشتراك.
                </p>
                <div className="mt-6 flex flex-wrap justify-center gap-3">
                  <button
                    onClick={() => {
                      setAuthInitialMode('login');
                      setActiveView('auth');
                    }}
                    className="px-5 py-2.5 text-xs font-bold text-white bg-emerald-700 hover:bg-emerald-800 rounded-xl transition-colors cursor-pointer"
                  >
                    تسجيل الدخول
                  </button>
                  <button
                    onClick={() => {
                      setAuthInitialMode('register');
                      setActiveView('auth');
                    }}
                    className="px-5 py-2.5 text-xs font-bold text-emerald-800 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded-xl transition-colors cursor-pointer"
                  >
                    إنشاء حساب جديد
                  </button>
                  <button
                    onClick={() => {
                      setActiveView('home');
                      setTimeout(() => {
                        document.getElementById('subscription-plans-section')?.scrollIntoView({ behavior: 'smooth' });
                      }, 120);
                    }}
                    className="px-5 py-2.5 text-xs font-bold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-xl transition-colors cursor-pointer"
                  >
                    خطط الاشتراك
                  </button>
                </div>
              </div>
            ) : currentUser && !currentAdmin && (currentUser.status === 'frozen' || currentUser.subscriptionStatus === 'frozen' || currentUser.isFrozen) ? (
              /* Frozen user: trial expired or frozen by admin */
              <div className="max-w-lg mx-auto my-14 p-6 sm:p-8 bg-white rounded-2xl border border-purple-200 text-center shadow-md">
                <div className="w-16 h-16 rounded-2xl bg-purple-100 text-purple-700 flex items-center justify-center mx-auto mb-4 border border-purple-300 shadow-xs">
                  <span className="text-3xl">❄️</span>
                </div>
                <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold bg-red-100 text-red-800 border border-red-200 mb-3">
                  <span>تم تجميد الحساب لانتهاء الفترة التجريبية</span>
                </div>
                <h3 className="text-lg font-bold text-gray-950">انتهت الفترة التجريبية لحسابك</h3>
                <p className="text-xs sm:text-sm text-gray-600 mt-2 leading-relaxed">
                  أهلاً بك <strong className="text-gray-900">{currentUser.fullName || currentUser.username}</strong>. انتهت المهلة التجريبية المحددة لحسابك دون تسجيل اشتراك. تم تجميد صلاحية الدخول للمستشار الذكي مؤقتاً لحين تجديد أو تفعيل الاشتراك.
                </p>

                <div className="mt-6 p-4 bg-purple-50/80 rounded-xl border border-purple-200 text-right text-xs space-y-2 text-purple-950">
                  <div className="font-bold flex items-center gap-1.5 text-purple-900">
                    <span>👑 لتفعيل الاشتراك وفك التجميد:</span>
                  </div>
                  <p className="text-gray-700 leading-relaxed">
                    يرجى التواصل مع إدارة المنظومة أو مسؤول النظام لاعتماد الاشتراك وتفعيل حسابك بشكل دائم أو تمديد فترتك التجريبية.
                  </p>
                </div>

                <div className="mt-6 flex flex-wrap justify-center gap-3">
                  <button
                    onClick={handleLogout}
                    className="px-4 py-2 text-xs font-bold text-red-700 bg-red-50 rounded-xl hover:bg-red-100 flex items-center gap-1.5 border border-red-200 transition-colors"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    تسجيل الخروج
                  </button>
                  <button
                    onClick={async () => {
                      // Quick re-check status in case admin just approved/unfroze
                      try {
                        const res = await fetch(`/api/users/by-username/${encodeURIComponent(currentUser.username)}`);
                        if (res.ok) {
                          const data = await res.json();
                          if (data.user) {
                            setCurrentUser(data.user);
                            localStorage.setItem('pal_tax_user', JSON.stringify(data.user));
                            if (data.user.status === 'approved' && !data.user.isFrozen) {
                              window.location.reload();
                            }
                          }
                        }
                      } catch {}
                    }}
                    className="px-4 py-2 text-xs font-bold text-[#12281e] bg-gray-100 rounded-xl hover:bg-gray-200 flex items-center gap-1.5 transition-colors"
                  >
                    🔄 تحديث حالة الحساب
                  </button>
                </div>
              </div>
            ) : currentUser && !currentAdmin && currentUser.status !== 'approved' ? (
              <div className="max-w-lg mx-auto my-12 p-6 sm:p-8 bg-white rounded-2xl border border-amber-200 text-center shadow-md">
                <div className="w-16 h-16 rounded-2xl bg-amber-100 text-amber-700 flex items-center justify-center mx-auto mb-4 border border-amber-200">
                  <ShieldAlert className="w-8 h-8" />
                </div>
                <h3 className="text-lg font-bold text-slate-900">
                  {currentUser.status === 'pending' ? 'حسابك قيد المراجعة والاعتماد' : 'الحساب غير مفعل حالياً'}
                </h3>
                <p className="text-xs sm:text-sm text-slate-600 mt-2 leading-relaxed">
                  {currentUser.status === 'pending'
                    ? 'يتم مراجعة طلبك من قبل الإدارة لتفعيل اشتراكك والدخول إلى المستشار الذكي.'
                    : 'يرجى التواصل مع الإدارة لتفعيل اشتراكك والوصول إلى المستشار الذكي.'}
                </p>
                <div className="mt-6 flex justify-center gap-3">
                  <button
                    onClick={handleLogout}
                    className="px-4 py-2 text-xs font-bold text-red-700 bg-red-50 rounded-xl hover:bg-red-100 border border-red-200 transition-colors cursor-pointer"
                  >
                    تسجيل الخروج
                  </button>
                </div>
              </div>
            ) : (
              <ModuleErrorBoundary moduleLabel="المستشار الذكي (سَنَد)" onBackHome={() => setActiveView('home')}>
                <Suspense fallback={<ModuleLoadingFallback label="جاري تحميل المستشار الذكي (سَنَد)..." />}>
                  <ChatPortal
                    currentUser={getEffectiveUser()}
                    lawsCount={lawsCount}
                    branding={branding}
                    onLogout={handleLogout}
                    onOpenSubmitLaw={() => setShowSubmitLawModal(true)}
                    onBackToHome={() => setActiveView('home')}
                  />
                </Suspense>
              </ModuleErrorBoundary>
            )}
          </div>
        )}
      </main>

      {/* Official Palestinian Governmental Footer (Only shown on standard non-chat pages) */}
      {!isFullChatView && (
        <footer className="bg-[#0f241a] text-[#8aa997] border-t border-[#1a3829] py-4 text-xs">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 flex flex-col sm:flex-row items-center justify-between gap-3 text-center sm:text-right">
            <div className="flex items-center justify-center sm:justify-start gap-2 flex-wrap">
              {branding?.footerShowScaleIcon !== false && (
                <Scale className="w-4 h-4 text-[#d4af37] shrink-0" />
              )}
              <span className="font-semibold text-white">
                {branding?.footerText || 'منظومة الاستعلام الجمركي والضريبي الذكية • دولة فلسطين'}
              </span>
              {branding?.footerSubtext && (
                <span className="text-[#8aa997] text-[11px] sm:before:content-['•'] sm:before:mx-2 sm:before:text-[#1a3829]">
                  {branding.footerSubtext}
                </span>
              )}
            </div>

            {branding?.footerCopyright && (
              <div className="text-[11px] text-[#698a77]">
                {branding.footerCopyright}
              </div>
            )}
          </div>
        </footer>
      )}

      {/* Interactive Sanad Welcome Dialog (النافذة المنبثقة: اسأل سند + من هو سند) */}
      {showWelcomeModal && (
        <Suspense fallback={null}>
          <SanadWelcomeModal
            isOpen={showWelcomeModal}
            branding={branding}
            onClose={() => {
              setShowWelcomeModal(false);
              localStorage.setItem('sanad_welcome_seen', 'true');
            }}
            onQuestionAsked={handleQuestionFromWelcomeModal}
          />
        </Suspense>
      )}

      {/* Submit Law Modal for beneficiaries / users */}
      {showSubmitLawModal && (
        <Suspense fallback={null}>
          <SubmitLawModal
            isOpen={showSubmitLawModal}
            onClose={() => setShowSubmitLawModal(false)}
            currentUser={currentUser}
          />
        </Suspense>
      )}

      {/* Floating Responsive Mobile Bottom Navigation Bar */}
      {!isFullChatView && (
        <MobileBottomNav
          activeView={activeView}
          setActiveView={setActiveView}
          currentUser={currentUser}
          currentAdmin={currentAdmin}
          onOpenAuth={(mode) => {
            setAuthInitialMode(mode);
            setActiveView('auth');
          }}
        />
      )}
    </div>
  );
}
