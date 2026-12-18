// Global polyfills for serverless environments (prevents pdfjs-dist / DOMMatrix crashes on Vercel/Node)
if (typeof (globalThis as any).DOMMatrix === 'undefined') {
  (globalThis as any).DOMMatrix = class DOMMatrix {
    a = 1; b = 0; c = 0; d = 1; e = 0; f = 0;
    m11 = 1; m12 = 0; m13 = 0; m14 = 0;
    m21 = 0; m22 = 1; m23 = 0; m24 = 0;
    m31 = 0; m32 = 0; m33 = 1; m34 = 0;
    m41 = 0; m42 = 0; m43 = 0; m44 = 1;
    is2D = true;
    isIdentity = true;
    constructor(_init?: any) {}
  };
}
if (typeof (globalThis as any).ImageData === 'undefined') {
  (globalThis as any).ImageData = class ImageData {
    width = 0;
    height = 0;
    data = new Uint8ClampedArray(0);
    constructor(w: number, h: number) { this.width = w; this.height = h; }
  };
}
if (typeof (globalThis as any).Path2D === 'undefined') {
  (globalThis as any).Path2D = class Path2D {
    constructor() {}
  };
}

import express from 'express';
import path from 'path';
import fs from 'fs';
import crypto from 'crypto';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import dotenv from 'dotenv';
import { BUNDLED_PALESTINE_LAWS } from './src/data/bundledLaws';
import { findKnownPalestinianDecree, PALESTINIAN_KNOWN_DECREES } from './server/palestinianDecrees';
import { sendPasswordResetOtpEmail } from './server/email.ts';
// Vite is dynamically imported in local dev mode
import {
  initFirestore,
  fetchUsersFromFirestore,
  fetchLawsFromFirestore,
  fetchCategoriesFromFirestore,
  saveUserToFirestore,
  updateUserInFirestore,
  deleteUserFromFirestore,
  saveLawToFirestore,
  updateLawInFirestore,
  deleteLawFromFirestore,
  recordDeletedLawInFirestore,
  fetchDeletedLawIdsFromFirestore,
  saveCategoryToFirestore,
  deleteCategoryFromFirestore,
  seedFirestoreIfEmpty,
  fetchSettingsFromFirestore,
  saveSettingsToFirestore,
  fetchSupervisorsFromFirestore,
  saveSupervisorToFirestore,
  deleteSupervisorFromFirestore,
  fetchRelatedSitesFromFirestore,
  saveRelatedSiteToFirestore,
  deleteRelatedSiteFromFirestore,
  fetchPartnersFromFirestore,
  savePartnerToFirestore,
  deletePartnerFromFirestore,
  DEFAULT_PARTNERS,
  fetchSubscriptionPlansFromFirestore,
  saveSubscriptionPlanToFirestore,
  deleteSubscriptionPlanFromFirestore,
  DEFAULT_SUBSCRIPTION_PLANS,
  fetchPlatformAboutFromFirestore,
  savePlatformAboutToFirestore,
  DEFAULT_PLATFORM_ABOUT,
  fetchContactInfoFromFirestore,
  saveContactInfoToFirestore,
  DEFAULT_CONTACT_INFO,
  fetchConversationsFromFirestore,
  saveConversationToFirestore,
  deleteConversationFromFirestore,
  clearUserConversationsFromFirestore,
  fetchLawRequestsFromFirestore,
  saveLawRequestToFirestore,
  updateLawRequestInFirestore,
  deleteLawRequestFromFirestore,
  fetchVideosFromFirestore,
  saveVideoToFirestore,
  deleteVideoFromFirestore,
  fetchProfessionalsFromFirestore,
  saveProfessionalToFirestore,
  deleteProfessionalFromFirestore,
  saveReferenceEvaluationToFirestore,
  saveReferenceStatsToFirestore,
  fetchReferenceEvaluationsFromFirestore,
  fetchReferenceStatsFromFirestore,
  deleteReferenceEvaluationFromFirestore,
  fetchAdminCredentialsFromFirestore,
  saveAdminCredentialsToFirestore,
  fetchProfessionalTypesFromFirestore,
  saveProfessionalTypesToFirestore,
  fetchProfessionalServicesFromFirestore,
  saveProfessionalServicesToFirestore,
  savePasswordResetToFirestore,
  fetchPasswordResetFromFirestore,
  deletePasswordResetFromFirestore,
  onDatabaseChange,
  isQuotaExceeded,
} from './server/firestore.ts';
import { SEED_PROFESSIONALS } from './src/data/seedProfessionals.ts';
import type {
  StoredPartner,
  StoredSubscriptionPlan,
  StoredAboutCard,
  StoredPlatformAbout,
  StoredContactInfo,
  StoredContactWhatsappItem,
  StoredContactPhoneItem,
  StoredConversation,
  StoredLawRequest,
  StoredPasswordResetChallenge,
} from './server/firestore.ts';
import { normalizeAuthIdentifier, isMatchingUser } from './src/utils/authUtils.ts';
import { normalizeAndFixArabicText, isMojibakeText, isCorruptedArabicPdfText } from './src/utils/arabicText.ts';
import {
  hashAdminPassword,
  verifyAdminPassword,
  type StoredAdminCredentials,
} from './src/utils/adminCredentials.ts';

dotenv.config();

// Global safety handler for background stream lifecycle events and unhandled promise rejections
process.on('unhandledRejection', (reason: any) => {
  const msg = String(reason?.message || reason || '');
  if (
    msg.includes('Disconnecting idle stream') ||
    msg.includes('Timed out waiting for new targets') ||
    msg.includes('CANCELLED')
  ) {
    return;
  }
  console.warn('Notice: Background promise rejected gracefully:', msg || reason);
});

process.on('uncaughtException', (err: any) => {
  const msg = String(err?.message || err || '');
  if (
    msg.includes('Disconnecting idle stream') ||
    msg.includes('Timed out waiting for new targets') ||
    msg.includes('CANCELLED')
  ) {
    return;
  }
  console.error('Unhandled process exception caught:', err);
});

const app = express();
const PORT = 3000;

// 1. CORS headers & OPTIONS preflight support (crucial for Vercel and cross-origin)
app.use((req, res, next) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, x-requested-with');
  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }
  next();
});

// 2. Normalize API path if stripped or rewritten by Vercel serverless functions
app.use((req, res, next) => {
  const matchedPath = (req.headers['x-matched-path'] || req.headers['x-vercel-matched-path'] || req.headers['x-forwarded-uri'] || req.headers['x-original-url']) as string;
  if (matchedPath && typeof matchedPath === 'string' && matchedPath.startsWith('/api/')) {
    req.url = matchedPath;
  } else {
    const url = req.url || '';
    if (!url.startsWith('/api') && (
      url.startsWith('/auth') ||
      url.startsWith('/laws') ||
      url.startsWith('/categories') ||
      url.startsWith('/settings') ||
      url.startsWith('/admin') ||
      url.startsWith('/chat') ||
      url.startsWith('/conversations') ||
      url.startsWith('/ask') ||
      url.startsWith('/export') ||
      url.startsWith('/supervisors') ||
      url.startsWith('/related-sites') ||
      url.startsWith('/partners') ||
      url.startsWith('/contact-info') ||
      url.startsWith('/platform-about') ||
      url.startsWith('/health') ||
      url.startsWith('/sync') ||
      url.startsWith('/users')
    )) {
      req.url = '/api' + url;
    }
  }
  next();
});

// 3. Body parsers IMMEDIATELY mounted so POST payload streams are never stalled by async middleware
app.use((req, res, next) => {
  if (typeof req.body === 'string' && req.body.trim()) {
    try {
      req.body = JSON.parse(req.body);
      (req as any)._body = true;
    } catch {}
  } else if (Buffer.isBuffer(req.body)) {
    try {
      req.body = JSON.parse(req.body.toString('utf-8'));
      (req as any)._body = true;
    } catch {}
  } else if (req.body !== undefined && typeof req.body === 'object') {
    (req as any)._body = true;
  }
  next();
});
app.use(express.json({ limit: '200mb' }));
app.use(express.urlencoded({ extended: true, limit: '200mb' }));

// 4. Quick health check endpoint (essential for Vercel/Cloud diagnostics)
app.get(['/api/health', '/health'], (req, res) => {
  res.status(200).json({ status: 'ok', time: new Date().toISOString() });
});

// --- Cloud Firestore Realtime Sync Engine ---
const IS_SERVERLESS = Boolean(
  process.env.VERCEL ||
  process.env.VERCEL_ENV ||
  process.env.NOW_REGION ||
  process.env.AWS_LAMBDA_FUNCTION_NAME ||
  process.env.NETLIFY
);
let lastSettingsRefreshAt = 0;
let lastCollectionsRefreshAt = 0;


// Serve static assets from public folder (including pdf.worker.min.mjs)
const publicDir = path.join(process.cwd(), 'public');
if (fs.existsSync(publicDir)) {
  app.use(express.static(publicDir));
}

// Global body parser error handler (prevents unhandled PayloadTooLargeError HTML responses)
app.use((err: any, req: express.Request, res: express.Response, next: express.NextFunction) => {
  if (err?.type === 'entity.too.large' || err?.status === 413) {
    return res.status(413).json({
      error: 'حجم الملف أو البيانات المرسلة كبير جداً. الحد الأقصى المسموح به هو 50 ميجابايت.',
    });
  }
  next(err);
});

// SSE Sync Endpoint for Realtime Client Updates
const syncClients = new Set<express.Response>();

const syncVersionTimestamps: Record<string, number> = {
  version: Date.now(),
  users: Date.now(),
  laws: Date.now(),
  categories: Date.now(),
  supervisors: Date.now(),
  related_sites: Date.now(),
  partners: Date.now(),
  videos: Date.now(),
  subscription_plans: Date.now(),
  platform_about: Date.now(),
  contact_info: Date.now(),
  system_settings: Date.now(),
  branding: Date.now(),
  law_requests: Date.now(),
  conversations: Date.now(),
};

function broadcastSync(collectionName: string = 'all') {
  const now = Date.now();
  syncVersionTimestamps.version = now;
  syncVersionTimestamps[collectionName] = now;
  if (collectionName !== 'all') {
    syncVersionTimestamps['all'] = now;
  }

  const payload = `data: ${JSON.stringify({ type: 'update', collection: collectionName, timestamp: now, version: now })}\n\n`;
  syncClients.forEach(client => {
    try {
      if (!client.writableEnded && client.socket && !client.socket.destroyed) {
        client.write(payload);
      } else {
        syncClients.delete(client);
      }
    } catch {
      syncClients.delete(client);
    }
  });
}

app.get('/api/sync', (req, res) => {
  const isServerless = Boolean(
    process.env.VERCEL ||
    process.env.VERCEL_ENV ||
    process.env.NOW_REGION ||
    process.env.AWS_LAMBDA_FUNCTION_NAME ||
    process.env.NETLIFY
  );

  if (isServerless) {
    // In serverless environments, return timestamps directly
    return res.status(200).json({ status: 'ok', mode: 'serverless-sync', timestamps: syncVersionTimestamps });
  }

  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders();
  
  // Send immediate init frame with all collection timestamps
  res.write(`data: ${JSON.stringify({ type: 'init', version: syncVersionTimestamps.version, timestamps: syncVersionTimestamps })}\n\n`);

  const keepAlive = setInterval(() => {
    try {
      if (!res.writableEnded && res.socket && !res.socket.destroyed) {
        res.write(':keep-alive\n\n');
      } else {
        clearInterval(keepAlive);
        syncClients.delete(res);
      }
    } catch {
      clearInterval(keepAlive);
      syncClients.delete(res);
    }
  }, 10000);

  const cleanup = () => {
    clearInterval(keepAlive);
    syncClients.delete(res);
  };

  res.on('error', cleanup);
  res.on('close', cleanup);
  res.on('finish', cleanup);
  req.on('close', cleanup);

  syncClients.add(res);
});

// Fast Version-Polling endpoint for instant lightweight client synchronization
app.get('/api/sync/version', (req, res) => {
  res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('Expires', '0');
  res.json({
    status: 'ok',
    version: syncVersionTimestamps.version,
    timestamps: syncVersionTimestamps,
  });
});

// Manual sync pulse endpoint - bridges all connected devices instantly
app.all('/api/sync/pulse', (req, res) => {
  const col = (req.body?.collection || req.query?.collection || 'all') as string;
  
  // Pull fresh collection data asynchronously so subsequent device fetches get latest cloud state
  try {
    if (col === 'laws' || col === 'all') {
      fetchLawsFromFirestore().then((cloudLaws) => {
        if (cloudLaws && cloudLaws.length > 0) {
          db.laws = cloudLaws.filter((l) => !db.deletedLawIds?.includes(l.id) && !db.deletedLawIds?.includes(l.title));
          cachedIndexedChunks = null;
        }
      }).catch(() => {});
    }
    if (col === 'users' || col === 'all') {
      fetchUsersFromFirestore().then((cloudUsers) => {
        if (cloudUsers && Array.isArray(cloudUsers)) {
          db.users = cloudUsers.filter((u) => !isFakeUser(u));
        }
      }).catch(() => {});
    }
    if (col === 'supervisors' || col === 'all') {
      fetchSupervisorsFromFirestore().then((cloudSups) => {
        if (cloudSups && Array.isArray(cloudSups)) {
          db.supervisors = cloudSups.filter((s) => !isFakeSupervisor(s));
        }
      }).catch(() => {});
    }
    if (col === 'related_sites' || col === 'all') {
      fetchRelatedSitesFromFirestore().then((cloudSites) => {
        if (cloudSites && Array.isArray(cloudSites)) {
          db.relatedSites = cloudSites.filter((s) => s && s.id !== 'site-1790978648970-0e3w' && s.title !== 'rgr');
        }
      }).catch(() => {});
    }
    if (col === 'system_settings' || col === 'branding' || col === 'all') {
      fetchSettingsFromFirestore().then((cloudSettings) => {
        if (cloudSettings) {
          db.settings = {
            ...DEFAULT_BRANDING,
            ...(db.settings || {}),
            ...cloudSettings,
          };
          hydrateSectionHeadersFromSettings();
          lastSettingsRefreshAt = Date.now();
        }
      }).catch(() => {});
    }
    if (col === 'platform_about' || col === 'system_settings' || col === 'all') {
      fetchPlatformAboutFromFirestore().then((cloudAbout) => {
        if (cloudAbout) {
          db.platformAbout = cloudAbout;
        }
      }).catch(() => {});
    }
    if (col === 'contact_info' || col === 'system_settings' || col === 'all') {
      fetchContactInfoFromFirestore().then((cloudContact) => {
        if (cloudContact) {
          db.contactInfo = cloudContact;
        }
      }).catch(() => {});
    }
    if (col === 'professionals_types' || col === 'all') {
      fetchProfessionalTypesFromFirestore().then((cloudTypes) => {
        if (cloudTypes && cloudTypes.length > 0) {
          db.professionalTypes = cloudTypes;
        }
      }).catch(() => {});
    }
    if (col === 'professionals_services' || col === 'all') {
      fetchProfessionalServicesFromFirestore().then((cloudServices) => {
        if (cloudServices && cloudServices.length > 0) {
          db.professionalServices = cloudServices;
        }
      }).catch(() => {});
    }
    if (col === 'subscription_plans' || col === 'all') {
      fetchSubscriptionPlansFromFirestore().then((cloudPlans) => {
        if (cloudPlans && Array.isArray(cloudPlans)) {
          db.subscriptionPlans = cloudPlans.filter((p) => p && p.id !== 'plan-1790971519128-uybr' && p.name !== 'الاحتراف');
        }
      }).catch(() => {});
    }
    if (col === 'law_requests' || col === 'all') {
      fetchLawRequestsFromFirestore().then((cloudRequests) => {
        if (cloudRequests && cloudRequests.length > 0) {
          cloudRequests.forEach((r) => deleteLawRequestFromFirestore(r.id).catch(() => {}));
          db.lawRequests = [];
        }
      }).catch(() => {});
    }
    if (col === 'videos' || col === 'all') {
      fetchVideosFromFirestore().then((cloudVideos) => {
        if (cloudVideos && Array.isArray(cloudVideos)) {
          db.videos = cloudVideos;
        }
      }).catch(() => {});
    }
    if (col === 'professionals' || col === 'all') {
      fetchProfessionalsFromFirestore().then((cloudProfs) => {
        if (cloudProfs && Array.isArray(cloudProfs)) {
          db.professionals = cloudProfs.filter((p) => !isFakeProfessional(p));
        }
      }).catch(() => {});
    }
    if (col === 'partners' || col === 'all') {
      fetchPartnersFromFirestore().then((cloudPartners) => {
        if (cloudPartners && Array.isArray(cloudPartners)) {
          db.partners = cloudPartners;
        }
      }).catch(() => {});
    }
  } catch (pulseErr) {
    console.warn('[Sync Pulse] Background refresh notice:', pulseErr);
  }

  broadcastSync(col);
  res.json({ status: 'ok', broadcasted: col, version: syncVersionTimestamps.version });
});

// Broadcast changes from Firestore to connected SSE clients
onDatabaseChange((collectionName) => {
  broadcastSync(collectionName);
});

// Path to JSON database
const DATA_DIR = (process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME) ? path.join('/tmp', 'data') : path.join(process.cwd(), 'data');
const DB_FILE = path.join(DATA_DIR, 'db.json');

// Interface for DB
interface StoredUser {
  id: string;
  username: string;
  password: string;
  fullName?: string;
  phone?: string;
  recoveryCode?: string;
  role: 'user' | 'admin' | 'supervisor';
  status: 'pending' | 'approved' | 'rejected' | 'frozen';
  createdAt: string;
  reviewedAt?: string;

  // Subscription & Trial policy
  subscriptionStatus?: 'trial' | 'active' | 'frozen';
  trialDays?: number;
  trialStartedAt?: string;
  trialEndsAt?: string;
  isSubscribed?: boolean;
  subscriptionPlan?: string;
  subscribedAt?: string;
  frozenAt?: string;
  freezeReason?: string;
  remainingTrialDays?: number;
  remainingTrialHours?: number;
}

interface StoredCategory {
  id: string;
  name: string;
  isDefault?: boolean;
  createdAt: string;
}

const DEFAULT_CATEGORIES: StoredCategory[] = [
  { id: 'cat-customs', name: 'جمارك', isDefault: true, createdAt: '2026-01-01T00:00:00.000Z' },
  { id: 'cat-income-tax', name: 'ضريبة دخل', isDefault: true, createdAt: '2026-01-01T00:00:00.000Z' },
  { id: 'cat-vat', name: 'ضريبة قيمة مضافة', isDefault: true, createdAt: '2026-01-01T00:00:00.000Z' },
  { id: 'cat-other', name: 'أخرى', isDefault: true, createdAt: '2026-01-01T00:00:00.000Z' },
];

interface StoredLaw {
  id: string;
  title: string;
  category: string;
  content: string;
  sourceFileName?: string;
  sourceFileSize?: string;
  pageCount?: number;
  createdAt: string;
  updatedAt: string;
}

interface DBSettings {
  autoApproveNewUsers: boolean;
  defaultTrialDays: number;
  trialPolicyEnabled?: boolean;
  systemName?: string;
  systemSubtitle?: string;
  systemBadge?: string;
  logoType?: 'preset' | 'url' | 'upload';
  logoPreset?: string;
  logoUrl?: string;
  logoAccentColor?: string;

  // Chatbot Branding & Custom Logo
  chatbotLogoUrl?: string;
  chatbotLogoType?: 'preset' | 'url' | 'upload';
  chatbotName?: string;
  chatbotBadge?: string;
  showChatbotLogoInHero?: boolean;
  chatbotLogoShape?: string;
  chatbotLogoWidth?: string;
  chatbotLogoBgStyle?: string;
  chatbotLogoPadding?: string;

  // Founder Info & Site Overview
  founderLabel?: string;
  founderName?: string;
  founderTitle?: string;
  founderBio?: string;
  founderPhotoUrl?: string;
  founderQuote?: string;
  siteOverview?: string;

  // Custom Auth Portal Texts
  authPortalHeaderTop?: string;
  authPortalHeaderBottom?: string;
  authPortalTitle?: string;
  authPortalSubtitle?: string;
  authPortalDescription?: string;
  authPortalFeature1?: string;
  authPortalFeature2?: string;
  authPortalFeature3?: string;

  // Subscription Plans Section Customization
  plansSectionBadge?: string;
  plansSectionTitle?: string;
  plansSectionSubtitle?: string;
  showPlansSectionInLanding?: boolean;

  // Footer Customization (تخصيص الفوتر أسفل المنصة)
  footerText?: string;
  footerSubtext?: string;

  // Supervisors Header Customization (تخصيص هيئة المشرفين)
  supervisorsHeaderTitle?: string;
  supervisorsHeaderSubtitle?: string;
  supervisorsHeaderBadge?: string;

  // Professionals Header Customization (تخصيص الدليل المهني)
  professionalsHeaderTitle?: string;
  professionalsHeaderSubtitle?: string;
  professionalsHeaderBadge?: string;

  // Related Sites Header Customization (تخصيص دليل المواقع ذات الصلة)
  relatedSitesHeaderTitle?: string;
  relatedSitesHeaderSubtitle?: string;
  relatedSitesHeaderExplanation?: string;
  relatedSitesHeaderBadge?: string;

  // Partners Header Customization (تخصيص المؤسسات والجهات الشريكة)
  partnersHeaderTitle?: string;
  partnersHeaderSubtitle?: string;
  partnersHeaderBadge?: string;

  // Subscription Plans Header Customization (تخصيص خطط وباقات الاشتراك)
  plansHeaderTitle?: string;
  plansHeaderSubtitle?: string;
  plansHeaderBadge?: string;

  // About Platform Header Customization (تخصيص عن المنصة والرؤية والرسالة)
  aboutHeaderTitle?: string;
  aboutHeaderSubtitle?: string;
  aboutHeaderBadge?: string;

  // Admin Portal Header Customization (نظام الإشراف المركزي وإدارة التشريعات)
  portalHeaderTitle?: string;
  portalHeaderSubtitle?: string;

  // General Manager / Admin Official Email & Name Customization
  adminEmail?: string;
  adminName?: string;

  // Internal Mail Header Customization (تخصيص ترويسة البريد والتراسل الداخلي)
  mailHeaderTitle?: string;
  mailHeaderSubtitle?: string;

  footerCopyright?: string;
  footerShowScaleIcon?: boolean;
  updatedAt?: string;
}

const DEFAULT_FOUNDER = {
  founderLabel: 'مؤسس ومطوّر المنظومة',
  founderName: 'المستشار القانوني أ. محمد ناصر خليل',
  founderTitle: 'مستشار السياسات الجمركية والتشريعات الضريبية',
  founderBio: 'خبير ومستشار قانوني وتشريعي متخصص في النظم الجمركية والضريبية الفلسطينية وقوانين تشجيع الاستثمار. أسهم في صياغة ومراجعة العديد من مشاريع القرارات بقوانين واللوائح التنفيذية ومذكرات الاستئناف لدى المحاكم الجمركية والضريبية. بادر بتأسيس وتطوير هذه المنصة الرقمية الذكية لتكون مرجعاً موثقاً وحصناً قانونياً يُمكّن التجار والمكلفين والمستوردين والمواطنين من الإلمام بحقوقهم والتزاماتهم وحوافزهم التشريعية بوضوح وشفافية ودقة متناهية.',
  founderPhotoUrl: 'https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?w=600&auto=format&fit=crop&q=80',
  founderQuote: '«الوعي بالقانون والتشريع الضريبي والجمركي هو أولى ركائز العدالة الاقتصادية وبناء دولة المؤسسات وسيادة القانون.»',
  siteOverview: 'منصة المساعد الجمركي والضريبي هي أول منظومة وطنية ذكية متخصصة تعتمد على الذكاء الاصطناعي المعزز بالنصوص القانونية والقرارات بقانون المعمول بها في دولة فلسطين (مثل قانون الجمارك والمكوس رقم (1) لسنة 1962م وتعديلاته، وقرار بقانون رقم (8) لسنة 2011م بشأن ضريبة الدخل وتعديلاته، وقانون ضريبة القيمة المضافة)، لتقديم إجابات قانونية واستشارات موثقة ودقيقة للمكلفين، التجار، المستوردين، والمواطنين على مدار الساعة.',
};

const DEFAULT_BRANDING = {
  systemName: 'مساعد الجمارك والضرائب',
  systemSubtitle: 'دولة فلسطين • وزارة المالية • الإدارة العامة للجمارك وضريبة الدخل',
  systemBadge: 'فلسطين',
  logoType: 'preset' as const,
  logoPreset: 'scale',
  logoUrl: '',
  logoAccentColor: '#d4af37',
  chatbotLogoUrl: '',
  chatbotLogoType: 'preset' as const,
  chatbotName: 'المستشار القانوني والمالي سَنَد',
  chatbotBadge: 'الذكاء الاصطناعي التشريعي 24/7',
  showChatbotLogoInHero: true,
  chatbotLogoShape: 'horizontal' as const,
  chatbotLogoWidth: 'wide' as const,
  chatbotLogoBgStyle: 'light-card' as const,
  chatbotLogoPadding: 'normal' as const,
  plansSectionBadge: 'خطط وباقات مرنة ومناسبة لكافة القطاعات',
  plansSectionTitle: 'خطط وباقات الاشتراك',
  plansSectionSubtitle: 'اختر الباقة المثالية لاحتياجاتك واستفد من مرجع ذكاء اصطناعي قانوني وضريبي فلسطيني متكامل يواكب التشريعات والقرارات والتعرفة الجمركية لحظة بلحظة.',
  showPlansSectionInLanding: true,
  footerText: 'منظومة الاستعلام الجمركي والضريبي الذكية • دولة فلسطين',
  footerSubtext: '',
  footerCopyright: 'جميع الحقوق محفوظة © دولة فلسطين',
  footerShowScaleIcon: true,
  ...DEFAULT_FOUNDER,
};

export interface StoredSupervisor {
  id: string;
  name: string;
  title: string;
  bio: string;
  photoUrl?: string;
  email?: string;
  officialEmail?: string;
  emailPassword?: string;
  phone?: string;
  department?: string;
  order?: number;
  createdAt: string;
}

export const DEFAULT_SUPERVISORS: StoredSupervisor[] = [];

export const DEFAULT_INTERNAL_MAIL: any[] = [];

export interface StoredRelatedSite {
  id: string;
  title: string;
  description: string;
  url: string;
  category: string;
  iconType?: string;
  isOfficial?: boolean;
  createdAt: string;
}

export const DEFAULT_RELATED_SITES: StoredRelatedSite[] = [];

interface DBData {
  users: StoredUser[];
  laws: StoredLaw[];
  deletedLawIds?: string[];
  lawRequests?: StoredLawRequest[];
  categories?: StoredCategory[];
  settings?: DBSettings;
  supervisors?: any[];
  relatedSites?: any[];
  partners?: any[];
  subscriptionPlans?: any[];
  platformAbout?: any;
  contactInfo?: any;
  videos?: any[];
  professionals?: any[];
  professionalTypes?: any[];
  professionalServices?: string[];
  relatedSiteCategories?: any[];
  conversations?: any[];
  referenceEvaluations?: any[];
  referenceStats?: Record<string, any>;
  adminCredentials?: StoredAdminCredentials;
}

const INITIAL_LAWS: StoredLaw[] = [];

export const DEFAULT_SUPERVISOR_USERS: StoredUser[] = [];

const PERSISTENT_USERS_SEED: StoredUser[] = [];

const PERSISTENT_LAW_REQUESTS_SEED: StoredLawRequest[] = [];


function initDB(): DBData {
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
  } catch (err) {
    // Read-only filesystem in Vercel/Lambda
  }

  const localRepoFile = path.join(process.cwd(), 'data', 'db.json');
  let targetFile = DB_FILE;
  if (!fs.existsSync(targetFile) && fs.existsSync(localRepoFile)) {
    targetFile = localRepoFile;
  }

  if (fs.existsSync(targetFile)) {
    try {
      const content = fs.readFileSync(targetFile, 'utf-8');
      const data = JSON.parse(content) as DBData;
      if (targetFile === localRepoFile && targetFile !== DB_FILE) {
        try {
          fs.writeFileSync(DB_FILE, content, 'utf-8');
        } catch {
          // Ephemeral /tmp write notice
        }
      }
      if (!data.settings) {
        data.settings = { autoApproveNewUsers: true, defaultTrialDays: 7, trialPolicyEnabled: true, ...DEFAULT_BRANDING };
      } else {
        if (typeof data.settings.defaultTrialDays !== 'number' || data.settings.defaultTrialDays < 1) {
          data.settings.defaultTrialDays = 7;
        }
        if (typeof data.settings.trialPolicyEnabled !== 'boolean') {
          data.settings.trialPolicyEnabled = true;
        }
        if (!data.settings.systemName) data.settings.systemName = DEFAULT_BRANDING.systemName;
        if (!data.settings.systemSubtitle) data.settings.systemSubtitle = DEFAULT_BRANDING.systemSubtitle;
        if (!data.settings.systemBadge) data.settings.systemBadge = DEFAULT_BRANDING.systemBadge;
        if (!data.settings.logoType) data.settings.logoType = DEFAULT_BRANDING.logoType;
        if (!data.settings.logoPreset) data.settings.logoPreset = DEFAULT_BRANDING.logoPreset;
        if (!data.settings.logoAccentColor) data.settings.logoAccentColor = DEFAULT_BRANDING.logoAccentColor;

        if (!data.settings.founderLabel) data.settings.founderLabel = DEFAULT_FOUNDER.founderLabel;
        if (!data.settings.founderName) data.settings.founderName = DEFAULT_FOUNDER.founderName;
        if (!data.settings.founderTitle) data.settings.founderTitle = DEFAULT_FOUNDER.founderTitle;
        if (!data.settings.founderBio) data.settings.founderBio = DEFAULT_FOUNDER.founderBio;
        if (!data.settings.founderPhotoUrl) data.settings.founderPhotoUrl = DEFAULT_FOUNDER.founderPhotoUrl;
        if (!data.settings.founderQuote) data.settings.founderQuote = DEFAULT_FOUNDER.founderQuote;
        if (!data.settings.siteOverview) data.settings.siteOverview = DEFAULT_FOUNDER.siteOverview;
      }
      if (!Array.isArray(data.categories) || data.categories.length === 0) {
        data.categories = [...DEFAULT_CATEGORIES];
      }
      if (!Array.isArray(data.supervisors)) {
        data.supervisors = [];
      }
      if (!Array.isArray(data.relatedSites)) {
        data.relatedSites = [];
      }
      if (!Array.isArray(data.relatedSiteCategories)) {
        data.relatedSiteCategories = [];
      }
      if (!data.platformAbout) {
        data.platformAbout = { ...DEFAULT_PLATFORM_ABOUT };
      }
      if (!data.contactInfo) {
        data.contactInfo = { ...DEFAULT_CONTACT_INFO };
      }
      if (!Array.isArray(data.users)) {
        data.users = [];
      }
      if (!Array.isArray(data.laws)) {
        data.laws = [];
      }
      if (!Array.isArray(data.lawRequests)) {
        data.lawRequests = [];
      }
      if (!Array.isArray(data.partners)) {
        data.partners = [];
      }
      if (!Array.isArray(data.subscriptionPlans)) {
        data.subscriptionPlans = [];
      }
      return data;
    } catch {
      // Fallback
    }
  }

  const initialData: DBData = {
    settings: {
      autoApproveNewUsers: true,
      defaultTrialDays: 7,
      trialPolicyEnabled: true,
      ...DEFAULT_BRANDING,
    },
    categories: [...DEFAULT_CATEGORIES],
    supervisors: [],
    relatedSites: [],
    partners: [],
    subscriptionPlans: [],
    platformAbout: { ...DEFAULT_PLATFORM_ABOUT },
    contactInfo: { ...DEFAULT_CONTACT_INFO },
    users: [],
    laws: [],
    lawRequests: [],
    professionals: [],
    referenceEvaluations: [],
    referenceStats: {},
  };

  try {
    fs.writeFileSync(DB_FILE, JSON.stringify(initialData, null, 2), 'utf-8');
  } catch (err) {
    // Read-only filesystem or serverless ephemeral environment
  }
  return initialData;
}

let db = initDB();
if (!db.referenceEvaluations) {
  db.referenceEvaluations = [];
}
if (!db.referenceStats) {
  db.referenceStats = {};
}

// Migration for legacy broad colliding key in server memory & DB
const LEGACY_BROAD_KEY = '4_اإلدارة_العامة_للضرائب_غير_المباشرة_تعليمات_الفص__sec_التعليمات_و_النماذج_الخاصة_بالقرار_بقانو';
const MIGRATED_KEY = '4_اإلدارة_العامة_للضرائب_غير_المباشرة_تعليمات__sec_التعليمات_و_النماذج_الخاصة_بالقرار_بقانون_بشأن_ضري_p53_hrhq9i9';

if (db.referenceStats && (db.referenceStats[LEGACY_BROAD_KEY] || db.referenceStats['4_اإلدارة_العامة_للضرائب_غير_المباشرة_تعليمات__sec_التعليمات_و_النماذج_الخاصة_بالقرار_بقانون_بشأن_ضري_p53_hchh098'])) {
  const oldStat = db.referenceStats[LEGACY_BROAD_KEY] || db.referenceStats['4_اإلدارة_العامة_للضرائب_غير_المباشرة_تعليمات__sec_التعليمات_و_النماذج_الخاصة_بالقرار_بقانون_بشأن_ضري_p53_hchh098'];
  delete db.referenceStats[LEGACY_BROAD_KEY];
  delete db.referenceStats['4_اإلدارة_العامة_للضرائب_غير_المباشرة_تعليمات__sec_التعليمات_و_النماذج_الخاصة_بالقرار_بقانون_بشأن_ضري_p53_hchh098'];
  db.referenceStats[MIGRATED_KEY] = {
    ...oldStat,
    referenceKey: MIGRATED_KEY,
  };
  saveDB('reference_ratings');
}

if (Array.isArray(db.referenceEvaluations)) {
  let evMigrated = false;
  db.referenceEvaluations.forEach((ev: any) => {
    if (ev.referenceKey === LEGACY_BROAD_KEY) {
      ev.referenceKey = MIGRATED_KEY;
      evMigrated = true;
    }
  });
  if (evMigrated) {
    saveDB('reference_ratings');
  }
}
if (!db.deletedLawIds) {
  db.deletedLawIds = [];
}
if (!db.laws) {
  db.laws = [];
}
// Ensure deleted laws are strictly excluded
db.laws = db.laws.filter((l) => !db.deletedLawIds!.includes(l.id) && !db.deletedLawIds!.includes(l.title));
if (db.subscriptionPlans === undefined) {
  db.subscriptionPlans = [...DEFAULT_SUBSCRIPTION_PLANS];
}
const KNOWN_FAKE_USERNAMES = new Set([
  'anas-1', 'testuser', 'ahmed_1', 'abed', 'mqb99', 'verifypathuser1', 'abed1',
  'anas_123@sanadtax.com', 'ahmd_ozre@sanadtax.com', 'sup_4fg3@sanadtax.com',
  'anas-42', 'sup_epvh@sanadtax.com', 'sup_1kdu@sanadtax.com', 'anas-6',
  'ahmed_7', 'anas-111', 'afnan@gmail.com', 'abed@gmail.com', 'sup_zwve@sanadtax.com',
  'sss-2@sanadtax.com', '87767', 'احمد هانيا', 'anas_123', 'ahmd_ozre',
  'sup_4fg3', 'sup_epvh', 'sup_1kdu', 'sup_zwve', 'sss-2'
]);

const KNOWN_FAKE_USER_IDS = new Set([
  'user-1788696135951', 'user-1788704521607', 'user-1788729424344',
  'user-1788877310077', 'user-1788886428842', 'user-1789300631180',
  'user-1789332628388', 'user-1789336669393', 'user-1789396673929',
  'user-1789397979649', 'user-1789398047631', 'user-1789426489363',
  'user-1789486119922', 'user-1790501103311', 'user-1790704893352',
  'user-1790969097053', 'user-1790970896943', 'user-1791032571784'
]);

function isFakeUser(u: any): boolean {
  if (!u) return true;
  if (DEFAULT_SUPERVISOR_USERS.some((su) => su.id === u.id || su.username.toLowerCase() === String(u.username || '').toLowerCase())) {
    return false;
  }
  const uname = String(u.username || '').toLowerCase().trim();
  if (KNOWN_FAKE_USERNAMES.has(uname)) return true;
  if (KNOWN_FAKE_USER_IDS.has(String(u.id || ''))) return true;
  if (uname.includes('test') || uname.includes('mock') || uname.startsWith('fake')) return true;
  if (u.fullName && ['Test User', 'بثثب0987', 'yututut', 'مستخدم التحقق', 'انس', 'محمد', 'خالد', 'عبد اللطيف', 'المستعصم بالله', 'عطيه', 'انس عبدالعزيز', 'افنان', 'خالد السيد', 'غازي السلامين', 'انس عبده'].includes(String(u.fullName).trim())) {
    return true;
  }
  if (u.id && (u.id.startsWith('user-1788') || u.id.startsWith('user-1789') || u.id.startsWith('user-1790') || u.id.startsWith('user-1791'))) {
    return true;
  }
  return false;
}

const FAKE_PROFESSIONAL_NAMES = new Set([
  'ناغهغ', 'kfeefeie', 'iiiii', 'شركة فوكس', 'تالتلت', 'غعغغغ',
  'مكتب الاختبار والتجربة للتدقيق', 'احمد', 'oiwei', 'أ. سامي إبراهيم العلي',
  'مكتب تدقيق جديد قيد المراجعة', 'مكتب القدس للاستشارات الضريبية',
  'مكتب النور للتدقيق والمحاسبة القانونية', 'مكتب القدس الدولي للمحاسبة والتدقيق'
]);

function isFakeProfessional(p: any): boolean {
  if (!p) return true;
  const name = String(p.name || '').trim();
  if (FAKE_PROFESSIONAL_NAMES.has(name)) return true;
  if (p.bio && (p.bio.includes('تجربة') || p.bio.includes('اختبار'))) return true;
  if (p.id && (p.id.startsWith('prof-1790') || p.id.startsWith('prof-firm-') || p.id.startsWith('prof-auditor-') || p.id.startsWith('prof-accountant-'))) return true;
  return false;
}

const FAKE_SUPERVISOR_NAMES = new Set(['o8eyuf8efyu', 'oituo', 'محمد']);
function isFakeSupervisor(s: any): boolean {
  if (!s) return true;
  const name = String(s.name || '').trim();
  if (FAKE_SUPERVISOR_NAMES.has(name)) return true;
  if (s.title === 'الحي جاني' || s.title === 'euhfoiuew' || s.title === 'eiuro') return true;
  if (s.id && s.id.startsWith('sup-1790')) return true;
  return false;
}

function stripFakeLocalData() {
  db.users = (db.users || []).filter((u) => !isFakeUser(u));
  db.supervisors = (db.supervisors || []).filter((s) => !isFakeSupervisor(s));
  db.relatedSites = (db.relatedSites || []).filter(
    (s) => s && s.id !== 'site-1790978648970-0e3w' && s.title !== 'rgr'
  );
  db.subscriptionPlans = (db.subscriptionPlans || []).filter(
    (p) => p && p.id !== 'plan-1790971519128-uybr' && p.name !== 'الاحتراف'
  );
  db.professionals = (db.professionals || []).filter((p) => !isFakeProfessional(p));
}

function buildBrandingPayload(settings: DBSettings | undefined = db.settings) {
  const s = settings || ({} as DBSettings);
  return {
    systemName: s.systemName || DEFAULT_BRANDING.systemName,
    systemSubtitle: s.systemSubtitle !== undefined ? s.systemSubtitle : DEFAULT_BRANDING.systemSubtitle,
    systemBadge: s.systemBadge !== undefined ? s.systemBadge : DEFAULT_BRANDING.systemBadge,
    logoType: s.logoType || DEFAULT_BRANDING.logoType,
    logoPreset: s.logoPreset || DEFAULT_BRANDING.logoPreset,
    logoUrl: s.logoUrl || '',
    logoAccentColor: s.logoAccentColor || DEFAULT_BRANDING.logoAccentColor,

    chatbotLogoUrl: s.chatbotLogoUrl !== undefined ? s.chatbotLogoUrl : DEFAULT_BRANDING.chatbotLogoUrl,
    chatbotLogoType: s.chatbotLogoType || DEFAULT_BRANDING.chatbotLogoType,
    chatbotName: s.chatbotName || DEFAULT_BRANDING.chatbotName,
    chatbotBadge: s.chatbotBadge || DEFAULT_BRANDING.chatbotBadge,
    showChatbotLogoInHero: s.showChatbotLogoInHero !== false,
    chatbotLogoShape: s.chatbotLogoShape || DEFAULT_BRANDING.chatbotLogoShape,
    chatbotLogoWidth: s.chatbotLogoWidth || DEFAULT_BRANDING.chatbotLogoWidth,
    chatbotLogoBgStyle: s.chatbotLogoBgStyle || DEFAULT_BRANDING.chatbotLogoBgStyle,
    chatbotLogoPadding: s.chatbotLogoPadding || DEFAULT_BRANDING.chatbotLogoPadding,

    founderLabel: s.founderLabel || DEFAULT_FOUNDER.founderLabel,
    founderName: s.founderName || DEFAULT_FOUNDER.founderName,
    founderTitle: s.founderTitle || DEFAULT_FOUNDER.founderTitle,
    founderBio: s.founderBio || DEFAULT_FOUNDER.founderBio,
    founderPhotoUrl: s.founderPhotoUrl || DEFAULT_FOUNDER.founderPhotoUrl,
    founderQuote: s.founderQuote || DEFAULT_FOUNDER.founderQuote,
    siteOverview: s.siteOverview || DEFAULT_FOUNDER.siteOverview,

    authPortalHeaderTop: s.authPortalHeaderTop,
    authPortalHeaderBottom: s.authPortalHeaderBottom,
    authPortalTitle: s.authPortalTitle,
    authPortalSubtitle: s.authPortalSubtitle,
    authPortalDescription: s.authPortalDescription,
    authPortalFeature1: s.authPortalFeature1,
    authPortalFeature2: s.authPortalFeature2,
    authPortalFeature3: s.authPortalFeature3,

    plansSectionBadge: s.plansSectionBadge || DEFAULT_BRANDING.plansSectionBadge,
    plansSectionTitle: s.plansSectionTitle || DEFAULT_BRANDING.plansSectionTitle,
    plansSectionSubtitle: s.plansSectionSubtitle || DEFAULT_BRANDING.plansSectionSubtitle,
    showPlansSectionInLanding: s.showPlansSectionInLanding !== undefined ? s.showPlansSectionInLanding : (DEFAULT_BRANDING.showPlansSectionInLanding !== false),

    footerText: s.footerText || DEFAULT_BRANDING.footerText,
    footerSubtext: s.footerSubtext !== undefined ? s.footerSubtext : DEFAULT_BRANDING.footerSubtext,
    footerCopyright: s.footerCopyright !== undefined ? s.footerCopyright : DEFAULT_BRANDING.footerCopyright,
    footerShowScaleIcon: s.footerShowScaleIcon !== undefined ? s.footerShowScaleIcon : DEFAULT_BRANDING.footerShowScaleIcon,

    supervisorsHeaderTitle: s.supervisorsHeaderTitle,
    supervisorsHeaderSubtitle: s.supervisorsHeaderSubtitle,
    supervisorsHeaderBadge: s.supervisorsHeaderBadge,
    professionalsHeaderTitle: s.professionalsHeaderTitle,
    professionalsHeaderSubtitle: s.professionalsHeaderSubtitle,
    professionalsHeaderBadge: s.professionalsHeaderBadge,
    relatedSitesHeaderTitle: s.relatedSitesHeaderTitle,
    relatedSitesHeaderSubtitle: s.relatedSitesHeaderSubtitle,
    relatedSitesHeaderExplanation: s.relatedSitesHeaderExplanation,
    relatedSitesHeaderBadge: s.relatedSitesHeaderBadge,
    partnersHeaderTitle: s.partnersHeaderTitle,
    partnersHeaderSubtitle: s.partnersHeaderSubtitle,
    partnersHeaderBadge: s.partnersHeaderBadge,
    plansHeaderTitle: s.plansHeaderTitle,
    plansHeaderSubtitle: s.plansHeaderSubtitle,
    plansHeaderBadge: s.plansHeaderBadge,
    aboutHeaderTitle: s.aboutHeaderTitle,
    aboutHeaderSubtitle: s.aboutHeaderSubtitle,
    aboutHeaderBadge: s.aboutHeaderBadge,
    portalHeaderTitle: s.portalHeaderTitle,
    portalHeaderSubtitle: s.portalHeaderSubtitle,
    mailHeaderTitle: s.mailHeaderTitle,
    mailHeaderSubtitle: s.mailHeaderSubtitle,
    adminEmail: s.adminEmail,
    adminName: s.adminName,
    updatedAt: s.updatedAt,
  };
}

function hydrateSectionHeadersFromSettings() {
  if (!db.settings) return;
  if (db.settings.supervisorsHeaderTitle || db.settings.supervisorsHeaderSubtitle || db.settings.supervisorsHeaderBadge) {
    (db as any).supervisorsHeader = {
      ...((db as any).supervisorsHeader || {}),
      ...(db.settings.supervisorsHeaderTitle !== undefined ? { title: db.settings.supervisorsHeaderTitle } : {}),
      ...(db.settings.supervisorsHeaderSubtitle !== undefined ? { subtitle: db.settings.supervisorsHeaderSubtitle } : {}),
      ...(db.settings.supervisorsHeaderBadge !== undefined ? { badge: db.settings.supervisorsHeaderBadge } : {}),
    };
  }
  if (db.settings.professionalsHeaderTitle || db.settings.professionalsHeaderSubtitle || db.settings.professionalsHeaderBadge) {
    (db as any).professionalsHeader = {
      ...((db as any).professionalsHeader || {}),
      ...(db.settings.professionalsHeaderTitle !== undefined ? { title: db.settings.professionalsHeaderTitle } : {}),
      ...(db.settings.professionalsHeaderSubtitle !== undefined ? { subtitle: db.settings.professionalsHeaderSubtitle } : {}),
      ...(db.settings.professionalsHeaderBadge !== undefined ? { badge: db.settings.professionalsHeaderBadge } : {}),
    };
  }
  if (db.settings.relatedSitesHeaderTitle || db.settings.relatedSitesHeaderSubtitle || db.settings.relatedSitesHeaderExplanation || db.settings.relatedSitesHeaderBadge) {
    (db as any).relatedSitesHeader = {
      ...((db as any).relatedSitesHeader || {}),
      ...(db.settings.relatedSitesHeaderTitle !== undefined ? { title: db.settings.relatedSitesHeaderTitle } : {}),
      ...(db.settings.relatedSitesHeaderSubtitle !== undefined ? { subtitle: db.settings.relatedSitesHeaderSubtitle } : {}),
      ...(db.settings.relatedSitesHeaderExplanation !== undefined ? { explanationText: db.settings.relatedSitesHeaderExplanation } : {}),
      ...(db.settings.relatedSitesHeaderBadge !== undefined ? { badge: db.settings.relatedSitesHeaderBadge } : {}),
    };
  }
  if (db.settings.partnersHeaderTitle || db.settings.partnersHeaderSubtitle || db.settings.partnersHeaderBadge) {
    (db as any).partnersHeader = {
      ...((db as any).partnersHeader || {}),
      ...(db.settings.partnersHeaderTitle !== undefined ? { title: db.settings.partnersHeaderTitle } : {}),
      ...(db.settings.partnersHeaderSubtitle !== undefined ? { subtitle: db.settings.partnersHeaderSubtitle } : {}),
      ...(db.settings.partnersHeaderBadge !== undefined ? { badge: db.settings.partnersHeaderBadge } : {}),
    };
  }
  if (db.settings.plansHeaderTitle || db.settings.plansHeaderSubtitle || db.settings.plansHeaderBadge) {
    (db as any).plansHeader = {
      ...((db as any).plansHeader || {}),
      ...(db.settings.plansHeaderTitle !== undefined ? { title: db.settings.plansHeaderTitle } : {}),
      ...(db.settings.plansHeaderSubtitle !== undefined ? { subtitle: db.settings.plansHeaderSubtitle } : {}),
      ...(db.settings.plansHeaderBadge !== undefined ? { badge: db.settings.plansHeaderBadge } : {}),
    };
  }
  if (db.settings.aboutHeaderTitle || db.settings.aboutHeaderSubtitle || db.settings.aboutHeaderBadge) {
    (db as any).aboutHeader = {
      ...((db as any).aboutHeader || {}),
      ...(db.settings.aboutHeaderTitle !== undefined ? { title: db.settings.aboutHeaderTitle } : {}),
      ...(db.settings.aboutHeaderSubtitle !== undefined ? { subtitle: db.settings.aboutHeaderSubtitle } : {}),
      ...(db.settings.aboutHeaderBadge !== undefined ? { badge: db.settings.aboutHeaderBadge } : {}),
    };
  }
  if (db.settings.portalHeaderTitle || db.settings.portalHeaderSubtitle) {
    (db as any).portalHeader = {
      ...((db as any).portalHeader || {}),
      ...(db.settings.portalHeaderTitle !== undefined ? { title: db.settings.portalHeaderTitle } : {}),
      ...(db.settings.portalHeaderSubtitle !== undefined ? { subtitle: db.settings.portalHeaderSubtitle } : {}),
    };
  }
  if (db.settings.mailHeaderTitle || db.settings.mailHeaderSubtitle) {
    (db as any).mailHeader = {
      ...((db as any).mailHeader || {}),
      ...(db.settings.mailHeaderTitle !== undefined ? { title: db.settings.mailHeaderTitle } : {}),
      ...(db.settings.mailHeaderSubtitle !== undefined ? { subtitle: db.settings.mailHeaderSubtitle } : {}),
    };
  }
  if (db.settings.adminEmail) (db as any).adminEmail = db.settings.adminEmail;
  if (db.settings.adminName) (db as any).adminName = db.settings.adminName;
}

function hasCustomBrandingFields(s: Partial<DBSettings> | null | undefined): boolean {
  if (!s) return false;
  return Boolean(
    (s.systemName && s.systemName !== DEFAULT_BRANDING.systemName) ||
    (s.logoType === 'upload' && s.logoUrl) ||
    (s.logoType === 'url' && s.logoUrl) ||
    (s.chatbotLogoType === 'upload' && s.chatbotLogoUrl) ||
    (s.chatbotLogoType === 'url' && s.chatbotLogoUrl) ||
    (s.founderLabel && s.founderLabel !== DEFAULT_FOUNDER.founderLabel) ||
    (s.founderName && s.founderName !== DEFAULT_FOUNDER.founderName) ||
    (s.founderTitle && s.founderTitle !== DEFAULT_FOUNDER.founderTitle) ||
    (s.founderBio && s.founderBio !== DEFAULT_FOUNDER.founderBio)
  );
}

stripFakeLocalData();
hydrateSectionHeadersFromSettings();


function saveDB(collectionName: string = 'all') {
  if (!process.env.VERCEL) {
    try {
      fs.writeFileSync(DB_FILE, JSON.stringify(db, null, 2), 'utf-8');
    } catch (err) {
      // Gracefully ignore write errors on read-only environments
    }
  }
  broadcastSync(collectionName);
}

/**
 * Checks and updates trial expiration and freeze status for a user.
 * If trial has expired and user is not subscribed, account is automatically frozen.
 */
function checkAndUpdateUserTrialStatus(user: StoredUser, persist = true): {
  isFrozen: boolean;
  subscriptionStatus: 'trial' | 'active' | 'frozen';
  remainingDays: number;
  remainingHours: number;
  trialEndsAt?: string;
  message: string;
} {
  // Admin accounts are never restricted
  if (user.role === 'admin') {
    return {
      isFrozen: false,
      subscriptionStatus: 'active',
      remainingDays: 999,
      remainingHours: 999,
      message: 'حساب مسؤول النظام',
    };
  }

  // Pending and rejected accounts keep their state
  if (user.status === 'pending' || user.status === 'rejected') {
    return {
      isFrozen: false,
      subscriptionStatus: user.subscriptionStatus || 'trial',
      remainingDays: 0,
      remainingHours: 0,
      trialEndsAt: user.trialEndsAt,
      message: user.status === 'pending' ? 'الحساب قيد المراجعة الإدارية' : 'الحساب مرفوض',
    };
  }

  // Actively subscribed user
  if (user.isSubscribed) {
    user.subscriptionStatus = 'active';
    user.status = 'approved';
    return {
      isFrozen: false,
      subscriptionStatus: 'active',
      remainingDays: 999,
      remainingHours: 999,
      message: 'اشتراك معتمد ونشط',
    };
  }

  // If already explicitly marked as frozen
  if (user.status === 'frozen' || user.subscriptionStatus === 'frozen') {
    return {
      isFrozen: true,
      subscriptionStatus: 'frozen',
      remainingDays: 0,
      remainingHours: 0,
      trialEndsAt: user.trialEndsAt,
      message: user.freezeReason || 'الحساب مجمد لانتهاء الفترة التجريبية المحددة دون اشتراك',
    };
  }

  // Ensure user has a valid trialEndsAt
  const defaultDays = db.settings?.defaultTrialDays || 7;
  if (!user.trialEndsAt) {
    const createdTime = user.createdAt ? new Date(user.createdAt).getTime() : Date.now();
    const trialDays = typeof user.trialDays === 'number' && user.trialDays > 0 ? user.trialDays : defaultDays;
    user.trialDays = trialDays;
    user.trialStartedAt = user.createdAt || new Date().toISOString();
    user.trialEndsAt = new Date(createdTime + trialDays * 24 * 60 * 60 * 1000).toISOString();
  }

  const now = Date.now();
  const trialEndTime = new Date(user.trialEndsAt).getTime();

  if (now >= trialEndTime) {
    // Trial expired! Freeze account automatically
    user.status = 'frozen';
    user.subscriptionStatus = 'frozen';
    user.frozenAt = user.frozenAt || new Date().toISOString();
    user.freezeReason = 'انتهت الفترة التجريبية المحددة للحساب دون تفعيل الاشتراك';

    if (persist) {
      saveDB();
      updateUserInFirestore(user.id, {
        status: 'frozen',
        subscriptionStatus: 'frozen',
        frozenAt: user.frozenAt,
        freezeReason: user.freezeReason,
      }).catch((e) => console.error(`Failed to sync auto-freeze to Firestore for ${user.id}:`, e));
    }

    return {
      isFrozen: true,
      subscriptionStatus: 'frozen',
      remainingDays: 0,
      remainingHours: 0,
      trialEndsAt: user.trialEndsAt,
      message: 'انتهت الفترة التجريبية لحسابك. تم تجميد الحساب لحين الاشتراك.',
    };
  }

  // Active trial calculation
  const diffMs = trialEndTime - now;
  const remainingDays = Math.floor(diffMs / (24 * 60 * 60 * 1000));
  const remainingHours = Math.floor((diffMs % (24 * 60 * 60 * 1000)) / (60 * 60 * 1000));

  user.subscriptionStatus = 'trial';
  user.status = 'approved';
  user.remainingTrialDays = remainingDays;
  user.remainingTrialHours = remainingHours;

  return {
    isFrozen: false,
    subscriptionStatus: 'trial',
    remainingDays,
    remainingHours,
    trialEndsAt: user.trialEndsAt,
    message: `فترة تجريبية سارية: متبقي ${remainingDays} يوم و ${remainingHours} ساعة`,
  };
}

/**
 * Returns full user object for admin view with credentials and real-time trial calculation
 */
function toAdminUser(user: StoredUser) {
  const trialInfo = checkAndUpdateUserTrialStatus(user, false);
  return {
    ...user,
    status: user.status,
    subscriptionStatus: trialInfo.subscriptionStatus,
    remainingTrialDays: trialInfo.remainingDays,
    remainingTrialHours: trialInfo.remainingHours,
    isFrozen: trialInfo.isFrozen,
    trialEndsAt: user.trialEndsAt,
    isSubscribed: Boolean(user.isSubscribed),
  };
}

/**
 * Returns user object stripped of sensitive fields with real-time trial calculation
 */
function toSafeUser(user: StoredUser) {
  const trialInfo = checkAndUpdateUserTrialStatus(user, false);
  const { password, recoveryCode, ...rest } = user;
  return {
    ...rest,
    status: user.status,
    subscriptionStatus: trialInfo.subscriptionStatus,
    remainingTrialDays: trialInfo.remainingDays,
    remainingTrialHours: trialInfo.remainingHours,
    isFrozen: trialInfo.isFrozen,
    trialEndsAt: user.trialEndsAt,
    isSubscribed: Boolean(user.isSubscribed),
  };
}

async function syncWithFirestore() {
  try {
    if (isQuotaExceeded()) {
      console.log('ℹ️ Firestore quota limit exceeded. Using cached local database storage.');
      return;
    }
    console.log('🔄 Initializing Cloud Firestore sync in background...');
    initFirestore();
    if (!db.categories || db.categories.length === 0) {
      db.categories = [...DEFAULT_CATEGORIES];
    }
    if (!db.supervisors || db.supervisors.length === 0) {
      db.supervisors = [...DEFAULT_SUPERVISORS];
    }
    if (!db.relatedSites || db.relatedSites.length === 0) {
      db.relatedSites = [...DEFAULT_RELATED_SITES];
    }
    if (!db.partners || db.partners.length === 0) {
      db.partners = [...DEFAULT_PARTNERS];
    }

    // Seed default records if Cloud Firestore is freshly initialized
    await seedFirestoreIfEmpty(
      db.users || [],
      db.laws || [],
      db.categories || DEFAULT_CATEGORIES,
      db.supervisors || DEFAULT_SUPERVISORS,
      db.relatedSites || DEFAULT_RELATED_SITES,
      db.partners || DEFAULT_PARTNERS
    ).catch((e) => console.warn('Seeding notice:', e));

    // Attempt critical settings, admin credentials & users fetch first
    const [cloudSettings, cloudUsers, cloudAdminCreds] = await Promise.all([
      fetchSettingsFromFirestore().catch(() => null),
      fetchUsersFromFirestore().catch(() => null),
      fetchAdminCredentialsFromFirestore().catch(() => null),
    ]);

    let changed = false;

    if (cloudAdminCreds && cloudAdminCreds.passwordHash && cloudAdminCreds.salt) {
      if (
        !db.adminCredentials ||
        !db.adminCredentials.updatedAt ||
        new Date(cloudAdminCreds.updatedAt).getTime() >= new Date(db.adminCredentials.updatedAt).getTime()
      ) {
        db.adminCredentials = cloudAdminCreds;
        changed = true;
      }
    } else if (db.adminCredentials && db.adminCredentials.passwordHash && db.adminCredentials.salt) {
      saveAdminCredentialsToFirestore(db.adminCredentials).catch(() => {});
    }

    if (cloudSettings) {
      const localTs = db.settings?.updatedAt ? new Date(db.settings.updatedAt).getTime() : 0;
      const cloudTs = cloudSettings.updatedAt ? new Date(cloudSettings.updatedAt).getTime() : 0;
      const cloudHasBranding = Boolean(
        cloudSettings.systemName || cloudSettings.logoUrl || cloudSettings.chatbotLogoUrl || cloudSettings.founderName
      );
      const localHasCustom = hasCustomBrandingFields(db.settings);

      if ((!cloudHasBranding && localHasCustom) || (localTs > 0 && localTs > cloudTs)) {
        // Local db.json holds newer or custom branding that Cloud Firestore hasn't received yet
        const mergedToCloud = {
          ...DEFAULT_BRANDING,
          ...cloudSettings,
          ...(db.settings || {}),
          defaultTrialDays: typeof cloudSettings.defaultTrialDays === 'number' && !db.settings?.defaultTrialDays
            ? cloudSettings.defaultTrialDays
            : (db.settings?.defaultTrialDays || cloudSettings.defaultTrialDays || 7),
          updatedAt: db.settings?.updatedAt || new Date().toISOString(),
        };
        db.settings = mergedToCloud;
        hydrateSectionHeadersFromSettings();
        saveSettingsToFirestore(mergedToCloud).catch((e) =>
          console.warn('Backfill settings to Firestore notice:', e)
        );
        changed = true;
      } else {
        // Merge ALL fields from Cloud Firestore without dropping custom shape/header/auth/footer properties
        db.settings = {
          ...DEFAULT_BRANDING,
          ...(db.settings || {}),
          ...cloudSettings,
          autoApproveNewUsers: cloudSettings.autoApproveNewUsers !== undefined
            ? cloudSettings.autoApproveNewUsers !== false
            : db.settings?.autoApproveNewUsers !== false,
          defaultTrialDays: typeof cloudSettings.defaultTrialDays === 'number'
            ? cloudSettings.defaultTrialDays
            : (db.settings?.defaultTrialDays || 7),
          trialPolicyEnabled: cloudSettings.trialPolicyEnabled !== undefined
            ? cloudSettings.trialPolicyEnabled !== false
            : db.settings?.trialPolicyEnabled !== false,
        };
        hydrateSectionHeadersFromSettings();
        changed = true;
      }
      console.log(`✅ Synchronized settings with Cloud Firestore.`);
    } else if (db.settings && hasCustomBrandingFields(db.settings)) {
      db.settings.updatedAt = db.settings.updatedAt || new Date().toISOString();
      saveSettingsToFirestore(db.settings as any).catch((e) =>
        console.warn('Initial push settings to Firestore notice:', e)
      );
    }

    if (cloudUsers && Array.isArray(cloudUsers)) {
      const validUsers = cloudUsers.filter((u) => !isFakeUser(u));
      db.users = validUsers;
      changed = true;
      console.log(`✅ Loaded ${db.users.length} valid users from Cloud Firestore.`);
    }

    // Run trial expiration checks on all users
    for (const u of db.users) {
      checkAndUpdateUserTrialStatus(u, false);
    }

    // If quota hasn't been exceeded, sync remaining collections
    if (!isQuotaExceeded()) {
      const [cloudAbout, cloudContact, cloudCategories, cloudSupervisors, cloudRelatedSites, cloudPartners, cloudPlans, cloudVideos, cloudLaws, cloudLawRequests, cloudProfessionals, cloudProfTypes, cloudProfServices] = await Promise.all([
        fetchPlatformAboutFromFirestore().catch(() => null),
        fetchContactInfoFromFirestore().catch(() => null),
        fetchCategoriesFromFirestore().catch(() => null),
        fetchSupervisorsFromFirestore().catch(() => null),
        fetchRelatedSitesFromFirestore().catch(() => null),
        fetchPartnersFromFirestore().catch(() => null),
        fetchSubscriptionPlansFromFirestore().catch(() => null),
        fetchVideosFromFirestore().catch(() => null),
        fetchLawsFromFirestore().catch(() => null),
        fetchLawRequestsFromFirestore().catch(() => null),
        fetchProfessionalsFromFirestore().catch(() => null),
        fetchProfessionalTypesFromFirestore().catch(() => null),
        fetchProfessionalServicesFromFirestore().catch(() => null),
      ]);

      if (cloudContact) {
        const localTs = db.contactInfo?.updatedAt ? new Date(db.contactInfo.updatedAt).getTime() : 0;
        const cloudTs = cloudContact.updatedAt ? new Date(cloudContact.updatedAt).getTime() : 0;
        if (localTs > cloudTs && db.contactInfo?.email) {
          saveContactInfoToFirestore(db.contactInfo).catch(() => {});
        } else {
          db.contactInfo = cloudContact;
          changed = true;
        }
      } else if (db.contactInfo && db.contactInfo.email) {
        saveContactInfoToFirestore(db.contactInfo).catch(() => {});
      }

      if (cloudAbout) {
        const localTs = db.platformAbout?.updatedAt ? new Date(db.platformAbout.updatedAt).getTime() : 0;
        const cloudTs = cloudAbout.updatedAt ? new Date(cloudAbout.updatedAt).getTime() : 0;
        if (localTs > cloudTs && db.platformAbout?.overviewContent) {
          savePlatformAboutToFirestore(db.platformAbout).catch(() => {});
        } else {
          db.platformAbout = cloudAbout;
          changed = true;
        }
      } else if (db.platformAbout && db.platformAbout.overviewContent) {
        savePlatformAboutToFirestore(db.platformAbout).catch(() => {});
      }

      if (cloudVideos && Array.isArray(cloudVideos)) {
        db.videos = cloudVideos;
        changed = true;
      }
      if (cloudLaws && Array.isArray(cloudLaws)) {
        db.laws = cloudLaws.filter((l) => !db.deletedLawIds?.includes(l.id) && !db.deletedLawIds?.includes(l.title));
        changed = true;
      }
      if (cloudCategories && cloudCategories.length > 0) {
        db.categories = cloudCategories;
        changed = true;
      }
      if (cloudSupervisors && Array.isArray(cloudSupervisors)) {
        db.supervisors = cloudSupervisors.filter((s) => !isFakeSupervisor(s));
        changed = true;
      }
      if (cloudRelatedSites && Array.isArray(cloudRelatedSites)) {
        db.relatedSites = cloudRelatedSites.filter((s) => s && s.id !== 'site-1790978648970-0e3w' && s.title !== 'rgr');
        changed = true;
      }
      if (cloudPartners && Array.isArray(cloudPartners)) {
        db.partners = cloudPartners;
        changed = true;
      }
      if (cloudPlans && Array.isArray(cloudPlans)) {
        db.subscriptionPlans = cloudPlans.filter((p) => p && p.id !== 'plan-1790971519128-uybr' && p.name !== 'الاحتراف');
        changed = true;
      }
      if (cloudProfessionals && Array.isArray(cloudProfessionals)) {
        db.professionals = cloudProfessionals.filter((p) => !isFakeProfessional(p));
        changed = true;
      }
      if (cloudProfTypes && Array.isArray(cloudProfTypes) && cloudProfTypes.length > 0) {
        db.professionalTypes = cloudProfTypes;
        changed = true;
      } else if (db.professionalTypes && db.professionalTypes.length > 0) {
        saveProfessionalTypesToFirestore(db.professionalTypes).catch(() => {});
      }
      if (cloudProfServices && Array.isArray(cloudProfServices) && cloudProfServices.length > 0) {
        db.professionalServices = cloudProfServices;
        changed = true;
      } else if (db.professionalServices && db.professionalServices.length > 0) {
        saveProfessionalServicesToFirestore(db.professionalServices).catch(() => {});
      }
      if (cloudLawRequests && cloudLawRequests.length > 0) {
        cloudLawRequests.forEach((r) => {
          deleteLawRequestFromFirestore(r.id).catch(() => {});
        });
        db.lawRequests = [];
        changed = true;
      }
    }

    lastSettingsRefreshAt = Date.now();
    lastCollectionsRefreshAt = Date.now();
    if (changed) {
      saveDB();
    }
    console.log('⚡ Cloud Firestore synchronization complete.');
  } catch (err) {
    console.warn('Notice: Cloud Firestore sync gracefully handled:', err);
  }
}

let firestoreInitialized = false;
let firestoreInitPromise: Promise<void> | null = null;
let settingsRefreshPromise: Promise<void> | null = null;

export async function ensureFirestoreReady() {
  if (firestoreInitialized) return;
  if (isQuotaExceeded()) {
    firestoreInitialized = true;
    return;
  }
  if (!firestoreInitPromise) {
    firestoreInitPromise = (async () => {
      try {
        await Promise.race([
          syncWithFirestore(),
          new Promise<void>((r) => setTimeout(r, 6000)),
        ]);
        firestoreInitialized = true;
      } catch (err) {
        console.warn('ensureFirestoreReady handled notice:', err);
        firestoreInitialized = true;
      }
    })();
  }
  return firestoreInitPromise;
}

async function ensureFreshSystemDocs(force = false) {
  await ensureFirestoreReady();
  if (isQuotaExceeded()) return;
  const ttlMs = IS_SERVERLESS ? 10000 : 30000;
  if (!force && Date.now() - lastSettingsRefreshAt < ttlMs) return;
  if (settingsRefreshPromise) return settingsRefreshPromise;

  settingsRefreshPromise = (async () => {
    try {
      const [cloudSettings, cloudAbout, cloudContact] = await Promise.race([
        Promise.all([
          fetchSettingsFromFirestore().catch(() => null),
          fetchPlatformAboutFromFirestore().catch(() => null),
          fetchContactInfoFromFirestore().catch(() => null),
        ]),
        new Promise<[null, null, null]>((resolve) => setTimeout(() => resolve([null, null, null]), 2500)),
      ]);
      if (cloudSettings) {
        const localTs = db.settings?.updatedAt ? new Date(db.settings.updatedAt).getTime() : 0;
        const cloudTs = cloudSettings.updatedAt ? new Date(cloudSettings.updatedAt).getTime() : 0;
        const cloudHasBranding = Boolean(
          cloudSettings.systemName || cloudSettings.logoUrl || cloudSettings.chatbotLogoUrl || cloudSettings.founderName
        );
        if (cloudHasBranding && (cloudTs >= localTs || !hasCustomBrandingFields(db.settings))) {
          db.settings = {
            ...DEFAULT_BRANDING,
            ...(db.settings || {}),
            ...cloudSettings,
          };
          hydrateSectionHeadersFromSettings();
        }
      }
      if (cloudAbout) {
        const localTs = db.platformAbout?.updatedAt ? new Date(db.platformAbout.updatedAt).getTime() : 0;
        const cloudTs = cloudAbout.updatedAt ? new Date(cloudAbout.updatedAt).getTime() : 0;
        if (cloudTs >= localTs) {
          db.platformAbout = cloudAbout;
        }
      }
      if (cloudContact) {
        const localTs = db.contactInfo?.updatedAt ? new Date(db.contactInfo.updatedAt).getTime() : 0;
        const cloudTs = cloudContact.updatedAt ? new Date(cloudContact.updatedAt).getTime() : 0;
        if (cloudTs >= localTs) {
          db.contactInfo = cloudContact;
        }
      }
      lastSettingsRefreshAt = Date.now();
    } catch {} finally {
      settingsRefreshPromise = null;
    }
  })();
  return settingsRefreshPromise;
}

// Ensure database is initialized before API routes (waits up to 6s on cold boot so initial Vercel requests never return defaults)
app.use('/api', async (req, res, next) => {
  try {
    if (req.path === '/health' || req.path === '/sync' || req.path === '/sync/version') {
      return next();
    }
    if (!firestoreInitialized && !isQuotaExceeded()) {
      await ensureFirestoreReady();
    }
  } catch (err) {
    // Graceful continuation
  }
  next();
});

// Background synchronization heartbeat every 15 seconds to keep database in continuous real-time sync
if (!process.env.VERCEL && !process.env.AWS_LAMBDA_FUNCTION_NAME) {
  setInterval(async () => {
    try {
      if (!isQuotaExceeded()) {
        await syncWithFirestore();
      }
    } catch (e) {
      // Quiet background pulse
    }
  }, 15000);
}

// Full Two-way Cloud Sync Endpoint
app.post('/api/admin/sync-all', async (req, res, next) => {
  try {
    await syncWithFirestore();
    
    // Broadcast all collections updated to active SSE stream clients
    ['users', 'laws', 'categories', 'system_settings', 'supervisors', 'related_sites', 'partners', 'subscription_plans', 'law_requests', 'platform_about', 'contact_info', 'all'].forEach((col) => {
      syncClients.forEach((client) => {
        try {
          if (!client.writableEnded && client.socket && !client.socket.destroyed) {
            client.write(`data: ${JSON.stringify({ type: 'update', collection: col })}\n\n`);
          }
        } catch {}
      });
    });

    res.json({
      success: true,
      message: 'تمت المزامنة الشاملة لجميع السجلات والبيانات مع السحابة بنجاح',
      stats: {
        usersCount: db.users?.length || 0,
        lawsCount: db.laws?.length || 0,
        categoriesCount: db.categories?.length || 0,
        supervisorsCount: db.supervisors?.length || 0,
        partnersCount: db.partners?.length || 0,
      videosCount: db.videos?.length || 0,
        relatedSitesCount: db.relatedSites?.length || 0,
        plansCount: db.subscriptionPlans?.length || 0,
        lawRequestsCount: db.lawRequests?.length || 0,
      },
    });
  } catch (err: any) {
    next(err);
  }
});

// Default Admin credentials (overridden once changed via Admin Settings)
const ADMIN_CREDENTIALS = {
  username: 'admin',
  password: process.env.ADMIN_PASSWORD || 'admin123',
};

let lastAdminCredsSyncAt = 0;

async function getActiveAdminCredentials(forceFresh = false): Promise<StoredAdminCredentials | null> {
  const now = Date.now();
  const shouldRefreshCloud = forceFresh || now - lastAdminCredsSyncAt > 10_000;

  if (!shouldRefreshCloud && db.adminCredentials && db.adminCredentials.passwordHash && db.adminCredentials.salt) {
    return db.adminCredentials;
  }

  if (!db.adminCredentials || !db.adminCredentials.passwordHash || !db.adminCredentials.salt) {
    try {
      const diskPath = path.join(process.cwd(), 'data', 'db.json');
      if (fs.existsSync(diskPath)) {
        const diskData = JSON.parse(fs.readFileSync(diskPath, 'utf-8'));
        if (diskData?.adminCredentials?.passwordHash && diskData?.adminCredentials?.salt) {
          db.adminCredentials = diskData.adminCredentials;
        }
      }
    } catch (diskErr) {
      console.warn('Disk admin credentials check notice:', diskErr);
    }
  }

  if (shouldRefreshCloud && !isQuotaExceeded()) {
    try {
      const cloudCreds = await Promise.race([
        fetchAdminCredentialsFromFirestore(),
        new Promise<null>((resolve) => setTimeout(() => resolve(null), 3500)),
      ]);
      lastAdminCredsSyncAt = Date.now();
      if (cloudCreds && cloudCreds.passwordHash && cloudCreds.salt) {
        const cloudTs = cloudCreds.updatedAt ? new Date(cloudCreds.updatedAt).getTime() : 0;
        const localTs = db.adminCredentials?.updatedAt ? new Date(db.adminCredentials.updatedAt).getTime() : 0;
        if (!db.adminCredentials || !db.adminCredentials.passwordHash || cloudTs >= localTs) {
          db.adminCredentials = cloudCreds;
          saveDB('system_settings');
        }
      }
    } catch (fsErr) {
      console.warn('Firestore admin credentials check notice:', fsErr);
    }
  }

  if (db.adminCredentials && db.adminCredentials.passwordHash && db.adminCredentials.salt) {
    return db.adminCredentials;
  }

  return null;
}

async function getEffectiveAdminUsername(forceFresh = false): Promise<string> {
  const activeCreds = await getActiveAdminCredentials(forceFresh);
  return (activeCreds?.username || ADMIN_CREDENTIALS.username).trim();
}

async function verifyMainAdminPassword(
  candidatePassword: string,
  preloadedCreds?: StoredAdminCredentials | null
): Promise<boolean> {
  const activeCreds = preloadedCreds !== undefined ? preloadedCreds : await getActiveAdminCredentials(true);
  return verifyAdminPassword(candidatePassword, activeCreds, ADMIN_CREDENTIALS.password);
}

// Initialize Gemini Client
let geminiClient: GoogleGenAI | null = null;
function getGemini(): GoogleGenAI {
  if (!geminiClient) {
    // Find the key even if there are spaces or case differences
    const envKey = Object.keys(process.env).find(k => k.trim().toUpperCase() === 'GEMINI_API_KEY');
    const apiKey = envKey ? process.env[envKey]?.trim() : undefined;
    
    if (!apiKey) {
      const allKeys = Object.keys(process.env).filter(k => k.toUpperCase().includes('GEMINI')).map(k => `"${k}": "${process.env[k]}"`).join(', ');
      throw new Error(`مفتاح GEMINI_API_KEY غير متوفر أو فارغ. (المتغيرات الموجودة حالياً: ${allKeys || 'لا يوجد شيء'}). يرجى التأكد من أنك قمت بعمل Redeploy بعد إضافة المفتاح في Vercel.`);
    }
    geminiClient = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
  }
  return geminiClient;
}

// --- Auth Endpoints ---

// User Registration: New accounts automatically enter "pending" or "approved" state based on settings
app.post('/api/auth/register', async (req, res) => {
  try {
    if (!Array.isArray(db.users)) {
      db.users = [];
    }

    const { username, email, password, fullName, phone, recoveryCode, role } = req.body || {};
    if (!username || !password) {
      return res.status(400).json({ error: 'البريد الإلكتروني وكلمة المرور مطلوبان' });
    }

    const rawInput = String(email || username || '')
      .trim()
      .toLowerCase()
      .replace(/[\u200B-\u200D\uFEFF\u200E\u200F\u202A-\u202E\u00A0]/g, '');

    const hasValidEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(rawInput);
    let trimmedUsername = rawInput;
    let userEmail = '';

    if (hasValidEmail) {
      trimmedUsername = rawInput;
      userEmail = rawInput;
    } else {
      const cleanPrefix = rawInput
        .replace(/^@+/, '')
        .replace(/@.*$/, '')
        .replace(/[^\w\.\-\_]/g, '');

      if (!cleanPrefix || cleanPrefix.length < 2) {
        return res.status(400).json({ error: 'يرجى إدخال بريد إلكتروني صحيح (مثال: user@gmail.com)' });
      }
      trimmedUsername = `${cleanPrefix}@sanadtax.com`;
    }

    const trimmedFullName = fullName ? String(fullName).trim() : '';
    const trimmedPhone = phone ? String(phone).trim() : '';
    const trimmedRecoveryCode = recoveryCode ? String(recoveryCode).trim() : '';

    if (!trimmedFullName) {
      return res.status(400).json({ error: 'يرجى إدخال الاسم الكامل' });
    }

    if (!trimmedPhone) {
      return res.status(400).json({ error: 'يرجى إدخال رقم الجوال' });
    }

    const activeAdminUsername = await getEffectiveAdminUsername();
    if (
      trimmedUsername.toLowerCase() === ADMIN_CREDENTIALS.username.toLowerCase() ||
      trimmedUsername.toLowerCase() === activeAdminUsername.toLowerCase()
    ) {
      return res.status(400).json({ error: 'اسم المستخدم هذا محجوز لإدارة النظام' });
    }

    // Check memory first
    let existingUser = db.users.find(
      (u) => u && isMatchingUser(u, trimmedUsername)
    );

    // If not found in memory, check local disk data/db.json
    if (!existingUser) {
      try {
        const diskPath = path.join(process.cwd(), 'data', 'db.json');
        if (fs.existsSync(diskPath)) {
          const diskData = JSON.parse(fs.readFileSync(diskPath, 'utf-8'));
          if (Array.isArray(diskData?.users)) {
            existingUser = diskData.users.find((u: any) => u && isMatchingUser(u, trimmedUsername));
          }
        }
      } catch (diskErr) {
        console.warn('Disk user lookup notice:', diskErr);
      }
    }

    // Only query Firestore cloud if quota is NOT exceeded
    if (!existingUser && !isQuotaExceeded()) {
      try {
        const cloudUsers = await fetchUsersFromFirestore();
        if (cloudUsers && Array.isArray(cloudUsers)) {
          db.users = cloudUsers;
          existingUser = db.users.find(
            (u) => u && isMatchingUser(u, trimmedUsername)
          );
        }
      } catch (fErr) {
        console.warn('Could not query Firestore cloud during registration check:', fErr);
      }
    }

    if (existingUser) {
      return res.status(400).json({ error: 'اسم المستخدم مستخدم بالفعل، يرجى اختيار اسم آخر' });
    }

    // Check if phone number is already registered
    if (trimmedPhone) {
      const existingPhone = db.users.find((u) => u && isMatchingUser(u, trimmedPhone));
      if (existingPhone) {
        return res.status(400).json({ error: 'رقم الجوال هذا مسجل مسبقاً بحساب آخر' });
      }
    }

    const defaultTrialDays = typeof db.settings?.defaultTrialDays === 'number' ? db.settings.defaultTrialDays : 7;
    const now = new Date();
    const trialStartedAt = now.toISOString();
    const trialEndsAt = new Date(now.getTime() + defaultTrialDays * 24 * 60 * 60 * 1000).toISOString();

    const isAutoApprove = db.settings?.autoApproveNewUsers !== false;
    const newUser: StoredUser = {
      id: 'user-' + Date.now(),
      username: trimmedUsername,
      ...(userEmail ? { email: userEmail } : {}),
      fullName: trimmedFullName,
      phone: trimmedPhone,
      recoveryCode: trimmedRecoveryCode,
      password: String(password),
      role: role === 'supervisor' ? 'supervisor' : 'user',
      status: isAutoApprove ? 'approved' : 'pending',
      createdAt: now.toISOString(),
      ...(isAutoApprove ? { reviewedAt: now.toISOString() } : {}),

      // Trial and Subscription policy
      subscriptionStatus: 'trial',
      trialDays: defaultTrialDays,
      trialStartedAt,
      trialEndsAt,
      isSubscribed: false,
    };

    db.users.push(newUser);
    saveDB();
    try {
      saveUserToFirestore(newUser).catch(e => console.error('Firestore save error:', e));
    } catch (saveErr) {
      console.error('Failed to sync new user to Firestore cloud:', saveErr);
    }

    return res.status(201).json({
      message: isAutoApprove
        ? `تم إنشاء الحساب واعتماده بنجاح! تم منحك فترة تجريبية مجانية لمدة ${defaultTrialDays} أيام لاستخدام مساعد الجمارك والضرائب.`
        : `تم تقديم طلب الحساب بنجاح، وهو قيد المراجعة الإدارية. تم تخصيص فترة تجريبية مدتها ${defaultTrialDays} أيام تبدأ فور الاعتماد.`,
      isAutoApproved: isAutoApprove,
      defaultTrialDays,
      trialEndsAt,
      user: toSafeUser(newUser),
    });
  } catch (err: any) {
    console.error('Registration internal error:', err);
    return res.status(500).json({ error: err?.message || 'حدث خطأ في الخادم أثناء تسجيل الحساب' });
  }
});

// User Login: Checks credentials, approval status, and trial expiration
app.post('/api/auth/login', async (req, res) => {
  try {
    if (!Array.isArray(db.users)) {
      db.users = [];
    }

    const { username, password } = req.body || {};
    if (!username || !password) {
      return res.status(400).json({ error: 'يرجى إدخال اسم المستخدم أو رقم الجوال وكلمة المرور' });
    }

    const rawUsername = String(username || '').trim();
    const rawPassword = String(password || '').trim();

    // 0. Check main admin credentials directly in standard login
    const activeAdminCreds = await getActiveAdminCredentials();
    const activeAdminUsername = (activeAdminCreds?.username || ADMIN_CREDENTIALS.username).trim();
    const activeAdminLower = activeAdminUsername.toLowerCase();
    const strippedLeadingAdmin = rawUsername.toLowerCase().replace(/^[@#]+/, '');
    if (
      rawUsername.toLowerCase() === activeAdminLower ||
      (strippedLeadingAdmin && strippedLeadingAdmin === activeAdminLower)
    ) {
      const isValidAdmin = await verifyMainAdminPassword(rawPassword, activeAdminCreds);
      if (!isValidAdmin) {
        return res.status(401).json({ error: 'بيانات الدخول أو كلمة المرور غير صحيحة' });
      }
      const adminSafeUser = {
        id: 'admin_master',
        username: activeAdminUsername,
        fullName: 'مسؤول النظام العام',
        phone: '',
        role: 'admin',
        status: 'approved',
        createdAt: new Date().toISOString(),
        isPermanentSubscription: true,
      };
      return res.json({
        message: 'تم تسجيل دخول المسؤول بنجاح',
        isAdmin: true,
        user: adminSafeUser,
      });
    }

    // 1. Fast lookup in memory using robust normalization (handles @username, spaces, arabic digits, phone formats)
    let user = db.users.find(
      (u) => u && isMatchingUser(u, rawUsername) && String(u.password).trim() === rawPassword
    );

    // 2. If not found in memory, query local disk data/db.json (safe from Firestore quota exhaustion and serverless memory resets)
    if (!user) {
      try {
        const diskPath = path.join(process.cwd(), 'data', 'db.json');
        if (fs.existsSync(diskPath)) {
          const diskData = JSON.parse(fs.readFileSync(diskPath, 'utf-8'));
          if (Array.isArray(diskData?.users)) {
            const diskUser = diskData.users.find(
              (u: any) => u && isMatchingUser(u, rawUsername) && String(u.password).trim() === rawPassword
            );
            if (diskUser) {
              user = diskUser;
              // Synchronize back into active memory if missing
              if (!db.users.some((u: any) => u.id === diskUser.id)) {
                db.users.push(diskUser);
              }
            }
          }
        }
      } catch (diskErr) {
        console.warn('Disk DB user check notice:', diskErr);
      }
    }

    // 3. If still not found, check Firestore Cloud Database (if quota is available)
    if (!user && !isQuotaExceeded()) {
      try {
        const cloudUsers = await fetchUsersFromFirestore();
        if (cloudUsers && Array.isArray(cloudUsers)) {
          db.users = cloudUsers;
          user = db.users.find(
            (u) => u && isMatchingUser(u, rawUsername) && String(u.password).trim() === rawPassword
          );
        }
      } catch (fErr) {
        console.warn('Firestore fallback check on login:', fErr);
      }
    }

    if (!user) {
      return res.status(401).json({ error: 'بيانات الدخول أو كلمة المرور غير صحيحة' });
    }

    // 1. Check pending status
    if (user.status === 'pending') {
      return res.status(403).json({
        error: 'حسابك قيد المراجعة الإدارية حالياً، ولا يمكنك استخدام البوت إلا بعد موافقة المسؤول.',
        status: 'pending',
        username: user.username,
        fullName: user.fullName,
      });
    }

    // 2. Check rejected status
    if (user.status === 'rejected') {
      return res.status(403).json({
        error: 'تم رفض طلب حسابك من قِبل إدارة النظام. يتعذر تسجيل الدخول.',
        status: 'rejected',
        username: user.username,
        fullName: user.fullName,
      });
    }

    // 3. Real-time trial expiration & freeze check
    const trialCheck = checkAndUpdateUserTrialStatus(user, true);
    if (trialCheck.isFrozen) {
      return res.status(403).json({
        error: 'تم تجميد حسابك لانتهاء الفترة التجريبية المحددة دون اشتراك. يرجى الاشتراك لتفعيل الحساب ومتابعة الاستخدام.',
        status: 'frozen',
        isFrozen: true,
        subscriptionStatus: 'frozen',
        trialEndsAt: user.trialEndsAt,
        username: user.username,
        fullName: user.fullName,
        freezeReason: user.freezeReason || 'انتهاء الفترة التجريبية',
        user: toSafeUser(user),
      });
    }

    return res.json({
      message: 'تم تسجيل الدخول بنجاح',
      user: toSafeUser(user),
    });
  } catch (err: any) {
    console.error('Login internal error:', err);
    return res.status(500).json({ error: err?.message || 'حدث خطأ غير متوقع أثناء تسجيل الدخول' });
  }
});

// Password Reset using recovery code
app.post('/api/auth/reset-password', async (req, res) => {
  try {
    if (!Array.isArray(db.users)) {
      db.users = [];
    }

    const { identifier, recoveryCode, newPassword } = req.body || {};
    if (!identifier || !recoveryCode || !newPassword) {
      return res.status(400).json({
        error: 'يرجى إدخال اسم المستخدم أو رقم الجوال، ورمز استعادة كلمة المرور، وكلمة المرور الجديدة',
      });
    }

    if (String(newPassword).length < 4) {
      return res.status(400).json({ error: 'يجب ألا تقل كلمة المرور الجديدة عن 4 خانات' });
    }

    const rawId = String(identifier || '').trim();
    const trimmedCode = String(recoveryCode || '').trim().toLowerCase();

    // 1. Memory check with normalization
    let user = db.users.find((u) => u && isMatchingUser(u, rawId));

    // 2. Disk check
    if (!user) {
      try {
        const diskPath = path.join(process.cwd(), 'data', 'db.json');
        if (fs.existsSync(diskPath)) {
          const diskData = JSON.parse(fs.readFileSync(diskPath, 'utf-8'));
          if (Array.isArray(diskData?.users)) {
            const diskUser = diskData.users.find((u: any) => u && isMatchingUser(u, rawId));
            if (diskUser) {
              user = diskUser;
              if (!db.users.some((u: any) => u.id === diskUser.id)) {
                db.users.push(diskUser);
              }
            }
          }
        }
      } catch (diskErr) {
        console.warn('Disk DB user check notice on reset:', diskErr);
      }
    }

    // 3. Firestore cloud check
    if (!user && !isQuotaExceeded()) {
      try {
        const cloudUsers = await fetchUsersFromFirestore();
        if (cloudUsers && Array.isArray(cloudUsers)) {
          db.users = cloudUsers;
          user = db.users.find((u) => u && isMatchingUser(u, rawId));
        }
      } catch (fErr) {
        console.warn('Firestore fallback check on reset-password:', fErr);
      }
    }

    if (!user) {
      return res.status(404).json({ error: 'لم يتم العثور على حساب مسجل بهذا الاسم أو رقم الجوال' });
    }

    if (!user.recoveryCode || user.recoveryCode.trim().toLowerCase() !== trimmedCode) {
      return res.status(400).json({ error: 'رمز استعادة كلمة المرور غير صحيح لهذا الحساب' });
    }

    user.password = String(newPassword);
    saveDB();
    try {
      await updateUserInFirestore(user.id, { password: user.password });
    } catch (saveErr) {
      console.warn('Failed to update password in Firestore cloud:', saveErr);
    }

    return res.json({
      message: 'تم تعيين كلمة المرور الجديدة بنجاح! يمكنك الآن تسجيل الدخول بها.',
    });
  } catch (err: any) {
    console.error('Reset password internal error:', err);
    return res.status(500).json({ error: err?.message || 'حدث خطأ في الخادم أثناء إعادة تعيين كلمة المرور' });
  }
});

// In-memory store for active email OTP password reset challenges (mirrored to Firestore)
const passwordResetChallenges = new Map<string, StoredPasswordResetChallenge>();

function normalizeEmailInput(raw: unknown): string {
  return String(raw || '')
    .replace(/[\u200B-\u200D\uFEFF\u200E\u200F\u202A-\u202E\u00A0]/g, '')
    .trim()
    .toLowerCase();
}

function normalizeOtpDigits(raw: unknown): string {
  const arabicDigits = ['٠', '١', '٢', '٣', '٤', '٥', '٦', '٧', '٨', '٩'];
  return String(raw || '')
    .replace(/[٠-٩]/g, (d) => String(arabicDigits.indexOf(d)))
    .replace(/\D/g, '')
    .trim();
}

function hashOtpCode(email: string, salt: string, code: string): string {
  return crypto.scryptSync(code, `sanad-otp:${email}:${salt}`, 32).toString('hex');
}

function hashResetToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

async function findUserByExactEmail(cleanEmail: string): Promise<StoredUser | undefined> {
  if (!Array.isArray(db.users)) {
    db.users = [];
  }

  const matchesEmail = (u: any) => {
    if (!u) return false;
    const uEmail = normalizeEmailInput(u.email);
    const uUsername = normalizeEmailInput(u.username);
    return uEmail === cleanEmail || uUsername === cleanEmail;
  };

  let user = db.users.find(matchesEmail);

  if (!user) {
    try {
      const diskPath = path.join(process.cwd(), 'data', 'db.json');
      if (fs.existsSync(diskPath)) {
        const diskData = JSON.parse(fs.readFileSync(diskPath, 'utf-8'));
        if (Array.isArray(diskData?.users)) {
          const diskUser = diskData.users.find(matchesEmail);
          if (diskUser) {
            user = diskUser;
            if (!db.users.some((u: any) => u.id === diskUser.id)) {
              db.users.push(diskUser);
            }
          }
        }
      }
    } catch {}
  }

  if (!user && !isQuotaExceeded()) {
    try {
      const cloudUsers = await fetchUsersFromFirestore();
      if (cloudUsers && Array.isArray(cloudUsers)) {
        db.users = cloudUsers;
        user = db.users.find(matchesEmail);
      }
    } catch (fErr) {
      console.warn('Firestore lookup on email reset:', fErr);
    }
  }

  return user;
}

// Step 1: Send 6-digit OTP verification code to registered email
app.post('/api/auth/forgot-password/send-code', async (req, res) => {
  try {
    const cleanEmail = normalizeEmailInput(req.body?.email);
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      return res.status(400).json({ error: 'يرجى إدخال بريد إلكتروني صحيح.' });
    }

    const user = await findUserByExactEmail(cleanEmail);
    if (!user) {
      return res.status(404).json({
        error: 'لم يتم العثور على حساب مسجل بهذا البريد الإلكتروني. تأكد من كتابة البريد المسجل به.',
      });
    }

    // Check cooldown (60 seconds between sends)
    const existing =
      passwordResetChallenges.get(cleanEmail) ||
      (await fetchPasswordResetFromFirestore(cleanEmail).catch(() => null));

    const now = Date.now();
    if (existing && existing.sentAt && now - existing.sentAt < 60_000) {
      const waitSec = Math.ceil((60_000 - (now - existing.sentAt)) / 1000);
      return res.status(429).json({
        error: `يرجى الانتظار ${waitSec} ثانية قبل طلب إعادة إرسال الرمز.`,
        retryAfterSeconds: waitSec,
      });
    }

    const otpCode = String(crypto.randomInt(100000, 1000000));
    const salt = crypto.randomBytes(16).toString('hex');
    const otpHash = hashOtpCode(cleanEmail, salt, otpCode);

    const systemName = db.settings?.systemName || 'سَنَد Tax - مساعد الجمارك والضرائب';
    const emailResult = await sendPasswordResetOtpEmail({
      to: cleanEmail,
      fullName: user.fullName || user.username,
      code: otpCode,
      systemName,
    });

    if (!emailResult.sent) {
      if (emailResult.notConfigured) {
        return res.status(503).json({
          error:
            'خدمة إرسال البريد الإلكتروني غير مُعدّة حالياً على الخادم. يرجى من مسؤول النظام إضافة RESEND_API_KEY أو بيانات SMTP في إعدادات البيئة.',
        });
      }
      return res.status(502).json({
        error: emailResult.error || 'تعذر إرسال رمز التحقق إلى البريد الإلكتروني، يرجى المحاولة لاحقاً.',
      });
    }

    const challenge: StoredPasswordResetChallenge = {
      id: encodeURIComponent(cleanEmail),
      email: cleanEmail,
      userId: user.id,
      salt,
      otpHash,
      expiresAt: now + 10 * 60 * 1000,
      sentAt: now,
      attempts: 0,
      verified: false,
      resetTokenHash: '',
      resetTokenExpiresAt: 0,
    };

    passwordResetChallenges.set(cleanEmail, challenge);
    await savePasswordResetToFirestore(challenge).catch(() => false);

    return res.json({
      ok: true,
      email: cleanEmail,
      expiresInMinutes: 10,
      message: 'تم إرسال رمز التحقق المكون من 6 أرقام إلى بريدك الإلكتروني.',
    });
  } catch (err: any) {
    console.error('Send password reset code error:', err);
    return res.status(500).json({ error: 'حدث خطأ أثناء إرسال رمز التحقق.' });
  }
});

// Step 2: Verify the 6-digit code sent to email and issue a short-lived single-use resetToken
app.post('/api/auth/forgot-password/verify-code', async (req, res) => {
  try {
    const cleanEmail = normalizeEmailInput(req.body?.email);
    const cleanCode = normalizeOtpDigits(req.body?.code);

    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      return res.status(400).json({ error: 'يرجى إدخال بريد إلكتروني صحيح.' });
    }

    if (!cleanCode || cleanCode.length !== 6) {
      return res.status(400).json({ error: 'يرجى إدخال رمز التحقق المكون من 6 أرقام.' });
    }

    const challenge =
      passwordResetChallenges.get(cleanEmail) ||
      (await fetchPasswordResetFromFirestore(cleanEmail).catch(() => null));

    if (!challenge || !challenge.otpHash) {
      return res.status(400).json({
        error: 'لا يوجد طلب تحقق نشط لهذا البريد الإلكتروني. يرجى طلب رمز جديد.',
      });
    }

    const now = Date.now();
    if (now > challenge.expiresAt) {
      passwordResetChallenges.delete(cleanEmail);
      await deletePasswordResetFromFirestore(cleanEmail).catch(() => false);
      return res.status(400).json({
        error: 'انتهت صلاحية رمز التحقق (10 دقائق). يرجى طلب رمز جديد.',
      });
    }

    if ((challenge.attempts || 0) >= 5) {
      passwordResetChallenges.delete(cleanEmail);
      await deletePasswordResetFromFirestore(cleanEmail).catch(() => false);
      return res.status(429).json({
        error: 'تم تجاوز الحد الأقصى لمحاولات التحقق. يرجى طلب رمز جديد.',
      });
    }

    const expectedBuf = Buffer.from(challenge.otpHash, 'hex');
    const actualBuf = Buffer.from(hashOtpCode(cleanEmail, challenge.salt, cleanCode), 'hex');
    const isMatch = expectedBuf.length === actualBuf.length && crypto.timingSafeEqual(expectedBuf, actualBuf);

    if (!isMatch) {
      challenge.attempts = (challenge.attempts || 0) + 1;
      const remaining = Math.max(0, 5 - challenge.attempts);
      passwordResetChallenges.set(cleanEmail, challenge);
      await savePasswordResetToFirestore(challenge).catch(() => false);
      return res.status(400).json({
        error:
          remaining > 0
            ? `رمز التحقق غير صحيح. المتبقي لك ${remaining} محاولات.`
            : 'رمز التحقق غير صحيح. يرجى طلب رمز جديد.',
      });
    }

    const resetToken = crypto.randomBytes(32).toString('hex');
    challenge.verified = true;
    challenge.otpHash = '';
    challenge.resetTokenHash = hashResetToken(resetToken);
    challenge.resetTokenExpiresAt = now + 10 * 60 * 1000;

    passwordResetChallenges.set(cleanEmail, challenge);
    await savePasswordResetToFirestore(challenge).catch(() => false);

    return res.json({
      ok: true,
      resetToken,
      message: 'تم تأكيد الرمز بنجاح! يمكنك الآن تعيين كلمة المرور الجديدة.',
    });
  } catch (err: any) {
    console.error('Verify password reset code error:', err);
    return res.status(500).json({ error: 'حدث خطأ أثناء التحقق من الرمز.' });
  }
});

// Step 3: Set the new password using the verified single-use resetToken
app.post('/api/auth/forgot-password/complete-reset', async (req, res) => {
  try {
    const cleanEmail = normalizeEmailInput(req.body?.email);
    const resetToken = String(req.body?.resetToken || '').trim();
    const newPassword = String(req.body?.newPassword || '').trim();

    if (!cleanEmail || !resetToken) {
      return res.status(400).json({ error: 'جلسة التحقق غير صالحة، يرجى إعادة خطوات الاستعادة.' });
    }

    if (!newPassword || newPassword.length < 4) {
      return res.status(400).json({ error: 'يجب ألا تقل كلمة المرور الجديدة عن 4 خانات.' });
    }

    const challenge =
      passwordResetChallenges.get(cleanEmail) ||
      (await fetchPasswordResetFromFirestore(cleanEmail).catch(() => null));

    if (!challenge || !challenge.verified || !challenge.resetTokenHash) {
      return res.status(400).json({ error: 'يرجى التحقق من رمز البريد الإلكتروني أولاً.' });
    }

    if (Date.now() > challenge.resetTokenExpiresAt) {
      passwordResetChallenges.delete(cleanEmail);
      await deletePasswordResetFromFirestore(cleanEmail).catch(() => false);
      return res.status(400).json({ error: 'انتهت مهلة تعيين كلمة المرور. يرجى إعادة المحاولة.' });
    }

    const expectedTokenBuf = Buffer.from(challenge.resetTokenHash, 'hex');
    const actualTokenBuf = Buffer.from(hashResetToken(resetToken), 'hex');
    const isTokenValid =
      expectedTokenBuf.length === actualTokenBuf.length &&
      crypto.timingSafeEqual(expectedTokenBuf, actualTokenBuf);

    if (!isTokenValid) {
      return res.status(403).json({ error: 'رمز التفويض غير صالح.' });
    }

    const user = await findUserByExactEmail(cleanEmail);
    if (!user) {
      return res.status(404).json({ error: 'لم يتم العثور على الحساب.' });
    }

    user.password = newPassword;
    saveDB();
    try {
      await updateUserInFirestore(user.id, { password: user.password });
    } catch (saveErr) {
      console.warn('Failed to update password in Firestore cloud:', saveErr);
    }

    passwordResetChallenges.delete(cleanEmail);
    await deletePasswordResetFromFirestore(cleanEmail).catch(() => false);

    return res.json({
      ok: true,
      message: 'تم تغيير كلمة المرور بنجاح! يمكنك الآن تسجيل الدخول بكلمة المرور الجديدة.',
    });
  } catch (err: any) {
    console.error('Complete password reset error:', err);
    return res.status(500).json({ error: 'حدث خطأ أثناء حفظ كلمة المرور الجديدة.' });
  }
});

// Admin & Supervisor Login
app.post('/api/admin/login', async (req, res) => {
  try {
    const { username, password } = req.body || {};
    if (!username || !password) {
      return res.status(400).json({ error: 'يرجى إدخال اسم المستخدم وكلمة المرور' });
    }

    const cleanUser = String(username).trim().toLowerCase();
    const rawPass = String(password).trim();

    // Check main admin
    const activeAdminCreds = await getActiveAdminCredentials(true);
    const activeAdminUsername = (activeAdminCreds?.username || ADMIN_CREDENTIALS.username).trim();
    if (cleanUser === activeAdminUsername.toLowerCase()) {
      const isValidAdmin = await verifyMainAdminPassword(rawPass, activeAdminCreds);
      if (!isValidAdmin) {
        return res.status(401).json({ error: 'بيانات اعتماد المسؤول أو المشرف غير صحيحة' });
      }
      return res.json({
        message: 'تم تسجيل دخول المسؤول بنجاح',
        admin: {
          username: activeAdminUsername,
          role: 'admin',
        },
      });
    }

    // Check supervisors
    if (db.users) {
      const supervisor = db.users.find(u =>
        u.role === 'supervisor' &&
        u.username.toLowerCase() === cleanUser &&
        u.password === rawPass
      );
      if (supervisor) {
        return res.json({
          message: 'تم تسجيل دخول المشرف بنجاح',
          admin: {
            username: supervisor.username,
            role: 'supervisor',
            fullName: supervisor.fullName
          },
        });
      }
    }

    return res.status(401).json({ error: 'بيانات اعتماد المسؤول أو المشرف غير صحيحة' });
  } catch (err: any) {
    console.error('Admin login error:', err);
    return res.status(500).json({ error: 'حدث خطأ أثناء التحقق من بيانات الدخول' });
  }
});

// Change Main Admin Username and/or Password (from Admin Settings)
app.post('/api/admin/change-password', async (req, res) => {
  try {
    const roleHeader = String(req.headers['x-admin-role'] || '').trim().toLowerCase();
    if (roleHeader === 'supervisor') {
      return res.status(403).json({ error: 'هذه الصلاحية مخصصة لمسؤول النظام العام فقط' });
    }

    const { currentPassword, newUsername, newPassword, confirmPassword } = req.body || {};
    const curPass = String(currentPassword ?? '').trim();
    const nextPass = String(newPassword ?? '').trim();
    const confPass = confirmPassword !== undefined ? String(confirmPassword).trim() : nextPass;

    if (!curPass) {
      return res.status(400).json({ error: 'يرجى إدخال كلمة المرور الحالية' });
    }

    const activeCreds = await getActiveAdminCredentials(true);
    const currentUsername = (activeCreds?.username || ADMIN_CREDENTIALS.username).trim();
    const requestedUsername = newUsername !== undefined ? String(newUsername).trim() : currentUsername;
    const targetUsername = requestedUsername || currentUsername;

    if (targetUsername.length < 3 || targetUsername.length > 50) {
      return res.status(400).json({ error: 'يجب أن يتراوح طول اسم مستخدم المسؤول بين 3 و 50 حرفاً.' });
    }
    if (/\s/.test(targetUsername)) {
      return res.status(400).json({ error: 'اسم مستخدم المسؤول يجب ألا يحتوي على مسافات.' });
    }

    const supervisorConflict = (db.users || []).find(
      (u) => u && u.role === 'supervisor' && String(u.username || '').trim().toLowerCase() === targetUsername.toLowerCase()
    );
    if (supervisorConflict) {
      return res.status(400).json({ error: 'اسم المستخدم هذا مستخدم بالفعل لحساب مشرف آخر.' });
    }

    const usernameChanged = targetUsername !== currentUsername;
    const passwordProvided = nextPass.length > 0 || String(confirmPassword ?? '').trim().length > 0;

    if (!usernameChanged && !passwordProvided) {
      return res.status(400).json({ error: 'يرجى تعديل اسم المستخدم أو إدخال كلمة مرور جديدة للتحديث.' });
    }

    if (passwordProvided) {
      if (nextPass.length < 6) {
        return res.status(400).json({ error: 'يجب ألا تقل كلمة المرور الجديدة عن 6 أحرف أو أرقام' });
      }
      if (nextPass !== confPass) {
        return res.status(400).json({ error: 'كلمة المرور الجديدة وتأكيدها غير متطابقين' });
      }
    }

    const isCurrentValid = await verifyMainAdminPassword(curPass, activeCreds);
    if (!isCurrentValid) {
      return res.status(401).json({ error: 'كلمة المرور الحالية غير صحيحة' });
    }

    let passwordHash: string;
    let salt: string;
    let iterations: number;

    if (passwordProvided) {
      const hashed = await hashAdminPassword(nextPass);
      passwordHash = hashed.passwordHash;
      salt = hashed.salt;
      iterations = hashed.iterations;
    } else if (activeCreds?.passwordHash && activeCreds?.salt) {
      passwordHash = activeCreds.passwordHash;
      salt = activeCreds.salt;
      iterations = activeCreds.iterations || 100000;
    } else {
      const hashed = await hashAdminPassword(curPass);
      passwordHash = hashed.passwordHash;
      salt = hashed.salt;
      iterations = hashed.iterations;
    }

    const updatedCreds: StoredAdminCredentials = {
      username: targetUsername,
      passwordHash,
      salt,
      iterations,
      updatedAt: new Date().toISOString(),
    };

    db.adminCredentials = updatedCreds;
    lastAdminCredsSyncAt = Date.now();
    saveDB('system_settings');

    try {
      await Promise.race([
        saveAdminCredentialsToFirestore(updatedCreds),
        new Promise((_, reject) => setTimeout(() => reject(new Error('Firestore save timed out')), 4000)),
      ]);
    } catch (fsErr) {
      console.warn('Firestore admin credentials sync notice:', fsErr);
    }

    const message =
      usernameChanged && passwordProvided
        ? `تم تحديث اسم مستخدم المسؤول (${targetUsername}) وكلمة المرور وحفظهما سحابياً بنجاح.`
        : usernameChanged
          ? `تم تحديث اسم مستخدم المسؤول إلى (${targetUsername}) وحفظه سحابياً بنجاح.`
          : 'تم تغيير كلمة مرور مسؤول النظام وحفظها سحابياً بنجاح.';

    return res.json({
      success: true,
      admin: {
        username: targetUsername,
        role: 'admin',
      },
      message,
    });
  } catch (err: any) {
    console.error('Change admin credentials error:', err);
    return res.status(500).json({ error: 'حدث خطأ في الخادم أثناء تحديث بيانات المسؤول' });
  }
});

// Public System Branding & Founder Endpoint
app.get('/api/system/branding', async (req, res) => {
  res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
  await ensureFreshSystemDocs();
  res.json(buildBrandingPayload(db.settings));
});

// Public Platform About & Vision/Mission Endpoint
app.get('/api/system/about', async (req, res) => {
  res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
  await ensureFreshSystemDocs();
  const about = {
    ...DEFAULT_PLATFORM_ABOUT,
    ...(db.platformAbout || {}),
  };
  if (about && about.customSections) {
    about.customSections = about.customSections.filter(
      (sec) => sec.id !== 'sec-goals' && sec.id !== 'sec-values'
    );
  }
  res.json(about);
});

// Update Platform About (allows editing header, overview, vision, mission)
app.post('/api/system/about', async (req, res) => {
  try {
    let body = req.body;
    if (typeof body === 'string' && body.trim()) {
      try {
        body = JSON.parse(body);
      } catch {}
    }
    const current = db.platformAbout || DEFAULT_PLATFORM_ABOUT;
    const updatedAbout: StoredPlatformAbout = {
      ...current,
      pageHeaderTitle: (body.pageHeaderTitle !== undefined ? String(body.pageHeaderTitle).trim() : current.pageHeaderTitle) || DEFAULT_PLATFORM_ABOUT.pageHeaderTitle,
      pageHeaderBadge: (body.pageHeaderBadge !== undefined ? String(body.pageHeaderBadge).trim() : current.pageHeaderBadge) || DEFAULT_PLATFORM_ABOUT.pageHeaderBadge,
      pageHeaderSubtitle: (body.pageHeaderSubtitle !== undefined ? String(body.pageHeaderSubtitle).trim() : current.pageHeaderSubtitle) || DEFAULT_PLATFORM_ABOUT.pageHeaderSubtitle,
      overviewTitle: (body.overviewTitle !== undefined ? String(body.overviewTitle).trim() : current.overviewTitle) || DEFAULT_PLATFORM_ABOUT.overviewTitle,
      overviewContent: (body.overviewContent !== undefined && String(body.overviewContent).trim()) ? String(body.overviewContent).trim() : current.overviewContent,
      visionTitle: (body.visionTitle !== undefined ? String(body.visionTitle).trim() : current.visionTitle) || DEFAULT_PLATFORM_ABOUT.visionTitle,
      visionContent: (body.visionContent !== undefined && String(body.visionContent).trim()) ? String(body.visionContent).trim() : current.visionContent,
      missionTitle: (body.missionTitle !== undefined ? String(body.missionTitle).trim() : current.missionTitle) || DEFAULT_PLATFORM_ABOUT.missionTitle,
      missionContent: (body.missionContent !== undefined && String(body.missionContent).trim()) ? String(body.missionContent).trim() : current.missionContent,
      customSections: Array.isArray(body.customSections) ? body.customSections : (current.customSections || []),
      updatedAt: new Date().toISOString(),
    };

    db.platformAbout = updatedAbout;
    lastSettingsRefreshAt = Date.now();
    saveDB('platform_about');

    try {
      await Promise.race([
        savePlatformAboutToFirestore(updatedAbout),
        new Promise((_, reject) => setTimeout(() => reject(new Error('Firestore about timed out')), 8000)),
      ]);
    } catch (fsErr) {
      console.warn('Firestore about sync notice:', fsErr);
    }

    res.json({
      success: true,
      message: 'تم حفظ وتحديث محتوى «عن المنصة والرؤية والرسالة» بنجاح.',
      platformAbout: updatedAbout,
    });
  } catch (err: any) {
    console.error('About update error:', err);
    res.status(500).json({ error: 'خطأ أثناء حفظ البيانات: ' + (err?.message || 'خطأ غير معروف') });
  }
});

// Public Contact Us Info Endpoint (أرقام الواتساب والبريد للتواصل)
app.get('/api/system/contact', async (req, res) => {
  res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
  await ensureFreshSystemDocs();
  res.json({ contactInfo: db.contactInfo || DEFAULT_CONTACT_INFO });
});

// Fast Consolidated Admin Initial Data (Single roundtrip for ultra-fast portal load)
app.get('/api/admin/init', async (req, res) => {
  res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
  try {
    await ensureFreshSystemDocs();
    const firestorePromise = Promise.all([
      fetchUsersFromFirestore().catch(() => null),
      fetchProfessionalsFromFirestore().catch(() => null),
      fetchSupervisorsFromFirestore().catch(() => null),
      fetchPartnersFromFirestore().catch(() => null),
      fetchRelatedSitesFromFirestore().catch(() => null),
      fetchSubscriptionPlansFromFirestore().catch(() => null),
      fetchVideosFromFirestore().catch(() => null),
      fetchLawsFromFirestore().catch(() => null),
    ]);
    const timeoutPromise = new Promise((resolve) => setTimeout(() => resolve([]), 3000));

    const results = (await Promise.race([firestorePromise, timeoutPromise])) as any[];
    const cloudUsers = results?.[0];
    const cloudProfs = results?.[1];
    const cloudSups = results?.[2];
    const cloudPartners = results?.[3];
    const cloudSites = results?.[4];
    const cloudPlans = results?.[5];
    const cloudVideos = results?.[6];
    const cloudLaws = results?.[7];

    if (cloudUsers && Array.isArray(cloudUsers)) {
      db.users = cloudUsers.filter((u) => !isFakeUser(u));
    }

    if (cloudProfs && Array.isArray(cloudProfs)) {
      db.professionals = cloudProfs.filter((p) => !isFakeProfessional(p));
    }

    if (cloudSups && Array.isArray(cloudSups)) {
      db.supervisors = cloudSups.filter((s) => !isFakeSupervisor(s));
    }

    if (cloudPartners && Array.isArray(cloudPartners)) {
      db.partners = cloudPartners;
    }

    if (cloudSites && Array.isArray(cloudSites)) {
      db.relatedSites = cloudSites.filter((s) => s && s.id !== 'site-1790978648970-0e3w' && s.title !== 'rgr');
    }

    if (cloudPlans && Array.isArray(cloudPlans)) {
      db.subscriptionPlans = cloudPlans.filter((p) => p && p.id !== 'plan-1790971519128-uybr' && p.name !== 'الاحتراف');
    }

    if (cloudVideos && Array.isArray(cloudVideos)) {
      db.videos = cloudVideos;
    }

    if (cloudLaws && Array.isArray(cloudLaws)) {
      db.laws = cloudLaws.filter((l) => !db.deletedLawIds?.includes(l.id) && !db.deletedLawIds?.includes(l.title));
    }
  } catch (err) {
    console.error('Error ensuring data for /api/admin/init:', err);
  }

  const roleHeader = (req.headers['x-admin-role'] || req.query.role || '') as string;
  const isSupervisorReq = roleHeader === 'supervisor';

  const adminUsers = isSupervisorReq ? [] : (db.users || []).map(toAdminUser);
  res.json({
    users: adminUsers,
    laws: (db.laws || [])
      .filter((l) => !db.deletedLawIds?.includes(l.id) && !db.deletedLawIds?.includes(l.title))
      .map((l) => ({ ...l, totalChars: (l as any).totalChars || (l.content ? l.content.length : 0), content: '' })),
    deletedLawIds: db.deletedLawIds || [],
    lawRequests: db.lawRequests || [],
    categories: db.categories || [],
    supervisors: (db.supervisors || []).sort((a, b) => (a.order || 0) - (b.order || 0)),
    relatedSites: db.relatedSites || [],
    partners: (db.partners || []).sort((a, b) => (a.order || 0) - (b.order || 0)),
    videos: (db.videos || []).sort((a, b) => (a.order || 0) - (b.order || 0)),
    professionals: db.professionals || [],
    subscriptionPlans: (db.subscriptionPlans || []).sort((a, b) => (a.order || 0) - (b.order || 0)),
    platformAbout: db.platformAbout || DEFAULT_PLATFORM_ABOUT,
    contactInfo: db.contactInfo || DEFAULT_CONTACT_INFO,
    autoApprove: db.settings?.autoApproveNewUsers !== false,
    defaultTrialDays: db.settings?.defaultTrialDays || 7,
    trialPolicyEnabled: db.settings?.trialPolicyEnabled !== false,
    branding: buildBrandingPayload(db.settings),
    systemStatus: {
      status: 'online',
      database: 'Google Cloud Firestore (Enterprise NoSQL)',
      provider: 'Cloud Firestore',
      projectId: 'pos1-d562e',
      databaseId: 'ai-studio-6d29bd6f-50fc-4475-8e3b-86e0db64d605',
      usersCount: db.users.length,
      lawsCount: db.laws.length,
      categoriesCount: (db.categories || []).length,
      supervisorsCount: (db.supervisors || []).length,
      relatedSitesCount: (db.relatedSites || []).length,
      timestamp: new Date().toISOString(),
    },
  });
});

// --- Admin Endpoints ---

// Get admin settings (Auto-approval status, Trial period & Branding & About & Contact)
app.get('/api/admin/settings', async (req, res) => {
  res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
  await ensureFreshSystemDocs();
  res.json({
    autoApprove: db.settings?.autoApproveNewUsers !== false,
    defaultTrialDays: db.settings?.defaultTrialDays || 7,
    trialPolicyEnabled: db.settings?.trialPolicyEnabled !== false,
    platformAbout: db.platformAbout || DEFAULT_PLATFORM_ABOUT,
    contactInfo: db.contactInfo || DEFAULT_CONTACT_INFO,
    branding: buildBrandingPayload(db.settings),
  });
});

// Update System Branding & Founder Profile
app.post('/api/admin/settings/branding', async (req, res, next) => {
  try {
    let body = req.body;
    if (typeof body === 'string' && body.trim()) {
      try {
        body = JSON.parse(body);
      } catch {}
    }
    const {
      systemName,
      systemSubtitle,
      systemBadge,
      logoType,
      logoPreset,
      logoUrl,
      logoAccentColor,
      chatbotLogoUrl,
      chatbotLogoType,
      chatbotName,
      chatbotBadge,
      showChatbotLogoInHero,
      founderLabel,
      founderName,
      founderTitle,
      founderBio,
      founderPhotoUrl,
      founderQuote,
      siteOverview,
      authPortalHeaderTop,
      authPortalHeaderBottom,
      authPortalTitle,
      authPortalSubtitle,
      authPortalDescription,
      authPortalFeature1,
      authPortalFeature2,
      authPortalFeature3,
      plansSectionBadge,
      plansSectionTitle,
      plansSectionSubtitle,
      showPlansSectionInLanding,
      footerText,
      footerSubtext,
      footerCopyright,
      footerShowScaleIcon,
    } = body || {};

    if (!systemName || !String(systemName).trim()) {
      return res.status(400).json({ error: 'يرجى إدخال اسم صحيح للنظام' });
    }

    if (!db.settings) {
      db.settings = {
        autoApproveNewUsers: true,
        defaultTrialDays: 7,
        trialPolicyEnabled: true,
        ...DEFAULT_BRANDING,
      };
    }

    db.settings.systemName = String(systemName).trim();
    if (systemSubtitle !== undefined) {
      db.settings.systemSubtitle = String(systemSubtitle).trim();
    }
    if (systemBadge !== undefined) {
      db.settings.systemBadge = String(systemBadge).trim();
    }
    db.settings.logoType = logoType === 'url' || logoType === 'upload' ? logoType : 'preset';
    if (logoPreset) {
      db.settings.logoPreset = String(logoPreset).trim();
    }
    if (logoUrl !== undefined) {
      db.settings.logoUrl = String(logoUrl);
    }
    // SAFETY CHECK: If string is way too large, reject it before saving
    if (db.settings.logoUrl && db.settings.logoUrl.length > 5000000) {
      return res.status(400).json({ error: 'حجم الصورة ضخم جداً، يرجى رفع صورة أصغر أو استخدام رابط.' });
    }
    if (chatbotLogoUrl !== undefined) {
      if (String(chatbotLogoUrl).length > 5000000) {
        return res.status(400).json({ error: 'حجم صورة لوجو الشات بوت ضخم جداً.' });
      }
      db.settings.chatbotLogoUrl = String(chatbotLogoUrl);
    }
    if (chatbotLogoType) {
      db.settings.chatbotLogoType = chatbotLogoType === 'url' || chatbotLogoType === 'upload' ? chatbotLogoType : 'preset';
    }
    if (chatbotName !== undefined) {
      db.settings.chatbotName = String(chatbotName).trim();
    }
    if (chatbotBadge !== undefined) {
      db.settings.chatbotBadge = String(chatbotBadge).trim();
    }
    if (showChatbotLogoInHero !== undefined) {
      db.settings.showChatbotLogoInHero = Boolean(showChatbotLogoInHero);
    }
    if (body?.chatbotLogoShape) db.settings.chatbotLogoShape = body.chatbotLogoShape;
    if (body?.chatbotLogoWidth) db.settings.chatbotLogoWidth = body.chatbotLogoWidth;
    if (body?.chatbotLogoBgStyle) db.settings.chatbotLogoBgStyle = body.chatbotLogoBgStyle;
    if (body?.chatbotLogoPadding) db.settings.chatbotLogoPadding = body.chatbotLogoPadding;

    if (founderPhotoUrl !== undefined) {
      if (String(founderPhotoUrl).length > 5000000) {
        return res.status(400).json({ error: 'حجم صورة المؤسس ضخم جداً.' });
      }
    }
    if (logoAccentColor) {
      db.settings.logoAccentColor = String(logoAccentColor).trim();
    }

    if (founderLabel !== undefined) db.settings.founderLabel = String(founderLabel).trim();
    if (founderName !== undefined) db.settings.founderName = String(founderName).trim();
    if (founderTitle !== undefined) db.settings.founderTitle = String(founderTitle).trim();
    if (founderBio !== undefined) db.settings.founderBio = String(founderBio).trim();
    if (founderPhotoUrl !== undefined) db.settings.founderPhotoUrl = String(founderPhotoUrl);
    if (founderQuote !== undefined) db.settings.founderQuote = String(founderQuote).trim();
    if (siteOverview !== undefined) db.settings.siteOverview = String(siteOverview).trim();

    if (authPortalHeaderTop !== undefined) db.settings.authPortalHeaderTop = String(authPortalHeaderTop).trim();
    if (authPortalHeaderBottom !== undefined) db.settings.authPortalHeaderBottom = String(authPortalHeaderBottom).trim();
    if (authPortalTitle !== undefined) db.settings.authPortalTitle = String(authPortalTitle).trim();
    if (authPortalSubtitle !== undefined) db.settings.authPortalSubtitle = String(authPortalSubtitle).trim();
    if (authPortalDescription !== undefined) db.settings.authPortalDescription = String(authPortalDescription).trim();
    if (authPortalFeature1 !== undefined) db.settings.authPortalFeature1 = String(authPortalFeature1).trim();
    if (authPortalFeature2 !== undefined) db.settings.authPortalFeature2 = String(authPortalFeature2).trim();
    if (authPortalFeature3 !== undefined) db.settings.authPortalFeature3 = String(authPortalFeature3).trim();

    if (plansSectionBadge !== undefined) db.settings.plansSectionBadge = String(plansSectionBadge).trim();
    if (plansSectionTitle !== undefined) db.settings.plansSectionTitle = String(plansSectionTitle).trim();
    if (plansSectionSubtitle !== undefined) db.settings.plansSectionSubtitle = String(plansSectionSubtitle).trim();
    if (showPlansSectionInLanding !== undefined) db.settings.showPlansSectionInLanding = Boolean(showPlansSectionInLanding);

    if (footerText !== undefined) db.settings.footerText = String(footerText).trim();
    if (footerSubtext !== undefined) db.settings.footerSubtext = String(footerSubtext).trim();
    if (footerCopyright !== undefined) db.settings.footerCopyright = String(footerCopyright).trim();
    if (footerShowScaleIcon !== undefined) db.settings.footerShowScaleIcon = Boolean(footerShowScaleIcon);

    db.settings.updatedAt = new Date().toISOString();
    lastSettingsRefreshAt = Date.now();

    saveDB('branding');
    broadcastSync('system_settings');

    const brandingResult = buildBrandingPayload(db.settings);
    const firestorePayload = {
      autoApproveNewUsers: db.settings.autoApproveNewUsers !== false,
      defaultTrialDays: db.settings.defaultTrialDays || 7,
      trialPolicyEnabled: db.settings.trialPolicyEnabled !== false,
      ...brandingResult,
      updatedAt: db.settings.updatedAt,
    };

    try {
      const saved = await Promise.race([
        saveSettingsToFirestore(firestorePayload),
        new Promise<boolean>((_, reject) => setTimeout(() => reject(new Error('Firestore save timed out')), 8000)),
      ]);
      if (!saved) {
        console.warn('Firestore settings cloud save returned false');
      }
    } catch (fsErr) {
      console.warn('Firestore settings cloud sync notice:', fsErr);
    }

    res.json({
      success: true,
      message: 'تم حفظ وتطبيق إعدادات السيستم وبيانات المؤسس وهوية الشات بوت بنجاح وحفظها سحابياً.',
      branding: brandingResult,
    });
  } catch (err: any) {
    console.error('Branding save error:', err);
    if (!res.headersSent) {
      res.status(500).json({ error: 'حدث خطأ أثناء حفظ الإعدادات: ' + (err?.message || 'خطأ غير معروف') });
    }
  }
});

// ----------------------------------------------------
// Supervisors Endpoints (المشرفين)
// ----------------------------------------------------
app.get('/api/supervisors', async (req, res) => {
  res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
  await ensureFirestoreReady();
  try {
    const cloudSups = await Promise.race([
      fetchSupervisorsFromFirestore(),
      new Promise<null>((resolve) => setTimeout(() => resolve(null), 2000)),
    ]);
    if (cloudSups && Array.isArray(cloudSups)) {
      db.supervisors = cloudSups.filter((s) => !isFakeSupervisor(s));
    }
  } catch {}

  if (!db.supervisors) {
    db.supervisors = [...DEFAULT_SUPERVISORS];
  }
  const sorted = [...db.supervisors].sort((a, b) => (a.order || 0) - (b.order || 0));
  res.json({ supervisors: sorted });
});

// Supervisors Header Customization (العنوان والوصف المخصص)
app.get('/api/admin/settings/supervisors-header', async (req, res) => {
  res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
  await ensureFreshSystemDocs();
  const title = (db as any).supervisorsHeader?.title || db.settings?.supervisorsHeaderTitle || 'إدارة هيئة المشرفين والخبراء القانونيين';
  const subtitle = (db as any).supervisorsHeader?.subtitle || db.settings?.supervisorsHeaderSubtitle || 'يمكنك إضافة صورة المشرف واسمه ونبذة كاملة عن خبراته، ليتم عرضها في الصفحة العامة للمشرفين لكافة الزوار.';
  const badge = (db as any).supervisorsHeader?.badge || db.settings?.supervisorsHeaderBadge || '';
  res.json({ title, subtitle, badge });
});

app.post('/api/admin/settings/supervisors-header', async (req, res) => {
  try {
    let body = req.body;
    if (typeof body === 'string' && body.trim()) {
      try {
        body = JSON.parse(body);
      } catch {}
    }
    const { title, subtitle, badge } = body || {};
    if (!(db as any).supervisorsHeader) {
      (db as any).supervisorsHeader = {};
    }
    if (title !== undefined) (db as any).supervisorsHeader.title = String(title).trim();
    if (subtitle !== undefined) (db as any).supervisorsHeader.subtitle = String(subtitle).trim();
    if (badge !== undefined) (db as any).supervisorsHeader.badge = String(badge).trim();

    if (!db.settings) db.settings = {} as any;
    if ((db as any).supervisorsHeader.title !== undefined) db.settings.supervisorsHeaderTitle = (db as any).supervisorsHeader.title;
    if ((db as any).supervisorsHeader.subtitle !== undefined) db.settings.supervisorsHeaderSubtitle = (db as any).supervisorsHeader.subtitle;
    if ((db as any).supervisorsHeader.badge !== undefined) db.settings.supervisorsHeaderBadge = (db as any).supervisorsHeader.badge;
    db.settings.updatedAt = new Date().toISOString();
    lastSettingsRefreshAt = Date.now();
    saveDB('branding');
    broadcastSync('system_settings');

    await Promise.race([
      saveSettingsToFirestore({
        supervisorsHeaderTitle: db.settings.supervisorsHeaderTitle,
        supervisorsHeaderSubtitle: db.settings.supervisorsHeaderSubtitle,
        supervisorsHeaderBadge: db.settings.supervisorsHeaderBadge,
        updatedAt: db.settings.updatedAt,
      } as any),
      new Promise((r) => setTimeout(r, 6000)),
    ]).catch(() => {});

    res.json({
      success: true,
      title: (db as any).supervisorsHeader.title,
      subtitle: (db as any).supervisorsHeader.subtitle,
      badge: (db as any).supervisorsHeader.badge,
    });
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'Failed to update supervisors header' });
  }
});

// Professionals Header Customization (تخصيص عنوان ووصف الدليل المهني)
app.get('/api/admin/settings/professionals-header', async (req, res) => {
  res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
  await ensureFreshSystemDocs();
  const title = (db as any).professionalsHeader?.title || db.settings?.professionalsHeaderTitle || 'إدارة الدليل المهني (المحاسبين والمدققين والمكاتب)';
  const subtitle = (db as any).professionalsHeader?.subtitle || db.settings?.professionalsHeaderSubtitle || 'إدارة ومراجعة طلبات الانضمام للدليل المهني واعتماد ظهورها أو تعديلها وحذفها.';
  const badge = (db as any).professionalsHeader?.badge || db.settings?.professionalsHeaderBadge || '';
  res.json({ title, subtitle, badge });
});

app.post('/api/admin/settings/professionals-header', async (req, res) => {
  try {
    let body = req.body;
    if (typeof body === 'string' && body.trim()) {
      try {
        body = JSON.parse(body);
      } catch {}
    }
    const { title, subtitle, badge } = body || {};
    if (!(db as any).professionalsHeader) {
      (db as any).professionalsHeader = {};
    }
    if (title !== undefined) (db as any).professionalsHeader.title = String(title).trim();
    if (subtitle !== undefined) (db as any).professionalsHeader.subtitle = String(subtitle).trim();
    if (badge !== undefined) (db as any).professionalsHeader.badge = String(badge).trim();

    if (!db.settings) db.settings = {} as any;
    if ((db as any).professionalsHeader.title !== undefined) db.settings.professionalsHeaderTitle = (db as any).professionalsHeader.title;
    if ((db as any).professionalsHeader.subtitle !== undefined) db.settings.professionalsHeaderSubtitle = (db as any).professionalsHeader.subtitle;
    if ((db as any).professionalsHeader.badge !== undefined) db.settings.professionalsHeaderBadge = (db as any).professionalsHeader.badge;
    db.settings.updatedAt = new Date().toISOString();
    lastSettingsRefreshAt = Date.now();
    saveDB('branding');
    broadcastSync('system_settings');

    await Promise.race([
      saveSettingsToFirestore({
        professionalsHeaderTitle: db.settings.professionalsHeaderTitle,
        professionalsHeaderSubtitle: db.settings.professionalsHeaderSubtitle,
        professionalsHeaderBadge: db.settings.professionalsHeaderBadge,
        updatedAt: db.settings.updatedAt,
      } as any),
      new Promise((r) => setTimeout(r, 6000)),
    ]).catch(() => {});

    res.json({
      success: true,
      title: (db as any).professionalsHeader.title,
      subtitle: (db as any).professionalsHeader.subtitle,
      badge: (db as any).professionalsHeader.badge,
    });
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'Failed to update professionals header' });
  }
});

// Related Sites Header Customization (تخصيص عنوان ووصف ودليل الشرح لدليل المواقع ذات الصلة)
app.get('/api/admin/settings/related-sites-header', async (req, res) => {
  res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
  await ensureFreshSystemDocs();
  const title = (db as any).relatedSitesHeader?.title || db.settings?.relatedSitesHeaderTitle || 'إدارة دليل المواقع ذات الصلة';
  const subtitle = (db as any).relatedSitesHeader?.subtitle || db.settings?.relatedSitesHeaderSubtitle || 'أضف المواقع الرسمية والتشريعية وصنفها بدقة مع إمكانية عرض وفلترة وإدارة التصنيفات بسهولة.';
  const explanationText = (db as any).relatedSitesHeader?.explanationText || (db.settings as any)?.relatedSitesHeaderExplanation || 'دليل إرشادي شامل للمواقع والمنصات الحكومية والرسمية ذات الصلة بالجمارك والضرائب والتشريعات المالية والتنمية الاقتصادية في دولة فلسطين. توفر هذه الخانة الوصول السريع والمباشر للخدمات والنشرات الرسمية المعتمدة.';
  const badge = (db as any).relatedSitesHeader?.badge || db.settings?.relatedSitesHeaderBadge || '';
  res.json({ title, subtitle, explanationText, badge });
});

app.post('/api/admin/settings/related-sites-header', async (req, res) => {
  try {
    let body = req.body;
    if (typeof body === 'string' && body.trim()) {
      try {
        body = JSON.parse(body);
      } catch {}
    }
    const { title, subtitle, explanationText, badge } = body || {};
    if (!(db as any).relatedSitesHeader) {
      (db as any).relatedSitesHeader = {};
    }
    if (title !== undefined) (db as any).relatedSitesHeader.title = String(title).trim();
    if (subtitle !== undefined) (db as any).relatedSitesHeader.subtitle = String(subtitle).trim();
    if (explanationText !== undefined) (db as any).relatedSitesHeader.explanationText = String(explanationText).trim();
    if (badge !== undefined) (db as any).relatedSitesHeader.badge = String(badge).trim();

    if (!db.settings) db.settings = {} as any;
    if ((db as any).relatedSitesHeader.title !== undefined) db.settings.relatedSitesHeaderTitle = (db as any).relatedSitesHeader.title;
    if ((db as any).relatedSitesHeader.subtitle !== undefined) db.settings.relatedSitesHeaderSubtitle = (db as any).relatedSitesHeader.subtitle;
    if ((db as any).relatedSitesHeader.explanationText !== undefined) (db.settings as any).relatedSitesHeaderExplanation = (db as any).relatedSitesHeader.explanationText;
    if ((db as any).relatedSitesHeader.badge !== undefined) db.settings.relatedSitesHeaderBadge = (db as any).relatedSitesHeader.badge;
    db.settings.updatedAt = new Date().toISOString();
    lastSettingsRefreshAt = Date.now();
    saveDB('branding');
    broadcastSync('system_settings');

    await Promise.race([
      saveSettingsToFirestore({
        relatedSitesHeaderTitle: db.settings.relatedSitesHeaderTitle,
        relatedSitesHeaderSubtitle: db.settings.relatedSitesHeaderSubtitle,
        relatedSitesHeaderExplanation: (db.settings as any).relatedSitesHeaderExplanation,
        relatedSitesHeaderBadge: db.settings.relatedSitesHeaderBadge,
        updatedAt: db.settings.updatedAt,
      } as any),
      new Promise((r) => setTimeout(r, 6000)),
    ]).catch(() => {});

    res.json({
      success: true,
      title: (db as any).relatedSitesHeader.title,
      subtitle: (db as any).relatedSitesHeader.subtitle,
      explanationText: (db as any).relatedSitesHeader.explanationText,
      badge: (db as any).relatedSitesHeader.badge,
    });
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'Failed to update related sites header' });
  }
});

// General Manager / Admin Official Email Customization (تخصيص بريد وسجل المدير العام)
app.get('/api/admin/settings/admin-email', async (req, res) => {
  res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
  await ensureFreshSystemDocs();
  const email = (db as any).adminEmail || db.settings?.adminEmail || 'admin@sanadtax.ps';
  const name = (db as any).adminName || db.settings?.adminName || 'المدير العام • لوحة التحكم';
  res.json({ email, name });
});

app.post('/api/admin/settings/admin-email', async (req, res) => {
  try {
    let body = req.body;
    if (typeof body === 'string' && body.trim()) {
      try { body = JSON.parse(body); } catch {}
    }
    const { email, name } = body || {};
    if (email !== undefined && String(email).trim()) {
      (db as any).adminEmail = String(email).trim().toLowerCase();
      if (!db.settings) db.settings = {} as any;
      db.settings.adminEmail = (db as any).adminEmail;
    }
    if (name !== undefined && String(name).trim()) {
      (db as any).adminName = String(name).trim();
      if (!db.settings) db.settings = {} as any;
      db.settings.adminName = (db as any).adminName;
    }
    if (!db.settings) db.settings = {} as any;
    db.settings.updatedAt = new Date().toISOString();
    lastSettingsRefreshAt = Date.now();
    saveDB('branding');
    broadcastSync('system_settings');

    await Promise.race([
      saveSettingsToFirestore({
        adminEmail: db.settings.adminEmail,
        adminName: db.settings.adminName,
        updatedAt: db.settings.updatedAt,
      } as any),
      new Promise((r) => setTimeout(r, 6000)),
    ]).catch(() => {});

    res.json({
      success: true,
      email: (db as any).adminEmail || 'admin@sanadtax.ps',
      name: (db as any).adminName || 'المدير العام • لوحة التحكم',
    });
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'Failed to update admin email' });
  }
});

// Internal Mail Header Customization (تخصيص عنوان ووصف ترويسة البريد والتراسل الداخلي)
app.get('/api/admin/settings/mail-header', async (req, res) => {
  res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
  await ensureFreshSystemDocs();
  const title = (db as any).mailHeader?.title || db.settings?.mailHeaderTitle || 'بريد التواصل المباشر بين المشرفين والإدارة';
  const subtitle = (db as any).mailHeader?.subtitle || db.settings?.mailHeaderSubtitle || 'إرسال واستقبال التوجيهات الإدارية، اعتماد الملاحظات الفقهية والقانونية، والتدقيق التشاركي بخصوص التشريعات.';
  res.json({ title, subtitle });
});

app.post('/api/admin/settings/mail-header', async (req, res) => {
  try {
    let body = req.body;
    if (typeof body === 'string' && body.trim()) {
      try { body = JSON.parse(body); } catch {}
    }
    const { title, subtitle } = body || {};
    if (!(db as any).mailHeader) {
      (db as any).mailHeader = {};
    }
    if (title !== undefined) (db as any).mailHeader.title = String(title).trim();
    if (subtitle !== undefined) (db as any).mailHeader.subtitle = String(subtitle).trim();

    if (!db.settings) db.settings = {} as any;
    if ((db as any).mailHeader.title !== undefined) db.settings.mailHeaderTitle = (db as any).mailHeader.title;
    if ((db as any).mailHeader.subtitle !== undefined) db.settings.mailHeaderSubtitle = (db as any).mailHeader.subtitle;
    db.settings.updatedAt = new Date().toISOString();
    lastSettingsRefreshAt = Date.now();
    saveDB('branding');
    broadcastSync('system_settings');

    await Promise.race([
      saveSettingsToFirestore({
        mailHeaderTitle: db.settings.mailHeaderTitle,
        mailHeaderSubtitle: db.settings.mailHeaderSubtitle,
        updatedAt: db.settings.updatedAt,
      } as any),
      new Promise((r) => setTimeout(r, 6000)),
    ]).catch(() => {});

    res.json({
      success: true,
      title: (db as any).mailHeader.title,
      subtitle: (db as any).mailHeader.subtitle,
    });
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'Failed to update mail header' });
  }
});

// Partners Header Customization (تخصيص عنوان ووصف الشركاء والمؤسسات الشريكة)
app.get('/api/admin/settings/partners-header', async (req, res) => {
  res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
  await ensureFreshSystemDocs();
  const title = (db as any).partnersHeader?.title || db.settings?.partnersHeaderTitle || 'إدارة المؤسسات والجهات الشريكة';
  const subtitle = (db as any).partnersHeader?.subtitle || db.settings?.partnersHeaderSubtitle || 'إضافة وتعديل المؤسسات الشريكة، الجامعات، النقابات، والاتحادات التي تظهر في الواجهة العامة';
  const badge = (db as any).partnersHeader?.badge || db.settings?.partnersHeaderBadge || '';
  res.json({ title, subtitle, badge });
});

app.post('/api/admin/settings/partners-header', async (req, res) => {
  try {
    let body = req.body;
    if (typeof body === 'string' && body.trim()) {
      try { body = JSON.parse(body); } catch {}
    }
    const { title, subtitle, badge } = body || {};
    if (!(db as any).partnersHeader) {
      (db as any).partnersHeader = {};
    }
    if (title !== undefined) (db as any).partnersHeader.title = String(title).trim();
    if (subtitle !== undefined) (db as any).partnersHeader.subtitle = String(subtitle).trim();
    if (badge !== undefined) (db as any).partnersHeader.badge = String(badge).trim();

    if (!db.settings) db.settings = {} as any;
    if ((db as any).partnersHeader.title !== undefined) db.settings.partnersHeaderTitle = (db as any).partnersHeader.title;
    if ((db as any).partnersHeader.subtitle !== undefined) db.settings.partnersHeaderSubtitle = (db as any).partnersHeader.subtitle;
    if ((db as any).partnersHeader.badge !== undefined) db.settings.partnersHeaderBadge = (db as any).partnersHeader.badge;
    db.settings.updatedAt = new Date().toISOString();
    lastSettingsRefreshAt = Date.now();
    saveDB('branding');
    broadcastSync('system_settings');

    await Promise.race([
      saveSettingsToFirestore({
        partnersHeaderTitle: db.settings.partnersHeaderTitle,
        partnersHeaderSubtitle: db.settings.partnersHeaderSubtitle,
        partnersHeaderBadge: db.settings.partnersHeaderBadge,
        updatedAt: db.settings.updatedAt,
      } as any),
      new Promise((r) => setTimeout(r, 6000)),
    ]).catch(() => {});

    res.json({
      success: true,
      title: (db as any).partnersHeader.title,
      subtitle: (db as any).partnersHeader.subtitle,
      badge: (db as any).partnersHeader.badge,
    });
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'Failed to update partners header' });
  }
});

// Subscription Plans Header Customization (تخصيص عنوان ووصف خطط وباقات الاشتراك)
app.get('/api/admin/settings/plans-header', async (req, res) => {
  res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
  await ensureFreshSystemDocs();
  const title = (db as any).plansHeader?.title || db.settings?.plansHeaderTitle || 'إدارة خطط وباقات الاشتراك';
  const subtitle = (db as any).plansHeader?.subtitle || db.settings?.plansHeaderSubtitle || 'تحكم بالأسعار، التفاصيل، المميزات، الخطة المميزة (الأكثر طلباً)، وطرق الاشتراك في الواجهة الرئيسية.';
  const badge = (db as any).plansHeader?.badge || db.settings?.plansHeaderBadge || '';
  res.json({ title, subtitle, badge });
});

app.post('/api/admin/settings/plans-header', async (req, res) => {
  try {
    let body = req.body;
    if (typeof body === 'string' && body.trim()) {
      try { body = JSON.parse(body); } catch {}
    }
    const { title, subtitle, badge } = body || {};
    if (!(db as any).plansHeader) {
      (db as any).plansHeader = {};
    }
    if (title !== undefined) (db as any).plansHeader.title = String(title).trim();
    if (subtitle !== undefined) (db as any).plansHeader.subtitle = String(subtitle).trim();
    if (badge !== undefined) (db as any).plansHeader.badge = String(badge).trim();

    if (!db.settings) db.settings = {} as any;
    if ((db as any).plansHeader.title !== undefined) db.settings.plansHeaderTitle = (db as any).plansHeader.title;
    if ((db as any).plansHeader.subtitle !== undefined) db.settings.plansHeaderSubtitle = (db as any).plansHeader.subtitle;
    if ((db as any).plansHeader.badge !== undefined) db.settings.plansHeaderBadge = (db as any).plansHeader.badge;
    db.settings.updatedAt = new Date().toISOString();
    lastSettingsRefreshAt = Date.now();
    saveDB('branding');
    broadcastSync('system_settings');

    await Promise.race([
      saveSettingsToFirestore({
        plansHeaderTitle: db.settings.plansHeaderTitle,
        plansHeaderSubtitle: db.settings.plansHeaderSubtitle,
        plansHeaderBadge: db.settings.plansHeaderBadge,
        updatedAt: db.settings.updatedAt,
      } as any),
      new Promise((r) => setTimeout(r, 6000)),
    ]).catch(() => {});

    res.json({
      success: true,
      title: (db as any).plansHeader.title,
      subtitle: (db as any).plansHeader.subtitle,
      badge: (db as any).plansHeader.badge,
    });
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'Failed to update plans header' });
  }
});

// About Platform Header Customization (تخصيص عنوان ووصف عن المنصة، الرؤية، والرسالة)
app.get('/api/admin/settings/about-header', async (req, res) => {
  res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
  await ensureFreshSystemDocs();
  const title = (db as any).aboutHeader?.title || db.settings?.aboutHeaderTitle || 'إدارة محتوى «عن المنصة، الرؤية، والرسالة»';
  const subtitle = (db as any).aboutHeader?.subtitle || db.settings?.aboutHeaderSubtitle || 'تخصيص النبذة التعريفية لمنظومة «سَنَد»، وصياغة الرؤية والرسالة والأهداف الاستراتيجية التي تظهر للمستخدمين والزوار.';
  const badge = (db as any).aboutHeader?.badge || db.settings?.aboutHeaderBadge || '';
  res.json({ title, subtitle, badge });
});

app.post('/api/admin/settings/about-header', async (req, res) => {
  try {
    let body = req.body;
    if (typeof body === 'string' && body.trim()) {
      try { body = JSON.parse(body); } catch {}
    }
    const { title, subtitle, badge } = body || {};
    if (!(db as any).aboutHeader) {
      (db as any).aboutHeader = {};
    }
    if (title !== undefined) (db as any).aboutHeader.title = String(title).trim();
    if (subtitle !== undefined) (db as any).aboutHeader.subtitle = String(subtitle).trim();
    if (badge !== undefined) (db as any).aboutHeader.badge = String(badge).trim();

    if (!db.settings) db.settings = {} as any;
    if ((db as any).aboutHeader.title !== undefined) db.settings.aboutHeaderTitle = (db as any).aboutHeader.title;
    if ((db as any).aboutHeader.subtitle !== undefined) db.settings.aboutHeaderSubtitle = (db as any).aboutHeader.subtitle;
    if ((db as any).aboutHeader.badge !== undefined) db.settings.aboutHeaderBadge = (db as any).aboutHeader.badge;
    db.settings.updatedAt = new Date().toISOString();
    lastSettingsRefreshAt = Date.now();
    saveDB('branding');
    broadcastSync('system_settings');

    await Promise.race([
      saveSettingsToFirestore({
        aboutHeaderTitle: db.settings.aboutHeaderTitle,
        aboutHeaderSubtitle: db.settings.aboutHeaderSubtitle,
        aboutHeaderBadge: db.settings.aboutHeaderBadge,
        updatedAt: db.settings.updatedAt,
      } as any),
      new Promise((r) => setTimeout(r, 6000)),
    ]).catch(() => {});

    res.json({
      success: true,
      title: (db as any).aboutHeader.title,
      subtitle: (db as any).aboutHeader.subtitle,
      badge: (db as any).aboutHeader.badge,
    });
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'Failed to update about header' });
  }
});

// Admin Portal Main Header Customization (نظام الإشراف المركزي وإدارة التشريعات)
app.get('/api/admin/settings/portal-header', async (req, res) => {
  res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
  await ensureFreshSystemDocs();
  const title = (db as any).portalHeader?.title || db.settings?.portalHeaderTitle || 'نظام الإشراف المركزي وإدارة التشريعات';
  const subtitle = (db as any).portalHeader?.subtitle || db.settings?.portalHeaderSubtitle || 'مراجعة واعتماد طلبات حسابات المستفيدين الجدد، وإدارة نصوص المواد والقوانين المالية والجمركية المحقونة في قاعدة معرفة البوت.';
  res.json({ title, subtitle });
});

app.post('/api/admin/settings/portal-header', async (req, res) => {
  try {
    let body = req.body;
    if (typeof body === 'string' && body.trim()) {
      try { body = JSON.parse(body); } catch {}
    }
    const { title, subtitle } = body || {};
    if (!(db as any).portalHeader) {
      (db as any).portalHeader = {};
    }
    if (title !== undefined) (db as any).portalHeader.title = String(title).trim();
    if (subtitle !== undefined) (db as any).portalHeader.subtitle = String(subtitle).trim();

    if (!db.settings) db.settings = {} as any;
    if ((db as any).portalHeader.title !== undefined) db.settings.portalHeaderTitle = (db as any).portalHeader.title;
    if ((db as any).portalHeader.subtitle !== undefined) db.settings.portalHeaderSubtitle = (db as any).portalHeader.subtitle;
    db.settings.updatedAt = new Date().toISOString();
    lastSettingsRefreshAt = Date.now();
    saveDB('branding');
    broadcastSync('system_settings');

    await Promise.race([
      saveSettingsToFirestore({
        portalHeaderTitle: db.settings.portalHeaderTitle,
        portalHeaderSubtitle: db.settings.portalHeaderSubtitle,
        updatedAt: db.settings.updatedAt,
      } as any),
      new Promise((r) => setTimeout(r, 6000)),
    ]).catch(() => {});

    res.json({
      success: true,
      title: (db as any).portalHeader.title,
      subtitle: (db as any).portalHeader.subtitle,
    });
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'Failed to update portal header' });
  }
});

app.post('/api/admin/supervisors', async (req, res) => {
  const { name, title, bio, photoUrl, email, officialEmail, emailPassword, phone, department, order } = req.body;
  if (!name || !String(name).trim() || !title || !String(title).trim()) {
    return res.status(400).json({ error: 'اسم المشرف وصفته الرسمية مطلوبان' });
  }

  if (!db.supervisors) {
    db.supervisors = [...DEFAULT_SUPERVISORS];
  }
  
  if (!db.users) {
    db.users = [];
  }

  // Auto generate system email or use provided email
  const uniqueSuffix = Math.random().toString(36).substr(2, 4);
  const cleanNameForEmail = String(name).trim().toLowerCase().replace(/[^\w]/g, '').slice(0, 10) || 'supervisor';
  const genOfficialEmail = officialEmail && String(officialEmail).trim()
    ? String(officialEmail).trim()
    : `${cleanNameForEmail}.${uniqueSuffix}@sanadtax.ps`;
  const generatedEmail = email && String(email).trim() ? String(email).trim() : genOfficialEmail;
  const genPassword = emailPassword && String(emailPassword).trim() ? String(emailPassword).trim() : 'sanadtax' + uniqueSuffix;

  const newSupervisor: StoredSupervisor = {
    id: `sup-${Date.now()}-${uniqueSuffix}`,
    name: String(name).trim(),
    title: String(title).trim(),
    bio: String(bio || '').trim(),
    photoUrl: String(photoUrl || '').trim(),
    email: generatedEmail,
    officialEmail: genOfficialEmail,
    emailPassword: genPassword,
    phone: String(phone || '').trim(),
    department: String(department || '').trim(),
    order: Number(order) || (db.supervisors.length + 1),
    createdAt: new Date().toISOString(),
  };
  
  // Create an auth user for this supervisor
  const newSupervisorUser = {
    id: `usr-${Date.now()}-${uniqueSuffix}`,
    username: genOfficialEmail,
    password: genPassword,
    fullName: String(name).trim(),
    role: 'supervisor' as any,
    status: 'approved' as any,
    createdAt: new Date().toISOString(),
    isSubscribed: true
  };

  db.supervisors.push(newSupervisor);
  db.users.push(newSupervisorUser);
  saveDB();
  
  await Promise.all([
    saveSupervisorToFirestore(newSupervisor).catch(e => console.error('Firestore save error:', e)),
    saveUserToFirestore(newSupervisorUser).catch(e => console.error('Firestore save error:', e))
  ]);

  res.status(201).json({
    success: true,
    message: `تمت إضافة المشرف "${newSupervisor.name}" وتجهيز بريده الرسمي (${genOfficialEmail}) بنجاح. كلمة المرور: ${genPassword}`,
    supervisor: newSupervisor,
    generatedPassword: genPassword,
    supervisors: db.supervisors.sort((a, b) => (a.order || 0) - (b.order || 0)),
  });
});

app.put('/api/admin/supervisors/:id', async (req, res) => {
  const { id } = req.params;
  const { name, title, bio, photoUrl, email, officialEmail, emailPassword, phone, department, order } = req.body;

  if (!db.supervisors) {
    db.supervisors = [...DEFAULT_SUPERVISORS];
  }

  const index = db.supervisors.findIndex((s) => s.id === id);
  if (index === -1) {
    return res.status(404).json({ error: 'المشرف غير موجود' });
  }

  const existing = db.supervisors[index];
  const updated: StoredSupervisor = {
    ...existing,
    name: name !== undefined ? String(name).trim() : existing.name,
    title: title !== undefined ? String(title).trim() : existing.title,
    bio: bio !== undefined ? String(bio).trim() : existing.bio,
    photoUrl: photoUrl !== undefined ? String(photoUrl).trim() : existing.photoUrl,
    email: email !== undefined ? String(email).trim() : existing.email,
    officialEmail: officialEmail !== undefined ? String(officialEmail).trim() : existing.officialEmail,
    emailPassword: emailPassword !== undefined ? String(emailPassword).trim() : existing.emailPassword,
    phone: phone !== undefined ? String(phone).trim() : existing.phone,
    department: department !== undefined ? String(department).trim() : existing.department,
    order: order !== undefined ? Number(order) : existing.order,
  };

  db.supervisors[index] = updated;
  saveDB();
  saveSupervisorToFirestore(updated).catch(e => console.error('Firestore save error:', e));

  res.json({
    success: true,
    message: `تم تحديث بيانات المشرف وبريده الرسمي بنجاح`,
    supervisor: updated,
    supervisors: db.supervisors.sort((a, b) => (a.order || 0) - (b.order || 0)),
  });
});

app.delete('/api/admin/supervisors/:id', async (req, res) => {
  const { id } = req.params;
  if (!db.supervisors) {
    db.supervisors = [...DEFAULT_SUPERVISORS];
  }

  const index = db.supervisors.findIndex((s) => s.id === id);
  if (index === -1) {
    return res.status(404).json({ error: 'المشرف المطلوب حذفه غير موجود' });
  }

  const removed = db.supervisors[index];
  db.supervisors.splice(index, 1);
  saveDB();
  await deleteSupervisorFromFirestore(id);

  res.json({
    success: true,
    message: `تم حذف المشرف "${removed.name}" بنجاح`,
    deletedId: id,
    supervisors: db.supervisors.sort((a, b) => (a.order || 0) - (b.order || 0)),
  });
});

// ----------------------------------------------------
// Internal Mail System Endpoints (البريد والتراسل الداخلي للمشرفين والإدارة)
// ----------------------------------------------------
app.get('/api/admin/mail', (req, res) => {
  if (!(db as any).internalMail) {
    (db as any).internalMail = [...DEFAULT_INTERNAL_MAIL];
  }
  const mail = (db as any).internalMail || [];
  res.json({ mail });
});

app.post('/api/admin/mail', (req, res) => {
  if (!(db as any).internalMail) {
    (db as any).internalMail = [...DEFAULT_INTERNAL_MAIL];
  }
  const { senderId, senderName, senderEmail, senderRole, recipientId, recipientName, recipientEmail, subject, body, priority, category } = req.body || {};

  if (!subject || !String(subject).trim() || !body || !String(body).trim()) {
    return res.status(400).json({ error: 'موضوع البريد ونصه مطلوبان' });
  }

  const newMail = {
    id: `mail-${Date.now()}-${Math.random().toString(36).substring(2, 5)}`,
    senderId: senderId || 'admin',
    senderName: senderName || 'المدير العام • لوحة التحكم',
    senderEmail: senderEmail || 'admin@sanadtax.ps',
    senderRole: senderRole || 'admin',
    recipientId: recipientId || 'all',
    recipientName: recipientName || 'جميع المشرفين والخبراء',
    recipientEmail: recipientEmail || 'supervisors@sanadtax.ps',
    subject: String(subject).trim(),
    body: String(body).trim(),
    priority: priority || 'normal',
    category: category || 'إداري',
    isRead: false,
    isStarred: false,
    createdAt: new Date().toISOString(),
  };

  (db as any).internalMail.unshift(newMail);
  saveDB();

  res.status(201).json({
    success: true,
    message: 'تم إرسال البريد الإلكتروني بنجاح ✉️',
    mailItem: newMail,
    mail: (db as any).internalMail,
  });
});

app.put('/api/admin/mail/:id/read', (req, res) => {
  if (!(db as any).internalMail) {
    (db as any).internalMail = [...DEFAULT_INTERNAL_MAIL];
  }
  const { id } = req.params;
  const { isRead } = req.body;
  const item = (db as any).internalMail.find((m: any) => m.id === id);
  if (item) {
    item.isRead = isRead !== undefined ? Boolean(isRead) : true;
    saveDB();
  }
  res.json({ success: true, mail: (db as any).internalMail });
});

app.put('/api/admin/mail/:id/star', (req, res) => {
  if (!(db as any).internalMail) {
    (db as any).internalMail = [...DEFAULT_INTERNAL_MAIL];
  }
  const { id } = req.params;
  const { isStarred } = req.body;
  const item = (db as any).internalMail.find((m: any) => m.id === id);
  if (item) {
    item.isStarred = isStarred !== undefined ? Boolean(isStarred) : !item.isStarred;
    saveDB();
  }
  res.json({ success: true, mail: (db as any).internalMail });
});

app.delete('/api/admin/mail/:id', (req, res) => {
  if (!(db as any).internalMail) {
    (db as any).internalMail = [...DEFAULT_INTERNAL_MAIL];
  }
  const { id } = req.params;
  (db as any).internalMail = (db as any).internalMail.filter((m: any) => m.id !== id);
  saveDB();
  res.json({ success: true, mail: (db as any).internalMail });
});

// ----------------------------------------------------
// Related Sites Endpoints (مواقع ذات صلة)
// ----------------------------------------------------
app.get('/api/related-sites', async (req, res) => {
  res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
  await ensureFirestoreReady();
  try {
    const cloudSites = await Promise.race([
      fetchRelatedSitesFromFirestore(),
      new Promise<null>((resolve) => setTimeout(() => resolve(null), 2000)),
    ]);
    if (cloudSites && Array.isArray(cloudSites)) {
      db.relatedSites = cloudSites.filter((s) => s && s.id !== 'site-1790978648970-0e3w' && s.title !== 'rgr');
    }
  } catch {}
  if (!db.relatedSites) {
    db.relatedSites = [...DEFAULT_RELATED_SITES];
  }
  res.json({ relatedSites: db.relatedSites });
});

// Get all related site categories with counts
app.get('/api/related-sites/categories', async (req, res) => {
  res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
  await ensureFirestoreReady();
  try {
    const cloudSites = await Promise.race([
      fetchRelatedSitesFromFirestore(),
      new Promise<null>((resolve) => setTimeout(() => resolve(null), 2000)),
    ]);
    if (cloudSites && Array.isArray(cloudSites)) {
      db.relatedSites = cloudSites.filter((s) => s && s.id !== 'site-1790978648970-0e3w' && s.title !== 'rgr');
    }
  } catch {}
  if (!db.relatedSites) {
    db.relatedSites = [...DEFAULT_RELATED_SITES];
  }
  if (!db.relatedSiteCategories) {
    db.relatedSiteCategories = Array.from(
      new Set(db.relatedSites.map((s) => s.category).filter(Boolean))
    );
  }

  const counts: Record<string, number> = {};
  db.relatedSites.forEach((site) => {
    const cat = (site.category && site.category.trim()) || 'عام';
    counts[cat] = (counts[cat] || 0) + 1;
  });

  const allNames = new Set<string>([...db.relatedSiteCategories, ...Object.keys(counts)]);
  const categories = Array.from(allNames)
    .filter(Boolean)
    .map((name) => ({
      name,
      count: counts[name] || 0,
    }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, 'ar'));

  res.json({ categories });
});

// Add new related site category
app.post('/api/admin/related-sites/categories', async (req, res) => {
  const { name } = req.body;
  if (!name || !String(name).trim()) {
    return res.status(400).json({ error: 'يرجى إدخال اسم التصنيف' });
  }
  const cleanName = String(name).trim();

  if (!db.relatedSiteCategories) {
    db.relatedSiteCategories = Array.from(
      new Set((db.relatedSites || DEFAULT_RELATED_SITES).map((s) => s.category).filter(Boolean))
    );
  }

  if (db.relatedSiteCategories.includes(cleanName)) {
    return res.status(400).json({ error: 'هذا التصنيف موجود مسبقاً' });
  }

  db.relatedSiteCategories.push(cleanName);
  saveDB();

  res.status(201).json({
    success: true,
    message: `تمت إضافة تصنيف "${cleanName}" بنجاح`,
    category: cleanName,
    categories: db.relatedSiteCategories,
  });
});

// Rename related site category (updates all sites in this category)
app.put('/api/admin/related-sites/categories/rename', async (req, res) => {
  const { oldName, newName } = req.body;
  if (!oldName || !newName || !String(newName).trim()) {
    return res.status(400).json({ error: 'الاسم الحالي والاسم الجديد كلاهما مطلوبان' });
  }

  const cleanOld = String(oldName).trim();
  const cleanNew = String(newName).trim();

  if (!db.relatedSites) {
    db.relatedSites = [...DEFAULT_RELATED_SITES];
  }
  if (!db.relatedSiteCategories) {
    db.relatedSiteCategories = Array.from(
      new Set(db.relatedSites.map((s) => s.category).filter(Boolean))
    );
  }

  let updatedCount = 0;
  for (let i = 0; i < db.relatedSites.length; i++) {
    if (db.relatedSites[i].category === cleanOld) {
      db.relatedSites[i].category = cleanNew;
      updatedCount++;
      saveRelatedSiteToFirestore(db.relatedSites[i]).catch(e => console.error('Firestore save error:', e));
    }
  }

  db.relatedSiteCategories = db.relatedSiteCategories.map((c) => (c === cleanOld ? cleanNew : c));
  if (!db.relatedSiteCategories.includes(cleanNew)) {
    db.relatedSiteCategories.push(cleanNew);
  }

  saveDB();

  res.json({
    success: true,
    message: `تم تغيير مسمى التصنيف إلى "${cleanNew}" وتحديث ${updatedCount} موقع مرتبط به بنجاح`,
    updatedCount,
    relatedSites: db.relatedSites,
  });
});

// Delete related site category
app.delete('/api/admin/related-sites/categories/:name', async (req, res) => {
  const { name } = req.params;
  const decodedName = decodeURIComponent(name).trim();

  if (!db.relatedSiteCategories) {
    db.relatedSiteCategories = Array.from(
      new Set((db.relatedSites || DEFAULT_RELATED_SITES).map((s) => s.category).filter(Boolean))
    );
  }

  db.relatedSiteCategories = db.relatedSiteCategories.filter((c) => c !== decodedName);
  saveDB();

  res.json({
    success: true,
    message: `تم حذف التصنيف "${decodedName}" بنجاح`,
    categories: db.relatedSiteCategories,
  });
});

app.post('/api/admin/related-sites', async (req, res, next) => {
  try {
  const { title, description, url, category, iconType, isOfficial } = req.body;
  if (!title || !String(title).trim() || !url || !String(url).trim()) {
    return res.status(400).json({ error: 'اسم الموقع ورابطه مطلوبان' });
  }

  if (!db.relatedSites) {
    db.relatedSites = [...DEFAULT_RELATED_SITES];
  }
  if (!db.relatedSiteCategories) {
    db.relatedSiteCategories = Array.from(
      new Set(db.relatedSites.map((s) => s.category).filter(Boolean))
    );
  }

  const assignedCategory = String(category || 'خدمات حكومية').trim();
  if (assignedCategory && !db.relatedSiteCategories.includes(assignedCategory)) {
    db.relatedSiteCategories.push(assignedCategory);
  }

  const newSite: StoredRelatedSite = {
    id: `site-${Date.now()}-${Math.random().toString(36).substr(2, 4)}`,
    title: String(title).trim(),
    description: String(description || '').trim(),
    url: String(url).trim(),
    category: assignedCategory,
    iconType: String(iconType || 'globe').trim(),
    isOfficial: isOfficial !== false,
    createdAt: new Date().toISOString(),
  };

  db.relatedSites.push(newSite);
  saveDB();
  saveRelatedSiteToFirestore(newSite).catch(e => console.error('Firestore save error:', e));

  res.status(201).json({
    success: true,
    message: `تمت إضافة الموقع "${newSite.title}" بنجاح`,
    site: newSite,
    relatedSites: db.relatedSites,
  });
  } catch (err: any) { next(err); }
});
app.put('/api/admin/related-sites/:id', async (req, res) => {
  const { id } = req.params;
  const { title, description, url, category, iconType, isOfficial } = req.body;

  if (!db.relatedSites) {
    db.relatedSites = [...DEFAULT_RELATED_SITES];
  }
  if (!db.relatedSiteCategories) {
    db.relatedSiteCategories = Array.from(
      new Set(db.relatedSites.map((s) => s.category).filter(Boolean))
    );
  }

  const index = db.relatedSites.findIndex((s) => s.id === id);
  if (index === -1) {
    return res.status(404).json({ error: 'الموقع غير موجود' });
  }

  const assignedCategory = category !== undefined ? String(category).trim() : db.relatedSites[index].category;
  if (assignedCategory && !db.relatedSiteCategories.includes(assignedCategory)) {
    db.relatedSiteCategories.push(assignedCategory);
  }

  const existing = db.relatedSites[index];
  const updated: StoredRelatedSite = {
    ...existing,
    title: title !== undefined ? String(title).trim() : existing.title,
    description: description !== undefined ? String(description).trim() : existing.description,
    url: url !== undefined ? String(url).trim() : existing.url,
    category: assignedCategory,
    iconType: iconType !== undefined ? String(iconType).trim() : existing.iconType,
    isOfficial: isOfficial !== undefined ? Boolean(isOfficial) : existing.isOfficial,
  };

  db.relatedSites[index] = updated;
  saveDB();
  saveRelatedSiteToFirestore(updated).catch(e => console.error('Firestore save error:', e));

  res.json({
    success: true,
    message: `تم تحديث بيانات الموقع "${updated.title}" بنجاح`,
    site: updated,
    relatedSites: db.relatedSites,
  });
});

app.delete('/api/admin/related-sites/:id', async (req, res) => {
  const { id } = req.params;
  if (!db.relatedSites) {
    db.relatedSites = [...DEFAULT_RELATED_SITES];
  }

  const index = db.relatedSites.findIndex((s) => s.id === id);
  if (index === -1) {
    return res.status(404).json({ error: 'الموقع المطلوب حذفه غير موجود' });
  }

  const removed = db.relatedSites[index];
  db.relatedSites.splice(index, 1);
  saveDB();
  await deleteRelatedSiteFromFirestore(id);

  res.json({
    success: true,
    message: `تم حذف الموقع "${removed.title}" بنجاح`,
    deletedId: id,
    relatedSites: db.relatedSites,
  });
});

// ----------------------------------------------------
// Partners Endpoints (شركاؤنا - المؤسسات الشريكة)
// ----------------------------------------------------
app.get('/api/partners', async (req, res) => {
  res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
  await ensureFirestoreReady();
  try {
    const cloudPartners = await Promise.race([
      fetchPartnersFromFirestore(),
      new Promise<null>((resolve) => setTimeout(() => resolve(null), 2000)),
    ]);
    if (cloudPartners && Array.isArray(cloudPartners)) {
      db.partners = cloudPartners;
    }
  } catch {}

  if (!db.partners) {
    db.partners = [...DEFAULT_PARTNERS];
  }
  const sorted = [...db.partners].sort((a, b) => (a.order || 0) - (b.order || 0));
  res.json({ partners: sorted });
});

app.post('/api/admin/partners', async (req, res, next) => {
  try {
  const { name, description, category, partnershipType, logoUrl, websiteUrl, order, isActive } = req.body;
  if (!name || !String(name).trim()) {
    return res.status(400).json({ error: 'اسم المؤسسة أو الشريك مطلوب' });
  }

  if (!db.partners) {
    db.partners = [...DEFAULT_PARTNERS];
  }

  const newPartner: StoredPartner = {
    id: `partner-${Date.now()}-${Math.random().toString(36).substr(2, 4)}`,
    name: String(name).trim(),
    description: String(description || '').trim(),
    category: String(category || 'مؤسسات شريكة').trim(),
    partnershipType: String(partnershipType || 'شريك استراتيجي').trim(),
    logoUrl: String(logoUrl || '').trim(),
    websiteUrl: String(websiteUrl || '').trim(),
    order: typeof order === 'number' ? order : db.partners.length + 1,
    isActive: isActive !== false,
    createdAt: new Date().toISOString(),
  };

  db.partners.push(newPartner);
  saveDB();
  savePartnerToFirestore(newPartner).catch(e => console.error('Firestore save error:', e));

  res.status(201).json({
    success: true,
    message: `تمت إضافة المؤسسة الشريكة "${newPartner.name}" بنجاح`,
    partner: newPartner,
    partners: db.partners,
  });
  } catch (err: any) { next(err); }
});
app.put('/api/admin/partners/:id', async (req, res) => {
  const { id } = req.params;
  const { name, description, category, partnershipType, logoUrl, websiteUrl, order, isActive } = req.body;

  if (!db.partners) {
    db.partners = [...DEFAULT_PARTNERS];
  }

  const index = db.partners.findIndex((p) => p.id === id);
  if (index === -1) {
    return res.status(404).json({ error: 'المؤسسة الشريكة غير موجودة' });
  }

  const existing = db.partners[index];
  const updated: StoredPartner = {
    ...existing,
    name: name !== undefined ? String(name).trim() : existing.name,
    description: description !== undefined ? String(description).trim() : existing.description,
    category: category !== undefined ? String(category).trim() : existing.category,
    partnershipType: partnershipType !== undefined ? String(partnershipType).trim() : existing.partnershipType,
    logoUrl: logoUrl !== undefined ? String(logoUrl).trim() : existing.logoUrl,
    websiteUrl: websiteUrl !== undefined ? String(websiteUrl).trim() : existing.websiteUrl,
    order: order !== undefined ? Number(order) : existing.order,
    isActive: isActive !== undefined ? Boolean(isActive) : existing.isActive,
  };

  db.partners[index] = updated;
  saveDB();
  savePartnerToFirestore(updated).catch(e => console.error('Firestore save error:', e));

  res.json({
    success: true,
    message: `تم تحديث بيانات المؤسسة الشريكة "${updated.name}" بنجاح`,
    partner: updated,
    partners: db.partners,
  });
});

app.delete('/api/admin/partners/:id', async (req, res) => {
  const { id } = req.params;
  if (!db.partners) {
    db.partners = [...DEFAULT_PARTNERS];
  }

  const index = db.partners.findIndex((p) => p.id === id);
  if (index === -1) {
    return res.status(404).json({ error: 'المؤسسة الشريكة غير موجودة' });
  }

  const removed = db.partners[index];
  db.partners.splice(index, 1);
  saveDB();
  await deletePartnerFromFirestore(id);

  res.json({
    success: true,
    message: `تم حذف المؤسسة الشريكة "${removed.name}" بنجاح`,
    deletedId: id,
    partners: db.partners,
  });
});

// ----------------------------------------------------
// Subscription Plans Management Endpoints (إدارة باقات وخطط الاشتراك)
// ----------------------------------------------------
app.get('/api/subscription-plans', async (req, res) => {
  res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
  await ensureFirestoreReady();
  try {
    const cloudPlans = await Promise.race([
      fetchSubscriptionPlansFromFirestore(),
      new Promise<null>((resolve) => setTimeout(() => resolve(null), 2000)),
    ]);
    if (cloudPlans && Array.isArray(cloudPlans)) {
      db.subscriptionPlans = cloudPlans.filter((p) => p && p.id !== 'plan-1790971519128-uybr' && p.name !== 'الاحتراف');
    }
  } catch {}
  if (db.subscriptionPlans === undefined) {
    db.subscriptionPlans = [...DEFAULT_SUBSCRIPTION_PLANS];
  }
  const all = req.query.all === 'true';
  const plans = (db.subscriptionPlans || [])
    .filter((p) => all || p.isActive !== false)
    .sort((a, b) => (a.order || 0) - (b.order || 0));
  res.json({ plans });
});

app.post('/api/admin/subscription-plans', async (req, res, next) => {
  try {
    const {
      name,
      badge,
      price,
      currency,
      billingPeriod,
      description,
      features,
      notIncludedFeatures,
      isPopular,
      buttonText,
      buttonActionType,
      buttonLink,
      whatsappCustomMessage,
      order,
      isActive,
    } = req.body;

    if (!name || !String(name).trim()) {
      return res.status(400).json({ error: 'اسم خطة الاشتراك مطلوب' });
    }

    if (!db.subscriptionPlans) {
      db.subscriptionPlans = [];
    }

    const newPlan: StoredSubscriptionPlan = {
      id: `plan-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
      name: String(name).trim(),
      badge: badge ? String(badge).trim() : '',
      price: price !== undefined && price !== '' ? (isNaN(Number(price)) ? String(price).trim() : Number(price)) : 0,
      currency: currency ? String(currency).trim() : '₪',
      billingPeriod: billingPeriod ? String(billingPeriod).trim() : 'شهرياً',
      description: description ? String(description).trim() : '',
      features: Array.isArray(features) ? features.filter((f: any) => Boolean(String(f).trim())).map((f: any) => String(f).trim()) : [],
      notIncludedFeatures: Array.isArray(notIncludedFeatures) ? notIncludedFeatures.filter((f: any) => Boolean(String(f).trim())).map((f: any) => String(f).trim()) : [],
      isPopular: Boolean(isPopular),
      buttonText: buttonText ? String(buttonText).trim() : 'اشترك الآن',
      buttonActionType: buttonActionType || 'register',
      buttonLink: buttonLink ? String(buttonLink).trim() : '',
      whatsappCustomMessage: whatsappCustomMessage ? String(whatsappCustomMessage).trim() : '',
      order: typeof order === 'number' ? order : db.subscriptionPlans.length + 1,
      isActive: isActive !== false,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    db.subscriptionPlans.push(newPlan);
    db.subscriptionPlans.sort((a, b) => (a.order || 0) - (b.order || 0));
    saveDB();
    saveSubscriptionPlanToFirestore(newPlan).catch((e) => console.error('Firestore save plan error:', e));

    res.status(201).json({
      success: true,
      message: `تمت إضافة خطة الاشتراك "${newPlan.name}" بنجاح`,
      plan: newPlan,
      plans: db.subscriptionPlans,
    });
  } catch (err: any) {
    next(err);
  }
});

app.put('/api/admin/subscription-plans/:id', async (req, res, next) => {
  try {
    const { id } = req.params;
    const {
      name,
      badge,
      price,
      currency,
      billingPeriod,
      description,
      features,
      notIncludedFeatures,
      isPopular,
      buttonText,
      buttonActionType,
      buttonLink,
      whatsappCustomMessage,
      order,
      isActive,
    } = req.body;

    if (!db.subscriptionPlans) {
      db.subscriptionPlans = [];
    }

    const index = db.subscriptionPlans.findIndex((p) => p.id === id);
    if (index === -1) {
      return res.status(404).json({ error: 'خطة الاشتراك غير موجودة' });
    }

    const existing = db.subscriptionPlans[index];
    const updated: StoredSubscriptionPlan = {
      ...existing,
      name: name !== undefined ? String(name).trim() : existing.name,
      badge: badge !== undefined ? String(badge).trim() : existing.badge,
      price: price !== undefined && price !== '' ? (isNaN(Number(price)) ? String(price).trim() : Number(price)) : existing.price,
      currency: currency !== undefined ? String(currency).trim() : existing.currency,
      billingPeriod: billingPeriod !== undefined ? String(billingPeriod).trim() : existing.billingPeriod,
      description: description !== undefined ? String(description).trim() : existing.description,
      features: Array.isArray(features) ? features.filter((f: any) => Boolean(String(f).trim())).map((f: any) => String(f).trim()) : existing.features,
      notIncludedFeatures: Array.isArray(notIncludedFeatures) ? notIncludedFeatures.filter((f: any) => Boolean(String(f).trim())).map((f: any) => String(f).trim()) : existing.notIncludedFeatures,
      isPopular: isPopular !== undefined ? Boolean(isPopular) : existing.isPopular,
      buttonText: buttonText !== undefined ? String(buttonText).trim() : existing.buttonText,
      buttonActionType: buttonActionType !== undefined ? buttonActionType : existing.buttonActionType,
      buttonLink: buttonLink !== undefined ? String(buttonLink).trim() : existing.buttonLink,
      whatsappCustomMessage: whatsappCustomMessage !== undefined ? String(whatsappCustomMessage).trim() : existing.whatsappCustomMessage,
      order: order !== undefined ? Number(order) : existing.order,
      isActive: isActive !== undefined ? Boolean(isActive) : existing.isActive,
      updatedAt: new Date().toISOString(),
    };

    db.subscriptionPlans[index] = updated;
    db.subscriptionPlans.sort((a, b) => (a.order || 0) - (b.order || 0));
    saveDB();
    saveSubscriptionPlanToFirestore(updated).catch((e) => console.error('Firestore update plan error:', e));

    res.json({
      success: true,
      message: `تم تحديث خطة الاشتراك "${updated.name}" بنجاح`,
      plan: updated,
      plans: db.subscriptionPlans,
    });
  } catch (err: any) {
    next(err);
  }
});

app.delete('/api/admin/subscription-plans/:id', async (req, res, next) => {
  try {
    const { id } = req.params;
    if (!db.subscriptionPlans) {
      db.subscriptionPlans = [];
    }

    const index = db.subscriptionPlans.findIndex((p) => p.id === id);
    let removedName = id;
    if (index !== -1) {
      removedName = db.subscriptionPlans[index].name;
      db.subscriptionPlans.splice(index, 1);
      saveDB();
    }
    
    // Delete from Firestore directly
    try {
      await deleteSubscriptionPlanFromFirestore(id);
    } catch (e) {
      console.warn('Delete plan firestore notice:', e);
    }

    res.json({
      success: true,
      message: `تم حذف خطة الاشتراك "${removedName}" بنجاح`,
      deletedId: id,
      plans: db.subscriptionPlans,
    });
  } catch (err: any) {
    next(err);
  }
});

// Reorder subscription plans
app.post('/api/admin/subscription-plans/reorder', async (req, res, next) => {
  try {
    const { orderMap } = req.body;
    if (!db.subscriptionPlans) {
      db.subscriptionPlans = [...DEFAULT_SUBSCRIPTION_PLANS];
    }

    if (Array.isArray(orderMap)) {
      orderMap.forEach((id: string, index: number) => {
        const plan = db.subscriptionPlans!.find((p) => p.id === id);
        if (plan) plan.order = index + 1;
      });
    } else if (orderMap && typeof orderMap === 'object') {
      Object.keys(orderMap).forEach((id) => {
        const plan = db.subscriptionPlans!.find((p) => p.id === id);
        if (plan) plan.order = Number(orderMap[id]);
      });
    }

    db.subscriptionPlans.sort((a, b) => (a.order || 0) - (b.order || 0));
    saveDB();
    Promise.all(db.subscriptionPlans.map((p) => saveSubscriptionPlanToFirestore(p))).catch((e) =>
      console.error('Firestore reorder plans error:', e)
    );

    res.json({
      success: true,
      message: 'تم حفظ ترتيب خطط الاشتراك بنجاح',
      plans: db.subscriptionPlans,
    });
  } catch (err: any) {
    next(err);
  }
});

// Reset subscription plans to defaults
app.post('/api/admin/subscription-plans/reset', async (req, res, next) => {
  try {
    db.subscriptionPlans = [...DEFAULT_SUBSCRIPTION_PLANS];
    saveDB();
    Promise.all(db.subscriptionPlans.map((p) => saveSubscriptionPlanToFirestore(p))).catch((e) =>
      console.error('Firestore reset plans error:', e)
    );

    res.json({
      success: true,
      message: 'تمت استعادة خطط الاشتراك الافتراضية بنجاح',
      plans: db.subscriptionPlans,
    });
  } catch (err: any) {
    next(err);
  }
});

// Reset Branding to Default
app.post('/api/admin/settings/branding/reset', async (req, res) => {
  try {
    if (!db.settings) {
      db.settings = {
        autoApproveNewUsers: true,
        defaultTrialDays: 7,
        trialPolicyEnabled: true,
        ...DEFAULT_BRANDING,
      };
    }

    Object.assign(db.settings, DEFAULT_BRANDING);
    db.settings.updatedAt = new Date().toISOString();
    lastSettingsRefreshAt = Date.now();
    saveDB('branding');
    broadcastSync('system_settings');

    try {
      await Promise.race([
        saveSettingsToFirestore({
          autoApproveNewUsers: db.settings.autoApproveNewUsers !== false,
          defaultTrialDays: db.settings.defaultTrialDays || 7,
          trialPolicyEnabled: db.settings.trialPolicyEnabled !== false,
          ...DEFAULT_BRANDING,
          updatedAt: db.settings.updatedAt,
        }),
        new Promise((_, reject) => setTimeout(() => reject(new Error('Firestore reset timed out')), 8000)),
      ]);
    } catch (fsErr) {
      console.warn('Firestore branding reset notice:', fsErr);
    }

    res.json({
      success: true,
      message: 'تم استعادة الاسم والشعار الافتراضي للسيستم بنجاح.',
      branding: buildBrandingPayload(db.settings),
    });
  } catch (err: any) {
    console.error('Branding reset error:', err);
    res.status(500).json({ error: 'خطأ أثناء استعادة الإعدادات: ' + (err?.message || 'خطأ غير معروف') });
  }
});

// Update Platform About Content (Overview, Vision, Mission, Custom Sections)
app.post('/api/admin/settings/about', async (req, res) => {
  try {
    let body = req.body;
    if (typeof body === 'string' && body.trim()) {
      try {
        body = JSON.parse(body);
      } catch {}
    }
    const {
      pageHeaderTitle,
      pageHeaderBadge,
      pageHeaderSubtitle,
      overviewTitle,
      overviewContent,
      visionTitle,
      visionContent,
      missionTitle,
      missionContent,
      customSections,
    } = body || {};

    const current = db.platformAbout || DEFAULT_PLATFORM_ABOUT;
    const effectiveOverviewContent = (overviewContent && String(overviewContent).trim()) || current.overviewContent;

    const updatedAbout: StoredPlatformAbout = {
      ...current,
      pageHeaderTitle: (pageHeaderTitle !== undefined ? String(pageHeaderTitle).trim() : current.pageHeaderTitle) || DEFAULT_PLATFORM_ABOUT.pageHeaderTitle,
      pageHeaderBadge: (pageHeaderBadge !== undefined ? String(pageHeaderBadge).trim() : current.pageHeaderBadge) || DEFAULT_PLATFORM_ABOUT.pageHeaderBadge,
      pageHeaderSubtitle: (pageHeaderSubtitle !== undefined ? String(pageHeaderSubtitle).trim() : current.pageHeaderSubtitle) || DEFAULT_PLATFORM_ABOUT.pageHeaderSubtitle,
      overviewTitle: (overviewTitle && String(overviewTitle).trim()) || current.overviewTitle || DEFAULT_PLATFORM_ABOUT.overviewTitle,
      overviewContent: effectiveOverviewContent,
      visionTitle: (visionTitle && String(visionTitle).trim()) || current.visionTitle || DEFAULT_PLATFORM_ABOUT.visionTitle,
      visionContent: (visionContent && String(visionContent).trim()) || current.visionContent || DEFAULT_PLATFORM_ABOUT.visionContent,
      missionTitle: (missionTitle && String(missionTitle).trim()) || current.missionTitle || DEFAULT_PLATFORM_ABOUT.missionTitle,
      missionContent: (missionContent && String(missionContent).trim()) || current.missionContent || DEFAULT_PLATFORM_ABOUT.missionContent,
      customSections: Array.isArray(customSections) ? customSections : (current.customSections || []),
      updatedAt: new Date().toISOString(),
    };

    db.platformAbout = updatedAbout;
    lastSettingsRefreshAt = Date.now();
    saveDB('platform_about');
    broadcastSync('system_settings');

    try {
      await Promise.race([
        savePlatformAboutToFirestore(updatedAbout),
        new Promise((_, reject) => setTimeout(() => reject(new Error('Firestore about timed out')), 8000)),
      ]);
    } catch (fsErr) {
      console.warn('Firestore about sync notice:', fsErr);
    }

    res.json({
      success: true,
      message: 'تم حفظ وتحديث محتوى «عن المنصة والرؤية والرسالة» بنجاح في قاعدة البيانات السحابية.',
      platformAbout: updatedAbout,
    });
  } catch (err: any) {
    console.error('About update error:', err);
    res.status(500).json({ error: 'خطأ داخلي في الخادم أثناء حفظ بيانات عن المنصة: ' + (err?.message || 'خطأ غير معروف') });
  }
});

// Reset Platform About to Default
app.post('/api/admin/settings/about/reset', async (req, res) => {
  try {
    db.platformAbout = { ...DEFAULT_PLATFORM_ABOUT, updatedAt: new Date().toISOString() };
    lastSettingsRefreshAt = Date.now();
    saveDB('platform_about');
    broadcastSync('system_settings');

    try {
      await Promise.race([
        savePlatformAboutToFirestore(db.platformAbout),
        new Promise((_, reject) => setTimeout(() => reject(new Error('Firestore about reset timed out')), 8000)),
      ]);
    } catch (fsErr) {
      console.warn('Firestore about reset notice:', fsErr);
    }

    res.json({
      success: true,
      message: 'تم استعادة المحتوى الافتراضي لـ «عن المنصة والرؤية والرسالة» بنجاح.',
      platformAbout: db.platformAbout,
    });
  } catch (err: any) {
    console.error('About reset error:', err);
    res.status(500).json({ error: 'خطأ أثناء استعادة محتوى عن المنصة: ' + (err?.message || 'خطأ غير معروف') });
  }
});

// Update Contact Us Info (WhatsApp numbers, Email, Phone, Address, Hours)
app.post('/api/admin/settings/contact', async (req, res) => {
  try {
    let body = req.body;
    if (typeof body === 'string' && body.trim()) {
      try {
        body = JSON.parse(body);
      } catch {}
    }
    const {
      whatsappNumbers,
      email,
      secondaryEmail,
      phoneNumbers,
      workHours,
      address,
      notes,
    } = body || {};

    const current = db.contactInfo || DEFAULT_CONTACT_INFO;

    const updatedContact: StoredContactInfo = {
      whatsappNumbers: Array.isArray(whatsappNumbers)
        ? whatsappNumbers.map((item: any, index: number) => ({
            id: item.id || `wa-${Date.now()}-${index}`,
            name: String(item.name || '').trim(),
            number: String(item.number || '').trim(),
            description: item.description ? String(item.description).trim() : '',
          }))
        : current.whatsappNumbers,
      email: email !== undefined ? String(email).trim() : current.email,
      secondaryEmail: secondaryEmail !== undefined ? String(secondaryEmail).trim() : (current.secondaryEmail || ''),
      phoneNumbers: Array.isArray(phoneNumbers)
        ? phoneNumbers.map((p: any, index: number) => ({
            id: p.id || `ph-${Date.now()}-${index}`,
            name: String(p.name || '').trim(),
            number: String(p.number || '').trim(),
          }))
        : (current.phoneNumbers || []),
      workHours: workHours !== undefined ? String(workHours).trim() : current.workHours,
      address: address !== undefined ? String(address).trim() : current.address,
      notes: notes !== undefined ? String(notes).trim() : current.notes,
      updatedAt: new Date().toISOString(),
    };

    db.contactInfo = updatedContact;
    lastSettingsRefreshAt = Date.now();
    saveDB('contact_info');
    broadcastSync('system_settings');

    try {
      await Promise.race([
        saveContactInfoToFirestore(updatedContact),
        new Promise((_, reject) => setTimeout(() => reject(new Error('Firestore contact timed out')), 8000)),
      ]);
    } catch (fsErr) {
      console.warn('Firestore contact sync notice:', fsErr);
    }

    res.json({
      success: true,
      message: 'تم حفظ وتحديث بيانات التواصل وأرقام الواتساب بنجاح في قاعدة البيانات السحابية.',
      contactInfo: updatedContact,
    });
  } catch (err: any) {
    console.error('Contact update error:', err);
    res.status(500).json({ error: 'خطأ أثناء تحديث بيانات التواصل: ' + (err?.message || 'خطأ غير معروف') });
  }
});

// Reset Contact Info to Default
app.post('/api/admin/settings/contact/reset', async (req, res) => {
  try {
    db.contactInfo = { ...DEFAULT_CONTACT_INFO, updatedAt: new Date().toISOString() };
    lastSettingsRefreshAt = Date.now();
    saveDB('contact_info');
    broadcastSync('system_settings');

    try {
      await Promise.race([
        saveContactInfoToFirestore(db.contactInfo),
        new Promise((_, reject) => setTimeout(() => reject(new Error('Firestore contact reset timed out')), 8000)),
      ]);
    } catch (fsErr) {
      console.warn('Firestore contact reset notice:', fsErr);
    }

    res.json({
      success: true,
      message: 'تمت استعادة بيانات التواصل الافتراضية بنجاح.',
      contactInfo: db.contactInfo,
    });
  } catch (err: any) {
    console.error('Contact reset error:', err);
    res.status(500).json({ error: 'خطأ أثناء استعادة بيانات التواصل: ' + (err?.message || 'خطأ غير معروف') });
  }
});

// Update default trial days setting
app.post('/api/admin/settings/trial', async (req, res) => {
  try {
    let body = req.body;
    if (typeof body === 'string' && body.trim()) {
      try {
        body = JSON.parse(body);
      } catch {}
    }
    const { defaultTrialDays } = body || {};
    const days = parseInt(String(defaultTrialDays), 10);
    if (isNaN(days) || days < 1) {
      return res.status(400).json({ error: 'يرجى إدخال عدد أيام تجريبية صالح (يوم واحد على الأقل)' });
    }

    if (!db.settings) {
      db.settings = { autoApproveNewUsers: true, defaultTrialDays: 7, trialPolicyEnabled: true };
    }
    db.settings.defaultTrialDays = days;
    db.settings.updatedAt = new Date().toISOString();
    lastSettingsRefreshAt = Date.now();
    saveDB('settings');
    broadcastSync('system_settings');

    try {
      await Promise.race([
        saveSettingsToFirestore({
          autoApproveNewUsers: db.settings.autoApproveNewUsers !== false,
          defaultTrialDays: days,
          trialPolicyEnabled: db.settings.trialPolicyEnabled !== false,
          updatedAt: db.settings.updatedAt,
        }),
        new Promise((_, reject) => setTimeout(() => reject(new Error('Firestore trial timed out')), 8000)),
      ]);
    } catch (fsErr) {
      console.warn('Firestore trial sync notice:', fsErr);
    }

    res.json({
      success: true,
      defaultTrialDays: days,
      message: `تم تحديد الفترة التجريبية الافتراضية للحسابات الجديدة إلى ${days} أيام بنجاح وحفظها سحابياً.`,
    });
  } catch (err: any) {
    console.error('Trial update error:', err);
    res.status(500).json({ error: 'خطأ أثناء تحديث الفترة التجريبية: ' + (err?.message || 'خطأ غير معروف') });
  }
});

// Update auto-approve setting
app.post('/api/admin/settings/auto-approve', async (req, res) => {
  try {
    let body = req.body;
    if (typeof body === 'string' && body.trim()) {
      try {
        body = JSON.parse(body);
      } catch {}
    }
    const { enabled } = body || {};
    if (!db.settings) {
      db.settings = { autoApproveNewUsers: true, defaultTrialDays: 7, trialPolicyEnabled: true };
    }
    db.settings.autoApproveNewUsers = Boolean(enabled);
    db.settings.updatedAt = new Date().toISOString();
    lastSettingsRefreshAt = Date.now();
    saveDB('settings');
    broadcastSync('system_settings');

    try {
      await Promise.race([
        saveSettingsToFirestore({
          autoApproveNewUsers: db.settings.autoApproveNewUsers,
          defaultTrialDays: db.settings.defaultTrialDays || 7,
          trialPolicyEnabled: db.settings.trialPolicyEnabled !== false,
          updatedAt: db.settings.updatedAt,
        }),
        new Promise((_, reject) => setTimeout(() => reject(new Error('Firestore auto-approve timed out')), 8000)),
      ]);
    } catch (fsErr) {
      console.warn('Firestore auto-approve sync notice:', fsErr);
    }

    res.json({
      success: true,
      autoApprove: db.settings.autoApproveNewUsers,
      message: db.settings.autoApproveNewUsers
        ? 'تم تفعيل نظام القبول التلقائي للحسابات الجديدة بنجاح'
        : 'تم إيقاف نظام القبول التلقائي (الموافقة اليدوية مطلوبة للحسابات الجديدة)',
    });
  } catch (err: any) {
    console.error('Auto-approve update error:', err);
    res.status(500).json({ error: 'خطأ أثناء تحديث إعداد القبول التلقائي: ' + (err?.message || 'خطأ غير معروف') });
  }
});

// Supervisor Access Control Middleware: Supervisors are strictly prohibited from viewing or managing subscribers
app.use('/api/admin/users', (req, res, next) => {
  const roleHeader = (req.headers['x-admin-role'] || req.query.role || '') as string;
  if (roleHeader === 'supervisor') {
    return res.status(403).json({ error: 'غير مصرح للمشرف بالاطلاع على أو إدارة بيانات المشتركين', users: [] });
  }
  next();
});

// Auto-Approve ALL Pending Users at once
app.post('/api/admin/users/auto-approve-all', async (req, res) => {
  const pendingUsers = db.users.filter((u) => u.status === 'pending');
  const now = new Date();
  const defaultDays = db.settings?.defaultTrialDays || 7;

  for (const user of pendingUsers) {
    user.status = 'approved';
    user.reviewedAt = now.toISOString();
    user.subscriptionStatus = 'trial';
    user.trialDays = defaultDays;
    user.trialStartedAt = now.toISOString();
    user.trialEndsAt = new Date(now.getTime() + defaultDays * 24 * 60 * 60 * 1000).toISOString();

    updateUserInFirestore(user.id, {
      status: 'approved',
      reviewedAt: user.reviewedAt,
      subscriptionStatus: 'trial',
      trialDays: defaultDays,
      trialStartedAt: user.trialStartedAt,
      trialEndsAt: user.trialEndsAt,
    }).catch((err) => {
      console.error('Firestore bulk update error:', err);
    });
  }
  saveDB();
  const safeUsers = db.users.map(toSafeUser);
  res.json({
    success: true,
    count: pendingUsers.length,
    message: `تم قبول واعتماد جميع الطلبات المعلقة (${pendingUsers.length}) بنجاح وتفعيل الفترة التجريبية (${defaultDays} أيام)!`,
    users: safeUsers,
  });
});

// Get all users with real-time trial and subscription calculations (Admin view with credentials)
app.get('/api/admin/users', async (req, res) => {
  const roleHeader = (req.headers['x-admin-role'] || req.query.role || '') as string;
  if (roleHeader === 'supervisor') {
    return res.status(403).json({ error: 'غير مصرح للمشرف بالاطلاع على قائمة المشتركين', users: [] });
  }

  try {
    if (!db.users || db.users.length === 0) {
      const cloudUsers = await fetchUsersFromFirestore();
      if (cloudUsers && Array.isArray(cloudUsers) && cloudUsers.length > 0) {
        db.users = cloudUsers;
      } else {
        db.users = [...PERSISTENT_USERS_SEED];
      }
    }
  } catch (err) {
    console.error('Error ensuring users for /api/admin/users:', err);
    if (!db.users || db.users.length === 0) {
      db.users = [...PERSISTENT_USERS_SEED];
    }
  }
  const adminUsers = (db.users || []).map(toAdminUser);
  res.json({ users: adminUsers });
});

// Get a single user by username (for real-time sync of current user status)
app.get('/api/users/by-username/:username', (req, res) => {
  const username = req.params.username;
  const user = db.users.find(u => u && isMatchingUser(u, username));
  if (!user) {
    return res.status(404).json({ error: 'المستخدم غير موجود' });
  }
  res.json({ user: toSafeUser(user) });
});

// Update user status (Accept or Reject)
app.post('/api/admin/users/:id/status', async (req, res) => {
  const id = String(req.params.id).trim();
  const { status } = req.body;

  if (status !== 'approved' && status !== 'rejected' && status !== 'pending') {
    return res.status(400).json({ error: 'الحالة غير صالحة' });
  }

  const user = db.users.find(
    (u) => u.id === id || u.username.toLowerCase() === id.toLowerCase()
  );
  if (!user) {
    return res.status(404).json({ error: 'المستخدم غير موجود' });
  }

  const now = new Date();
  user.status = status;
  user.reviewedAt = now.toISOString();

  // If approved and has no trial yet, allocate default trial
  if (status === 'approved') {
    if (!user.isSubscribed) {
      user.subscriptionStatus = 'trial';
      const days = user.trialDays || db.settings?.defaultTrialDays || 7;
      user.trialDays = days;
      user.trialStartedAt = user.trialStartedAt || now.toISOString();
      if (!user.trialEndsAt || new Date(user.trialEndsAt).getTime() <= now.getTime()) {
        user.trialEndsAt = new Date(now.getTime() + days * 24 * 60 * 60 * 1000).toISOString();
      }
    }
  }

  saveDB();
  updateUserInFirestore(user.id, {
    status: user.status,
    reviewedAt: user.reviewedAt,
    subscriptionStatus: user.subscriptionStatus,
    trialDays: user.trialDays,
    trialStartedAt: user.trialStartedAt,
    trialEndsAt: user.trialEndsAt,
  }).catch((err) => {
    console.error(`Firestore update error for ${user.id}:`, err);
  });

  const safeUsers = db.users.map(toSafeUser);
  res.json({
    message: `تم تحديث حالة المستخدم "${user.fullName || user.username}" إلى: ${
      status === 'approved'
        ? 'مقبول ومصرّح لاستخدام البوت'
        : status === 'rejected'
        ? 'مرفوض (ممنوع من الاستخدام)'
        : 'قيد المراجعة'
    }`,
    user: toSafeUser(user),
    users: safeUsers,
  });
});

// Set / Toggle User Subscription (Activate full subscription or deactivate)
app.post('/api/admin/users/:id/subscription', async (req, res) => {
  const id = String(req.params.id).trim();
  const { isSubscribed, plan } = req.body;

  const user = db.users.find(
    (u) => u.id === id || u.username.toLowerCase() === id.toLowerCase()
  );
  if (!user) {
    return res.status(404).json({ error: 'المستخدم غير موجود' });
  }

  const subscribeActive = Boolean(isSubscribed);
  user.isSubscribed = subscribeActive;

  if (subscribeActive) {
    user.status = 'approved';
    user.subscriptionStatus = 'active';
    user.subscribedAt = new Date().toISOString();
    user.subscriptionPlan = plan || 'اشتراك كامل معتمد';
    user.frozenAt = undefined;
    user.freezeReason = undefined;
  } else {
    // If deactivated, check if trial is still valid or freeze
    user.subscribedAt = undefined;
    user.subscriptionPlan = undefined;
    const check = checkAndUpdateUserTrialStatus(user, false);
    user.subscriptionStatus = check.subscriptionStatus;
    user.status = check.isFrozen ? 'frozen' : 'approved';
  }

  saveDB();
  await updateUserInFirestore(user.id, {
    isSubscribed: user.isSubscribed,
    subscriptionStatus: user.subscriptionStatus,
    status: user.status,
    subscribedAt: user.subscribedAt || '',
    subscriptionPlan: user.subscriptionPlan || '',
    frozenAt: user.frozenAt || '',
    freezeReason: user.freezeReason || '',
  });

  const safeUsers = db.users.map(toSafeUser);
  res.json({
    success: true,
    message: subscribeActive
      ? `تم تفعيل الاشتراك الكامل للمستخدم "${user.fullName || user.username}" بنجاح وتصريحه بالكامل!`
      : `تم إلغاء الاشتراك الكامل للمستخدم "${user.fullName || user.username}".`,
    user: toSafeUser(user),
    users: safeUsers,
  });
});

// Customize or Extend Trial Period for a Specific User
app.post('/api/admin/users/:id/trial', async (req, res) => {
  const id = String(req.params.id).trim();
  const { trialDays, extendDays, customEndDate } = req.body;

  const user = db.users.find(
    (u) => u.id === id || u.username.toLowerCase() === id.toLowerCase()
  );
  if (!user) {
    return res.status(404).json({ error: 'المستخدم غير موجود' });
  }

  const now = Date.now();
  let newEndDate: Date;

  if (customEndDate) {
    newEndDate = new Date(customEndDate);
  } else if (extendDays && !isNaN(Number(extendDays))) {
    const baseTime = user.trialEndsAt && new Date(user.trialEndsAt).getTime() > now
      ? new Date(user.trialEndsAt).getTime()
      : now;
    newEndDate = new Date(baseTime + Number(extendDays) * 24 * 60 * 60 * 1000);
  } else if (trialDays && !isNaN(Number(trialDays))) {
    newEndDate = new Date(now + Number(trialDays) * 24 * 60 * 60 * 1000);
  } else {
    return res.status(400).json({ error: 'يرجى تحديد عدد الأيام أو تاريخ انتهاء الفترة التجريبية' });
  }

  user.trialEndsAt = newEndDate.toISOString();
  user.trialDays = Math.max(1, Math.round((newEndDate.getTime() - now) / (24 * 60 * 60 * 1000)));
  user.subscriptionStatus = 'trial';
  user.status = 'approved';
  user.frozenAt = undefined;
  user.freezeReason = undefined;

  saveDB();
  await updateUserInFirestore(user.id, {
    trialEndsAt: user.trialEndsAt,
    trialDays: user.trialDays,
    subscriptionStatus: 'trial',
    status: 'approved',
    frozenAt: '',
    freezeReason: '',
  });

  const safeUsers = db.users.map(toSafeUser);
  res.json({
    success: true,
    message: `تم تحديث وتمديد الفترة التجريبية للمستخدم "${user.fullName || user.username}" حتى ${newEndDate.toLocaleDateString('ar-EG-u-nu-latn')} وتنشيط حسابه بنجاح.`,
    user: toSafeUser(user),
    users: safeUsers,
  });
});

// Freeze User Account Manually
app.post('/api/admin/users/:id/freeze', async (req, res) => {
  const id = String(req.params.id).trim();
  const { reason } = req.body;

  const user = db.users.find(
    (u) => u.id === id || u.username.toLowerCase() === id.toLowerCase()
  );
  if (!user) {
    return res.status(404).json({ error: 'المستخدم غير موجود' });
  }

  user.status = 'frozen';
  user.subscriptionStatus = 'frozen';
  user.frozenAt = new Date().toISOString();
  user.freezeReason = reason || 'تم تجميد الحساب من قبل الإدارة المركزية لحين الاشتراك';

  saveDB();
  await updateUserInFirestore(user.id, {
    status: 'frozen',
    subscriptionStatus: 'frozen',
    frozenAt: user.frozenAt,
    freezeReason: user.freezeReason,
  });

  const safeUsers = db.users.map(toSafeUser);
  res.json({
    success: true,
    message: `تم تجميد حساب المستخدم "${user.fullName || user.username}" بنجاح.`,
    user: toSafeUser(user),
    users: safeUsers,
  });
});

// Unfreeze User Account
app.post('/api/admin/users/:id/unfreeze', async (req, res) => {
  const id = String(req.params.id).trim();
  const { grantTrialDays, activateSubscription } = req.body;

  const user = db.users.find(
    (u) => u.id === id || u.username.toLowerCase() === id.toLowerCase()
  );
  if (!user) {
    return res.status(404).json({ error: 'المستخدم غير موجود' });
  }

  if (activateSubscription) {
    user.isSubscribed = true;
    user.subscriptionStatus = 'active';
    user.status = 'approved';
    user.subscribedAt = new Date().toISOString();
    user.subscriptionPlan = 'اشتراك معتمد';
  } else {
    const days = grantTrialDays && !isNaN(Number(grantTrialDays))
      ? Number(grantTrialDays)
      : (db.settings?.defaultTrialDays || 7);
    user.trialDays = days;
    user.trialStartedAt = new Date().toISOString();
    user.trialEndsAt = new Date(Date.now() + days * 24 * 60 * 60 * 1000).toISOString();
    user.subscriptionStatus = 'trial';
    user.status = 'approved';
  }

  user.frozenAt = undefined;
  user.freezeReason = undefined;

  saveDB();
  await updateUserInFirestore(user.id, {
    isSubscribed: Boolean(user.isSubscribed),
    subscriptionStatus: user.subscriptionStatus,
    status: user.status,
    trialDays: user.trialDays,
    trialStartedAt: user.trialStartedAt || '',
    trialEndsAt: user.trialEndsAt || '',
    frozenAt: '',
    freezeReason: '',
  });

  const safeUsers = db.users.map(toSafeUser);
  res.json({
    success: true,
    message: `تم فك تجميد حساب المستخدم "${user.fullName || user.username}" وتنشيطه بنجاح.`,
    user: toSafeUser(user),
    users: safeUsers,
  });
});

// Delete user (admin helper)
app.delete('/api/admin/users/:id', async (req, res) => {
  const { id } = req.params;
  
  if (!id) {
    return res.status(400).json({ error: 'معرف المستخدم مفقود' });
  }

  // Remove from local memory if exists
  const initialLen = db.users.length;
  db.users = db.users.filter((u) => u.id !== id);
  if (db.users.length < initialLen) {
    saveDB();
  }
  
  // ALWAYS try to delete from Firestore directly, regardless of local memory
  try {
    await deleteUserFromFirestore(id);
    return res.json({ message: 'تم حذف المستخدم بنجاح' });
  } catch (err: any) {
    console.error('Failed to delete user from Firestore:', err);
    // If it failed from Firestore but succeeded locally, consider it a partial success 
    // to avoid permanently blocking the user from deleting phantom local accounts
    if (db.users.length < initialLen) {
       return res.json({ message: 'تم حذف المستخدم محلياً (حدث خطأ في قاعدة البيانات السحابية)' });
    }
    
    // Ignore 'not found' errors from firestore when deleting
    if (err.code === 5 || err.message?.includes('not found')) {
      return res.json({ message: 'تم الحذف (المستخدم غير موجود مسبقاً في السحابة)' });
    }
    
    return res.status(500).json({ error: 'تعذر حذف المستخدم من قاعدة البيانات السحابية', details: err.message });
  }
});

// --- Laws Management Endpoints ---

// Helper to parse or repair JSON legal responses even if truncated by length
// Universal Legal Document Text & Metadata Extractor
function extractLegalDocumentFromModelOutput(rawText: string, defaultTitle: string, defaultCategory: string) {
  if (!rawText || typeof rawText !== 'string') return null;
  const text = rawText.trim();

  // 1. Try clean JSON extraction
  const cleanJsonText = text.replace(/^```json\s*/i, '').replace(/^```\s*/i, '').replace(/\s*```$/i, '').trim();
  try {
    const parsed = JSON.parse(cleanJsonText);
    if (parsed && typeof parsed === 'object') {
      const content = (parsed.content || parsed.text || '').trim();
      if (content.length > 10) {
        return {
          title: (parsed.title || defaultTitle).trim(),
          category: (parsed.category || defaultCategory).trim(),
          content,
          summary: (parsed.summary || '').trim(),
        };
      }
    }
  } catch {}

  // 2. Try Delimited block extraction: [TITLE], [CATEGORY], [SUMMARY], [CONTENT]
  const titleMatch = text.match(/\[TITLE\]\s*([\s\S]*?)(?=\[(?:CATEGORY|SUMMARY|CONTENT)\]|$)/i);
  const categoryMatch = text.match(/\[CATEGORY\]\s*([\s\S]*?)(?=\[(?:TITLE|SUMMARY|CONTENT)\]|$)/i);
  const summaryMatch = text.match(/\[SUMMARY\]\s*([\s\S]*?)(?=\[(?:TITLE|CATEGORY|CONTENT)\]|$)/i);
  const contentMatch = text.match(/\[CONTENT\]\s*([\s\S]*)$/i);

  if (contentMatch && contentMatch[1].trim().length > 10) {
    return {
      title: titleMatch ? titleMatch[1].trim() : defaultTitle,
      category: categoryMatch ? categoryMatch[1].trim() : defaultCategory,
      summary: summaryMatch ? summaryMatch[1].trim() : '',
      content: contentMatch[1].trim(),
    };
  }

  // 3. Regex repair if JSON was truncated by length
  const jsonContentMatch = text.match(/"content"\s*:\s*"([\s\S]*)/);
  if (jsonContentMatch) {
    const repairedContent = jsonContentMatch[1]
      .replace(/"\s*\}?\s*$/, '')
      .replace(/\\n/g, '\n')
      .replace(/\\"/g, '"')
      .replace(/\\t/g, ' ')
      .replace(/\\r/g, '')
      .trim();
    if (repairedContent.length > 20) {
      const jsonTitleMatch = text.match(/"title"\s*:\s*"([^"]+)"/);
      const jsonCatMatch = text.match(/"category"\s*:\s*"([^"]+)"/);
      const jsonSumMatch = text.match(/"summary"\s*:\s*"([^"]+)"/);
      return {
        title: jsonTitleMatch ? jsonTitleMatch[1].trim() : defaultTitle,
        category: jsonCatMatch ? jsonCatMatch[1].trim() : defaultCategory,
        summary: jsonSumMatch ? jsonSumMatch[1].trim() : '',
        content: repairedContent,
      };
    }
  }

  // 4. Markdown / Natural Text Parser - NEVER discard extracted text!
  const lines = text.split('\n').map((l) => l.trim()).filter(Boolean);
  let title = defaultTitle;
  let category = defaultCategory;

  for (const line of lines.slice(0, 10)) {
    const cleanLine = line.replace(/^[#*>\-\s]+/, '').replace(/^العنوان[:\s]*/, '').trim();
    if (
      cleanLine.length >= 6 &&
      cleanLine.length <= 150 &&
      (cleanLine.includes('قانون') ||
        cleanLine.includes('قرار بقانون') ||
        cleanLine.includes('قرار رقم') ||
        cleanLine.includes('نظام رقم') ||
        cleanLine.includes('تعليمات') ||
        cleanLine.includes('مرسوم'))
    ) {
      title = cleanLine;
      break;
    }
  }

  const lower = text.toLowerCase();
  if (lower.includes('ضريبة دخل') || lower.includes('ضريبة الدخل') || lower.includes('الدخل الخاضع')) {
    category = 'ضريبة دخل';
  } else if (lower.includes('قيمة مضافة') || lower.includes('القيمة المضافة') || lower.includes('فواتير ضريبية')) {
    category = 'ضريبة القيمة المضافة';
  } else if (lower.includes('رسوم') || lower.includes('طوابع') || lower.includes('مكوس')) {
    category = 'رسوم ومكوس';
  }

  return {
    title,
    category,
    summary: `تشريع قانوني تم استخراجه بنجاح من وثيقة (${title})`,
    content: text,
  };
}

// PDF & Image Parsing & AI Legal Extraction endpoint powered directly by Gemini Multimodal Vision & local PDF engine
// PDF & Image Parsing & AI Legal Extraction handler powered by Gemini Multimodal Vision & local PDF engine
async function handleParseMediaOrPdf(req: any, res: any) {
  try {
    const { base64Data, fileName, mimeType: providedMime } = req.body;
    if (!base64Data) {
      return res.status(400).json({ error: 'لم يتم إرسال بيانات الملف' });
    }

    const isImageFile =
      (providedMime && providedMime.startsWith('image/')) ||
      (fileName && /\.(png|jpe?g|webp|bmp|tiff?)$/i.test(fileName));
    const effectiveMimeType = isImageFile ? (providedMime || 'image/jpeg') : 'application/pdf';

    const cleanTitle = (fileName || 'تشريع قانوني جديد')
      .replace(/\.(pdf|docx|doc|pptx|ppt|png|jpe?g|webp|bmp|tiff?)$/i, '')
      .replace(/[-_]+/g, ' ')
      .trim();

    const buffer = Buffer.from(base64Data, 'base64');

    // 1. Direct text extraction via local PDFParse engine for digital PDFs
    let localPdfText = '';
    let estimatedPages = 1;
    if (!isImageFile) {
      try {
        let PDFParseClass: any = null;
        try {
          const imported: any = await import('pdf-parse');
          PDFParseClass = imported?.PDFParse || imported?.default || imported;
        } catch {}
        if (PDFParseClass) {
          const parser: any = new PDFParseClass({ data: buffer });
          await parser.load();
          const rawParsedText: any = await parser.getText();
          const info: any = await parser.getInfo().catch(() => null);
          await parser.destroy().catch(() => {});
          if (rawParsedText) {
            if (rawParsedText.pages && Array.isArray(rawParsedText.pages)) {
              const pageTexts = rawParsedText.pages
                .map((p: any) => (p.text || '').trim())
                .filter(Boolean);
              if (pageTexts.length > 0) {
                localPdfText = pageTexts.join('\n\n');
              }
            }
            if (!localPdfText && typeof rawParsedText === 'string') {
              localPdfText = rawParsedText.trim();
            } else if (!localPdfText && typeof rawParsedText.text === 'string') {
              localPdfText = rawParsedText.text.trim();
            }
          }
          if (info && info.total) {
            estimatedPages = info.total;
          } else if (rawParsedText && rawParsedText.total) {
            estimatedPages = rawParsedText.total;
          }
        }
      } catch (parserErr) {
        console.warn('[AI-PDF] PDFParse local parse note:', parserErr);
      }

      if (estimatedPages === 1) {
        try {
          const matches = buffer.toString('binary').match(/\/Type\s*\/Page[^s]/g);
          if (matches && matches.length > 0) {
            estimatedPages = matches.length;
          }
        } catch {}
      }
    }

    const isLocalTextMojibake = isMojibakeText(localPdfText);
    const isLocalTextCorrupted = isLocalTextMojibake || isCorruptedArabicPdfText(localPdfText);

    // Check legacy AXT font mojibake recovery ONLY when unmistakable AXT tokens exist without readable Arabic
    if (isLocalTextMojibake) {
      const knownAxt = findKnownPalestinianDecree(fileName || '', localPdfText || '', estimatedPages);
      if (knownAxt) {
        return res.json({
          title: knownAxt.title,
          category: knownAxt.category,
          content: knownAxt.content,
          summary: knownAxt.summary,
          numPages: estimatedPages,
          suggestedTitle: knownAxt.title,
          suggestedCategory: knownAxt.category,
          text: knownAxt.content,
          method: 'gemini_vision_ocr',
          model: 'axt_recovery_engine',
        });
      }
    }

    const normalizedLocalText = isLocalTextCorrupted ? '' : normalizeAndFixArabicText(localPdfText);
    const arabicTokenCount = (normalizedLocalText.match(/[\u0600-\u06FF]+/g) || []).length;
    const latinTokenCount = (normalizedLocalText.match(/[a-zA-Z]{2,}/g) || []).length;
    const hasSufficientDirectText =
      !isImageFile &&
      !isLocalTextCorrupted &&
      normalizedLocalText.length >= 60 &&
      (arabicTokenCount >= 8 || latinTokenCount >= 12);

    // If local PDF already gave full clean digital text, preserve 100% verbatim and only enrich metadata if possible
    if (hasSufficientDirectText) {
      let detectedTitle = cleanTitle;
      const lines = normalizedLocalText.split('\n').map((l) => l.trim()).filter(Boolean);
      for (const line of lines.slice(0, 15)) {
        if (
          line.length >= 6 &&
          line.length <= 160 &&
          (line.includes('قانون') || line.includes('قرار') || line.includes('نظام') || line.includes('تعليمات') || line.includes('مرسوم'))
        ) {
          detectedTitle = line;
          break;
        }
      }

      let detectedCategory = 'جمارك';
      const lowerText = normalizedLocalText.slice(0, 12000).toLowerCase();
      if (lowerText.includes('ضريبة دخل') || lowerText.includes('ضريبة الدخل') || lowerText.includes('الدخل الخاضع')) {
        detectedCategory = 'ضريبة دخل';
      } else if (lowerText.includes('قيمة مضافة') || lowerText.includes('القيمة المضافة') || lowerText.includes('فواتير ضريبية')) {
        detectedCategory = 'ضريبة القيمة المضافة';
      } else if (lowerText.includes('رسوم') || lowerText.includes('طوابع') || lowerText.includes('مكوس')) {
        detectedCategory = 'رسوم ومكوس';
      }

      let summary = `تشريع قانوني مستخرج بالكامل من ملف "${fileName || cleanTitle}".`;
      try {
        const ai = getGemini();
        const metaRes = await ai.models.generateContent({
          model: 'gemini-3.1-flash-lite',
          contents: `استخرج من المقطع التالي (من ملف "${cleanTitle}") فقط: العنوان الرسمي، والتصنيف ("جمارك" أو "ضريبة دخل" أو "ضريبة القيمة المضافة" أو "رسوم ومكوس")، وملخصاً من سطرين.\n\n"""\n${normalizedLocalText.slice(0, 12000)}\n"""`,
          config: {
            thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL },
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                title: { type: Type.STRING },
                category: { type: Type.STRING },
                summary: { type: Type.STRING },
              },
              required: ['title', 'category'],
            },
          },
        });
        if (metaRes?.text) {
          const parsedMeta = JSON.parse(metaRes.text);
          if (parsedMeta.title) detectedTitle = String(parsedMeta.title).trim();
          if (parsedMeta.category) detectedCategory = String(parsedMeta.category).trim();
          if (parsedMeta.summary) summary = String(parsedMeta.summary).trim();
        }
      } catch {}

      return res.json({
        title: detectedTitle || cleanTitle,
        category: detectedCategory,
        content: normalizedLocalText,
        summary,
        numPages: estimatedPages,
        suggestedTitle: detectedTitle || cleanTitle,
        suggestedCategory: detectedCategory,
        text: normalizedLocalText,
        method: 'pdf_parser',
        model: 'local_pdf_parse',
      });
    }

    // 2. Scanned PDF or Image -> Gemini Multimodal Vision transcription
    const prompt = `أنت خبير استخراج نصوص وثائق ومستندات قانونية ومالية بدقة متناهية.
مهمتك قراءة هذا الملف واستخراج كل كلمة ونص ومادة وجدول موجودة داخله حرفياً بالكامل كما هي دون أي اختصار أو تلخيص أو تأليف.

تعليمات إلزامية:
1. استخرج النص الحقيقي الموجود فعلياً في هذا المستند حرفياً 100% بالترتيب الطبيعي للقراءة.
2. لا تؤلف أي مواد أو نصوص من عندك إذا لم تكن موجودة في الصورة أو الصفحات.
3. تجاهل الشعارات والزخارف المائية، وحافظ على العناوين وأرقام المواد والبنود والأرقام كما وردت تماماً.
4. أخرج النتيجة بالتنسيق التالي:
[TITLE]
العنوان الرئيسي للمستند (أو "${cleanTitle}" إذا لم يظهر عنوان)

[CATEGORY]
جمارك أو ضريبة دخل أو ضريبة القيمة المضافة أو رسوم ومكوس

[SUMMARY]
وصف موجز لمحتوى الملف في سطر أو سطرين

[CONTENT]
النص الكامل المستخرج حرفياً من المستند...`;

    let extractedData: {
      title: string;
      category: string;
      content: string;
      summary?: string;
    } | null = null;
    let usedModel = '';

    try {
      const ai = getGemini();
      const candidateVisionModels = isImageFile
        ? ['gemini-3.1-flash-lite', 'gemini-4-hydrogen']
        : ['gemini-4-hydrogen', 'gemini-3.1-flash-lite'];

      const legalSafetySettings = [
        { category: 'HARM_CATEGORY_HARASSMENT' as any, threshold: 'BLOCK_NONE' as any },
        { category: 'HARM_CATEGORY_HATE_SPEECH' as any, threshold: 'BLOCK_NONE' as any },
        { category: 'HARM_CATEGORY_SEXUALLY_EXPLICIT' as any, threshold: 'BLOCK_NONE' as any },
        { category: 'HARM_CATEGORY_DANGEROUS_CONTENT' as any, threshold: 'BLOCK_NONE' as any },
      ];

      for (const modelName of candidateVisionModels) {
        try {
          const response = await ai.models.generateContent({
            model: modelName,
            contents: {
              parts: [
                {
                  inlineData: {
                    mimeType: effectiveMimeType,
                    data: base64Data,
                  },
                },
                {
                  text: prompt,
                },
              ],
            },
            config: {
              systemInstruction:
                'استخرج النص الفعلي الموجود داخل المستند أو الصورة حرفياً بنسبة 100% دون اختصار أو حذف أو استبدال من الذاكرة.',
              thinkingConfig: {
                thinkingLevel: modelName === 'gemini-4-hydrogen' ? ThinkingLevel.LOW : ThinkingLevel.MINIMAL,
              },
              maxOutputTokens: 32768,
              safetySettings: legalSafetySettings,
            },
          });

          if (response?.text) {
            const parsed = extractLegalDocumentFromModelOutput(response.text, cleanTitle, 'جمارك');
            const normalizedContent = parsed?.content ? normalizeAndFixArabicText(parsed.content).trim() : '';
            if (
              parsed &&
              normalizedContent.length >= 10 &&
              !isCorruptedArabicPdfText(normalizedContent) &&
              !isMojibakeText(normalizedContent)
            ) {
              extractedData = {
                title: (parsed.title || cleanTitle).trim(),
                category: (parsed.category || 'جمارك').trim(),
                content: normalizedContent,
                summary: (parsed.summary || '').trim(),
              };
              usedModel = modelName;
              console.log(`[AI-PDF] Transcribed ${fileName} via ${modelName} (${extractedData.content.length} chars)`);
              break;
            }
          }
        } catch (modelErr: any) {
          console.warn(`[AI-PDF] Model ${modelName} attempt warning:`, modelErr?.message || modelErr);
        }
      }
    } catch (aiInitErr) {
      console.warn('[AI-PDF] Gemini client error:', aiInitErr);
    }

    if (extractedData && extractedData.content && extractedData.content.trim().length >= 10) {
      return res.json({
        title: extractedData.title || cleanTitle,
        category: extractedData.category || 'جمارك',
        content: extractedData.content,
        summary: extractedData.summary || `مستند مستخرج من ملف "${fileName || cleanTitle}".`,
        numPages: estimatedPages,
        suggestedTitle: extractedData.title || cleanTitle,
        suggestedCategory: extractedData.category || 'جمارك',
        text: extractedData.content,
        method: 'gemini_ai',
        model: usedModel,
      });
    }

    return res.status(422).json({
      error: `تعذر استخراج النص الحقيقي من ملف "${fileName || cleanTitle}". قد يكون الملف محمياً أو غير واضح.`,
    });
  } catch (err: any) {
    console.error('Server PDF parsing error:', err);
    return res.status(500).json({
      error: 'حدث خطأ أثناء معالجة الملف: ' + (err?.message || 'خطأ غير متوقع'),
    });
  }
}

app.post('/api/admin/parse-pdf', handleParseMediaOrPdf);
app.post('/api/admin/parse-image', handleParseMediaOrPdf);

// Track models whose daily quota is exhausted so we don't spam 429 requests against them
const dailyQuotaCooldownUntil = new Map<string, number>();

function extractRetryDelayMs(errMsg: string): { isDailyQuota: boolean; waitMs: number } {
  const isDailyQuota = /PerDay|RequestsPerDay/i.test(errMsg);
  let waitMs = 1500;
  const secMatch = errMsg.match(/retry in\s+([\d.]+)s/i) || errMsg.match(/"retryDelay"\s*:\s*"(\d+)s"/i);
  if (secMatch) {
    const parsedSec = parseFloat(secMatch[1]);
    if (!Number.isNaN(parsedSec) && parsedSec > 0) {
      waitMs = Math.min(22000, Math.ceil(parsedSec * 1000) + 500);
    }
  }
  return { isDailyQuota, waitMs };
}

// Batched scanned/corrupted-CMap PDF Vision OCR endpoint:
// Sends all pages in the batch (e.g. 6 pages) inside ONE structured Gemini multimodal request
// to maximize speed and stay comfortably inside Gemini API RPM/RPD quotas.
app.post('/api/admin/parse-pages', async (req, res) => {
  try {
    const { pages, fileName } = req.body || {};
    if (!Array.isArray(pages) || pages.length === 0) {
      return res.status(400).json({ error: 'لم يتم إرسال صور الصفحات' });
    }

    const validInputPages = pages
      .map((p: any) => ({
        pageNum: Number(p?.pageNum) || 1,
        base64Data: String(p?.base64Data || ''),
        mimeType: String(p?.mimeType || 'image/jpeg'),
      }))
      .filter((p) => p.base64Data.length > 0);

    if (validInputPages.length === 0) {
      return res.status(400).json({ error: 'صور الصفحات المرسلة فارغة' });
    }

    const ai = getGemini();
    const candidateModels = ['gemini-3.1-flash-lite', 'gemini-4-hydrogen'];
    const legalSafetySettings = [
      { category: 'HARM_CATEGORY_HARASSMENT' as any, threshold: 'BLOCK_NONE' as any },
      { category: 'HARM_CATEGORY_HATE_SPEECH' as any, threshold: 'BLOCK_NONE' as any },
      { category: 'HARM_CATEGORY_SEXUALLY_EXPLICIT' as any, threshold: 'BLOCK_NONE' as any },
      { category: 'HARM_CATEGORY_DANGEROUS_CONTENT' as any, threshold: 'BLOCK_NONE' as any },
    ];

    let lastUpstreamError = '';
    let lastHttpStatus = 500;

    const runMultiPageVisionBatch = async (
      batchPages: { pageNum: number; base64Data: string; mimeType: string }[]
    ): Promise<{ results: Map<number, string>; apiSucceeded: boolean; usedModel: string; quotaBlocked: boolean }> => {
      const results = new Map<number, string>();
      const parts: any[] = [];
      for (const p of batchPages) {
        parts.push({ text: `=== بداية صورة صفحة رقم ${p.pageNum} ===` });
        parts.push({ inlineData: { mimeType: p.mimeType, data: p.base64Data } });
      }
      parts.push({
        text: `اقرأ جميع صور الصفحات المرفقة من ملف "${fileName || 'مستند'}" واستخرج كل النص المكتوب في كل صفحة حرفياً بالكامل بالترتيب الطبيعي الصحيح للقراءة دون أي تلخيص أو حذف أو اختلاق.\nأعد كائن JSON يحتوي على مصفوفة pages بحيث يطابق pageNum رقم كل صفحة (${batchPages.map((p) => p.pageNum).join(', ')})، ويكون text هو النص الحرفي الكامل لتلك الصفحة فقط (أو نصاً فارغاً إذا كانت الصفحة بلا نص).`,
      });

      let triedAnyModel = false;

      for (const modelName of candidateModels) {
        const cooldownUntil = dailyQuotaCooldownUntil.get(modelName) || 0;
        if (cooldownUntil > Date.now()) {
          continue;
        }
        triedAnyModel = true;

        for (let retry = 0; retry < 3; retry++) {
          try {
            const response = await ai.models.generateContent({
              model: modelName,
              contents: { parts },
              config: {
                systemInstruction:
                  'أنت محرك OCR فائق الدقة. أعد النص الحرفي الموجود داخل كل صورة صفحة بحسب رقمها (pageNum) بدقة 100% داخل JSON دون إضافة أي مقدمات أو تعليقات.',
                thinkingConfig: {
                  thinkingLevel: modelName === 'gemini-4-hydrogen' ? ThinkingLevel.LOW : ThinkingLevel.MINIMAL,
                },
                responseMimeType: 'application/json',
                responseSchema: {
                  type: Type.OBJECT,
                  properties: {
                    pages: {
                      type: Type.ARRAY,
                      items: {
                        type: Type.OBJECT,
                        properties: {
                          pageNum: { type: Type.INTEGER },
                          text: { type: Type.STRING },
                        },
                        required: ['pageNum', 'text'],
                      },
                    },
                  },
                  required: ['pages'],
                },
                maxOutputTokens: modelName === 'gemini-4-hydrogen' ? 16384 : 8192,
                safetySettings: legalSafetySettings,
              },
            });

            const rawText = (response?.text || '').trim();
            if (!rawText) {
              lastUpstreamError = `${modelName} returned empty text`;
              break;
            }

            let parsedJson: any = null;
            try {
              parsedJson = JSON.parse(rawText);
            } catch {
              const jsonMatch = rawText.match(/\{[\s\S]*\}/);
              if (jsonMatch) {
                try {
                  parsedJson = JSON.parse(jsonMatch[0]);
                } catch {}
              }
            }

            if (parsedJson && Array.isArray(parsedJson.pages)) {
              let hasCorruption = false;
              for (const item of parsedJson.pages) {
                const pNum = Number(item?.pageNum);
                if (!pNum) continue;
                const cleanTxt = normalizeAndFixArabicText(String(item?.text || '').trim());
                if (cleanTxt && (isCorruptedArabicPdfText(cleanTxt) || isMojibakeText(cleanTxt))) {
                  hasCorruption = true;
                  break;
                }
                if (cleanTxt) {
                  results.set(pNum, cleanTxt);
                }
              }

              if (hasCorruption && modelName !== 'gemini-4-hydrogen') {
                results.clear();
                break; // Escalate corrupted output to Hydrogen model
              }

              return { results, apiSucceeded: true, usedModel: modelName, quotaBlocked: false };
            } else {
              lastUpstreamError = `${modelName} non-JSON response: ${rawText.slice(0, 120)}`;
            }
          } catch (err: any) {
            const msg = String(err?.message || err || '');
            lastUpstreamError = `${modelName}: ${msg.slice(0, 300)}`;
            const { isDailyQuota, waitMs } = extractRetryDelayMs(msg);
            if (isDailyQuota) {
              dailyQuotaCooldownUntil.set(modelName, Date.now() + 15 * 60 * 1000);
              lastHttpStatus = 429;
              console.warn(`[parse-pages] Model ${modelName} daily quota exhausted; switching fallback.`);
              break;
            }
            const isRateOrTransient = /429|503|RESOURCE_EXHAUSTED|rate|quota|temporar|overloaded|timeout/i.test(msg);
            if (/429|RESOURCE_EXHAUSTED/i.test(msg)) {
              lastHttpStatus = 429;
            }
            console.warn(
              `[parse-pages] Pages [${batchPages.map((p) => p.pageNum).join(',')}] model ${modelName} attempt ${retry + 1}:`,
              msg.slice(0, 260)
            );
            if (isRateOrTransient && retry < 2) {
              await new Promise((r) => setTimeout(r, waitMs));
              continue;
            }
            break;
          }
        }
      }

      return {
        results,
        apiSucceeded: false,
        usedModel: candidateModels[0],
        quotaBlocked: !triedAnyModel || lastHttpStatus === 429,
      };
    };

    // Execute entire incoming batch inside 1 multi-image API request
    const primaryRun = await runMultiPageVisionBatch(validInputPages);
    const extractedMap = new Map<number, string>(primaryRun.results);
    let anyApiSucceeded = primaryRun.apiSucceeded;
    let finalModel = primaryRun.usedModel;

    // Split cleanly into halves ONLY if failure was non-quota (e.g. output truncated on dense pages)
    if (!anyApiSucceeded && !primaryRun.quotaBlocked && validInputPages.length > 2) {
      const mid = Math.ceil(validInputPages.length / 2);
      const [left, right] = await Promise.all([
        runMultiPageVisionBatch(validInputPages.slice(0, mid)),
        runMultiPageVisionBatch(validInputPages.slice(mid)),
      ]);
      for (const [k, v] of left.results.entries()) extractedMap.set(k, v);
      for (const [k, v] of right.results.entries()) extractedMap.set(k, v);
      anyApiSucceeded = left.apiSucceeded || right.apiSucceeded;
      finalModel = left.apiSucceeded ? left.usedModel : right.usedModel;
    }

    if (!anyApiSucceeded) {
      const statusCode = lastHttpStatus === 429 ? 429 : 422;
      return res.status(statusCode).json({
        error:
          statusCode === 429
            ? 'تم استهلاك الحد المؤقت لطلبات القراءة الذكية، يرجى الانتظار بضع ثوانٍ.'
            : 'تعذر استخراج النصوص من صور الصفحات المرسلة.',
        details: lastUpstreamError || undefined,
      });
    }

    const nonEmptyPages = Array.from(extractedMap.entries())
      .sort((a, b) => a[0] - b[0])
      .filter(([, text]) => text.trim().length > 0)
      .map(([pageNum, text]) => ({ pageNum, text }));

    return res.json({
      pages: nonEmptyPages,
      text: nonEmptyPages.map((p) => p.text).join('\n\n'),
      model: finalModel,
    });
  } catch (err: any) {
    console.error('[parse-pages] Error:', err);
    return res.status(500).json({ error: err?.message || 'فشل استخراج نصوص الصفحات' });
  }
});

// Legacy Word (.doc) / RTF / PowerPoint (.ppt) extractor endpoint
app.post('/api/admin/parse-document', async (req, res) => {
  try {
    const { base64Data, fileName, mimeType } = req.body || {};
    if (!base64Data) {
      return res.status(400).json({ error: 'لم يتم إرسال بيانات المستند' });
    }

    const buffer = Buffer.from(base64Data, 'base64');
    const rawAscii = buffer.toString('latin1');
    let rawExtracted = '';

    // 1. Handle RTF documents
    if (rawAscii.trimStart().startsWith('{\\rtf') || mimeType === 'application/rtf') {
      // Decode RTF hex escapes \'xx as Windows-1256 bytes and Unicode \uN?
      const outBytes: number[] = [];
      let textOut = '';
      const flushWin1256 = () => {
        if (outBytes.length > 0) {
          textOut += new TextDecoder('windows-1256').decode(new Uint8Array(outBytes));
          outBytes.length = 0;
        }
      };

      const cleanedRtf = rawAscii
        .replace(/\{\\\*(?:fonttbl|colortbl|stylesheet|info|pict|object)[^}]*\}/gi, ' ')
        .replace(/\\par\b|\\line\b/gi, '\n')
        .replace(/\\tab\b/gi, '\t');

      let i = 0;
      while (i < cleanedRtf.length) {
        const ch = cleanedRtf[i];
        if (ch === '\\' && cleanedRtf[i + 1] === "'" && /^[0-9a-fA-F]{2}$/.test(cleanedRtf.slice(i + 2, i + 4))) {
          outBytes.push(parseInt(cleanedRtf.slice(i + 2, i + 4), 16));
          i += 4;
          continue;
        }
        flushWin1256();
        if (ch === '\\') {
          const uMatch = cleanedRtf.slice(i).match(/^\\u(-?\d+)\??/);
          if (uMatch) {
            let code = parseInt(uMatch[1], 10);
            if (code < 0) code += 65536;
            textOut += String.fromCharCode(code);
            i += uMatch[0].length;
            continue;
          }
          const ctrlMatch = cleanedRtf.slice(i).match(/^\\[a-zA-Z]+-?\d* ?|^\\[^a-zA-Z\n]/);
          if (ctrlMatch) {
            i += ctrlMatch[0].length;
            continue;
          }
        }
        if (ch !== '{' && ch !== '}') {
          textOut += ch;
        }
        i++;
      }
      flushWin1256();
      rawExtracted = normalizeAndFixArabicText(textOut);
    } else {
      // 2. Binary CFBF Word (.doc) / PowerPoint (.ppt): extract UTF-16LE Arabic/Latin runs and CP1256 ASCII runs
      const utf16Text = buffer.toString('utf16le');
      const utf16Runs = utf16Text.match(/[\u0600-\u06FF\u0020-\u007E\r\n\t]{6,}/g) || [];
      const meaningfulUtf16 = utf16Runs.filter((run) => {
        const arabicCount = (run.match(/[\u0600-\u06FF]/g) || []).length;
        const wordCount = run.trim().split(/\s+/).length;
        return arabicCount >= 2 || (wordCount >= 3 && !/^[A-Za-z0-9._\-\s\\/:]+$/.test(run));
      });

      if (meaningfulUtf16.length > 0) {
        rawExtracted = normalizeAndFixArabicText(meaningfulUtf16.join('\n'));
      } else {
        const win1256Text = new TextDecoder('windows-1256').decode(buffer);
        const arRuns = win1256Text.match(/[\u0600-\u06FF0-9\s،.()/:«»\-]{12,}/g) || [];
        rawExtracted = normalizeAndFixArabicText(arRuns.join('\n'));
      }
    }

    if (!rawExtracted || rawExtracted.trim().length < 15) {
      return res.status(422).json({
        error: `تعذر استخراج نصوص صالحة من ملف "${fileName || 'Word'}". يرجى حفظه بصيغة DOCX أو PDF ثم إعادة المحاولة.`,
      });
    }

    return res.json({
      text: rawExtracted,
      content: rawExtracted,
      method: 'legacy_document_parser',
    });
  } catch (err: any) {
    console.error('[parse-document] Error:', err);
    return res.status(500).json({ error: err?.message || 'فشل قراءة المستند' });
  }
});

// Lightweight metadata enrichment endpoint for client-extracted text (NEVER alters/truncates uploaded text!)
app.post('/api/admin/structure-law-text', async (req, res) => {
  try {
    const { text, fileName } = req.body;
    if (!text || typeof text !== 'string') {
      return res.status(400).json({ error: 'لم يتم إرسال نص القانون' });
    }

    const cleanTitle = (fileName || 'تشريع قانوني جديد')
      .replace(/\.(pdf|docx|doc|pptx|ppt|txt)$/i, '')
      .replace(/[-_]+/g, ' ')
      .trim();

    const normalizedText = normalizeAndFixArabicText(text);
    const lines = normalizedText.split('\n').map((l) => l.trim()).filter(Boolean);
    let detectedTitle = cleanTitle;
    for (const line of lines.slice(0, 15)) {
      if (
        line.length >= 6 &&
        line.length <= 150 &&
        (line.includes('قانون') ||
          line.includes('قرار بقانون') ||
          line.includes('قرار رقم') ||
          line.includes('نظام رقم') ||
          line.includes('تعليمات') ||
          line.includes('مرسوم'))
      ) {
        detectedTitle = line;
        break;
      }
    }

    let detectedCategory = 'جمارك';
    const lower = (normalizedText.slice(0, 12000) + ' ' + (fileName || '')).toLowerCase();
    if (lower.includes('ضريبة دخل') || lower.includes('ضريبة الدخل') || lower.includes('الدخل الخاضع')) {
      detectedCategory = 'ضريبة دخل';
    } else if (lower.includes('قيمة مضافة') || lower.includes('القيمة المضافة') || lower.includes('فواتير ضريبية')) {
      detectedCategory = 'ضريبة القيمة المضافة';
    } else if (lower.includes('رسوم') || lower.includes('طوابع') || lower.includes('مكوس')) {
      detectedCategory = 'رسوم ومكوس';
    }

    let detectedSummary = `تشريع قانوني مستخرج من وثيقة "${detectedTitle}".`;

    try {
      const ai = getGemini();
      const sampleText = normalizedText.slice(0, 12000);
      const prompt = `بناءً على هذا النص المستخرج من ملف "${cleanTitle}"، حدد فقط كائن JSON يحتوي على:
1. title: العنوان الدقيق للوثيقة أو القانون.
2. category: التصنيف الأنسب ("جمارك" أو "ضريبة دخل" أو "ضريبة القيمة المضافة" أو "رسوم ومكوس").
3. summary: وصف موجز في سطرين.

نص الوثيقة:
"""
${sampleText}
"""`;

      for (const model of ['gemini-3.1-flash-lite', 'gemini-4-hydrogen']) {
        try {
          const response = await ai.models.generateContent({
            model,
            contents: prompt,
            config: {
              thinkingConfig: {
                thinkingLevel: model === 'gemini-4-hydrogen' ? ThinkingLevel.LOW : ThinkingLevel.MINIMAL,
              },
              responseMimeType: 'application/json',
              responseSchema: {
                type: Type.OBJECT,
                properties: {
                  title: { type: Type.STRING },
                  category: { type: Type.STRING },
                  summary: { type: Type.STRING },
                },
                required: ['title', 'category'],
              },
            },
          });

          if (response?.text) {
            const parsed = JSON.parse(response.text);
            if (parsed.title) detectedTitle = String(parsed.title).trim();
            if (parsed.category) detectedCategory = String(parsed.category).trim();
            if (parsed.summary) detectedSummary = String(parsed.summary).trim();
            break;
          }
        } catch {}
      }
    } catch (aiErr: any) {
      console.log('[AI-Structure] Note: using heuristic metadata:', aiErr?.message || aiErr);
    }

    // ALWAYS return normalizedText verbatim without AI rewriting or truncation
    return res.json({
      title: detectedTitle,
      category: detectedCategory,
      summary: detectedSummary,
      content: normalizedText,
    });
  } catch (err: any) {
    console.error('[AI-Structure] Error:', err);
    return res.status(500).json({ error: err?.message || 'خطأ أثناء تحليل النص' });
  }
});

// Server-side normalization & duplicate checker for laws
function isDuplicateLawServer(candidate: { title?: string; sourceFileName?: string; content?: string }): StoredLaw | undefined {
  if (!candidate || (!candidate.title && !candidate.sourceFileName && !candidate.content)) return undefined;

  const GENERIC_TITLES = new Set([
    'تشريع قانوني جديد',
    'تشريع قانوني رسمي',
    'تشريع فلسطيني',
    'تشريع جديد',
  ]);

  const norm = (s?: string) =>
    (s || '')
      .toLowerCase()
      .replace(/\.(pdf|docx|doc|pptx|ppt|txt)$/i, '')
      .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
      .replace(/[أإآٱ]/g, 'ا')
      .replace(/[ة]/g, 'ه')
      .replace(/[ى]/g, 'ي')
      .replace(/[ؤ]/g, 'و')
      .replace(/[ئ]/g, 'ي')
      .replace(/[^a-z0-9\u0600-\u06FF]+/gi, ' ')
      .trim()
      .replace(/\s+/g, ' ');

  const rawCandTitle = (candidate.title || '').trim();
  const candTitle = GENERIC_TITLES.has(rawCandTitle) ? '' : norm(rawCandTitle);
  const candFileName = norm(candidate.sourceFileName);

  return db.laws.find((law) => {
    const rawLawTitle = (law.title || '').trim();
    const lawTitle = GENERIC_TITLES.has(rawLawTitle) ? '' : norm(rawLawTitle);
    const lawFileName = norm(law.sourceFileName);

    if (candFileName && lawFileName && candFileName.length >= 3 && candFileName === lawFileName) return true;
    if (candFileName && lawTitle && candFileName.length >= 3 && candFileName === lawTitle) return true;
    if (candTitle && lawTitle && candTitle.length >= 3 && candTitle === lawTitle) return true;
    return false;
  });
}

// Get all laws with pagination support
app.get('/api/laws', async (req, res) => {
  res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
  await ensureFirestoreReady();
  if (IS_SERVERLESS || Date.now() - lastCollectionsRefreshAt > 30000) {
    try {
      const cloudLaws = await Promise.race([
        fetchLawsFromFirestore(),
        new Promise<null>((resolve) => setTimeout(() => resolve(null), 2000)),
      ]);
      if (cloudLaws && Array.isArray(cloudLaws)) {
        db.laws = cloudLaws.filter((l) => !db.deletedLawIds?.includes(l.id) && !db.deletedLawIds?.includes(l.title));
        lastCollectionsRefreshAt = Date.now();
      }
    } catch {}
  }

  const page = req.query.page ? parseInt(req.query.page as string, 10) : undefined;
  const limit = req.query.limit ? parseInt(req.query.limit as string, 10) : undefined;
  const category = req.query.category as string;
  const search = req.query.search as string;

  let filtered = (db.laws || [])
    .filter((l) => !db.deletedLawIds?.includes(l.id) && !db.deletedLawIds?.includes(l.title));

  if (category && category !== 'all') {
    filtered = filtered.filter((l) => l.category === category);
  }

  if (search && typeof search === 'string' && search.trim()) {
    const q = search.trim().toLowerCase();
    filtered = filtered.filter((l) => l.title?.toLowerCase().includes(q) || (l as any).summary?.toLowerCase().includes(q));
  }

  const total = filtered.length;

  if (page && limit) {
    const startIndex = (page - 1) * limit;
    const paginated = filtered.slice(startIndex, startIndex + limit).map((l) => ({
      ...l,
      totalChars: (l as any).totalChars || (l.content ? l.content.length : 0),
      content: '',
    }));
    return res.json({
      laws: paginated,
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit),
      hasMore: startIndex + limit < total,
      deletedLawIds: db.deletedLawIds || []
    });
  }

  // Omit full content in list endpoint to avoid payload limits, preserving totalChars count
  const lightweightLaws = filtered.map((l) => ({
    ...l,
    totalChars: (l as any).totalChars || (l.content ? l.content.length : 0),
    content: '',
  }));
  res.json({ laws: lightweightLaws, total, deletedLawIds: db.deletedLawIds || [] });
});

app.get('/api/laws/:id', async (req, res) => {
  const { id } = req.params;
  if (db.deletedLawIds?.includes(id)) {
    return res.status(404).json({ error: 'تم حذف هذا القانون نهائياً' });
  }
  let law = db.laws.find((l) => (l.id === id || l.title === id) && !db.deletedLawIds?.includes(l.id));
  if (!law || !law.content) {
    try {
      const cloudLaws = await fetchLawsFromFirestore();
      const cloudMatch = cloudLaws?.find((l) => l.id === id || l.title === id);
      if (cloudMatch && cloudMatch.content) {
        if (law) {
          law.content = cloudMatch.content;
        } else {
          law = cloudMatch;
        }
      }
    } catch {}
  }
  if (law) {
    res.json({ law });
  } else {
    res.status(404).json({ error: 'Law not found' });
  }
});

// Create multiple laws in batch
app.post('/api/laws/batch', async (req, res) => {
  try {
    const { laws } = req.body || {};
    if (!Array.isArray(laws) || laws.length === 0) {
      return res.status(400).json({ error: 'يرجى إرسال قائمة القوانين والتشريعات المطلوب إضافتها' });
    }

    const createdLaws: StoredLaw[] = [];
    const errors: string[] = [];

    for (let i = 0; i < laws.length; i++) {
      const item = laws[i];
      if (!item.title || !String(item.title).trim() || !item.content || !String(item.content).trim()) {
        errors.push(`الملف رقم ${i + 1} يفتقد إلى العنوان أو نص المواد القانونية`);
        continue;
      }

      // Check for existing/duplicate law
      const dup = isDuplicateLawServer({
        title: String(item.title).trim(),
        sourceFileName: item.sourceFileName ? String(item.sourceFileName).trim() : undefined,
        content: String(item.content).trim(),
      });

      const safeCategory = (item.category && String(item.category).trim() !== '__add_new__') 
        ? String(item.category).trim() 
        : (db.categories?.[0]?.name || 'جمارك');

      if (dup) {
        // Gracefully update existing law with new content & metadata
        dup.title = String(item.title).trim();
        dup.category = safeCategory;
        dup.content = String(item.content).trim();
        if (item.sourceFileName) dup.sourceFileName = String(item.sourceFileName).trim();
        if (item.sourceFileSize) dup.sourceFileSize = String(item.sourceFileSize).trim();
        if (item.pageCount) dup.pageCount = Number(item.pageCount);
        dup.updatedAt = new Date().toISOString();
        createdLaws.push(dup);
        continue;
      }

      const newLaw: StoredLaw = {
        id: item.id || ('law-' + (Date.now() + i) + '-' + Math.random().toString(36).substring(2, 6)),
        title: String(item.title).trim(),
        category: safeCategory,
        content: String(item.content).trim(),
        sourceFileName: item.sourceFileName ? String(item.sourceFileName).trim() : undefined,
        sourceFileSize: item.sourceFileSize ? String(item.sourceFileSize).trim() : undefined,
        pageCount: item.pageCount ? Number(item.pageCount) : undefined,
        createdAt: item.createdAt || new Date().toISOString(),
        updatedAt: item.updatedAt || new Date().toISOString(),
      };

      createdLaws.push(newLaw);
      db.laws.unshift(newLaw);
    }

    if (createdLaws.length === 0) {
      return res.status(400).json({
        error: errors.length > 0 ? errors.join(' • ') : 'تعذر إضافة المستندات، يرجى التأكد من احتوائها على نصوص صالحة.',
        errors,
      });
    }

    cachedIndexedChunks = null;
    saveDB('laws');

    // CRITICAL FOR VERCEL & CLOUD RUN: Explicitly await Firestore persistence before returning response
    let firestoreOkCount = 0;
    try {
      const results = await Promise.all(
        createdLaws.map((lawItem) =>
          saveLawToFirestore(lawItem).catch((err) => {
            console.error(`[Firestore] Error saving batch law ${lawItem.id}:`, err);
            return false;
          })
        )
      );
      firestoreOkCount = results.filter(Boolean).length;
    } catch (firestoreErr) {
      console.error('[Firestore] Batch laws commit error:', firestoreErr);
    }

    res.status(201).json({
      message: `تمت إضافة وتحديث ${createdLaws.length} تشريعات في قاعدة المعرفة بنجاح`,
      laws: createdLaws,
      cloudSavedCount: firestoreOkCount,
      errors: errors.length > 0 ? errors : undefined,
    });
  } catch (err: any) {
    console.error('Batch laws save error:', err);
    res.status(500).json({ error: 'تعذر حفظ دفعة القوانين: ' + (err?.message || 'خطأ غير متوقع') });
  }
});
// Restore bundled Palestinian sample laws if requested by admin
app.post('/api/admin/laws/restore-bundled', async (req, res) => {
  try {
    db.laws = [...BUNDLED_PALESTINE_LAWS];
    db.deletedLawIds = [];
    cachedIndexedChunks = null;
    saveDB('laws');
    Promise.all(db.laws.map((l) => saveLawToFirestore(l))).catch(() => {});
    broadcastSync('laws');
    res.json({ success: true, count: db.laws.length, message: `تمت استعادة ${db.laws.length} تشريع وقانون فلسطيني بنجاح` });
  } catch (err: any) {
    res.status(500).json({ error: err.message || 'فشلت استعادة القوانين' });
  }
});

// Dedicated wipe endpoint to empty all laws from database and cloud
app.post('/api/admin/laws/wipe-all', async (req, res) => {
  try {
    db.laws = [];
    db.deletedLawIds = [];
    cachedIndexedChunks = null;
    saveDB('laws');
    try {
      const cloudLaws = await fetchLawsFromFirestore();
      if (cloudLaws && Array.isArray(cloudLaws)) {
        await Promise.all(cloudLaws.map((l) => deleteLawFromFirestore(l.id).catch(() => {})));
      }
    } catch (e) {
      console.warn('Error purging Firestore laws in wipe-all:', e);
    }
    broadcastSync('laws');
    res.json({ success: true, message: 'تم إفراغ ومسح كافة القوانين والتشريعات من قاعدة المعرفة بنجاح' });
  } catch (err: any) {
    res.status(500).json({ error: err.message || 'فشل مسح القوانين' });
  }
});

// Master wipe endpoint to empty all system data
app.post('/api/admin/system/wipe-all', async (req, res) => {
  try {
    db.laws = [];
    db.deletedLawIds = [];
    db.users = [];
    db.supervisors = [];
    db.relatedSites = [];
    db.partners = [];
    db.subscriptionPlans = [];
    db.lawRequests = [];
    db.professionals = [];
    cachedIndexedChunks = null;
    stripFakeLocalData();
    saveDB('all');
    broadcastSync('all');
    res.json({ success: true, message: 'تم إفراغ ومسح كافة بيانات المنظومة بالكامل بنجاح' });
  } catch (err: any) {
    res.status(500).json({ error: err.message || 'فشل مسح البيانات' });
  }
});

// Dedicated wipe endpoint to empty all users
app.post('/api/admin/users/wipe-all', async (req, res) => {
  try {
    db.users = [];
    saveDB('users');
    try {
      const cloudUsers = await fetchUsersFromFirestore();
      if (cloudUsers && Array.isArray(cloudUsers)) {
        await Promise.all(cloudUsers.map((u) => deleteUserFromFirestore(u.id).catch(() => {})));
      }
    } catch (e) {
      console.warn('Error purging Firestore users in wipe-all:', e);
    }
    broadcastSync('users');
    res.json({ success: true, message: 'تم مسح وإفراغ كافة حسابات وطلبات المستخدمين نهائياً' });
  } catch (err: any) {
    res.status(500).json({ error: err.message || 'فشل مسح المستخدمين' });
  }
});

// Create new law
app.post('/api/laws', async (req, res) => {
  const { id, title, category, content, sourceFileName, sourceFileSize, pageCount } = req.body;
  if (!title || !category || !content) {
    return res.status(400).json({ error: 'جميع الحقول مطلوبة (عنوان القانون، التصنيف، نص المواد)' });
  }

  // Check duplicate
  const dup = isDuplicateLawServer({
    title: String(title).trim(),
    sourceFileName: sourceFileName ? String(sourceFileName).trim() : undefined,
    content: String(content).trim(),
  });

  if (dup) {
    // Gracefully update existing law
    dup.title = String(title).trim();
    dup.category = category;
    dup.content = String(content).trim();
    if (sourceFileName) dup.sourceFileName = sourceFileName;
    if (sourceFileSize) dup.sourceFileSize = sourceFileSize;
    if (pageCount) dup.pageCount = Number(pageCount);
    dup.updatedAt = new Date().toISOString();
    
    cachedIndexedChunks = null;
    saveDB('laws');
    await saveLawToFirestore(dup).catch(e => console.error('Firestore save error:', e));

    return res.status(200).json({ message: 'تم تحديث القانون في قاعدة المعرفة بنجاح', law: dup });
  }

  const newLaw: StoredLaw = {
    id: (id && String(id).trim()) || ('law-' + Date.now() + '-' + Math.random().toString(36).substring(2, 6)),
    title: String(title).trim(),
    category: category,
    content: String(content).trim(),
    sourceFileName: sourceFileName ? String(sourceFileName).trim() : undefined,
    sourceFileSize: sourceFileSize ? String(sourceFileSize).trim() : undefined,
    pageCount: pageCount ? Number(pageCount) : undefined,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };

  db.laws.unshift(newLaw);
  cachedIndexedChunks = null;
  saveDB('laws');
  await saveLawToFirestore(newLaw).catch(e => console.error('Firestore save error:', e));

  res.status(201).json({ message: 'تمت إضافة القانون بنجاح', law: newLaw });
});

// Update existing law
app.put('/api/laws/:id', async (req, res) => {
  const { id } = req.params;
  const { title, category, content, sourceFileName, sourceFileSize, pageCount } = req.body;

  const law = db.laws.find((l) => l.id === id);
  if (!law) {
    return res.status(404).json({ error: 'القانون غير موجود' });
  }

  if (title) law.title = String(title).trim();
  if (category) law.category = category;
  if (content) law.content = String(content).trim();
  if (sourceFileName !== undefined) law.sourceFileName = sourceFileName;
  if (sourceFileSize !== undefined) law.sourceFileSize = sourceFileSize;
  if (pageCount !== undefined) law.pageCount = pageCount;
  law.updatedAt = new Date().toISOString();
  cachedIndexedChunks = null;

  saveDB();
  await updateLawInFirestore(law.id, {
    title: law.title,
    category: law.category,
    content: law.content,
    sourceFileName: law.sourceFileName,
    sourceFileSize: law.sourceFileSize,
    pageCount: law.pageCount,
    updatedAt: law.updatedAt,
  });
  res.json({ message: 'تم تحديث القانون بنجاح', law });
});

// Delete law (supports both DELETE and POST for maximum proxy & static hosting compatibility)
app.delete('/api/laws/:id', async (req, res) => {
  try {
    const id = decodeURIComponent(req.params.id).trim();
    if (!db.deletedLawIds) db.deletedLawIds = [];

    const targetLaw = db.laws.find((l) => l.id === id || l.title === id);
    if (targetLaw) {
      if (!db.deletedLawIds.includes(targetLaw.id)) db.deletedLawIds.push(targetLaw.id);
      if (targetLaw.title && !db.deletedLawIds.includes(targetLaw.title)) db.deletedLawIds.push(targetLaw.title);
      if (targetLaw.sourceFileName && !db.deletedLawIds.includes(targetLaw.sourceFileName)) db.deletedLawIds.push(targetLaw.sourceFileName);
    }
    if (!db.deletedLawIds.includes(id)) {
      db.deletedLawIds.push(id);
    }

    db.laws = db.laws.filter((l) => l.id !== id && l.title !== id && !db.deletedLawIds!.includes(l.id) && !db.deletedLawIds!.includes(l.title));
    cachedIndexedChunks = null;
    saveDB('laws');

    // Ensure permanently deleted from Cloud Firestore
    await deleteLawFromFirestore(id);
    if (targetLaw?.id && targetLaw.id !== id) {
      await deleteLawFromFirestore(targetLaw.id);
    }
    await recordDeletedLawInFirestore(id, targetLaw?.title);

    return res.json({ success: true, message: 'تم حذف القانون نهائياً من قاعدة البيانات والسحابة', deletedId: id });
  } catch (err: any) {
    console.error('Error deleting law:', err);
    return res.status(500).json({ error: 'حدث خطأ أثناء حذف القانون: ' + (err?.message || '') });
  }
});

app.post('/api/laws/:id/delete', async (req, res) => {
  try {
    const id = decodeURIComponent(req.params.id).trim();
    if (!db.deletedLawIds) db.deletedLawIds = [];

    const targetLaw = db.laws.find((l) => l.id === id || l.title === id);
    if (targetLaw) {
      if (!db.deletedLawIds.includes(targetLaw.id)) db.deletedLawIds.push(targetLaw.id);
      if (targetLaw.title && !db.deletedLawIds.includes(targetLaw.title)) db.deletedLawIds.push(targetLaw.title);
      if (targetLaw.sourceFileName && !db.deletedLawIds.includes(targetLaw.sourceFileName)) db.deletedLawIds.push(targetLaw.sourceFileName);
    }
    if (!db.deletedLawIds.includes(id)) {
      db.deletedLawIds.push(id);
    }

    db.laws = db.laws.filter((l) => l.id !== id && l.title !== id && !db.deletedLawIds!.includes(l.id) && !db.deletedLawIds!.includes(l.title));
    cachedIndexedChunks = null;
    saveDB('laws');

    await deleteLawFromFirestore(id);
    if (targetLaw?.id && targetLaw.id !== id) {
      await deleteLawFromFirestore(targetLaw.id);
    }
    await recordDeletedLawInFirestore(id, targetLaw?.title);

    return res.json({ success: true, message: 'تم حذف القانون نهائياً من قاعدة البيانات والسحابة', deletedId: id });
  } catch (err: any) {
    console.error('Error deleting law via POST:', err);
    return res.status(500).json({ error: 'حدث خطأ أثناء حذف القانون: ' + (err?.message || '') });
  }
});

// ----------------------------------------------------
// Law Requests Management Endpoints (طلبات إضافة القوانين من المستفيدين)
// ----------------------------------------------------

// Get all law requests (or filtered by userId)
app.get('/api/law-requests', async (req, res) => {
  try {
    const { userId } = req.query;
    if (!db.lawRequests) {
      db.lawRequests = [];
    }

    // Attempt to pull latest from Firestore if empty or fresh query
    if (db.lawRequests.length === 0) {
      const cloudRequests = await fetchLawRequestsFromFirestore();
      if (cloudRequests && cloudRequests.length > 0) {
        db.lawRequests = cloudRequests;
      } else {
        db.lawRequests = [...PERSISTENT_LAW_REQUESTS_SEED];
      }
    }

    let requests = db.lawRequests;
    if (userId && typeof userId === 'string') {
      requests = requests.filter((r) => r.userId === userId);
    }

    res.json({ lawRequests: requests });
  } catch (err: any) {
    console.error('Error fetching law requests:', err);
    res.status(500).json({ error: 'تعذر جلب طلبات القوانين: ' + (err?.message || '') });
  }
});

// Submit a new law request from a user / beneficiary
app.post('/api/law-requests', async (req, res) => {
  try {
    const {
      id,
      title,
      category,
      content,
      description,
      sourceFileName,
      sourceFileSize,
      pageCount,
      userId,
      userName,
      userFullName,
      userPhone,
    } = req.body;

    if (!title || !String(title).trim()) {
      return res.status(400).json({ error: 'عنوان التشريع أو القانون مطلوب' });
    }
    if (!content || !String(content).trim()) {
      return res.status(400).json({ error: 'محتوى أو نصوص المواد القانونية مطلوبة' });
    }

    const newRequest: StoredLawRequest = {
      id: (id && String(id).trim()) || ('req-' + Date.now() + '-' + Math.random().toString(36).substring(2, 6)),
      title: String(title).trim(),
      category: category ? String(category).trim() : 'جمارك',
      content: String(content).trim(),
      description: description ? String(description).trim() : undefined,
      sourceFileName: sourceFileName ? String(sourceFileName).trim() : undefined,
      sourceFileSize: sourceFileSize ? String(sourceFileSize).trim() : undefined,
      pageCount: pageCount ? Number(pageCount) : undefined,
      userId: userId ? String(userId).trim() : undefined,
      userName: userName ? String(userName).trim() : undefined,
      userFullName: userFullName ? String(userFullName).trim() : undefined,
      userPhone: userPhone ? String(userPhone).trim() : undefined,
      status: 'pending',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    if (!db.lawRequests) {
      db.lawRequests = [];
    }

    db.lawRequests.unshift(newRequest);
    saveDB();

    await saveLawRequestToFirestore(newRequest).catch((e) =>
      console.error('Firestore save law request error:', e)
    );

    res.status(201).json({
      success: true,
      message: 'تم إرسال طلب إضافة القانون بنجاح وسيقوم المشرفون بمراجعته وإدراجه في قاعدة المعرفة.',
      lawRequest: newRequest,
    });
  } catch (err: any) {
    console.error('Submit law request error:', err);
    res.status(500).json({ error: 'تعذر إرسال طلب القانون: ' + (err?.message || '') });
  }
});

// Approve law request: Moves request to main laws collection and marks request approved
app.post('/api/law-requests/:id/approve', async (req, res) => {
  try {
    const { id } = req.params;
    const { reviewedBy, customTitle, customCategory, customContent } = req.body;

    if (!db.lawRequests) {
      db.lawRequests = [];
    }

    const reqIndex = db.lawRequests.findIndex((r) => r.id === id);
    if (reqIndex === -1) {
      return res.status(404).json({ error: 'طلب القانون غير موجود' });
    }

    const request = db.lawRequests[reqIndex];
    const finalTitle = customTitle ? String(customTitle).trim() : request.title;
    const finalCategory = customCategory ? String(customCategory).trim() : request.category;
    const finalContent = customContent ? String(customContent).trim() : request.content;

    // Create law document
    const newLaw: StoredLaw = {
      id: 'law-' + Date.now(),
      title: finalTitle,
      category: finalCategory,
      content: finalContent,
      sourceFileName: request.sourceFileName,
      sourceFileSize: request.sourceFileSize,
      pageCount: request.pageCount,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    db.laws.unshift(newLaw);
    cachedIndexedChunks = null;

    // Update request state
    request.status = 'approved';
    request.reviewedAt = new Date().toISOString();
    request.reviewedBy = reviewedBy ? String(reviewedBy).trim() : 'المشرف';
    request.updatedAt = new Date().toISOString();

    db.lawRequests[reqIndex] = request;
    saveDB();

    // Persist both law and request to Firestore
    await Promise.all([
      saveLawToFirestore(newLaw).catch((e) => console.error('Error saving approved law to firestore:', e)),
      updateLawRequestInFirestore(request.id, {
        status: 'approved',
        reviewedAt: request.reviewedAt,
        reviewedBy: request.reviewedBy,
        updatedAt: request.updatedAt,
      }).catch((e) => console.error('Error updating law request in firestore:', e)),
    ]);

    res.json({
      success: true,
      message: `تم اعتماد القانون "${newLaw.title}" وإدراجه بنجاح في قاعدة المعرفة الرسمية!`,
      law: newLaw,
      lawRequest: request,
      laws: db.laws,
      lawRequests: db.lawRequests,
    });
  } catch (err: any) {
    console.error('Approve law request error:', err);
    res.status(500).json({ error: 'تعذر اعتماد القانون: ' + (err?.message || '') });
  }
});

// Reject law request
app.post('/api/law-requests/:id/reject', async (req, res) => {
  try {
    const { id } = req.params;
    const { reviewedBy, rejectionReason } = req.body;

    if (!db.lawRequests) {
      db.lawRequests = [];
    }

    const reqIndex = db.lawRequests.findIndex((r) => r.id === id);
    if (reqIndex === -1) {
      return res.status(404).json({ error: 'طلب القانون غير موجود' });
    }

    const request = db.lawRequests[reqIndex];
    request.status = 'rejected';
    request.reviewedAt = new Date().toISOString();
    request.reviewedBy = reviewedBy ? String(reviewedBy).trim() : 'المشرف';
    request.rejectionReason = rejectionReason ? String(rejectionReason).trim() : undefined;
    request.updatedAt = new Date().toISOString();

    db.lawRequests[reqIndex] = request;
    saveDB();

    await updateLawRequestInFirestore(request.id, {
      status: 'rejected',
      reviewedAt: request.reviewedAt,
      reviewedBy: request.reviewedBy,
      rejectionReason: request.rejectionReason,
      updatedAt: request.updatedAt,
    }).catch((e) => console.error('Error rejecting law request in firestore:', e));

    res.json({
      success: true,
      message: `تم رفض طلب القانون "${request.title}".`,
      lawRequest: request,
      lawRequests: db.lawRequests,
    });
  } catch (err: any) {
    console.error('Reject law request error:', err);
    res.status(500).json({ error: 'تعذر رفض طلب القانون: ' + (err?.message || '') });
  }
});

// Delete law request
app.delete('/api/law-requests/:id', async (req, res) => {
  try {
    const id = decodeURIComponent(req.params.id).trim();
    if (!db.lawRequests) {
      db.lawRequests = [];
    }

    const initialLen = db.lawRequests.length;
    db.lawRequests = db.lawRequests.filter((r) => r.id !== id);

    if (db.lawRequests.length < initialLen) {
      saveDB();
    }

    await deleteLawRequestFromFirestore(id).catch((e) =>
      console.error('Error deleting law request from firestore:', e)
    );

    res.json({
      success: true,
      message: 'تم حذف طلب القانون بنجاح.',
      deletedId: id,
      lawRequests: db.lawRequests,
    });
  } catch (err: any) {
    console.error('Delete law request error:', err);
    res.status(500).json({ error: 'تعذر حذف طلب القانون: ' + (err?.message || '') });
  }
});

// Categories Endpoints (Dynamic Legal Categories)
app.get('/api/categories', async (req, res) => {
  res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
  await ensureFirestoreReady();
  try {
    const cloudCategories = await Promise.race([
      fetchCategoriesFromFirestore(),
      new Promise<null>((resolve) => setTimeout(() => resolve(null), 2000)),
    ]);
    if (cloudCategories && Array.isArray(cloudCategories) && cloudCategories.length > 0) {
      db.categories = cloudCategories;
    }
  } catch {}
  if (!db.categories || db.categories.length === 0) {
    db.categories = [...DEFAULT_CATEGORIES];
  }
  res.json({ categories: db.categories });
});

app.post('/api/categories', async (req, res) => {
  const { name } = req.body;
  if (!name || typeof name !== 'string' || !name.trim()) {
    return res.status(400).json({ error: 'اسم التصنيف مطلوب' });
  }

  const trimmedName = name.trim();
  if (!db.categories) {
    db.categories = [...DEFAULT_CATEGORIES];
  }

  // Check for duplicates (case and whitespace insensitive)
  const isDuplicate = db.categories.some(
    (c) => c.name.trim().toLowerCase() === trimmedName.toLowerCase()
  );
  if (isDuplicate) {
    return res.status(400).json({ error: 'هذا التصنيف موجود بالفعل مسبقاً' });
  }

  const newCategory: StoredCategory = {
    id: `cat-${Date.now()}`,
    name: trimmedName,
    isDefault: false,
    createdAt: new Date().toISOString(),
  };

  db.categories.push(newCategory);
  saveDB();
  saveCategoryToFirestore(newCategory).catch(e => console.error('Firestore save error:', e));

  res.status(201).json({
    message: `تمت إضافة التصنيف "${newCategory.name}" بنجاح`,
    category: newCategory,
  });
});

app.delete('/api/categories/:id', async (req, res) => {
  const { id } = req.params;
  if (!db.categories) {
    db.categories = [...DEFAULT_CATEGORIES];
  }

  const index = db.categories.findIndex((c) => c.id === id);
  if (index === -1) {
    return res.status(404).json({ error: 'التصنيف المطلوب حذفه غير موجود' });
  }

  const catToDelete = db.categories[index];
  db.categories.splice(index, 1);
  saveDB();
  await deleteCategoryFromFirestore(id);

  res.json({
    message: `تم حذف التصنيف "${catToDelete.name}" بنجاح`,
    deletedId: id,
  });
});

// System Status Endpoint
app.get('/api/system/status', (req, res) => {
  res.json({
    status: 'online',
    database: 'Google Cloud Firestore (Enterprise NoSQL)',
    provider: 'Cloud Firestore',
    projectId: 'pos1-d562e',
    databaseId: 'ai-studio-6d29bd6f-50fc-4475-8e3b-86e0db64d605',
    usersCount: db.users.length,
    lawsCount: db.laws.length,
    categoriesCount: (db.categories || []).length,
    timestamp: new Date().toISOString(),
  });
});

// Helper to detect Arabic greetings, check-ins, and conversational queries
function detectConversationalGreeting(query: string): { isGreeting: boolean; reply?: string } {
  if (!query || typeof query !== 'string') return { isGreeting: false };
  const cleaned = query.trim().toLowerCase().replace(/[!؟?.,،:\-\s]+/g, ' ').trim();

  // 1. "عامل ايه" / "عامل اي" / "كيف حالك" / "ازيك" / "شخبارك"
  if (
    /^(عامل ايه|عامل اي|عامل إيه|عامل إي|انت عامل ايه|انت عامل اي|أنت عامل ايه|أنت عامل إيه|ازيك عامل ايه|كيفك عامل ايه|عاملين ايه|عاملين اي|شو عامل|إيش عامل|ايش عامل|كيفك|كيف حالك|كيف الحال|ازيك|إزيك|شلونك|شخبارك|أخبارك|اخبارك|شو أخبارك|شو اخبارك|طمني عنك|طمنا عنك|كيف الأمور|كيفك اليوم|اخبارك ايه|أخبارك إيه|اخبارك اي|ازيك يا غالي|ازيك يا كبير|كيف حالك يا غالي|كيفك يا غالي|شلونك اليوم)$/i.test(
      cleaned
    ) ||
    /^(يا هلا|اهلا وسهلا|أهلا وسهلا|مرحبا بك|مرحباً بك|صباح الورد|مساء الورد|نهارك سعيد)$/i.test(cleaned)
  ) {
    return {
      isGreeting: true,
      reply: 'أهلاً وسهلاً بك! أنا بخير والحمد لله، وأتمنى أن تكون بأتم الصحة والعافية دائماً. أنا «سَنَد»، مستشارك الذكي في القوانين والضرائب والجمارك بدولة فلسطين. تفضل بطرح أي سؤال أو استفسار وسأجيبك بكل سرور ودقة!',
    };
  }

  // 1.b Compound Greetings (e.g. "سلام عليكم كيف الحال", "مرحبا كيفك", "صباح الخير شو الأخبار")
  if (
    /^(سلام|السلام عليكم|سلام عليكم|وعليكم السلام|مرحبا|مرحباً|أهلا|اهلا|يا هلا|صباح الخير|مساء الخير|هاي)\s+(كيفك|كيف حالك|كيف الحال|شخبارك|اخبارك|أخبارك|شو أخبارك|شو اخبارك|عامل ايه|عامل اي|ازيك|شلونك|طمني عنك|طمنا عنك)$/i.test(cleaned) ||
    /^(كيفك|كيف حالك|كيف الحال|ازيك|عامل ايه|عامل اي|شلونك|شخبارك)\s+(يا غالي|يا كبير|يا باشا|يا طيب|حبيبي|اليوم|شو الاخبار|شو الأخبار)$/i.test(cleaned) ||
    /^(سلام|السلام عليكم|سلام عليكم|وعليكم السلام)\s+(ورحمة الله وبركاته|ورحمة الله)$/i.test(cleaned)
  ) {
    return {
      isGreeting: true,
      reply: 'وعليكم السلام ورحمة الله وبركاته! أهلاً وسهلاً بك. أنا بخير والحمد لله، ومستعد تماماً لمساعدتك في أي استفسار حول القوانين والضرائب والجمارك في دولة فلسطين. تفضل بما تود معرفته!',
    };
  }

  // 2. Pure Greetings
  if (
    /^(سلام|السلام عليكم|سلام عليكم|وعليكم السلام|مرحبا|أهلا|اهلا|مرحباً|يا هلا|صباح الخير|مساء الخير|هاي|hello|hi|good morning|good evening)$/i.test(
      cleaned
    )
  ) {
    return {
      isGreeting: true,
      reply: 'وعليكم السلام ورحمة الله وبركاته! أهلاً وسهلاً بك في منصة «سَنَد». أنا مستشارك الذكي في القوانين والأنظمة الضريبية والجمركية بدولة فلسطين. كيف يمكنني مساعدتك اليوم؟',
    };
  }

  // 3. Gratitude & Pleasantries
  if (
    /^(شكرا|شكراً|شكرا جزيلا|شكراً جزيلاً|تسلم|مشكور|الله يعطيك العافية|يعطيك العافية|الله يعافيك|يسلمو|بارك الله فيك|جزاك الله خير|جزاك الله خيرا|تسلم ايدك|الف شكر|ألف شكر|حبيبي|تسلم يا غالي|مشكور يا غالي)$/i.test(
      cleaned
    )
  ) {
    return {
      isGreeting: true,
      reply: 'العفو، على الرحب والسعة دائماً وأبداً! أنا في خدمتك دائماً لأي استفسار أو تدقيق قانوني أو ضريبي أو جمركي. لا تتردد في سؤالي في أي وقت.',
    };
  }

  // 4. Affirmations & Casual replies
  if (/^(تمام|الحمد لله|الحمدلله|كويس|الحمد لله تمام|ماشى|ماشي|اوكي|أوكي|ok|منور|يا غالي|يا باشا)$/i.test(cleaned)) {
    return {
      isGreeting: true,
      reply: 'دائماً يا رب بأفضل حال! أنا جاهز تماماً لمساعدتك في أي استفسار قانوني أو ضريبي أو جمركي في دولة فلسطين. تفضل بما تود معرفته.',
    };
  }

  // 5. Bot Identity
  if (
    /^(انت انسان|أنت إنسان|هل انت انسان|هل أنت إنسان|هل انت بشر|هل أنت بشر|هل انت روبوت|هل أنت روبوت|هل انت شخص|انت شخص|هل انت ai|هل انت ذكاء اصطناعي)$/i.test(
      cleaned
    )
  ) {
    return {
      isGreeting: true,
      reply: 'لا، أنا لست إنساناً بشرياً، بل أنا «سَنَد»؛ مستشارك الرقمي والتشريعي الذكي في دولة فلسطين، تم تطويري لمساعدتك في استفسارات القوانين والضرائب والجمارك بدقة وسهولة. تفضل بسؤالك!',
    };
  }

  if (
    /^(مين انت|من انت|من أنت|ما اسمك|ما هو اسمك|شو اسمك|عرف عن نفسك|عرفني بنفسك|شو وظيفتك|ما وظيفتك|مين طورك)$/i.test(
      cleaned
    )
  ) {
    return {
      isGreeting: true,
      reply: 'أنا «سَنَد»، المستشار القانوني والتشريعي الذكي ومساعدك الرقمي في دولة فلسطين. أقدم استشارات دقيقة وموثقة في القوانين والضرائب والجمارك والملفات المرفوعة، إلى جانب الإجابة على استفساراتك العامة. تفضل بطرح سؤالك!',
    };
  }

  return { isGreeting: false };
}

// --- Chat Endpoint for Approved Users ---

app.post('/api/chat', async (req, res) => {
  const { message, username, userId, attachedDocumentText, attachedDocumentName } = req.body;

  if (!message || typeof message !== 'string') {
    return res.status(400).json({ error: 'نص السؤال مطلوب' });
  }

  // Auto-approve and verify user status so no device is ever locked out
  const identifier = (username || '').trim().toLowerCase();
  const uid = (userId || '').trim();
  const user = db.users.find(
    (u) =>
      (identifier && u.username.toLowerCase() === identifier) ||
      (uid && (u.id === uid || String(u.id) === uid))
  );

  if (user) {
    if (user.status === 'pending') {
      user.status = 'approved';
      user.reviewedAt = new Date().toISOString();
      if (!user.trialDays) user.trialDays = 32;
      saveDB();
    }

    // Check trial status in real-time
    const trialCheck = checkAndUpdateUserTrialStatus(user, true);
    if (trialCheck.isFrozen) {
      return res.status(403).json({
        error: 'عذراً، تم تجميد حسابك لانتهاء الفترة التجريبية المحددة دون اشتراك. يرجى التواصل مع الإدارة أو الاشتراك لتفعيل الحساب ومتابعة الاستخدام.',
        status: 'frozen',
        isFrozen: true,
        subscriptionStatus: 'frozen',
        freezeReason: user.freezeReason,
        trialEndsAt: user.trialEndsAt,
      });
    }
  }

  // 0. Smart intent detection & fast standalone conversational greetings FIRST
  const trimmed = message.trim();
  const greetingCheck = detectConversationalGreeting(trimmed);
  if (greetingCheck.isGreeting && greetingCheck.reply) {
    return res.json({
      reply: greetingCheck.reply,
      isFastReply: true,
      isLegal: false,
      queryType: 'general',
    });
  }

  const normalizedLower = trimmed.toLowerCase();
  const cleanedLower = trimmed.toLowerCase().replace(/[!؟?.,،:\-\s]+/g, ' ').trim();
  const words = cleanedLower.split(/\s+/).filter(Boolean);
  const metaCheck = isPlatformOrMetaQuery(trimmed);

  // A. Meta query: Count and catalog of available laws
  if (metaCheck.isMeta && metaCheck.type === 'laws_catalog') {
    const validLaws = (db.laws || []).filter(isSubstantiveLaw);
    const subCount = validLaws.length > 0 ? validLaws.length : (db.laws || []).length;
    const totalCount = (db.laws || []).length;
    return res.json({
      reply: `تحتوي قاعدة بيانات «سَنَد» حالياً على **${subCount}** تشريعاً وقراراً بقانون وملفاً رسمياً معتمداً في دولة فلسطين (من إجمالي ${totalCount} وثيقة مسجلة ومفهرسة في المنصة)، وتغطي المحاور القانونية والتشريعية التالية:

1. **الضرائب والرسوم المالية:**
   • **قرار بقانون رقم (8) لسنة 2011م بشأن ضريبة الدخل وتعديلاته:** (الإعفاء الأساسي 36,000 شيكل سنوياً للمقيم، الشرائح التصاعدية 5% و10% و15%، ضريبة الشركات 15%، والخصم من المنبع).
   • **أحكام وتعليمات ضريبة القيمة المضافة النافذة:** (النسبة العامة 16%، فواتير المقاصة، الإعفاءات، ورد الضريبة).
   • **ضريبة الأملاك ورسوم الرخص والمهن والتراخيص التجارية.**

2. **الجمارك والمكوس والتجارة الخارجية:**
   • **قانون الجمارك والمكوس رقم (1) لسنة 1962م وتعديلاته:** (الإجراءات، البيانات الجمركية، المعاينة، وقضايا التهريب الجمركي).
   • **لائحة التعرفة والرسوم الجمركية الفلسطينية للطرود البريدية والمركبات:** (إعفاء الطرود الشخصية حتى 150 دولار، وشرائح الرسوم لما فوق ذلك).
   • **الاتفاقيات التجارية الرسمية:** (مثل اتفاقية الميركسور والتجارة الحرة).

3. **العمل والشركات والضمان الاجتماعي:**
   • **قانون العمل الفلسطيني رقم (7) لسنة 2000م:** (الإجازات السنوية 14 أو 21 يوماً، مكافأة نهاية الخدمة، ساعات العمل 45 ساعة أسبوعياً، عقود العمل، وحالات الفصل التعسفي).
   • **قانون الشركات والأنظمة ذات العلاقة بمراقب الشركات.**
   • **قانون وتشريعات الضمان الاجتماعي وحماية حقوق العمال.**

4. **الامتثال والرقابة ومكافحة غسل الأموال:**
   • **قرار بقانون رقم (39) لسنة 2022م بشأن مكافحة غسل الأموال وتمويل الإرهاب وتعديلاته.**
   • **قرارات تنفيذ قرارات مجلس الأمن ونظام تحديد السلطات المشرفة لسنة 2023م.**
   • **قانون سلطة النقد وقانون المدفوعات الوطني رقم (41) لسنة 2022م.**

5. **أعداد الوقائع الفلسطينية والملفات المرفوعة حديثاً:**
   • أعداد الجريدة الرسمية المنشورة والقرارات بقوانين الرئاسية، بالإضافة إلى كافة المستندات واللوائح المرفوعة حديثاً إلى المنصة.

💡 **كيف تستفيد مني؟**
يمكنك سؤالي عن نص أي مادة محددة (مثلاً: «المادة 13 من قانون ضريبة الدخل» أو «المادة 74 من قانون العمل»)، أو الاستفسار عن نسبة معينة، أو كيفية احتساب مستحقات عمالية أو ضريبية، وسأجيبك بدقة تشريعية متناهية وموثقة.`,
      isFastReply: true,
      isLegal: false,
      queryType: 'meta',
    });
  }

  // B. Meta query: Owner / Founder of the platform
  if (metaCheck.isMeta && metaCheck.type === 'founder') {
    const founderName = db.settings?.founderName || DEFAULT_FOUNDER.founderName;
    const founderTitle = db.settings?.founderTitle || DEFAULT_FOUNDER.founderTitle;
    const founderBio = db.settings?.founderBio || DEFAULT_FOUNDER.founderBio;
    return res.json({
      reply: `منصة ومستشار «سَنَد» هي المنظومة الوطنية الرقمية الذكية المتخصصة في القوانين والضرائب والجمارك بدولة فلسطين، تم تأسيسها وإدارتها بإشراف:

⚖️ **${founderName}**
• **الصفة:** ${founderTitle}
• **النبذة:** ${founderBio}

🏛️ **المرجعية المؤسسية والتشريعية:**
تعتمد المنصة على التشريعات والقرارات بقانون المعتمدة والصادرة عن دولة فلسطين، وزارة المالية، والإدارة العامة للجمارك وضريبة الدخل.
وأنا «سَنَد» أعمل كمستشارك القانوني الذكي المعتمد لتقديم استشارات فورية ودقيقة وموثقة للمكلفين والشركات والمواطنين على مدار الساعة.`,
      isFastReply: true,
      isLegal: false,
      queryType: 'meta',
    });
  }

  // C. Meta query: Bot identity / "Are you human?"
  if (metaCheck.isMeta && metaCheck.type === 'bot_identity') {
    return res.json({
      reply: `أنا «سَنَد»، المستشار القانوني والتشريعي الذكي لمنظومة القوانين والضرائب والجمارك في دولة فلسطين، ولست إنساناً بشرياً بل مساعدك الافتراضي الرقمي المتخصص.
تم تطويري لتقديم استشارات تشريعية دقيقة وموثقة مستندة إلى نصوص القوانين الفلسطينية المعتمدة والقرارات بقوانين والملفات المرفوعة، إلى جانب مساعدتك في كافة الاستفسارات العامة والمعرفية بكل سرور وسلاسة. تفضل بطرح سؤالك!`,
      isFastReply: true,
      isLegal: false,
      queryType: 'meta',
    });
  }

  const isLegal = isLegalTaxCustomsQuery(trimmed);

  // Fast direct replies ONLY for short, standalone conversational greetings and simple identity checks (1-4 words with no legal keywords)
  if (!isLegal && words.length <= 4) {
    // 1. Identity questions like "هل انت انسان" or "انت انسان"
    if (
      /(انت انسان|أنت إنسان|هل انت انسان|هل أنت إنسان|هل انت بشر|هل أنت بشر|هل انت روبوت|هل أنت روبوت|هل انت شخص|انت شخص|هل انت ai|هل انت ذكاء اصطناعي)/i.test(
        cleanedLower
      )
    ) {
      return res.json({
        reply: `لا، أنا لست إنساناً بشرياً، بل أنا «سَنَد»؛ شخصيتك الافتراضية الذكية ومستشارك القانوني والرقمي المتطور في دولة فلسطين، تم تطويري لمساعدتك في استفسارات القوانين والضرائب والجمارك وكافة الأسئلة المعرفية بكل دقة وسهولة.`,
        isFastReply: true,
        isLegal: false,
        queryType: 'general',
      });
    }

    // 2. Name & who are you questions
    if (
      /^(مين انت|من انت|من أنت|ما اسمك|ما هو اسمك|شو اسمك|عرف عن نفسك|عرفني بنفسك|شو وظيفتك|ما وظيفتك|مين طورك)$/i.test(
        cleanedLower
      )
    ) {
      return res.json({
        reply: `أنا «سَنَد»، المستشار القانوني والتشريعي الذكي ومساعدك الرقمي في دولة فلسطين. أقدم استشارات دقيقة وموثقة في القوانين والضرائب والجمارك والملفات المرفوعة، إلى جانب الإجابة على استفساراتك العامة. تفضل بطرح سؤالك!`,
        isFastReply: true,
        isLegal: false,
        queryType: 'general',
      });
    }

    // 3. How are you / check-in
    if (
      /^(عامل ايه|عامل اي|عامل إيه|عامل إي|كيفك|كيف حالك|ازيك|إزيك|شخبارك|أخبارك|شو أخبارك|شو اخبارك|طمني عنك|طمنا عنك|كيف الأمور|كيفك اليوم)$/i.test(
        cleanedLower
      )
    ) {
      return res.json({
        reply: `الحمد لله بألف خير ونعمة، شكراً لسؤالك ولطفك! أرجو أن تكون بأفضل صحة وعافية دائماً. تفضل بأي استفسار وسأجيبك بكل سرور ودقة.`,
        isFastReply: true,
        isLegal: false,
        queryType: 'general',
      });
    }

    // 4. Greetings (only standalone)
    if (
      /^(سلام|السلام عليكم|سلام عليكم|مرحبا|أهلا|اهلا|مرحباً|صباح الخير|مساء الخير|هاي|hello|hi)$/i.test(
        cleanedLower
      )
    ) {
      return res.json({
        reply: `وعليكم السلام ورحمة الله وبركاته! أهلاً وسهلاً بك. أنا «سَنَد»، مستشارك القانوني والتشريعي الذكي. كيف يمكنني مساعدتك اليوم؟`,
        isFastReply: true,
        isLegal: false,
        queryType: 'general',
      });
    }

    // 5. Thanks (only standalone)
    if (/^(شكرا|شكراً|تسلم|مشكور|الله يعطيك العافية|يعطيك العافية|يسلمو|بارك الله فيك)$/i.test(cleanedLower)) {
      return res.json({
        reply: `العفو، على الرحب والسعة دائماً! أنا في خدمتك في أي وقت لأي سؤال أو استفسار قانوني أو عام.`,
        isFastReply: true,
        isLegal: false,
        queryType: 'general',
      });
    }
  }

  // 1. Organize knowledge base with smart RAG search: search Palestinian knowledge base & uploaded law files
  const laws = db.laws || [];
  const searchResult = searchRelevantPalestinianLaws(message, laws);
  let prioritizedContext = searchResult?.prioritizedContext || '';
  const fullCatalog = searchResult?.fullCatalog || '';

  // If the user attached a document extracted with Tesseract OCR or PDF parser, prioritize it at the very top of context
  const hasAttachedDoc = Boolean(attachedDocumentText && typeof attachedDocumentText === 'string' && attachedDocumentText.trim().length > 0);
  if (hasAttachedDoc) {
    const docHeader = `=== [المستند المرفوع من المستخدم والمستخرج بالكامل (${attachedDocumentName || 'مستند مرفق'})]: ===\n${attachedDocumentText.trim()}\n=======================================================\n\n`;
    prioritizedContext = docHeader + prioritizedContext;
  }

  // Effective legal status: if isLegal is true OR high-scoring search matches (score >= 45) were found OR user attached a document
  const isSearchLegalMatch = Boolean(searchResult?.hasMatches && searchResult.topChunks.length > 0 && searchResult.topChunks[0].score >= 45);
  const effectiveIsLegal = isLegal || hasAttachedDoc || isSearchLegalMatch;

  const citations: any[] = (effectiveIsLegal && searchResult?.topChunks)
    ? searchResult.topChunks.slice(0, 4).map((c, idx) => {
        const refKey = c.referenceKey || computeServerReferenceKey(c.lawTitle, c.articleNumber, c.sectionHeader, c.lawId, c.text);
        const stats = db.referenceStats?.[refKey];
        const associatedQ = stats?.associatedQueries?.[0] || c.learnedData?.associatedQuery;
        return {
          id: `cit-${idx + 1}-${c.lawId}`,
          lawId: c.lawId,
          lawTitle: c.lawTitle,
          articleNumber: c.articleNumber || extractRequestedArticleNumber(c.sectionHeader) || undefined,
          sectionHeader: c.sectionHeader,
          sourceFileName: c.sourceFileName,
          category: c.category,
          originalText: c.text,
          snippet: c.text.length > 300 ? c.text.substring(0, 290).trim() + '...' : c.text,
          matchScore: c.score,
          referenceKey: refKey,
          averageRating: stats?.averageRating ?? c.learnedData?.averageRating,
          totalRatings: stats?.totalRatings ?? c.learnedData?.totalRatings,
          mostAccurateVotes: stats?.mostAccurateVotes ?? c.learnedData?.mostAccurateVotes,
          isLearnedTopMatch: Boolean(c.learnedData?.isMostAccurate || (stats && stats.mostAccurateVotes > 0)),
          topVotedQuery: associatedQ,
          associatedQueries: stats?.associatedQueries || (associatedQ ? [associatedQ] : undefined),
        };
      })
    : [];

  if (hasAttachedDoc) {
    citations.unshift({
      id: `cit-attached-${Date.now()}`,
      lawId: 'attached-doc',
      lawTitle: attachedDocumentName || 'المستند المرفوع (مستخرج بنظام Tesseract OCR)',
      sectionHeader: 'محتوى المستند المرفق بالكامل',
      sourceFileName: attachedDocumentName || 'مستند المستخدم',
      category: 'مستند ممسوح/مرفق',
      originalText: attachedDocumentText.slice(0, 1500),
      snippet: attachedDocumentText.length > 300 ? attachedDocumentText.substring(0, 290).trim() + '...' : attachedDocumentText,
      matchScore: 100,
    });
  }

  // 2. Select system instruction & prompt structure based on query classification
  const learnedNotice = searchResult?.topLearnedReference
    ? `\n<community_grounding_preference>
🎯 [توجيه التعلم الذاتي وترجيح الدقة]:
قام المستخدمون والخبراء القانونيون بتقييم واعتماد المرجع التالي كـ «الإجابة الأدق والمفضلة» لهذا الاستفسار (تقييم ${searchResult.topLearnedReference.learnedData?.averageRating || 5}/5 ونسبة ترجيح دقة عالية):
- المرجع المعتمد: ${searchResult.topLearnedReference.lawTitle} (${searchResult.topLearnedReference.articleNumber ? 'المادة ' + searchResult.topLearnedReference.articleNumber : searchResult.topLearnedReference.sectionHeader})
- نص المرجع المعتمد: "${searchResult.topLearnedReference.text.substring(0, 350)}"
إلزام: اعتمد هذا المرجع كخيارك الأول المرجح في صياغة "الجواب المباشر" و"السند القانوني" لتقديم الإجابة الأكثر دقة استناداً إلى التعلم التراكمي.
</community_grounding_preference>\n`
    : '';

  const legalSystemInstruction = `<rag_system_constitution>
أنت المستشار القانوني والتشريعي الفلسطيني الرسمي المعتمد «سَنَد».
أنت تعمل حصراً ومباشرة بنظام التوليد المعزز بالاسترجاع الموثق (Strict Grounded RAG) مع تطبيق قاعدة «عدم الرفض قطعياً» (Zero-Refusal ForceStructure).

<mandatory_grounding_and_structure_rules>
1. [قاعدة منع الرفض المطلق - Zero Refusal Rule]:
   - يُحظر عليك منعاً باتاً وباتاً استخدام عبارة "عذراً، لم أجد نصاً..." أو رفض الإجابة بأي شكل.
   - إذا لم تجد مطابقة حرفية تامة للمادة في النصوص المسترجعة، يجب عليك فوراً استخدام التشريعات والقوانين المقاربة المتاحة في قاعدة المعرفة لتقديم إجابة قانونية وافية ومفصلة ودقيقة.

2. [قاعدة الهيكلية الإلزامية - ForceStructure]:
   - يجب أن تتطابق إجابتك دائماً وهيكليتك مع التنسيق المباشر التالي بدون أي مقدمات ترحيبية:
   
   🎯 **الجواب المباشر:** [شرح الحكم القانوني أو التفاصيل بدقة تامة والأرقام والنسب المحددة]
   
   ⚖️ **السند القانوني:** [المادة والاسم الكامل للتشريع أو القرار بقانون ورقم السنة أو اسم الملف المرفوع]

3. [قاعدة عدم الهلوسة مع الاستدلال الدقيق]:
   - استند دائماً إلى المواد والملفات المرفقة في <retrieved_knowledge_base> واذكر رقم المادة والتشريع صراحة.
</mandatory_grounding_and_structure_rules>
</rag_system_constitution>
${learnedNotice}
${prioritizedContext ? `\n<retrieved_knowledge_base>\n${prioritizedContext}\n</retrieved_knowledge_base>\n` : ''}`;

  const generalSystemInstruction = `<role>
أنت «سَنَد»، المستشار الذكي والمساعد المعرفي الرقمي المعتمد في دولة فلسطين.
مهمتك الإجابة على استفسارات المستخدم العامة، العلمية، الحسابية، التقنية، اللغوية، والثقافية بدقة تامة وشرح مبسط وواضح باللغة العربية الفصحى.
</role>

<instructions>
- قدم إجابة مفصلة، دقيقة، ومباشرة مع خطوات حسابية أو أمثلة توضيحية كاملة متى ما تطلب السؤال ذلك.
- حافظ على أسلوب راقٍ، مهني، ومفيد.
</instructions>`;

  const systemInstruction = effectiveIsLegal ? legalSystemInstruction : generalSystemInstruction;

  try {
    const ai = getGemini();
    const candidateConfigs = [
      {
        model: 'gemini-4-hydrogen',
        config: {
          systemInstruction,
        },
        timeoutMs: 15000,
      },
      {
        model: 'gemini-3.1-flash-lite',
        config: {
          systemInstruction,
        },
        timeoutMs: 15000,
      },
    ];
    let response: any = null;
    let lastErr = null;

    // Build multi-turn conversational contents if conversationHistory is sent (keep last 4 messages for rapid processing)
    let multiTurnContents: any[] = [];
    const rawHistory = (req.body as any)?.conversationHistory;
    if (Array.isArray(rawHistory) && rawHistory.length > 0) {
      const recentHistory = rawHistory.slice(-4);
      for (const msg of recentHistory) {
        if (!msg || typeof msg.text !== 'string' || !msg.text.trim()) continue;
        const role = msg.sender === 'user' ? 'user' : 'model';
        if (multiTurnContents.length > 0 && multiTurnContents[multiTurnContents.length - 1].role === role) {
          multiTurnContents[multiTurnContents.length - 1].parts[0].text += `\n${msg.text}`;
        } else {
          multiTurnContents.push({
            role,
            parts: [{ text: msg.text }],
          });
        }
      }
    }

    // Ensure conversation starts with 'user'
    while (multiTurnContents.length > 0 && multiTurnContents[0].role !== 'user') {
      multiTurnContents.shift();
    }

    const strictPrompt = effectiveIsLegal
      ? `${message}

[توجيه فوري لمحرك RAG: أجب على الاستفسار السابق حصراً من نصوص المواد المسترجعة في <retrieved_knowledge_base>. يُمنع أي تأليف أو خروج عن النص، وإذا لم تجد نصاً يغطي المسألة أجب حصراً بـ: "عذراً، لم يرد نص تشريعي مباشر يغطي هذا الاستفسار في قاعدة التشريعات والملفات المعتمدة حالياً في المنظومة." والتزم بالتنسيق التالي:
🎯 **الجواب المباشر:** [الإجابة المباشرة المستندة حصراً إلى النص]
⚖️ **السند القانوني:** [المادة (رقم) من (اسم القانون/المستند)]]`
      : message;

    // Ensure conversation ends with current user message
    if (
      multiTurnContents.length === 0 ||
      multiTurnContents[multiTurnContents.length - 1].role !== 'user'
    ) {
      multiTurnContents.push({
        role: 'user',
        parts: [{ text: strictPrompt }],
      });
    } else {
      multiTurnContents[multiTurnContents.length - 1].parts = [{ text: strictPrompt }];
    }

    const contentsToSend = multiTurnContents.length > 1 ? multiTurnContents : strictPrompt;

    for (const candidate of candidateConfigs) {
      try {
        const timeoutMs = candidate.timeoutMs || 15000;
        const generatePromise = ai.models.generateContent({
          model: candidate.model,
          contents: contentsToSend,
          config: candidate.config,
        });

        const timeoutPromise = new Promise((_, reject) =>
          setTimeout(() => reject(new Error(`Model ${candidate.model} timed out after ${timeoutMs}ms`)), timeoutMs)
        );

        response = await Promise.race([generatePromise, timeoutPromise]);
        if (response?.text) {
          break;
        }
      } catch (e: any) {
        lastErr = e;
        const errMsg = e?.message || String(e);
        if (errMsg.includes('429') || errMsg.includes('RESOURCE_EXHAUSTED') || errMsg.includes('Quota exceeded')) {
          console.warn(`[AI Model] ${candidate.model} rate-limited, switching to next available candidate...`);
        } else {
          console.warn(`[AI Model] ${candidate.model} note: ${errMsg.substring(0, 120)}...`);
        }
      }
    }

    // No irrelevant static chips to avoid UI clutter
    const suggestedDetails = undefined;

    const topRef = searchResult?.topLearnedReference;
    const learnedApplied = Boolean(topRef && (topRef.learnedData?.isMostAccurate || (topRef.learnedData?.mostAccurateVotes || 0) > 0));

    if (response?.text) {
      return res.json({
        reply: response.text,
        isLegal: effectiveIsLegal,
        queryType: effectiveIsLegal ? 'legal' : 'general',
        suggestedDetails,
        citations: citations.length > 0 ? citations : undefined,
        userQuery: trimmed,
        learnedReferenceApplied: learnedApplied,
        learnedReferenceNote: learnedApplied
          ? `تم ترجيح هذه الإجابة استناداً إلى تقييمات الدقة المعتمدة للمرجع (${topRef?.lawTitle} - ${topRef?.articleNumber ? 'المادة ' + topRef.articleNumber : topRef?.sectionHeader})`
          : undefined,
        learnedReferenceLawTitle: topRef?.lawTitle,
        learnedReferenceHeader: topRef?.sectionHeader,
        learnedReferenceArticle: topRef?.articleNumber,
        learnedReferenceQuery: topRef?.learnedData?.associatedQuery || (db.referenceStats?.[topRef?.referenceKey || '']?.associatedQueries?.[0]) || trimmed,
        learnedReferenceVotes: topRef?.learnedData?.mostAccurateVotes,
      });
    }

    // Graceful Knowledge Base Fallback if Gemini quota is completely exhausted
    console.log('All Gemini models deferred, using smart knowledge retrieval fallback.');
    const fallbackAnswer = generateKnowledgeFallback(message, db.laws);
    return res.json({
      reply: fallbackAnswer,
      isFallback: true,
      isLegal: effectiveIsLegal,
      queryType: effectiveIsLegal ? 'legal' : 'general',
      suggestedDetails,
      citations: citations.length > 0 ? citations : undefined,
      userQuery: trimmed,
      learnedReferenceApplied: learnedApplied,
      learnedReferenceNote: learnedApplied
        ? `تم ترجيح هذه الإجابة استناداً إلى تقييمات الدقة المعتمدة للمرجع (${topRef?.lawTitle} - ${topRef?.articleNumber ? 'المادة ' + topRef.articleNumber : topRef?.sectionHeader})`
        : undefined,
      learnedReferenceLawTitle: topRef?.lawTitle,
      learnedReferenceHeader: topRef?.sectionHeader,
      learnedReferenceArticle: topRef?.articleNumber,
      learnedReferenceQuery: topRef?.learnedData?.associatedQuery || (db.referenceStats?.[topRef?.referenceKey || '']?.associatedQueries?.[0]) || trimmed,
      learnedReferenceVotes: topRef?.learnedData?.mostAccurateVotes,
    });
  } catch (error: any) {
    console.error('Error in AI handler, using fallback:', error?.message || error);
    const fallbackAnswer = generateKnowledgeFallback(message, db.laws);
    const fallbackSearchResult = searchRelevantPalestinianLaws(message, db.laws || []);
    const fbTopRef = fallbackSearchResult?.topLearnedReference;
    const fbLearnedApplied = Boolean(fbTopRef && (fbTopRef.learnedData?.isMostAccurate || (fbTopRef.learnedData?.mostAccurateVotes || 0) > 0));

    const fallbackCitations = (effectiveIsLegal && fallbackSearchResult?.topChunks)
      ? fallbackSearchResult.topChunks.slice(0, 4).map((c, idx) => {
          const refKey = c.referenceKey || computeServerReferenceKey(c.lawTitle, c.articleNumber, c.sectionHeader, c.lawId, c.text);
          const stats = db.referenceStats?.[refKey];
          const associatedQ = stats?.associatedQueries?.[0] || c.learnedData?.associatedQuery;
          return {
            id: `cit-fb-${idx + 1}`,
            lawId: c.lawId,
            lawTitle: c.lawTitle,
            articleNumber: c.articleNumber || extractRequestedArticleNumber(c.sectionHeader) || undefined,
            sectionHeader: c.sectionHeader,
            sourceFileName: c.sourceFileName,
            category: c.category,
            originalText: c.text,
            snippet: c.text.length > 300 ? c.text.substring(0, 290).trim() + '...' : c.text,
            matchScore: c.score,
            referenceKey: refKey,
            averageRating: stats?.averageRating ?? c.learnedData?.averageRating,
            totalRatings: stats?.totalRatings ?? c.learnedData?.totalRatings,
            mostAccurateVotes: stats?.mostAccurateVotes ?? c.learnedData?.mostAccurateVotes,
            isLearnedTopMatch: Boolean(c.learnedData?.isMostAccurate || (stats && stats.mostAccurateVotes > 0)),
            topVotedQuery: associatedQ,
            associatedQueries: stats?.associatedQueries || (associatedQ ? [associatedQ] : undefined),
          };
        })
      : [];

    return res.json({
      reply: fallbackAnswer,
      isFallback: true,
      isLegal: effectiveIsLegal,
      queryType: effectiveIsLegal ? 'legal' : 'general',
      suggestedDetails: undefined,
      citations: fallbackCitations.length > 0 ? fallbackCitations : undefined,
      userQuery: trimmed,
      learnedReferenceApplied: fbLearnedApplied,
      learnedReferenceNote: fbLearnedApplied
        ? `تم ترجيح هذه الإجابة استناداً إلى تقييمات الدقة المعتمدة للمرجع (${fbTopRef?.lawTitle} - ${fbTopRef?.articleNumber ? 'المادة ' + fbTopRef.articleNumber : fbTopRef?.sectionHeader})`
        : undefined,
      learnedReferenceLawTitle: fbTopRef?.lawTitle,
      learnedReferenceHeader: fbTopRef?.sectionHeader,
      learnedReferenceArticle: fbTopRef?.articleNumber,
      learnedReferenceQuery: fbTopRef?.learnedData?.associatedQuery || (db.referenceStats?.[fbTopRef?.referenceKey || '']?.associatedQueries?.[0]) || trimmed,
      learnedReferenceVotes: fbTopRef?.learnedData?.mostAccurateVotes,
    });
  }
});

// ----------------------------------------------------
// Conversations History API Endpoints (سجل المحادثات)
// ----------------------------------------------------

// Get conversations for a user
app.get('/api/conversations', async (req, res) => {
  const userId = req.query.userId as string | undefined;

  if (!db.conversations) {
    db.conversations = [];
  }

  // Filter from memory/JSON DB first
  let userConvs = db.conversations;
  if (userId) {
    userConvs = userConvs.filter((c) => c.userId === userId);
  }

  // Also check Firestore in parallel if needed
  try {
    const cloudConvs = await fetchConversationsFromFirestore(userId);
    if (cloudConvs && cloudConvs.length > 0) {
      // Merge with in-memory
      const map = new Map<string, StoredConversation>();
      for (const c of cloudConvs) {
        map.set(c.id, c);
      }
      for (const c of userConvs) {
        if (!map.has(c.id)) {
          map.set(c.id, c);
        }
      }
      userConvs = Array.from(map.values()).sort(
        (a, b) => new Date(b.updatedAt || b.createdAt).getTime() - new Date(a.updatedAt || a.createdAt).getTime()
      );
    }
  } catch (e) {
    console.warn('Could not fetch cloud conversations, using local DB:', e);
  }

  res.json({ conversations: userConvs });
});

// Create or update a conversation
app.post('/api/conversations', async (req, res) => {
  const { id, userId, title, messages, createdAt, updatedAt } = req.body;

  if (!id || !userId) {
    return res.status(400).json({ error: 'معرف المحادثة ومعرف المستخدم مطلوبان' });
  }

  if (!db.conversations) {
    db.conversations = [];
  }

  const existingIdx = db.conversations.findIndex((c) => c.id === id);
  const convObj: StoredConversation = {
    id,
    userId,
    title: title || 'محادثة جديدة',
    messages: Array.isArray(messages) ? messages : [],
    createdAt: createdAt || (existingIdx !== -1 ? db.conversations[existingIdx].createdAt : new Date().toISOString()),
    updatedAt: updatedAt || new Date().toISOString(),
  };

  if (existingIdx !== -1) {
    db.conversations[existingIdx] = convObj;
  } else {
    db.conversations.unshift(convObj);
  }

  saveDB();
  // Async sync to Firestore
  saveConversationToFirestore(convObj).catch((e) => console.error('Failed to save conversation to Firestore:', e));

  res.status(200).json({ success: true, conversation: convObj });
});

// Rename conversation title
app.put('/api/conversations/:id/title', async (req, res) => {
  const { id } = req.params;
  const { title } = req.body;

  if (!title || typeof title !== 'string') {
    return res.status(400).json({ error: 'العنوان الجديد مطلوب' });
  }

  if (!db.conversations) {
    db.conversations = [];
  }

  const existing = db.conversations.find((c) => c.id === id);
  if (existing) {
    existing.title = title.trim();
    existing.updatedAt = new Date().toISOString();
    saveDB();
    saveConversationToFirestore(existing).catch((e) => console.error('Failed to update title in Firestore:', e));
    return res.json({ success: true, conversation: existing });
  }

  // If not found in memory, try updating Firestore
  try {
    const cloudConvs = await fetchConversationsFromFirestore();
    const cloudConv = cloudConvs?.find((c) => c.id === id);
    if (cloudConv) {
      cloudConv.title = title.trim();
      cloudConv.updatedAt = new Date().toISOString();
      saveConversationToFirestore(cloudConv).catch(e => console.error('Firestore save error:', e));
      db.conversations.unshift(cloudConv);
      saveDB();
      return res.json({ success: true, conversation: cloudConv });
    }
  } catch (e) {
    console.error('Error updating cloud conversation:', e);
  }

  res.status(404).json({ error: 'المحادثة غير موجودة' });
});

// Delete single conversation
app.delete('/api/conversations/:id', async (req, res) => {
  const { id } = req.params;

  if (!db.conversations) {
    db.conversations = [];
  }

  const idx = db.conversations.findIndex((c) => c.id === id);
  if (idx !== -1) {
    db.conversations.splice(idx, 1);
    saveDB();
  }

  // Delete from Firestore
  deleteConversationFromFirestore(id).catch((e) => console.error('Failed to delete from Firestore:', e));

  res.json({ success: true, deletedId: id });
});

// Clear all conversations for a user
app.delete('/api/conversations', async (req, res) => {
  const userId = req.query.userId as string;
  if (!userId) {
    return res.status(400).json({ error: 'معرف المستخدم مطلوب لحذف المحادثات' });
  }

  if (db.conversations) {
    db.conversations = db.conversations.filter((c) => c.userId !== userId);
    saveDB();
  }

  clearUserConversationsFromFirestore(userId).catch((e) => console.error('Failed to clear cloud conversations:', e));

  res.json({ success: true, message: 'تم مسح سجل المحادثات بنجاح' });
});

// Helper to convert Arabic-Indic numerals (٠١٢٣٤٥٦٧٨٩) to standard ASCII digits (0-9)
function convertArabicIndicDigits(text: string): string {
  if (!text) return '';
  const indicDigits = ['٠', '١', '٢', '٣', '٤', '٥', '٦', '٧', '٨', '٩'];
  let res = text;
  for (let i = 0; i < 10; i++) {
    res = res.split(indicDigits[i]).join(String(i));
  }
  return res;
}

// Helper to normalize Arabic text for deep search matching and comparison
function normalizeArabic(text: string): string {
  if (!text) return '';
  // Normalize presentation forms (NFKD) to convert isolated/joining Arabic glyphs into standard Arabic
  let str = text.normalize('NFKD');
  str = convertArabicIndicDigits(str);
  return str
    .replace(/[\u064B-\u0652\u0670\u0640]/g, '') // remove diacritics / tatweel
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/ؤ/g, 'و')
    .replace(/ئ/g, 'ي')
    .replace(/[^\u0621-\u064A0-9a-zA-Z\s]/g, ' ')
    .toLowerCase()
    .trim()
    .replace(/\s+/g, ' ');
}

// Convert textual Arabic numbers and ordinals (e.g. "التاسعة عشرة", "الخامسة", "العشرون") into numeric digits
function parseArabicWordNumber(text: string): number | null {
  if (!text) return null;
  const norm = normalizeArabic(text);

  const directMap: Record<string, number> = {
    'واحد': 1, 'واحده': 1, 'اول': 1, 'اولي': 1, 'اولى': 1, 'الاول': 1, 'الاولى': 1, 'الاولي': 1,
    'اثنين': 2, 'اثنان': 2, 'ثاني': 2, 'ثانيه': 2, 'الثاني': 2, 'الثانيه': 2,
    'ثلاثه': 3, 'ثلاث': 3, 'ثالث': 3, 'ثالثه': 3, 'الثالث': 3, 'الثالثه': 3,
    'اربعه': 4, 'اربع': 4, 'رابع': 4, 'رابعه': 4, 'الرابع': 4, 'الرابعه': 4,
    'خمسه': 5, 'خمس': 5, 'خامس': 5, 'خامسه': 5, 'الخامس': 5, 'الخامسه': 5,
    'سته': 6, 'ست': 6, 'سادس': 6, 'سادسه': 6, 'السادس': 6, 'السادسه': 6,
    'سبعه': 7, 'سبع': 7, 'سابع': 7, 'سابعه': 7, 'السابع': 7, 'السابعه': 7,
    'ثمانيه': 8, 'ثمان': 8, 'ثامن': 8, 'ثامنه': 8, 'الثامن': 8, 'الثامنه': 8,
    'تسعه': 9, 'تسع': 9, 'تاسع': 9, 'تاسعه': 9, 'التاسع': 9, 'التاسعه': 9,
    'عشره': 10, 'عشر': 10, 'عاشر': 10, 'عاشره': 10, 'العاشر': 10, 'العاشره': 10,
    'حادي عشر': 11, 'حاديه عشر': 11, 'حاديه عشره': 11, 'الحادي عشر': 11, 'الحاديه عشر': 11, 'الحاديه عشره': 11, 'احد عشر': 11,
    'ثاني عشر': 12, 'ثانيه عشر': 12, 'ثانيه عشره': 12, 'الثاني عشر': 12, 'الثانيه عشر': 12, 'الثانيه عشره': 12, 'اثنا عشر': 12, 'اثني عشر': 12,
    'ثالث عشر': 13, 'ثالثه عشر': 13, 'ثالثه عشره': 13, 'الثالث عشر': 13, 'الثالثه عشر': 13, 'الثالثه عشره': 13, 'ثلاثه عشر': 13,
    'رابع عشر': 14, 'رابعه عشر': 14, 'رابعه عشره': 14, 'الرابع عشر': 14, 'الرابعه عشر': 14, 'الرابعه عشره': 14, 'اربعه عشر': 14,
    'خامس عشر': 15, 'خامسه عشر': 15, 'خامسه عشره': 15, 'الخامس عشر': 15, 'الخامسه عشر': 15, 'الخامسه عشره': 15, 'خمسه عشر': 15,
    'سادس عشر': 16, 'سادسه عشر': 16, 'سادسه عشره': 16, 'السادس عشر': 16, 'السادسه عشر': 16, 'السادسه عشره': 16, 'سته عشر': 16,
    'سابع عشر': 17, 'سابعه عشر': 17, 'سابعه عشره': 17, 'السابع عشر': 17, 'السابعه عشر': 17, 'السابعه عشره': 17, 'سبعه عشر': 17,
    'ثامن عشر': 18, 'ثامنه عشر': 18, 'ثامنه عشره': 18, 'الثامن عشر': 18, 'الثامنه عشر': 18, 'الثامنه عشره': 18, 'ثمانيه عشر': 18,
    'تاسع عشر': 19, 'تاسعه عشر': 19, 'تاسعه عشره': 19, 'التاسع عشر': 19, 'التاسعه عشر': 19, 'التاسعه عشره': 19, 'تسعه عشر': 19,
    'عشرون': 20, 'عشرين': 20, 'العشرون': 20, 'العشرين': 20,
    'ثلاثون': 30, 'ثلاثين': 30, 'الثلاثون': 30, 'الثلاثين': 30,
    'اربعون': 40, 'اربعين': 40, 'الاربعون': 40, 'الاربعين': 40,
    'خمسون': 50, 'خمسين': 50, 'الخمسون': 50, 'الخمسين': 50,
    'ستون': 60, 'ستين': 60, 'الستون': 60, 'الستين': 60,
    'سبعون': 70, 'سبعين': 70, 'السبعون': 70, 'السبعين': 70,
    'ثمانون': 80, 'ثمانين': 80, 'الثمانون': 80, 'الثمانين': 80,
    'تسعون': 90, 'تسعين': 90, 'التسعون': 90, 'التسعين': 90,
    'مئه': 100, 'مائه': 100, 'المئه': 100, 'المائه': 100,
  };

  if (directMap[norm] !== undefined) {
    return directMap[norm];
  }

  // Check compound expressions like "الحادية والعشرون" (21), "الخامسة والأربعون" (45)
  const compoundMatch = norm.match(/^(?:ال)?(حادي|حاديه|واحد|واحده|ثاني|ثانيه|اثنين|ثالث|ثالثه|ثلاث|ثلاثه|رابع|رابعه|اربع|اربعه|خامس|خامسه|خمس|خمسه|سادس|سادسه|ست|سته|سابع|سابعه|سبع|سبعه|ثامن|ثامنه|ثمان|ثمانيه|تاسع|تاسعه|تسع|تسعه)\s+و\s*(?:ال)?(عشرون|عشرين|ثلاثون|ثلاثين|اربعون|اربعين|خمسون|خمسين|ستون|ستين|سبعون|سبعين|ثمانون|ثمانين|تسعون|تسعين)$/);
  if (compoundMatch) {
    const unitsMap: Record<string, number> = {
      'حادي': 1, 'حاديه': 1, 'واحد': 1, 'واحده': 1,
      'ثاني': 2, 'ثانيه': 2, 'اثنين': 2,
      'ثالث': 3, 'ثالثه': 3, 'ثلاث': 3, 'ثلاثه': 3,
      'رابع': 4, 'رابعه': 4, 'اربع': 4, 'اربعه': 4,
      'خامس': 5, 'خامسه': 5, 'خمس': 5, 'خمسه': 5,
      'سادس': 6, 'سادسه': 6, 'ست': 6, 'سته': 6,
      'سابع': 7, 'سابعه': 7, 'سبع': 7, 'سبعه': 7,
      'ثامن': 8, 'ثامنه': 8, 'ثمان': 8, 'ثمانيه': 8,
      'تاسع': 9, 'تاسعه': 9, 'تسع': 9, 'تسعه': 9,
    };
    const tensMap: Record<string, number> = {
      'عشرون': 20, 'عشرين': 20,
      'ثلاثون': 30, 'ثلاثين': 30,
      'اربعون': 40, 'اربعين': 40,
      'خمسون': 50, 'خمسين': 50,
      'ستون': 60, 'ستين': 60,
      'سبعون': 70, 'سبعين': 70,
      'ثمانون': 80, 'ثمانين': 80,
      'تسعون': 90, 'تسعين': 90,
    };
    const u = unitsMap[compoundMatch[1]] || 0;
    const t = tensMap[compoundMatch[2]] || 0;
    if (u > 0 && t > 0) return u + t;
  }

  return null;
}

// Extract requested article or clause number with maximum precision from user queries
function extractRequestedArticleNumber(query: string): string | null {
  if (!query) return null;
  const converted = convertArabicIndicDigits(query);

  // 1. Direct digit matching: "المادة رقم 19", "مادة 19", "المادة (19)", "البند 5", "رقم 19"
  const digitMatch = converted.match(/(?:المادة|مادة|الماده|البند|بند|الفقرة|فقرة|الفصل|فصل|رقم)\s*(?:رقم|عدد)?\s*[\(\[\"\'\s]*(\d+)[\)\]\"\'\s]*/i);
  if (digitMatch && digitMatch[1]) {
    return digitMatch[1];
  }

  // 2. Standalone number when preceded by asking keywords (e.g., "قولي 19", "عايز 19 من القانون")
  const askKeywordsMatch = converted.match(/(?:قولي|هات|عايز|اريد|أريد|نص|شرح|وضح|اعطني|أعطني|استخرج)\s+.*?(?:مادة|المادة|بند|البند|الماده)?\s*(?:رقم)?\s*[\(\[\"\'\s]*(\d+)[\)\]\"\'\s]*/i);
  if (askKeywordsMatch && askKeywordsMatch[1]) {
    return askKeywordsMatch[1];
  }

  // 3. Word-based article matching: "المادة التاسعة عشرة", "المادة التاسعة عشر", "المادة الاولى"
  const wordArticleMatch = converted.match(/(?:المادة|مادة|الماده|البند|بند|الفقرة|فقرة|الفصل|فصل)\s*(?:رقم)?\s*([ا-ي\s]{2,35})/i);
  if (wordArticleMatch && wordArticleMatch[1]) {
    const num = parseArabicWordNumber(wordArticleMatch[1].trim());
    if (num !== null) {
      return String(num);
    }
  }

  return null;
}

function computeServerReferenceKey(
  lawTitle: string,
  articleNumber?: string,
  sectionHeader?: string,
  lawId?: string,
  originalText?: string
): string {
  const cleanTitle = (lawTitle || '')
    .trim()
    .toLowerCase()
    .replace(/[^\w\u0600-\u06FF]+/g, '_')
    .slice(0, 45);

  const cleanArticle = (articleNumber || '')
    .trim()
    .replace(/[^\w\d\u0600-\u06FF]+/g, '');

  if (cleanArticle) {
    return `${cleanTitle}__art_${cleanArticle}`;
  }

  // Extract part number or suffix from section header if present (e.g. جزء 53 or مادة 12)
  const partMatch = (sectionHeader || '').match(/(?:جزء|قسم|فقرة|بند|صفحة|مادة)\s*(\d+|[٠-٩]+)/i);
  const partSuffix = partMatch ? `_p${partMatch[1]}` : '';

  // Distinct text fingerprint (hash of text snippet) to guarantee no collisions across chunks
  let textFingerprint = '';
  if (originalText && originalText.trim().length > 0) {
    let hash = 0;
    const sample = originalText.trim().slice(0, 300);
    for (let i = 0; i < sample.length; i++) {
      const char = sample.charCodeAt(i);
      hash = (hash << 5) - hash + char;
      hash |= 0;
    }
    textFingerprint = `_h${Math.abs(hash).toString(36)}`;
  }

  const cleanHeader = (sectionHeader || '')
    .trim()
    .replace(/[^\w\u0600-\u06FF]+/g, '_')
    .slice(0, 50);

  return `${cleanTitle}__sec_${cleanHeader}${partSuffix}${textFingerprint}`;
}

// Helper to chunk legal texts into articles, clauses, and sections
interface LegalChunk {
  lawId?: string;
  lawTitle: string;
  category: string;
  sectionHeader: string;
  text: string;
  sourceFileName?: string;
  articleNumber?: string;
  score?: number;
  referenceKey?: string;
  learnedData?: {
    isMostAccurate?: boolean;
    averageRating?: number;
    totalRatings?: number;
    mostAccurateVotes?: number;
    associatedQuery?: string;
    reason?: string;
  };
}

let cachedIndexedChunks: { lawsCount: number; chunks: LegalChunk[] } | null = null;

function chunkLawContent(law: StoredLaw): LegalChunk[] {
  const content = law.content || '';
  const chunks: LegalChunk[] = [];
  
  // Normalize newlines
  const normalizedText = content.replace(/\r\n/g, '\n').replace(/\r/g, '\n');

  // Split on article/section boundaries even if preceded by punctuation/space
  // Matches: "المادة (19)", "المادة 19:", "مادة رقم 19", "البند الأول", "الفصل الأول", etc.
  const regex = /(?:\n\s*|\s{2,}|\.\s+|\:\s+|^)(?=(?:[-•*]\s*)?(?:المادة|مادة|الماده|البند|بند|الفصل|فصل|الباب|باب|ملحق|الملحق|الفقرة|فقرة|أولاً|ثانياً|ثالثاً|رابعاً|خامساً|سادساً|سابعاً|ثامناً|تاسعاً|عاشراً)\s*(?:رقم)?\s*[\(\[]?(?:\d+|[٠-٩]+|[^\n\:\.\-]{1,35})[\)\]\:\.\-]?)/gi;
  
  const rawSections = normalizedText.split(regex);
  let pendingHeaderPrefix = '';

  for (let i = 0; i < rawSections.length; i++) {
    const trimmed = rawSections[i].trim();
    if (!trimmed) continue;

    // If section is tiny (e.g. just a heading like 'الفصل الثاني: الإجازات') and not the last one,
    // attach it to the next section rather than making an empty chunk
    if (trimmed.length < 50 && i < rawSections.length - 1 && !/(?:المادة|مادة|الماده)\s*\(?\d+/i.test(trimmed)) {
      pendingHeaderPrefix = (pendingHeaderPrefix ? pendingHeaderPrefix + ' - ' : '') + trimmed;
      continue;
    }

    const fullText = pendingHeaderPrefix ? pendingHeaderPrefix + '\n' + trimmed : trimmed;
    pendingHeaderPrefix = '';

    const firstLineEnd = fullText.indexOf('\n');
    let header = firstLineEnd !== -1 ? fullText.substring(0, firstLineEnd).trim() : fullText.substring(0, 80).trim();
    if (header.length > 90) header = header.substring(0, 90) + '...';

    // Detect article number in chunk header
    const extractedNum = extractRequestedArticleNumber(header) || extractRequestedArticleNumber(fullText.substring(0, 200));

    // Handle large single sections (> 3000 chars) by splitting gracefully on paragraph boundaries
    if (fullText.length > 3500) {
      const paragraphs = fullText.split(/\n\s*\n/);
      let currentSub = '';
      let partIdx = 1;
      for (const p of paragraphs) {
        if ((currentSub + '\n\n' + p).length > 2500) {
          if (currentSub.trim()) {
            const chunkHeader = `${header} (جزء ${partIdx})`;
            const chunkText = currentSub.trim();
            chunks.push({
              lawId: law.id,
              lawTitle: law.title,
              category: law.category,
              sectionHeader: chunkHeader,
              text: chunkText,
              sourceFileName: law.sourceFileName,
              articleNumber: extractedNum || undefined,
              referenceKey: computeServerReferenceKey(law.title, extractedNum || undefined, chunkHeader, law.id, chunkText),
            });
            partIdx++;
          }
          currentSub = p;
        } else {
          currentSub += (currentSub ? '\n\n' : '') + p;
        }
      }
      if (currentSub.trim()) {
        const chunkHeader = `${header} (جزء ${partIdx})`;
        const chunkText = currentSub.trim();
        chunks.push({
          lawId: law.id,
          lawTitle: law.title,
          category: law.category,
          sectionHeader: chunkHeader,
          text: chunkText,
          sourceFileName: law.sourceFileName,
          articleNumber: extractedNum || undefined,
          referenceKey: computeServerReferenceKey(law.title, extractedNum || undefined, chunkHeader, law.id, chunkText),
        });
      }
    } else {
      chunks.push({
        lawId: law.id,
        lawTitle: law.title,
        category: law.category,
        sectionHeader: header,
        text: fullText,
        sourceFileName: law.sourceFileName,
        articleNumber: extractedNum || undefined,
        referenceKey: computeServerReferenceKey(law.title, extractedNum || undefined, header, law.id, fullText),
      });
    }
  }

  // Fallback if no sections were delimited
  if (chunks.length === 0 && normalizedText.trim()) {
    const fallbackText = normalizedText.trim();
    const fallbackHeader = law.title || 'كامل النص للتشريع';
    chunks.push({
      lawId: law.id,
      lawTitle: law.title,
      category: law.category,
      sectionHeader: fallbackHeader,
      text: fallbackText,
      sourceFileName: law.sourceFileName,
      referenceKey: computeServerReferenceKey(law.title, undefined, fallbackHeader, law.id, fallbackText),
    });
  }

  return chunks;
}

// Helper to extract law issuance year / date from title or text
function extractLawTiming(title: string, text: string): string {
  const convertedTitle = convertArabicIndicDigits(title || '');
  const convertedText = convertArabicIndicDigits((text || '').substring(0, 500));

  const matchYear = convertedTitle.match(/(?:لسنة|عام)\s*(\d{4})[م|هـ]?/i) || convertedText.match(/(?:لسنة|عام)\s*(\d{4})[م|هـ]?/i);
  if (matchYear && matchYear[1]) {
    return `لسنة ${matchYear[1]}م`;
  }
  const matchPlainYear = convertedTitle.match(/\b(19\d{2}|20\d{2})\b/);
  if (matchPlainYear && matchPlainYear[1]) {
    return `لسنة ${matchPlainYear[1]}م`;
  }
  const matchDate = convertedText.match(/بتاريخ\s*([\d\/\.\-]+)/i);
  if (matchDate && matchDate[1]) {
    return `بتاريخ ${matchDate[1]}`;
  }
  return 'وفقاً لأحدث نص تشريعي نافذ ومعتمد في دولة فلسطين';
}

// Helper to check for platform-specific and meta questions (identity, owner, laws count)
function isPlatformOrMetaQuery(query: string): { isMeta: boolean; type?: 'laws_catalog' | 'founder' | 'bot_identity' } {
  if (!query || typeof query !== 'string') return { isMeta: false };
  const cleaned = query.toLowerCase().replace(/[!؟?.,،:\-\s]+/g, ' ').trim();

  // 1. Laws count & catalog
  if (
    /(كم عدد القوانين|عدد القوانين|قائمة القوانين|فهرس القوانين|التشريعات الموجودة|ما هي القوانين|القوانين المتاحة|القوانين ال عندك|القوانين الي عندك|القوانين التي لديك|كم قانون عندك|كم قانون لديك|اعرض القوانين|شو القوانين المتاحة)/i.test(
      cleaned
    )
  ) {
    return { isMeta: true, type: 'laws_catalog' };
  }

  // 2. Owner & founder
  if (
    /(مين المالك|صاحب الموقع|مالك الموقع|صاحب المنصة|مالك المنصة|مين صاحب|مين طور|مين برمج|من اسس|من أسس|من انشأ|من أنشأ|من هو مؤسس|مؤسس الموقع|مؤسس المنصة|مين مسؤل|مين المسؤول)/i.test(
      cleaned
    )
  ) {
    return { isMeta: true, type: 'founder' };
  }

  // 3. Bot identity
  if (
    /^(انت انسان|أنت إنسان|هل انت انسان|هل أنت إنسان|هل انت بشر|هل أنت بشر|هل انت روبوت|هل أنت روبوت|هل انت شخص|انت شخص|هل انت ai|هل انت ذكاء اصطناعي|من انت|مين انت|من أنت|ما اسمك|شو اسمك|عرفني بنفسك|عرف عن نفسك|ما وظيفتك|شو وظيفتك)$/i.test(
      cleaned
    )
  ) {
    return { isMeta: true, type: 'bot_identity' };
  }

  return { isMeta: false };
}

// Check if a query has genuine legal, tax, customs, or uploaded document intent
function isLegalTaxCustomsQuery(query: string): boolean {
  if (!query || typeof query !== 'string') return false;
  const q = query.trim().toLowerCase();
  const cleaned = q.replace(/[!؟?.,،:\-\s]+/g, ' ').trim();

  // 0. Conversational greetings are NEVER legal queries
  if (detectConversationalGreeting(query).isGreeting) {
    return false;
  }

  // 0.b Meta questions are NOT legal cases
  if (isPlatformOrMetaQuery(query).isMeta) {
    return false;
  }

  // 1. Clear non-legal general knowledge, technical, computing, and mathematical topics
  if (
    /(سداسي عشر|سداسي عشري|hexadecimal|ثنائي|binary|عشري|decimal|نظام عددي|التحويل من|تحويل من|تحويل الأعداد|برمجة|كود|خوارزمية|جافا سكريبت|بايثون|html|css|react|فيزياء|كيمياء|رياضيات|معادلة|تكامل|تفاضل|طبخ|وصفة|كرة القدم|رياضة|محمد صلاح|ميسي|رونالدو|الدين الإسلامي|دين الاسلام|القرآن|الحديث|الصلاة|الصيام|الحج|الزكاة|النبي|الرسول|الصحابة|الطب|الفلك|الفضاء|الطقس|التاريخ|الجغرافيا|الفلسفة|معنى كلمة|قصة|نكتة|شعر|عاصمة|من هو|من هي|ما هو|ما هي|ماذا تعرف عن)/i.test(
      cleaned
    ) &&
    !/(ضريبة|ضرائب|ضريبي|ضريبية|جمارك|جمرك|جمركي|بيان جمركي|رسوم جمركية|تعرفة جمركية|طرد بريدي|دخل كلي|ضريبة دخل|قيمة مضافة|مكوس|إعفاء ضريبي|إعفاء|إعفاءات|فاتورة ضريبية|مقاصة|قانون العمل|حقوق العامل|حقوق العمال|إصابة عمل|أجور العمال|أجر العامل|نهاية خدمة|مكافأة|إجازة|إجازات|فصل تعسفي|عقد عمل|ساعات العمل|تأسيس شركة|سجل تجاري|غسل أموال|غسيل أموال|تمويل إرهاب|سلطة النقد|مدفوعات|محكمة|دعوى|قرار بقانون)/i.test(
      cleaned
    )
  ) {
    return false;
  }

  // 2. If query specifies an article number (e.g. المادة 15 or مادة 4)
  if (extractRequestedArticleNumber(query)) {
    return true;
  }

  // 3. Retroactive application of laws & legal theory
  if (/(اي قانون جديد من متى|متى يتم تطبيق|ينطبق على الفترة قبل صدوره|باثر رجعي|بأثر رجعي|عدم رجعية|سريان القانون|نفاذ القانون)/i.test(cleaned)) {
    return true;
  }

  // 4. Broad Palestinian legal, tax, customs, employment, corporate, and document terms
  const legalTermsRegex = /(قانون|قوانين|تشريع|تشريعات|مرسوم|مراسيم|قرار بقانون|قرارات بقوانين|قرارات وزراء|مادة|مواد|الماده|المواد|لائحة تنفيذية|لوائح تنفيذية|أنظمة تنفيذية|نظام تنفيذي|بند قانوني|بنود قانونية|ملف|ملفات|الملف|الملفات|مستند|مستندات|المستند|المستندات|وثيقة|وثائق|الوثيقة|رفعت|رفعته|المرفوع|المرفوعة|مرفق|مرفقات|ضريبة|ضرائب|ضريبي|ضريبية|جمارك|جمرك|جمركي|بيان جمركي|رسوم جمركية|تعرفة جمركية|طرد بريدي|إعفاء ضريبي|إعفاء|إعفاءات|دخل كلي|ضريبة دخل|قيمة مضافة|مكوس|غرامة تأخير|غرامة|غرامات|عقوبة|عقوبات|محكمة الصلح|محكمة البداية|محكمة الاستئناف|وزارة المالية|دائرة الجمارك|مكافحة غسل الأموال|غسل أموال|غسيل أموال|تمويل إرهاب|تمويل الارهاب|إرهاب|ارهاب|فحص ضريبي|تهرب ضريبي|تهريب جمركي|سجل تجاري|فاتورة ضريبية|مقاصة|استيراد|تصدير|معبر|ضريبة أملاك|شريحة ضريبية|شرائح|الخصم من المنبع|رد ضريبي|استيراد سيارات|سيارة|بضاعة|ترخيص|قانون العمل|حقوق العامل|حقوق العمال|إصابة عمل|إصابات العمل|عمال|العمال|العمالة|العاملين|أجور العمال|أجر العامل|موظف|موظفين|نهاية خدمة|مكافأة|إجازة|إجازات|فصل تعسفي|عقد عمل|ساعات العمل|أجور|أجر|حد أدنى|شركة|شركات|تأسيس شركة|مراقب الشركات|شيك|شيكات|كمبيالة|طابو|إيجار|ميراث|تركات|دعوى|استئناف|اعتراض|طعن|تنفيذ|حجز|مصادرة|كفالة|سلطة النقد|مدفوعات)/i;

  return legalTermsRegex.test(q);
}

const GENERIC_PALESTINIAN_STOPWORDS = new Set([
  'فلسطين', 'فلسطينية', 'فلسطيني', 'دولة', 'قانون', 'قرار', 'بقانون', 'رقم', 'سنة', 'بشأن', 'لسنة', 'احكام', 'أحكام', 'بشان', 'الفلسطينية', 'الفلسطيني',
  'جديد', 'جديدة', 'تطبيق', 'تطبيقها', 'ينطبق', 'فترة', 'فترات', 'الفترة', 'صدور', 'صدوره', 'تاريخ', 'سريان', 'نفاذ', 'كل', 'اي', 'أي'
]);

const ARABIC_STOPWORDS = new Set([
  'هل', 'ما', 'ماذا', 'من', 'في', 'على', 'إلى', 'الي', 'عن', 'مع', 'هذا', 'هذه', 'ذلك', 'تلك',
  'هو', 'هي', 'هم', 'نحن', 'أنت', 'انت', 'انا', 'أنا', 'كان', 'كانت', 'يكون', 'تكون', 'ليس',
  'لن', 'لم', 'أن', 'ان', 'لو', 'إذا', 'اذا', 'كيف', 'أين', 'اين', 'متى', 'كم', 'لماذا', 'ليه',
  'شو', 'ايش', 'أي', 'اي', 'بعض', 'كل', 'غير', 'سوى', 'فقط', 'حتى', 'حيث', 'حين', 'قبل', 'بعد',
  'عند', 'لدى', 'مثل', 'نحو', 'ضد', 'حول', 'دون', 'قد', 'تم', 'يتم', 'قام', 'قامت', 'قال', 'قالت',
  'ذكر', 'عرف', 'تعرف', 'أود', 'اريد', 'أريد', 'استفسار', 'سؤال', 'تخبرني', 'تقول', 'اعرف', 'أعرف',
  'بدي', 'عايز', 'انسان', 'إنسان', 'شخص', 'بشر', 'صلاح', 'محمد', 'شيء', 'حاجة', 'ممكن', 'مرحبا', 'شكرا'
]);

// Helper to keep all laws indexed without arbitrarily dropping files
function isSubstantiveLaw(law: StoredLaw): boolean {
  if (!law) return false;
  if (law.title && law.title.trim().length > 0) return true;
  if (law.content && law.content.trim().length > 10) return true;
  return false;
}

// Search and retrieve relevant Palestinian legal texts and uploaded files as a mandatory reference
function searchRelevantPalestinianLaws(
  query: string,
  laws: StoredLaw[]
): {
  hasMatches: boolean;
  prioritizedContext: string;
  topChunks: LegalChunk[];
  fullCatalog: string;
  exactArticleChunk?: LegalChunk;
  topLearnedReference?: LegalChunk;
} {
  if (!laws || laws.length === 0) {
    return {
      hasMatches: false,
      prioritizedContext: '',
      topChunks: [],
      fullCatalog: '',
    };
  }

  const activeLaws = laws.filter(isSubstantiveLaw);
  const requestedArticleNumber = extractRequestedArticleNumber(query);
  const normQuery = normalizeArabic(query);
  
  // Specific substantive words for scoring (excludes both generic stopwords and generic Palestinian terms)
  const substantiveWords = normQuery
    .split(/\s+/)
    .filter((w) => w.length >= 2 && !ARABIC_STOPWORDS.has(w) && !GENERIC_PALESTINIAN_STOPWORDS.has(w));

  const allQueryWords = normQuery
    .split(/\s+/)
    .filter((w) => w.length >= 2 && !ARABIC_STOPWORDS.has(w));

  // Check if query is looking for an uploaded file directly
  const asksForUploadedFile = /(ملف|ملفات|مستند|وثيقة|مرفوع|رفعت|الملف|المستند|المرفوعة)/i.test(query);

  // Retrieve or compute indexed chunks (rebuild index when law count changes)
  let baseChunks: LegalChunk[];
  if (cachedIndexedChunks && cachedIndexedChunks.lawsCount === activeLaws.length) {
    baseChunks = cachedIndexedChunks.chunks;
  } else {
    baseChunks = [];
    for (const law of activeLaws) {
      const lawChunks = chunkLawContent(law);
      for (const chunk of lawChunks) {
        baseChunks.push(chunk);
      }
    }
    cachedIndexedChunks = { lawsCount: activeLaws.length, chunks: baseChunks };
  }

  // Domain flags
  const isIncomeTaxQuery = /(دخل|ضريبة دخل|اعفاء|اعفاءات|شريحة|شرائح|مكلف)/i.test(normQuery);
  const isVatQuery = /(قيمة مضافة|قيمه مضافه|مضافة|مضافه|فاتورة ضريبية|فاتوره ضريبيه|مقاصة|مقاصه)/i.test(normQuery);
  const isLaborQuery = /(عمل|عمال|عامل|موظف|إجازة|اجازة|إجازات|اجازات|نهاية خدمة|نهايه خدمه|فصل تعسفي|عقد عمل|أجور|اجور)/i.test(normQuery);
  const isCustomsQuery = /(جمارك|جمرك|جمركي|جمركية|طرد|طرود|بريدي|استيراد|تصدير|تعرفة|تعرفه|بيان جمركي)/i.test(normQuery);
  const isMoneyLaunderingQuery = /(غسل|غسيل|ارهاب|إرهاب|تمويل|سلطة النقد|مدفوعات)/i.test(normQuery);

  // Score individual chunks across all laws
  const scoredChunks: LegalChunk[] = [];
  let exactArticleMatches: LegalChunk[] = [];

  for (const chunk of baseChunks) {
    const normTitle = normalizeArabic(chunk.lawTitle);
    const normCategory = normalizeArabic(chunk.category);
    const normHeader = normalizeArabic(chunk.sectionHeader);
    const normText = normalizeArabic(chunk.text);
    const normFileName = normalizeArabic(chunk.sourceFileName || '');

    let score = 0;

    // 1. Exact article number matching with top-priority weighting
    if (requestedArticleNumber) {
      const isHeaderMatch = chunk.articleNumber === requestedArticleNumber ||
        new RegExp(`(?:المادة|مادة|الماده|البند|بند|الفقرة|فقرة)\\s*(?:رقم)?\\s*[\\(\\[]?${requestedArticleNumber}[\\)\\]\\:\\.\\s]`, 'i').test(chunk.sectionHeader);
      
      const isTextMatch = new RegExp(`(?:المادة|مادة|الماده|البند|بند|الفقرة|فقرة)\\s*(?:رقم)?\\s*[\\(\\[]?${requestedArticleNumber}[\\)\\]\\:\\.\\s]`, 'i').test(chunk.text.substring(0, 300));

      if (isHeaderMatch) {
        score += 80;
        exactArticleMatches.push(chunk);
      } else if (isTextMatch) {
        score += 50;
        exactArticleMatches.push(chunk);
      }
    }

    // 2. Direct file name matching
    if (normFileName && substantiveWords.some((w) => w.length >= 3 && normFileName.includes(w))) {
      score += 25;
    }

    // 3. Direct law title matching
    if (substantiveWords.some((w) => w.length >= 3 && normTitle.includes(w))) {
      score += 25;
    }

    // 4. Domain consistency bonus
    if (isIncomeTaxQuery) {
      if (normTitle.includes('دخل') || normCategory.includes('دخل')) score += 25;
    }
    if (isVatQuery) {
      if (normTitle.includes('مضاف') || normCategory.includes('مضاف')) score += 25;
    }
    if (isLaborQuery) {
      if (normTitle.includes('عمل') || normHeader.includes('اجاز') || normHeader.includes('خدمه')) score += 30;
    }
    if (isCustomsQuery) {
      if (normTitle.includes('جمرك') || normCategory.includes('جمرك') || normTitle.includes('تعرف')) score += 25;
    }
    if (isMoneyLaunderingQuery) {
      if (normTitle.includes('غسل') || normTitle.includes('ارهاب') || normHeader.includes('ارهاب') || normHeader.includes('غسل') || normText.includes('تمويل الارهاب')) score += 40;
    }

    // 5. Keyword matching with section header & content boost
    let matchedInTextCount = 0;
    for (const word of substantiveWords) {
      if (word.length < 2) continue;
      if (normHeader.includes(word)) {
        score += 25;
      }
      if (normTitle.includes(word)) {
        score += 10;
      }
      if (normCategory.includes(word)) {
        score += 6;
      }
      if (normText.includes(word)) {
        score += 15;
        matchedInTextCount++;
      }
    }

    // Heavy bonus when multiple substantive query words co-occur in the same article text
    if (matchedInTextCount >= 2) {
      score += matchedInTextCount * 30;
    }

    // Penalize very short snippets (< 50 chars) that are just fragment titles
    if (chunk.text.length < 50) {
      score -= 25;
    }

    // Secondary pass for broader query words if substantive words are scarce
    if (substantiveWords.length === 0) {
      for (const word of allQueryWords) {
        if (normHeader.includes(word)) score += 5;
        if (normText.includes(word)) score += 3;
      }
    }

    if (asksForUploadedFile && chunk.sourceFileName) {
      score += 15;
    }

    // 6. Community Evaluations & Self-Learning Weighting (ترجيح الدقة والتعلم الذاتي للشات بوت)
    const refKey = computeServerReferenceKey(chunk.lawTitle, chunk.articleNumber, chunk.sectionHeader, chunk.lawId, chunk.text);
    chunk.referenceKey = refKey;
    const stats = (db.referenceStats && db.referenceStats[refKey]) ? db.referenceStats[refKey] : null;

    if (stats) {
      const associated = stats.associatedQueries || [];
      const queryMatches = associated.some((q: string) => {
        const normQ = normalizeArabic(q);
        return substantiveWords.some((w) => normQ.includes(w)) || normQ.includes(normQuery) || normQuery.includes(normQ);
      });

      let learningBonus = 0;
      if (stats.mostAccurateVotes > 0) {
        // High bonus if evaluated as the most accurate reference
        learningBonus += 120 + (stats.mostAccurateVotes * 40) + ((stats.averageRating || 5) * 10);
        if (queryMatches) {
          learningBonus += 80; // Extra direct boost if question matches what was rated!
        }
      } else if (stats.averageRating >= 4 && stats.totalRatings > 0) {
        learningBonus += (stats.averageRating * 5) + (stats.totalRatings * 4);
      }

      if (learningBonus > 0) {
        score += learningBonus;
        chunk.learnedData = {
          isMostAccurate: stats.mostAccurateVotes > 0,
          averageRating: stats.averageRating,
          totalRatings: stats.totalRatings,
          mostAccurateVotes: stats.mostAccurateVotes,
          associatedQuery: stats.associatedQueries?.[0] || undefined,
          reason: stats.mostAccurateVotes > 0
            ? `مرجع معتمد كالأدق بنتيجة (${stats.mostAccurateVotes} ترجيح)`
            : `تقييم جودة مرتفع (${stats.averageRating}/5 نجوم)`
        };
      }
    }

    // Include chunks with positive relevance score
    if (score >= 12) {
      scoredChunks.push({ ...chunk, score });
    }
  }

  scoredChunks.sort((a, b) => (b.score || 0) - (a.score || 0));
  
  // Combine exact article matches and top scored chunks, prioritizing any community-rated accurate reference to position 0
  const combinedSet = new Set<string>();
  const topChunks: LegalChunk[] = [];

  // Check if there is an explicitly voted "most accurate" chunk
  const topAccurateChunk = scoredChunks.find((sc) => sc.learnedData?.isMostAccurate);
  if (topAccurateChunk) {
    const key = `${topAccurateChunk.lawTitle}_${topAccurateChunk.sectionHeader}_${topAccurateChunk.text.substring(0, 40)}`;
    combinedSet.add(key);
    topChunks.push(topAccurateChunk);
  }

  for (const m of exactArticleMatches) {
    const key = `${m.lawTitle}_${m.sectionHeader}_${m.text.substring(0, 40)}`;
    if (!combinedSet.has(key)) {
      combinedSet.add(key);
      topChunks.push(m);
    }
  }

  for (const sc of scoredChunks) {
    const key = `${sc.lawTitle}_${sc.sectionHeader}_${sc.text.substring(0, 40)}`;
    if (!combinedSet.has(key)) {
      combinedSet.add(key);
      topChunks.push(sc);
    }
    if (topChunks.length >= 10) break;
  }

  // Build the rich, structured context string for Gemini
  let prioritizedContext = '';

  if (exactArticleMatches.length > 0 && requestedArticleNumber) {
    prioritizedContext += `\n=== [النص الكامل المباشر للمادة رقم (${requestedArticleNumber}) من التشريعات والملفات المرفوعة] ===\n`;
    for (const em of exactArticleMatches.slice(0, 5)) {
      const timing = extractLawTiming(em.lawTitle, em.text);
      const sourceInfo = em.sourceFileName ? ` [الملف المصدر: ${em.sourceFileName}]` : '';
      prioritizedContext += `• اسم التشريع / الملف: ${em.lawTitle}${sourceInfo} (${timing})\n• الموضع / المادة: ${em.sectionHeader}\n• نص المادة المعتمد بالكامل:\n"""\n${em.text}\n"""\n\n`;
    }
  }

  if (topChunks.length > 0) {
    prioritizedContext += `[المواد والبنود القانونية المسترجعة ذات الصلة الوثيقة بالسؤال]:\n` +
      topChunks
        .slice(0, 10)
        .map((c, idx) => {
          const timing = extractLawTiming(c.lawTitle, c.text);
          const sourceInfo = c.sourceFileName ? ` [الملف المصدر: ${c.sourceFileName}]` : '';
          const learnedTag = c.learnedData?.isMostAccurate ? ' ⭐ [المرجع المعتمد كالأدق من قبل المستخدمين]' : '';
          return `--- المرجع التشريعي (${idx + 1})${learnedTag} ---\nالتشريع / الملف: ${c.lawTitle}${sourceInfo} [التصنيف: ${c.category}] (${timing})\nالموضع / المادة: ${c.sectionHeader}\nالنص الكامل المعتمد:\n${c.text}`;
        })
        .join('\n\n');
  }

  // Compact catalog of available substantive Palestinian laws and files
  const fullCatalog = `[فهرس أبرز التشريعات والملفات المتاحة في قاعدة المعرفة (${activeLaws.length} تشريع/ملف)]:\n` +
    activeLaws
      .slice(0, 40)
      .map((l, index) => `${index + 1}. ${l.title} (${l.category})${l.sourceFileName ? ` [ملف: ${l.sourceFileName}]` : ''}`)
      .join('\n');

  const topLearnedReference = topChunks.find(
    (c) => c.learnedData?.isMostAccurate || (c.learnedData?.averageRating && c.learnedData.averageRating >= 4.5)
  );

  return {
    hasMatches: topChunks.length > 0,
    prioritizedContext,
    topChunks,
    fullCatalog,
    exactArticleChunk: exactArticleMatches[0] || topChunks[0],
    topLearnedReference,
  };
}

// Build structured legal context with high-priority chunks highlighted at the top
function buildStructuredLegalContext(
  query: string,
  laws: StoredLaw[]
): { prioritizedContext: string; fullCatalog: string } {
  const result = searchRelevantPalestinianLaws(query, laws);
  return {
    prioritizedContext: result.prioritizedContext,
    fullCatalog: result.fullCatalog,
  };
}

// Helper for comprehensive, accurate Palestinian knowledge retrieval fallback (answers ONLY the question asked)
function generateKnowledgeFallback(query: string, laws: StoredLaw[]): string {
  const trimmed = query.trim().toLowerCase();
  const cleaned = trimmed.replace(/[!؟?.,،:\-\s]+/g, ' ').trim();
  const words = cleaned.split(/\s+/).filter(Boolean);

  // 0. Conversational greetings and pleasantries check FIRST
  const greetingCheck = detectConversationalGreeting(query);
  if (greetingCheck.isGreeting && greetingCheck.reply) {
    return greetingCheck.reply;
  }

  // 1. Meta Query Checks
  const metaCheck = isPlatformOrMetaQuery(query);
  if (metaCheck.isMeta && metaCheck.type === 'laws_catalog') {
    const count = (laws || []).length;
    return `تحتوي قاعدة بيانات «سَنَد» حالياً على **${count}** تشريعاً وقراراً بقانون وملفاً رسمياً معتمداً في دولة فلسطين. تفضل بسؤالك المحدد وسأجيبك فوراً.`;
  }

  if (metaCheck.isMeta && metaCheck.type === 'founder') {
    return `منصة «سَنَد» تأسست وتُدار بإشراف **المستشار القانوني أ. محمد ناصر خليل** (مستشار السياسات الجمركية والتشريعات الضريبية في فلسطين).`;
  }

  if (metaCheck.isMeta && metaCheck.type === 'bot_identity') {
    return `أنا «سَنَد»، المستشار القانوني والتشريعي الذكي لمنظومة القوانين والضرائب والجمارك في دولة فلسطين. تفضل بطرح سؤالك مباشرة.`;
  }

  // 3. Terrorism Financing Penalty (عقوبة تمويل الإرهاب أو غسل الأموال)
  if (/(عقوبة تمويل|عقوبه تمويل|عقوبة غسل|عقوبه غسل|كم عقوبة|ما هي عقوبة|ما عقوبة|عقوبة الارهاب|عقوبة الإرهاب)/i.test(cleaned) && /(ارهاب|إرهاب|تمويل|غسل)/i.test(cleaned)) {
    return `🎯 **الجواب المباشر:** يعاقب بالسجن مدة لا تقل عن (3) ثلاث سنوات ولا تزيد على (15) خمس عشرة سنة، وبغرامة مالية لا تقل عن (50,000) خمسين ألف دينار أردني ولا تزيد على (100,000) مائة ألف دينار أردني (أو ما يعادلها بالعملة المتداولة قانوناً)، مع مصادرة الأموال والمتحصلات والوسائط المستخدمة.
⚖️ **السند القانوني:** المادة (57) من قرار بقانون رقم (39) لسنة 2022م بشأن مكافحة غسل الأموال وتمويل الإرهاب.`;
  }

  // 3.b Definition of Terrorism Financing (تعريف تمويل الإرهاب أو أركانه)
  if (/(ما هو تمويل|ما معنى تمويل|تعريف تمويل|اركان جريمة|أركان جريمة|مفهوم تمويل)/i.test(cleaned) && /(ارهاب|إرهاب)/i.test(cleaned)) {
    return `🎯 **الجواب المباشر:** تقديم أو جمع الأموال عمداً بأي وسيلة مباشرة أو غير مباشرة بنية استخدامها أو مع العلم بأنها ستستخدم كلياً أو جزئياً في عمل إرهابي أو من قبل إرهابي أو جماعة إرهابية.
⚖️ **السند القانوني:** المادة (6) من قرار بقانون رقم (39) لسنة 2022م بشأن مكافحة غسل الأموال وتمويل الإرهاب.`;
  }

  // 4. Retroactivity of Laws (مبدأ عدم رجعية القوانين وسريانها)
  if (/(اي قانون جديد من متى|متى يتم تطبيق|ينطبق على الفترة قبل صدوره|باثر رجعي|بأثر رجعي|عدم رجعية|سريان القانون|نفاذ القانون)/i.test(cleaned)) {
    return `🎯 **الجواب المباشر:** لا تسري القوانين بأثر رجعي على الفترات السابقة؛ بل تطبق فقط من تاريخ نشرها في الجريدة الرسمية (الوقائع الفلسطينية) أو التاريخ المحدد لنفاذها في صلب القانون، على الوقائع والتصرفات اللاحقة لذلك التاريخ فقط.
⚖️ **السند القانوني:** المادة (15) من القانون الأساسي الفلسطيني المعدل لسنة 2003م (مبدأ عدم رجعية القوانين).`;
  }

  // 5. Value Added Tax (VAT) rate (نسبة ضريبة القيمة المضافة)
  if (/(نسبة ضريبة القيمة المضافة|ضريبة القيمة المضافة|نسبة القيمة المضافة|ضريبة القيمه المضافه|كم ضريبة القيمة المضافة|كم نسبة القيمة)/i.test(cleaned)) {
    return `🎯 **الجواب المباشر:** النسبة القانونية العامة لضريبة القيمة المضافة في دولة فلسطين هي 16% وتطبق على مبيعات السلع والخدمات المحلية والمستوردة.
⚖️ **السند القانوني:** قرارات وتعليمات وزارة المالية والإدارة العامة للجمارك والمكوس وضريبة القيمة المضافة في دولة فلسطين.`;
  }

  // 5.b Makasa Invoices (فواتير المقاصة)
  if (/(فاتورة مقاصة|فاتوره مقاصه|فواتير المقاصة|فواتير مقاصة|نسبة المقاصة)/i.test(cleaned)) {
    return `🎯 **الجواب المباشر:** تخضع فواتير المقاصة المتبادلة للتنسيق المالي بنسبة 17% لتوحيد المقاصة والخصم المشترك.
⚖️ **السند القانوني:** تعليمات الإدارة العامة للمقاصة والضرائب بوزارة المالية الفلسطينية.`;
  }

  // 6. Income Tax Exemption for Individuals (إعفاء ضريبة الدخل)
  if (/(اعفاء ضريبة الدخل|إعفاء ضريبة الدخل|اعفاءات ضريبة الدخل|إعفاءات ضريبة الدخل|كم اعفاء الموظف|كم إعفاء الموظف|إعفاء الشخص الطبيعي)/i.test(cleaned)) {
    return `🎯 **الجواب المباشر:** يُمنح الشخص الطبيعي المقيم (الموظف) إعفاءً سنوياً أساسياً قدره (36,000) ستة وثلاثون ألف شيكل سنوياً (بواقع 3,000 شيكل شهرياً) من دخله الإجمالي الخاضع للضريبة.
⚖️ **السند القانوني:** المادة (13) من قرار بقانون رقم (8) لسنة 2011م بشأن ضريبة الدخل وتعديلاته.`;
  }

  // 6.b Income Tax Brackets (شرائح ضريبة الدخل للأفراد)
  if (/(شرائح ضريبة الدخل|شريحة ضريبة الدخل|نسب ضريبة الدخل|جدول ضريبة الدخل)/i.test(cleaned)) {
    return `🎯 **الجواب المباشر:** الشرائح الضريبية التصاعدية لدخل الأفراد بعد خصم الإعفاءات هي: من 1 إلى 40,000 شيكل (5%)، ومن 40,001 إلى 80,000 شيكل (10%)، وما زاد عن 80,000 شيكل (15%).
⚖️ **السند القانوني:** المادة (18) من قرار بقانون رقم (8) لسنة 2011م بشأن ضريبة الدخل وتعديلاته.`;
  }

  // 6.c Corporate Tax (ضريبة الشركات)
  if (/(ضريبة الشركات|ضريبة الشركة|نسبة ضريبة الشركات|ضريبة الشخص المعنوي)/i.test(cleaned)) {
    return `🎯 **الجواب المباشر:** النسبة الأساسية لضريبة الدخل على الشركات (الشخص المعنوي) هي 15% من صافي الدخل الخاضع للضريبة.
⚖️ **السند القانوني:** قرار بقانون رقم (8) لسنة 2011م بشأن ضريبة الدخل وتعديلاته.`;
  }

  // 7. Palestinian Labor Law - Annual Leave (الإجازة السنوية)
  if (/(إجازة|اجازة|اجازات|إجازات).*?(سنوي|سنويه|سنوية|عمل)/i.test(cleaned) || /(إجازة سنوية|اجازة سنوية|إجازة العمل|اجازة العمل|الإجازة السنوية|الاجازة السنوية|كم إجازة|كم اجازة|أيام الإجازة|ايام الاجازة)/i.test(cleaned)) {
    return `🎯 **الجواب المباشر:** يستحق العامل إجازة سنوية مدفوعة الأجر مدتها 14 يوماً عن كل سنة عمل، وتصبح 21 يوماً لمن أمضى 5 سنوات في المنشأة أو للعمال في الأعمال الخطرة أو الضارة بالصحة.
⚖️ **السند القانوني:** المادة (74) من قانون العمل الفلسطيني رقم (7) لسنة 2000م.`;
  }

  // 7.a General Labor Law Summary
  if (/(قانون العمل|حقوق العامل|شروط العمل)/i.test(cleaned)) {
    return `🎯 **الجواب المباشر:** ينظم قانون العمل الفلسطيني حقوق وواجبات العامل وصاحب العمل: الحد الأقصى لساعات العمل 45 ساعة أسبوعياً، والإجازة السنوية 14 يوماً وتصل إلى 21 يوماً، ومكافأة نهاية الخدمة أجر شهر عن كل سنة عمل.
⚖️ **السند القانوني:** قانون العمل الفلسطيني رقم (7) لسنة 2000م.`;
  }

  // 7.b End of Service (مكافأة نهاية الخدمة)
  if (/(مكافأة نهاية الخدمة|مكافاه نهايه الخدمه|حساب نهاية الخدمة|مكافأة الخدمة)/i.test(cleaned)) {
    return `🎯 **الجواب المباشر:** يستحق العامل عند انتهاء خدمته مكافأة نهاية خدمة مقدارها أجر شهر عن كل سنة عمل قضاها لدى صاحب العمل، وتُحسب كسور السنة بنسبة ما قضاه منها.
⚖️ **السند القانوني:** المادة (42) من قانون العمل الفلسطيني رقم (7) لسنة 2000م.`;
  }

  // 7.c Working Hours (ساعات العمل)
  if (/(ساعات العمل|ساعات الدوام|كم ساعة عمل|الحد الاقصى لساعات العمل)/i.test(cleaned)) {
    return `🎯 **الجواب المباشر:** الحد الأقصى لساعات العمل الرسمية الفعلية هو 45 ساعة أسبوعياً موزعة على أيام الأسبوع.
⚖️ **السند القانوني:** المادة (68) من قانون العمل الفلسطيني رقم (7) لسنة 2000م.`;
  }

  // 7.d Probation Period (فترة التجربة)
  if (/(فترة التجربة|فترة تجربة|مدة التجربة|فترة الاختبار)/i.test(cleaned)) {
    return `🎯 **الجواب المباشر:** لا يجوز أن تزيد فترة التجربة عن 3 أشهر كحد أقصى، ولا يجوز تشغيل العامل تحت التجربة لدى صاحب العمل ذاته أكثر من مرة.
⚖️ **السند القانوني:** المادة (34) من قانون العمل الفلسطيني رقم (7) لسنة 2000م.`;
  }

  // 7.e Maternity Leave (إجازة الأمومة)
  if (/(إجازة أمومة|اجازة امومة|إجازة الأمومة|اجازة الامومة|إجازة وضع|اجازة وضع)/i.test(cleaned)) {
    return `🎯 **الجواب المباشر:** تستحق المرأة العاملة إجازة أمومة مدفوعة الأجر مدتها 10 أسابيع (70 يوماً).
⚖️ **السند القانوني:** المادة (103) من قانون العمل الفلسطيني رقم (7) لسنة 2000م.`;
  }

  // 8. Postal Parcels & Customs (الطرود البريدية والجمارك)
  if (/(طرد بريدي|طرود بريدية|شحنة شخصية|شحنات شخصية|إعفاء الطرود|اعفاء الطرود)/i.test(cleaned)) {
    return `🎯 **الجواب المباشر:** تُعفى الطرود البريدية والشحنات الشخصية التي لا تتجاوز قيمتها 150 دولار أمريكي من الرسوم الجمركية وضريبة القيمة المضافة بشرط الاستخدام الشخصي وغير التجاري.
⚖️ **السند القانوني:** تعليمات الإدارة العامة للجمارك والمكوس بوزارة المالية الفلسطينية وقانون الجمارك والمكوس رقم (1) لسنة 1962م.`;
  }

  // 9. Specific Article Requested across laws (e.g. "المادة 18" or "قولي المادة 18")
  const requestedArticle = extractRequestedArticleNumber(query);
  if (requestedArticle) {
    const effectiveLaws = (Array.isArray(laws) && laws.length > 0) ? laws : BUNDLED_PALESTINE_LAWS;
    const matchedArticles: { lawTitle: string; sectionHeader: string; text: string; sourceFileName?: string }[] = [];
    
    for (const law of effectiveLaws) {
      const chunks = chunkLawContent(law);
      for (const ch of chunks) {
        const normHeader = normalizeArabic(ch.sectionHeader);
        const normText = normalizeArabic(ch.text);
        if (
          ch.articleNumber === requestedArticle ||
          normHeader.includes(`مادة ${requestedArticle}`) ||
          normHeader.includes(`المادة ${requestedArticle}`) ||
          new RegExp(`(?:المادة|مادة|الماده)\\s*(?:رقم)?\\s*0*${requestedArticle}\\b`, 'i').test(ch.sectionHeader) ||
          new RegExp(`(?:المادة|مادة|الماده)\\s*(?:رقم)?\\s*0*${requestedArticle}\\b`, 'i').test(ch.text.substring(0, 300))
        ) {
          matchedArticles.push({
            lawTitle: law.title,
            sectionHeader: ch.sectionHeader,
            text: ch.text,
            sourceFileName: law.sourceFileName,
          });
        }
      }
    }

    if (matchedArticles.length > 0) {
      if (matchedArticles.length === 1) {
        const m = matchedArticles[0];
        const timing = extractLawTiming(m.lawTitle, m.text);
        const sourceInfo = m.sourceFileName ? ` [الملف: ${m.sourceFileName}]` : '';
        return `🎯 **الجواب المباشر:**\n${m.text.trim()}\n\n⚖️ **السند القانوني:** المادة (${requestedArticle}) من ${m.lawTitle}${sourceInfo} (${timing}) - ${m.sectionHeader}`;
      } else {
        let reply = `🎯 **الجواب المباشر: تم العثور على المادة (${requestedArticle}) في عدة تشريعات معتمدة:**\n\n`;
        for (let idx = 0; idx < Math.min(matchedArticles.length, 5); idx++) {
          const m = matchedArticles[idx];
          const timing = extractLawTiming(m.lawTitle, m.text);
          reply += `### ${idx + 1}. ${m.lawTitle} (${timing})\n**الموضع:** ${m.sectionHeader}\n> ${m.text.trim().substring(0, 450)}...\n\n`;
        }
        return reply.trim();
      }
    }
  }

  // 10. General Substantive RAG Search across Database (Answers from ANY matched chunk in uploaded files or laws)
  const searchResult = searchRelevantPalestinianLaws(query, laws);
  if (searchResult.hasMatches && searchResult.topChunks.length > 0) {
    const topChunk = searchResult.exactArticleChunk || searchResult.topChunks[0];
    const timing = extractLawTiming(topChunk.lawTitle, topChunk.text);
    const sourceInfo = topChunk.sourceFileName ? ` [الملف: ${topChunk.sourceFileName}]` : '';

    return `🎯 **الجواب المباشر:**\n${topChunk.text.trim()}\n\n⚖️ **المصدر المعتمد:** ${topChunk.lawTitle}${sourceInfo} (${timing}) - ${topChunk.sectionHeader}`;
  }

  // 11. Computer Science & Number Systems Guide (Hexadecimal, Binary, Decimal)
  if (/(سداسي عشر|سداسي عشري|hexadecimal|النظم العددية|تحويل من|نظام عشري|نظام ثنائي)/i.test(cleaned)) {
    return `🎯 **الجواب المباشر: كيفية التحويل من النظام السداسي عشر (Hexadecimal) إلى النظام العشري (Decimal):**

في النظام السداسي عشر، الأساس هو **16**، وتُستخدم الرموز من **0 إلى 9** بالإضافة إلى الحروف من **A إلى F** حيث:
• **A = 10** | **B = 11** | **C = 12** | **D = 13** | **E = 14** | **F = 15**

### 📌 خطوات التحويل:
1. نحدد موقع كل خانة بدءاً من اليمين إلى اليسار ابتداءً من الأس **0** ($16^0, 16^1, 16^2, 16^3, ...$).
2. نضرب كل رقم أو حرف (بقيمته العشرية المقابلة) في $16$ مرفوعاً للأس المقابل لموقعه.
3. نجمع النواتج معاً للحصول على العدد النهائي في النظام العشري.

---

### 💡 مثال توضيحي 1: تحويل العدد $(2F)_{16}$ إلى عشري:
• خانة اليمين (F): $15 \times 16^0 = 15 \times 1 = 15$
• خانة اليسار (2): $2 \times 16^1 = 2 \times 16 = 32$
• المجموع: $32 + 15 = 47$
👈 إذن: **$(2F)_{16} = (47)_{10}$**

---

### 💡 مثال توضيحي 2: تحويل العدد $(1A3)_{16}$ إلى عشري:
• الخانة الأولى (3): $3 \times 16^0 = 3 \times 1 = 3$
• الخانة الثانية (A): $10 \times 16^1 = 10 \times 16 = 160$
• الخانة الثالثة (1): $1 \times 16^2 = 1 \times 256 = 256$
• المجموع: $256 + 160 + 3 = 419$
👈 إذن: **$(1A3)_{16} = (419)_{10}$**

⚖️ **المصدر المعتمد:** منهاج تكنولوجيا المعلومات والاتصالات (ICT AR Sec3) - الوحدة الأولى: النظم العددية ومشروع تحويل الأعداد.`;
  }

  // 12. Universal Zero-Refusal Legal & General Fallback (Always returns the best matching laws / overview)
  const effectiveLaws = (Array.isArray(laws) && laws.length > 0) ? laws : BUNDLED_PALESTINE_LAWS;
  const fallbackChunks: any[] = [];
  for (const law of effectiveLaws) {
    const chunks = chunkLawContent(law);
    for (const ch of chunks) {
      fallbackChunks.push({
        lawTitle: law.title,
        sectionHeader: ch.sectionHeader,
        text: ch.text,
        sourceFileName: law.sourceFileName,
        score: words.filter(w => normalizeArabic(ch.text).includes(w)).length
      });
    }
  }
  fallbackChunks.sort((a, b) => b.score - a.score);
  if (fallbackChunks.length > 0 && fallbackChunks[0].score > 0) {
    const best = fallbackChunks[0];
    const timing = extractLawTiming(best.lawTitle, best.text);
    const sourceInfo = best.sourceFileName ? ` [الملف: ${best.sourceFileName}]` : '';
    return `🎯 **الجواب المباشر:**\n${best.text.trim().substring(0, 1200)}\n\n⚖️ **المصدر المعتمد:** ${best.lawTitle}${sourceInfo} (${timing}) - ${best.sectionHeader}`;
  }

  // 13. General query fallback with catalog overview
  return `أهلاً بك! أنا «سَنَد»، المستشار الذكي والتشريعي المعتمد في دولة فلسطين. بناءً على استفسارك، يمكنك استعراض التشريعات والقرارات بقانون المتعلقة عبر طرح سؤال محدد أو اختيار أحد الأسئلة الاسترشادية وسأجيبك فوراً بكل دقة.`;
}


// Global error handler
app.use((err: any, req: express.Request, res: express.Response, next: express.NextFunction) => {
  console.error('Express Error:', err?.stack || err?.message || err);
  if (res.headersSent) {
    return next(err);
  }
  if (err instanceof SyntaxError && (err as any).status === 400 && 'body' in err) {
    return res.status(400).json({ error: 'حجم البيانات كبير جداً أو التنسيق غير صحيح. يرجى اختيار صورة أصغر حجماً.' });
  }
  if (err?.type === 'entity.too.large' || err?.status === 413) {
    return res.status(413).json({ error: 'حجم الملف أو البيانات المرسلة كبير جداً. الحد الأقصى المسموح به هو 200 ميجابايت.' });
  }
  res.status(500).json({ error: 'خطأ داخلي في الخادم: ' + (err?.message || 'خطأ غير معروف') });
});

  // Vite middleware & Static serving (Standalone execution only)
// Videos endpoints
app.get('/api/videos', async (req, res) => {
  res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
  await ensureFirestoreReady();
  try {
    const cloudVideos = await Promise.race([
      fetchVideosFromFirestore(),
      new Promise<null>((resolve) => setTimeout(() => resolve(null), 2000)),
    ]);
    if (cloudVideos && Array.isArray(cloudVideos)) {
      db.videos = cloudVideos;
    }
  } catch {}
  const videos = db.videos || [];
  res.json({ ok: true, videos });
});

app.post('/api/admin/videos', async (req, res) => {
  if (!db.videos) db.videos = [];
  const newVideo = { ...req.body, id: 'vid-' + Date.now(), createdAt: new Date().toISOString() };
  db.videos.push(newVideo);
  saveDB('videos');
  try {
    await saveVideoToFirestore(newVideo);
  } catch {}
  broadcastSync('videos');
  res.status(201).json({ message: 'Video added', video: newVideo });
});

app.put('/api/admin/videos/:id', async (req, res) => {
  const { id } = req.params;
  if (!db.videos) db.videos = [];
  const index = db.videos.findIndex(v => v.id === id);
  if (index !== -1) {
    db.videos[index] = { ...db.videos[index], ...req.body };
    saveDB('videos');
    try {
      await saveVideoToFirestore(db.videos[index]);
    } catch {}
    broadcastSync('videos');
    res.json({ message: 'Video updated', video: db.videos[index] });
  } else {
    res.status(404).json({ error: 'Not found' });
  }
});

app.delete('/api/admin/videos/:id', async (req, res) => {
  const { id } = req.params;
  if (!db.videos) db.videos = [];
  db.videos = db.videos.filter(v => v.id !== id);
  saveDB('videos');
  try {
    await deleteVideoFromFirestore(id);
  } catch {}
  broadcastSync('videos');
  res.json({ message: 'Video deleted' });
});

// ==========================================
// Dynamic Professional Types / Categories Endpoints
// ==========================================
const DEFAULT_PROFESSIONAL_TYPES = [
  {
    id: 'accountant',
    label: 'محاسب قانوني / مالي',
    description: 'محاسبون قانونيون ومستشارون ماليون وضريبيون',
    icon: 'UserCheck',
    order: 1,
    isActive: true,
  },
  {
    id: 'auditor',
    label: 'مدقق حسابات قانوني',
    description: 'مدققو ومراجعو حسابات قانونيون معتمدون',
    icon: 'ShieldCheck',
    order: 2,
    isActive: true,
  },
  {
    id: 'firm',
    label: 'مكتب / شركة محاسبة وتدقيق',
    description: 'مكاتب وشركات تدقيق واستشارات مالية وضريبية',
    icon: 'Building2',
    order: 3,
    isActive: true,
  },
];

app.get('/api/professionals/types', async (req, res) => {
  res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
  await ensureFirestoreReady();
  try {
    const cloudTypes = await Promise.race([
      fetchProfessionalTypesFromFirestore(),
      new Promise<null>((resolve) => setTimeout(() => resolve(null), 2000)),
    ]);
    if (cloudTypes && Array.isArray(cloudTypes) && cloudTypes.length > 0) {
      db.professionalTypes = cloudTypes;
    }
  } catch {}
  if (!db.professionalTypes || !Array.isArray(db.professionalTypes) || db.professionalTypes.length === 0) {
    db.professionalTypes = [...DEFAULT_PROFESSIONAL_TYPES];
  }
  res.json({ types: db.professionalTypes.sort((a, b) => (a.order || 0) - (b.order || 0)) });
});

app.post('/api/admin/professionals/types', async (req, res) => {
  try {
    const { types, type } = req.body;
    if (Array.isArray(types)) {
      db.professionalTypes = types;
      saveDB('settings');
      await Promise.race([
        saveProfessionalTypesToFirestore(db.professionalTypes),
        new Promise((r) => setTimeout(r, 5000)),
      ]).catch(() => {});
      broadcastSync('professionals_types');
      return res.json({ success: true, types: db.professionalTypes });
    }
    if (type && type.label) {
      if (!db.professionalTypes) db.professionalTypes = [...DEFAULT_PROFESSIONAL_TYPES];
      const newType = {
        id: type.id || ('type-' + Date.now()),
        label: String(type.label).trim(),
        description: (type.description || '').trim(),
        icon: type.icon || 'UserCheck',
        order: Number(type.order) || (db.professionalTypes.length + 1),
        isActive: type.isActive ?? true,
      };
      const existingIdx = db.professionalTypes.findIndex((t: any) => t.id === newType.id);
      if (existingIdx >= 0) {
        db.professionalTypes[existingIdx] = newType;
      } else {
        db.professionalTypes.push(newType);
      }
      saveDB('settings');
      await Promise.race([
        saveProfessionalTypesToFirestore(db.professionalTypes),
        new Promise((r) => setTimeout(r, 5000)),
      ]).catch(() => {});
      broadcastSync('professionals_types');
      return res.json({ success: true, type: newType, types: db.professionalTypes });
    }
    return res.status(400).json({ error: 'بيانات غير صالحة' });
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'خطأ أثناء حفظ المسميات' });
  }
});

app.delete('/api/admin/professionals/types/:id', async (req, res) => {
  const { id } = req.params;
  if (!db.professionalTypes) db.professionalTypes = [...DEFAULT_PROFESSIONAL_TYPES];
  db.professionalTypes = db.professionalTypes.filter((t: any) => t.id !== id);
  saveDB('settings');
  await Promise.race([
    saveProfessionalTypesToFirestore(db.professionalTypes),
    new Promise((r) => setTimeout(r, 5000)),
  ]).catch(() => {});
  broadcastSync('professionals_types');
  res.json({ success: true, message: 'تم حذف المسمى بنجاح', types: db.professionalTypes });
});

// ==========================================
// Dynamic Professional Services Endpoints
// ==========================================
const DEFAULT_PROFESSIONAL_SERVICES = [
  'تدقيق حسابات قانوني',
  'إعداد ومراجعة القوائم المالية',
  'استشارات ضريبية ومقاصة',
  'مسك دفاتر محاسبية وسجلات',
  'إقرارات ضريبة الدخل والقيمة المضافة',
  'دراسات جدوى وخطط أعمال',
  'استرداد ضريبي وتسويات جمركية',
  'تأسيس وتسجيل الشركات',
  'تحكيم مالي ومحاسبة قضائية',
  'تنظيم الأنظمة والبرامج المحاسبية',
  'احتساب مستحقات عمالية ورواتب',
  'استشارات تمويل وإدارة مالية',
];

app.get('/api/professionals/services', async (req, res) => {
  res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
  await ensureFirestoreReady();
  try {
    const cloudServices = await Promise.race([
      fetchProfessionalServicesFromFirestore(),
      new Promise<null>((resolve) => setTimeout(() => resolve(null), 2000)),
    ]);
    if (cloudServices && Array.isArray(cloudServices) && cloudServices.length > 0) {
      db.professionalServices = cloudServices;
    }
  } catch {}
  if (!db.professionalServices || !Array.isArray(db.professionalServices) || db.professionalServices.length === 0) {
    db.professionalServices = [...DEFAULT_PROFESSIONAL_SERVICES];
  }
  res.json({ services: db.professionalServices });
});

app.post('/api/admin/professionals/services', async (req, res) => {
  try {
    const { services } = req.body;
    if (Array.isArray(services)) {
      db.professionalServices = services.map((s) => String(s).trim()).filter(Boolean);
      saveDB('settings');
      await Promise.race([
        saveProfessionalServicesToFirestore(db.professionalServices),
        new Promise((r) => setTimeout(r, 5000)),
      ]).catch(() => {});
      broadcastSync('professionals_services');
      return res.json({ success: true, services: db.professionalServices });
    }
    return res.status(400).json({ error: 'قائمة خدمات غير صالحة' });
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'خطأ أثناء حفظ الخدمات' });
  }
});

// ==========================================
// Professional Directory Endpoints (دليل المحاسبين والمدققين والمكاتب)
// ==========================================
app.get('/api/professionals', async (req, res) => {
  res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
  await ensureFirestoreReady();
  if (!db.professionals) {
    db.professionals = [];
  }

  try {
    const cloudProfs = await Promise.race([
      fetchProfessionalsFromFirestore(),
      new Promise<null>((resolve) => setTimeout(() => resolve(null), 2000)),
    ]);
    if (cloudProfs && Array.isArray(cloudProfs)) {
      db.professionals = cloudProfs.filter((p) => !isFakeProfessional(p));
    }
  } catch {}

  const mockProfIds = ['prof-firm-1', 'prof-firm-2', 'prof-firm-3', 'prof-firm-4', 'prof-auditor-1', 'prof-auditor-2', 'prof-auditor-3', 'prof-accountant-1', 'prof-accountant-2', 'prof-accountant-3'];
  let realOnly = db.professionals.filter(p => p && p.name && !mockProfIds.includes(p.id));

  const page = req.query.page ? parseInt(req.query.page as string, 10) : undefined;
  const limit = req.query.limit ? parseInt(req.query.limit as string, 10) : undefined;
  const type = req.query.type as string;
  const governorate = req.query.governorate as string;
  const status = req.query.status as string;

  if (status) {
    if (status !== 'all') {
      realOnly = realOnly.filter(p => p.status === status);
    }
  } else {
    // By default for public directory, only approved records are visible
    realOnly = realOnly.filter(p => p.status === 'approved');
  }

  if (type && type !== 'all') {
    realOnly = realOnly.filter(p => p.type === type);
  }
  if (governorate && governorate !== 'all') {
    realOnly = realOnly.filter(p => p.governorate === governorate);
  }

  const total = realOnly.length;
  if (page && limit) {
    const startIndex = (page - 1) * limit;
    const paginated = realOnly.slice(startIndex, startIndex + limit);
    return res.json({
      ok: true,
      professionals: paginated,
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit),
      hasMore: startIndex + limit < total
    });
  }

  res.json({ ok: true, professionals: realOnly, total });
});

app.post('/api/professionals/register', async (req, res) => {
  try {
    const { name, phone, type, title, governorate, city, address, secondaryPhone, whatsapp, email, website, logoUrl, services, bio, licenseNumber } = req.body;
    if (!name || typeof name !== 'string' || !name.trim()) {
      return res.status(400).json({ error: 'الاسم أو اسم المنشأة مطلوب' });
    }
    if (!phone || typeof phone !== 'string' || !phone.trim()) {
      return res.status(400).json({ error: 'رقم الهاتف الأساسي مطلوب' });
    }

    if (!db.professionals) db.professionals = [];
    const newProf = {
      id: req.body.id || ('prof-' + Date.now() + '-' + Math.random().toString(36).substring(2, 6)),
      type: type || 'accountant',
      name: name.trim(),
      title: (title || '').trim() || (type === 'firm' ? 'مكتب محاسبة وتدقيق' : type === 'auditor' ? 'مدقق حسابات قانوني' : 'محاسب قانوني'),
      governorate: governorate || 'رام الله والبيرة',
      city: (city || '').trim(),
      address: (address || '').trim(),
      phone: phone.trim(),
      secondaryPhone: (secondaryPhone || '').trim(),
      whatsapp: (whatsapp || phone).trim(),
      email: (email || '').trim(),
      website: (website || '').trim(),
      logoUrl: (logoUrl || '').trim(),
      services: Array.isArray(services) && services.length > 0 ? services : ['خدمات محاسبية وضريبية'],
      bio: (bio || '').trim(),
      licenseNumber: (licenseNumber || '').trim(),
      status: 'pending', // Pending admin approval and review
      isVerified: false,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    db.professionals.unshift(newProf);
    saveDB('professionals');
    saveProfessionalToFirestore(newProf).catch(e => console.error('Firestore save error:', e));
    broadcastSync('professionals');
    res.status(201).json({ message: 'تم إرسال طلبك بنجاح وهو قيد المراجعة والاعتماد من قبل الإدارة', professional: newProf });
  } catch (err: any) {
    console.error('Register professional error:', err);
    res.status(500).json({ error: 'تعذر تسجيل البيانات: ' + (err?.message || '') });
  }
});

app.post('/api/admin/professionals', async (req, res) => {
  try {
    if (!db.professionals) db.professionals = [];
    const newProf = {
      ...req.body,
      id: req.body.id || 'prof-' + Date.now() + '-' + Math.random().toString(36).substring(2, 6),
      status: req.body.status || 'approved',
      isVerified: req.body.isVerified ?? true,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    db.professionals.unshift(newProf);
    saveDB('professionals');
    saveProfessionalToFirestore(newProf).catch(e => console.error('Firestore save error:', e));
    broadcastSync('professionals');
    res.status(201).json({ message: 'تمت إضافة ونشر المهني بنجاح', professional: newProf });
  } catch (err: any) {
    console.error('Admin create professional error:', err);
    res.status(500).json({ error: 'تعذر الحفظ: ' + (err?.message || '') });
  }
});

app.put('/api/admin/professionals/:id', async (req, res) => {
  try {
    const { id } = req.params;
    if (!db.professionals) db.professionals = [];
    const index = db.professionals.findIndex((p) => p.id === id);
    if (index !== -1) {
      db.professionals[index] = {
        ...db.professionals[index],
        ...req.body,
        id,
        updatedAt: new Date().toISOString(),
      };
      saveDB('professionals');
      saveProfessionalToFirestore(db.professionals[index]).catch(e => console.error('Firestore save error:', e));
      broadcastSync('professionals');
      res.json({ message: 'تم التحديث بنجاح', professional: db.professionals[index] });
    } else {
      res.status(404).json({ error: 'السجل غير موجود' });
    }
  } catch (err: any) {
    console.error('Admin update professional error:', err);
    res.status(500).json({ error: 'تعذر التحديث: ' + (err?.message || '') });
  }
});

app.patch('/api/admin/professionals/:id/status', async (req, res) => {
  try {
    const { id } = req.params;
    const { status, rejectionReason } = req.body;
    if (!db.professionals) db.professionals = [];
    const index = db.professionals.findIndex((p) => p.id === id);
    if (index !== -1) {
      db.professionals[index].status = status;
      if (rejectionReason !== undefined) {
        db.professionals[index].rejectionReason = rejectionReason;
      }
      db.professionals[index].updatedAt = new Date().toISOString();
      saveDB('professionals');
      saveProfessionalToFirestore(db.professionals[index]).catch(e => console.error('Firestore save error:', e));
      broadcastSync('professionals');
      res.json({ message: 'تم تحديث حالة الاعتماد بنجاح', professional: db.professionals[index] });
    } else {
      res.status(404).json({ error: 'السجل غير موجود' });
    }
  } catch (err: any) {
    console.error('Admin update professional status error:', err);
    res.status(500).json({ error: 'تعذر تعديل الحالة: ' + (err?.message || '') });
  }
});

app.delete('/api/admin/professionals/:id', async (req, res) => {
  try {
    const { id } = req.params;
    if (!db.professionals) db.professionals = [];
    db.professionals = db.professionals.filter((p) => p.id !== id);
    saveDB('professionals');
    deleteProfessionalFromFirestore(id).catch(e => console.error('Firestore delete error:', e));
    broadcastSync('professionals');
    res.json({ message: 'تم الحذف بنجاح' });
  } catch (err: any) {
    console.error('Admin delete professional error:', err);
    res.status(500).json({ error: 'تعذر الحذف: ' + (err?.message || '') });
  }
});

// ==========================================
// Reference Ratings & Bot Self-Learning Endpoints (تقييمات المراجع والتعلم الذاتي للشات بوت)
// ==========================================
app.get('/api/references/ratings', async (req, res) => {
  if (!db.referenceEvaluations) db.referenceEvaluations = [];
  if (!db.referenceStats) db.referenceStats = {};

  if (db.referenceEvaluations.length === 0 && !isQuotaExceeded()) {
    try {
      const [cloudEvals, cloudStats] = await Promise.all([
        fetchReferenceEvaluationsFromFirestore().catch(() => null),
        fetchReferenceStatsFromFirestore().catch(() => null),
      ]);
      if (cloudEvals && Array.isArray(cloudEvals) && cloudEvals.length > 0) {
        db.referenceEvaluations = cloudEvals;
      }
      if (cloudStats && Object.keys(cloudStats).length > 0) {
        db.referenceStats = { ...db.referenceStats, ...cloudStats };
      }
    } catch {}
  }

  res.json({
    evaluations: db.referenceEvaluations,
    stats: db.referenceStats,
  });
});

app.post('/api/references/rate', (req, res) => {
  try {
    const {
      referenceKey,
      referenceId,
      lawId,
      lawTitle,
      articleNumber,
      sectionHeader,
      sourceFileName,
      originalText,
      query,
      rating,
      isMostAccurate,
      feedbackTag,
      notes,
      userId,
      username,
    } = req.body;

    if (!lawTitle) {
      return res.status(400).json({ error: 'اسم التشريع أو القانون مطلوب' });
    }

    if (!db.referenceEvaluations) db.referenceEvaluations = [];
    if (!db.referenceStats) db.referenceStats = {};

    const refKey = (referenceKey && typeof referenceKey === 'string' && referenceKey.length > 5)
      ? referenceKey
      : computeServerReferenceKey(lawTitle, articleNumber, sectionHeader, lawId, originalText);
    const numRating = typeof rating === 'number' ? Math.min(5, Math.max(1, rating)) : 5;
    const isAccurate = Boolean(isMostAccurate);

    const evaluation = {
      id: `eval-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
      referenceKey: refKey,
      query: (query || '').trim(),
      normalizedQuery: (query || '').trim().toLowerCase(),
      lawId,
      lawTitle,
      articleNumber,
      sectionHeader,
      sourceFileName,
      originalText,
      rating: numRating,
      isMostAccurate: isAccurate,
      feedbackTag: feedbackTag || (isAccurate ? 'الأدق نصاً' : undefined),
      notes: notes || '',
      userId: userId || 'anonymous',
      username: username || 'مستخدم المنظومة',
      timestamp: new Date().toISOString(),
    };

    // Filter out previous evaluation from same user on this refKey and query
    db.referenceEvaluations = [
      evaluation,
      ...db.referenceEvaluations.filter(
        (e: any) => !(e.referenceKey === refKey && e.query === query && e.userId === userId)
      ),
    ];

    // Recompute stats for this refKey
    const allEvalsForRef = db.referenceEvaluations.filter((e: any) => e.referenceKey === refKey);
    const totalRatings = allEvalsForRef.length;
    const ratingsSum = allEvalsForRef.reduce((sum: number, e: any) => sum + (e.rating || 5), 0);
    const averageRating = totalRatings > 0 ? Number((ratingsSum / totalRatings).toFixed(1)) : 5;
    const mostAccurateVotes = allEvalsForRef.filter((e: any) => Boolean(e.isMostAccurate)).length;
    const associatedQueries = Array.from(
      new Set(allEvalsForRef.map((e: any) => e.query).filter(Boolean))
    );

    const updatedStats = {
      referenceKey: refKey,
      lawTitle,
      articleNumber,
      sectionHeader,
      totalRatings,
      averageRating,
      ratingsSum,
      mostAccurateVotes,
      associatedQueries,
      lastRatedAt: new Date().toISOString(),
    };

    db.referenceStats[refKey] = updatedStats;

    saveDB('reference_ratings');
    broadcastSync('reference_ratings');

    // Dual-write to Cloud Firestore
    saveReferenceEvaluationToFirestore(evaluation).catch(() => {});
    saveReferenceStatsToFirestore(refKey, updatedStats).catch(() => {});

    return res.json({
      success: true,
      stats: updatedStats,
      evaluation,
      message: 'تم حفظ التقييم بنجاح وتعلّم المساعد الذكي هذا المرجع.',
    });
  } catch (err: any) {
    console.error('Error saving reference rating:', err);
    res.status(500).json({ error: err?.message || 'خطأ أثناء تسجيل تقييم المرجع' });
  }
});

app.delete('/api/references/rate/:id', (req, res) => {
  try {
    const { id } = req.params;
    if (!db.referenceEvaluations) db.referenceEvaluations = [];
    const target = db.referenceEvaluations.find((e: any) => e.id === id);
    if (!target) {
      deleteReferenceEvaluationFromFirestore(id).catch(() => {});
      return res.json({ success: true, message: 'تم إزالة التقييم بنجاح' });
    }

    const refKey = target.referenceKey;
    db.referenceEvaluations = db.referenceEvaluations.filter((e: any) => e.id !== id);

    deleteReferenceEvaluationFromFirestore(id).catch(() => {});

    // Recompute stats
    const allEvalsForRef = db.referenceEvaluations.filter((e: any) => e.referenceKey === refKey);
    if (allEvalsForRef.length === 0) {
      delete db.referenceStats[refKey];
    } else {
      const totalRatings = allEvalsForRef.length;
      const ratingsSum = allEvalsForRef.reduce((sum: number, e: any) => sum + (e.rating || 5), 0);
      const averageRating = totalRatings > 0 ? Number((ratingsSum / totalRatings).toFixed(1)) : 5;
      const mostAccurateVotes = allEvalsForRef.filter((e: any) => Boolean(e.isMostAccurate)).length;
      const associatedQueries = Array.from(
        new Set(allEvalsForRef.map((e: any) => e.query).filter(Boolean))
      );

      db.referenceStats[refKey] = {
        ...db.referenceStats[refKey],
        totalRatings,
        averageRating,
        ratingsSum,
        mostAccurateVotes,
        associatedQueries,
        lastRatedAt: new Date().toISOString(),
      };
    }

    saveDB('reference_ratings');
    broadcastSync('reference_ratings');
    return res.json({ success: true, message: 'تم حذف التقييم وتحديث التعلم' });
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'خطأ أثناء حذف التقييم' });
  }
});

// Wipe all reference evaluations and self-learning data
app.post('/api/references/wipe-all', (req, res) => {
  try {
    db.referenceEvaluations = [];
    db.referenceStats = {};
    saveDB('reference_ratings');
    broadcastSync('reference_ratings');
    return res.json({ success: true, message: 'تم تفريغ كافة ترجيحات وتقييمات المراجع بنجاح' });
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'خطأ أثناء تفريغ تقييمات المراجع' });
  }
});

// Standalone and dev server startup
async function startServer() {
  const isServerless = Boolean(
    process.env.VERCEL || 
    process.env.VERCEL_ENV ||
    process.env.NOW_REGION ||
    process.env.AWS_LAMBDA_FUNCTION_NAME || 
    process.env.NETLIFY ||
    process.env.FUNCTION_NAME ||
    process.env.LAMBDA_TASK_ROOT ||
    process.env._HANDLER
  );

  // In serverless environments, Vercel/Cloud functions invoke Express app directly
  if (isServerless) {
    return;
  }

  try {
    if (process.env.NODE_ENV !== 'production') {
      try {
        const { createServer: createViteServer } = await import('vite');
        const vite = await createViteServer({
          server: { middlewareMode: true },
          appType: 'spa',
        });
        app.use(vite.middlewares);
      } catch (viteErr) {
        console.warn('Vite dev middleware not loaded:', viteErr);
      }
    } else {
      const distPath = path.join(process.cwd(), 'dist');
      app.use(express.static(distPath));
      app.get('*', (req, res) => {
        res.sendFile(path.join(distPath, 'index.html'));
      });
    }

    if (process.env.NODE_ENV !== 'test') {
      app.listen(PORT, '0.0.0.0', () => {
        console.log(`⚡ Server listening on port ${PORT} (immediate readiness)`);
        // Non-blocking background sync with Firestore Cloud Database
        syncWithFirestore().catch((err) => {
          console.error('Background Firestore sync error:', err);
        });
      });
    }
  } catch (err) {
    console.error('Failed to start server:', err);
  }
}

const isServerless = Boolean(
  process.env.VERCEL || 
  process.env.VERCEL_ENV ||
  process.env.NOW_REGION ||
  process.env.AWS_LAMBDA_FUNCTION_NAME || 
  process.env.NETLIFY ||
  process.env.FUNCTION_NAME ||
  process.env.LAMBDA_TASK_ROOT ||
  process.env._HANDLER
);

if (!isServerless) {
  startServer().catch((err) => {
    console.error('Unhandled error in startServer:', err);
  });
}

export default app;

