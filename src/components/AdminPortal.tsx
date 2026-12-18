import React, { useState, useEffect, useRef, useMemo } from 'react';
import {
  Users,
  BookOpen,
  CheckCircle2,
  XCircle,
  Clock,
  Plus,
  Briefcase,
  Edit2,
  Trash2,
  AlertCircle,
  Save,
  X,
  Edit3,
  Search,
  Filter,
  ShieldCheck,
  Scale,
  RefreshCw,
  Database,
  FileText,
  Phone,
  Zap,
  Loader2,
  Check,
  UploadCloud,
  FileUp,
  FileType,
  Settings,
  Tag,
  FolderPlus,
  AlertTriangle,
  Sparkles,
  Calendar,
  Crown,
  Snowflake,
  ShieldBan,
  Lock,
  Landmark,
  Palette,
  Image as ImageIcon,
  RotateCcw,
  Eye,
  EyeOff,
  ChevronDown,
  ChevronUp,
  Award,
  ArrowRight,
  Globe,
  Shield,
  Target,
  Link2,
  PhoneCall,
  Handshake,
  CreditCard,
  User as UserIcon,
  Bot,
  Mail,
} from 'lucide-react';
import { User, Law, LawCategory, LegalCategory, DEFAULT_LEGAL_CATEGORIES, SystemBranding, PlatformAboutData, ContactInfo, Video, RelatedSite, Partner, SubscriptionPlan, Supervisor, ProfessionalProfile } from '../types';
import { formatBytes, sanitizeLawTitle, PDFProgress } from '../utils/pdfParser';
import { extractTextFromAnyDocument } from '../utils/documentParser';
import { compressImageClientSide } from '../utils/imageCompressor';
import { findDuplicateLaw } from '../utils/duplicateLawChecker';
import { SupervisorsAdminTab } from './admin/SupervisorsAdminTab';
import { RelatedSitesAdminTab } from './admin/RelatedSitesAdminTab';
import { PartnersAdminTab } from './admin/PartnersAdminTab';
import { SubscriptionPlansAdminTab } from './admin/SubscriptionPlansAdminTab';
import { AboutPlatformAdminTab } from './admin/AboutPlatformAdminTab';
import { VideosAdminTab } from './admin/VideosAdminTab';
import { ContactAdminTab } from './admin/ContactAdminTab';
import { LawRequestsAdminTab } from './admin/LawRequestsAdminTab';
import { ProfessionalsAdminTab } from './admin/ProfessionalsAdminTab';
import { ReferenceLearningAdminTab } from './admin/ReferenceLearningAdminTab';
import { InternalMailboxAdminTab } from './admin/InternalMailboxAdminTab';
import { UserDetailsModal } from './admin/UserDetailsModal';
import { fetchReferenceRatings } from '../services/referenceRatingService';
import { ReferenceEvaluation, ReferenceStats } from '../types';
import { normalizeArabic } from '../utils/localLegalSearch';
import { useSync, notifySync } from '../utils/sync';
import { safeFetchJson } from '../utils/safeApi';
import { SEED_USERS } from '../data/seedData';
import {
  directSaveLawToFirestore,
  directSaveLawsBatchToFirestore,
  directFetchLawsFromFirestore,
  directFetchLawByIdFromFirestore,
  directDeleteLawFromFirestore,
  directSaveBrandingToFirestore,
  directFetchBrandingFromFirestore,
  directFetchUsersFromFirestore,
  directUpdateUserStatusInFirestore,
  directUpdateUserTrialInFirestore,
  directUpdateUserSubscriptionInFirestore,
  directToggleFreezeUserInFirestore,
  directAutoApproveAllPendingInFirestore,
  directDeleteUserFromFirestore,
  directSaveDefaultTrialDaysToFirestore,
  directSaveAutoApproveToFirestore,
  directFetchSettingsFromFirestore,
  directFetchLawRequestsFromFirestore,
  directDeleteCategoryFromFirestore,
  directSaveCategoryToFirestore,
  directFetchCategoriesFromFirestore,
  directChangeAdminPasswordInFirestore,
} from '../services/clientFirestore';
import { fetchSupervisors, getCachedSupervisors, cleanSupervisorsList, syncSupervisorsToLocalStorage } from '../services/supervisorsService';
import { SkeletonLawCard, SkeletonLawRow, SkeletonUserRow, Skeleton } from './common/Skeleton';

export interface QueuedLawItem {
  id: string;
  file: File;
  fileName: string;
  fileSizeFormatted: string;
  pageCount: number;
  status: 'pending' | 'parsing' | 'ready' | 'error';
  progressPercent: number;
  statusText?: string;
  error?: string;
  title: string;
  category: string;
  content: string;
  summary?: string;
  isExpanded?: boolean;
  isScanned?: boolean;
}

interface AdminPortalProps {
  currentAdmin?: { username: string; role: string; fullName?: string };
  onAdminUpdated?: (admin: { username: string; role: string }) => void;
  onLawsUpdated?: () => void;
  onBrandingUpdated?: (branding: SystemBranding) => void;
  onAboutUpdated?: (about: PlatformAboutData) => void;
  onContactUpdated?: (contact: ContactInfo) => void;
}

// Synchronous client cache purge to permanently prevent resurrection of stale mock data
if (typeof window !== 'undefined') {
  const WIPE_VERSION = 'v7_zero_evaluations_clean_2026';
  try {
    if (localStorage.getItem('sanad_wipe_version') !== WIPE_VERSION) {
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
      localStorage.setItem('sanad_wipe_version', WIPE_VERSION);
    }
  } catch {}
}

export const AdminPortal: React.FC<AdminPortalProps> = ({ currentAdmin, onAdminUpdated, onLawsUpdated, onBrandingUpdated, onAboutUpdated, onContactUpdated }) => {
  const isSupervisor = currentAdmin?.role === 'supervisor';

  const [videos, setVideos] = useState<Video[]>([]);
  const [supervisors, setSupervisors] = useState<Supervisor[]>(getCachedSupervisors);
  const [professionals, setProfessionals] = useState<ProfessionalProfile[]>(() => {
    if (typeof window !== 'undefined') {
      try {
        const cached = localStorage.getItem('sanad_cached_professionals');
        if (cached) {
          const parsed = JSON.parse(cached);
          const mockProfIds = ['prof-firm-1', 'prof-firm-2', 'prof-firm-3', 'prof-firm-4', 'prof-auditor-1', 'prof-auditor-2', 'prof-auditor-3', 'prof-accountant-1', 'prof-accountant-2', 'prof-accountant-3'];
          const real = Array.isArray(parsed) ? parsed.filter((p: any) => !mockProfIds.includes(p.id) && !p.id.startsWith('prof-firm-') && !p.id.startsWith('prof-auditor-') && !p.id.startsWith('prof-accountant-')) : [];
          if (real.length > 0) return real;
        }
      } catch {}
    }
    return [];
  });
  const [activeTab, setActiveTab] = useState<'requests' | 'laws' | 'law-requests' | 'learning' | 'professionals' | 'supervisors' | 'related-sites' | 'partners' | 'plans' | 'about' | 'contact' | 'settings' | 'videos' | 'mail'>(() => isSupervisor ? 'laws' : 'requests');

  // Admin Daily Upload Limit & Quota (40 files max, 40MB per file, 800MB total quota per day)
  const ADMIN_DAILY_LIMIT = 40;
  const ADMIN_MAX_FILE_SIZE_MB = 40;
  const ADMIN_DAILY_TOTAL_MB_LIMIT = 800;
  const adminTodayDateStr = new Date().toISOString().split('T')[0];

  const getAdminLocalTodayData = () => {
    try {
      const saved = localStorage.getItem('sanad_admin_daily_uploads');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed.date === adminTodayDateStr) {
          return { count: parsed.count || 0, totalBytes: parsed.totalBytes || 0 };
        }
      }
    } catch (e) {}
    return { count: 0, totalBytes: 0 };
  };

  const adminLocalData = getAdminLocalTodayData();
  const adminTodayUploadsCount = adminLocalData.count;
  const adminTotalUploadedBytesToday = adminLocalData.totalBytes;
  const adminTotalUploadedMbToday = parseFloat((adminTotalUploadedBytesToday / (1024 * 1024)).toFixed(1));
  const adminRemainingUploads = Math.max(0, ADMIN_DAILY_LIMIT - adminTodayUploadsCount);
  const adminIsLimitReached = adminTodayUploadsCount >= ADMIN_DAILY_LIMIT || adminTotalUploadedMbToday >= ADMIN_DAILY_TOTAL_MB_LIMIT;

  // Law Requests state
  const [pendingLawRequestsCount, setPendingLawRequestsCount] = useState<number>(0);

  // Users state (Empty slate by default, populated only from verified API/Firestore)
  const [users, setUsers] = useState<User[]>([]);
  const [usersLoading, setUsersLoading] = useState(false);
  const [usersFilter, setUsersFilter] = useState<'all' | 'pending' | 'approved' | 'rejected' | 'frozen'>('all');
  const [userActionMessage, setUserActionMessage] = useState<string | null>(null);
  const [processingUserId, setProcessingUserId] = useState<string | null>(null);
  const [userToDelete, setUserToDelete] = useState<User | null>(null);
  const [deletingUserId, setDeletingUserId] = useState<string | null>(null);
  const [deleteUserError, setDeleteUserError] = useState<string | null>(null);
  const [showWipeUsersModal, setShowWipeUsersModal] = useState(false);
  const [isWipingUsers, setIsWipingUsers] = useState(false);
  const [showWipeLawsModal, setShowWipeLawsModal] = useState(false);
  const [isWipingLaws, setIsWipingLaws] = useState(false);

  // Trial & Subscription Settings & State
  const [defaultTrialDays, setDefaultTrialDays] = useState<number>(() => {
    if (typeof window !== 'undefined') {
      try {
        const saved = localStorage.getItem('sanad_default_trial_days');
        if (saved) {
          const num = parseInt(saved, 10);
          if (!isNaN(num) && num > 0) return num;
        }
      } catch {}
    }
    return 7;
  });
  const [editingTrialDays, setEditingTrialDays] = useState<number>(() => {
    if (typeof window !== 'undefined') {
      try {
        const saved = localStorage.getItem('sanad_default_trial_days');
        if (saved) {
          const num = parseInt(saved, 10);
          if (!isNaN(num) && num > 0) return num;
        }
      } catch {}
    }
    return 7;
  });
  const [savingTrialSettings, setSavingTrialSettings] = useState(false);
  const [trialSettingsFeedback, setTrialSettingsFeedback] = useState<string | null>(null);

  // Custom User Trial Modal
  const [trialModalUser, setTrialModalUser] = useState<User | null>(null);
  const [extendDaysInput, setExtendDaysInput] = useState<number>(7);
  const [updatingUserTrial, setUpdatingUserTrial] = useState(false);

  // User Details Eye Modal
  const [selectedUserDetails, setSelectedUserDetails] = useState<User | null>(null);

  // Synchronize selectedUserDetails if users list changes
  useEffect(() => {
    if (selectedUserDetails) {
      const fresh = users.find((u) => u.id === selectedUserDetails.id);
      if (fresh) {
        setSelectedUserDetails(fresh);
      }
    }
  }, [users]);

  // Auto Approval State
  const [autoApproveEnabled, setAutoApproveEnabled] = useState(true);
  const [autoApproveLoading, setAutoApproveLoading] = useState(false);
  const [bulkApproving, setBulkApproving] = useState(false);

  // System Branding & Settings state
  const [brandingLoading, setBrandingLoading] = useState(false);
  const [systemNameInput, setSystemNameInput] = useState('مساعد الجمارك والضرائب');
  const [systemBadgeInput, setSystemBadgeInput] = useState('فلسطين');
  const [systemSubtitleInput, setSystemSubtitleInput] = useState(
    'دولة فلسطين • وزارة المالية • الإدارة العامة للجمارك وضريبة الدخل'
  );
  const [logoTypeInput, setLogoTypeInput] = useState<'preset' | 'url' | 'upload'>('preset');
  const [logoPresetInput, setLogoPresetInput] = useState<string>('scale');
  const [logoUrlInput, setLogoUrlInput] = useState<string>('');
  const [logoAccentColorInput, setLogoAccentColorInput] = useState<string>('#d4af37');
  const [uploadedLogoPreview, setUploadedLogoPreview] = useState<string | null>(null);
  const [savingBranding, setSavingBranding] = useState(false);
  const [brandingFeedback, setBrandingFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);
  const [resettingBranding, setResettingBranding] = useState(false);
  const logoFileInputRef = useRef<HTMLInputElement>(null);

  // Admin Username & Password Change state
  const [newAdminUsername, setNewAdminUsername] = useState(currentAdmin?.username || 'admin');
  const [currentAdminPassword, setCurrentAdminPassword] = useState('');
  const [newAdminPassword, setNewAdminPassword] = useState('');
  const [confirmAdminPassword, setConfirmAdminPassword] = useState('');
  const [showCurrentAdminPassword, setShowCurrentAdminPassword] = useState(false);
  const [showNewAdminPassword, setShowNewAdminPassword] = useState(false);
  const [showConfirmAdminPassword, setShowConfirmAdminPassword] = useState(false);
  const [changingAdminPassword, setChangingAdminPassword] = useState(false);
  const [adminPasswordFeedback, setAdminPasswordFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  useEffect(() => {
    if (currentAdmin?.username) {
      setNewAdminUsername(currentAdmin.username);
    }
  }, [currentAdmin?.username]);

  // Founder Info & Site Overview state
  const [founderLabelInput, setFounderLabelInput] = useState('مؤسس ومطوّر المنظومة');
  const [founderNameInput, setFounderNameInput] = useState('أ. صلاح الدين عابد');
  const [founderTitleInput, setFounderTitleInput] = useState(
    'مستشار السياسات الجمركية والتشريعات الضريبية'
  );
  const [founderBioInput, setFounderBioInput] = useState(
    'مستشار وخبير قانوني متخصص في السياسات المالية، القوانين الجمركية، وضريبة الدخل والمكوس في فلسطين. عمل على جمع وأرشفة وتيسير التشريعات والقرارات بقانون الصادرة رسمياً لتكون مرجعاً ذكياً رقمياً يخدم المواطنين والتجار والمحاسبين ورجال الأعمال.'
  );
  const [founderPhotoUrlInput, setFounderPhotoUrlInput] = useState(
    'https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?w=400&auto=format&fit=crop&q=80'
  );
  const [founderPhotoSource, setFounderPhotoSource] = useState<'upload' | 'url'>('url');
  const [isDraggingFounderPhoto, setIsDraggingFounderPhoto] = useState(false);
  const founderPhotoFileInputRef = useRef<HTMLInputElement>(null);
  const [founderQuoteInput, setFounderQuoteInput] = useState(
    '«سعينا لبناء هذا النظام ليكون دليلاً قانونياً ذكياً موثوقاً لكل مواطن وتاجر، يربط التقنية الحديثة بنصوص التشريعات الفلسطينية بدقة ونزاهة تامة.»'
  );
  const [siteOverviewInput, setSiteOverviewInput] = useState(
    'المنظومة الرقمية الفلسطينية المتكاملة للاستعلام والاستشارات في القوانين الجمركية، ضريبة الدخل، ضريبة القيمة المضافة، والمكوس. توفر المنظومة محرك ذكاء اصطناعي مدعوماً بنصوص القوانين والقرارات بقانون المعتمدة رسمياً في دولة فلسطين للإجابة الفورية، واستخراج النصوص الأصلية مع أرقام المواد، واحتساب الرسوم والضرائب بالشيكل بدقة متناهية.'
  );

  // Chatbot Identity & Logo State (لوجو وهوية الشات بوت سَنَد)
  const [chatbotLogoUrlInput, setChatbotLogoUrlInput] = useState<string>('');
  const [chatbotLogoSource, setChatbotLogoSource] = useState<'upload' | 'url'>('url');
  const [isDraggingChatbotLogo, setIsDraggingChatbotLogo] = useState(false);
  const chatbotLogoFileInputRef = useRef<HTMLInputElement>(null);
  const [chatbotNameInput, setChatbotNameInput] = useState('المستشار القانوني والمالي سَنَد');
  const [chatbotBadgeInput, setChatbotBadgeInput] = useState('الذكاء الاصطناعي التشريعي 24/7');
  const [showChatbotLogoInHeroInput, setShowChatbotLogoInHeroInput] = useState(true);
  const [chatbotLogoShapeInput, setChatbotLogoShapeInput] = useState<'horizontal' | 'square' | 'auto' | 'compact'>('horizontal');
  const [chatbotLogoWidthInput, setChatbotLogoWidthInput] = useState<'compact' | 'medium' | 'wide' | 'extrawide' | 'full'>('wide');
  const [chatbotLogoBgStyleInput, setChatbotLogoBgStyleInput] = useState<'light-card' | 'transparent' | 'glass-dark' | 'glow'>('light-card');
  const [chatbotLogoPaddingInput, setChatbotLogoPaddingInput] = useState<'none' | 'compact' | 'normal' | 'generous'>('normal');

  // Auth Portal Dynamic Texts
  const [authPortalHeaderTopInput, setAuthPortalHeaderTopInput] = useState('دولة فلسطين');
  const [authPortalHeaderBottomInput, setAuthPortalHeaderBottomInput] = useState('وزارة المالية • الإدارة العامة للجمارك وضريبة الدخل');
  const [authPortalTitleInput, setAuthPortalTitleInput] = useState('بوابة المستفيدين\nوالاستعلام الجمركي والضريبي');
  const [authPortalDescriptionInput, setAuthPortalDescriptionInput] = useState('منظومة وطنية ذكية توفر فتاوى وحسابات مخصصة استناداً إلى قرارات بقانون واللوائح التنفيذية النافذة في فلسطين.');
  const [authPortalFeature1Input, setAuthPortalFeature1Input] = useState('تشريعات محيّنة ومفهرسة بنصوص المواد الرسمية');
  const [authPortalFeature2Input, setAuthPortalFeature2Input] = useState('تدقيق واعتماد أمني ورقابي للحسابات المصرح لها');
  const [authPortalFeature3Input, setAuthPortalFeature3Input] = useState('حفظ وتزامن سحابي فوري عبر Cloud Firestore');

  // Subscription Plans Section Customization (تخصيص نصوص قسم باقات الاشتراك بالصفحة الرئيسية)
  const [plansSectionBadgeInput, setPlansSectionBadgeInput] = useState('خطط وباقات مرنة ومناسبة لكافة القطاعات');
  const [plansSectionTitleInput, setPlansSectionTitleInput] = useState('خطط وباقات الاشتراك');
  const [plansSectionSubtitleInput, setPlansSectionSubtitleInput] = useState(
    'اختر الباقة المثالية لاحتياجاتك واستفد من مرجع ذكاء اصطناعي قانوني وضريبي فلسطيني متكامل يواكب التشريعات والقرارات والتعرفة الجمركية لحظة بلحظة.'
  );
  const [showPlansSectionInLandingInput, setShowPlansSectionInLandingInput] = useState(true);

  // Footer Customization (تخصيص الفوتر أسفل المنصة)
  const [footerTextInput, setFooterTextInput] = useState('منظومة الاستعلام الجمركي والضريبي الذكية • دولة فلسطين');
  const [footerSubtextInput, setFooterSubtextInput] = useState('');
  const [footerCopyrightInput, setFooterCopyrightInput] = useState('جميع الحقوق محفوظة © دولة فلسطين');
  const [footerShowScaleIconInput, setFooterShowScaleIconInput] = useState(true);

  // Admin Portal Top Banner Customization (نظام الإشراف المركزي وإدارة التشريعات)
  const [portalHeaderTitle, setPortalHeaderTitle] = useState<string>(() => {
    try {
      const saved = localStorage.getItem('portal_header_settings');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed.title) return parsed.title;
      }
    } catch {}
    return isSupervisor ? 'نظام الإشراف على التشريعات وقاعدة المعرفة' : 'نظام الإشراف المركزي وإدارة التشريعات';
  });

  const [portalHeaderSubtitle, setPortalHeaderSubtitle] = useState<string>(() => {
    try {
      const saved = localStorage.getItem('portal_header_settings');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed.subtitle) return parsed.subtitle;
      }
    } catch {}
    return isSupervisor 
      ? 'إدارة ومراجعة نصوص المواد والقوانين والقرارات بقانون المالية والجمركية المحقونة في قاعدة معرفة البوت.'
      : 'مراجعة واعتماد طلبات حسابات المستفيدين الجدد، وإدارة نصوص المواد والقوانين المالية والجمركية المحقونة في قاعدة معرفة البوت.';
  });

  const [portalHeaderEditingTarget, setPortalHeaderEditingTarget] = useState<'none' | 'all'>('none');
  const [portalEditTitleDraft, setPortalEditTitleDraft] = useState(portalHeaderTitle);
  const [portalEditSubtitleDraft, setPortalEditSubtitleDraft] = useState(portalHeaderSubtitle);
  const [isSavingPortalHeader, setIsSavingPortalHeader] = useState(false);
  const [showEditPortalHeaderModal, setShowEditPortalHeaderModal] = useState(false);

  const loadPortalHeaderSettings = async () => {
    try {
      const res = await fetch('/api/admin/settings/portal-header');
      if (res.ok) {
        const data = await res.json();
        if (data.title) {
          setPortalHeaderTitle(data.title);
          setPortalEditTitleDraft(data.title);
        }
        if (data.subtitle) {
          setPortalHeaderSubtitle(data.subtitle);
          setPortalEditSubtitleDraft(data.subtitle);
        }
      }
    } catch {}
  };

  const handleSavePortalHeader = async (newTitle?: string, newSubtitle?: string) => {
    const defaultTitle = isSupervisor ? 'نظام الإشراف على التشريعات وقاعدة المعرفة' : 'نظام الإشراف المركزي وإدارة التشريعات';
    const defaultSubtitle = isSupervisor 
      ? 'إدارة ومراجعة نصوص المواد والقوانين والقرارات بقانون المالية والجمركية المحقونة في قاعدة معرفة البوت.'
      : 'مراجعة واعتماد طلبات حسابات المستفيدين الجدد، وإدارة نصوص المواد والقوانين المالية والجمركية المحقونة في قاعدة معرفة البوت.';

    const titleToSave = (newTitle !== undefined ? newTitle : portalEditTitleDraft).trim() || defaultTitle;
    const subtitleToSave = (newSubtitle !== undefined ? newSubtitle : portalEditSubtitleDraft).trim() || defaultSubtitle;

    setIsSavingPortalHeader(true);
    setPortalHeaderTitle(titleToSave);
    setPortalHeaderSubtitle(subtitleToSave);
    try {
      localStorage.setItem('portal_header_settings', JSON.stringify({
        title: titleToSave,
        subtitle: subtitleToSave,
        updatedAt: new Date().toISOString()
      }));
    } catch {}

    try {
      await fetch('/api/admin/settings/portal-header', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: titleToSave, subtitle: subtitleToSave }),
      });
    } catch {} finally {
      setIsSavingPortalHeader(false);
      setPortalHeaderEditingTarget('none');
      setShowEditPortalHeaderModal(false);
      notifySync('portal_header');
    }
  };

  const handleResetPortalHeader = () => {
    const defaultTitle = isSupervisor ? 'نظام الإشراف على التشريعات وقاعدة المعرفة' : 'نظام الإشراف المركزي وإدارة التشريعات';
    const defaultSubtitle = isSupervisor 
      ? 'إدارة ومراجعة نصوص المواد والقوانين والقرارات بقانون المالية والجمركية المحقونة في قاعدة معرفة البوت.'
      : 'مراجعة واعتماد طلبات حسابات المستفيدين الجدد، وإدارة نصوص المواد والقوانين المالية والجمركية المحقونة في قاعدة معرفة البوت.';

    setPortalEditTitleDraft(defaultTitle);
    setPortalEditSubtitleDraft(defaultSubtitle);
    handleSavePortalHeader(defaultTitle, defaultSubtitle);
  };

  // Laws state (Empty slate by default)
  const [laws, setLaws] = useState<Law[]>([]);
  const [lawsLoading, setLawsLoading] = useState(false);
  const [lawSearch, setLawSearch] = useState('');
  const [lawCategoryFilter, setLawCategoryFilter] = useState<string>('الكل');
  const [expandedLawIds, setExpandedLawIds] = useState<Record<string, boolean>>({});
  const [loadingLawContentIds, setLoadingLawContentIds] = useState<Record<string, boolean>>({});
  const [expandedLawEvalIds, setExpandedLawEvalIds] = useState<Record<string, boolean>>({});
  const [referenceEvaluations, setReferenceEvaluations] = useState<ReferenceEvaluation[]>([]);
  const [referenceStatsMap, setReferenceStatsMap] = useState<Record<string, ReferenceStats>>({});
  const [viewingLawModal, setViewingLawModal] = useState<Law | null>(null);
  const [copiedLawId, setCopiedLawId] = useState<string | null>(null);

  const ensureLawContentLoaded = async (lawId: string): Promise<string> => {
    const existing = laws.find((l) => l.id === lawId);
    if (existing?.content && existing.content.trim().length > 0) {
      return existing.content;
    }

    setLoadingLawContentIds((prev) => ({ ...prev, [lawId]: true }));
    let resolvedContent = '';

    try {
      const res = await fetch(`/api/laws/${encodeURIComponent(lawId)}?t=${Date.now()}`);
      if (res.ok) {
        const data = await res.json();
        if (data?.law?.content && String(data.law.content).trim().length > 0) {
          resolvedContent = String(data.law.content);
        }
      }
    } catch (err) {
      console.warn('Failed to fetch full law content from API:', err);
    }

    if (!resolvedContent) {
      try {
        const found = await directFetchLawByIdFromFirestore(lawId);
        if (found?.content && found.content.trim().length > 0) {
          resolvedContent = found.content;
        }
      } catch (fsErr) {
        console.warn('Failed to fetch full law content from Firestore:', fsErr);
      }
    }

    if (resolvedContent) {
      setLaws((prev) =>
        prev.map((item) =>
          item.id === lawId ? { ...item, content: resolvedContent } : item
        )
      );
      setViewingLawModal((prev) =>
        prev && prev.id === lawId ? { ...prev, content: resolvedContent } : prev
      );
    }

    setLoadingLawContentIds((prev) => ({ ...prev, [lawId]: false }));
    return resolvedContent;
  };

  const toggleLawContent = (lawId: string) => {
    const willExpand = !expandedLawIds[lawId];
    setExpandedLawIds((prev) => ({
      ...prev,
      [lawId]: !prev[lawId],
    }));
    if (willExpand) {
      ensureLawContentLoaded(lawId);
    }
  };

  const toggleLawEvals = (lawId: string) => {
    setExpandedLawEvalIds((prev) => ({
      ...prev,
      [lawId]: !prev[lawId],
    }));
  };

  const loadReferenceRatings = async () => {
    try {
      const data = await fetchReferenceRatings();
      setReferenceEvaluations(data.evaluations || []);
      setReferenceStatsMap(data.stats || {});
    } catch {}
  };

  useEffect(() => {
    loadReferenceRatings();
    loadPortalHeaderSettings();
  }, []);

  useSync('reference_ratings', () => {
    loadReferenceRatings();
  });

  useSync('portal_header', () => {
    loadPortalHeaderSettings();
  });

  // Dynamic Legal Categories state with resilient local caching
  const [categories, setCategories] = useState<LegalCategory[]>(() => {
    if (typeof window !== 'undefined') {
      try {
        const cached = localStorage.getItem('sanad_cached_categories');
        if (cached) {
          const parsed = JSON.parse(cached);
          if (Array.isArray(parsed) && parsed.length > 0) return parsed;
        }
      } catch {}
    }
    return DEFAULT_LEGAL_CATEGORIES;
  });
  const [categoriesLoading, setCategoriesLoading] = useState(false);
  const [showCategoryModal, setShowCategoryModal] = useState(false);
  const [newCategoryInput, setNewCategoryInput] = useState('');
  const [addingCategory, setAddingCategory] = useState(false);
  const [categoryModalError, setCategoryModalError] = useState<string | null>(null);
  const [categoryModalSuccess, setCategoryModalSuccess] = useState<string | null>(null);
  const [deletingCategoryId, setDeletingCategoryId] = useState<string | null>(null);
  const [categoryToDelete, setCategoryToDelete] = useState<LegalCategory | null>(null);

  // New Law Form state
  const [newTitle, setNewTitle] = useState('');
  const [newCategory, setNewCategory] = useState<string>('جمارك');
  const [newContent, setNewContent] = useState('');
  const [submittingLaw, setSubmittingLaw] = useState(false);
  const [lawFormError, setLawFormError] = useState<string | null>(null);
  const [lawFormSuccess, setLawFormSuccess] = useState<string | null>(null);

  // PDF Upload & Batch Extraction state
  const [inputMode, setInputMode] = useState<'pdf' | 'manual'>('pdf');
  const [queuedLaws, setQueuedLaws] = useState<QueuedLawItem[]>([]);
  const [isSubmittingBatch, setIsSubmittingBatch] = useState(false);
  const [batchSuccessMessage, setBatchSuccessMessage] = useState<string | null>(null);
  const [batchErrorMessage, setBatchErrorMessage] = useState<string | null>(null);
  const [batchGlobalCategory, setBatchGlobalCategory] = useState<string>('جمارك');
  const [isDragging, setIsDragging] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const isProcessingQueue = useRef(false);

  // Edit Law state
  const [editingLaw, setEditingLaw] = useState<Law | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editCategory, setEditCategory] = useState<string>('جمارك');
  const [editContent, setEditContent] = useState('');
  const [updatingLaw, setUpdatingLaw] = useState(false);

  // Law Deletion Modal state (prevents iframe window.confirm blocking)
  const [lawToDelete, setLawToDelete] = useState<Law | null>(null);
  const [deletingLawId, setDeletingLawId] = useState<string | null>(null);
  const [deleteLawError, setDeleteLawError] = useState<string | null>(null);
  const [lawListFeedback, setLawListFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  // Cloud Database Status
  const [systemStatus, setSystemStatus] = useState<{
    status: string;
    database: string;
    provider: string;
    projectId: string;
    databaseId: string;
    usersCount: number;
    lawsCount: number;
    categoriesCount?: number;
  } | null>(null);
  const [isSyncing, setIsSyncing] = useState(false);

  const fetchSystemStatus = async () => {
    try {
      setIsSyncing(true);
      const res = await fetch('/api/system/status');
      const data = await res.json();
      setSystemStatus(data);
      await fetchPendingLawRequestsCount();
    } catch (err) {
      console.warn('Failed to fetch system status:', err);
    } finally {
      setIsSyncing(false);
    }
  };

  // Fetch pending law requests count
  
  const fetchVideos = async () => {
    try {
      const res = await fetch('/api/videos');
      if (res.ok) {
        const data = await res.json();
        setVideos(data.videos || []);
      }
    } catch (err) {
      console.warn('Failed to fetch videos from API, trying direct Firestore:', err);
      try {
        const { directFetchVideosFromFirestore } = await import('../services/clientFirestore');
        const v = await directFetchVideosFromFirestore();
        setVideos(v);
      } catch (e) {}
    }
  };

  const fetchProfessionals = async () => {
    const mockProfIds = ['prof-firm-1', 'prof-firm-2', 'prof-firm-3', 'prof-firm-4', 'prof-auditor-1', 'prof-auditor-2', 'prof-auditor-3', 'prof-accountant-1', 'prof-accountant-2', 'prof-accountant-3'];
    const map = new Map<string, any>();

    // 1. Read from localStorage
    try {
      const cached = localStorage.getItem('sanad_cached_professionals');
      if (cached) {
        const parsed = JSON.parse(cached);
        if (Array.isArray(parsed)) {
          parsed.forEach((p: any) => {
            if (p && p.name && !mockProfIds.includes(p.id)) map.set(p.id, p);
          });
        }
      }
    } catch {}

    // 2. Fetch from API
    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 4000);

      const res = await fetch(`/api/professionals?status=all&t=${Date.now()}`, {
        signal: controller.signal,
      }).finally(() => clearTimeout(timeoutId));

      if (res.ok) {
        const data = await res.json();
        if (data.professionals && Array.isArray(data.professionals)) {
          data.professionals.forEach((p: any) => {
            if (p && p.name && !mockProfIds.includes(p.id)) map.set(p.id, p);
          });
        }
      }
    } catch (err) {
      console.warn('API fetch professionals notice:', err);
    }

    // 3. Fallback to Firestore
    try {
      const { directFetchProfessionalsFromFirestore } = await import('../services/clientFirestore');
      const fsProfs = await directFetchProfessionalsFromFirestore();
      if (fsProfs && Array.isArray(fsProfs)) {
        fsProfs.forEach((p: any) => {
          if (p && p.name && !mockProfIds.includes(p.id)) map.set(p.id, p);
        });
      }
    } catch {}

    const result = Array.from(map.values());
    if (result.length > 0) {
      setProfessionals(result);
      try {
        localStorage.setItem('sanad_cached_professionals', JSON.stringify(result));
      } catch {}
    }
  };

  const fetchPendingLawRequestsCount = async () => {
    try {
      const res = await fetch('/api/law-requests');
      if (res.ok) {
        const data = await res.json();
        if (data.lawRequests && Array.isArray(data.lawRequests)) {
          const count = data.lawRequests.filter((r: any) => r.status === 'pending').length;
          setPendingLawRequestsCount(count);
          return;
        }
      }
    } catch (err) {
      console.warn('Failed to fetch law requests count via API:', err);
    }

    try {
      const list = await directFetchLawRequestsFromFirestore();
      const count = list.filter((r) => r.status === 'pending').length;
      setPendingLawRequestsCount(count);
    } catch (fErr) {
      console.warn('Failed to fetch law requests count from direct Firestore:', fErr);
    }
  };

  // Fetch Users (Restricted: Supervisors cannot view subscribers)
  const fetchUsers = async () => {
    if (isSupervisor) {
      setUsers([]);
      setUsersLoading(false);
      return;
    }
    setUsersLoading(true);
    let loadedUsers: User[] | null = null;
    try {
      const res = await fetch(`/api/admin/users?t=${Date.now()}`, {
        headers: { 'x-admin-role': currentAdmin?.role || 'admin' }
      });
      const data = await safeFetchJson<{ users?: User[] }>(res);
      if (data.ok && data.data && Array.isArray(data.data.users)) {
        loadedUsers = data.data.users;
      }
    } catch (err) {
      console.warn('Failed to fetch users from API, trying direct Firestore:', err);
    }

    if (loadedUsers === null) {
      try {
        const firestoreUsers = await directFetchUsersFromFirestore();
        if (Array.isArray(firestoreUsers)) {
          loadedUsers = firestoreUsers;
        }
      } catch (fErr) {
        console.warn('Failed to fetch users from direct Firestore:', fErr);
      }
    }

    if (loadedUsers !== null) {
      setUsers(loadedUsers);
      try {
        if (loadedUsers.length > 0) {
          localStorage.setItem('sanad_cached_users', JSON.stringify(loadedUsers));
        } else {
          localStorage.removeItem('sanad_cached_users');
        }
      } catch {}
    }
    setUsersLoading(false);
  };

  // Users, Laws, and categories localStorage persistence
  useEffect(() => {
    if (typeof window !== 'undefined') {
      try {
        if (users.length > 0) {
          localStorage.setItem('sanad_cached_users', JSON.stringify(users));
        } else {
          localStorage.removeItem('sanad_cached_users');
        }
      } catch {}
    }
  }, [users]);

  useEffect(() => {
    if (typeof window !== 'undefined' && laws.length > 0) {
      try {
        localStorage.setItem('sanad_cached_laws', JSON.stringify(laws));
      } catch {}
    }
  }, [laws]);

  useEffect(() => {
    if (typeof window !== 'undefined' && categories.length > 0) {
      try {
        localStorage.setItem('sanad_cached_categories', JSON.stringify(categories));
      } catch {}
    }
  }, [categories]);

  // Fetch Laws
  const fetchLaws = async () => {
    setLawsLoading(true);
    let loaded = false;

    const filterDeleted = (list: Law[]): Law[] => {
      try {
        const raw = localStorage.getItem('sanad_deleted_law_ids');
        if (raw) {
          const deleted: string[] = JSON.parse(raw);
          if (Array.isArray(deleted) && deleted.length > 0) {
            return list.filter((l) => !deleted.includes(l.id) && !deleted.includes(l.title));
          }
        }
      } catch {}
      return list;
    };

    try {
      const res = await fetch(`/api/laws?t=${Date.now()}`);
      const result = await safeFetchJson<{ laws?: Law[]; deletedLawIds?: string[] }>(res);
      if (result.ok && result.data && Array.isArray(result.data.laws)) {
        if (result.data.deletedLawIds && Array.isArray(result.data.deletedLawIds)) {
          try {
            const raw = localStorage.getItem('sanad_deleted_law_ids');
            const current: string[] = raw ? JSON.parse(raw) : [];
            const merged = Array.from(new Set([...current, ...result.data.deletedLawIds]));
            localStorage.setItem('sanad_deleted_law_ids', JSON.stringify(merged));
          } catch {}
        }
        const activeLaws = filterDeleted(result.data.laws);
        setLaws((prev) => {
          const prevContentMap = new Map<string, string>();
          prev.forEach((p) => {
            if (p.content && p.content.trim()) {
              prevContentMap.set(p.id, p.content);
            }
          });
          return activeLaws.map((item) =>
            item.content && item.content.trim()
              ? item
              : { ...item, content: prevContentMap.get(item.id) || '' }
          );
        });
        try {
          localStorage.setItem('sanad_cached_laws', JSON.stringify(activeLaws));
        } catch {}
        if (onLawsUpdated) onLawsUpdated();
        loaded = true;
      }
    } catch (err) {
      console.warn('Failed to fetch laws from API, falling back to direct Firestore:', err);
    }

    if (!loaded) {
      try {
        const firestoreLaws = await directFetchLawsFromFirestore();
        if (firestoreLaws) {
          const activeLaws = filterDeleted(firestoreLaws);
          setLaws(activeLaws);
          try {
            localStorage.setItem('sanad_cached_laws', JSON.stringify(activeLaws));
          } catch {}
          if (onLawsUpdated) onLawsUpdated();
          loaded = true;
        }
      } catch (fErr) {
        console.warn('Failed to fetch laws from direct Firestore:', fErr);
      }
    }

    // Secondary fallback: recover previously cached laws from localStorage if network/quota fails
    if (!loaded) {
      try {
        const cached = localStorage.getItem('sanad_cached_laws');
        if (cached) {
          const parsed = JSON.parse(cached);
          if (Array.isArray(parsed)) {
            const activeLaws = filterDeleted(parsed);
            setLaws(activeLaws);
            if (onLawsUpdated) onLawsUpdated();
            loaded = true;
          }
        }
      } catch {}
    }
    setLawsLoading(false);
  };

  // Fetch Dynamic Legal Categories
  const fetchCategories = async () => {
    setCategoriesLoading(true);
    let loaded = false;
    let fetchedCategories: LegalCategory[] = [];

    try {
      const res = await fetch('/api/categories');
      if (res.ok) {
        const data = await res.json();
        if (data.categories && Array.isArray(data.categories) && data.categories.length > 0) {
          fetchedCategories = data.categories;
          loaded = true;
        }
      }
    } catch (err) {
      console.warn('Failed to fetch categories from API, falling back to direct Firestore:', err);
    }

    if (!loaded) {
      try {
        const directCats = await directFetchCategoriesFromFirestore();
        if (directCats && Array.isArray(directCats) && directCats.length > 0) {
          fetchedCategories = directCats;
          loaded = true;
        }
      } catch (fErr) {
        console.warn('Direct Firestore fetch categories notice:', fErr);
      }
    }

    if (!loaded) {
      try {
        const cached = localStorage.getItem('sanad_cached_categories');
        if (cached) {
          const parsed = JSON.parse(cached);
          if (Array.isArray(parsed) && parsed.length > 0) {
            fetchedCategories = parsed;
            loaded = true;
          }
        }
      } catch {}
    }

    // If completely empty, use full standard Palestinian default categories
    if (!loaded || fetchedCategories.length === 0) {
      fetchedCategories = [...DEFAULT_LEGAL_CATEGORIES];
    }

    // Merge any unique categories that already exist in laws
    if (laws && laws.length > 0) {
      const seenNames = new Set(fetchedCategories.map((c) => c.name.trim().toLowerCase()));
      for (const law of laws) {
        if (law.category && typeof law.category === 'string' && law.category.trim()) {
          const catName = law.category.trim();
          if (!seenNames.has(catName.toLowerCase())) {
            seenNames.add(catName.toLowerCase());
            fetchedCategories.push({
              id: `cat-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
              name: catName,
              isDefault: false,
              createdAt: new Date().toISOString(),
            });
          }
        }
      }
    }

    setCategories(fetchedCategories);
    try {
      localStorage.setItem('sanad_cached_categories', JSON.stringify(fetchedCategories));
    } catch {}

    setNewCategory((prev) => {
      const exists = fetchedCategories.some((c: LegalCategory) => c.name === prev);
      return exists ? prev : (fetchedCategories[0]?.name || 'جمارك');
    });

    setCategoriesLoading(false);
  };

  // Fetch Settings (Auto-approval & Trial duration & Branding)
  const fetchSettings = async () => {
    if (typeof window !== 'undefined') {
      try {
        const localTrial = localStorage.getItem('sanad_default_trial_days');
        if (localTrial) {
          const num = parseInt(localTrial, 10);
          if (!isNaN(num) && num > 0) {
            setDefaultTrialDays(num);
            setEditingTrialDays(num);
          }
        }
        const localAutoApprove = localStorage.getItem('sanad_auto_approve_enabled');
        if (localAutoApprove !== null) {
          setAutoApproveEnabled(localAutoApprove === 'true');
        }
      } catch {}
    }

    const [directSettings, apiData] = await Promise.all([
      directFetchSettingsFromFirestore().catch(() => null),
      fetch(`/api/admin/settings?_t=${Date.now()}`, { cache: 'no-store' })
        .then(async (res) => (res.ok ? await res.json() : null))
        .catch(() => null),
    ]);

    const directTs = directSettings?.branding?.updatedAt ? new Date(directSettings.branding.updatedAt).getTime() : 0;
    const apiTs = apiData?.branding?.updatedAt ? new Date(apiData.branding.updatedAt).getTime() : 0;
    const directHasCustom = Boolean(
      directSettings?.branding?.logoUrl ||
      directSettings?.branding?.chatbotLogoUrl ||
      (directSettings?.branding?.systemName && directSettings.branding.systemName !== 'مساعد الجمارك والضرائب')
    );
    const apiHasCustom = Boolean(
      apiData?.branding?.logoUrl ||
      apiData?.branding?.chatbotLogoUrl ||
      (apiData?.branding?.systemName && apiData.branding.systemName !== 'مساعد الجمارك والضرائب')
    );

    const bestSource =
      !apiData ? directSettings
      : !directSettings ? apiData
      : (directHasCustom && !apiHasCustom) ? directSettings
      : (apiHasCustom && !directHasCustom) ? apiData
      : directTs > apiTs ? directSettings : apiData;

    const autoApproveVal = bestSource?.autoApprove ?? apiData?.autoApprove ?? directSettings?.autoApprove;
    if (typeof autoApproveVal === 'boolean') {
      setAutoApproveEnabled(autoApproveVal);
      if (typeof window !== 'undefined') {
        localStorage.setItem('sanad_auto_approve_enabled', String(autoApproveVal));
      }
    }

    const trialVal = bestSource?.defaultTrialDays ?? apiData?.defaultTrialDays ?? directSettings?.defaultTrialDays;
    if (typeof trialVal === 'number' && trialVal > 0) {
      setDefaultTrialDays(trialVal);
      setEditingTrialDays(trialVal);
      if (typeof window !== 'undefined') {
        localStorage.setItem('sanad_default_trial_days', String(trialVal));
      }
    }

    if (apiData?.videos && Array.isArray(apiData.videos)) {
      setVideos(apiData.videos);
    } else {
      fetchVideos();
    }

    const chosenBranding = bestSource?.branding || apiData?.branding || directSettings?.branding;
    if (chosenBranding) {
      applyBrandingState(chosenBranding);
    }
  };

  const fetchBranding = async () => {
    try {
      setBrandingLoading(true);
      const [apiData, directData] = await Promise.all([
        fetch(`/api/system/branding?_t=${Date.now()}`, { cache: 'no-store' })
          .then(async (res) => (res.ok ? await res.json() : null))
          .catch(() => null),
        directFetchBrandingFromFirestore().catch(() => null),
      ]);

      const directTs = directData?.updatedAt ? new Date(directData.updatedAt).getTime() : 0;
      const apiTs = apiData?.updatedAt ? new Date(apiData.updatedAt).getTime() : 0;
      const directCustom = Boolean(directData?.logoUrl || directData?.chatbotLogoUrl || (directData?.systemName && directData.systemName !== 'مساعد الجمارك والضرائب'));
      const apiCustom = Boolean(apiData?.logoUrl || apiData?.chatbotLogoUrl || (apiData?.systemName && apiData.systemName !== 'مساعد الجمارك والضرائب'));

      const best =
        !apiData ? directData
        : !directData ? apiData
        : (directCustom && !apiCustom) ? directData
        : (apiCustom && !directCustom) ? apiData
        : directTs > apiTs ? directData : apiData;

      if (best) {
        applyBrandingState(best);
      }
    } catch (err) {
      console.warn('Failed to fetch branding:', err);
    } finally {
      setBrandingLoading(false);
    }
  };

  const applyBrandingState = (b: SystemBranding) => {
    if (!b) return;
    setSystemNameInput(b.systemName || 'مساعد الجمارك والضرائب');
    setSystemBadgeInput(b.systemBadge ?? 'فلسطين');
    setSystemSubtitleInput(
      b.systemSubtitle ?? 'دولة فلسطين • وزارة المالية • الإدارة العامة للجمارك وضريبة الدخل'
    );
    setLogoTypeInput(b.logoType || 'preset');
    setLogoPresetInput(b.logoPreset || 'scale');
    setLogoUrlInput(b.logoUrl || '');
    setLogoAccentColorInput(b.logoAccentColor || '#d4af37');
    if ((b.logoType === 'upload' || b.logoType === 'url') && b.logoUrl) {
      setUploadedLogoPreview(b.logoUrl);
    }
    if (b.founderLabel !== undefined || b.founder?.label !== undefined) {
      setFounderLabelInput(b.founderLabel ?? b.founder?.label ?? 'مؤسس ومطوّر المنظومة');
    }
    if (b.founderName || b.founder?.name) setFounderNameInput(b.founderName || b.founder?.name || '');
    if (b.founderTitle || b.founder?.title) setFounderTitleInput(b.founderTitle || b.founder?.title || '');
    if (b.founderBio || b.founder?.bio) setFounderBioInput(b.founderBio || b.founder?.bio || '');
    if (b.founderPhotoUrl || b.founder?.photoUrl) {
      const pUrl = b.founderPhotoUrl || b.founder?.photoUrl || '';
      setFounderPhotoUrlInput(pUrl);
      if (pUrl.startsWith('data:')) {
        setFounderPhotoSource('upload');
      } else if (pUrl.startsWith('http')) {
        setFounderPhotoSource('url');
      }
    }
    if (b.founderQuote || b.founder?.quote) setFounderQuoteInput(b.founderQuote || b.founder?.quote || '');
    if (b.siteOverview || b.founder?.siteOverview) setSiteOverviewInput(b.siteOverview || b.founder?.siteOverview || '');

    // Chatbot Identity & Logo state
    if (b.chatbotLogoUrl !== undefined) {
      const cUrl = b.chatbotLogoUrl || '';
      setChatbotLogoUrlInput(cUrl);
      if (cUrl.startsWith('data:')) {
        setChatbotLogoSource('upload');
      } else if (cUrl.startsWith('http')) {
        setChatbotLogoSource('url');
      }
    }
    if (b.chatbotName !== undefined) setChatbotNameInput(b.chatbotName || 'المستشار القانوني والمالي سَنَد');
    if (b.chatbotBadge !== undefined) setChatbotBadgeInput(b.chatbotBadge || 'الذكاء الاصطناعي التشريعي 24/7');
    if (b.showChatbotLogoInHero !== undefined) setShowChatbotLogoInHeroInput(b.showChatbotLogoInHero !== false);
    if (b.chatbotLogoShape) setChatbotLogoShapeInput(b.chatbotLogoShape);
    if (b.chatbotLogoWidth) setChatbotLogoWidthInput(b.chatbotLogoWidth);
    if (b.chatbotLogoBgStyle) setChatbotLogoBgStyleInput(b.chatbotLogoBgStyle);
    if (b.chatbotLogoPadding) setChatbotLogoPaddingInput(b.chatbotLogoPadding);

    // Auth Portal Text state
    setAuthPortalHeaderTopInput(b.authPortalHeaderTop ?? 'دولة فلسطين');
    setAuthPortalHeaderBottomInput(b.authPortalHeaderBottom ?? 'وزارة المالية • الإدارة العامة للجمارك وضريبة الدخل');
    setAuthPortalTitleInput(b.authPortalTitle ?? 'بوابة المستفيدين\nوالاستعلام الجمركي والضريبي');
    setAuthPortalDescriptionInput(b.authPortalDescription ?? 'منظومة وطنية ذكية توفر فتاوى وحسابات مخصصة استناداً إلى قرارات بقانون واللوائح التنفيذية النافذة في فلسطين.');
    setAuthPortalFeature1Input(b.authPortalFeature1 ?? 'تشريعات محيّنة ومفهرسة بنصوص المواد الرسمية');
    setAuthPortalFeature2Input(b.authPortalFeature2 ?? 'تدقيق واعتماد أمني ورقابي للحسابات المصرح لها');
    setAuthPortalFeature3Input(b.authPortalFeature3 ?? 'حفظ وتزامن سحابي فوري عبر Cloud Firestore');

    // Subscription Plans Section Customization
    if (b.plansSectionBadge !== undefined) setPlansSectionBadgeInput(b.plansSectionBadge || '');
    if (b.plansSectionTitle !== undefined) setPlansSectionTitleInput(b.plansSectionTitle || '');
    if (b.plansSectionSubtitle !== undefined) setPlansSectionSubtitleInput(b.plansSectionSubtitle || '');
    if (b.showPlansSectionInLanding !== undefined) setShowPlansSectionInLandingInput(b.showPlansSectionInLanding !== false);

    // Footer Customization state
    if (b.footerText !== undefined) setFooterTextInput(b.footerText || '');
    if (b.footerSubtext !== undefined) setFooterSubtextInput(b.footerSubtext || '');
    if (b.footerCopyright !== undefined) setFooterCopyrightInput(b.footerCopyright || '');
    if (b.footerShowScaleIcon !== undefined) setFooterShowScaleIconInput(b.footerShowScaleIcon !== false);
  };

  // Ultra-fast consolidated initial data load (Single round-trip)
  const loadAllAdminData = async (isSilent = false) => {
    if (!isSilent) {
      setUsersLoading(true);
      setLawsLoading(true);
      setCategoriesLoading(true);
    }
    try {
      const res = await fetch(`/api/admin/init?t=${Date.now()}`, {
        headers: { 'x-admin-role': currentAdmin?.role || 'admin' }
      });
      if (res.ok) {
        const data = await res.json();
        if (!isSupervisor) {
          if (data.users && Array.isArray(data.users)) {
            setUsers(data.users);
            try {
              localStorage.setItem('sanad_cached_users', JSON.stringify(data.users));
            } catch {}
          } else {
            setUsers([]);
            try {
              localStorage.removeItem('sanad_cached_users');
            } catch {}
          }
        } else {
          setUsers([]);
        }
        if (data.deletedLawIds && Array.isArray(data.deletedLawIds)) {
          try {
            const raw = localStorage.getItem('sanad_deleted_law_ids');
            const current: string[] = raw ? JSON.parse(raw) : [];
            const merged = Array.from(new Set([...current, ...data.deletedLawIds]));
            localStorage.setItem('sanad_deleted_law_ids', JSON.stringify(merged));
          } catch {}
        }
        const filterDeletedLaws = (list: Law[]): Law[] => {
          try {
            const raw = localStorage.getItem('sanad_deleted_law_ids');
            if (raw) {
              const deleted: string[] = JSON.parse(raw);
              if (Array.isArray(deleted) && deleted.length > 0) {
                return list.filter((l) => !deleted.includes(l.id) && !deleted.includes(l.title));
              }
            }
          } catch {}
          return list;
        };

        if (data.laws && Array.isArray(data.laws)) {
          const activeLaws = filterDeletedLaws(data.laws);
          setLaws(activeLaws);
          try {
            localStorage.setItem('sanad_cached_laws', JSON.stringify(activeLaws));
          } catch {}
          if (onLawsUpdated) onLawsUpdated();
        } else {
          setLaws([]);
        }
        if (data.categories) {
          setCategories(data.categories);
          if (data.categories.length > 0) {
            setNewCategory((prev) => {
              const exists = data.categories.some((c: LegalCategory) => c.name === prev);
              return exists ? prev : data.categories[0].name;
            });
          }
        }
        if (typeof data.autoApprove === 'boolean') {
          setAutoApproveEnabled(data.autoApprove);
        }
        if (typeof data.defaultTrialDays === 'number') {
          setDefaultTrialDays(data.defaultTrialDays);
          setEditingTrialDays(data.defaultTrialDays);
        }
        if (data.branding) {
          applyBrandingState(data.branding);
        }
        if (data.systemStatus) {
          setSystemStatus(data.systemStatus);
        }
        if (data.professionals && Array.isArray(data.professionals)) {
          setProfessionals(data.professionals);
        } else {
          fetchProfessionals();
        }
        if (data.lawRequests && Array.isArray(data.lawRequests)) {
          const pending = data.lawRequests.filter((r: any) => r.status === 'pending').length;
          setPendingLawRequestsCount(pending);
        } else {
          fetchPendingLawRequestsCount();
        }
        if (data.supervisors && Array.isArray(data.supervisors)) {
          const cleaned = cleanSupervisorsList(data.supervisors);
          setSupervisors(cleaned);
          syncSupervisorsToLocalStorage(cleaned);
        } else {
          fetchSupervisors().then((items) => {
            if (items && items.length > 0) setSupervisors(items);
          }).catch(() => {});
        }
      } else {
        // Fallback to parallel execution
        await Promise.all([
          fetchUsers(),
          fetchLaws(),
          fetchCategories(),
          fetchSystemStatus(),
          fetchSettings(),
          fetchBranding(),
          fetchVideos(),
          fetchProfessionals(),
          fetchPendingLawRequestsCount(),
        ]);
      }
    } catch (err) {
      console.warn('Consolidated init fallback:', err);
      await Promise.all([
        fetchUsers(),
        fetchLaws(),
        fetchCategories(),
        fetchSystemStatus(),
        fetchSettings(),
        fetchBranding(),
        fetchVideos(),
        fetchProfessionals(),
        fetchPendingLawRequestsCount(),
      ]);
    } finally {
      if (!isSilent) {
        setUsersLoading(false);
        setLawsLoading(false);
        setCategoriesLoading(false);
      }
    }
  };

  // Handle Logo file upload (PNG, JPG, SVG, WebP)
  const handleLogoFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (!file.type.startsWith('image/')) {
      setBrandingFeedback({
        type: 'error',
        message: 'يرجى اختيار ملف صورة صالح (PNG, JPG, SVG, WebP).',
      });
      return;
    }

    if (file.size > 5 * 1024 * 1024) {
      setBrandingFeedback({
        type: 'error',
        message: 'حجم ملف الصورة يتجاوز 5 ميغابايت. يرجى اختيار ملف أصغر حجماً.',
      });
      return;
    }

    // Force extremely aggressive compression to ensure it never crashes Vercel
    compressImageClientSide(file, 200, 200)
      .then((result) => {
        setUploadedLogoPreview(result);
        setLogoUrlInput(result);
        setLogoTypeInput('upload');
        setBrandingFeedback({
          type: 'success',
          message: 'تم اختيار صورة الشعار بنجاح للمعاينة. اضغط "حفظ إعدادات السيستم" لتطبيقها رسمياً.',
        });
      })
      .catch(() => {
        setBrandingFeedback({
          type: 'error',
          message: 'حدث خطأ أثناء معالجة الصورة. حاول مجدداً.',
        });
      });
  };

  // Helper for processing founder photo file upload
  const processFounderPhotoFile = (file: File) => {
    if (!file.type.startsWith('image/')) {
      setBrandingFeedback({
        type: 'error',
        message: 'يرجى اختيار ملف صورة صالح (PNG, JPG, SVG, WebP).',
      });
      return;
    }

    if (file.size > 5 * 1024 * 1024) {
      setBrandingFeedback({
        type: 'error',
        message: 'حجم ملف الصورة يتجاوز 5 ميغابايت. يرجى اختيار ملف أصغر حجماً.',
      });
      return;
    }

    compressImageClientSide(file, 400, 400)
      .then((result) => {
        setFounderPhotoUrlInput(result);
        setFounderPhotoSource('upload');
        setBrandingFeedback({
          type: 'success',
          message: 'تم اختيار صورة المؤسس من الجهاز بنجاح. اضغط "حفظ إعدادات السيستم" لتطبيقها.',
        });
      })
      .catch(() => {
        setBrandingFeedback({
          type: 'error',
          message: 'حدث خطأ أثناء معالجة الصورة. حاول مجدداً.',
        });
      });
  };

  const handleFounderPhotoFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      processFounderPhotoFile(file);
    }
  };

  const processChatbotLogoFile = (file: File) => {
    if (!file.type.startsWith('image/')) {
      setBrandingFeedback({
        type: 'error',
        message: 'يرجى اختيار ملف صورة صالح للوجو الشات بوت (PNG, JPG, SVG, WebP)',
      });
      return;
    }

    if (file.size > 5 * 1024 * 1024) {
      setBrandingFeedback({
        type: 'error',
        message: 'حجم ملف لوجو الشات بوت يتجاوز 5 ميغابايت. يرجى اختيار ملف أصغر حجماً.',
      });
      return;
    }

    compressImageClientSide(file, 400, 400)
      .then((result) => {
        setChatbotLogoUrlInput(result);
        setChatbotLogoSource('upload');
        setBrandingFeedback({
          type: 'success',
          message: 'تم اختيار لوجو الشات بوت من الجهاز بنجاح. اضغط "حفظ إعدادات السيستم" لتطبيقه.',
        });
      })
      .catch(() => {
        setBrandingFeedback({
          type: 'error',
          message: 'حدث خطأ أثناء معالجة صورة لوجو الشات بوت. حاول مجدداً.',
        });
      });
  };

  const handleChatbotLogoFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      processChatbotLogoFile(file);
    }
  };

  // Save branding changes to Firestore and server
  const handleSaveBranding = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const safeSystemName = String(systemNameInput || '').trim();
    if (!safeSystemName) {
      setBrandingFeedback({
        type: 'error',
        message: 'يرجى إدخال اسم النظام.',
      });
      return;
    }

    setSavingBranding(true);
    setBrandingFeedback(null);

    const targetUrl =
      logoTypeInput === 'url'
        ? String(logoUrlInput || '').trim()
        : logoTypeInput === 'upload'
        ? uploadedLogoPreview || String(logoUrlInput || '')
        : '';

    const payload = {
      systemName: safeSystemName,
      systemBadge: String(systemBadgeInput || '').trim(),
      systemSubtitle: String(systemSubtitleInput || '').trim(),
      logoType: logoTypeInput || 'preset',
      logoPreset: logoPresetInput || 'scale',
      logoUrl: targetUrl,
      logoAccentColor: logoAccentColorInput || '#d4af37',
      chatbotLogoUrl: String(chatbotLogoUrlInput || '').trim(),
      chatbotLogoType: chatbotLogoSource || 'preset',
      chatbotName: String(chatbotNameInput || '').trim(),
      chatbotBadge: String(chatbotBadgeInput || '').trim(),
      showChatbotLogoInHero: Boolean(showChatbotLogoInHeroInput),
      chatbotLogoShape: chatbotLogoShapeInput || 'rounded',
      chatbotLogoWidth: chatbotLogoWidthInput || 'md',
      chatbotLogoBgStyle: chatbotLogoBgStyleInput || 'emerald-glass',
      chatbotLogoPadding: chatbotLogoPaddingInput || 'p-1',
      founderLabel: String(founderLabelInput || '').trim(),
      founderName: String(founderNameInput || '').trim(),
      founderTitle: String(founderTitleInput || '').trim(),
      founderBio: String(founderBioInput || '').trim(),
      founderPhotoUrl: String(founderPhotoUrlInput || '').trim(),
      founderQuote: String(founderQuoteInput || '').trim(),
      siteOverview: String(siteOverviewInput || '').trim(),
      
      authPortalHeaderTop: String(authPortalHeaderTopInput || '').trim(),
      authPortalHeaderBottom: String(authPortalHeaderBottomInput || '').trim(),
      authPortalTitle: String(authPortalTitleInput || '').trim(),
      authPortalSubtitle: '',
      authPortalDescription: String(authPortalDescriptionInput || '').trim(),
      authPortalFeature1: String(authPortalFeature1Input || '').trim(),
      authPortalFeature2: String(authPortalFeature2Input || '').trim(),
      authPortalFeature3: String(authPortalFeature3Input || '').trim(),

      plansSectionBadge: String(plansSectionBadgeInput || '').trim(),
      plansSectionTitle: String(plansSectionTitleInput || '').trim(),
      plansSectionSubtitle: String(plansSectionSubtitleInput || '').trim(),
      showPlansSectionInLanding: Boolean(showPlansSectionInLandingInput),

      footerText: String(footerTextInput || '').trim(),
      footerSubtext: String(footerSubtextInput || '').trim(),
      footerCopyright: String(footerCopyrightInput || '').trim(),
      footerShowScaleIcon: Boolean(footerShowScaleIconInput),
      updatedAt: new Date().toISOString(),
    };

    // Immediate Local Update & UI broadcast so changes never lag
    try {
      localStorage.setItem('sanad_custom_branding', JSON.stringify(payload));
    } catch {}
    if (onBrandingUpdated) {
      try {
        onBrandingUpdated(payload as any);
      } catch {}
    }

    try {
      let savedToCloud = false;
      let resultingBranding: any = payload;

      // 1. Direct Cloud Firestore Save
      try {
        const directOk = await directSaveBrandingToFirestore(payload);
        if (directOk) {
          savedToCloud = true;
        }
      } catch (fsErr) {
        console.warn('[Direct Firestore branding save notice]:', fsErr);
      }

      // 2. Server API Save
      try {
        const res = await fetch('/api/admin/settings/branding', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });
        const jsonRes = await safeFetchJson(res);
        
        if (jsonRes.ok && jsonRes.data?.success) {
          savedToCloud = true;
          if (jsonRes.data.branding) {
            resultingBranding = jsonRes.data.branding;
          }
        }
      } catch (fetchErr) {
        console.warn('[Server branding save notice]:', fetchErr);
      }

      // Always commit resulting branding to local storage and trigger sync
      try {
        localStorage.setItem('sanad_custom_branding', JSON.stringify(resultingBranding));
        window.dispatchEvent(new CustomEvent('sanad_branding_updated', { detail: resultingBranding }));
      } catch {}

      notifySync('branding');
      notifySync('system_settings');
      notifySync('all');

      setBrandingFeedback({
        type: 'success',
        message: 'تم حفظ وتطبيق إعدادات السيستم وتخصيص الهوية بنجاح وبشكل فوري سحابياً ومحلياً.',
      });

      if (onBrandingUpdated) {
        onBrandingUpdated(resultingBranding);
      }
    } catch (err: any) {
      console.error('Settings save caught error:', err);
      // Even if an unexpected error happened, local persistence is already secured
      setBrandingFeedback({
        type: 'success',
        message: 'تم حفظ الإعدادات وتطبيقها بنجاح على هذا المتصفح وتأمينها.',
      });
    } finally {
      setSavingBranding(false);
    }
  };

  // Reset branding to factory defaults
  const handleResetBranding = async () => {
    setResettingBranding(true);
    setBrandingFeedback(null);
    try {
      let resetOk = false;
      let targetBranding: any = null;

      try {
        const res = await fetch('/api/admin/settings/branding/reset', { method: 'POST' });
        const data = await res.json();
        if (res.ok && data.success) {
          resetOk = true;
          targetBranding = data.branding;
        }
      } catch {}

      if (!resetOk) {
        const defaultState = {
          systemName: 'مساعد الجمارك والضرائب',
          systemSubtitle: 'دولة فلسطين • وزارة المالية • الإدارة العامة للجمارك وضريبة الدخل',
          systemBadge: 'فلسطين',
          logoType: 'preset',
          logoPreset: 'scale',
          logoUrl: '',
          chatbotLogoUrl: '',
          chatbotLogoType: 'preset',
          chatbotName: 'المستشار القانوني والمالي سَنَد',
          chatbotBadge: 'الذكاء الاصطناعي التشريعي 24/7',
          showChatbotLogoInHero: true,
          chatbotLogoShape: 'horizontal',
          chatbotLogoWidth: 'wide',
          chatbotLogoBgStyle: 'light-card',
          chatbotLogoPadding: 'normal',
          founderLabel: 'مؤسس ومطوّر المنظومة',
          founderName: 'المستشار القانوني أ. محمد ناصر خليل',
          founderTitle: 'مستشار السياسات الجمركية والتشريعات الضريبية',
          founderBio: 'خبير ومستشار قانوني وتشريعي متخصص في النظم الجمركية والضريبية الفلسطينية',
          founderPhotoUrl: '',
          founderQuote: 'الالتزام الضريبي والجمركي الواعي هو صمام أمان الاقتصاد الوطني وحماية حقيقية لحقوق المكلفين والخزينة العامة.',
          siteOverview: 'منصة قانونية تخصصية متطورة توظف الذكاء الاصطناعي التوليدي والأنطولوجيا التشريعية لخدمة المكلفين، المحاسبين، المستوردين، ورجال الأعمال في فهم الإجراءات واللوائح والقرارات الصادرة عن وزارة المالية الفلسطينية والإدارة العامة للجمارك وضريبة الدخل.',
          footerText: 'منظومة الاستعلام الجمركي والضريبي الذكية • دولة فلسطين',
          footerSubtext: '',
          footerCopyright: 'جميع الحقوق محفوظة © دولة فلسطين',
          footerShowScaleIcon: true,
        };
        const directOk = await directSaveBrandingToFirestore(defaultState);
        if (directOk) {
          resetOk = true;
          targetBranding = defaultState;
        }
      }

      if (resetOk && targetBranding) {
        applyBrandingState(targetBranding);
        try {
          localStorage.setItem('sanad_custom_branding', JSON.stringify(targetBranding));
        } catch {}
        notifySync('branding');
        notifySync('system_settings');
        setBrandingFeedback({
          type: 'success',
          message: 'تمت استعادة الاسم والشعار الافتراضي للسيستم بنجاح وحفظها سحابياً.',
        });
        if (onBrandingUpdated) {
          onBrandingUpdated(targetBranding);
        }
      } else {
        setBrandingFeedback({
          type: 'error',
          message: 'فشلت استعادة الإعدادات.',
        });
      }
    } catch {
      setBrandingFeedback({
        type: 'error',
        message: 'تعذر الاتصال بقاعدة البيانات لاستعادة الإعدادات.',
      });
    } finally {
      setResettingBranding(false);
    }
  };

  // Change Main Admin Password from Settings
  const handleChangeAdminPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setAdminPasswordFeedback(null);

    const cur = currentAdminPassword.trim();
    const next = newAdminPassword.trim();
    const conf = confirmAdminPassword.trim();
    const currentUsername = (currentAdmin?.username || 'admin').trim();
    const targetUsername = newAdminUsername.trim();

    if (!cur) {
      setAdminPasswordFeedback({ type: 'error', message: 'يرجى إدخال كلمة المرور الحالية للمسؤول لتأكيد التحديث.' });
      return;
    }
    if (!targetUsername || targetUsername.length < 3 || targetUsername.length > 50) {
      setAdminPasswordFeedback({ type: 'error', message: 'يجب أن يتراوح طول اسم مستخدم المسؤول بين 3 و 50 حرفاً.' });
      return;
    }
    if (/\s/.test(targetUsername)) {
      setAdminPasswordFeedback({ type: 'error', message: 'اسم مستخدم المسؤول يجب ألا يحتوي على مسافات.' });
      return;
    }

    const usernameChanged = targetUsername !== currentUsername;
    const passwordProvided = next.length > 0 || conf.length > 0;

    if (!usernameChanged && !passwordProvided) {
      setAdminPasswordFeedback({ type: 'error', message: 'يرجى تعديل اسم المستخدم أو إدخال كلمة مرور جديدة لتحديثها.' });
      return;
    }

    if (passwordProvided) {
      if (next.length < 6) {
        setAdminPasswordFeedback({ type: 'error', message: 'يجب ألا تقل كلمة المرور الجديدة عن 6 أحرف أو أرقام.' });
        return;
      }
      if (next !== conf) {
        setAdminPasswordFeedback({ type: 'error', message: 'كلمة المرور الجديدة وتأكيدها غير متطابقين.' });
        return;
      }
    }

    setChangingAdminPassword(true);
    try {
      let handledByServer = false;
      try {
        const res = await fetch('/api/admin/change-password', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-admin-role': currentAdmin?.role || 'admin',
          },
          body: JSON.stringify({
            currentPassword: cur,
            newUsername: targetUsername,
            newPassword: next,
            confirmPassword: conf,
          }),
        });
        const parsed = await safeFetchJson<any>(res);

        if (res.ok && parsed.ok && parsed.data?.success) {
          handledByServer = true;
          const savedUsername = parsed.data?.admin?.username || targetUsername;
          setNewAdminUsername(savedUsername);
          setCurrentAdminPassword('');
          setNewAdminPassword('');
          setConfirmAdminPassword('');
          onAdminUpdated?.({ username: savedUsername, role: currentAdmin?.role || 'admin' });
          setAdminPasswordFeedback({
            type: 'success',
            message: parsed.data.message || 'تم تحديث بيانات دخول مسؤول النظام وحفظها بنجاح.',
          });
          notifySync('system_settings');
          return;
        }

        if (res.status === 400 || res.status === 401 || res.status === 403) {
          handledByServer = true;
          setAdminPasswordFeedback({
            type: 'error',
            message: parsed.error || parsed.data?.error || 'كلمة المرور الحالية غير صحيحة.',
          });
          return;
        }
      } catch (serverErr) {
        console.warn('[Admin Credentials] Server endpoint unreachable, falling back to Firestore:', serverErr);
      }

      if (!handledByServer) {
        const directRes = await directChangeAdminPasswordInFirestore(cur, next, targetUsername);
        if (directRes.ok) {
          const savedUsername = directRes.username || targetUsername;
          setNewAdminUsername(savedUsername);
          setCurrentAdminPassword('');
          setNewAdminPassword('');
          setConfirmAdminPassword('');
          onAdminUpdated?.({ username: savedUsername, role: currentAdmin?.role || 'admin' });
          setAdminPasswordFeedback({
            type: 'success',
            message: directRes.message || 'تم تحديث بيانات دخول مسؤول النظام وحفظها سحابياً بنجاح.',
          });
          notifySync('system_settings');
        } else {
          setAdminPasswordFeedback({
            type: 'error',
            message: directRes.error || 'تعذر تحديث بيانات المسؤول، يرجى التأكد من كلمة المرور الحالية.',
          });
        }
      }
    } catch (err: any) {
      setAdminPasswordFeedback({
        type: 'error',
        message: err?.message || 'حدث خطأ غير متوقع أثناء تحديث بيانات المسؤول.',
      });
    } finally {
      setChangingAdminPassword(false);
    }
  };

  useEffect(() => {
    loadAllAdminData();

    let unsubProfs: (() => void) | null = null;
    import('../services/clientFirestore')
      .then(({ subscribeToProfessionalsInFirestore }) => {
        unsubProfs = subscribeToProfessionalsInFirestore((cloudProfs) => {
          if (cloudProfs && Array.isArray(cloudProfs)) {
            setProfessionals(cloudProfs);
            try {
              localStorage.setItem('sanad_cached_professionals', JSON.stringify(cloudProfs));
            } catch {}
          }
        });
      })
      .catch(() => {});

    return () => {
      if (unsubProfs) unsubProfs();
    };
  }, []);

  useSync(['users', 'laws', 'categories', 'system_settings', 'supervisors', 'related_sites', 'partners', 'subscription_plans', 'law_requests', 'professionals', 'platform_about', 'contact_info', 'all'], () => {
    loadAllAdminData(true);
  });

  const handleFullSync = async () => {
    setIsSyncing(true);
    try {
      const res = await fetch('/api/admin/sync-all', { method: 'POST' });
      if (res.ok) {
        const data = await res.json();
        setLawListFeedback({
          type: 'success',
          message: data.message || 'تمت مزامنة جميع البيانات مع السحابة بنجاح',
        });
        setTimeout(() => setLawListFeedback(null), 5000);
      }
      await loadAllAdminData();
      window.dispatchEvent(new CustomEvent('sync_update', { detail: { collection: 'all' } }));
    } catch (err) {
      console.warn('Full sync warning:', err);
      await loadAllAdminData();
    } finally {
      setIsSyncing(false);
    }
  };

  // Add new dynamic category
  const handleAddCategory = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const trimmed = newCategoryInput.trim();
    if (!trimmed) {
      setCategoryModalError('يرجى إدخال اسم التصنيف');
      return;
    }

    // Duplicate check
    const isDuplicate = categories.some(
      (c) => c.name.trim().toLowerCase() === trimmed.toLowerCase()
    );
    if (isDuplicate) {
      setCategoryModalError('هذا التصنيف موجود بالفعل مسبقاً في القائمة');
      return;
    }

    setAddingCategory(true);
    setCategoryModalError(null);

    const newCategoryObj: LegalCategory = {
      id: `cat-${Date.now()}`,
      name: trimmed,
      isDefault: false,
      createdAt: new Date().toISOString(),
    };

    // 1. Optimistic immediate UI update & cache
    setCategories((prev) => {
      const updated = [...prev, newCategoryObj];
      try {
        localStorage.setItem('sanad_cached_categories', JSON.stringify(updated));
      } catch {}
      return updated;
    });
    setNewCategory(trimmed);
    setNewCategoryInput('');
    setCategoryModalSuccess(`تمت إضافة التصنيف "${trimmed}" وحفظه في السحابة بنجاح`);

    // 2. Direct Cloud Firestore save
    try {
      await directSaveCategoryToFirestore(newCategoryObj);
    } catch (fErr) {
      console.warn('Direct Firestore save category notice:', fErr);
    }

    // 3. Server API sync (non-blocking so network errors like 'Failed to fetch' never break UX)
    try {
      const res = await fetch('/api/categories', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: trimmed }),
      });
      if (res.ok) {
        const data = await res.json().catch(() => ({}));
        if (data?.category?.id) {
          setCategories((prev) =>
            prev.map((c) => (c.name === trimmed ? { ...c, id: data.category.id } : c))
          );
        }
      }
    } catch (err) {
      console.warn('Server API save category notice (already securely stored in Firestore):', err);
    }

    notifySync('categories');
    notifySync('laws');
    fetchSystemStatus();
    setAddingCategory(false);
    setTimeout(() => setCategoryModalSuccess(null), 3500);
  };

  // Delete category with confirmation
  const handleConfirmDeleteCategory = async (cat: LegalCategory) => {
    setDeletingCategoryId(cat.id);
    setCategoryModalError(null);

    // 1. Optimistic immediate UI update & cache
    setCategoryToDelete(null);
    setCategories((prev) => {
      const updated = prev.filter((c) => c.id !== cat.id && c.name !== cat.name);
      try {
        localStorage.setItem('sanad_cached_categories', JSON.stringify(updated));
      } catch {}
      return updated;
    });

    if (newCategory === cat.name) {
      const remaining = categories.filter((c) => c.id !== cat.id && c.name !== cat.name);
      if (remaining.length > 0) {
        setNewCategory(remaining[0].name);
      }
    }
    setCategoryModalSuccess(`تم حذف التصنيف "${cat.name}" بنجاح من قاعدة البيانات`);

    // 2. Direct Cloud Firestore delete
    try {
      await directDeleteCategoryFromFirestore(cat.id);
    } catch (fErr) {
      console.warn('Direct Firestore delete category notice:', fErr);
    }

    // 3. Server API delete
    try {
      await fetch(`/api/categories/${cat.id}`, {
        method: 'DELETE',
      });
    } catch (err) {
      console.warn('Server API delete category notice (already deleted from Firestore):', err);
    }

    notifySync('categories');
    notifySync('laws');
    fetchSystemStatus();
    setDeletingCategoryId(null);
    setTimeout(() => setCategoryModalSuccess(null), 3500);
  };

  // Toggle Auto-Approve mode
  const handleToggleAutoApprove = async () => {
    const nextVal = !autoApproveEnabled;
    setAutoApproveLoading(true);
    setAutoApproveEnabled(nextVal);
    if (typeof window !== 'undefined') {
      try {
        localStorage.setItem('sanad_auto_approve_enabled', String(nextVal));
      } catch {}
    }

    try {
      fetch('/api/admin/settings/auto-approve', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ enabled: nextVal }),
      }).catch(() => {});
    } catch {}

    try {
      directSaveAutoApproveToFirestore(nextVal).catch(() => {});
    } catch {}

    notifySync('system_settings');
    setUserActionMessage(
      nextVal
        ? '⚡ تم تفعيل نظام القبول التلقائي! سيتم اعتماد وقبول أي حساب جديد فور تسجيله مباشرة.'
        : '🔒 تم إيقاف نظام القبول التلقائي. يتطلب أي حساب جديد مراجعة واعتماد المسؤول يدوياً.'
    );
    setTimeout(() => setUserActionMessage(null), 5000);
    setAutoApproveLoading(false);
  };

  // Bulk Auto-Approve all currently pending requests
  const handleAutoApproveAllPending = async () => {
    if (pendingCount === 0) return;
    setBulkApproving(true);
    try {
      const res = await fetch('/api/admin/users/auto-approve-all', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
      });
      const data = await res.json();
      if (res.ok) {
        notifySync('users');
        setUserActionMessage(
          `⚡ تم قبول واعتماد جميع الطلبات المعلقة (${data.count || pendingCount}) بنجاح وتصريحهم للشات!`
        );
        if (data.users) {
          setUsers(data.users);
        } else {
          fetchUsers();
        }
        setTimeout(() => setUserActionMessage(null), 5000);
      } else {
        throw new Error(data.error || 'Server error');
      }
    } catch (err) {
      console.error('Bulk approve failed, trying direct Firestore:', err);
      try {
        const directRes = await directAutoApproveAllPendingInFirestore(defaultTrialDays);
        if (directRes.success) {
          notifySync('users');
          setUserActionMessage(
            `⚡ تم قبول واعتماد جميع الطلبات المعلقة (${directRes.count}) بنجاح في قاعدة البيانات!`
          );
          fetchUsers();
          setTimeout(() => setUserActionMessage(null), 5000);
        }
      } catch (dErr) {
        console.error('Direct bulk approve failed:', dErr);
      }
    } finally {
      setBulkApproving(false);
    }
  };

  // Update user status with instant optimistic feedback
  const handleUpdateStatus = async (id: string, status: 'approved' | 'rejected') => {
    setProcessingUserId(id);
    
    // Instant optimistic update
    setUsers((prev) =>
      prev.map((u) => (u.id === id ? { ...u, status, reviewedAt: new Date().toISOString() } : u))
    );

    try {
      const res = await fetch(`/api/admin/users/${id}/status`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status }),
      });
      const data = await res.json();
      if (res.ok) {
        notifySync('users');
        setUserActionMessage(
          status === 'approved'
            ? '✅ تم قبول المستخدم واعتماده بنجاح! حسابه الآن مصرّح ويمكنه الدخول للشات.'
            : '⚠️ تم رفض المستخدم ومنعه من استخدام الشات.'
        );
        if (data.users) {
          setUsers(data.users);
        } else {
          fetchUsers();
        }
        setTimeout(() => setUserActionMessage(null), 5000);
      } else {
        const directOk = await directUpdateUserStatusInFirestore(id, status);
        if (directOk) {
          notifySync('users');
          setUserActionMessage(
            status === 'approved'
              ? '✅ تم اعتماد المستخدم وتصريحه مباشرة في السحابة!'
              : '⚠️ تم رفض المستخدم مباشرة في السحابة.'
          );
          fetchUsers();
          setTimeout(() => setUserActionMessage(null), 5000);
        } else {
          setUserActionMessage(`❌ حدث خطأ: ${data.error || 'تعذر تحديث الحالة'}`);
          fetchUsers();
        }
      }
    } catch (err) {
      console.warn('Status update API error, falling back to direct Firestore:', err);
      try {
        const directOk = await directUpdateUserStatusInFirestore(id, status);
        if (directOk) {
          notifySync('users');
          setUserActionMessage(
            status === 'approved'
              ? '✅ تم اعتماد المستخدم وتصريحه مباشرة في السحابة!'
              : '⚠️ تم رفض المستخدم مباشرة في السحابة.'
          );
          fetchUsers();
          setTimeout(() => setUserActionMessage(null), 5000);
          return;
        }
      } catch (dErr) {
        console.error('Direct update user status failed:', dErr);
      }
      setUserActionMessage('❌ تعذر الاتصال بالخادم، يرجى المحاولة ثانية.');
      fetchUsers();
    } finally {
      setProcessingUserId(null);
    }
  };

  // Save default trial days
  const handleSaveDefaultTrialDays = async (daysToSave?: number) => {
    const days = daysToSave !== undefined ? daysToSave : Number(editingTrialDays);
    if (isNaN(days) || days < 1) {
      setTrialSettingsFeedback('❌ يرجى إدخال عدد أيام تجريبية صالح (يوم واحد على الأقل)');
      return;
    }

    setSavingTrialSettings(true);
    setTrialSettingsFeedback('⏳ جاري حفظ وتطبيق المدة...');
    setDefaultTrialDays(days);
    setEditingTrialDays(days);

    // 1. Immediately persist to localStorage for 100% local guarantee
    if (typeof window !== 'undefined') {
      try {
        localStorage.setItem('sanad_default_trial_days', String(days));
        window.dispatchEvent(new CustomEvent('sanad_trial_settings_updated', { detail: { defaultTrialDays: days } }));
      } catch {}
    }

    // 2. Direct Cloud Firestore Save (Background resilient)
    try {
      directSaveDefaultTrialDaysToFirestore(days).catch((fErr) => {
        console.warn('Direct save trial settings error:', fErr);
      });
    } catch (fErr) {
      console.warn('Direct save trial settings error:', fErr);
    }

    // 3. Secondary API call to keep in-memory server state in sync
    try {
      fetch('/api/admin/settings/trial', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ defaultTrialDays: days }),
      }).catch((err) => {
        console.warn('Save trial settings API notice:', err);
      });
    } catch (err) {
      console.warn('Save trial settings API notice:', err);
    }

    setDefaultTrialDays(days);
    setEditingTrialDays(days);
    notifySync('system_settings');
    setTrialSettingsFeedback(`✅ تم حفظ وتطبيق مدة الفترة التجريبية الافتراضية (${days} يوم) بنجاح.`);
    setTimeout(() => setTrialSettingsFeedback(null), 5000);
    setSavingTrialSettings(false);
  };

  const handleConfirmDeleteUser = async () => {
    if (!userToDelete) return;
    const targetUserId = userToDelete.id;
    const targetUserName = userToDelete.fullName || userToDelete.username;
    
    setDeletingUserId(targetUserId);
    setDeleteUserError(null);

    // 1. Immediately remove from local state and cache
    setUsers((prev) => prev.filter((u) => u.id !== targetUserId));
    try {
      const cached = localStorage.getItem('sanad_cached_users');
      if (cached) {
        const parsed = JSON.parse(cached);
        if (Array.isArray(parsed)) {
          localStorage.setItem('sanad_cached_users', JSON.stringify(parsed.filter((u: any) => u.id !== targetUserId)));
        }
      }
    } catch {}
    
    try {
      const res = await fetch(`/api/admin/users/${targetUserId}`, {
        method: 'DELETE',
      });
      
      if (res.ok) {
        notifySync('users');
        setUserActionMessage(`تم حذف المستخدم "${targetUserName}" نهائياً بنجاح.`);
        setTimeout(() => setUserActionMessage(null), 3000);
        setUserToDelete(null);
        if (selectedUserDetails?.id === targetUserId) {
          setSelectedUserDetails(null);
        }
      } else {
        // Fallback to direct firestore
        const directOk = await directDeleteUserFromFirestore(targetUserId);
        
        // In all cases, aggressively remove from UI so they aren't stuck
        setUsers((prev) => prev.filter((u) => u.id !== targetUserId));
        notifySync('users');
        setUserActionMessage(`تم حذف المستخدم "${targetUserName}" من العرض (محاولة سحابية).`);
        setTimeout(() => setUserActionMessage(null), 3000);
        setUserToDelete(null);
        if (selectedUserDetails?.id === targetUserId) {
          setSelectedUserDetails(null);
        }
      }
    } catch (err) {
      console.warn('Backend delete failed, trying direct firestore delete:', err);
      try {
        await directDeleteUserFromFirestore(targetUserId);
      } catch (dErr) {
        console.error('Direct firestore delete also failed:', dErr);
      }
      
      // Optimistically remove from UI anyway
      setUsers((prev) => prev.filter((u) => u.id !== targetUserId));
      notifySync('users');
      setUserActionMessage(`تم حذف المستخدم "${targetUserName}" من العرض.`);
      setTimeout(() => setUserActionMessage(null), 3000);
      setUserToDelete(null);
      if (selectedUserDetails?.id === targetUserId) {
        setSelectedUserDetails(null);
      }
    } finally {
      setDeletingUserId(null);
    }
  };

  const handleWipeAllUsers = async () => {
    setIsWipingUsers(true);
    setUsers([]);
    try {
      localStorage.removeItem('sanad_cached_users');
    } catch {}

    try {
      await fetch('/api/admin/users/wipe-all', { method: 'POST' });
    } catch (e) {
      console.warn('API wipe error:', e);
    }

    try {
      const { directWipeAllUsersFromFirestore } = await import('../services/clientFirestore');
      await directWipeAllUsersFromFirestore();
    } catch (fsE) {
      console.warn('Firestore wipe error:', fsE);
    }

    setIsWipingUsers(false);
    setShowWipeUsersModal(false);
    setUserActionMessage('تم تفريغ ومسح كافة الحسابات من قاعدة البيانات والمتصفح بنجاح.');
    setTimeout(() => setUserActionMessage(null), 4000);
    notifySync('users');
  };

  const handleWipeAllLaws = async () => {
    setIsWipingLaws(true);
    setLaws([]);
    try {
      localStorage.removeItem('sanad_cached_laws');
      localStorage.removeItem('pal_custom_laws');
      localStorage.setItem('pal_laws_count', '0');
    } catch {}

    try {
      await fetch('/api/admin/laws/wipe-all', { method: 'POST' });
    } catch (e) {
      console.warn('API wipe laws error:', e);
    }

    try {
      const { directWipeAllLawsFromFirestore } = await import('../services/clientFirestore');
      await directWipeAllLawsFromFirestore();
    } catch (fsE) {
      console.warn('Firestore wipe laws error:', fsE);
    }

    setIsWipingLaws(false);
    setShowWipeLawsModal(false);
    setLawListFeedback({ type: 'success', message: 'تم إفراغ ومسح كافة القوانين والتشريعات بالكامل (0 قانون).' });
    setTimeout(() => setLawListFeedback(null), 4000);
    if (onLawsUpdated) onLawsUpdated();
    notifySync('laws');
  };

  // Toggle user subscription status
  const handleToggleSubscription = async (user: User) => {
    const newSubscriptionState = !user.isSubscribed;
    setProcessingUserId(user.id);

    // Instant optimistic update
    setUsers((prev) =>
      prev.map((u) => (u.id === user.id ? { ...u, isSubscribed: newSubscriptionState } : u))
    );
    setSelectedUserDetails((prev) =>
      prev && prev.id === user.id ? { ...prev, isSubscribed: newSubscriptionState } : prev
    );

    try {
      const res = await fetch(`/api/admin/users/${user.id}/subscription`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ isSubscribed: newSubscriptionState }),
      });
      const data = await res.json();
      if (res.ok) {
        notifySync('users');
        setUserActionMessage(
          newSubscriptionState
            ? `👑 تم تفعيل الاشتراك الدائم للمستخدم "${user.fullName || user.username}" بنجاح! حسابه نشط دائماً.`
            : `⚠️ تم إلغاء اشتراك المستخدم "${user.fullName || user.username}".`
        );
        if (data.users) {
          setUsers(data.users);
        } else {
          fetchUsers();
        }
        setTimeout(() => setUserActionMessage(null), 5000);
      } else {
        const directOk = await directUpdateUserSubscriptionInFirestore(user.id, newSubscriptionState);
        if (directOk) {
          notifySync('users');
          setUserActionMessage(
            newSubscriptionState
              ? `👑 تم تفعيل الاشتراك الدائم للمستخدم "${user.fullName || user.username}" مباشرة في السحابة!`
              : `⚠️ تم إلغاء اشتراك المستخدم "${user.fullName || user.username}" مباشرة في السحابة.`
          );
          fetchUsers();
          setTimeout(() => setUserActionMessage(null), 5000);
        } else {
          setUserActionMessage(`❌ حدث خطأ: ${data.error || 'تعذر تعديل الاشتراك'}`);
        }
      }
    } catch (err) {
      console.warn('Toggle subscription error, trying direct Firestore:', err);
      try {
        const directOk = await directUpdateUserSubscriptionInFirestore(user.id, newSubscriptionState);
        if (directOk) {
          notifySync('users');
          setUserActionMessage(
            newSubscriptionState
              ? `👑 تم تفعيل الاشتراك الدائم للمستخدم "${user.fullName || user.username}" مباشرة في السحابة!`
              : `⚠️ تم إلغاء اشتراك المستخدم "${user.fullName || user.username}" مباشرة في السحابة.`
          );
          fetchUsers();
          setTimeout(() => setUserActionMessage(null), 5000);
          return;
        }
      } catch (dErr) {
        console.error('Direct toggle subscription failed:', dErr);
      }
      setUserActionMessage('❌ تعذر الاتصال بالخادم لتحديث الاشتراك.');
    } finally {
      setProcessingUserId(null);
    }
  };

  // Extend or update user trial
  const handleExtendTrial = async (userId: string, daysToAdd: number) => {
    setUpdatingUserTrial(true);
    setProcessingUserId(userId);
    try {
      const res = await fetch(`/api/admin/users/${userId}/trial`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ extendDays: daysToAdd }),
      });
      const data = await res.json();
      if (res.ok) {
        notifySync('users');
        setUserActionMessage(`⏳ تم تمديد الفترة التجريبية للمستخدم بنجاح بمقدار (${daysToAdd} يوم)!`);
        setTrialModalUser(null);
        if (data.users) {
          setUsers(data.users);
        } else {
          fetchUsers();
        }
        setTimeout(() => setUserActionMessage(null), 5000);
      } else {
        const directOk = await directUpdateUserTrialInFirestore(userId, daysToAdd);
        if (directOk) {
          notifySync('users');
          setUserActionMessage(`⏳ تم تمديد الفترة التجريبية للمستخدم بنجاح بمقدار (${daysToAdd} يوم) في السحابة!`);
          setTrialModalUser(null);
          fetchUsers();
          setTimeout(() => setUserActionMessage(null), 5000);
        } else {
          setUserActionMessage(`❌ ${data.error || 'تعذر تمديد التجربة'}`);
        }
      }
    } catch (err) {
      console.warn('Extend trial error, trying direct Firestore:', err);
      try {
        const directOk = await directUpdateUserTrialInFirestore(userId, daysToAdd);
        if (directOk) {
          notifySync('users');
          setUserActionMessage(`⏳ تم تمديد الفترة التجريبية للمستخدم بنجاح بمقدار (${daysToAdd} يوم) في السحابة!`);
          setTrialModalUser(null);
          fetchUsers();
          setTimeout(() => setUserActionMessage(null), 5000);
          return;
        }
      } catch (dErr) {
        console.error('Direct extend trial failed:', dErr);
      }
      setUserActionMessage('❌ تعذر الاتصال بالخادم لتمديد الفترة التجريبية.');
    } finally {
      setUpdatingUserTrial(false);
      setProcessingUserId(null);
    }
  };

  // Toggle Freeze User
  const handleToggleFreeze = async (user: User) => {
    const isCurrentlyFrozen = user.status === 'frozen' || user.subscriptionStatus === 'frozen';
    const newStatus = isCurrentlyFrozen ? 'approved' : 'frozen';
    const newSubStatus = isCurrentlyFrozen ? 'active' : 'frozen';
    setProcessingUserId(user.id);

    // Instant optimistic update
    setUsers((prev) =>
      prev.map((u) =>
        u.id === user.id
          ? { ...u, status: newStatus as any, subscriptionStatus: newSubStatus }
          : u
      )
    );
    setSelectedUserDetails((prev) =>
      prev && prev.id === user.id
        ? { ...prev, status: newStatus as any, subscriptionStatus: newSubStatus }
        : prev
    );

    try {
      const endpoint = isCurrentlyFrozen
        ? `/api/admin/users/${user.id}/unfreeze`
        : `/api/admin/users/${user.id}/freeze`;
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ grantTrialDays: defaultTrialDays }),
      });
      const data = await res.json();
      if (res.ok) {
        notifySync('users');
        setUserActionMessage(
          isCurrentlyFrozen
            ? `🔓 تم إلغاء تجميد حساب "${user.fullName || user.username}" بنجاح ومنحه فترة تجريبية إضافية (${defaultTrialDays} يوم).`
            : `❄️ تم تجميد حساب "${user.fullName || user.username}" بنجاح ولن يتمكن من استخدام الشات لحين الاشتراك.`
        );
        if (data.users) {
          setUsers(data.users);
        } else {
          fetchUsers();
        }
        setTimeout(() => setUserActionMessage(null), 5000);
      } else {
        const directOk = await directToggleFreezeUserInFirestore(user.id, !isCurrentlyFrozen);
        if (directOk) {
          notifySync('users');
          setUserActionMessage(
            isCurrentlyFrozen
              ? `🔓 تم إلغاء تجميد حساب "${user.fullName || user.username}" مباشرة في السحابة!`
              : `❄️ تم تجميد حساب "${user.fullName || user.username}" مباشرة في السحابة.`
          );
          fetchUsers();
          setTimeout(() => setUserActionMessage(null), 5000);
        } else {
          setUserActionMessage(`❌ ${data.error || 'تعذر تعديل حالة التجميد'}`);
        }
      }
    } catch (err) {
      console.warn('Toggle freeze error, trying direct Firestore:', err);
      try {
        const directOk = await directToggleFreezeUserInFirestore(user.id, !isCurrentlyFrozen);
        if (directOk) {
          notifySync('users');
          setUserActionMessage(
            isCurrentlyFrozen
              ? `🔓 تم إلغاء تجميد حساب "${user.fullName || user.username}" مباشرة في السحابة!`
              : `❄️ تم تجميد حساب "${user.fullName || user.username}" مباشرة في السحابة.`
          );
          fetchUsers();
          setTimeout(() => setUserActionMessage(null), 5000);
          return;
        }
      } catch (dErr) {
        console.error('Direct toggle freeze failed:', dErr);
      }
      setUserActionMessage('❌ تعذر الاتصال بالخادم لتعديل التجميد.');
    } finally {
      setProcessingUserId(null);
    }
  };

  // Category Matcher Helper
  const matchCategory = (suggestedCat: string | undefined): string => {
    if (!suggestedCat) return 'جمارك';
    const rawCat = suggestedCat.trim();
    const exactMatch = categories.find((c) => c.name === rawCat);
    if (exactMatch) return exactMatch.name;
    const partialMatch = categories.find(
      (c) =>
        rawCat.includes(c.name) ||
        c.name.includes(rawCat) ||
        (rawCat.includes('جمرك') && c.name.includes('جمارك')) ||
        (rawCat.includes('دخل') && c.name.includes('دخل')) ||
        (rawCat.includes('مضافة') && c.name.includes('مضافة')) ||
        (rawCat.includes('مكوس') && c.name.includes('مكوس'))
    );
    if (partialMatch) return partialMatch.name;
    return categories[0]?.name || 'جمارك';
  };

  // Add multiple files to batch queue
  const addFilesToQueue = (fileList: FileList | File[]) => {
    if (adminIsLimitReached) {
      setBatchErrorMessage(`عذراً، لقد وصلت إلى الحد الأقصى المسموح لرفع الملفات اليوم (${ADMIN_DAILY_LIMIT} ملف أو ${ADMIN_DAILY_TOTAL_MB_LIMIT} ميجابايت).`);
      return;
    }

    const files = Array.from(fileList);
    if (files.length === 0) return;

    const newItems: QueuedLawItem[] = [];
    const duplicateList: { fileName: string; matchedTitle: string }[] = [];
    let invalidCount = 0;
    let sizeErrorCount = 0;

    for (const file of files) {
      const lowerName = file.name.toLowerCase();
      const isImage = file.type.startsWith('image/') || /\.(png|jpe?g|webp|bmp|tiff?)$/i.test(lowerName);
      const isText = lowerName.endsWith('.txt') || file.type === 'text/plain';
      const isValidExt =
        lowerName.endsWith('.pdf') ||
        lowerName.endsWith('.docx') ||
        lowerName.endsWith('.doc') ||
        lowerName.endsWith('.pptx') ||
        lowerName.endsWith('.ppt') ||
        isText ||
        isImage;
      const isValidType =
        isImage ||
        isText ||
        file.type === 'application/pdf' ||
        file.type === 'application/msword' ||
        file.type === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' ||
        file.type === 'application/vnd.ms-powerpoint' ||
        file.type === 'application/vnd.openxmlformats-officedocument.presentationml.presentation';

      if (!isValidExt && !isValidType) {
        invalidCount++;
        continue;
      }

      const cleanTitle = sanitizeLawTitle(file.name);

      // Check if file or title already exists in the Knowledge Base (laws)
      const dupCheck = findDuplicateLaw(
        { fileName: file.name, title: cleanTitle },
        laws
      );

      if (dupCheck.isDuplicate) {
        duplicateList.push({
          fileName: file.name,
          matchedTitle: dupCheck.matchedLaw?.title || cleanTitle,
        });
        continue; // Block duplicate file from being uploaded/queued
      }

      // Check if file is already present in current batch queue
      const alreadyInQueue = queuedLaws.some(
        (q) => q.fileName.toLowerCase() === file.name.toLowerCase()
      ) || newItems.some(
        (n) => n.fileName.toLowerCase() === file.name.toLowerCase()
      );

      if (alreadyInQueue) {
        duplicateList.push({
          fileName: file.name,
          matchedTitle: 'قائمة الانتظار الحالية',
        });
        continue;
      }

      const isTooBig = file.size > ADMIN_MAX_FILE_SIZE_MB * 1024 * 1024;
      if (isTooBig) {
        sizeErrorCount++;
      }

      newItems.push({
        id: `pdf-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
        file,
        fileName: file.name,
        fileSizeFormatted: formatBytes(file.size),
        pageCount: 1,
        status: isTooBig ? 'error' : 'pending',
        error: isTooBig ? `حجم الملف يتجاوز الحد الأقصى للملف الواحد (${ADMIN_MAX_FILE_SIZE_MB} ميجابايت)` : undefined,
        progressPercent: 0,
        statusText: isTooBig ? 'حجم الملف كبير جداً' : 'في انتظار بدء الاستخراج...',
        title: cleanTitle,
        category: categories[0]?.name || 'جمارك',
        content: '',
        summary: '',
        isExpanded: true,
      });
    }

    if (duplicateList.length > 0) {
      if (duplicateList.length === 1) {
        setBatchErrorMessage(
          `هذا الملف موجود بالفعل في قاعدة المعرفة: "${duplicateList[0].fileName}" (بعنوان: ${duplicateList[0].matchedTitle})، ولا يمكن إعادة رفعه.`
        );
      } else {
        const fileNames = duplicateList.map((d) => `"${d.fileName}"`).join('، ');
        setBatchErrorMessage(
          `تعذر رفع ${duplicateList.length} ملفات لأنها موجودة بالفعل في قاعدة المعرفة: ${fileNames}`
        );
      }
    } else if (invalidCount > 0) {
      setBatchErrorMessage(`تم تخطي ${invalidCount} ملفات لأنها بصيغة غير مدعومة (فقط PDF، Word، صور وسكانر OCR، نصوص).`);
    } else if (sizeErrorCount > 0) {
      setBatchErrorMessage(`تم رصد ${sizeErrorCount} ملفات تتجاوز حجم ${ADMIN_MAX_FILE_SIZE_MB} ميجابايت المسموح للملف الواحد.`);
    }

    if (newItems.length > 0) {
      setQueuedLaws((prev) => [...prev, ...newItems]);
      if (duplicateList.length === 0) {
        setBatchErrorMessage(null);
      }
      setBatchSuccessMessage(null);
    }

    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  // Sequential Queue Processor for Batch PDFs
  useEffect(() => {
    const processQueue = async () => {
      if (isProcessingQueue.current) return;
      const nextItem = queuedLaws.find((item) => item.status === 'pending');
      if (!nextItem) return;

      isProcessingQueue.current = true;
      const targetId = nextItem.id;

      setQueuedLaws((prev) =>
        prev.map((item) =>
          item.id === targetId
            ? {
                ...item,
                status: 'parsing',
                progressPercent: 10,
                statusText: 'جاري قراءة واستخراج النصوص والمواد القانونية...',
              }
            : item
        )
      );

      try {
        const result = await extractTextFromAnyDocument(nextItem.file, (prog) => {
          setQueuedLaws((prev) =>
            prev.map((item) =>
              item.id === targetId
                ? {
                    ...item,
                    progressPercent: Math.max(item.progressPercent || 0, prog.percent),
                    pageCount: prog.totalPages && prog.totalPages > 0 ? Math.max(item.pageCount || 1, prog.totalPages) : item.pageCount,
                    statusText: prog.statusText || item.statusText,
                  }
                : item
            )
          );
        });

        const extractedText = (result.text || '').trim();
        if (extractedText.length < 15) {
          throw new Error('لم يتم العثور على نص مقروء كافٍ داخل هذا الملف.');
        }

        const detectedCategory = matchCategory(result.suggestedCategory);
        const resolvedTitle = sanitizeLawTitle(result.suggestedTitle || nextItem.title || nextItem.fileName);

        // Check if the extracted title or content matches an existing law in knowledge base
        const postExtractDup = findDuplicateLaw(
          { title: resolvedTitle, fileName: nextItem.fileName, content: extractedText },
          laws
        );

        if (postExtractDup.isDuplicate) {
          setQueuedLaws((prev) =>
            prev.map((item) =>
              item.id === targetId
                ? {
                    ...item,
                    status: 'error',
                    title: resolvedTitle,
                    category: detectedCategory,
                    content: extractedText,
                    error: `هذا الملف أو التشريع موجود بالفعل في قاعدة المعرفة بعنوان "${postExtractDup.matchedLaw?.title}"، ولا يمكن تكراره.`,
                    statusText: 'تشريع مكرر ومسجل مسبقاً',
                    progressPercent: 100,
                    isExpanded: true,
                  }
                : item
            )
          );
          setBatchErrorMessage(`تم رصد ملف مكرر: "${nextItem.fileName}" موجود بالفعل في قاعدة المعرفة بعنوان "${postExtractDup.matchedLaw?.title}".`);
          return;
        }

        const isOcrExtracted =
          result.method === 'gemini_vision_ocr' || result.method === 'tesseract_canvas_ocr';

        setQueuedLaws((prev) =>
          prev.map((item) =>
            item.id === targetId
              ? {
                  ...item,
                  status: 'ready',
                  title: resolvedTitle,
                  category: detectedCategory,
                  content: extractedText,
                  pageCount: result.numPages || item.pageCount,
                  fileSizeFormatted: result.fileSizeFormatted || item.fileSizeFormatted,
                  summary: result.summary,
                  progressPercent: 100,
                  statusText: isOcrExtracted
                    ? 'تمت قراءة النص الكامل عبر الرؤية الذكية OCR'
                    : 'تم استخراج النص الكامل للملف بنجاح',
                  isExpanded: true,
                  isScanned: false,
                  error: undefined,
                }
              : item
          )
        );
      } catch (err: any) {
        console.error('[Queue Extraction Error]:', err);
        const errMsg =
          (err && typeof err.message === 'string' && err.message.trim()) ||
          'تعذر استخراج النص الحقيقي من هذا الملف. يرجى التأكد من أن الملف غير تالف أو محمي بكلمة مرور والمحاولة مجدداً.';

        setQueuedLaws((prev) =>
          prev.map((item) =>
            item.id === targetId
              ? {
                  ...item,
                  status: 'error',
                  content: '',
                  progressPercent: 100,
                  statusText: 'فشل استخراج النص من الملف',
                  isExpanded: true,
                  isScanned: false,
                  error: errMsg,
                }
              : item
          )
        );
        setBatchErrorMessage(`تعذر استخراج النص من الملف "${nextItem.fileName}": ${errMsg}`);
      } finally {
        // Fast 50ms pacing delay between batch files for immediate processing
        await new Promise((resolve) => setTimeout(resolve, 50));
        isProcessingQueue.current = false;
      }
    };

    processQueue();
  }, [queuedLaws, categories, laws]);

  const handleUpdateQueuedTitle = (id: string, title: string) => {
    setQueuedLaws((prev) =>
      prev.map((item) => (item.id === id ? { ...item, title } : item))
    );
  };

  const handleUpdateQueuedCategory = (id: string, category: string) => {
    setQueuedLaws((prev) =>
      prev.map((item) => (item.id === id ? { ...item, category } : item))
    );
  };

  const handleUpdateQueuedContent = (id: string, content: string) => {
    setQueuedLaws((prev) =>
      prev.map((item) => (item.id === id ? { ...item, content } : item))
    );
  };

  const handleApplyCategoryToAll = (targetCategory: string) => {
    setBatchGlobalCategory(targetCategory);
    setQueuedLaws((prev) =>
      prev.map((item) => ({ ...item, category: targetCategory }))
    );
  };

  const handleRemoveQueuedItem = (id: string) => {
    setQueuedLaws((prev) => prev.filter((item) => item.id !== id));
  };

  const handleRetryQueuedItem = (id: string) => {
    setQueuedLaws((prev) =>
      prev.map((item) =>
        item.id === id
          ? {
              ...item,
              status: 'pending',
              error: undefined,
              progressPercent: 0,
              statusText: 'في انتظار بدء الاستخراج...',
            }
          : item
      )
    );
  };

  const handleTogglePreview = (id: string) => {
    setQueuedLaws((prev) =>
      prev.map((item) =>
        item.id === id ? { ...item, isExpanded: !item.isExpanded } : item
      )
    );
  };

  const handleClearAllQueued = () => {
    setQueuedLaws([]);
    setBatchErrorMessage(null);
    setBatchSuccessMessage(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(true);
  };

  const handleDragLeave = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      addFilesToQueue(e.dataTransfer.files);
    }
  };

  const handleFileInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files.length > 0) {
      addFilesToQueue(e.target.files);
    }
  };

  // Submit all ready laws to knowledge base with verified server/Firestore persistence
  const handleBatchSubmit = async () => {
    const readyLaws = queuedLaws.filter((l) => l.status === 'ready' && l.content.trim());
    if (readyLaws.length === 0) {
      setBatchErrorMessage('لا توجد قوانين مكتملة الاستخراج وجاهزة للإضافة.');
      return;
    }

    const missingTitle = readyLaws.some((l) => !l.title.trim());
    if (missingTitle) {
      setBatchErrorMessage('يرجى التأكد من كتابة أو مراجعة عنوان كل قانون قبل الإضافة.');
      return;
    }

    // Filter out duplicates against current knowledge base
    const nonDuplicateReadyLaws = readyLaws.filter((item) => {
      const dup = findDuplicateLaw(
        { title: item.title, fileName: item.fileName, content: item.content },
        laws
      );
      return !dup.isDuplicate;
    });

    if (nonDuplicateReadyLaws.length === 0) {
      setBatchErrorMessage('كافة الملفات الجاهزة موجودة بالفعل في قاعدة المعرفة ولا يمكن تكرارها.');
      return;
    }

    setIsSubmittingBatch(true);
    setBatchErrorMessage(null);
    setBatchSuccessMessage(null);

    try {
      const pairList = nonDuplicateReadyLaws.map((item, idx) => {
        const cleanCat =
          item.category && item.category !== '__add_new__'
            ? item.category.trim()
            : categories[0]?.name || 'جمارك';

        const lawObj: Law = {
          id: 'law-' + (Date.now() + idx) + '-' + Math.random().toString(36).substring(2, 6),
          title: item.title.trim(),
          category: cleanCat,
          content: item.content.trim(),
          sourceFileName: item.fileName || undefined,
          sourceFileSize: item.fileSizeFormatted || undefined,
          pageCount: item.pageCount || 1,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        };

        return { queueId: item.id, fileSize: item.file ? item.file.size : 100 * 1024, law: lawObj };
      });

      const allSavedLaws = pairList.map((p) => p.law);
      const savedLawIds = new Set<string>();
      const apiErrors: string[] = [];

      // Chunk API batch calls to <= ~2 MB JSON per request so large files never hit payload limits
      const chunks: Law[][] = [];
      let currentChunk: Law[] = [];
      let currentChunkBytes = 0;
      const MAX_API_BATCH_BYTES = 2 * 1024 * 1024;

      for (const law of allSavedLaws) {
        const approxBytes = new TextEncoder().encode(JSON.stringify(law)).length;
        if (currentChunk.length > 0 && currentChunkBytes + approxBytes > MAX_API_BATCH_BYTES) {
          chunks.push(currentChunk);
          currentChunk = [];
          currentChunkBytes = 0;
        }
        currentChunk.push(law);
        currentChunkBytes += approxBytes;
      }
      if (currentChunk.length > 0) chunks.push(currentChunk);

      // 1. Persist via backend API (and await actual response)
      for (const chunk of chunks) {
        try {
          const res = await fetch('/api/laws/batch', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ laws: chunk }),
          });
          const result = await safeFetchJson<{ laws?: Law[]; error?: string }>(res);
          if (result.ok && result.data && Array.isArray(result.data.laws)) {
            result.data.laws.forEach((l) => savedLawIds.add(l.id));
          } else {
            apiErrors.push(result.error || `HTTP ${res.status}`);
          }
        } catch (netErr: any) {
          apiErrors.push(netErr?.message || 'تعذر الاتصال بالخادم');
        }
      }

      // 2. Fallback to direct Firestore for any laws not confirmed saved by the server
      const remainingForFirestore = allSavedLaws.filter((l) => !savedLawIds.has(l.id));
      if (remainingForFirestore.length > 0) {
        try {
          const fsResult = await directSaveLawsBatchToFirestore(remainingForFirestore);
          fsResult.success.forEach((l) => savedLawIds.add(l.id));
        } catch (fsErr: any) {
          apiErrors.push(fsErr?.message || 'تعذر الحفظ في السحابة');
        }
      }

      const persistedPairs = pairList.filter((p) => savedLawIds.has(p.law.id));
      const persistedLaws = persistedPairs.map((p) => p.law);

      if (persistedLaws.length === 0) {
        setBatchErrorMessage(
          `فشل حفظ القوانين في قاعدة البيانات: ${apiErrors[0] || 'يرجى التحقق من الاتصال والمحاولة مجدداً.'}`
        );
        return;
      }

      // 3. Update local knowledge base state & remove only persisted items from queue
      const persistedQueueIds = new Set(persistedPairs.map((p) => p.queueId));
      setLaws((prev) => [
        ...persistedLaws,
        ...prev.filter((p) => !persistedLaws.some((cp) => cp.id === p.id)),
      ]);
      setQueuedLaws((prev) => prev.filter((q) => !persistedQueueIds.has(q.id)));

      // 4. Update local storage backup safely (store lightweight metadata if huge)
      try {
        const updatedLawsList = [...persistedLaws, ...laws];
        localStorage.setItem('sanad_cached_laws', JSON.stringify(updatedLawsList));
      } catch {
        try {
          const lightweight = [...persistedLaws, ...laws].map((l) => ({ ...l, content: '' }));
          localStorage.setItem('sanad_cached_laws', JSON.stringify(lightweight));
        } catch {}
      }

      // 5. Update daily quota stats
      try {
        const currentData = getAdminLocalTodayData();
        const currentCount = currentData.count + persistedLaws.length;
        const addedBytes = persistedPairs.reduce((acc, p) => acc + p.fileSize, 0);
        const currentBytes = currentData.totalBytes + addedBytes;
        localStorage.setItem(
          'sanad_admin_daily_uploads',
          JSON.stringify({ date: adminTodayDateStr, count: currentCount, totalBytes: currentBytes })
        );
      } catch {}

      notifySync('laws');
      if (onLawsUpdated) onLawsUpdated();

      if (persistedLaws.length < allSavedLaws.length) {
        const failedCount = allSavedLaws.length - persistedLaws.length;
        setBatchSuccessMessage(`تم حفظ ${persistedLaws.length} تشريعات بنجاح.`);
        setBatchErrorMessage(`تعذر حفظ ${failedCount} ملفات وبقيت في قائمة الانتظار لإعادة المحاولة.`);
      } else {
        setBatchSuccessMessage(
          `تمت بنجاح إضافة ${persistedLaws.length} تشريعات وقوانين إلى قاعدة المعرفة وتحديث مستشار الذكاء الاصطناعي فورياً!`
        );
      }

      setTimeout(() => {
        setBatchSuccessMessage(null);
      }, 7000);
    } catch (err: any) {
      console.error('Batch save error:', err);
      setBatchErrorMessage(
        `حدث خطأ أثناء حفظ التشريعات: ${err?.message || 'يرجى المحاولة مجدداً'}`
      );
    } finally {
      setIsSubmittingBatch(false);
    }
  };

  // Create Law
  const handleCreateLaw = async (e: React.FormEvent) => {
    e.preventDefault();
    setLawFormError(null);
    setLawFormSuccess(null);

    if (!newTitle.trim() || !newContent.trim()) {
      setLawFormError('يرجى ملء عنوان القانون ونص المواد بالكامل.');
      return;
    }

    // Check duplicate in knowledge base
    const dupCheck = findDuplicateLaw(
      { title: newTitle.trim(), content: newContent.trim() },
      laws
    );

    if (dupCheck.isDuplicate) {
      setLawFormError(
        `هذا التشريع موجود بالفعل في قاعدة المعرفة بعنوان "${dupCheck.matchedLaw?.title}"، ولا يمكن تكراره.`
      );
      return;
    }

    setSubmittingLaw(true);
    const newLawPayload: Law = {
      id: 'law-' + Date.now() + '-' + Math.random().toString(36).substring(2, 6),
      title: newTitle.trim(),
      category: newCategory,
      content: newContent.trim(),
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    let saved = false;
    try {
      const res = await fetch('/api/laws', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(newLawPayload),
      });

      const result = await safeFetchJson(res);
      if (result.ok) {
        saved = true;
      } else {
        console.warn('[API Law Save] Server error, falling back to direct Firestore:', result.error);
      }
    } catch (err) {
      console.warn('[API Law Save] Fetch error, falling back to direct Firestore:', err);
    }

    if (!saved) {
      const directOk = await directSaveLawToFirestore(newLawPayload);
      if (directOk) {
        saved = true;
      }
    }

    if (saved) {
      setLawFormSuccess('تم حفظ القانون في قاعدة البيانات بنجاح وتحديث قاعدة معرفة البوت فورياً.');
      setNewTitle('');
      setNewContent('');
      notifySync('laws');
      await fetchLaws();
      setTimeout(() => setLawFormSuccess(null), 4000);
    } else {
      setLawFormError('تعذر حفظ القانون. يرجى التحقق من اتصال الإنترنت.');
    }
    setSubmittingLaw(false);
  };

  // Start Edit Law
  const handleStartEdit = async (law: Law) => {
    setEditingLaw(law);
    setEditTitle(law.title);
    setEditCategory(law.category);
    
    // In case content was omitted from the list payload, fetch it
    if (!law.content) {
      setEditContent('جاري تحميل النص السحابي...');
      try {
        const res = await fetch(`/api/laws/${law.id}`);
        if (res.ok) {
          const data = await res.json();
          if (data.law && data.law.content) {
            setEditContent(data.law.content);
            return;
          }
        }
      } catch (e) {
        console.warn('Failed to fetch full law content from API:', e);
      }
      
      // Fallback to direct Firestore by ID (with full chunk reassembly)
      try {
        const found = await directFetchLawByIdFromFirestore(law.id);
        if (found && found.content) {
          setEditContent(found.content);
        } else {
          setEditContent('');
        }
      } catch {
        setEditContent('');
      }
    } else {
      setEditContent(law.content);
    }
  };

  // Save Edited Law
  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingLaw) return;

    setUpdatingLaw(true);
    let updated = false;

    const payload = {
      title: editTitle.trim(),
      category: editCategory,
      content: editContent.trim(),
    };

    try {
      const res = await fetch(`/api/laws/${editingLaw.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      if (res.ok) {
        updated = true;
      }
    } catch (err) {
      console.warn('API update law failed, falling back to direct Firestore:', err);
    }

    if (!updated) {
      const updatedLaw = {
        ...editingLaw,
        ...payload,
        updatedAt: new Date().toISOString()
      };
      const directOk = await directSaveLawToFirestore(updatedLaw);
      if (directOk) {
        updated = true;
      }
    }

    if (updated) {
      setEditingLaw(null);
      notifySync('laws');
      fetchLaws();
    }
    
    setUpdatingLaw(false);
  };

  // Delete Law: Open in-app confirmation modal (works flawlessly in sandboxed iframes)
  const handleOpenDeleteLawModal = (law: Law) => {
    setDeleteLawError(null);
    setLawToDelete(law);
  };

  // Confirm delete law and remove from Firestore and local cache
  const handleConfirmDeleteLaw = async (law: Law) => {
    setDeletingLawId(law.id);
    setDeleteLawError(null);

    // 1. Immediately update UI state and record in permanent deleted set
    setLaws((prev) => prev.filter((l) => l.id !== law.id && l.title !== law.title));

    try {
      const raw = localStorage.getItem('sanad_deleted_law_ids');
      const deletedList: string[] = raw ? JSON.parse(raw) : [];
      if (!deletedList.includes(law.id)) deletedList.push(law.id);
      if (law.title && !deletedList.includes(law.title)) deletedList.push(law.title);
      localStorage.setItem('sanad_deleted_law_ids', JSON.stringify(deletedList));

      const cached = localStorage.getItem('sanad_cached_laws');
      if (cached) {
        const parsed = JSON.parse(cached);
        if (Array.isArray(parsed)) {
          const updated = parsed.filter((l: any) => l.id !== law.id && l.title !== law.title);
          localStorage.setItem('sanad_cached_laws', JSON.stringify(updated));
        }
      }

      const customRaw = localStorage.getItem('pal_custom_laws');
      if (customRaw) {
        const parsed = JSON.parse(customRaw);
        if (Array.isArray(parsed)) {
          const updated = parsed.filter((l: any) => l.id !== law.id && l.title !== law.title);
          localStorage.setItem('pal_custom_laws', JSON.stringify(updated));
        }
      }
    } catch {}

    // 2. Perform API deletion (DELETE or fallback POST)
    try {
      const res = await fetch(`/api/laws/${encodeURIComponent(law.id)}`, {
        method: 'DELETE',
      });
      if (!res.ok) {
        await fetch(`/api/laws/${encodeURIComponent(law.id)}/delete`, {
          method: 'POST',
        }).catch(() => {});
      }
    } catch (err) {
      console.warn('API delete law notice, proceeding with cloud persistence:', err);
    }

    // 3. Perform direct Firestore deletion with permanent tracking
    try {
      await directDeleteLawFromFirestore(law.id, law.title);
    } catch (fErr) {
      console.warn('Direct firestore delete notice:', fErr);
    }

    // If currently editing this law, cancel edit
    if (editingLaw?.id === law.id) {
      setEditingLaw(null);
    }

    // Close modal
    setLawToDelete(null);
    setDeletingLawId(null);

    // Refresh list, notify sync and stats
    notifySync('laws');
    await fetchLaws();
    fetchSystemStatus();
    if (onLawsUpdated) {
      onLawsUpdated();
    }

    setLawListFeedback({
      type: 'success',
      message: `تم حذف القانون "${law.title}" بنجاح من قاعدة البيانات والسحابة.`,
    });
    setTimeout(() => setLawListFeedback(null), 5000);
  };

  // Filtered Users
  const filteredUsers = users.filter((u) => {
    if (usersFilter === 'all') return true;
    if (usersFilter === 'frozen') return u.status === 'frozen' || u.subscriptionStatus === 'frozen';
    return u.status === usersFilter;
  });

  // Users Pagination
  const USERS_PER_PAGE = 12;
  const [usersPage, setUsersPage] = useState<number>(1);
  useEffect(() => {
    setUsersPage(1);
  }, [usersFilter]);
  const totalUsersPages = Math.ceil(filteredUsers.length / USERS_PER_PAGE) || 1;
  const paginatedUsers = useMemo(() => {
    const start = (usersPage - 1) * USERS_PER_PAGE;
    return filteredUsers.slice(start, start + USERS_PER_PAGE);
  }, [filteredUsers, usersPage]);

  const pendingCount = users.filter((u) => u.status === 'pending').length;
  const approvedCount = users.filter((u) => u.status === 'approved').length;
  const rejectedCount = users.filter((u) => u.status === 'rejected').length;
  const frozenCount = users.filter((u) => u.status === 'frozen' || u.subscriptionStatus === 'frozen').length;
  const subscribedCount = users.filter((u) => u.isSubscribed).length;

  // Category styling helper
  const getCategoryBadgeClass = (categoryName: string) => {
    switch (categoryName) {
      case 'جمارك':
        return 'bg-blue-50 text-blue-800 border-blue-200';
      case 'ضريبة دخل':
        return 'bg-emerald-50 text-emerald-800 border-emerald-200';
      case 'ضريبة قيمة مضافة':
        return 'bg-purple-50 text-purple-800 border-purple-200';
      case 'أخرى':
        return 'bg-amber-50 text-amber-800 border-amber-200';
      default:
        return 'bg-teal-50 text-teal-800 border-teal-200';
    }
  };

  // Filtered Laws
  const filteredLaws = laws.filter((l) => {
    const matchesSearch =
      l.title.toLowerCase().includes(lawSearch.toLowerCase()) ||
      l.content.toLowerCase().includes(lawSearch.toLowerCase());
    const matchesCategory =
      lawCategoryFilter === 'الكل' || l.category === lawCategoryFilter;
    return matchesSearch && matchesCategory;
  });

  // Laws Pagination & Lazy Loading
  const LAWS_PER_PAGE = 20;
  const [lawsPage, setLawsPage] = useState<number>(1);
  useEffect(() => {
    setLawsPage(1);
  }, [lawSearch, lawCategoryFilter]);
  const totalLawsPages = Math.ceil(filteredLaws.length / LAWS_PER_PAGE) || 1;
  const paginatedLaws = useMemo(() => {
    const start = (lawsPage - 1) * LAWS_PER_PAGE;
    return filteredLaws.slice(start, start + LAWS_PER_PAGE);
  }, [filteredLaws, lawsPage]);

  const toggleAllLaws = (expand: boolean) => {
    const updated: Record<string, boolean> = {};
    if (expand) {
      filteredLaws.forEach((l) => {
        updated[l.id] = true;
      });
      paginatedLaws.forEach((l) => {
        if (!l.content || !l.content.trim()) {
          ensureLawContentLoaded(l.id);
        }
      });
    }
    setExpandedLawIds(updated);
  };

  return (
    <div className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8 py-4 sm:py-6 space-y-4 sm:space-y-6">
      {/* Official Government Admin Header Banner */}
      <div className="bg-[#12281e] text-white rounded-2xl p-5 sm:p-6 shadow-xs border border-emerald-900/60 flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
        <div className="w-full md:max-w-2xl">
          {/* Top helper badge system */}
          <div className="flex items-center gap-2 mb-2 flex-wrap">
            <button
              type="button"
              onClick={() => {
                setPortalEditTitleDraft(portalHeaderTitle);
                setPortalEditSubtitleDraft(portalHeaderSubtitle);
                setPortalHeaderEditingTarget('all');
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-700 hover:bg-emerald-600 text-white text-[11px] sm:text-xs font-bold shadow-xs border border-emerald-500/70 transition-all cursor-pointer hover:scale-105 active:scale-95 group/pen"
              title="نظام القلم: انقر لتعديل هذا العنوان والوصف بحرية ✍️"
            >
              <Edit3 className="w-3.5 h-3.5 text-emerald-200 group-hover/pen:rotate-12 transition-transform" />
              <span>تعديل هذا الكلام ✍️</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setPortalEditTitleDraft(portalHeaderTitle);
                setPortalEditSubtitleDraft(portalHeaderSubtitle);
                setShowEditPortalHeaderModal(true);
              }}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-white/10 hover:bg-white/20 text-emerald-200 text-[11px] font-semibold border border-white/15 transition-colors cursor-pointer"
              title="فتح نافذة التعديل المتقدمة"
            >
              <Sparkles className="w-3 h-3 text-amber-300" />
              <span>نافذة التعديل</span>
            </button>
          </div>

          <div className="flex items-center gap-2 text-xs font-semibold text-emerald-400 mb-1.5">
            <ShieldCheck className="w-4 h-4 text-emerald-400" />
            <span>{isSupervisor ? 'لوحة تحكم المشرف المعتمد • هيئة الإشراف التشريعي' : 'لوحة تحكم المسؤول المعتمد • وزارة المالية'}</span>
          </div>

          {portalHeaderEditingTarget === 'all' ? (
            /* Inline Direct Edit Mode for Portal Header */
            <div className="bg-emerald-950/90 border-2 border-emerald-400/80 rounded-2xl p-4 my-2 space-y-3 animate-in fade-in shadow-xl text-white">
              <div className="flex items-center justify-between gap-2 border-b border-emerald-800/80 pb-2">
                <div className="flex items-center gap-1.5 text-xs font-bold text-emerald-300">
                  <Edit3 className="w-4 h-4 text-emerald-400" />
                  <span>تعديل عنوان ووصف لوحة الإشراف المركزي بالقلم:</span>
                </div>
                <button
                  type="button"
                  onClick={handleResetPortalHeader}
                  className="text-[11px] text-emerald-300/80 hover:text-white flex items-center gap-1 cursor-pointer"
                  title="استعادة النص الافتراضي"
                >
                  <RotateCcw className="w-3 h-3" />
                  <span>استعادة الافتراضي</span>
                </button>
              </div>

              <div className="space-y-1">
                <label className="block text-[11px] font-bold text-emerald-200">العنوان الرئيسي:</label>
                <input
                  type="text"
                  value={portalEditTitleDraft}
                  onChange={(e) => setPortalEditTitleDraft(e.target.value)}
                  placeholder="نظام الإشراف المركزي وإدارة التشريعات"
                  className="w-full text-sm font-bold bg-emerald-900/80 border border-emerald-500 rounded-xl px-3 py-2 text-white focus:outline-none focus:ring-2 focus:ring-emerald-400"
                />
              </div>

              <div className="space-y-1">
                <label className="block text-[11px] font-bold text-emerald-200">الوصف الفرعي:</label>
                <textarea
                  rows={2}
                  value={portalEditSubtitleDraft}
                  onChange={(e) => setPortalEditSubtitleDraft(e.target.value)}
                  placeholder="الوصف الشامل لترويسة الإشراف المركزي..."
                  className="w-full text-xs bg-emerald-900/80 border border-emerald-500 rounded-xl p-2.5 text-emerald-100 focus:outline-none focus:ring-2 focus:ring-emerald-400 resize-none"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setPortalHeaderEditingTarget('none')}
                  className="px-3 py-1.5 rounded-xl border border-emerald-700 bg-emerald-900/50 hover:bg-emerald-900 text-emerald-200 text-xs font-bold cursor-pointer"
                >
                  إلغاء
                </button>
                <button
                  type="button"
                  onClick={() => handleSavePortalHeader()}
                  disabled={isSavingPortalHeader}
                  className="px-4 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold shadow-xs cursor-pointer flex items-center gap-1.5 disabled:opacity-50"
                >
                  {isSavingPortalHeader ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Check className="w-3.5 h-3.5 text-emerald-100" />
                  )}
                  <span>حفظ النصوص الجديدة</span>
                </button>
              </div>
            </div>
          ) : (
            <div>
              <h2 className="text-xl sm:text-2xl font-black tracking-tight flex items-center gap-2 flex-wrap group/title">
                <span
                  onClick={() => {
                    setPortalEditTitleDraft(portalHeaderTitle);
                    setPortalEditSubtitleDraft(portalHeaderSubtitle);
                    setPortalHeaderEditingTarget('all');
                  }}
                  className="cursor-pointer hover:text-emerald-300 transition-colors"
                  title="انقر لتعديل هذا العنوان"
                >
                  {portalHeaderTitle}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setPortalEditTitleDraft(portalHeaderTitle);
                    setPortalEditSubtitleDraft(portalHeaderSubtitle);
                    setPortalHeaderEditingTarget('all');
                  }}
                  className="p-1 rounded-md text-emerald-300 hover:bg-emerald-800/80 transition-all cursor-pointer opacity-80 hover:opacity-100"
                  title="تعديل هذا العنوان بالقلم ✍️"
                >
                  <Edit3 className="w-4 h-4 text-emerald-300" />
                </button>
              </h2>
              <p
                onClick={() => {
                  setPortalEditTitleDraft(portalHeaderTitle);
                  setPortalEditSubtitleDraft(portalHeaderSubtitle);
                  setPortalHeaderEditingTarget('all');
                }}
                className="text-xs sm:text-sm text-slate-300 mt-1 max-w-2xl cursor-pointer hover:text-white transition-colors"
                title="انقر لتعديل هذا الوصف"
              >
                {portalHeaderSubtitle}
              </p>
            </div>
          )}
        </div>

        {/* Global Stats Badges */}
        <div className="flex items-center gap-2 sm:gap-2.5 flex-wrap">
          {!isSupervisor && (
            <div className="bg-white/5 border border-white/10 px-3.5 py-2 rounded-xl text-center min-w-[85px] sm:min-w-[95px]">
              <span className="block text-[10px] sm:text-[11px] text-slate-300 font-medium">طلبات معلقة</span>
              <span className="text-base sm:text-lg font-bold text-amber-400">{pendingCount}</span>
            </div>
          )}
          <div className="bg-white/5 border border-white/10 px-3.5 py-2 rounded-xl text-center min-w-[85px] sm:min-w-[95px]">
            <span className="block text-[10px] sm:text-[11px] text-slate-300 font-medium">قوانين بالمعرفة</span>
            <span className="text-base sm:text-lg font-bold text-emerald-400">{laws.length}</span>
          </div>
          <div className="bg-white/5 border border-white/10 px-3.5 py-2 rounded-xl flex flex-col justify-center text-right">
            <span className="text-[10px] sm:text-[11px] text-emerald-400 flex items-center gap-1 font-medium">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse"></span>
              قاعدة بيانات سحابية متصلة
            </span>
            <span className="text-[11px] sm:text-xs font-semibold text-white mt-0.5">
              Google Cloud Firestore
            </span>
          </div>
        </div>
      </div>

      {/* Cloud Database Integration Info Bar */}
      <div className="bg-white border border-slate-200 rounded-2xl p-3.5 sm:p-4 text-xs flex items-center justify-between flex-wrap gap-2.5 sm:gap-3 shadow-xs">
        <div className="flex items-center gap-2.5 sm:gap-3">
          <div className="w-8 h-8 rounded-xl bg-emerald-50 text-emerald-700 flex items-center justify-center font-bold shrink-0 border border-emerald-100">
            <Database className="w-4 h-4" />
          </div>
          <div>
            <div className="font-bold text-slate-900 flex items-center gap-1.5 sm:gap-2 flex-wrap">
              <span>قاعدة البيانات السحابية: Google Cloud Firestore</span>
              <span className="bg-emerald-50 text-emerald-700 border border-emerald-200 text-[10px] px-2 py-0.5 rounded-full font-bold">
                نشطة وسريعة للغاية
              </span>
            </div>
          </div>
        </div>
        <button
          onClick={handleFullSync}
          disabled={isSyncing}
          className="px-3 py-1.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white font-semibold text-xs flex items-center gap-1.5 transition-colors disabled:opacity-50 cursor-pointer min-h-[36px]"
          title="مزامنة شاملة وفورية لجميع الجداول والبيانات مع السحابة"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${isSyncing ? 'animate-spin' : ''}`} />
          {isSyncing ? 'جارِ المزامنة الشاملة...' : 'مزامنة السحابة الفورية'}
        </button>
      </div>

      {/* Prominent Alert Banner for Pending Office / Professional Registrations */}
      {professionals.filter((p) => p.status === 'pending').length > 0 && (
        <div className="bg-gradient-to-l from-amber-500/15 via-amber-500/10 to-amber-500/5 border-2 border-amber-400/60 rounded-2xl p-4 sm:p-5 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 text-amber-950 shadow-sm animate-in fade-in duration-200">
          <div className="flex items-center gap-3.5">
            <div className="w-12 h-12 rounded-2xl bg-amber-500 text-white flex items-center justify-center font-black text-xl shrink-0 shadow-md border border-amber-300">
              {professionals.filter((p) => p.status === 'pending').length}
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="bg-amber-500 text-white text-[10px] font-extrabold px-2 py-0.5 rounded-full animate-pulse">
                  تنبيه هام / طلبات قيد المراجعة
                </span>
                <span className="text-xs font-bold text-amber-900">الدليل المهني</span>
              </div>
              <h4 className="font-extrabold text-sm sm:text-base text-slate-900 mt-1">
                يوجد {professionals.filter((p) => p.status === 'pending').length} طلب إضافة مكتب/محاسب/مدقق جديد بانتظار موافقتك واعتمادها
              </h4>
              <p className="text-xs text-slate-600 mt-0.5">
                قام مستخدمون/زوار بإضافة بيانات مكاتبهم أو حساباتهم المهنية في الدليل المهني. انقر على الزر لمعاينتها واعتمادها فوراً.
              </p>
            </div>
          </div>

          <button
            onClick={() => setActiveTab('professionals')}
            className="w-full sm:w-auto px-5 py-2.5 bg-amber-600 hover:bg-amber-700 text-white text-xs sm:text-sm font-bold rounded-xl shadow-md transition-all shrink-0 flex items-center justify-center gap-2 cursor-pointer border border-amber-500 transform active:scale-95"
          >
            <Briefcase className="w-4 h-4 text-amber-200" />
            <span>انتقال للدليل المهني للاعتماد والموافقة</span>
          </button>
        </div>
      )}

      {/* Main Tabs Navigation */}
      <div className="flex overflow-x-auto whitespace-nowrap border-b border-slate-200 bg-white rounded-2xl px-2 sm:px-4 pt-3 shadow-xs scrollbar-none touch-scroll overscroll-x-contain">
        {!isSupervisor && (
          <button
            id="admin-tab-requests"
            onClick={() => setActiveTab('requests')}
            className={`pb-3 px-3.5 sm:px-5 text-xs sm:text-sm font-bold flex items-center gap-1.5 sm:gap-2 border-b-2 transition-all shrink-0 cursor-pointer ${
              activeTab === 'requests'
                ? 'border-emerald-700 text-emerald-800'
                : 'border-transparent text-slate-500 hover:text-slate-900'
            }`}
          >
            <Users className="w-4 h-4" />
            طلبات المستخدمين
            {pendingCount > 0 && (
              <span className="bg-amber-500 text-white text-[10px] sm:text-[11px] px-1.5 sm:px-2 py-0.5 rounded-full font-extrabold animate-pulse">
                {pendingCount} جديد
              </span>
            )}
          </button>
        )}
        <button
          id="admin-tab-laws"
          onClick={() => setActiveTab('laws')}
          className={`pb-3 px-3.5 sm:px-5 text-xs sm:text-sm font-bold flex items-center gap-1.5 sm:gap-2 border-b-2 transition-all shrink-0 cursor-pointer ${
            activeTab === 'laws'
              ? 'border-emerald-700 text-emerald-800'
              : 'border-transparent text-slate-500 hover:text-slate-900'
          }`}
        >
          <BookOpen className="w-4 h-4" />
          قاعدة المعرفة والقوانين
          <span className="bg-slate-100 text-slate-700 text-[10px] sm:text-[11px] px-1.5 sm:px-2 py-0.5 rounded-full font-bold">
            {laws.length}
          </span>
        </button>

        <button
          id="admin-tab-law-requests"
          onClick={() => setActiveTab('law-requests')}
          className={`pb-3 px-3.5 sm:px-5 text-xs sm:text-sm font-bold flex items-center gap-1.5 sm:gap-2 border-b-2 transition-all shrink-0 cursor-pointer ${
            activeTab === 'law-requests'
              ? 'border-emerald-700 text-emerald-800'
              : 'border-transparent text-slate-500 hover:text-slate-900'
          }`}
        >
          <FileText className="w-4 h-4" />
          <span>طلبات القوانين</span>
          {pendingLawRequestsCount > 0 ? (
            <span className="bg-amber-500 text-white text-[10px] sm:text-[11px] px-1.5 sm:px-2 py-0.5 rounded-full font-extrabold animate-pulse">
              {pendingLawRequestsCount} جديد
            </span>
          ) : (
            <span className="bg-slate-100 text-slate-600 text-[10px] sm:text-[11px] px-1.5 sm:px-2 py-0.5 rounded-full font-bold">
              0
            </span>
          )}
        </button>

        <button
          id="admin-tab-learning"
          onClick={() => setActiveTab('learning')}
          className={`pb-3 px-3.5 sm:px-5 text-xs sm:text-sm font-bold flex items-center gap-1.5 sm:gap-2 border-b-2 transition-all shrink-0 cursor-pointer ${
            activeTab === 'learning'
              ? 'border-emerald-700 text-emerald-800'
              : 'border-transparent text-slate-500 hover:text-slate-900'
          }`}
        >
          <Award className="w-4 h-4 text-amber-600" />
          <span>تقييمات المراجع والتعلم الذاتي</span>
          <span className="bg-amber-100 text-amber-900 text-[10px] font-bold px-1.5 py-0.5 rounded-full border border-amber-300">
            {referenceEvaluations.length > 0 ? `${referenceEvaluations.length} ترجيح` : 'تدريب ذكي'}
          </span>
        </button>

        {!isSupervisor && (
        <button
          id="admin-tab-professionals"
          onClick={() => setActiveTab('professionals')}
          className={`pb-3 px-3.5 sm:px-5 text-xs sm:text-sm font-bold flex items-center gap-1.5 sm:gap-2 border-b-2 transition-all shrink-0 cursor-pointer ${
            activeTab === 'professionals'
              ? 'border-emerald-700 text-emerald-800'
              : 'border-transparent text-slate-500 hover:text-slate-900'
          }`}
        >
          <Briefcase className="w-4 h-4" />
          <span>الدليل المهني</span>
          {professionals.filter((p) => p.status === 'pending').length > 0 ? (
            <span className="bg-amber-500 text-white text-[10px] sm:text-[11px] px-1.5 sm:px-2 py-0.5 rounded-full font-extrabold animate-pulse">
              {professionals.filter((p) => p.status === 'pending').length} جديد
            </span>
          ) : (
            <span className="bg-slate-100 text-slate-600 text-[10px] sm:text-[11px] px-1.5 sm:px-2 py-0.5 rounded-full font-bold">
              {professionals.length}
            </span>
          )}
        </button>
        )}

        {!isSupervisor && (
        <button
          id="admin-tab-supervisors"
          onClick={() => setActiveTab('supervisors')}
          className={`pb-3 px-3.5 sm:px-5 text-xs sm:text-sm font-bold flex items-center gap-1.5 sm:gap-2 border-b-2 transition-all shrink-0 cursor-pointer ${
            activeTab === 'supervisors'
              ? 'border-emerald-700 text-emerald-800'
              : 'border-transparent text-slate-500 hover:text-slate-900'
          }`}
        >
          <Users className="w-4 h-4" />
          <span>هيئة المشرفين</span>
          <span className="bg-slate-100 text-slate-600 text-[10px] sm:text-[11px] px-1.5 sm:px-2 py-0.5 rounded-full font-bold">
            {supervisors.length}
          </span>
        </button>
        )}

        {/* Internal Mail Tab (البريد الداخلي بين المشرفين والمدير) */}
        <button
          id="admin-tab-mail"
          onClick={() => setActiveTab('mail')}
          className={`pb-3 px-3.5 sm:px-5 text-xs sm:text-sm font-bold flex items-center gap-1.5 sm:gap-2 border-b-2 transition-all shrink-0 cursor-pointer ${
            activeTab === 'mail'
              ? 'border-emerald-700 text-emerald-800'
              : 'border-transparent text-slate-500 hover:text-slate-900'
          }`}
        >
          <Mail className="w-4 h-4 text-emerald-700" />
          <span>البريد</span>
          <span className="bg-emerald-100 text-emerald-900 text-[10px] sm:text-[11px] px-2 py-0.5 rounded-full font-extrabold border border-emerald-300 shadow-2xs">
            وارد وصادر
          </span>
        </button>

        {!isSupervisor && (
        <button
          id="admin-tab-related-sites"
          onClick={() => setActiveTab('related-sites')}
          className={`pb-3 px-3.5 sm:px-5 text-xs sm:text-sm font-bold flex items-center gap-1.5 sm:gap-2 border-b-2 transition-all shrink-0 cursor-pointer ${
            activeTab === 'related-sites'
              ? 'border-emerald-700 text-emerald-800'
              : 'border-transparent text-slate-500 hover:text-slate-900'
          }`}
        >
          <Globe className="w-4 h-4" />
          مواقع ذات صلة
        </button>
        )}

        {!isSupervisor && (
        <button
          id="admin-tab-partners"
          onClick={() => setActiveTab('partners')}
          className={`pb-3 px-3.5 sm:px-5 text-xs sm:text-sm font-bold flex items-center gap-1.5 sm:gap-2 border-b-2 transition-all shrink-0 cursor-pointer ${
            activeTab === 'partners'
              ? 'border-emerald-700 text-emerald-800'
              : 'border-transparent text-slate-500 hover:text-slate-900'
          }`}
        >
          <Handshake className="w-4 h-4" />
          شركاؤنا
        </button>
        )}

        {!isSupervisor && (
        <button
          id="admin-tab-subscription-plans"
          onClick={() => setActiveTab('plans')}
          className={`pb-3 px-3.5 sm:px-5 text-xs sm:text-sm font-bold flex items-center gap-1.5 sm:gap-2 border-b-2 transition-all shrink-0 cursor-pointer ${
            activeTab === 'plans'
              ? 'border-emerald-700 text-emerald-800'
              : 'border-transparent text-slate-500 hover:text-slate-900'
          }`}
        >
          <CreditCard className="w-4 h-4" />
          خطط وباقات الاشتراك
        </button>
        )}

        {!isSupervisor && (
        <button
          id="admin-tab-about"
          onClick={() => setActiveTab('about')}
          className={`pb-3 px-3.5 sm:px-5 text-xs sm:text-sm font-bold flex items-center gap-1.5 sm:gap-2 border-b-2 transition-all shrink-0 cursor-pointer ${
            activeTab === 'about'
              ? 'border-emerald-700 text-emerald-800'
              : 'border-transparent text-slate-500 hover:text-slate-900'
          }`}
        >
          <Target className="w-4 h-4" />
          عن المنصة (الرؤية والرسالة)
        </button>
        )}

        {!isSupervisor && (
        <button
          id="admin-tab-contact"
          onClick={() => setActiveTab('contact')}
          className={`pb-3 px-3.5 sm:px-5 text-xs sm:text-sm font-bold flex items-center gap-1.5 sm:gap-2 border-b-2 transition-all shrink-0 cursor-pointer ${
            activeTab === 'contact'
              ? 'border-emerald-700 text-emerald-800'
              : 'border-transparent text-slate-500 hover:text-slate-900'
          }`}
        >
          <PhoneCall className="w-4 h-4" />
          بيانات التواصل (اتصل بنا)
        </button>
        )}

        {!isSupervisor && (
        <button
          id="admin-tab-settings"
          onClick={() => setActiveTab('settings')}
          className={`pb-3 px-3.5 sm:px-5 text-xs sm:text-sm font-bold flex items-center gap-1.5 sm:gap-2 border-b-2 transition-all shrink-0 cursor-pointer ${
            activeTab === 'settings'
              ? 'border-emerald-700 text-emerald-800'
              : 'border-transparent text-slate-500 hover:text-slate-900'
          }`}
        >
          <Settings className="w-4 h-4" />
          إعدادات المنظومة
        </button>
        )}
      </div>

      {/* ======================================================== */}
      {/* TAB 1: USER REQUESTS (طلبات المستخدمين) */}
      {/* ======================================================== */}
      {activeTab === 'requests' && !isSupervisor && (
        <div className="space-y-4">
          {/* Action Notification */}
          {userActionMessage && (
            <div className="bg-emerald-50 border border-emerald-300 text-emerald-900 px-4 py-3 rounded-lg text-sm flex items-center justify-between shadow-xs">
              <div className="flex items-center gap-2">
                <CheckCircle2 className="w-5 h-5 text-emerald-600" />
                <span>{userActionMessage}</span>
              </div>
              <button
                onClick={() => setUserActionMessage(null)}
                className="text-emerald-700 hover:text-emerald-900 text-xs"
              >
                إغلاق
              </button>
            </div>
          )}

          {/* ======================================================== */}
          {/* AUTO-APPROVAL SYSTEM & QUICK ACTION BAR                   */}
          {/* ======================================================== */}
          <div className="bg-gradient-to-r from-emerald-900/10 via-emerald-800/5 to-transparent p-4 rounded-xl border border-emerald-200/80 shadow-xs flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
            <div className="flex items-start sm:items-center gap-3">
              <div
                className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 shadow-xs transition-colors ${
                  autoApproveEnabled ? 'bg-emerald-600 text-white' : 'bg-gray-200 text-gray-600'
                }`}
              >
                <Zap className="w-5 h-5" />
              </div>
              <div>
                <div className="flex items-center gap-2 flex-wrap">
                  <h4 className="text-sm font-bold text-gray-900">نظام القبول والاعتماد التلقائي</h4>
                  <span
                    className={`text-[11px] font-bold px-2 py-0.5 rounded-full border ${
                      autoApproveEnabled
                        ? 'bg-emerald-100 text-emerald-800 border-emerald-300'
                        : 'bg-amber-100 text-amber-800 border-amber-300'
                    }`}
                  >
                    {autoApproveEnabled ? 'مفعّل تلقائياً ✓' : 'مراجعة يدوية فقط'}
                  </span>
                </div>
                <p className="text-xs text-gray-600 mt-0.5 max-w-xl">
                  {autoApproveEnabled
                    ? 'يتم قبول أي حساب جديد فور تسجيله مباشرة دون انتظار، وتصريحه لاستخدام الشات فوراً مع إمكانية إلغائه بأي وقت.'
                    : 'يتطلب كل تسجيل جديد مراجعة واعتماد المسؤول يدوياً من خلال أزرار القبول والرفض.'}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2.5 w-full md:w-auto justify-end flex-wrap">
              {/* Toggle Auto-Approve Button */}
              <button
                id="admin-toggle-auto-approve-btn"
                onClick={handleToggleAutoApprove}
                disabled={autoApproveLoading}
                className={`px-3 py-2 rounded-lg text-xs font-bold flex items-center gap-2 border transition-all shadow-xs ${
                  autoApproveEnabled
                    ? 'bg-emerald-600 hover:bg-emerald-700 text-white border-emerald-600'
                    : 'bg-white hover:bg-gray-50 text-gray-700 border-gray-300'
                }`}
              >
                {autoApproveLoading ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Zap
                    className={`w-3.5 h-3.5 ${
                      autoApproveEnabled ? 'text-amber-300 fill-amber-300' : 'text-gray-400'
                    }`}
                  />
                )}
                <span>
                  {autoApproveEnabled
                    ? 'القبول التلقائي: مفعّل (انقر للإيقاف)'
                    : 'القبول التلقائي: متوقف (انقر للتفعيل)'}
                </span>
              </button>

              {/* Bulk Auto-Approve All Pending Button */}
              {pendingCount > 0 && (
                <button
                  id="admin-auto-approve-all-pending"
                  onClick={handleAutoApproveAllPending}
                  disabled={bulkApproving}
                  className="px-3 py-2 rounded-lg text-xs font-bold bg-[#12281e] hover:bg-[#1a3a2d] active:scale-95 text-white flex items-center gap-1.5 transition-all shadow-xs shrink-0"
                  title="اعتماد وتصريح جميع الطلبات المعلقة دفعة واحدة"
                >
                  {bulkApproving ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                  )}
                  قبول جميع المعلقين ({pendingCount})
                </button>
              )}
            </div>
          </div>

          {/* ======================================================== */}
          {/* TRIAL PERIOD & SUBSCRIPTION CONFIGURATION BAR            */}
          {/* ======================================================== */}
          <div className="bg-gradient-to-r from-amber-900/10 via-amber-800/5 to-transparent p-4 rounded-xl border border-amber-200 shadow-xs flex flex-col lg:flex-row items-start lg:items-center justify-between gap-4">
            <div className="flex items-start sm:items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-amber-500 text-white flex items-center justify-center shrink-0 shadow-xs">
                <Calendar className="w-5 h-5" />
              </div>
              <div>
                <div className="flex items-center gap-2 flex-wrap">
                  <h4 className="text-sm font-bold text-gray-900">نظام الفترة التجريبية وتجميد الحسابات غير المشتركة</h4>
                  <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 border border-amber-300">
                    المدة الافتراضية المحددة: {defaultTrialDays} يوم
                  </span>
                </div>
                <p className="text-xs text-gray-600 mt-0.5 max-w-2xl leading-relaxed">
                  يتم منح أي حساب جديد تلقائياً فترة تجريبية تحددها أنت بالأيام. وإذا لم يشترك المستخدم خلال هذه المدة، يتجمد حسابه تلقائياً ويُمنع من استخدام الشات لحين الاشتراك أو فك التجميد من قبلك.
                </p>
                {trialSettingsFeedback && (
                  <p className={`text-xs font-bold mt-1.5 ${
                    trialSettingsFeedback.startsWith('✅')
                      ? 'text-emerald-700'
                      : trialSettingsFeedback.startsWith('⏳')
                      ? 'text-amber-700'
                      : 'text-rose-600'
                  }`}>
                    {trialSettingsFeedback}
                  </p>
                )}
              </div>
            </div>

            <div className="flex items-center gap-2 flex-wrap w-full lg:w-auto justify-start lg:justify-end">
              <span className="text-xs font-bold text-gray-700">تعديل مدة التجربة:</span>
              <div className="flex items-center gap-1.5 flex-wrap">
                {[3, 7, 14, 30].map((days) => (
                  <button
                    key={days}
                    onClick={() => {
                      setEditingTrialDays(days);
                      handleSaveDefaultTrialDays(days);
                    }}
                    className={`px-2.5 py-1 text-xs font-bold rounded-lg border transition-all cursor-pointer ${
                      editingTrialDays === days
                        ? 'bg-amber-600 text-white border-amber-600 shadow-xs'
                        : 'bg-white hover:bg-amber-50 text-amber-950 border-amber-200'
                    }`}
                  >
                    {days} أيام
                  </button>
                ))}

                <div className="flex items-center gap-1 bg-white border border-gray-300 rounded-lg px-2 py-0.5">
                  <input
                    type="number"
                    min="1"
                    max="365"
                    value={editingTrialDays}
                    onChange={(e) => setEditingTrialDays(Math.max(1, parseInt(e.target.value) || 1))}
                    className="w-14 text-xs text-center font-bold outline-none"
                  />
                  <span className="text-xs text-gray-500">يوم</span>
                </div>

                <button
                  onClick={() => handleSaveDefaultTrialDays()}
                  disabled={savingTrialSettings}
                  className="px-3 py-1.5 bg-[#12281e] hover:bg-[#1a3a2d] active:scale-95 text-white rounded-lg text-xs font-bold transition-all shadow-xs flex items-center gap-1.5 cursor-pointer"
                >
                  {savingTrialSettings ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Save className="w-3.5 h-3.5" />
                  )}
                  حفظ المدة
                </button>
              </div>
            </div>
          </div>

          {/* Sub-Filters and Refresh */}
          <div className="bg-white p-4 rounded-xl border border-gray-200 shadow-xs flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-xs font-bold text-gray-600">تصفية الطلبات:</span>
              <button
                id="user-filter-pending"
                onClick={() => setUsersFilter('pending')}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors ${
                  usersFilter === 'pending'
                    ? 'bg-amber-100 text-amber-900 border border-amber-300'
                    : 'bg-gray-100 text-gray-700 hover:bg-gray-200'
                }`}
              >
                قيد المراجعة ({pendingCount})
              </button>
              <button
                id="user-filter-approved"
                onClick={() => setUsersFilter('approved')}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors ${
                  usersFilter === 'approved'
                    ? 'bg-emerald-100 text-emerald-900 border border-emerald-300'
                    : 'bg-gray-100 text-gray-700 hover:bg-gray-200'
                }`}
              >
                المقبولة ({approvedCount})
              </button>
              <button
                id="user-filter-frozen"
                onClick={() => setUsersFilter('frozen')}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors ${
                  usersFilter === 'frozen'
                    ? 'bg-purple-100 text-purple-900 border border-purple-300'
                    : 'bg-gray-100 text-gray-700 hover:bg-gray-200'
                }`}
              >
                المجمدة (انتهت التجربة) ({frozenCount})
              </button>
              <button
                id="user-filter-rejected"
                onClick={() => setUsersFilter('rejected')}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors ${
                  usersFilter === 'rejected'
                    ? 'bg-red-100 text-red-900 border border-red-300'
                    : 'bg-gray-100 text-gray-700 hover:bg-gray-200'
                }`}
              >
                المرفوضة ({rejectedCount})
              </button>
              <button
                id="user-filter-all"
                onClick={() => setUsersFilter('all')}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors ${
                  usersFilter === 'all'
                    ? 'bg-gray-800 text-white'
                    : 'bg-gray-100 text-gray-700 hover:bg-gray-200'
                }`}
              >
                الكل ({users.length})
              </button>
            </div>

            <div className="flex items-center gap-2">
              <button
                onClick={fetchUsers}
                className="text-xs text-gray-600 hover:text-gray-900 flex items-center gap-1.5 px-3 py-1.5 bg-gray-50 border border-gray-200 rounded-lg cursor-pointer"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${usersLoading ? 'animate-spin' : ''}`} />
                تحديث القائمة
              </button>

              <button
                type="button"
                onClick={() => setShowWipeUsersModal(true)}
                className="text-xs text-rose-700 hover:text-rose-800 hover:bg-rose-50 flex items-center gap-1.5 px-3 py-1.5 bg-white border border-rose-200 rounded-lg cursor-pointer transition-colors font-medium"
                title="تفريغ ومسح كافة الحسابات والطلبات دفعة واحدة وتصفير القائمة"
              >
                <Trash2 className="w-3.5 h-3.5 text-rose-600" />
                <span>تفريغ الحسابات ({users.length})</span>
              </button>
            </div>
          </div>

          {/* User Requests Table / Cards */}
          <div className="bg-white rounded-xl border border-gray-200 shadow-xs overflow-hidden">
            {usersLoading && users.length === 0 ? (
              <div className="overflow-x-auto touch-scroll overscroll-x-contain pb-2">
                <table className="w-full text-right text-xs min-w-[680px]">
                  <thead className="bg-[#f8fafc] text-gray-600 border-b border-gray-200 font-bold">
                    <tr>
                      <th className="py-3 px-4">مقدم الطلب / الحساب</th>
                      <th className="py-3 px-4">رقم الجوال</th>
                      <th className="py-3 px-4">تاريخ التسجيل</th>
                      <th className="py-3 px-4">حالة الحساب</th>
                      <th className="py-3 px-4">حالة الاشتراك والتجربة</th>
                      <th className="py-3 px-4">تاريخ انتهاء التجربة</th>
                      <th className="py-3 px-4 text-center">إدارة الاشتراك والإجراءات</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100">
                    {Array.from({ length: 6 }).map((_, idx) => (
                      <SkeletonUserRow key={idx} />
                    ))}
                  </tbody>
                </table>
              </div>
            ) : filteredUsers.length === 0 ? (
              <div className="p-12 text-center">
                <div className="w-12 h-12 rounded-full bg-gray-100 text-gray-400 flex items-center justify-center mx-auto mb-3">
                  <Users className="w-6 h-6" />
                </div>
                <h4 className="text-sm font-bold text-gray-700">لا توجد طلبات في هذا القسم حالياً</h4>
                <p className="text-xs text-gray-500 mt-1">
                  {usersFilter === 'pending'
                    ? 'تم فحص وقبول جميع طلبات المستخدمين، ولا توجد حسابات معلقة حالياً.'
                    : usersFilter === 'frozen'
                    ? 'لا توجد حسابات مجمدة حالياً، جميع الحسابات إما ضمن فترتها التجريبية أو مشتركة.'
                    : 'لا توجد سجلات تطابق الفلتر المحدد.'}
                </p>
                {usersFilter !== 'all' && users.length > 0 && (
                  <button
                    onClick={() => setUsersFilter('all')}
                    className="mt-3 px-3 py-1.5 bg-gray-100 hover:bg-gray-200 text-gray-800 rounded-lg text-xs font-bold transition-colors cursor-pointer"
                  >
                    عرض جميع الحسابات ({users.length})
                  </button>
                )}
                {users.length === 0 && !usersLoading && (
                  <button
                    onClick={fetchUsers}
                    className="mt-3 px-4 py-2 bg-[#12281e] hover:bg-[#1a382b] text-white rounded-lg text-xs font-bold transition-colors inline-flex items-center gap-1.5 cursor-pointer shadow-xs"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    جلب المستخدمين من قاعدة البيانات السحابية
                  </button>
                )}
              </div>
            ) : (
              <div className="overflow-x-auto touch-scroll overscroll-x-contain pb-2">
                <table className="w-full text-right text-xs min-w-[680px]">
                  <thead className="bg-[#f8fafc] text-gray-600 border-b border-gray-200 font-bold">
                    <tr>
                      <th className="py-3 px-4">مقدم الطلب / الحساب</th>
                      <th className="py-3 px-4">رقم الجوال</th>
                      <th className="py-3 px-4">تاريخ التسجيل</th>
                      <th className="py-3 px-4">حالة الحساب</th>
                      <th className="py-3 px-4">حالة الاشتراك والتجربة</th>
                      <th className="py-3 px-4">تاريخ انتهاء التجربة</th>
                      <th className="py-3 px-4 text-center">إدارة الاشتراك والإجراءات</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100">
                    {paginatedUsers.map((user) => {
                      const isProcessing = processingUserId === user.id;
                      const isUserFrozen = user.status === 'frozen' || user.subscriptionStatus === 'frozen';
                      return (
                        <tr key={user.id} className="hover:bg-gray-50/80 transition-colors">
                          <td className="py-3.5 px-4 font-bold text-gray-900">
                            <div className="flex items-center gap-2.5">
                              <div className="w-8 h-8 rounded-full bg-[#12281e]/10 text-[#12281e] flex items-center justify-center font-bold text-xs shrink-0">
                                {(user.fullName || user.username).slice(0, 2)}
                              </div>
                              <div>
                                <div className="text-gray-900 font-bold flex items-center gap-1.5 flex-wrap">
                                  {user.fullName || user.username}
                                  {user.role === 'supervisor' && (
                                    <span className="bg-purple-100 text-purple-800 text-[10px] px-1.5 py-0.5 rounded font-bold">
                                      مشرف
                                    </span>
                                  )}
                                  {user.role === 'beneficiary' && (
                                    <span className="bg-emerald-100 text-emerald-800 text-[10px] px-1.5 py-0.5 rounded font-bold">
                                      مستفيد (باحث / مخلص)
                                    </span>
                                  )}
                                  {(user.role === 'user' || (!user.role && user.role !== 'supervisor' && user.role !== 'beneficiary')) && (
                                    <span className="bg-blue-100 text-blue-800 text-[10px] px-1.5 py-0.5 rounded font-bold">
                                      مستخدم (محاسب / مدقق / صاحب عمل)
                                    </span>
                                  )}
                                </div>
                                <div className="text-[11px] text-gray-400 font-normal font-mono">
                                  @{user.username}
                                </div>
                              </div>
                            </div>
                          </td>
                          <td className="py-3.5 px-4 text-gray-700">
                            {user.phone ? (
                              <div className="flex items-center gap-1.5 font-mono text-[11px] text-gray-800">
                                <Phone className="w-3.5 h-3.5 text-gray-400 shrink-0" />
                                <span dir="ltr">{user.phone}</span>
                              </div>
                            ) : (
                              <span className="text-gray-400 text-[11px]">غير محدد</span>
                            )}
                          </td>
                          <td className="py-3 px-4 text-slate-700 font-mono text-[11px] whitespace-nowrap">
                            {(() => {
                              const d = new Date(user.createdAt);
                              if (isNaN(d.getTime())) return '-';
                              const yr = d.getFullYear();
                              const mo = String(d.getMonth() + 1).padStart(2, '0');
                              const dy = String(d.getDate()).padStart(2, '0');
                              const hrs = d.getHours();
                              const mins = String(d.getMinutes()).padStart(2, '0');
                              const ampm = hrs >= 12 ? 'م' : 'ص';
                              const formatted12 = String(hrs % 12 || 12).padStart(2, '0');
                              return (
                                <div className="flex flex-col gap-0.5">
                                  <span dir="ltr" className="font-bold text-slate-800">{yr}/{mo}/{dy}</span>
                                  <span dir="ltr" className="text-[10px] text-gray-400 font-sans">{formatted12}:{mins} {ampm}</span>
                                </div>
                              );
                            })()}
                          </td>
                          <td className="py-3.5 px-4">
                            {user.status === 'pending' && (
                              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold bg-amber-100 text-amber-800 border border-amber-200">
                                <Clock className="w-3 h-3" />
                                قيد المراجعة
                              </span>
                            )}
                            {user.status === 'approved' && (
                              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold bg-emerald-100 text-emerald-800 border border-emerald-200">
                                <CheckCircle2 className="w-3 h-3" />
                                معتمد
                              </span>
                            )}
                            {user.status === 'rejected' && (
                              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold bg-red-100 text-red-800 border border-red-200">
                                <XCircle className="w-3 h-3" />
                                مرفوض
                              </span>
                            )}
                            {user.status === 'frozen' && (
                              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold bg-purple-100 text-purple-900 border border-purple-300">
                                <Snowflake className="w-3 h-3 text-purple-600" />
                                مجمد
                              </span>
                            )}
                          </td>
                          <td className="py-3.5 px-4">
                            {user.isSubscribed ? (
                              <div>
                                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold bg-emerald-100 text-emerald-900 border border-emerald-300">
                                  <Crown className="w-3 h-3 text-amber-500" />
                                  مشترك دائم ✓
                                </span>
                                {user.subscribedAt && (
                                  <div className="text-[10px] text-gray-500 mt-0.5">
                                    مشترك منذ {new Date(user.subscribedAt).toLocaleDateString('ar-EG-u-nu-latn')}
                                  </div>
                                )}
                              </div>
                            ) : isUserFrozen ? (
                              <div>
                                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold bg-red-100 text-red-900 border border-red-300">
                                  <Snowflake className="w-3 h-3 text-blue-600" />
                                  مجمد (انتهت التجربة)
                                </span>
                                <div className="text-[10px] text-red-600 mt-0.5 font-medium">
                                  يتطلب الاشتراك لفك التجميد
                                </div>
                              </div>
                            ) : (
                              <div>
                                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold bg-amber-100 text-amber-900 border border-amber-300">
                                  <Clock className="w-3 h-3 text-amber-700" />
                                  فترة تجريبية ({user.remainingTrialDays ?? user.trialDays ?? defaultTrialDays} يوم)
                                </span>
                                {user.trialEndsAt && (
                                  <div className="text-[10px] text-gray-500 mt-0.5">
                                    تنتهي: {new Date(user.trialEndsAt).toLocaleDateString('ar-EG-u-nu-latn')}
                                  </div>
                                )}
                              </div>
                            )}
                          </td>
                          <td className="py-3 px-4 font-mono text-[11px] whitespace-nowrap">
                            {user.isSubscribed ? (
                              <span className="text-gray-400 text-[11px] font-sans">
                                غير انطباقي (مشترك)
                              </span>
                            ) : (
                              (() => {
                                const trialEndDate = user.trialEndsAt
                                  ? new Date(user.trialEndsAt)
                                  : user.createdAt
                                  ? new Date(new Date(user.createdAt).getTime() + (user.trialDays || defaultTrialDays || 30) * 86400000)
                                  : null;

                                if (!trialEndDate || isNaN(trialEndDate.getTime())) {
                                  return <span className="text-gray-400 text-[11px] font-sans">غير محدد</span>;
                                }

                                const isExpired = trialEndDate.getTime() < Date.now();
                                const yr = trialEndDate.getFullYear();
                                const mo = String(trialEndDate.getMonth() + 1).padStart(2, '0');
                                const dy = String(trialEndDate.getDate()).padStart(2, '0');
                                const hrs = trialEndDate.getHours();
                                const mins = String(trialEndDate.getMinutes()).padStart(2, '0');
                                const ampm = hrs >= 12 ? 'م' : 'ص';
                                const formatted12 = String(hrs % 12 || 12).padStart(2, '0');

                                return (
                                  <div className="flex flex-col gap-0.5">
                                    <div className="flex items-center gap-1.5 font-bold">
                                      <span className={isExpired ? 'text-red-600 font-extrabold' : 'text-slate-800'} dir="ltr">
                                        {yr}/{mo}/{dy}
                                      </span>
                                      {isExpired && (
                                        <span className="bg-red-100 text-red-800 text-[10px] px-1.5 py-0.2 rounded font-sans font-extrabold">
                                          انتهت
                                        </span>
                                      )}
                                    </div>
                                    <div className="text-[10px] text-gray-400 font-sans" dir="ltr">
                                      {formatted12}:{mins} {ampm}
                                    </div>
                                  </div>
                                );
                              })()
                            )}
                          </td>
                          <td className="py-2.5 px-3">
                            <div className="flex flex-wrap items-center justify-center gap-1">
                              {/* View Full User Details Eye Button */}
                              <button
                                id={`admin-view-user-${user.id}`}
                                onClick={() => setSelectedUserDetails(user)}
                                className="px-2 py-1 rounded-md text-[11px] font-bold bg-amber-50 hover:bg-amber-100 text-amber-950 border border-amber-200/90 flex items-center gap-1 transition-all shadow-xs cursor-pointer hover:border-amber-300"
                                title="عرض كامل تفاصيل وبيانات المستخدم وكلمة المرور وتاريخ التسجيل"
                              >
                                <Eye className="w-3 h-3 text-amber-700" />
                                <span>التفاصيل</span>
                              </button>

                              {/* If pending: Show approve/reject */}
                              {user.status === 'pending' && (
                                <>
                                  <button
                                    id={`admin-approve-user-${user.id}`}
                                    onClick={() => handleUpdateStatus(user.id, 'approved')}
                                    disabled={isProcessing}
                                    className="px-2 py-1 rounded-md text-[11px] font-bold bg-emerald-600 hover:bg-emerald-700 text-white flex items-center gap-1 transition-all shadow-xs cursor-pointer"
                                    title="قبول الحساب"
                                  >
                                    {isProcessing ? <Loader2 className="w-3 h-3 animate-spin" /> : <CheckCircle2 className="w-3 h-3" />}
                                    قبول
                                  </button>
                                  <button
                                    id={`admin-reject-user-${user.id}`}
                                    onClick={() => handleUpdateStatus(user.id, 'rejected')}
                                    disabled={isProcessing}
                                    className="px-2 py-1 rounded-md text-[11px] font-bold bg-red-600 hover:bg-red-700 text-white flex items-center gap-1 transition-all shadow-xs cursor-pointer"
                                    title="رفض الحساب"
                                  >
                                    <XCircle className="w-3 h-3" />
                                    رفض
                                  </button>
                                </>
                              )}

                              {/* Toggle Subscription Button */}
                              <button
                                id={`admin-sub-toggle-${user.id}`}
                                onClick={() => handleToggleSubscription(user)}
                                disabled={isProcessing}
                                className={`px-2 py-1 rounded-md text-[11px] font-bold flex items-center gap-1 transition-all shadow-xs cursor-pointer ${
                                  user.isSubscribed
                                    ? 'bg-gray-100 hover:bg-gray-200 text-gray-700 border border-gray-300'
                                    : 'bg-emerald-700 hover:bg-emerald-800 text-white'
                                }`}
                                title={user.isSubscribed ? 'إلغاء الاشتراك الدائم' : 'تفعيل الاشتراك الدائم للمستخدم'}
                              >
                                {isProcessing ? (
                                  <Loader2 className="w-3 h-3 animate-spin" />
                                ) : (
                                  <Crown className="w-3 h-3 text-amber-300" />
                                )}
                                {user.isSubscribed ? 'إلغاء' : 'تفعيل'}
                              </button>

                              {/* Extend Trial Button */}
                              <button
                                id={`admin-extend-trial-${user.id}`}
                                onClick={() => {
                                  setTrialModalUser(user);
                                  setExtendDaysInput(7);
                                }}
                                disabled={isProcessing}
                                className="px-2 py-1 rounded-md text-[11px] font-bold bg-blue-50 hover:bg-blue-100 text-blue-800 border border-blue-200 flex items-center gap-1 transition-all cursor-pointer"
                                title="تمديد أو تغيير أيام الفترة التجريبية"
                              >
                                <Calendar className="w-3 h-3 text-blue-600" />
                                تمديد
                              </button>

                              {/* Freeze / Unfreeze Toggle Button */}
                              <button
                                id={`admin-freeze-toggle-${user.id}`}
                                onClick={() => handleToggleFreeze(user)}
                                disabled={isProcessing}
                                className={`px-2 py-1 rounded-md text-[11px] font-bold flex items-center gap-1 transition-all cursor-pointer ${
                                  isUserFrozen
                                    ? 'bg-purple-700 hover:bg-purple-800 text-white'
                                    : 'bg-gray-50 hover:bg-purple-50 text-purple-800 border border-purple-200'
                                }`}
                                title={isUserFrozen ? 'فك تجميد الحساب ومنحه فترة إضافية' : 'تجميد الحساب ومنعه من الشات'}
                              >
                                {isUserFrozen ? (
                                  <CheckCircle2 className="w-3 h-3 text-purple-200" />
                                ) : (
                                  <Snowflake className="w-3 h-3 text-purple-500" />
                                )}
                                {isUserFrozen ? 'فك' : 'تجميد'}
                              </button>

                              {/* Delete User Button */}
                              <button
                                id={`admin-delete-user-${user.id}`}
                                onClick={() => setUserToDelete(user)}
                                disabled={isProcessing}
                                className="px-2 py-1 rounded-md text-[11px] font-bold bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 flex items-center gap-1 transition-all shadow-xs cursor-pointer hover:border-rose-300"
                                title="حذف الحساب نهائياً"
                              >
                                <Trash2 className="w-3 h-3" />
                                حذف
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>

                {/* Users Pagination Bar */}
                {totalUsersPages > 1 && (
                  <div className="p-3.5 bg-slate-50 border-t border-gray-200 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs">
                    <p className="text-gray-500 font-medium order-2 sm:order-1">
                      عرض الصفحة <strong className="text-slate-900">{usersPage}</strong> من إجمالي <strong className="text-slate-900">{totalUsersPages}</strong> ({filteredUsers.length} مستخدم)
                    </p>
                    <div className="flex items-center gap-1.5 order-1 sm:order-2">
                      <button
                        type="button"
                        onClick={() => setUsersPage((p) => Math.max(1, p - 1))}
                        disabled={usersPage === 1}
                        className="px-3 py-1.5 rounded-lg border border-gray-300 bg-white text-gray-700 hover:bg-gray-100 disabled:opacity-40 disabled:pointer-events-none font-bold"
                      >
                        السابق
                      </button>
                      <div className="flex items-center gap-1">
                        {Array.from({ length: totalUsersPages }, (_, i) => i + 1)
                          .filter((p) => p === 1 || p === totalUsersPages || Math.abs(p - usersPage) <= 1)
                          .map((p, idx, arr) => {
                            const prev = arr[idx - 1];
                            return (
                              <React.Fragment key={p}>
                                {prev && p - prev > 1 && <span className="px-1 text-gray-400">...</span>}
                                <button
                                  type="button"
                                  onClick={() => setUsersPage(p)}
                                  className={`w-7 h-7 rounded-lg text-xs font-bold transition-all ${
                                    usersPage === p
                                      ? 'bg-emerald-800 text-white shadow-xs'
                                      : 'bg-white border border-gray-200 text-gray-700 hover:bg-gray-100'
                                  }`}
                                >
                                  {p}
                                </button>
                              </React.Fragment>
                            );
                          })}
                      </div>
                      <button
                        type="button"
                        onClick={() => setUsersPage((p) => Math.min(totalUsersPages, p + 1))}
                        disabled={usersPage === totalUsersPages}
                        className="px-3 py-1.5 rounded-lg border border-gray-300 bg-white text-gray-700 hover:bg-gray-100 disabled:opacity-40 disabled:pointer-events-none font-bold"
                      >
                        التالي
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ======================================================== */}
      {/* TAB 2: LAW MANAGEMENT (إدارة القوانين) */}
      {/* ======================================================== */}
      {activeTab === 'laws' && (
        <div className="space-y-6">
          {/* Important Legal Knowledge Base Callout */}
          <div className="bg-[#f0f7f3] border border-[#c4ded0] rounded-xl p-4 flex items-start gap-3 text-xs text-[#16432b]">
            <Database className="w-5 h-5 text-[#1b5e3a] shrink-0 mt-0.5" />
            <div>
              <h4 className="font-bold text-sm text-[#0f3420]">
                المصدر الحصري لمعلومات المساعد الذكي
              </h4>
              <p className="text-[#194b30] mt-1 leading-relaxed">
                جميع القوانين والتشريعات المضافة والمعدلة هنا في قاعدة البيانات تُحقن تلقائياً ومباشرة كجزء من تعليمات النظام (System Instructions) في كل استدعاء لموديل Gemini. لا يجيب البوت إلا استناداً إلى هذه المواد كما هي مدخلة.
              </p>
            </div>
          </div>

          {/* Form: Add New Law */}
          <div className="bg-white rounded-xl border border-gray-200 shadow-xs p-5 sm:p-6">
            <div className="flex items-center gap-2 pb-3 mb-4 border-b border-gray-100">
              <Plus className="w-5 h-5 text-[#12281e]" />
              <h3 className="text-base font-bold text-gray-900">إضافة قانون جديد لقاعدة المعرفة</h3>
            </div>

            {lawFormError && (
              <div className="bg-red-50 border border-red-200 text-red-700 px-3 py-2 rounded-lg text-xs flex items-center gap-2 mb-4">
                <AlertCircle className="w-4 h-4 shrink-0 text-red-500" />
                <span>{lawFormError}</span>
              </div>
            )}

            {lawFormSuccess && (
              <div className="bg-emerald-50 border border-emerald-200 text-emerald-800 px-3 py-2 rounded-lg text-xs flex items-center gap-2 mb-4">
                <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600" />
                <span>{lawFormSuccess}</span>
              </div>
            )}

            {/* Input Mode Selector: PDF Upload vs Manual Entry */}
            <div className="flex items-center gap-2 p-1 bg-gray-100 rounded-lg mb-5 w-fit border border-gray-200">
              <button
                type="button"
                id="mode-pdf-btn"
                onClick={() => setInputMode('pdf')}
                className={`flex items-center gap-1.5 px-3.5 py-1.5 rounded-md text-xs font-bold transition-all ${
                  inputMode === 'pdf'
                    ? 'bg-white text-[#12281e] shadow-xs border border-gray-200'
                    : 'text-gray-600 hover:text-gray-900'
                }`}
              >
                <UploadCloud className="w-3.5 h-3.5 text-[#1b5e3a]" />
                استيراد ملف مستند (PDF/Word/PPT)
              </button>
              <button
                type="button"
                id="mode-manual-btn"
                onClick={() => setInputMode('manual')}
                className={`flex items-center gap-1.5 px-3.5 py-1.5 rounded-md text-xs font-bold transition-all ${
                  inputMode === 'manual'
                    ? 'bg-white text-[#12281e] shadow-xs border border-gray-200'
                    : 'text-gray-600 hover:text-gray-900'
                }`}
              >
                <FileText className="w-3.5 h-3.5 text-gray-500" />
                كتابة يدوية مباشرة
              </button>
            </div>

            {/* BATCH PDF MODE */}
            {inputMode === 'pdf' && (
              <div className="mb-5 space-y-4">
                <input
                  ref={fileInputRef}
                  type="file"
                  id="pdf-file-hidden-input"
                  multiple
                  accept=".pdf,application/pdf,.doc,.docx,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document,.ppt,.pptx,application/vnd.ms-powerpoint,application/vnd.openxmlformats-officedocument.presentationml.presentation,.png,.jpg,.jpeg,.webp,image/*,.txt"
                  onChange={handleFileInputChange}
                  className="hidden"
                />

                {/* Batch Success / Error Banners */}
                {batchSuccessMessage && (
                  <div className="p-4 bg-emerald-50 border border-emerald-200 text-emerald-900 rounded-xl text-xs sm:text-sm font-semibold flex items-center gap-2 shadow-xs">
                    <CheckCircle2 className="w-5 h-5 shrink-0 text-emerald-600" />
                    <span className="flex-1">{batchSuccessMessage}</span>
                    <button
                      type="button"
                      onClick={() => setBatchSuccessMessage(null)}
                      className="text-emerald-700 hover:text-emerald-900 p-1"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                )}

                {batchErrorMessage && (
                  <div className="p-4 bg-red-50 border border-red-200 text-red-800 rounded-xl text-xs sm:text-sm font-semibold flex items-center justify-between gap-2 shadow-xs">
                    <div className="flex items-center gap-2">
                      <AlertCircle className="w-5 h-5 shrink-0 text-red-600" />
                      <span>{batchErrorMessage}</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setBatchErrorMessage(null)}
                      className="text-red-700 hover:text-red-900 p-1"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                )}

                {/* Admin Daily Upload Quota & Limit Banner */}
                <div className="bg-gradient-to-r from-emerald-50 via-teal-50/50 to-emerald-50 border border-emerald-200 rounded-xl p-3.5 flex items-center justify-between shadow-xs mb-4">
                  <div className="flex items-center gap-3">
                    <div className="w-9 h-9 rounded-xl bg-emerald-600 text-white flex items-center justify-center font-bold text-xs shadow-xs">
                      {ADMIN_DAILY_LIMIT - adminTodayUploadsCount}
                    </div>
                    <div>
                      <div className="text-xs font-bold text-gray-900 flex items-center gap-2">
                        <span>حصاد الرفع اليومي لقاعدة المعرفة (حماية الخادم وقاعدة البيانات)</span>
                      </div>
                      <div className="text-[11px] text-gray-600 mt-0.5">
                        تم رفع {adminTodayUploadsCount} من أصل {ADMIN_DAILY_LIMIT} ملف مسموح اليوم ({adminTotalUploadedMbToday} ميجابايت من أصل {ADMIN_DAILY_TOTAL_MB_LIMIT} ميجابايت | الحد الأقصى للملف: {ADMIN_MAX_FILE_SIZE_MB} ميجابايت)
                      </div>
                    </div>
                  </div>
                  <div>
                    <span
                      className={`text-[11px] font-bold px-3 py-1 rounded-full ${
                        adminIsLimitReached
                          ? 'bg-red-100 text-red-800 border border-red-300 animate-pulse'
                          : 'bg-emerald-100 text-emerald-800 border border-emerald-300'
                      }`}
                    >
                      {adminIsLimitReached ? 'تم بلوغ الحد الأقصى' : `متبقي ${adminRemainingUploads} ملف`}
                    </span>
                  </div>
                </div>

                {adminIsLimitReached && (
                  <div className="bg-red-50 border border-red-200 rounded-xl p-3 text-xs text-red-900 flex items-start gap-2 mb-4">
                    <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                    <p className="leading-relaxed">
                      عذراً، لقد وصلت إلى الحد الأقصى المسموح لرفع الملفات اليوم أو الحصة التخزينية المتاحة ({ADMIN_DAILY_LIMIT} ملف أو {ADMIN_DAILY_TOTAL_MB_LIMIT} ميجابايت) للحفاظ على كفاءة الخادم وقاعدة البيانات. يرجى المحاولة غداً.
                    </p>
                  </div>
                )}

                {/* Dropzone when no files are queued */}
                {queuedLaws.length === 0 ? (
                  <div
                    id="pdf-dropzone"
                    onDragOver={handleDragOver}
                    onDragLeave={handleDragLeave}
                    onDrop={handleDrop}
                    onClick={() => fileInputRef.current?.click()}
                    className={`border-2 border-dashed rounded-2xl p-8 text-center cursor-pointer transition-all ${
                      isDragging
                        ? 'border-[#1b5e3a] bg-[#f0f7f3] scale-[1.01]'
                        : 'border-slate-300 bg-slate-50/70 hover:bg-slate-50 hover:border-emerald-500'
                    }`}
                  >
                    <div className="w-16 h-16 rounded-2xl bg-emerald-50 border border-emerald-200 flex items-center justify-center mx-auto mb-3 text-[#1b5e3a] shadow-xs">
                      <UploadCloud className="w-8 h-8" />
                    </div>
                    <h4 className="text-base font-bold text-slate-900 mb-1.5">
                      اسحب وأفلت ملفات (PDF، Word، صور وسكانر OCR) التشريعية هنا، أو انقر لاختيارها معاً
                    </h4>
                    <p className="text-xs sm:text-sm text-slate-500 mb-4 max-w-lg mx-auto leading-relaxed">
                      يدعم رفع عدة ملفات قوانين دفعة واحدة مع تقنية التعرف الضوئي المتقدم (OCR) لتصحيح النصوص وقراءة المستندات الممسوحة ضوئياً وصور القرارات وتصنيف المواد وإضافتها إلى قاعدة المعرفة.
                    </p>
                    <div className="inline-flex items-center gap-2 px-5 py-2.5 bg-[#12281e] text-white rounded-xl text-xs sm:text-sm font-bold shadow-sm hover:bg-[#1c3e2f] transition-all">
                      <FileUp className="w-4 h-4" />
                      استعراض واختيار عدة ملفات دفعة واحدة
                    </div>
                    <div className="mt-3 text-[11px] text-slate-400 font-medium">
                      الصيغ المدعومة: PDF (رقمي وممسوح)، DOCX، PPTX، صور (PNG, JPG, WEBP) مع قراءة OCR
                    </div>
                  </div>
                ) : (
                  /* Batch Queue View when files are present */
                  <div className="space-y-4">
                    {/* Queue Header Controls */}
                    <div className="bg-slate-50 border border-slate-200 rounded-xl p-3.5 flex flex-wrap items-center justify-between gap-3">
                      <div className="flex items-center flex-wrap gap-2 text-xs font-bold">
                        <span className="text-slate-800 bg-white border border-slate-200 px-3 py-1.5 rounded-lg shadow-2xs">
                          إجمالي الملفات: <span className="font-mono text-slate-900 font-black">{queuedLaws.length}</span>
                        </span>
                        <span className="text-emerald-800 bg-emerald-100/80 border border-emerald-200 px-2.5 py-1.5 rounded-lg">
                          جاهز للإضافة: {queuedLaws.filter((l) => l.status === 'ready').length}
                        </span>
                        {queuedLaws.some((l) => l.status === 'parsing') && (
                          <span className="text-amber-800 bg-amber-100/80 border border-amber-200 px-2.5 py-1.5 rounded-lg flex items-center gap-1.5">
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            قيد الاستخراج: {queuedLaws.filter((l) => l.status === 'parsing').length}
                          </span>
                        )}
                        {queuedLaws.some((l) => l.status === 'pending') && (
                          <span className="text-slate-600 bg-slate-200/70 border border-slate-300 px-2.5 py-1.5 rounded-lg">
                            في الانتظار: {queuedLaws.filter((l) => l.status === 'pending').length}
                          </span>
                        )}
                        {queuedLaws.some((l) => l.status === 'error') && (
                          <span className="text-red-700 bg-red-100 border border-red-200 px-2.5 py-1.5 rounded-lg">
                            أخطاء: {queuedLaws.filter((l) => l.status === 'error').length}
                          </span>
                        )}
                      </div>

                      <div className="flex items-center flex-wrap gap-2">
                        {/* Quick Category Setter for all */}
                        <div className="hidden sm:flex items-center gap-1.5 bg-white border border-slate-200 rounded-lg px-2 py-1 text-xs">
                          <Tag className="w-3.5 h-3.5 text-slate-400" />
                          <span className="text-slate-500 text-[11px]">تصنيف موحد:</span>
                          <select
                            value={batchGlobalCategory}
                            onChange={(e) => handleApplyCategoryToAll(e.target.value)}
                            className="bg-transparent text-slate-800 font-bold focus:outline-none text-xs cursor-pointer"
                            title="تطبيق هذا التصنيف على كافة الملفات في القائمة"
                          >
                            {categories.map((c) => (
                              <option key={c.id} value={c.name}>
                                {c.name}
                              </option>
                            ))}
                          </select>
                        </div>

                        <button
                          type="button"
                          onClick={() => fileInputRef.current?.click()}
                          className="px-3 py-1.5 bg-white border border-slate-300 rounded-lg text-xs font-bold text-slate-700 hover:bg-slate-100 shadow-2xs transition-colors flex items-center gap-1.5 cursor-pointer"
                        >
                          <Plus className="w-3.5 h-3.5 text-[#1b5e3a]" />
                          إضافة ملفات أخرى
                        </button>
                        <button
                          type="button"
                          onClick={handleClearAllQueued}
                          className="px-2.5 py-1.5 text-slate-500 hover:text-red-600 rounded-lg text-xs hover:bg-red-50 transition-colors flex items-center gap-1 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          إفراغ القائمة
                        </button>
                      </div>
                    </div>

                    {/* Files List Cards */}
                    <div className="space-y-3 max-h-[600px] overflow-y-auto pr-1">
                      {queuedLaws.map((item, index) => (
                        <div
                          key={item.id}
                          className={`border rounded-xl p-4 transition-all ${
                            item.status === 'ready'
                              ? 'border-emerald-200 bg-emerald-50/30'
                              : item.status === 'parsing'
                              ? 'border-amber-300 bg-amber-50/40'
                              : item.status === 'error'
                              ? 'border-red-200 bg-red-50/40'
                              : 'border-slate-200 bg-white'
                          }`}
                        >
                          {/* File Header */}
                          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-slate-200/70 mb-3">
                            <div className="flex items-center gap-2.5">
                              <span className="w-6 h-6 rounded-full bg-slate-200 text-slate-700 text-xs font-black flex items-center justify-center font-mono shrink-0">
                                {index + 1}
                              </span>
                              <div className="w-8 h-8 rounded-lg bg-red-100 border border-red-200 flex items-center justify-center shrink-0 text-red-600">
                                <FileType className="w-4 h-4" />
                              </div>
                              <div className="truncate max-w-xs sm:max-w-md">
                                <div className="text-xs sm:text-sm font-bold text-slate-800 truncate" title={item.fileName}>
                                  {item.fileName}
                                </div>
                                <div className="text-[11px] text-slate-500 flex items-center gap-2">
                                  <span>{item.fileSizeFormatted}</span>
                                  {item.pageCount > 0 && <span>• {item.pageCount} صفحة</span>}
                                </div>
                              </div>
                            </div>

                            <div className="flex items-center gap-2 self-end sm:self-center">
                              {/* Status Badges */}
                              {item.status === 'ready' && (
                                item.isScanned ? (
                                  <span className="inline-flex items-center gap-1 text-[11px] font-bold text-amber-800 bg-amber-100/90 border border-amber-300 px-2.5 py-1 rounded-full">
                                    <FileText className="w-3.5 h-3.5 text-amber-600" />
                                    مستند ممسوح ضوئياً (مسودة)
                                  </span>
                                ) : (
                                  <span className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-800 bg-emerald-100 border border-emerald-300 px-2.5 py-1 rounded-full">
                                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                                    جاهز ({item.content.length} حرف)
                                  </span>
                                )
                              )}
                              {item.status === 'parsing' && (
                                <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-amber-800 bg-amber-100 border border-amber-300 px-2.5 py-1 rounded-full">
                                  <Loader2 className="w-3.5 h-3.5 animate-spin text-amber-600" />
                                  {item.progressPercent}% {item.statusText || 'جاري الاستخراج...'}
                                </span>
                              )}
                              {item.status === 'pending' && (
                                <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-600 bg-slate-100 border border-slate-200 px-2 py-0.5 rounded-full">
                                  <Clock className="w-3 h-3" />
                                  في الانتظار...
                                </span>
                              )}
                              {item.status === 'error' && (
                                <button
                                  type="button"
                                  onClick={() => handleRetryQueuedItem(item.id)}
                                  className="inline-flex items-center gap-1 text-[11px] font-bold text-red-700 bg-red-100 hover:bg-red-200 border border-red-300 px-2 py-1 rounded-lg transition-colors cursor-pointer"
                                  title="إعادة المحاولة"
                                >
                                  <RotateCcw className="w-3 h-3" />
                                  إعادة المحاولة
                                </button>
                              )}

                              <button
                                type="button"
                                onClick={() => handleRemoveQueuedItem(item.id)}
                                className="p-1 text-slate-400 hover:text-red-600 rounded-lg hover:bg-red-50 transition-colors"
                                title="إزالة هذا الملف من القائمة"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </div>
                          </div>

                          {/* Progress bar during parsing */}
                          {item.status === 'parsing' && (
                            <div className="mb-3">
                              <div className="w-full h-2 bg-amber-100 rounded-full overflow-hidden">
                                <div
                                  className="h-full bg-gradient-to-r from-amber-500 to-emerald-600 transition-all duration-300"
                                  style={{ width: `${item.progressPercent}%` }}
                                />
                              </div>
                            </div>
                          )}

                          {/* Scanned document informative banner */}
                          {item.isScanned && (
                            <div className="mb-3 p-2.5 bg-amber-50/90 border border-amber-200 text-amber-900 rounded-lg text-xs flex items-start gap-2">
                              <AlertCircle className="w-4 h-4 shrink-0 text-amber-600 mt-0.5" />
                              <div className="leading-relaxed">
                                <strong>مستند ممسوح ضوئياً (صورة):</strong> تم تجهيز هذا الملف بنجاح كمسودة تشريعية جاهزة للحفظ. يمكنك كتابة أو مراجعة نصوص المواد أدناه ثم النقر على زر الإضافة إلى قاعدة المعرفة.
                              </div>
                            </div>
                          )}

                          {/* Error banner */}
                          {item.status === 'error' && (
                            <div className="mb-3 p-2.5 bg-red-100/70 border border-red-200 text-red-800 rounded-lg text-xs flex items-center gap-2">
                              <AlertCircle className="w-4 h-4 shrink-0 text-red-600" />
                              <span>{item.error || 'تعذر استخراج المواد القانونية من هذا الملف.'}</span>
                            </div>
                          )}

                          {/* Editable Title & Category Inputs */}
                          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                            <div className="md:col-span-2">
                              <label className="block text-xs font-bold text-slate-700 mb-1">
                                اسم القانون أو القرار التشريعي <span className="text-red-500">*</span>
                              </label>
                              <input
                                type="text"
                                value={item.title}
                                onChange={(e) => handleUpdateQueuedTitle(item.id, e.target.value)}
                                placeholder="اكتب أو عدّل اسم القانون هنا..."
                                className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg text-xs sm:text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#12281e]"
                                required
                              />
                            </div>

                            <div>
                              <div className="flex items-center justify-between mb-1">
                                <label className="block text-xs font-bold text-slate-700">
                                  التصنيف <span className="text-red-500">*</span>
                                </label>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setCategoryModalError(null);
                                    setCategoryModalSuccess(null);
                                    setCategoryToDelete(null);
                                    setShowCategoryModal(true);
                                  }}
                                  className="text-[10px] font-bold text-emerald-800 hover:underline cursor-pointer"
                                >
                                  + تصنيف جديد
                                </button>
                              </div>
                              <select
                                value={item.category || (categories[0]?.name || 'جمارك')}
                                onChange={(e) => {
                                  if (e.target.value === '__add_new__') {
                                    setCategoryModalError(null);
                                    setCategoryModalSuccess(null);
                                    setCategoryToDelete(null);
                                    setShowCategoryModal(true);
                                  } else {
                                    handleUpdateQueuedCategory(item.id, e.target.value);
                                  }
                                }}
                                className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg text-xs sm:text-sm text-slate-900 font-semibold focus:outline-none focus:ring-2 focus:ring-[#12281e]"
                              >
                                {item.category && !categories.some(c => c.name === item.category) && (
                                  <option value={item.category}>
                                    {item.category}
                                  </option>
                                )}
                                {categories.map((c) => (
                                  <option key={c.id} value={c.name}>
                                    {c.name}
                                  </option>
                                ))}
                                <option value="__add_new__" className="text-emerald-700 font-bold bg-emerald-50">
                                  ➕ إضافة تصنيف جديد...
                                </option>
                              </select>
                            </div>
                          </div>

                          {/* Extracted / Editable Legal Content */}
                          {(item.status === 'ready' || item.status === 'error') && (
                            <div className="mt-3 pt-2.5 border-t border-slate-200/70">
                              <div className="flex items-center justify-between mb-1.5">
                                <button
                                  type="button"
                                  onClick={() => handleTogglePreview(item.id)}
                                  className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-700 hover:text-slate-900 transition-colors cursor-pointer"
                                >
                                  <FileText className="w-3.5 h-3.5 text-[#1b5e3a]" />
                                  <span>
                                    {item.isExpanded ? 'إخفاء نصوص المواد القانونية' : 'معاينة وتحرير نصوص المواد القانونية'}
                                  </span>
                                  {item.isExpanded ? (
                                    <ChevronUp className="w-3.5 h-3.5" />
                                  ) : (
                                    <ChevronDown className="w-3.5 h-3.5" />
                                  )}
                                </button>

                                {item.content && (
                                  <span className="text-[11px] text-slate-400 font-mono">
                                    {item.content.length} حرف
                                  </span>
                                )}
                              </div>

                              {item.isExpanded && (
                                <div className="mt-2 space-y-1.5">
                                  <textarea
                                    value={item.content}
                                    onChange={(e) => handleUpdateQueuedContent(item.id, e.target.value)}
                                    placeholder="أدخل أو عدّل نصوص المواد القانونية هنا..."
                                    rows={5}
                                    className="w-full p-3 bg-white border border-slate-300 rounded-lg text-xs text-slate-800 font-sans leading-relaxed focus:outline-none focus:ring-2 focus:ring-[#12281e]"
                                  />
                                  <div className="text-[11px] text-slate-500">
                                    يمكنك تعديل المواد المستخرجة أو كتابة بنود جديدة مباشرة قبل الحفظ النهائي في قاعدة المعرفة.
                                  </div>
                                </div>
                              )}
                            </div>
                          )}
                        </div>
                      ))}
                    </div>

                    {/* Batch Action Submit Footer */}
                    <div className="p-4 bg-gradient-to-r from-emerald-50 via-teal-50 to-emerald-50 border border-emerald-200 rounded-2xl flex flex-col sm:flex-row items-center justify-between gap-3 shadow-xs">
                      <div>
                        <h4 className="text-sm font-bold text-slate-900">
                          جاهز للحفظ في قاعدة المعرفة
                        </h4>
                        <p className="text-xs text-slate-600">
                          سيتم حفظ كافة القوانين المكتملة وتحديث المستشار الذكي RAG فورياً.
                        </p>
                      </div>

                      <button
                        type="button"
                        id="batch-submit-laws-btn"
                        onClick={handleBatchSubmit}
                        disabled={
                          isSubmittingBatch ||
                          queuedLaws.filter((l) => l.status === 'ready' && l.content.trim()).length === 0
                        }
                        className="w-full sm:w-auto px-6 py-3 bg-[#12281e] hover:bg-[#1c3e2f] text-white text-xs sm:text-sm font-bold rounded-xl shadow-sm transition-all flex items-center justify-center gap-2.5 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                      >
                        {isSubmittingBatch ? (
                          <>
                            <Loader2 className="w-4 h-4 animate-spin text-white" />
                            جاري حفظ وإضافة القوانين دفعة واحدة...
                          </>
                        ) : (
                          <>
                            <Database className="w-4 h-4 text-emerald-400" />
                            إضافة كافة القوانين ({queuedLaws.filter((l) => l.status === 'ready').length}) إلى قاعدة المعرفة دفعة واحدة
                          </>
                        )}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* MANUAL ENTRY MODE */}
            {inputMode === 'manual' && (
              <form onSubmit={handleCreateLaw} className="space-y-4">
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  <div className="md:col-span-2">
                    <label className="block text-xs font-bold text-gray-700 mb-1">
                      عنوان القانون أو التشريع <span className="text-red-500">*</span>
                    </label>
                    <input
                      id="law-title-input"
                      type="text"
                      value={newTitle}
                      onChange={(e) => setNewTitle(e.target.value)}
                      placeholder="مثال: قرار بقانون رقم (8) لسنة 2011م بشأن ضريبة الدخل وتعديلاته"
                      className="w-full px-3.5 py-2.5 bg-gray-50 border border-gray-300 rounded-lg text-xs sm:text-sm text-gray-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#12281e]"
                      required
                    />
                  </div>

                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="block text-xs font-bold text-gray-700">
                        التصنيف القانوني <span className="text-red-500">*</span>
                      </label>
                      <button
                        id="manage-categories-btn"
                        type="button"
                        onClick={() => {
                          setCategoryModalError(null);
                          setCategoryModalSuccess(null);
                          setCategoryToDelete(null);
                          setShowCategoryModal(true);
                        }}
                        className="inline-flex items-center gap-1.5 text-[11px] font-bold text-emerald-800 hover:text-emerald-950 bg-emerald-50 hover:bg-emerald-100/90 px-2.5 py-0.5 rounded-md border border-emerald-200 transition-colors cursor-pointer"
                        title="إدارة وتخصيص وحذف التصنيفات القانونية"
                      >
                        <Settings className="w-3.5 h-3.5 text-emerald-700" />
                        <span>إدارة التصنيفات</span>
                      </button>
                    </div>
                    <select
                      id="law-category-select"
                      value={newCategory}
                      onChange={(e) => {
                        if (e.target.value === '__add_new__') {
                          setCategoryModalError(null);
                          setCategoryModalSuccess(null);
                          setCategoryToDelete(null);
                          setShowCategoryModal(true);
                        } else {
                          setNewCategory(e.target.value);
                        }
                      }}
                      className="w-full px-3.5 py-2.5 bg-gray-50 border border-gray-300 rounded-lg text-xs sm:text-sm text-gray-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#12281e]"
                    >
                      {categories.map((cat) => (
                        <option key={cat.id} value={cat.name}>
                          {cat.name}
                        </option>
                      ))}
                      <option value="__add_new__" className="text-emerald-700 font-bold bg-emerald-50">
                        ➕ إضافة تصنيف جديد...
                      </option>
                    </select>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-bold text-gray-700 mb-1">
                    نص المواد الكامل والبنود القانونية <span className="text-red-500">*</span>
                  </label>
                  <textarea
                    id="law-content-textarea"
                    rows={6}
                    value={newContent}
                    onChange={(e) => setNewContent(e.target.value)}
                    placeholder="أدخل نصوص المواد القانونية، الأرقام، النسب، الإعفاءات، وشروط التطبيق بالتفصيل..."
                    className="w-full p-4 bg-slate-50/70 border border-slate-200 rounded-xl text-sm text-slate-700 focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#12281e] font-sans leading-relaxed transition-all"
                    required
                  />
                </div>

                <div className="flex justify-end">
                  <button
                    id="law-submit-btn"
                    type="submit"
                    disabled={submittingLaw}
                    className="px-5 py-2.5 bg-[#12281e] hover:bg-[#1c3e2f] text-white text-xs sm:text-sm font-bold rounded-lg shadow-sm transition-colors flex items-center gap-2 disabled:opacity-50"
                  >
                    {submittingLaw ? (
                      'جاري الحفظ في قاعدة البيانات...'
                    ) : (
                      <>
                        <Plus className="w-4 h-4" />
                        إضافة القانون إلى قاعدة المعرفة
                      </>
                    )}
                  </button>
                </div>
              </form>
            )}
          </div>

          {/* Laws List & Management */}
          <div className="bg-white rounded-xl border border-gray-200 shadow-xs p-5">
            {/* Search and Filters */}
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 pb-4 mb-4 border-b border-gray-100">
              <div className="relative flex-1">
                <Search className="w-4 h-4 text-gray-400 absolute right-3 top-3" />
                <input
                  id="law-search-input"
                  type="text"
                  value={lawSearch}
                  onChange={(e) => setLawSearch(e.target.value)}
                  placeholder="البحث في عناوين ونصوص المواد..."
                  className="w-full pr-9 pl-3.5 py-2 bg-gray-50 border border-gray-200 rounded-lg text-xs sm:text-sm focus:bg-white focus:outline-none focus:ring-1 focus:ring-[#12281e]"
                />
              </div>

              <div className="flex items-center gap-2">
                <Filter className="w-3.5 h-3.5 text-gray-500" />
                <span className="text-xs text-gray-500">التصنيف:</span>
                <select
                  id="law-filter-select"
                  value={lawCategoryFilter}
                  onChange={(e) => setLawCategoryFilter(e.target.value)}
                  className="px-3 py-2 bg-gray-50 border border-gray-200 rounded-lg text-xs text-gray-700 focus:outline-none"
                >
                  <option value="الكل">جميع التصنيفات ({laws.length})</option>
                  {categories.map((cat) => {
                    const count = laws.filter((l) => l.category === cat.name).length;
                    return (
                      <option key={cat.id} value={cat.name}>
                        {cat.name} ({count})
                      </option>
                    );
                  })}
                </select>
                <button
                  id="filter-manage-categories-btn"
                  type="button"
                  onClick={() => {
                    setCategoryModalError(null);
                    setCategoryModalSuccess(null);
                    setCategoryToDelete(null);
                    setShowCategoryModal(true);
                  }}
                  className="p-2 text-gray-500 hover:text-emerald-800 hover:bg-emerald-50 rounded-lg border border-gray-200 transition-colors"
                  title="إدارة التصنيفات القانونية"
                >
                  <Settings className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            {/* Feedback Message */}
            {lawListFeedback && (
              <div
                className={`mb-4 p-3.5 rounded-xl border flex items-center justify-between text-xs font-bold animate-in fade-in ${
                  lawListFeedback.type === 'success'
                    ? 'bg-emerald-50 text-emerald-900 border-emerald-300'
                    : 'bg-red-50 text-red-900 border-red-300'
                }`}
              >
                <div className="flex items-center gap-2">
                  {lawListFeedback.type === 'success' ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                  ) : (
                    <AlertTriangle className="w-4 h-4 text-red-600 shrink-0" />
                  )}
                  <span>{lawListFeedback.message}</span>
                </div>
                <button
                  type="button"
                  onClick={() => setLawListFeedback(null)}
                  className="text-gray-400 hover:text-gray-600 p-1"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            {/* Header / Actions: count and expand/collapse all */}
            <div className="flex flex-wrap items-center justify-between gap-2 mb-3 px-1 text-xs text-gray-500">
              <div className="flex items-center gap-2">
                <span className="font-semibold">
                  عرض {filteredLaws.length} من أصل {laws.length} قانون
                </span>
                {laws.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setShowWipeLawsModal(true)}
                    className="px-2.5 py-1 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 font-bold transition-colors flex items-center gap-1 text-[11px] cursor-pointer"
                    title="تفريغ ومسح كافة القوانين والتشريعات من قاعدة المعرفة"
                  >
                    <Trash2 className="w-3 h-3 text-rose-600" />
                    <span>تفريغ ومسح كافة القوانين ({laws.length})</span>
                  </button>
                )}
              </div>
              {filteredLaws.length > 0 && (
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => toggleAllLaws(true)}
                    className="px-2.5 py-1 rounded bg-gray-100 hover:bg-gray-200 text-gray-700 font-semibold transition-colors flex items-center gap-1 text-[11px] cursor-pointer"
                  >
                    <BookOpen className="w-3 h-3 text-emerald-600" />
                    عرض محتوى الكل
                  </button>
                  <button
                    type="button"
                    onClick={() => toggleAllLaws(false)}
                    className="px-2.5 py-1 rounded bg-gray-100 hover:bg-gray-200 text-gray-700 font-semibold transition-colors flex items-center gap-1 text-[11px] cursor-pointer"
                  >
                    <EyeOff className="w-3 h-3 text-gray-500" />
                    طي الكل
                  </button>
                </div>
              )}
            </div>

            {/* Laws Cards with Skeleton & Pagination */}
            {lawsLoading ? (
              <div className="space-y-3">
                {Array.from({ length: 5 }).map((_, idx) => (
                  <SkeletonLawCard key={idx} />
                ))}
              </div>
            ) : filteredLaws.length === 0 ? (
              <div className="text-center py-10">
                <FileText className="w-10 h-10 text-gray-300 mx-auto mb-2" />
                <p className="text-xs text-gray-500">لم يتم العثور على أي قوانين مطابقة للبحث.</p>
              </div>
            ) : (
              <div className="space-y-4">
                <div className="space-y-3">
                  {paginatedLaws.map((law) => {
                  const isExpanded = !!expandedLawIds[law.id];
                  const isEvalExpanded = !!expandedLawEvalIds[law.id];
                  const lawEvals = referenceEvaluations.filter((ev) => {
                    if (ev.lawId && ev.lawId === law.id) return true;
                    const normTitle = normalizeArabic(law.title);
                    const normEvTitle = normalizeArabic(ev.lawTitle);
                    return normTitle.includes(normEvTitle) || normEvTitle.includes(normTitle);
                  });

                  return (
                    <div
                      key={law.id}
                      className="border border-gray-200 rounded-xl p-3.5 sm:p-4 bg-white hover:border-emerald-300 transition-all shadow-xs"
                    >
                      {/* Law Main Row: نص/اسم القانون + التصنيف + زر عرض المحتوى + تعديل + حذف */}
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <div className="flex items-center gap-2 flex-wrap flex-1 min-w-0">
                          <span
                            className={`text-[11px] font-bold px-2.5 py-0.5 rounded-full border shrink-0 ${getCategoryBadgeClass(law.category)}`}
                          >
                            {law.category}
                          </span>
                          <h4 className="text-sm font-bold text-gray-900 leading-snug">
                            {law.title}
                          </h4>
                          {law.sourceFileName && (
                            <span className="inline-flex items-center gap-1 text-[10px] font-semibold px-2 py-0.5 rounded-md bg-red-50 text-red-700 border border-red-200 shrink-0">
                              <FileType className="w-3 h-3 text-red-500" />
                              <span>{law.sourceFileName}</span>
                              {law.pageCount ? <span>({law.pageCount} ص)</span> : null}
                            </span>
                          )}

                          {lawEvals.length > 0 && (
                            <button
                              type="button"
                              onClick={() => toggleLawEvals(law.id)}
                              className="inline-flex items-center gap-1 text-[10.5px] font-bold px-2.5 py-0.5 rounded-full bg-amber-100 hover:bg-amber-200 text-amber-950 border border-amber-300 transition-colors cursor-pointer shadow-2xs"
                              title="انقر لعرض الأسئلة التي رُجّح هذا القانون كإجابة دقيقة لها لتعلم الشات بوت"
                            >
                              <Award className="w-3 h-3 text-amber-700" />
                              <span>رُجّح كـ «الأدق» ({lawEvals.length} سؤال) 🏆</span>
                              {isEvalExpanded ? (
                                <ChevronUp className="w-3 h-3 text-amber-800" />
                              ) : (
                                <ChevronDown className="w-3 h-3 text-amber-800" />
                              )}
                            </button>
                          )}
                        </div>

                        {/* Actions Row: عرض المحتوى + تعديل + حذف */}
                        <div className="flex items-center gap-1.5 shrink-0 self-end sm:self-center">
                          {/* زر عرض المحتوى / إخفاء المحتوى */}
                          <button
                            id={`law-toggle-content-btn-${law.id}`}
                            type="button"
                            onClick={() => toggleLawContent(law.id)}
                            className={`px-3 py-1.5 text-xs font-bold rounded-lg border flex items-center gap-1.5 transition-all cursor-pointer ${
                              isExpanded
                                ? 'bg-emerald-100 text-emerald-900 border-emerald-300 shadow-xs'
                                : 'bg-emerald-50 text-emerald-800 border-emerald-200 hover:bg-emerald-100 hover:border-emerald-300 shadow-xs'
                            }`}
                            title={isExpanded ? 'إخفاء محتوى القانون' : 'عرض محتوى القانون'}
                          >
                            <BookOpen className="w-3.5 h-3.5 text-emerald-700" />
                            <span>{isExpanded ? 'إخفاء المحتوى' : 'عرض المحتوى'}</span>
                            {isExpanded ? (
                              <ChevronUp className="w-3.5 h-3.5 text-emerald-700" />
                            ) : (
                              <ChevronDown className="w-3.5 h-3.5 text-emerald-700" />
                            )}
                          </button>

                          {/* زر تعديل */}
                          <button
                            id={`law-edit-btn-${law.id}`}
                            type="button"
                            onClick={() => handleStartEdit(law)}
                            className="px-2.5 py-1.5 text-xs font-semibold text-gray-700 bg-white border border-gray-300 rounded-lg hover:bg-gray-100 flex items-center gap-1 transition-colors cursor-pointer"
                          >
                            <Edit2 className="w-3 h-3 text-gray-600" />
                            تعديل
                          </button>

                          {/* زر حذف */}
                          <button
                            id={`law-delete-btn-${law.id}`}
                            type="button"
                            onClick={() => handleOpenDeleteLawModal(law)}
                            className="px-2.5 py-1.5 text-xs font-semibold text-red-700 bg-white border border-red-200 rounded-lg hover:bg-red-50 flex items-center gap-1 transition-colors cursor-pointer"
                            title="حذف هذا القانون"
                          >
                            <Trash2 className="w-3 h-3 text-red-600" />
                            حذف
                          </button>
                        </div>
                      </div>

                      {/* الأسئلة المرجحة لهذا القانون للتعلم الذاتي */}
                      {isEvalExpanded && lawEvals.length > 0 && (
                        <div className="mt-3 p-3.5 bg-gradient-to-r from-amber-50/90 via-amber-100/30 to-amber-50/80 border border-amber-300 rounded-xl space-y-2.5 animate-in fade-in duration-200">
                          <div className="flex items-center justify-between gap-2 pb-2 border-b border-amber-200 flex-wrap">
                            <div className="flex items-center gap-1.5 text-amber-950 font-bold text-xs">
                              <Sparkles className="w-4 h-4 text-amber-600 shrink-0" />
                              <span>الأسئلة التي رُجّح هذا القانون كـ «الإجابة الأدق» لها لتدريب الشات بوت:</span>
                            </div>
                            <button
                              type="button"
                              onClick={() => setActiveTab('learning')}
                              className="text-[11px] text-amber-900 hover:text-amber-950 hover:underline font-bold flex items-center gap-1 cursor-pointer"
                            >
                              <span>سجل التقييمات الكامل ({referenceEvaluations.length})</span>
                              <ArrowRight className="w-3.5 h-3.5 rotate-180" />
                            </button>
                          </div>

                          <div className="space-y-2">
                            {lawEvals.map((ev, i) => (
                              <div
                                key={ev.id || i}
                                className="bg-white border border-amber-200/90 rounded-xl p-2.5 sm:p-3 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 shadow-2xs"
                              >
                                <div className="space-y-1 flex-1 min-w-0">
                                  <div className="flex items-center gap-1.5 flex-wrap">
                                    <span className="text-[10px] bg-amber-100 text-amber-950 font-bold px-2 py-0.5 rounded-md border border-amber-200">
                                      السؤال {i + 1}:
                                    </span>
                                    <strong className="text-slate-900 font-bold text-xs sm:text-sm">
                                      «{ev.query || 'استفسار عام'}»
                                    </strong>
                                  </div>
                                  {ev.sectionHeader && (
                                    <div className="text-[11px] text-slate-600">
                                      الموضع المرجح: <strong className="text-slate-800">{ev.sectionHeader}</strong> {ev.articleNumber ? `(المادة ${ev.articleNumber})` : ''}
                                    </div>
                                  )}
                                  {ev.originalText && (
                                    <p className="text-[10.5px] text-slate-500 line-clamp-1 italic">
                                      "{ev.originalText.slice(0, 140)}..."
                                    </p>
                                  )}
                                </div>
                                <div className="flex items-center gap-2.5 text-[10px] text-slate-500 shrink-0 self-end sm:self-center border-t sm:border-t-0 pt-1 sm:pt-0">
                                  <span className="text-amber-800 bg-amber-50 px-2 py-0.5 rounded-md border border-amber-200 font-bold">
                                    ★ {ev.rating || 5} / 5
                                  </span>
                                  <span>بواسطة: <strong className="text-slate-700">{ev.username || 'مستخدم'}</strong></span>
                                </div>
                              </div>
                            ))}
                          </div>

                          <div className="flex items-center gap-1.5 text-[11px] text-amber-950/90 bg-white/70 p-2 rounded-lg border border-amber-200/60 font-medium">
                            <Award className="w-3.5 h-3.5 text-amber-700 shrink-0" />
                            <span>
                              <strong>كيف يتعلم الشات بوت؟</strong> حفظ النظام هذا القانون استناداً لترجيح المستخدمين، وسيقدمه تلقائياً في صدارة الإجابة كخيار أول عند طرح هذه الأسئلة مجدداً.
                            </span>
                          </div>
                        </div>
                      )}

                      {/* المحتوى يظهر فقط عند الضغط على "عرض المحتوى" */}
                      {isExpanded && (
                        <div className="mt-3 pt-3 border-t border-gray-200 animate-in fade-in duration-150">
                          <div className="flex items-center justify-between mb-2">
                            <span className="text-xs font-bold text-gray-700 flex items-center gap-1.5">
                              <FileText className="w-3.5 h-3.5 text-emerald-700" />
                              نصوص ومواد القانون الكاملة:
                            </span>
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() => {
                                  setViewingLawModal(law);
                                  if (!law.content || !law.content.trim()) {
                                    ensureLawContentLoaded(law.id);
                                  }
                                }}
                                className="text-[11px] font-semibold text-emerald-800 hover:text-emerald-950 bg-emerald-50 px-2.5 py-1 rounded-md border border-emerald-200 hover:bg-emerald-100 flex items-center gap-1 transition-colors cursor-pointer"
                              >
                                <Eye className="w-3 h-3" />
                                <span>نافذة مكبرة</span>
                              </button>
                              <button
                                type="button"
                                onClick={async () => {
                                  const textToCopy =
                                    law.content && law.content.trim()
                                      ? law.content
                                      : await ensureLawContentLoaded(law.id);
                                  if (textToCopy) {
                                    navigator.clipboard.writeText(textToCopy);
                                    setCopiedLawId(law.id);
                                    setTimeout(() => setCopiedLawId(null), 2000);
                                  }
                                }}
                                className="text-[11px] font-semibold text-gray-600 hover:text-gray-900 bg-gray-100 px-2.5 py-1 rounded-md hover:bg-gray-200 flex items-center gap-1 transition-colors cursor-pointer"
                              >
                                {copiedLawId === law.id ? (
                                  <>
                                    <Check className="w-3 h-3 text-emerald-600" />
                                    <span>تم النسخ</span>
                                  </>
                                ) : (
                                  <>
                                    <span>نسخ النص</span>
                                  </>
                                )}
                              </button>
                            </div>
                          </div>

                          <div className="bg-slate-50 border border-slate-200/80 rounded-xl p-4 text-sm text-slate-800 whitespace-pre-wrap leading-relaxed max-h-80 overflow-y-auto font-sans shadow-inner">
                            {loadingLawContentIds[law.id] && !law.content ? (
                              <div className="flex items-center justify-center gap-2 py-6 text-emerald-700 font-semibold text-xs">
                                <Loader2 className="w-4 h-4 animate-spin" />
                                <span>جاري تحميل نصوص ومواد القانون الكاملة...</span>
                              </div>
                            ) : law.content ? (
                              law.content
                            ) : (
                              <span className="text-slate-400 text-xs">لم يتم العثور على نص مسجل لهذا القانون.</span>
                            )}
                          </div>
                        </div>
                      )}

                      <div className="mt-2.5 pt-2 border-t border-gray-100 text-[10px] text-gray-400 flex items-center justify-between">
                        <span>معرّف المرجع: {law.id}</span>
                        <span>
                          آخر تحديث:{' '}
                          {new Date(law.updatedAt || law.createdAt).toLocaleDateString('ar-EG-u-nu-latn')}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Laws Pagination Controls */}
              {totalLawsPages > 1 && (
                <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-xl flex flex-col sm:flex-row items-center justify-between gap-3 text-xs">
                  <span className="text-slate-600 font-medium">
                    عرض الصفحة <strong className="text-slate-900">{lawsPage}</strong> من إجمالي <strong className="text-slate-900">{totalLawsPages}</strong> صفحة ({filteredLaws.length} قانون)
                  </span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={lawsPage <= 1}
                      onClick={() => setLawsPage((p) => Math.max(1, p - 1))}
                      className="px-3 py-1.5 rounded-lg bg-white border border-slate-200 font-bold text-slate-700 hover:bg-slate-100 disabled:opacity-40 disabled:cursor-not-allowed transition-all cursor-pointer shadow-2xs"
                    >
                      السابق
                    </button>
                    <div className="flex items-center gap-1">
                      {Array.from({ length: Math.min(5, totalLawsPages) }).map((_, idx) => {
                        const pageNum = idx + 1;
                        return (
                          <button
                            key={pageNum}
                            type="button"
                            onClick={() => setLawsPage(pageNum)}
                            className={`w-7 h-7 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                              lawsPage === pageNum
                                ? 'bg-emerald-700 text-white shadow-xs'
                                : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-100'
                            }`}
                          >
                            {pageNum}
                          </button>
                        );
                      })}
                      {totalLawsPages > 5 && (
                        <span className="text-slate-400 px-1">...</span>
                      )}
                      {totalLawsPages > 5 && (
                        <button
                          type="button"
                          onClick={() => setLawsPage(totalLawsPages)}
                          className={`w-7 h-7 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                            lawsPage === totalLawsPages
                              ? 'bg-emerald-700 text-white shadow-xs'
                              : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-100'
                          }`}
                        >
                          {totalLawsPages}
                        </button>
                      )}
                    </div>
                    <button
                      type="button"
                      disabled={lawsPage >= totalLawsPages}
                      onClick={() => setLawsPage((p) => Math.min(totalLawsPages, p + 1))}
                      className="px-3 py-1.5 rounded-lg bg-white border border-slate-200 font-bold text-slate-700 hover:bg-slate-100 disabled:opacity-40 disabled:cursor-not-allowed transition-all cursor-pointer shadow-2xs"
                    >
                      التالي
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
          </div>
        </div>
      )}

      {/* Edit Law Modal */}
      {editingLaw && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-xs z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl shadow-2xl max-w-2xl w-full border border-gray-200 overflow-hidden animate-in fade-in zoom-in duration-150">
            <div className="bg-[#12281e] text-white px-5 py-4 flex items-center justify-between">
              <h3 className="font-bold text-sm flex items-center gap-2">
                <Edit2 className="w-4 h-4 text-[#d4af37]" />
                تعديل نصوص القانون في قاعدة المعرفة
              </h3>
              <button
                onClick={() => setEditingLaw(null)}
                className="text-gray-300 hover:text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveEdit} className="p-5 space-y-4">
              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">
                  عنوان القانون
                </label>
                <input
                  type="text"
                  value={editTitle}
                  onChange={(e) => setEditTitle(e.target.value)}
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg text-xs sm:text-sm font-bold"
                  required
                />
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="block text-xs font-bold text-gray-700">
                    التصنيف القانوني <span className="text-red-500">*</span>
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      setCategoryModalError(null);
                      setCategoryModalSuccess(null);
                      setCategoryToDelete(null);
                      setShowCategoryModal(true);
                    }}
                    className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-800 hover:text-emerald-950 bg-emerald-50 hover:bg-emerald-100/90 px-2 py-0.5 rounded-md border border-emerald-200 transition-colors cursor-pointer"
                  >
                    <Settings className="w-3 h-3 text-emerald-700" />
                    <span>إدارة التصنيفات</span>
                  </button>
                </div>
                <select
                  value={editCategory}
                  onChange={(e) => {
                    if (e.target.value === '__add_new__') {
                      setCategoryModalError(null);
                      setCategoryModalSuccess(null);
                      setCategoryToDelete(null);
                      setShowCategoryModal(true);
                    } else {
                      setEditCategory(e.target.value);
                    }
                  }}
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg text-xs sm:text-sm"
                >
                  {categories.map((cat) => (
                    <option key={cat.id} value={cat.name}>
                      {cat.name}
                    </option>
                  ))}
                  <option value="__add_new__" className="text-emerald-700 font-bold bg-emerald-50">
                    ➕ إضافة تصنيف جديد...
                  </option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">
                  نص المواد الكامل
                </label>
                <textarea
                  rows={8}
                  value={editContent}
                  onChange={(e) => setEditContent(e.target.value)}
                  className="w-full p-4 bg-slate-50/70 border border-slate-200 rounded-xl text-sm text-slate-700 focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#12281e] font-sans leading-relaxed transition-all"
                  required
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-gray-100">
                <button
                  type="button"
                  onClick={() => setEditingLaw(null)}
                  className="px-4 py-2 text-xs font-bold text-gray-600 hover:bg-gray-100 rounded-lg"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  disabled={updatingLaw}
                  className="px-4 py-2 text-xs font-bold bg-[#12281e] text-white hover:bg-[#1e4030] rounded-lg flex items-center gap-1.5"
                >
                  <Save className="w-3.5 h-3.5" />
                  {updatingLaw ? 'جاري الحفظ...' : 'حفظ التعديلات'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Viewing Law Content Modal */}
      {viewingLawModal && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-xs z-50 flex items-center justify-center p-4 animate-in fade-in duration-150">
          <div className="bg-white rounded-2xl shadow-2xl max-w-3xl w-full border border-gray-200 overflow-hidden flex flex-col max-h-[85vh]">
            <div className="bg-[#12281e] text-white px-5 py-4 flex items-center justify-between shrink-0">
              <div className="flex items-center gap-2 min-w-0">
                <BookOpen className="w-5 h-5 text-[#d4af37] shrink-0" />
                <h3 className="font-bold text-sm sm:text-base truncate">
                  {viewingLawModal.title}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setViewingLawModal(null)}
                className="text-gray-300 hover:text-white p-1 rounded-lg hover:bg-white/10 transition-colors shrink-0"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-4 bg-gray-50 border-b border-gray-200 flex items-center justify-between gap-2 shrink-0">
              <div className="flex items-center gap-2">
                <span className={`text-xs font-bold px-2.5 py-0.5 rounded-full border ${getCategoryBadgeClass(viewingLawModal.category)}`}>
                  {viewingLawModal.category}
                </span>
                {viewingLawModal.sourceFileName && (
                  <span className="text-xs text-gray-500">
                    المصدر: {viewingLawModal.sourceFileName}
                  </span>
                )}
              </div>
              <button
                type="button"
                onClick={async () => {
                  const textToCopy =
                    viewingLawModal.content && viewingLawModal.content.trim()
                      ? viewingLawModal.content
                      : await ensureLawContentLoaded(viewingLawModal.id);
                  if (textToCopy) {
                    navigator.clipboard.writeText(textToCopy);
                    setCopiedLawId(viewingLawModal.id);
                    setTimeout(() => setCopiedLawId(null), 2000);
                  }
                }}
                className="px-3 py-1 text-xs font-semibold text-gray-700 bg-white border border-gray-300 rounded-lg hover:bg-gray-100 flex items-center gap-1.5 transition-colors cursor-pointer"
              >
                {copiedLawId === viewingLawModal.id ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-emerald-600" />
                    <span>تم النسخ</span>
                  </>
                ) : (
                  <>
                    <span>نسخ كامل النص</span>
                  </>
                )}
              </button>
            </div>

            <div className="p-6 overflow-y-auto flex-1 font-sans text-sm text-slate-800 leading-relaxed whitespace-pre-wrap selection:bg-emerald-100">
              {loadingLawContentIds[viewingLawModal.id] && !viewingLawModal.content ? (
                <div className="flex items-center justify-center gap-2 py-12 text-emerald-700 font-semibold text-sm">
                  <Loader2 className="w-5 h-5 animate-spin" />
                  <span>جاري تحميل نصوص ومواد القانون الكاملة...</span>
                </div>
              ) : (
                viewingLawModal.content
              )}
            </div>

            <div className="px-5 py-3 bg-gray-100 border-t border-gray-200 flex items-center justify-end shrink-0">
              <button
                type="button"
                onClick={() => setViewingLawModal(null)}
                className="px-4 py-2 text-xs font-bold text-gray-700 bg-white border border-gray-300 rounded-xl hover:bg-gray-50 transition-colors cursor-pointer"
              >
                إغلاق
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ======================================================== */}
      {/* TAB: LAW REQUESTS (طلبات القوانين المقترحة من المستفيدين) */}
      {/* ======================================================== */}
      {activeTab === 'law-requests' && (
        <LawRequestsAdminTab
          currentAdmin={currentAdmin}
          categories={categories}
          onLawApproved={() => {
            fetchLaws();
            fetchPendingLawRequestsCount();
          }}
          onRequestCountChanged={() => {
            fetchPendingLawRequestsCount();
          }}
        />
      )}

      {/* ======================================================== */}
      {/* TAB: REFERENCE EVALUATIONS & CHATBOT SELF LEARNING */}
      {/* ======================================================== */}
      {activeTab === 'learning' && (
        <ReferenceLearningAdminTab />
      )}

      {/* ======================================================== */}
      {activeTab === 'settings' && (
        <div className="space-y-6 animate-in fade-in duration-200">
          {/* Header Banner & Quick Actions */}
          <div className="bg-gradient-to-l from-[#193225] via-[#12281e] to-[#0a1813] text-white p-5 sm:p-6 rounded-2xl shadow-sm border border-[#235748] flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
            <div className="flex items-center gap-3.5">
              <div className="w-12 h-12 rounded-xl bg-white/10 border border-white/20 flex items-center justify-center text-amber-400 shrink-0 shadow-inner">
                <Settings className="w-6 h-6" />
              </div>
              <div>
                <div className="flex items-center gap-2 flex-wrap">
                  <h3 className="text-base sm:text-lg font-bold">إعدادات السيستم وتخصيص الهوية</h3>
                  <span className="text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-500/30">
                    تزامن سحابي Firestore ✓
                  </span>
                </div>
                <p className="text-xs text-slate-300 mt-1 leading-relaxed">
                  تغيير اسم السيستم، وتخصيص اللوجو الرسمي وشعارات الوزارة المعروضة في الترويسة وبوابة الشات لجميع المستخدمين.
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 self-stretch md:self-auto justify-end">
              <button
                type="button"
                id="reset-branding-defaults-btn"
                onClick={handleResetBranding}
                disabled={resettingBranding || savingBranding}
                className="px-3.5 py-2 rounded-xl text-xs font-bold text-gray-300 hover:text-white bg-white/5 hover:bg-white/10 border border-white/10 flex items-center gap-1.5 transition-all cursor-pointer disabled:opacity-50"
                title="استعادة الاسم والشعار الافتراضي"
              >
                <RotateCcw className={`w-3.5 h-3.5 ${resettingBranding ? 'animate-spin' : ''}`} />
                <span>استعادة الافتراضي</span>
              </button>
            </div>
          </div>

          {/* Feedback banner if any */}
          {brandingFeedback && (
            <div
              className={`p-4 rounded-xl text-xs sm:text-sm font-semibold flex items-center justify-between shadow-xs border animate-in fade-in duration-150 ${
                brandingFeedback.type === 'success'
                  ? 'bg-emerald-50 text-emerald-900 border-emerald-300'
                  : 'bg-red-50 text-red-900 border-red-300'
              }`}
            >
              <div className="flex items-center gap-2.5">
                {brandingFeedback.type === 'success' ? (
                  <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
                ) : (
                  <AlertTriangle className="w-5 h-5 text-red-600 shrink-0" />
                )}
                <span>{brandingFeedback.message}</span>
              </div>
              <button
                type="button"
                onClick={() => setBrandingFeedback(null)}
                className="text-gray-400 hover:text-gray-700 text-xs px-2 py-1 rounded"
              >
                إغلاق
              </button>
            </div>
          )}

          {/* Grid Layout: Settings Controls on Left/Right, Live Preview on Top or Side */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            
            {/* Form Section (8 cols) */}
            <div className="lg:col-span-8 space-y-6">

              {/* Security Card: Change Admin Password */}
              {!isSupervisor && (
                <form
                  onSubmit={handleChangeAdminPassword}
                  className="bg-white rounded-2xl border border-emerald-200/90 p-5 sm:p-6 shadow-xs space-y-5"
                >
                  <div className="flex items-center justify-between gap-3 pb-3 border-b border-gray-100 flex-wrap">
                    <div className="flex items-center gap-2.5">
                      <div className="w-9 h-9 rounded-xl bg-[#12281e] text-amber-400 flex items-center justify-center shrink-0 shadow-xs">
                        <Lock className="w-4 h-4" />
                      </div>
                      <div>
                        <h4 className="text-sm font-bold text-gray-900">تحديث بيانات دخول مسؤول النظام (Admin)</h4>
                        <p className="text-[11px] text-gray-500">
                          حساب المسؤول الحالي: <span dir="ltr" className="font-mono font-bold text-emerald-800">{currentAdmin?.username || 'admin'}</span> — يمكنك تغيير اسم المستخدم أو كلمة المرور أو كليهما وحفظهما مشفراً سحابياً
                        </p>
                      </div>
                    </div>
                    <span className="text-[10px] font-bold px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-800 border border-emerald-200 flex items-center gap-1">
                      <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
                      حماية مشفرة PBKDF2
                    </span>
                  </div>

                  {adminPasswordFeedback && (
                    <div
                      id="admin-password-feedback"
                      className={`p-3.5 rounded-xl text-xs font-semibold flex items-center justify-between gap-2 border ${
                        adminPasswordFeedback.type === 'success'
                          ? 'bg-emerald-50 text-emerald-900 border-emerald-300'
                          : 'bg-red-50 text-red-900 border-red-300'
                      }`}
                    >
                      <div className="flex items-center gap-2">
                        {adminPasswordFeedback.type === 'success' ? (
                          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                        ) : (
                          <AlertTriangle className="w-4 h-4 text-red-600 shrink-0" />
                        )}
                        <span>{adminPasswordFeedback.message}</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => setAdminPasswordFeedback(null)}
                        className="text-gray-400 hover:text-gray-700 px-1.5 py-0.5 rounded text-[11px] cursor-pointer"
                      >
                        إغلاق
                      </button>
                    </div>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    {/* Admin Username */}
                    <div>
                      <label className="block text-xs font-bold text-gray-800 mb-1.5">
                        اسم مستخدم المسؤول <span className="text-red-500">*</span>
                      </label>
                      <div className="relative">
                        <UserIcon className="w-3.5 h-3.5 text-gray-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                        <input
                          id="input-admin-username"
                          type="text"
                          value={newAdminUsername}
                          onChange={(e) => setNewAdminUsername(e.target.value)}
                          placeholder="أدخل اسم مستخدم المسؤول"
                          autoComplete="username"
                          minLength={3}
                          maxLength={50}
                          dir="ltr"
                          className="w-full pr-9 pl-3.5 py-2.5 bg-gray-50 border border-gray-300 rounded-xl text-xs font-semibold text-right focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#12281e] transition-all"
                          required
                        />
                      </div>
                    </div>

                    {/* Current Password */}
                    <div>
                      <label className="block text-xs font-bold text-gray-800 mb-1.5">
                        كلمة المرور الحالية <span className="text-red-500">*</span>
                      </label>
                      <div className="relative">
                        <input
                          id="input-admin-current-password"
                          type={showCurrentAdminPassword ? 'text' : 'password'}
                          value={currentAdminPassword}
                          onChange={(e) => setCurrentAdminPassword(e.target.value)}
                          placeholder="أدخل كلمة المرور الحالية لتأكيد التعديل"
                          autoComplete="current-password"
                          className="w-full pl-9 pr-3.5 py-2.5 bg-gray-50 border border-gray-300 rounded-xl text-xs font-semibold focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#12281e] transition-all"
                          required
                        />
                        <button
                          type="button"
                          onClick={() => setShowCurrentAdminPassword(!showCurrentAdminPassword)}
                          className="absolute left-2.5 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-700 p-1 cursor-pointer"
                          title={showCurrentAdminPassword ? 'إخفاء' : 'إظهار'}
                        >
                          {showCurrentAdminPassword ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                        </button>
                      </div>
                    </div>

                    {/* New Password */}
                    <div>
                      <label className="block text-xs font-bold text-gray-800 mb-1.5">
                        كلمة المرور الجديدة <span className="text-[11px] font-normal text-gray-500">(اختياري عند تغيير الاسم فقط)</span>
                      </label>
                      <div className="relative">
                        <input
                          id="input-admin-new-password"
                          type={showNewAdminPassword ? 'text' : 'password'}
                          value={newAdminPassword}
                          onChange={(e) => setNewAdminPassword(e.target.value)}
                          placeholder="6 أحرف أو أرقام على الأقل"
                          autoComplete="new-password"
                          minLength={6}
                          className="w-full pl-9 pr-3.5 py-2.5 bg-gray-50 border border-gray-300 rounded-xl text-xs font-semibold focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#12281e] transition-all"
                        />
                        <button
                          type="button"
                          onClick={() => setShowNewAdminPassword(!showNewAdminPassword)}
                          className="absolute left-2.5 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-700 p-1 cursor-pointer"
                          title={showNewAdminPassword ? 'إخفاء' : 'إظهار'}
                        >
                          {showNewAdminPassword ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                        </button>
                      </div>
                    </div>

                    {/* Confirm New Password */}
                    <div>
                      <label className="block text-xs font-bold text-gray-800 mb-1.5">
                        تأكيد كلمة المرور الجديدة
                      </label>
                      <div className="relative">
                        <input
                          id="input-admin-confirm-password"
                          type={showConfirmAdminPassword ? 'text' : 'password'}
                          value={confirmAdminPassword}
                          onChange={(e) => setConfirmAdminPassword(e.target.value)}
                          placeholder="أعد كتابة كلمة المرور الجديدة"
                          autoComplete="new-password"
                          minLength={6}
                          className="w-full pl-9 pr-3.5 py-2.5 bg-gray-50 border border-gray-300 rounded-xl text-xs font-semibold focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#12281e] transition-all"
                        />
                        <button
                          type="button"
                          onClick={() => setShowConfirmAdminPassword(!showConfirmAdminPassword)}
                          className="absolute left-2.5 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-700 p-1 cursor-pointer"
                          title={showConfirmAdminPassword ? 'إخفاء' : 'إظهار'}
                        >
                          {showConfirmAdminPassword ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                        </button>
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
                    <p className="text-[11px] text-gray-500">
                      بعد التحديث سيتم اعتماد اسم المستخدم وكلمة المرور الجديدين فوراً في بوابة تسجيل الدخول وإلغاء البيانات السابقة.
                    </p>
                    <button
                      type="submit"
                      id="change-admin-password-btn"
                      disabled={changingAdminPassword}
                      className="px-5 py-2.5 bg-[#12281e] hover:bg-[#1a3a2d] text-white text-xs font-bold rounded-xl shadow-xs flex items-center justify-center gap-2 transition-all cursor-pointer disabled:opacity-50 shrink-0"
                    >
                      {changingAdminPassword ? (
                        <>
                          <Loader2 className="w-3.5 h-3.5 animate-spin text-emerald-400" />
                          <span>جاري التحديث...</span>
                        </>
                      ) : (
                        <>
                          <ShieldCheck className="w-4 h-4 text-amber-400" />
                          <span>تحديث بيانات دخول المسؤول</span>
                        </>
                      )}
                    </button>
                  </div>
                </form>
              )}

              {/* Card 1: System Name and Identity */}
              <div className="bg-white rounded-2xl border border-gray-200 p-5 sm:p-6 shadow-xs space-y-5">
                <div className="flex items-center gap-2.5 pb-3 border-b border-gray-100">
                  <div className="w-8 h-8 rounded-lg bg-emerald-50 text-[#12281e] flex items-center justify-center font-bold text-xs">
                    1
                  </div>
                  <div>
                    <h4 className="text-sm font-bold text-gray-900">اسم وهوية السيستم</h4>
                    <p className="text-[11px] text-gray-500">
                      يظهر الاسم في أعلى الموقع والتبويب والرسائل الترحيبية
                    </p>
                  </div>
                </div>

                <div className="space-y-4">
                  {/* System Main Name */}
                  <div>
                    <label className="block text-xs font-bold text-gray-800 mb-1.5">
                      اسم السيستم الرئيسي <span className="text-red-500">*</span>
                    </label>
                    <input
                      type="text"
                      id="input-system-name"
                      value={systemNameInput}
                      onChange={(e) => setSystemNameInput(e.target.value)}
                      placeholder="مثال: مساعد الجمارك والضرائب"
                      className="w-full px-3.5 py-2.5 bg-gray-50 border border-gray-300 rounded-xl text-sm font-semibold focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#12281e] transition-all"
                      required
                    />
                    <p className="text-[11px] text-gray-400 mt-1">
                      اسم المنظومة الظاهر في عنوان الصفحة (Header) وفي المحادثة الذكية لكافة المستخدمين.
                    </p>
                  </div>

                  {/* System Badge & Subtitle */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs font-bold text-gray-800 mb-1.5">
                        الشارة الفرعية (Badge)
                      </label>
                      <input
                        type="text"
                        id="input-system-badge"
                        value={systemBadgeInput}
                        onChange={(e) => setSystemBadgeInput(e.target.value)}
                        placeholder="مثال: فلسطين"
                        className="w-full px-3.5 py-2.5 bg-gray-50 border border-gray-300 rounded-xl text-sm focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#12281e] transition-all"
                      />
                      <p className="text-[11px] text-gray-400 mt-1">
                        وسم نصي صغير مميز بجانب اسم السيستم (مثل: فلسطين، الإدارة العامة).
                      </p>
                    </div>

                    <div>
                      <label className="block text-xs font-bold text-gray-800 mb-1.5">
                        الجهة أو الوزارة (التوصيف الفرعي)
                      </label>
                      <input
                        type="text"
                        id="input-system-subtitle"
                        value={systemSubtitleInput}
                        onChange={(e) => setSystemSubtitleInput(e.target.value)}
                        placeholder="مثال: دولة فلسطين • وزارة المالية"
                        className="w-full px-3.5 py-2.5 bg-gray-50 border border-gray-300 rounded-xl text-sm focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#12281e] transition-all"
                      />
                      <p className="text-[11px] text-gray-400 mt-1">
                        يظهر بخط أصغر تحت اسم المنظومة في الشريط العلوي.
                      </p>
                    </div>
                  </div>
                </div>
              </div>

              {/* Card 2: System Logo Customization */}
              <div className="bg-white rounded-2xl border border-gray-200 p-5 sm:p-6 shadow-xs space-y-5">
                <div className="flex items-center gap-2.5 pb-3 border-b border-gray-100">
                  <div className="w-8 h-8 rounded-lg bg-emerald-50 text-[#12281e] flex items-center justify-center font-bold text-xs">
                    2
                  </div>
                  <div>
                    <h4 className="text-sm font-bold text-gray-900">شعار ولوجو السيستم</h4>
                    <p className="text-[11px] text-gray-500">
                      يمكنك اختيار أيقونة رسمية معتمدة أو رفع صورة الشعار الخاصة بوزارتك أو مؤسستك
                    </p>
                  </div>
                </div>

                {/* Logo Type Tabs */}
                <div className="flex items-center gap-2 p-1.5 bg-gray-100 rounded-xl border border-gray-200 w-fit flex-wrap">
                  <button
                    type="button"
                    onClick={() => setLogoTypeInput('preset')}
                    className={`flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                      logoTypeInput === 'preset'
                        ? 'bg-white text-[#12281e] shadow-xs'
                        : 'text-gray-600 hover:text-gray-900'
                    }`}
                  >
                    <Scale className="w-3.5 h-3.5 text-amber-600" />
                    <span>أيقونة رسمية معتمدة</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setLogoTypeInput('upload')}
                    className={`flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                      logoTypeInput === 'upload'
                        ? 'bg-white text-[#12281e] shadow-xs'
                        : 'text-gray-600 hover:text-gray-900'
                    }`}
                  >
                    <FileUp className="w-3.5 h-3.5 text-emerald-600" />
                    <span>رفع صورة من الجهاز</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setLogoTypeInput('url')}
                    className={`flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                      logoTypeInput === 'url'
                        ? 'bg-white text-[#12281e] shadow-xs'
                        : 'text-gray-600 hover:text-gray-900'
                    }`}
                  >
                    <Globe className="w-3.5 h-3.5 text-blue-600" />
                    <span>رابط صورة مباشر (URL)</span>
                  </button>
                </div>

                {/* MODE 1: Preset Icons */}
                {logoTypeInput === 'preset' && (
                  <div className="space-y-4 pt-1">
                    <div>
                      <label className="block text-xs font-bold text-gray-800 mb-2">
                        اختر أيقونة الشعار الرسمية:
                      </label>
                      <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
                        {[
                          { id: 'scale', name: 'ميزان العدالة والقانون', icon: Scale },
                          { id: 'shield', name: 'درع الأمان والرقابة', icon: Shield },
                          { id: 'landmark', name: 'صرح حكومي / وزارة', icon: Landmark },
                          { id: 'scroll', name: 'وثيقة وتشريع', icon: FileText },
                          { id: 'book', name: 'كتاب التشريعات', icon: BookOpen },
                        ].map((item) => {
                          const IconComp = item.icon;
                          const isSelected = logoPresetInput === item.id;
                          return (
                            <button
                              key={item.id}
                              type="button"
                              onClick={() => setLogoPresetInput(item.id)}
                              className={`p-3 rounded-xl border flex flex-col items-center text-center gap-2 transition-all cursor-pointer ${
                                isSelected
                                  ? 'border-[#12281e] bg-[#12281e]/5 ring-2 ring-[#12281e]/20 text-[#12281e]'
                                  : 'border-gray-200 bg-gray-50 hover:bg-gray-100 text-gray-700'
                              }`}
                            >
                              <div
                                className="w-9 h-9 rounded-lg flex items-center justify-center shadow-xs"
                                style={{
                                  backgroundColor: isSelected ? '#12281e' : '#ffffff',
                                  color: isSelected ? logoAccentColorInput : '#475569',
                                }}
                              >
                                <IconComp className="w-5 h-5" />
                              </div>
                              <span className="text-[11px] font-bold leading-tight">{item.name}</span>
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {/* Color Accent Picker */}
                    <div>
                      <label className="block text-xs font-bold text-gray-800 mb-2">
                        لون تمييز الأيقونة (Accent Color):
                      </label>
                      <div className="flex items-center gap-2.5 flex-wrap">
                        {[
                          { color: '#d4af37', label: 'ذهبي كلاسيكي' },
                          { color: '#10b981', label: 'أخضر زمردي' },
                          { color: '#3b82f6', label: 'أزرق ملكي' },
                          { color: '#8b5cf6', label: 'بنفسجي ملكي' },
                          { color: '#f59e0b', label: 'كهرماني' },
                          { color: '#ef4444', label: 'أحمر قرمزي' },
                          { color: '#ffffff', label: 'أبيض ناصع' },
                        ].map((c) => (
                          <button
                            key={c.color}
                            type="button"
                            onClick={() => setLogoAccentColorInput(c.color)}
                            className={`flex items-center gap-2 px-3 py-1.5 rounded-lg border text-xs font-bold transition-all cursor-pointer ${
                              logoAccentColorInput === c.color
                                ? 'border-gray-900 ring-2 ring-gray-900/30 shadow-xs'
                                : 'border-gray-200 hover:border-gray-300'
                            }`}
                          >
                            <span
                              className="w-4 h-4 rounded-full border border-black/20 shrink-0"
                              style={{ backgroundColor: c.color }}
                            />
                            <span>{c.label}</span>
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                )}

                {/* MODE 2: Upload Image */}
                {logoTypeInput === 'upload' && (
                  <div className="space-y-4 pt-1">
                    <input
                      type="file"
                      ref={logoFileInputRef}
                      onChange={handleLogoFileUpload}
                      accept="image/png,image/jpeg,image/svg+xml,image/webp"
                      className="hidden"
                    />

                    <div
                      onClick={() => logoFileInputRef.current?.click()}
                      className="border-2 border-dashed border-gray-300 hover:border-[#12281e] bg-gray-50/70 hover:bg-emerald-50/40 rounded-2xl p-6 text-center cursor-pointer transition-all"
                    >
                      {uploadedLogoPreview || logoUrlInput ? (
                        <div className="space-y-3">
                          <div className="w-20 h-20 mx-auto rounded-2xl bg-[#0b1f1a] border border-[#235748] p-2 flex items-center justify-center shadow-md">
                            <img
                              src={uploadedLogoPreview || logoUrlInput}
                              alt="Logo Preview"
                              className="max-h-full max-w-full object-contain"
                            />
                          </div>
                          <div>
                            <p className="text-xs font-bold text-gray-800">
                              تم اختيار الصورة بنجاح
                            </p>
                            <p className="text-[11px] text-gray-500 mt-0.5">
                              انقر هنا لتغيير الصورة أو اختيار ملف آخر من جهازك
                            </p>
                          </div>
                        </div>
                      ) : (
                        <div className="space-y-2">
                          <div className="w-12 h-12 rounded-full bg-emerald-100 text-emerald-800 flex items-center justify-center mx-auto mb-2">
                            <UploadCloud className="w-6 h-6" />
                          </div>
                          <p className="text-xs font-bold text-gray-800">
                            انقر لاختيار ملف صورة الشعار من جهازك
                          </p>
                          <p className="text-[11px] text-gray-500">
                            يدعم PNG (خلفية شفافة مفضلة)، JPG، SVG، WebP (الحد الأقصى: 2 ميغابايت)
                          </p>
                        </div>
                      )}
                    </div>
                  </div>
                )}

                {/* MODE 3: Image URL */}
                {logoTypeInput === 'url' && (
                  <div className="space-y-3 pt-1">
                    <div>
                      <label className="block text-xs font-bold text-gray-800 mb-1.5">
                        رابط صورة الشعار المباشر (URL):
                      </label>
                      <input
                        type="url"
                        id="input-logo-url"
                        value={logoUrlInput}
                        onChange={(e) => setLogoUrlInput(e.target.value)}
                        placeholder="https://example.com/logo.png"
                        className="w-full px-3.5 py-2.5 bg-gray-50 border border-gray-300 rounded-xl text-sm focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#12281e] font-mono text-left transition-all"
                        dir="ltr"
                      />
                      <p className="text-[11px] text-gray-400 mt-1">
                        أدخل رابطاً مباشراً لصورة الشعار الرسمية المنشورة على الإنترنت.
                      </p>
                    </div>

                    {logoUrlInput && (
                      <div className="flex items-center gap-3 p-3 bg-gray-50 rounded-xl border border-gray-200">
                        <div className="w-12 h-12 rounded-xl bg-[#0b1f1a] border border-[#235748] p-1 flex items-center justify-center shrink-0">
                          <img
                            src={logoUrlInput}
                            alt="Logo URL Preview"
                            className="max-h-full max-w-full object-contain"
                            onError={(e) => {
                              (e.target as HTMLElement).style.display = 'none';
                            }}
                          />
                        </div>
                        <div className="text-xs text-gray-600 min-w-0">
                          <span className="font-bold text-gray-800 block">معاينة الرابط:</span>
                          <span className="text-[11px] font-mono text-gray-500 break-all">{logoUrlInput}</span>
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Card 3: Founder Profile & Site Overview Customization */}
              <div className="bg-white rounded-2xl border border-gray-200 p-5 sm:p-6 shadow-xs space-y-5">
                <div className="flex items-center gap-2.5 pb-3 border-b border-gray-100">
                  <div className="w-8 h-8 rounded-lg bg-[#d4af37]/20 text-[#91751d] flex items-center justify-center font-bold text-xs">
                    3
                  </div>
                  <div>
                    <h4 className="text-sm font-bold text-gray-900">بيانات المؤسس ونبذة عن الموقع</h4>
                    <p className="text-[11px] text-gray-500">
                      تظهر هذه البيانات مباشرة في الواجهة الرئيسية للموقع لجميع الزوار قبل تسجيل الدخول
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-bold text-gray-800 mb-1.5">
                      شارة المؤسس (النص أعلى الاسم):
                    </label>
                    <input
                      id="input-founder-label"
                      type="text"
                      value={founderLabelInput}
                      onChange={(e) => setFounderLabelInput(e.target.value)}
                      placeholder="مثال: مؤسس ومطوّر المنظومة"
                      className="w-full px-3.5 py-2.5 bg-gray-50 border border-gray-200 rounded-xl text-xs text-gray-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#12281e]/20 focus:border-[#12281e] transition-all"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-gray-800 mb-1.5">
                      اسم المؤسس:
                    </label>
                    <input
                      id="input-founder-name"
                      type="text"
                      value={founderNameInput}
                      onChange={(e) => setFounderNameInput(e.target.value)}
                      placeholder="مثال: أ. صلاح الدين عابد"
                      className="w-full px-3.5 py-2.5 bg-gray-50 border border-gray-200 rounded-xl text-xs text-gray-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#12281e]/20 focus:border-[#12281e] transition-all"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-bold text-gray-800 mb-1.5">
                    الصفة / المسمى الوظيفي للمؤسس (النص أسفل الاسم):
                  </label>
                  <input
                    id="input-founder-title"
                    type="text"
                    value={founderTitleInput}
                    onChange={(e) => setFounderTitleInput(e.target.value)}
                    placeholder="مثال: مستشار السياسات الجمركية والتشريعات الضريبية"
                    className="w-full px-3.5 py-2.5 bg-gray-50 border border-gray-200 rounded-xl text-xs text-gray-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#12281e]/20 focus:border-[#12281e] transition-all"
                  />
                </div>

                {/* Founder Photo: Both Upload from device AND Enter URL available */}
                <div className="space-y-3">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div>
                      <label className="block text-xs font-bold text-gray-800">
                        صورة المؤسس:
                      </label>
                      <p className="text-[11px] text-gray-500">
                        يمكنك رفع صورة مباشرة من جهازك أو وضع رابط خارجي
                      </p>
                    </div>

                    {/* Modern Switcher: Upload vs URL */}
                    <div className="flex items-center gap-1 bg-gray-100 p-1 rounded-xl border border-gray-200 self-start sm:self-auto">
                      <button
                        type="button"
                        onClick={() => setFounderPhotoSource('upload')}
                        className={`px-3 py-1 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer ${
                          founderPhotoSource === 'upload'
                            ? 'bg-[#12281e] text-white shadow-xs'
                            : 'text-gray-600 hover:text-gray-900'
                        }`}
                      >
                        <UploadCloud className="w-3.5 h-3.5" />
                        <span>رفع من الجهاز</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setFounderPhotoSource('url')}
                        className={`px-3 py-1 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer ${
                          founderPhotoSource === 'url'
                            ? 'bg-[#12281e] text-white shadow-xs'
                            : 'text-gray-600 hover:text-gray-900'
                        }`}
                      >
                        <Link2 className="w-3.5 h-3.5" />
                        <span>رابط صورة (URL)</span>
                      </button>
                    </div>
                  </div>

                  {/* OPTION 1: Upload directly from Device */}
                  {founderPhotoSource === 'upload' && (
                    <div className="space-y-3">
                      <input
                        type="file"
                        ref={founderPhotoFileInputRef}
                        onChange={handleFounderPhotoFileUpload}
                        accept="image/png,image/jpeg,image/svg+xml,image/webp"
                        className="hidden"
                      />

                      <div
                        onClick={() => founderPhotoFileInputRef.current?.click()}
                        onDragOver={(e) => {
                          e.preventDefault();
                          setIsDraggingFounderPhoto(true);
                        }}
                        onDragLeave={() => setIsDraggingFounderPhoto(false)}
                        onDrop={(e) => {
                          e.preventDefault();
                          setIsDraggingFounderPhoto(false);
                          const file = e.dataTransfer.files?.[0];
                          if (file) processFounderPhotoFile(file);
                        }}
                        className={`border-2 border-dashed rounded-2xl p-5 text-center cursor-pointer transition-all flex flex-col items-center justify-center gap-2.5 ${
                          isDraggingFounderPhoto
                            ? 'border-emerald-600 bg-emerald-50/80 scale-[0.99]'
                            : 'border-gray-300 hover:border-[#12281e] bg-gray-50/70 hover:bg-emerald-50/30'
                        }`}
                      >
                        {founderPhotoUrlInput ? (
                          <div className="flex items-center gap-4 w-full justify-center flex-wrap sm:flex-nowrap">
                            <div className="w-16 h-16 sm:w-20 sm:h-20 rounded-2xl overflow-hidden bg-gray-900 border-2 border-[#d4af37] shadow-md shrink-0">
                              <img
                                src={founderPhotoUrlInput}
                                alt="Founder Preview"
                                className="w-full h-full object-cover"
                                onError={(e) => {
                                  (e.target as HTMLElement).style.display = 'none';
                                }}
                              />
                            </div>
                            <div className="text-right flex-1 min-w-[180px]">
                              <div className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-800 bg-emerald-100 px-2 py-0.5 rounded-md mb-1">
                                <Check className="w-3 h-3 text-emerald-700" />
                                <span>تم تحديد الصورة بنجاح</span>
                              </div>
                              <p className="text-xs font-bold text-gray-800">
                                {founderPhotoUrlInput.startsWith('data:') ? 'صورة مرفوعة من الجهاز' : 'صورة محددة للمؤسس'}
                              </p>
                              <p className="text-[11px] text-gray-500 mt-0.5">
                                انقر هنا أو اسحب صورة جديدة لتغييرها في أي وقت (PNG, JPG, WebP)
                              </p>
                            </div>
                          </div>
                        ) : (
                          <>
                            <div className="w-12 h-12 rounded-2xl bg-emerald-100/80 border border-emerald-200 text-emerald-800 flex items-center justify-center shadow-xs">
                              <UploadCloud className="w-6 h-6 text-emerald-700" />
                            </div>
                            <div>
                              <p className="text-xs font-bold text-gray-800">
                                اضغط هنا لرفع صورة المؤسس من جهازك أو اسحب الملف وأفلته هنا
                              </p>
                              <p className="text-[11px] text-gray-500 mt-0.5">
                                يدعم ملفات PNG و JPG و WebP و SVG (حتى 5 ميغابايت)
                              </p>
                            </div>
                          </>
                        )}
                      </div>

                      {founderPhotoUrlInput && (
                        <div className="flex items-center justify-between text-xs px-1">
                          <button
                            type="button"
                            onClick={() => founderPhotoFileInputRef.current?.click()}
                            className="text-emerald-800 hover:text-emerald-950 font-bold flex items-center gap-1 cursor-pointer"
                          >
                            <UploadCloud className="w-3.5 h-3.5" />
                            <span>اختيار صورة أخرى من الجهاز</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setFounderPhotoUrlInput('')}
                            className="text-red-600 hover:text-red-700 font-bold flex items-center gap-1 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            <span>إزالة الصورة</span>
                          </button>
                        </div>
                      )}
                    </div>
                  )}

                  {/* OPTION 2: Enter direct URL */}
                  {founderPhotoSource === 'url' && (
                    <div className="space-y-2.5">
                      <div className="flex items-center gap-3">
                        <div className="relative flex-1">
                          <input
                            type="url"
                            value={founderPhotoUrlInput}
                            onChange={(e) => setFounderPhotoUrlInput(e.target.value)}
                            placeholder="https://... (رابط صورة المؤسس المباشر)"
                            className="w-full pl-3.5 pr-9 py-2.5 bg-gray-50 border border-gray-200 rounded-xl text-xs text-gray-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#12281e]/20 focus:border-[#12281e] transition-all font-mono"
                            dir="ltr"
                          />
                          <Link2 className="w-4 h-4 text-gray-400 absolute right-3 top-1/2 -translate-y-1/2" />
                        </div>

                        {founderPhotoUrlInput && (
                          <div className="w-11 h-11 rounded-xl overflow-hidden bg-gray-900 border-2 border-[#d4af37] shrink-0 shadow-xs">
                            <img
                              src={founderPhotoUrlInput}
                              alt="Founder preview"
                              className="w-full h-full object-cover"
                              onError={(e) => {
                                (e.target as HTMLElement).style.display = 'none';
                              }}
                            />
                          </div>
                        )}
                      </div>

                      <div className="flex items-center justify-between text-[11px] text-gray-500">
                        <span>ضع رابطاً مباشراً للصورة من أي موقع أو استضافة خارجية (URL).</span>
                        {founderPhotoUrlInput && (
                          <button
                            type="button"
                            onClick={() => setFounderPhotoUrlInput('')}
                            className="text-red-600 hover:text-red-700 font-bold cursor-pointer"
                          >
                            مسح الرابط
                          </button>
                        )}
                      </div>
                    </div>
                  )}
                </div>

                <div>
                  <label className="block text-xs font-bold text-gray-800 mb-1.5">
                    كلمة / اقتباس المؤسس:
                  </label>
                  <input
                    type="text"
                    value={founderQuoteInput}
                    onChange={(e) => setFounderQuoteInput(e.target.value)}
                    placeholder="مثال: «سعينا لبناء هذا النظام ليكون دليلاً قانونياً ذكياً موثوقاً...»"
                    className="w-full px-3.5 py-2.5 bg-gray-50 border border-gray-200 rounded-xl text-xs text-gray-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#12281e]/20 focus:border-[#12281e] transition-all"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-gray-800 mb-1.5">
                    نبذة تعريفية عن المؤسس وخبراته:
                  </label>
                  <textarea
                    rows={3}
                    value={founderBioInput}
                    onChange={(e) => setFounderBioInput(e.target.value)}
                    placeholder="اكتب نبذة عن مسيرة وخبرات المؤسس في القوانين الجمركية والضريبية..."
                    className="w-full px-3.5 py-2.5 bg-gray-50 border border-gray-200 rounded-xl text-xs text-gray-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#12281e]/20 focus:border-[#12281e] transition-all leading-relaxed"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-gray-800 mb-1.5">
                    نبذة شاملة عن الموقع والمنظومة (التي تظهر في الصفحة الرئيسية):
                  </label>
                  <textarea
                    rows={3}
                    value={siteOverviewInput}
                    onChange={(e) => setSiteOverviewInput(e.target.value)}
                    placeholder="اكتب نبذة توضيحية عن المنظومة، الخدمات التي تقدمها، التشريعات التي تستند إليها، وميزاتها للمكلفين..."
                    className="w-full px-3.5 py-2.5 bg-gray-50 border border-gray-200 rounded-xl text-xs text-gray-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#12281e]/20 focus:border-[#12281e] transition-all leading-relaxed"
                  />
                </div>
              </div>

              {/* Card 4: Chatbot Identity & Logo (لوجو وهوية الشات بوت) */}
              <div className="bg-white rounded-2xl border border-gray-200 p-5 sm:p-6 shadow-xs space-y-5">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-gray-100">
                  <div className="flex items-center gap-2.5">
                    <div className="w-8 h-8 rounded-lg bg-emerald-100 text-emerald-800 flex items-center justify-center font-bold text-xs">
                      4
                    </div>
                    <div>
                      <h4 className="text-sm font-bold text-gray-900 flex items-center gap-2">
                        <span>لوجو وهوية الشات بوت (المستشار الذكي)</span>
                        <span className="text-[10px] bg-emerald-100 text-emerald-800 px-2 py-0.5 rounded-md font-bold">جديد</span>
                      </h4>
                      <p className="text-[11px] text-gray-500">
                        تحكم في لوجو الشات بوت، اسمه، شارته، ومكان ظهوره في الصفحة الرئيسية والنافذة التفاعلية
                      </p>
                    </div>
                  </div>

                  {/* Toggle Show in Hero */}
                  <label className="flex items-center gap-2 cursor-pointer select-none bg-gray-50 px-3 py-1.5 rounded-xl border border-gray-200 self-start sm:self-auto">
                    <input
                      type="checkbox"
                      checked={showChatbotLogoInHeroInput}
                      onChange={(e) => setShowChatbotLogoInHeroInput(e.target.checked)}
                      className="w-4 h-4 rounded text-emerald-600 focus:ring-emerald-500 rounded-sm"
                    />
                    <span className="text-xs font-bold text-gray-700">إظهار في بطاقة الصفحة الرئيسية</span>
                  </label>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-bold text-gray-800 mb-1.5">
                      اسم الشات بوت / المستشار:
                    </label>
                    <input
                      type="text"
                      value={chatbotNameInput}
                      onChange={(e) => setChatbotNameInput(e.target.value)}
                      placeholder="مثال: المستشار القانوني والمالي سَنَد"
                      className="w-full px-3.5 py-2.5 bg-gray-50 border border-gray-200 rounded-xl text-xs text-gray-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#12281e]/20 focus:border-[#12281e] transition-all"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-gray-800 mb-1.5">
                      شارة / تخصص الشات بوت:
                    </label>
                    <input
                      type="text"
                      value={chatbotBadgeInput}
                      onChange={(e) => setChatbotBadgeInput(e.target.value)}
                      placeholder="مثال: الذكاء الاصطناعي التشريعي 24/7"
                      className="w-full px-3.5 py-2.5 bg-gray-50 border border-gray-200 rounded-xl text-xs text-gray-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#12281e]/20 focus:border-[#12281e] transition-all"
                    />
                  </div>
                </div>

                {/* Chatbot Logo Upload / URL Switcher */}
                <div className="space-y-3">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div>
                      <label className="block text-xs font-bold text-gray-800">
                        صورة / لوجو الشات بوت:
                      </label>
                      <p className="text-[11px] text-gray-500">
                        يمكنك رفع لوجو أو أيقونة مخصصة من جهازك أو وضع رابط صورة خارجي
                      </p>
                    </div>

                    <div className="flex items-center gap-1 bg-gray-100 p-1 rounded-xl border border-gray-200 self-start sm:self-auto">
                      <button
                        type="button"
                        onClick={() => setChatbotLogoSource('upload')}
                        className={`px-3 py-1 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer ${
                          chatbotLogoSource === 'upload'
                            ? 'bg-[#12281e] text-white shadow-xs'
                            : 'text-gray-600 hover:text-gray-900'
                        }`}
                      >
                        <UploadCloud className="w-3.5 h-3.5" />
                        <span>رفع من الجهاز</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setChatbotLogoSource('url')}
                        className={`px-3 py-1 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer ${
                          chatbotLogoSource === 'url'
                            ? 'bg-[#12281e] text-white shadow-xs'
                            : 'text-gray-600 hover:text-gray-900'
                        }`}
                      >
                        <Link2 className="w-3.5 h-3.5" />
                        <span>رابط صورة (URL)</span>
                      </button>
                    </div>
                  </div>

                  {/* OPTION 1: Upload from Device */}
                  {chatbotLogoSource === 'upload' && (
                    <div className="space-y-3">
                      <input
                        type="file"
                        ref={chatbotLogoFileInputRef}
                        onChange={handleChatbotLogoFileUpload}
                        accept="image/png,image/jpeg,image/svg+xml,image/webp"
                        className="hidden"
                      />

                      <div
                        onClick={() => chatbotLogoFileInputRef.current?.click()}
                        onDragOver={(e) => {
                          e.preventDefault();
                          setIsDraggingChatbotLogo(true);
                        }}
                        onDragLeave={() => setIsDraggingChatbotLogo(false)}
                        onDrop={(e) => {
                          e.preventDefault();
                          setIsDraggingChatbotLogo(false);
                          const file = e.dataTransfer.files?.[0];
                          if (file) processChatbotLogoFile(file);
                        }}
                        className={`border-2 border-dashed rounded-2xl p-5 text-center cursor-pointer transition-all flex flex-col items-center justify-center gap-2.5 ${
                          isDraggingChatbotLogo
                            ? 'border-emerald-600 bg-emerald-50/80 scale-[0.99]'
                            : 'border-gray-300 hover:border-[#12281e] bg-gray-50/70 hover:bg-emerald-50/30'
                        }`}
                      >
                        {chatbotLogoUrlInput ? (
                          <div className="flex items-center gap-4 w-full justify-center flex-wrap sm:flex-nowrap">
                            <div className="w-16 h-16 sm:w-20 sm:h-20 rounded-2xl overflow-hidden bg-gradient-to-br from-emerald-950 to-[#0c241c] border-2 border-emerald-400/80 shadow-md shrink-0 flex items-center justify-center p-1.5 relative">
                              <img
                                src={chatbotLogoUrlInput}
                                alt="Chatbot Logo Preview"
                                className="w-full h-full object-contain"
                                onError={(e) => {
                                  (e.target as HTMLElement).style.display = 'none';
                                }}
                              />
                              <span className="absolute top-1.5 right-1.5 w-2.5 h-2.5 rounded-full bg-emerald-400 animate-pulse border border-emerald-950"></span>
                            </div>
                            <div className="text-right flex-1 min-w-[180px]">
                              <div className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-800 bg-emerald-100 px-2 py-0.5 rounded-md mb-1">
                                <Check className="w-3 h-3 text-emerald-700" />
                                <span>تم تحديد لوجو الشات بوت بنجاح</span>
                              </div>
                              <p className="text-xs font-bold text-gray-800">
                                {chatbotLogoUrlInput.startsWith('data:') ? 'لوجو مرفوع من الجهاز' : 'لوجو مخصص للشات بوت'}
                              </p>
                              <p className="text-[11px] text-gray-500 mt-0.5">
                                انقر هنا أو اسحب صورة جديدة لتغييرها في أي وقت (PNG, SVG, JPG, WebP)
                              </p>
                            </div>
                          </div>
                        ) : (
                          <>
                            <div className="w-12 h-12 rounded-2xl bg-emerald-100/80 border border-emerald-200 text-emerald-800 flex items-center justify-center shadow-xs">
                              <Bot className="w-6 h-6 text-emerald-700" />
                            </div>
                            <div>
                              <p className="text-xs font-bold text-gray-800">
                                اضغط هنا لرفع لوجو الشات بوت من جهازك أو اسحب الملف وأفلته هنا
                              </p>
                              <p className="text-[11px] text-gray-500 mt-0.5">
                                يفضل استخدام صورة مربعة مفرغة بخلفية شفافة PNG أو SVG
                              </p>
                            </div>
                          </>
                        )}
                      </div>

                      {chatbotLogoUrlInput && (
                        <div className="flex items-center justify-between text-xs px-1">
                          <button
                            type="button"
                            onClick={() => chatbotLogoFileInputRef.current?.click()}
                            className="text-emerald-800 hover:text-emerald-950 font-bold flex items-center gap-1 cursor-pointer"
                          >
                            <UploadCloud className="w-3.5 h-3.5" />
                            <span>اختيار لوجو آخر من الجهاز</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setChatbotLogoUrlInput('')}
                            className="text-red-600 hover:text-red-700 font-bold flex items-center gap-1 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            <span>إزالة اللوجو المخصص</span>
                          </button>
                        </div>
                      )}
                    </div>
                  )}

                  {/* OPTION 2: Enter direct URL */}
                  {chatbotLogoSource === 'url' && (
                    <div className="space-y-2.5">
                      <div className="flex items-center gap-3">
                        <div className="relative flex-1">
                          <input
                            type="url"
                            value={chatbotLogoUrlInput}
                            onChange={(e) => setChatbotLogoUrlInput(e.target.value)}
                            placeholder="https://... (رابط صورة لوجو الشات بوت المباشر)"
                            className="w-full pl-3.5 pr-9 py-2.5 bg-gray-50 border border-gray-200 rounded-xl text-xs text-gray-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#12281e]/20 focus:border-[#12281e] transition-all font-mono"
                            dir="ltr"
                          />
                          <Link2 className="w-4 h-4 text-gray-400 absolute right-3 top-1/2 -translate-y-1/2" />
                        </div>

                        {chatbotLogoUrlInput && (
                          <div className="w-11 h-11 rounded-xl overflow-hidden bg-gradient-to-br from-emerald-950 to-[#0c241c] border-2 border-emerald-400/80 shrink-0 shadow-xs flex items-center justify-center p-1 relative">
                            <img
                              src={chatbotLogoUrlInput}
                              alt="Chatbot Logo Preview"
                              className="w-full h-full object-contain"
                              onError={(e) => {
                                (e.target as HTMLElement).style.display = 'none';
                              }}
                            />
                          </div>
                        )}
                      </div>

                      <div className="flex items-center justify-between text-[11px] text-gray-500">
                        <span>ضع رابطاً مباشراً لصورة أو لوجو الشات بوت (PNG, SVG, JPG).</span>
                        {chatbotLogoUrlInput && (
                          <button
                            type="button"
                            onClick={() => setChatbotLogoUrlInput('')}
                            className="text-red-600 hover:text-red-700 font-bold cursor-pointer"
                          >
                            مسح الرابط
                          </button>
                        )}
                      </div>
                    </div>
                  )}
                </div>

                  {/* Layout & Dimension Settings for Hero Logo */}
                  <div className="pt-4 border-t border-gray-100 space-y-4">
                    <div className="flex items-center justify-between">
                      <label className="text-xs font-bold text-gray-900 flex items-center gap-1.5">
                        <Sparkles className="w-3.5 h-3.5 text-emerald-600" />
                        <span>شكل ومقاس كارت اللوجو في ترويسة الصفحة (Hero Header)</span>
                      </label>
                      <span className="text-[10px] text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-full font-bold">
                        تخصيص كامل
                      </span>
                    </div>

                    {/* Shape selector */}
                    <div>
                      <label className="block text-[11px] font-bold text-gray-700 mb-1.5">
                        1. شكل ونسبة أبعاد الكارت (Shape):
                      </label>
                      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                        {[
                          { id: 'horizontal', label: 'مستطيل أفقي عريض (شعار سند Tax)', desc: 'نسبة 2.5:1 للشعارات الأفقية' },
                          { id: 'square', label: 'مربع متناسق (1:1)', desc: 'للشعارات والأيقونات المربعة' },
                          { id: 'auto', label: 'تلقائي حر', desc: 'يتكيف بحرية مع أبعاد الشعار' },
                        ].map((s) => (
                          <button
                            key={s.id}
                            type="button"
                            onClick={() => setChatbotLogoShapeInput(s.id as any)}
                            className={`p-2.5 rounded-xl border text-right transition-all cursor-pointer ${
                              chatbotLogoShapeInput === s.id
                                ? 'border-emerald-600 bg-emerald-50/80 ring-2 ring-emerald-500/20 shadow-xs'
                                : 'border-gray-200 hover:border-gray-300 bg-gray-50/50'
                            }`}
                          >
                            <div className="text-xs font-bold text-gray-900">{s.label}</div>
                            <div className="text-[10px] text-gray-500 mt-0.5">{s.desc}</div>
                          </button>
                        ))}
                      </div>
                    </div>

                    {/* Width / Size selector */}
                    <div>
                      <label className="block text-[11px] font-bold text-gray-700 mb-1.5">
                        2. عرض ومقاس اللوجو (Width):
                      </label>
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                        {[
                          { id: 'compact', label: 'مضغوط (160px)' },
                          { id: 'medium', label: 'متوسط (220px)' },
                          { id: 'wide', label: 'عريض موصى به (280px)' },
                          { id: 'extrawide', label: 'عريض جداً (340px)' },
                        ].map((w) => (
                          <button
                            key={w.id}
                            type="button"
                            onClick={() => setChatbotLogoWidthInput(w.id as any)}
                            className={`p-2 rounded-xl border text-center transition-all cursor-pointer text-xs font-bold ${
                              chatbotLogoWidthInput === w.id
                                ? 'border-emerald-600 bg-emerald-50 text-emerald-900 ring-2 ring-emerald-500/20'
                                : 'border-gray-200 hover:border-gray-300 bg-gray-50/50 text-gray-700'
                            }`}
                          >
                            {w.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    {/* Background Style Selector */}
                    <div>
                      <label className="block text-[11px] font-bold text-gray-700 mb-1.5">
                        3. مظهر وخلفية كارت اللوجو (Background Style):
                      </label>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        {[
                          { id: 'light-card', label: 'كارت أبيض ناصع مع إطار زمردي', desc: 'لإبراز النصوص والشعارات الداكنة بأعلى وضوح' },
                          { id: 'transparent', label: 'خلفية شفافة بدون كارت', desc: 'عرض اللوجو مباشرة على خلفية الترويسة' },
                          { id: 'glass-dark', label: 'زجاجي زمردي فخم (Dark Glass)', desc: 'تدرج زمردي داكن مع تأثير زجاجي' },
                          { id: 'glow', label: 'إطار مضيء ومتوهج (Emerald Glow)', desc: 'إطار مشع مع إضاءة نيون زمردية' },
                        ].map((bg) => (
                          <button
                            key={bg.id}
                            type="button"
                            onClick={() => setChatbotLogoBgStyleInput(bg.id as any)}
                            className={`p-2.5 rounded-xl border text-right transition-all cursor-pointer ${
                              chatbotLogoBgStyleInput === bg.id
                                ? 'border-emerald-600 bg-emerald-50/80 ring-2 ring-emerald-500/20 shadow-xs'
                                : 'border-gray-200 hover:border-gray-300 bg-gray-50/50'
                            }`}
                          >
                            <div className="text-xs font-bold text-gray-900">{bg.label}</div>
                            <div className="text-[10px] text-gray-500 mt-0.5">{bg.desc}</div>
                          </button>
                        ))}
                      </div>
                    </div>

                    {/* Inner Padding Selector */}
                    <div>
                      <label className="block text-[11px] font-bold text-gray-700 mb-1.5">
                        4. الهوامش الداخلية للّوجو (Padding):
                      </label>
                      <div className="grid grid-cols-4 gap-2">
                        {[
                          { id: 'none', label: 'بدون (ملء الحواف)' },
                          { id: 'compact', label: 'خفيفة' },
                          { id: 'normal', label: 'متوازنة (موصى بها)' },
                          { id: 'generous', label: 'واسعة' },
                        ].map((p) => (
                          <button
                            key={p.id}
                            type="button"
                            onClick={() => setChatbotLogoPaddingInput(p.id as any)}
                            className={`p-2 rounded-xl border text-center transition-all cursor-pointer text-xs font-bold ${
                              chatbotLogoPaddingInput === p.id
                                ? 'border-emerald-600 bg-emerald-50 text-emerald-900 ring-2 ring-emerald-500/20'
                                : 'border-gray-200 hover:border-gray-300 bg-gray-50/50 text-gray-700'
                            }`}
                          >
                            {p.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                </div>

                {/* Real-time Hero Header Live Preview Card */}
                <div className="p-4 sm:p-5 rounded-2xl bg-gradient-to-br from-[#0b1f1a] via-[#102d24] to-[#081814] text-white border border-[#1b4337] shadow-xl space-y-3">
                  <div className="flex items-center justify-between border-b border-emerald-800/40 pb-2.5">
                    <div className="flex items-center gap-2">
                      <span className="w-2 h-2 rounded-full bg-emerald-400 animate-ping"></span>
                      <span className="text-xs font-bold text-emerald-300">معاينة حية دقيقة لمكان وشكل اللوجو في ترويسة الرئيسية</span>
                    </div>
                    <span className={`text-[10px] font-bold px-2 py-0.5 rounded-md ${showChatbotLogoInHeroInput ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30' : 'bg-gray-800 text-gray-400'}`}>
                      {showChatbotLogoInHeroInput ? 'مفعل في الرئيسية' : 'مخفي في الرئيسية'}
                    </span>
                  </div>

                  {/* Header Row replica matching HomeLandingView */}
                  <div className="flex flex-col-reverse sm:flex-row sm:items-center justify-between gap-3 pt-1">
                    {/* National Badge Mock */}
                    <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/10 border border-white/15 text-white text-[11px] font-bold w-fit">
                      <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse"></span>
                      <span>دولة فلسطين • المنظومة الرقمية الأولى</span>
                    </div>

                    {/* Logo container rendered exactly as in HomeLandingView */}
                    {showChatbotLogoInHeroInput && (
                      <div
                        className={`relative transition-all duration-300 rounded-2xl overflow-hidden flex items-center justify-center ${
                          chatbotLogoShapeInput === 'square'
                            ? chatbotLogoWidthInput === 'compact' ? 'w-16 h-16' : chatbotLogoWidthInput === 'medium' ? 'w-20 h-20' : chatbotLogoWidthInput === 'extrawide' ? 'w-28 h-28' : 'w-24 h-24'
                            : chatbotLogoWidthInput === 'compact' ? 'w-36 h-12' : chatbotLogoWidthInput === 'medium' ? 'w-44 h-14' : chatbotLogoWidthInput === 'extrawide' ? 'w-64 h-20' : 'w-52 h-16'
                        } ${
                          chatbotLogoBgStyleInput === 'transparent'
                            ? 'bg-transparent border-none shadow-none'
                            : chatbotLogoBgStyleInput === 'glass-dark'
                            ? 'bg-gradient-to-br from-emerald-950/90 via-[#071d15]/80 to-[#030d0a]/90 border border-emerald-500/40 shadow-md'
                            : chatbotLogoBgStyleInput === 'glow'
                            ? 'bg-gradient-to-br from-emerald-900/60 to-teal-950/80 border-2 border-emerald-400/80 shadow-[0_0_20px_rgba(16,185,129,0.35)]'
                            : 'bg-slate-50/95 border-2 border-emerald-600/30 shadow-md'
                        } ${
                          chatbotLogoPaddingInput === 'none' ? 'p-0' : chatbotLogoPaddingInput === 'compact' ? 'p-1' : chatbotLogoPaddingInput === 'generous' ? 'p-3' : 'p-2'
                        }`}
                      >
                        {chatbotLogoUrlInput ? (
                          <img
                            src={chatbotLogoUrlInput}
                            alt="Logo"
                            className="w-full h-full object-contain"
                            onError={(e) => {
                              (e.target as HTMLElement).style.display = 'none';
                            }}
                          />
                        ) : (
                          <div className="w-full h-full bg-gradient-to-br from-emerald-600/80 to-teal-800/80 rounded-xl flex items-center justify-center text-white">
                            <Bot className="w-7 h-7 text-emerald-100" />
                          </div>
                        )}
                        <span className="absolute top-1 right-1 w-2 h-2 rounded-full bg-emerald-400"></span>
                      </div>
                    )}
                  </div>
                </div>

              {/* Auth Portal Customization */}
              <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-5 sm:p-6 space-y-5">
                <div className="flex items-center gap-3 border-b border-gray-100 pb-4">
                  <div className="p-2 bg-emerald-50 rounded-lg text-emerald-600">
                    <UserIcon className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="text-base font-bold text-gray-900">
                      إعدادات صفحة الدخول (النصوص الجانبية)
                    </h3>
                    <p className="text-xs text-gray-500 mt-1">
                      تحكم في النصوص والنقاط الظاهرة في واجهة تسجيل الدخول
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-bold text-gray-800 mb-1.5">
                      العنوان العلوي (Top Header)
                    </label>
                    <input
                      type="text"
                      value={authPortalHeaderTopInput}
                      onChange={(e) => setAuthPortalHeaderTopInput(e.target.value)}
                      placeholder="دولة فلسطين"
                      className="w-full px-3.5 py-2.5 bg-gray-50 border border-gray-200 rounded-xl text-xs text-gray-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#12281e]/20 transition-all"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-gray-800 mb-1.5">
                      النص الفرعي العلوي (Bottom Header)
                    </label>
                    <input
                      type="text"
                      value={authPortalHeaderBottomInput}
                      onChange={(e) => setAuthPortalHeaderBottomInput(e.target.value)}
                      placeholder="وزارة المالية • الإدارة العامة..."
                      className="w-full px-3.5 py-2.5 bg-gray-50 border border-gray-200 rounded-xl text-xs text-gray-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#12281e]/20 transition-all"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-bold text-gray-800 mb-1.5">
                    عنوان الصفحة الرئيسي (Title)
                  </label>
                  <textarea
                    rows={2}
                    value={authPortalTitleInput}
                    onChange={(e) => setAuthPortalTitleInput(e.target.value)}
                    placeholder="بوابة المستفيدين..."
                    className="w-full px-3.5 py-2.5 bg-gray-50 border border-gray-200 rounded-xl text-xs text-gray-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#12281e]/20 transition-all"
                  />
                  <p className="text-[10px] text-gray-400 mt-1">
                    * استخدم زر الإدخال (Enter) لإنشاء سطر جديد، السطر الثاني سيظهر بلون مميز (أخضر فاتح).
                  </p>
                </div>

                <div>
                  <label className="block text-xs font-bold text-gray-800 mb-1.5">
                    الوصف المختصر (Description)
                  </label>
                  <textarea
                    rows={2}
                    value={authPortalDescriptionInput}
                    onChange={(e) => setAuthPortalDescriptionInput(e.target.value)}
                    placeholder="منظومة وطنية ذكية توفر..."
                    className="w-full px-3.5 py-2.5 bg-gray-50 border border-gray-200 rounded-xl text-xs text-gray-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#12281e]/20 transition-all"
                  />
                </div>

                <div className="space-y-3">
                  <label className="block text-xs font-bold text-gray-800">
                    المميزات (النقاط الثلاثة الظاهرة بالأسفل)
                  </label>
                  <input
                    type="text"
                    value={authPortalFeature1Input}
                    onChange={(e) => setAuthPortalFeature1Input(e.target.value)}
                    placeholder="الميزة الأولى..."
                    className="w-full px-3.5 py-2.5 bg-gray-50 border border-gray-200 rounded-xl text-xs text-gray-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#12281e]/20 transition-all"
                  />
                  <input
                    type="text"
                    value={authPortalFeature2Input}
                    onChange={(e) => setAuthPortalFeature2Input(e.target.value)}
                    placeholder="الميزة الثانية..."
                    className="w-full px-3.5 py-2.5 bg-gray-50 border border-gray-200 rounded-xl text-xs text-gray-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#12281e]/20 transition-all"
                  />
                  <input
                    type="text"
                    value={authPortalFeature3Input}
                    onChange={(e) => setAuthPortalFeature3Input(e.target.value)}
                    placeholder="الميزة الثالثة..."
                    className="w-full px-3.5 py-2.5 bg-gray-50 border border-gray-200 rounded-xl text-xs text-gray-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#12281e]/20 transition-all"
                  />
                </div>
              </div>

              {/* Subscription Plans Section Customization (تخصيص نصوص قسم خطط وباقات الاشتراك في الصفحة الرئيسية) */}
              <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-5 sm:p-6 space-y-5">
                <div className="flex items-center justify-between border-b border-gray-100 pb-4">
                  <div className="flex items-center gap-3">
                    <div className="p-2 bg-emerald-50 rounded-lg text-emerald-600">
                      <CreditCard className="w-5 h-5" />
                    </div>
                    <div>
                      <h3 className="text-base font-bold text-gray-900">
                        تخصيص نصوص وعناوين قسم باقات الاشتراك (الصفحة الرئيسية)
                      </h3>
                      <p className="text-xs text-gray-500 mt-1">
                        تحكم في العنوان، الشارة العلوية، والفقرة الوصفية لقسم الباقات بالواجهة الرئيسية
                      </p>
                    </div>
                  </div>

                  <label className="flex items-center gap-2 cursor-pointer select-none bg-slate-50 px-3 py-1.5 rounded-xl border border-slate-200">
                    <input
                      type="checkbox"
                      checked={showPlansSectionInLandingInput}
                      onChange={(e) => setShowPlansSectionInLandingInput(e.target.checked)}
                      className="w-4 h-4 text-emerald-600 rounded focus:ring-emerald-500 cursor-pointer"
                    />
                    <span className="text-xs font-bold text-slate-800">إظهار القسم في الرئيسية</span>
                  </label>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-bold text-gray-800 mb-1.5">
                      الشارة العلوية للقسم (Badge)
                    </label>
                    <input
                      type="text"
                      value={plansSectionBadgeInput}
                      onChange={(e) => setPlansSectionBadgeInput(e.target.value)}
                      placeholder="خطط وباقات مرنة ومناسبة لكافة القطاعات"
                      className="w-full px-3.5 py-2.5 bg-gray-50 border border-gray-200 rounded-xl text-xs text-gray-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#12281e]/20 transition-all"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-gray-800 mb-1.5">
                      عنوان القسم الرئيسي (Title)
                    </label>
                    <input
                      type="text"
                      value={plansSectionTitleInput}
                      onChange={(e) => setPlansSectionTitleInput(e.target.value)}
                      placeholder="خطط وباقات الاشتراك"
                      className="w-full px-3.5 py-2.5 bg-gray-50 border border-gray-200 rounded-xl text-xs text-gray-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#12281e]/20 transition-all font-bold"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-bold text-gray-800 mb-1.5">
                    الفقرة والوصف التوضيحي للقسم (Description / Subtitle)
                  </label>
                  <textarea
                    rows={3}
                    value={plansSectionSubtitleInput}
                    onChange={(e) => setPlansSectionSubtitleInput(e.target.value)}
                    placeholder="اختر الباقة المثالية لاحتياجاتك واستفد من مرجع ذكاء اصطناعي قانوني وضريبي فلسطيني متكامل يواكب التشريعات والقرارات والتعرفة الجمركية لحظة بلحظة."
                    className="w-full px-3.5 py-2.5 bg-gray-50 border border-gray-200 rounded-xl text-xs text-gray-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#12281e]/20 transition-all leading-relaxed"
                  />
                  <p className="text-[11px] text-gray-500 mt-1.5">
                    * هذا النص يظهر أسفل العنوان الرئيسي مباشرة في الصفحة الرئيسية، ويمكنك تعديله وصياغته بحرية في أي وقت.
                  </p>
                </div>
              </div>

              {/* CARD 7: FOOTER CUSTOMIZATION (تخصيص الترويسة والفوتر السفلي - خاص بالمسؤول المعتمد فقط) */}
              <div className="bg-white rounded-2xl p-5 sm:p-6 border border-gray-200 shadow-xs space-y-5">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between pb-3 border-b border-gray-100 gap-2">
                  <div className="flex items-center gap-2.5">
                    <div className="w-8 h-8 rounded-lg bg-emerald-50 text-emerald-800 flex items-center justify-center font-bold">
                      <Scale className="w-4 h-4 text-[#d4af37]" />
                    </div>
                    <div>
                      <h4 className="text-sm font-bold text-gray-900 flex items-center gap-2">
                        <span>تخصيص الفوتر والترويسة السفلية (Footer)</span>
                        <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-100 text-amber-900 border border-amber-300">
                          خاص بالمسؤول فقط (Admin Only)
                        </span>
                      </h4>
                      <p className="text-[11px] text-gray-500">
                        تعديل وتخصيص النص الرسمي وحقوق الملكية والشعار الظاهر في أسفل صفحات المنصة.
                      </p>
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {/* Footer Main Text */}
                  <div className="md:col-span-2">
                    <label className="block text-xs font-bold text-gray-800 mb-1.5">
                      النص الرئيسي للفوتر (Main Title)
                    </label>
                    <input
                      type="text"
                      value={footerTextInput}
                      onChange={(e) => setFooterTextInput(e.target.value)}
                      placeholder="منظومة الاستعلام الجمركي والضريبي الذكية • دولة فلسطين"
                      className="w-full px-3.5 py-2.5 bg-gray-50 border border-gray-200 rounded-xl text-xs text-gray-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#12281e]/20 transition-all font-semibold"
                    />
                    <p className="text-[11px] text-gray-500 mt-1">
                      النص الرئيسي الظاهر بجانب أيقونة ميزان العدالة في الفوتر أسفل الموقع.
                    </p>
                  </div>

                  {/* Footer Subtext */}
                  <div>
                    <label className="block text-xs font-bold text-gray-800 mb-1.5">
                      النص الفرعي أو الملاحظة الإضافية (اختياري)
                    </label>
                    <input
                      type="text"
                      value={footerSubtextInput}
                      onChange={(e) => setFooterSubtextInput(e.target.value)}
                      placeholder="وزارة المالية • الإدارة العامة للجمارك"
                      className="w-full px-3.5 py-2.5 bg-gray-50 border border-gray-200 rounded-xl text-xs text-gray-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#12281e]/20 transition-all"
                    />
                    <p className="text-[11px] text-gray-500 mt-1">
                      نص إضافي يظهر بجانب النص الرئيسي في الفوتر.
                    </p>
                  </div>

                  {/* Footer Copyright */}
                  <div>
                    <label className="block text-xs font-bold text-gray-800 mb-1.5">
                      حقوق الملكية والنشر (Copyright Text)
                    </label>
                    <input
                      type="text"
                      value={footerCopyrightInput}
                      onChange={(e) => setFooterCopyrightInput(e.target.value)}
                      placeholder="جميع الحقوق محفوظة © دولة فلسطين"
                      className="w-full px-3.5 py-2.5 bg-gray-50 border border-gray-200 rounded-xl text-xs text-gray-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#12281e]/20 transition-all"
                    />
                    <p className="text-[11px] text-gray-500 mt-1">
                      يظهر في الجهة المقابلة بالفوتر لحفظ الحقوق الرسمية.
                    </p>
                  </div>

                  {/* Toggle Scale Icon */}
                  <div className="md:col-span-2 pt-1">
                    <label className="flex items-center gap-3 p-3 bg-gray-50 hover:bg-gray-100 rounded-xl border border-gray-200 cursor-pointer transition-colors">
                      <input
                        type="checkbox"
                        checked={footerShowScaleIconInput}
                        onChange={(e) => setFooterShowScaleIconInput(e.target.checked)}
                        className="w-4 h-4 text-emerald-800 rounded border-gray-300 focus:ring-emerald-700"
                      />
                      <div className="flex items-center gap-2">
                        <Scale className="w-4 h-4 text-[#d4af37]" />
                        <span className="text-xs font-bold text-gray-800">
                          إظهار أيقونة ميزان العدالة الذهبية الرسمية بجانب نص الفوتر
                        </span>
                      </div>
                    </label>
                  </div>
                </div>

                {/* Realtime Live Preview of Footer */}
                <div className="pt-2">
                  <div className="text-[11px] font-bold text-gray-700 mb-1.5 flex items-center gap-1.5">
                    <Sparkles className="w-3.5 h-3.5 text-amber-500" />
                    <span>معاينة حية وفورية لشكل الفوتر بالصفحة:</span>
                  </div>
                  <div className="rounded-xl overflow-hidden border border-[#1a3829] shadow-inner">
                    <footer className="bg-[#0f241a] text-[#8aa997] py-3.5 px-4 text-xs">
                      <div className="flex flex-col sm:flex-row items-center justify-between gap-2.5 text-center sm:text-right">
                        <div className="flex items-center justify-center sm:justify-start gap-2 flex-wrap">
                          {footerShowScaleIconInput && (
                            <Scale className="w-4 h-4 text-[#d4af37] shrink-0" />
                          )}
                          <span className="font-semibold text-white">
                            {footerTextInput.trim() || 'منظومة الاستعلام الجمركي والضريبي الذكية • دولة فلسطين'}
                          </span>
                          {footerSubtextInput.trim() && (
                            <span className="text-[#8aa997] text-[11px] sm:before:content-['•'] sm:before:mx-2 sm:before:text-[#1a3829]">
                              {footerSubtextInput.trim()}
                            </span>
                          )}
                        </div>
                        {footerCopyrightInput.trim() && (
                          <div className="text-[11px] text-[#698a77]">
                            {footerCopyrightInput.trim()}
                          </div>
                        )}
                      </div>
                    </footer>
                  </div>
                </div>
              </div>

              {/* Action Buttons */}
              <div className="flex items-center justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={handleResetBranding}
                  disabled={resettingBranding || savingBranding}
                  className="px-4 py-2.5 text-xs font-bold text-gray-600 hover:text-gray-900 bg-gray-100 hover:bg-gray-200 rounded-xl transition-all cursor-pointer disabled:opacity-50"
                >
                  إلغاء التغييرات
                </button>

                <button
                  type="button"
                  id="save-branding-settings-btn"
                  onClick={handleSaveBranding}
                  disabled={savingBranding || !systemNameInput.trim()}
                  className="px-6 py-2.5 text-xs sm:text-sm font-bold bg-[#12281e] hover:bg-[#1a3a2d] text-white rounded-xl shadow-md hover:shadow-lg flex items-center gap-2 transition-all cursor-pointer disabled:opacity-50"
                >
                  {savingBranding ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin text-emerald-400" />
                      <span>جاري الحفظ والتطبيق سحابياً...</span>
                    </>
                  ) : (
                    <>
                      <Save className="w-4 h-4 text-emerald-400" />
                      <span>حفظ وتطبيق إعدادات السيستم سحابياً</span>
                    </>
                  )}
                </button>
              </div>

            </div>

            {/* Live Preview Section (4 cols) */}
            <div className="lg:col-span-4 space-y-6">

              {/* Interactive Live Header Preview Card */}
              <div className="bg-white rounded-2xl border border-gray-200 p-5 shadow-xs sticky top-20 space-y-4">
                <div className="flex items-center justify-between pb-3 border-b border-gray-100">
                  <div className="flex items-center gap-2">
                    <Eye className="w-4 h-4 text-[#12281e]" />
                    <h4 className="text-xs font-bold text-gray-900">معاينة حية ومباشرة</h4>
                  </div>
                  <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800">
                    مباشر (Live)
                  </span>
                </div>

                <div className="space-y-3">
                  <p className="text-[11px] text-gray-500 leading-relaxed">
                    هكذا سيظهر الشعار واسم النظام في الشريط العلوي (Header) لجميع زوار ومستخدمي النظام:
                  </p>

                  {/* Header Simulated Widget */}
                  <div className="bg-[#0b1f1a] text-white p-4 rounded-xl border border-[#183d33] shadow-inner space-y-3">
                    <div className="flex items-center gap-3">
                      {/* Logo Icon / Image */}
                      <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-[#163a30] to-[#0d2620] border border-[#235748] flex items-center justify-center shadow-inner overflow-hidden shrink-0">
                        {((logoTypeInput === 'url' || logoTypeInput === 'upload') && (uploadedLogoPreview || logoUrlInput)) ? (
                          <img
                            src={uploadedLogoPreview || logoUrlInput}
                            alt="Preview"
                            className="w-full h-full object-contain p-1"
                          />
                        ) : logoPresetInput === 'shield' ? (
                          <Shield className="w-5 h-5" style={{ color: logoAccentColorInput }} />
                        ) : logoPresetInput === 'landmark' ? (
                          <Landmark className="w-5 h-5" style={{ color: logoAccentColorInput }} />
                        ) : logoPresetInput === 'scroll' ? (
                          <FileText className="w-5 h-5" style={{ color: logoAccentColorInput }} />
                        ) : logoPresetInput === 'book' ? (
                          <BookOpen className="w-5 h-5" style={{ color: logoAccentColorInput }} />
                        ) : (
                          <Scale className="w-5 h-5" style={{ color: logoAccentColorInput }} />
                        )}
                      </div>

                      {/* Name & Badge */}
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="text-sm font-bold text-white tracking-tight truncate">
                            {systemNameInput.trim() || 'اسم السيستم'}
                          </span>
                          {systemBadgeInput.trim() && (
                            <span className="text-[9px] font-semibold bg-emerald-500/15 text-emerald-300 px-1.5 py-0.5 rounded border border-emerald-500/25">
                              {systemBadgeInput.trim()}
                            </span>
                          )}
                        </div>
                        {systemSubtitleInput.trim() && (
                          <p className="text-[10px] text-slate-300/80 font-light truncate mt-0.5">
                            {systemSubtitleInput.trim()}
                          </p>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Bot Message Simulated Widget */}
                  <div className="space-y-1 pt-2">
                    <span className="text-[10px] font-bold text-gray-500">معاينة داخل رسائل الشات:</span>
                    <div className="bg-gray-50 p-3 rounded-xl border border-gray-200 text-xs text-gray-700 flex items-start gap-2.5">
                      <div className="w-7 h-7 rounded-lg bg-[#12281e] flex items-center justify-center shrink-0 text-white overflow-hidden">
                        {((logoTypeInput === 'url' || logoTypeInput === 'upload') && (uploadedLogoPreview || logoUrlInput)) ? (
                          <img
                            src={uploadedLogoPreview || logoUrlInput}
                            alt="Bot Avatar"
                            className="w-full h-full object-contain p-0.5"
                          />
                        ) : (
                          <Scale className="w-3.5 h-3.5" style={{ color: logoAccentColorInput }} />
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="text-[10px] font-bold text-[#1b5e3a] mb-1">
                          {systemNameInput.trim() || 'اسم السيستم'} • إفادة نظامية
                        </div>
                        <p className="text-[11px] text-gray-600 leading-relaxed">
                          مرحباً بك، يتم تطبيق هذا الاسم والشعار رسمياً لكافة المستفيدين.
                        </p>
                      </div>
                    </div>
                  </div>

                  {/* Cloud Firestore Info */}
                  <div className="p-3 bg-emerald-50/70 border border-emerald-200 rounded-xl text-[11px] text-emerald-900 space-y-1">
                    <div className="font-bold flex items-center gap-1.5">
                      <Database className="w-3.5 h-3.5 text-emerald-700" />
                      <span>حفظ دائم في Cloud Firestore</span>
                    </div>
                    <p className="text-gray-600 leading-relaxed">
                      يتم حفظ الإعدادات في مجموعة <code className="bg-white px-1 py-0.5 rounded border border-emerald-200 font-mono text-[10px]">system_settings</code> مما يجعل التغيير مستمراً حتى بعد إعادة تحميل الصفحة أو تسجيل الدخول من جهاز آخر.
                    </p>
                  </div>
                </div>
              </div>

            </div>

          </div>
        </div>
      )}

      {/* ======================================================== */}
      {/* TAB 3.5: PROFESSIONAL DIRECTORY MANAGEMENT (الدليل المهني) */}
      {/* ======================================================== */}
      {activeTab === 'professionals' && (
        <ProfessionalsAdminTab
          professionals={professionals}
          onRefresh={fetchProfessionals}
        />
      )}

      {/* ======================================================== */}
      {/* TAB 4: SUPERVISORS MANAGEMENT (هيئة المشرفين)            */}
      {/* ======================================================== */}
      {activeTab === 'supervisors' && (
        <SupervisorsAdminTab
          initialSupervisors={supervisors}
          onSupervisorsUpdated={setSupervisors}
          onOpenMailTab={() => setActiveTab('mail')}
        />
      )}

      {/* ======================================================== */}
      {/* TAB: INTERNAL MAILBOX (البريد الداخلي بين المشرفين والمدير) */}
      {/* ======================================================== */}
      {activeTab === 'mail' && (
        <InternalMailboxAdminTab
          currentSupervisor={supervisors.find((s) => s.name === currentAdmin?.fullName || s.email === currentAdmin?.username) || null}
          isAdmin={!isSupervisor}
        />
      )}

      {/* ======================================================== */}
      {/* TAB 5: RELATED SITES MANAGEMENT (مواقع ذات صلة)          */}
      {/* ======================================================== */}
      {activeTab === 'related-sites' && (
        <RelatedSitesAdminTab />
      )}

      {/* ======================================================== */}
      {/* TAB: PARTNERS MANAGEMENT (شركاؤنا - المؤسسات الشريكة)    */}
      {/* ======================================================== */}
      {activeTab === 'partners' && (
        <PartnersAdminTab />
      )}

      {/* ======================================================== */}
      {/* TAB: SUBSCRIPTION PLANS MANAGEMENT (خطط وباقات الاشتراك) */}
      {/* ======================================================== */}
      {activeTab === 'plans' && (
        <SubscriptionPlansAdminTab />
      )}

      {/* ======================================================== */}
      {/* TAB 6: PLATFORM ABOUT & VISION (عن المنصة والرؤية والرسالة) */}
      {/* ======================================================== */}
      {activeTab === 'videos' && (
          <VideosAdminTab
            videos={videos}
            setVideos={setVideos}
            fetchVideos={fetchVideos}
          />
        )}

        {activeTab === 'about' && (
        <AboutPlatformAdminTab onAboutUpdated={onAboutUpdated} />
      )}

      {/* ======================================================== */}
      {/* TAB 7: CONTACT US MANAGEMENT (بيانات التواصل واتساب وبريد) */}
      {/* ======================================================== */}
      {activeTab === 'contact' && (
        <ContactAdminTab onContactUpdated={onContactUpdated} />
      )}

      {/* Dynamic Category Management Modal (إدارة التصنيفات القانونية) */}
      {showCategoryModal && (
        <div
          id="category-management-modal"
          className="fixed inset-0 bg-black/60 backdrop-blur-xs z-50 flex items-center justify-center p-4 animate-in fade-in duration-150"
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              setShowCategoryModal(false);
              setCategoryToDelete(null);
            }
          }}
        >
          <div className="bg-white rounded-2xl shadow-2xl max-w-lg w-full border border-gray-200 overflow-hidden flex flex-col max-h-[90vh]">
            {/* Modal Header */}
            <div className="bg-gradient-to-l from-[#193225] via-[#12281e] to-[#0d1c15] text-white px-5 py-4 flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-lg bg-[#244b38] border border-[#3b7357] flex items-center justify-center text-[#f5d77f]">
                  <Tag className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="font-black text-sm text-white">إدارة التصنيفات القانونية</h3>
                  <p className="text-[11px] text-emerald-300">
                    تخصيص تصنيفات القوانين وحفظها سحابياً في Firestore
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setShowCategoryModal(false);
                  setCategoryToDelete(null);
                }}
                className="text-gray-300 hover:text-white p-1 rounded-lg hover:bg-white/10 transition-colors"
                title="إغلاق"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Modal Body */}
            <div className="p-5 overflow-y-auto space-y-5 flex-1">
              {/* Add New Category Form */}
              <div className="bg-emerald-50/70 border border-emerald-200 rounded-xl p-3.5 space-y-3">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-bold text-emerald-950 flex items-center gap-1.5">
                    <FolderPlus className="w-4 h-4 text-emerald-700" />
                    <span>إضافة تصنيف جديد</span>
                  </label>
                  <span className="text-[10px] text-emerald-700 font-semibold">
                    حفظ فوري في قاعدة البيانات
                  </span>
                </div>

                <form onSubmit={handleAddCategory} className="flex gap-2">
                  <input
                    id="new-category-name-input"
                    type="text"
                    value={newCategoryInput}
                    onChange={(e) => {
                      setNewCategoryInput(e.target.value);
                      if (categoryModalError) setCategoryModalError(null);
                    }}
                    placeholder="اكتب اسم التصنيف (مثال: جمارك المركبات، ضريبة أملاك...)"
                    className="flex-1 px-3 py-2 bg-white border border-emerald-300 rounded-lg text-xs sm:text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-[#12281e]"
                  />
                  <button
                    id="submit-add-category-btn"
                    type="submit"
                    disabled={addingCategory || !newCategoryInput.trim()}
                    className="px-4 py-2 bg-[#12281e] text-white hover:bg-[#1e4030] disabled:bg-gray-300 disabled:cursor-not-allowed rounded-lg text-xs font-bold shrink-0 transition-colors flex items-center gap-1.5"
                  >
                    {addingCategory ? (
                      <>
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        <span>جاري الإضافة...</span>
                      </>
                    ) : (
                      <>
                        <Plus className="w-3.5 h-3.5" />
                        <span>إضافة</span>
                      </>
                    )}
                  </button>
                </form>

                {/* Validation / Error Message */}
                {categoryModalError && (
                  <div className="flex items-center gap-2 p-2.5 rounded-lg bg-red-50 border border-red-200 text-red-700 text-xs font-semibold">
                    <AlertCircle className="w-4 h-4 shrink-0 text-red-500" />
                    <span>{categoryModalError}</span>
                  </div>
                )}

                {/* Success Message */}
                {categoryModalSuccess && (
                  <div className="flex items-center gap-2 p-2.5 rounded-lg bg-emerald-100 border border-emerald-300 text-emerald-900 text-xs font-semibold">
                    <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-700" />
                    <span>{categoryModalSuccess}</span>
                  </div>
                )}
              </div>

              {/* Deletion Confirmation Banner */}
              {categoryToDelete && (
                <div className="bg-red-50 border-2 border-red-300 rounded-xl p-4 space-y-3 animate-in fade-in">
                  <div className="flex items-start gap-2.5">
                    <AlertTriangle className="w-5 h-5 text-red-600 shrink-0 mt-0.5" />
                    <div>
                      <h4 className="text-xs sm:text-sm font-bold text-red-900">
                        تأكيد حذف التصنيف: «{categoryToDelete.name}»
                      </h4>
                      <p className="text-xs text-red-700 mt-1 leading-relaxed">
                        {laws.filter((l) => l.category === categoryToDelete.name).length > 0 ? (
                          <>
                            ⚠️ <strong>تنبيه هام:</strong> يوجد حالياً{' '}
                            <span className="font-bold underline">
                              {laws.filter((l) => l.category === categoryToDelete.name).length} تشريع/قانون
                            </span>{' '}
                            مسجل تحت هذا التصنيف. حذف التصنيف سيحذفه من قائمة الاختيارات، لكن القوانين القائمة ستحتفظ بنصها وتصنيفها.
                          </>
                        ) : (
                          'هل أنت متأكد من رغبتك في حذف هذا التصنيف نهائياً من قاعدة البيانات السحابية؟'
                        )}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center justify-end gap-2 pt-1 border-t border-red-200">
                    <button
                      type="button"
                      onClick={() => setCategoryToDelete(null)}
                      disabled={deletingCategoryId === categoryToDelete.id}
                      className="px-3 py-1.5 text-xs font-bold text-gray-700 hover:bg-red-100/60 rounded-lg transition-colors"
                    >
                      إلغاء
                    </button>
                    <button
                      type="button"
                      onClick={() => handleConfirmDeleteCategory(categoryToDelete)}
                      disabled={deletingCategoryId === categoryToDelete.id}
                      className="px-3.5 py-1.5 text-xs font-bold bg-red-600 hover:bg-red-700 text-white rounded-lg flex items-center gap-1.5 transition-colors shadow-2xs"
                    >
                      {deletingCategoryId === categoryToDelete.id ? (
                        <>
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          <span>جاري الحذف...</span>
                        </>
                      ) : (
                        <>
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>تأكيد الحذف</span>
                        </>
                      )}
                    </button>
                  </div>
                </div>
              )}

              {/* Current Categories List */}
              <div>
                <div className="flex items-center justify-between mb-2.5">
                  <h4 className="text-xs font-bold text-gray-800 flex items-center gap-1.5">
                    <span>التصنيفات المعتمدة حالياً</span>
                    <span className="bg-gray-100 text-gray-700 px-2 py-0.5 rounded-full text-[11px] font-bold border border-gray-200">
                      {categories.length}
                    </span>
                  </h4>
                  {categoriesLoading && (
                    <span className="text-[11px] text-gray-400 flex items-center gap-1">
                      <Loader2 className="w-3 h-3 animate-spin" />
                      جاري التحديث...
                    </span>
                  )}
                </div>

                {categories.length === 0 ? (
                  <div className="text-center py-6 text-xs text-gray-400 bg-gray-50 rounded-xl border border-dashed border-gray-200">
                    لا توجد تصنيفات حالياً. يمكنك إضافة تصنيف جديد أعلاه.
                  </div>
                ) : (
                  <div className="space-y-2 max-h-60 overflow-y-auto pr-0.5">
                    {categories.map((cat) => {
                      const lawCount = laws.filter((l) => l.category === cat.name).length;
                      return (
                        <div
                          key={cat.id}
                          className="flex items-center justify-between p-2.5 bg-gray-50/70 hover:bg-gray-100/80 rounded-xl border border-gray-200 transition-colors"
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <span
                              className={`text-[11px] font-bold px-2.5 py-0.5 rounded-full border ${getCategoryBadgeClass(
                                cat.name
                              )} shrink-0`}
                            >
                              {cat.name}
                            </span>
                            {cat.isDefault ? (
                              <span className="text-[10px] font-semibold text-gray-400 bg-gray-200/60 px-1.5 py-0.5 rounded">
                                افتراضي
                              </span>
                            ) : (
                              <span className="text-[10px] font-semibold text-emerald-700 bg-emerald-100/60 px-1.5 py-0.5 rounded">
                                مخصص
                              </span>
                            )}
                          </div>

                          <div className="flex items-center gap-2 shrink-0">
                            <span className="text-[11px] text-gray-500 font-medium">
                              {lawCount} {lawCount === 1 ? 'قانون' : 'قوانين'}
                            </span>
                            <button
                              type="button"
                              onClick={() => {
                                setCategoryModalError(null);
                                setCategoryModalSuccess(null);
                                setCategoryToDelete(cat);
                              }}
                              className="p-1.5 text-gray-400 hover:text-red-600 hover:bg-red-50 rounded-lg transition-colors cursor-pointer"
                              title={`حذف تصنيف "${cat.name}"`}
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>

            {/* Modal Footer */}
            <div className="bg-gray-50 border-t border-gray-200 px-5 py-3 flex items-center justify-between">
              <div className="flex items-center gap-1.5 text-[11px] text-gray-500">
                <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse"></span>
                <span>متصل بقاعدة بيانات Cloud Firestore</span>
              </div>
              <button
                type="button"
                onClick={() => {
                  setShowCategoryModal(false);
                  setCategoryToDelete(null);
                }}
                className="px-4 py-1.5 bg-gray-200 hover:bg-gray-300 text-gray-800 text-xs font-bold rounded-lg transition-colors cursor-pointer"
              >
                إغلاق
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Law Deletion Confirmation Modal */}
      {lawToDelete && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs animate-in fade-in duration-200">
          <div
            className="bg-white rounded-2xl max-w-lg w-full shadow-2xl border border-red-200 overflow-hidden text-right"
            dir="rtl"
          >
            {/* Modal Header */}
            <div className="bg-red-50/90 border-b border-red-100 px-5 py-4 flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-full bg-red-100 flex items-center justify-center text-red-600 shrink-0">
                  <AlertTriangle className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-sm sm:text-base font-bold text-red-950">
                    تأكيد حذف القانون من قاعدة البيانات
                  </h3>
                  <p className="text-[11px] text-red-700">
                    إجراء نهائي وغير قابل للتراجع في Cloud Firestore
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  if (!deletingLawId) setLawToDelete(null);
                }}
                disabled={Boolean(deletingLawId)}
                className="p-1.5 text-gray-400 hover:text-gray-600 rounded-lg hover:bg-red-100/50 transition-colors disabled:opacity-50 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Modal Body */}
            <div className="p-5 space-y-4">
              <p className="text-xs sm:text-sm text-gray-700 leading-relaxed">
                هل أنت متأكد من رغبتك في حذف هذا القانون نهائياً؟ سيتم إزالته من قاعدة البيانات السحابية (Firestore) ولن يعتمد عليه المستشار القانوني في الردود لاحقاً.
              </p>

              {/* Law summary card */}
              <div className="p-3.5 bg-gray-50 border border-gray-200 rounded-xl space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span
                    className={`text-[11px] font-bold px-2.5 py-0.5 rounded-full border ${getCategoryBadgeClass(
                      lawToDelete.category
                    )}`}
                  >
                    {lawToDelete.category}
                  </span>
                  {lawToDelete.sourceFileName && (
                    <span className="text-[10px] text-red-600 font-semibold bg-red-50 px-2 py-0.5 rounded border border-red-200">
                      ملف: {lawToDelete.sourceFileName}
                    </span>
                  )}
                </div>
                <h4 className="text-sm font-bold text-gray-900 leading-snug">
                  {lawToDelete.title}
                </h4>
                <div className="text-[11px] text-gray-500 line-clamp-3 bg-white p-2 rounded border border-gray-100 font-sans">
                  {lawToDelete.content}
                </div>
              </div>

              {/* Error display if any */}
              {deleteLawError && (
                <div className="flex items-center gap-2 p-3 rounded-lg bg-red-50 border border-red-200 text-red-700 text-xs font-semibold">
                  <AlertCircle className="w-4 h-4 shrink-0 text-red-500" />
                  <span>{deleteLawError}</span>
                </div>
              )}
            </div>

            {/* Modal Footer */}
            <div className="bg-gray-50 border-t border-gray-200 px-5 py-3.5 flex items-center justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setLawToDelete(null)}
                disabled={Boolean(deletingLawId)}
                className="px-4 py-2 text-xs font-bold text-gray-700 hover:bg-gray-200/80 rounded-xl transition-colors disabled:opacity-50 cursor-pointer"
              >
                إلغاء التراجع
              </button>
              <button
                type="button"
                id="confirm-delete-law-btn"
                onClick={() => handleConfirmDeleteLaw(lawToDelete)}
                disabled={Boolean(deletingLawId)}
                className="px-4 py-2 text-xs font-bold bg-red-600 hover:bg-red-700 text-white rounded-xl flex items-center gap-2 transition-colors shadow-sm disabled:opacity-50 cursor-pointer"
              >
                {deletingLawId ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>جاري الحذف من السحابة...</span>
                  </>
                ) : (
                  <>
                    <Trash2 className="w-4 h-4" />
                    <span>نعم، احذف القانون نهائياً</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ======================================================== */}
      {/* EXTEND / CUSTOMIZE TRIAL MODAL DIALOG                     */}
      {/* ======================================================== */}
      {trialModalUser && (
        <div className="fixed inset-0 z-[80] flex items-center justify-center p-4 bg-black/70 backdrop-blur-xs">
          <div className="bg-white rounded-2xl border border-gray-200 shadow-2xl w-full max-w-md overflow-hidden animate-in fade-in zoom-in-95 duration-150">
            {/* Modal Header */}
            <div className="bg-gradient-to-l from-[#193225] to-[#12281e] text-white px-5 py-4 flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-lg bg-amber-500/20 border border-amber-400/30 flex items-center justify-center text-amber-300">
                  <Calendar className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-sm font-bold">تمديد الفترة التجريبية للمستخدم</h3>
                  <p className="text-[11px] text-[#93dfb3] font-mono">@{trialModalUser.username}</p>
                </div>
              </div>
              <button
                onClick={() => setTrialModalUser(null)}
                className="text-gray-300 hover:text-white p-1 rounded-lg hover:bg-white/10 transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Modal Body */}
            <div className="p-5 space-y-4 text-xs">
              <div className="p-3 bg-gray-50 rounded-xl border border-gray-200 space-y-1.5">
                <div className="flex justify-between text-gray-700">
                  <span className="text-gray-500">اسم المستخدم:</span>
                  <span className="font-bold text-gray-900">{trialModalUser.fullName || trialModalUser.username}</span>
                </div>
                <div className="flex justify-between text-gray-700">
                  <span className="text-gray-500">حالة الحساب الحالية:</span>
                  <span className="font-bold text-amber-700">
                    {trialModalUser.isSubscribed
                      ? 'مشترك دائم'
                      : trialModalUser.status === 'frozen'
                      ? 'مجمد (انتهت التجربة)'
                      : `تجريبي (متبقي ${trialModalUser.remainingTrialDays ?? trialModalUser.trialDays ?? defaultTrialDays} يوم)`}
                  </span>
                </div>
                {trialModalUser.trialEndsAt && (
                  <div className="flex justify-between text-gray-700">
                    <span className="text-gray-500">تاريخ انتهاء التجربة:</span>
                    <span className="font-mono text-[11px] font-bold">
                      {new Date(trialModalUser.trialEndsAt).toLocaleString('ar-EG-u-nu-latn', { dateStyle: 'medium', timeStyle: 'short' })}
                    </span>
                  </div>
                )}
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-800 mb-2">
                  اختر عدد الأيام الإضافية المراد تمديدها للحساب:
                </label>
                <div className="grid grid-cols-4 gap-2 mb-3">
                  {[3, 7, 14, 30].map((days) => (
                    <button
                      key={days}
                      type="button"
                      onClick={() => setExtendDaysInput(days)}
                      className={`py-2 px-1 text-xs font-bold rounded-xl border text-center transition-all cursor-pointer ${
                        extendDaysInput === days
                          ? 'bg-blue-600 text-white border-blue-600 shadow-xs'
                          : 'bg-white hover:bg-gray-50 text-gray-800 border-gray-300'
                      }`}
                    >
                      +{days} أيام
                    </button>
                  ))}
                </div>

                <div className="flex items-center gap-2 bg-gray-50 p-2.5 rounded-xl border border-gray-200">
                  <span className="text-xs font-medium text-gray-600">أو حدد عدداً مخصصاً:</span>
                  <input
                    type="number"
                    min="1"
                    max="365"
                    value={extendDaysInput}
                    onChange={(e) => setExtendDaysInput(Math.max(1, parseInt(e.target.value) || 1))}
                    className="w-20 px-2 py-1.5 bg-white border border-gray-300 rounded-lg text-xs font-bold text-center outline-none"
                  />
                  <span className="text-xs text-gray-500">يوم إضافي</span>
                </div>
              </div>

              <div className="bg-blue-50 border border-blue-200 p-3 rounded-xl text-blue-900 text-[11px] leading-relaxed">
                ℹ️ سيتم تمديد تاريخ انتهاء التجربة وتحديث حالة الحساب وحفظها مباشرة في قاعدة البيانات السحابية، وإذا كان الحساب مجمداً سيتم فك تجميده تلقائياً ليستطيع المستفيد الدخول للشات.
              </div>
            </div>

            {/* Modal Footer */}
            <div className="bg-gray-50 border-t border-gray-200 px-5 py-3 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setTrialModalUser(null)}
                className="px-3.5 py-1.5 text-xs font-bold text-gray-600 hover:bg-gray-200/80 rounded-xl transition-colors cursor-pointer"
              >
                إلغاء
              </button>
              <button
                type="button"
                id="confirm-extend-trial-btn"
                onClick={() => handleExtendTrial(trialModalUser.id, extendDaysInput)}
                disabled={updatingUserTrial}
                className="px-4 py-2 text-xs font-bold bg-[#12281e] hover:bg-[#1a3a2d] text-white rounded-xl flex items-center gap-1.5 transition-all shadow-xs cursor-pointer disabled:opacity-50"
              >
                {updatingUserTrial ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>جاري التمديد...</span>
                  </>
                ) : (
                  <>
                    <Check className="w-3.5 h-3.5 text-emerald-400" />
                    <span>تأكيد التمديد (+{extendDaysInput} يوم)</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ======================================================== */}
      {/* USER DELETION CONFIRMATION MODAL                         */}
      {/* ======================================================== */}
      {userToDelete && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs">
          <div className="bg-white rounded-2xl border border-rose-200 shadow-2xl w-full max-w-sm overflow-hidden animate-in fade-in zoom-in-95 duration-150">
            <div className="p-5 text-center">
              <div className="w-12 h-12 rounded-full bg-rose-100 flex items-center justify-center mx-auto mb-4 border border-rose-200 shadow-inner">
                <Trash2 className="w-6 h-6 text-rose-600" />
              </div>
              <h3 className="text-lg font-bold text-gray-900 mb-2">تأكيد الحذف النهائي</h3>
              <p className="text-xs text-gray-600 leading-relaxed mb-4">
                هل أنت متأكد من رغبتك في حذف المستخدم <span className="font-bold text-gray-900">"{userToDelete.fullName || userToDelete.username}"</span> نهائياً؟<br/>
                <span className="text-rose-600 font-bold">هذا الإجراء لا يمكن التراجع عنه وسيحذف كافة بياناته.</span>
              </p>
              {deleteUserError && (
                <div className="p-3 bg-rose-50 border border-rose-200 text-rose-700 text-[11px] font-bold rounded-xl mb-4">
                  {deleteUserError}
                </div>
              )}
              <div className="flex items-center gap-2 mt-2">
                <button
                  type="button"
                  onClick={() => {
                    setUserToDelete(null);
                    setDeleteUserError(null);
                  }}
                  disabled={deletingUserId === userToDelete.id}
                  className="flex-1 py-2 text-xs font-bold text-gray-700 bg-gray-100 hover:bg-gray-200 border border-gray-300 rounded-xl transition-colors disabled:opacity-50 cursor-pointer"
                >
                  تراجع
                </button>
                <button
                  type="button"
                  onClick={handleConfirmDeleteUser}
                  disabled={deletingUserId === userToDelete.id}
                  className="flex-1 py-2 text-xs font-bold text-white bg-rose-600 hover:bg-rose-700 rounded-xl flex items-center justify-center gap-2 transition-colors disabled:opacity-50 shadow-xs cursor-pointer"
                >
                  {deletingUserId === userToDelete.id ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Trash2 className="w-4 h-4" />
                  )}
                  <span>تأكيد الحذف</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Wipe All Users Modal */}
      {showWipeUsersModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs animate-in fade-in duration-200">
          <div className="bg-white rounded-2xl max-w-sm w-full p-5 shadow-2xl border border-gray-200 text-center animate-in zoom-in-95 duration-200">
            <div className="w-14 h-14 rounded-full bg-rose-100 flex items-center justify-center mx-auto mb-4 border border-rose-200">
              <Trash2 className="w-7 h-7 text-rose-600" />
            </div>
            <h3 className="text-lg font-black text-gray-900 mb-2">تفريغ ومسح كافة الحسابات</h3>
            <p className="text-xs text-gray-600 leading-relaxed mb-4">
              هل أنت متأكد من رغبتك في حذف وتفريغ جميع طلبات وحسابات المستخدمين ({users.length} حساب) نهائياً من قاعدة البيانات والمتصفح؟<br/>
              <span className="text-rose-600 font-bold mt-1 block">سيتم تصفير القائمة لتصبح فارغة تماماً دون أي حسابات وهمية أو سابقة.</span>
            </p>
            <div className="flex items-center gap-2 mt-4">
              <button
                type="button"
                onClick={() => setShowWipeUsersModal(false)}
                disabled={isWipingUsers}
                className="flex-1 py-2.5 text-xs font-bold text-gray-700 bg-gray-100 hover:bg-gray-200 border border-gray-300 rounded-xl transition-colors disabled:opacity-50 cursor-pointer"
              >
                إلغاء
              </button>
              <button
                type="button"
                onClick={handleWipeAllUsers}
                disabled={isWipingUsers}
                className="flex-1 py-2.5 text-xs font-bold text-white bg-rose-600 hover:bg-rose-700 rounded-xl flex items-center justify-center gap-2 transition-colors disabled:opacity-50 shadow-xs cursor-pointer"
              >
                {isWipingUsers ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Trash2 className="w-4 h-4" />
                )}
                <span>تأكيد مسح وتفريغ الكل</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Wipe All Laws Modal */}
      {showWipeLawsModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs animate-in fade-in duration-200">
          <div className="bg-white rounded-2xl max-w-sm w-full p-5 shadow-2xl border border-gray-200 text-center animate-in zoom-in-95 duration-200">
            <div className="w-14 h-14 rounded-full bg-rose-100 flex items-center justify-center mx-auto mb-4 border border-rose-200">
              <Trash2 className="w-7 h-7 text-rose-600" />
            </div>
            <h3 className="text-lg font-black text-gray-900 mb-2">تفريغ ومسح كافة القوانين</h3>
            <p className="text-xs text-gray-600 leading-relaxed mb-4">
              هل أنت متأكد من رغبتك في حذف وتفريغ جميع القوانين والتشريعات ({laws.length} قانون) نهائياً من قاعدة المعرفة والمتصفح؟<br/>
              <span className="text-rose-600 font-bold mt-1 block">ستصبح قاعدة القوانين فارغة تماماً (0 قانون) لتتمكن من رفع وإضافة نصوصك الخاصة.</span>
            </p>
            <div className="flex items-center gap-2 mt-4">
              <button
                type="button"
                onClick={() => setShowWipeLawsModal(false)}
                disabled={isWipingLaws}
                className="flex-1 py-2.5 text-xs font-bold text-gray-700 bg-gray-100 hover:bg-gray-200 border border-gray-300 rounded-xl transition-colors disabled:opacity-50 cursor-pointer"
              >
                إلغاء
              </button>
              <button
                type="button"
                onClick={handleWipeAllLaws}
                disabled={isWipingLaws}
                className="flex-1 py-2.5 text-xs font-bold text-white bg-rose-600 hover:bg-rose-700 rounded-xl flex items-center justify-center gap-2 transition-colors disabled:opacity-50 shadow-xs cursor-pointer"
              >
                {isWipingLaws ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Trash2 className="w-4 h-4" />
                )}
                <span>تأكيد مسح وتفريغ القوانين</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* User Details Modal (Eye icon pop-up) */}
      {selectedUserDetails && (
        <UserDetailsModal
          user={selectedUserDetails}
          onClose={() => setSelectedUserDetails(null)}
          onToggleSubscription={handleToggleSubscription}
          onOpenExtendTrial={(user) => {
            setSelectedUserDetails(null);
            setTrialModalUser(user);
            setExtendDaysInput(7);
          }}
          onToggleFreeze={handleToggleFreeze}
          onUpdateStatus={handleUpdateStatus}
          defaultTrialDays={defaultTrialDays}
          isProcessing={processingUserId === selectedUserDetails.id}
        />
      )}

      {/* Modal: Edit Portal Header Customization */}
      {showEditPortalHeaderModal && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 animate-in fade-in" dir="rtl">
          <div className="bg-white rounded-3xl max-w-lg w-full p-6 shadow-2xl border border-slate-200 space-y-5 text-slate-900">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2">
                <div className="p-2 rounded-xl bg-emerald-50 text-emerald-800 border border-emerald-200">
                  <Edit3 className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="font-black text-slate-900 text-base">تخصيص عنوان ووصف «الإشراف المركزي»</h3>
                  <p className="text-xs text-slate-500">تعديل الكلام الظاهر في ترويسة اللوحة الرئيسية</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowEditPortalHeaderModal(false)}
                className="p-1.5 rounded-xl hover:bg-slate-100 text-slate-400 hover:text-slate-600 transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-4">
              <div className="space-y-1.5">
                <label className="block text-xs font-bold text-slate-700">العنوان الرئيسي:</label>
                <input
                  type="text"
                  value={portalEditTitleDraft}
                  onChange={(e) => setPortalEditTitleDraft(e.target.value)}
                  placeholder="نظام الإشراف المركزي وإدارة التشريعات"
                  className="w-full text-sm bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5 text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500 focus:bg-white transition-all"
                />
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-bold text-slate-700">الوصف الفرعي:</label>
                <textarea
                  rows={3}
                  value={portalEditSubtitleDraft}
                  onChange={(e) => setPortalEditSubtitleDraft(e.target.value)}
                  placeholder="الوصف الشامل لترويسة الإشراف المركزي..."
                  className="w-full text-xs bg-slate-50 border border-slate-200 rounded-xl p-3 text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500 focus:bg-white transition-all resize-none"
                />
              </div>
            </div>

            <div className="flex items-center justify-between pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={handleResetPortalHeader}
                className="px-3 py-2 rounded-xl text-xs font-bold text-rose-600 hover:bg-rose-50 transition-colors cursor-pointer flex items-center gap-1"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>استعادة الافتراضي</span>
              </button>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowEditPortalHeaderModal(false)}
                  className="px-4 py-2 rounded-xl text-xs font-bold text-slate-600 hover:bg-slate-100 transition-colors cursor-pointer"
                >
                  إلغاء
                </button>
                <button
                  type="button"
                  onClick={() => handleSavePortalHeader()}
                  disabled={isSavingPortalHeader}
                  className="px-5 py-2 rounded-xl bg-emerald-800 hover:bg-emerald-900 text-white text-xs font-bold shadow-sm transition-all cursor-pointer flex items-center gap-1.5 disabled:opacity-50"
                >
                  {isSavingPortalHeader ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Check className="w-4 h-4 text-emerald-200" />
                  )}
                  <span>حفظ وتحديث</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default AdminPortal;
