import fs from 'fs';
import path from 'path';
import { initializeApp, getApps, getApp } from 'firebase/app';
import {
  getFirestore,
  collection,
  getDoc,
  getDocs,
  doc,
  setDoc as firebaseSetDoc,
  updateDoc as firebaseUpdateDoc,
  deleteDoc as firebaseDeleteDoc,
  query,
  where,
  Firestore,
  DocumentReference,
  setLogLevel,
} from 'firebase/firestore';
import type { StoredAdminCredentials } from '../src/utils/adminCredentials.ts';

// Suppress internal Firestore connection state logs such as idle stream disconnects
try {
  setLogLevel('silent');
} catch {
  // Ignore
}

// Filter console to ignore non-critical Firebase idle stream disconnect warnings
const originalWarn = console.warn;
const originalError = console.error;
const isIdleStreamNotice = (args: any[]): boolean => {
  const text = args.map(a => (typeof a === 'object' ? JSON.stringify(a) : String(a))).join(' ');
  return (
    text.includes('Disconnecting idle stream') ||
    text.includes('Timed out waiting for new targets') ||
    (text.includes('GrpcConnection') && text.includes('CANCELLED'))
  );
};

console.warn = (...args: any[]) => {
  if (isIdleStreamNotice(args)) return;
  originalWarn.apply(console, args);
};

console.error = (...args: any[]) => {
  if (isIdleStreamNotice(args)) return;
  originalError.apply(console, args);
};

export type ChangeCallback = (collectionName: string) => void;
const changeListeners: ChangeCallback[] = [];

// Recursive helper to remove undefined values before saving to Firestore
function cleanUndefined(obj: any): any {
  if (obj === null || obj === undefined) return obj;
  if (Array.isArray(obj)) {
    return obj.map(cleanUndefined).filter(v => v !== undefined);
  }
  if (typeof obj === 'object') {
    const cleaned: any = {};
    for (const key in obj) {
      if (obj[key] !== undefined) {
        cleaned[key] = cleanUndefined(obj[key]);
      }
    }
    return cleaned;
  }
  return obj;
}

export function onDatabaseChange(callback: ChangeCallback) {
  changeListeners.push(callback);
}

function notifyChange(collectionName: string) {
  changeListeners.forEach(cb => {
    try {
      cb(collectionName);
    } catch (e) {
      console.error('Error in changeListener callback:', e);
    }
  });
}

async function setDoc(docRef: DocumentReference<any, any>, data: any, options?: any) {
  const cleanData = cleanUndefined(data);
  const result = options ? await firebaseSetDoc(docRef, cleanData, options) : await firebaseSetDoc(docRef, cleanData);
  try {
    if (docRef?.parent?.id) {
      notifyChange(docRef.parent.id);
    }
  } catch (e) {
    console.error('notifyChange error in setDoc:', e);
  }
  return result;
}

async function updateDoc(docRef: DocumentReference<any, any>, data: any) {
  const cleanData = cleanUndefined(data);
  const result = await firebaseUpdateDoc(docRef, cleanData);
  try {
    if (docRef?.parent?.id) {
      notifyChange(docRef.parent.id);
    }
  } catch (e) {
    console.error('notifyChange error in updateDoc:', e);
  }
  return result;
}

async function deleteDoc(docRef: DocumentReference<any, any>) {
  const result = await firebaseDeleteDoc(docRef);
  try {
    if (docRef?.parent?.id) {
      notifyChange(docRef.parent.id);
    }
  } catch (e) {
    console.error('notifyChange error in deleteDoc:', e);
  }
  return result;
}

export interface StoredUser {
  id: string;
  username: string;
  email?: string;
  fullName?: string;
  phone?: string;
  recoveryCode?: string;
  password: string;
  role: 'user' | 'admin' | 'supervisor';
  status: 'pending' | 'approved' | 'rejected' | 'frozen';
  createdAt: string;
  reviewedAt?: string;

  // Subscription & Trial Policy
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

export interface StoredLaw {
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

export interface StoredLawRequest {
  id: string;
  title: string;
  category: string;
  content: string;
  description?: string;
  sourceFileName?: string;
  sourceFileSize?: string;
  pageCount?: number;
  userId?: string;
  userName?: string;
  userFullName?: string;
  userPhone?: string;
  status: 'pending' | 'approved' | 'rejected';
  rejectionReason?: string;
  createdAt: string;
  updatedAt?: string;
  reviewedAt?: string;
  reviewedBy?: string;
}

export interface StoredCategory {
  id: string;
  name: string;
  isDefault?: boolean;
  createdAt: string;
}

let firestoreDb: Firestore | null = null;
let isInitialized = false;

// Quota circuit-breaker: When Firestore free quota is exceeded, suspend cloud calls
// and cleanly fall back to local persistence for 15 minutes before retrying.
let isFirestoreQuotaExceeded = false;
let quotaExceededResetTime = 0;

export function isQuotaExceeded(): boolean {
  if (!isFirestoreQuotaExceeded) return false;
  if (Date.now() > quotaExceededResetTime) {
    // Reset circuit breaker to attempt again
    isFirestoreQuotaExceeded = false;
    quotaExceededResetTime = 0;
    console.log('🔄 Firestore quota cooldown elapsed. Re-enabling Firestore connection attempts.');
    return false;
  }
  return true;
}

export function handleFirestoreError(context: string, err: any): void {
  const errMsg = String(err?.message || err || '');
  const errCode = String(err?.code || '');
  if (
    errMsg.includes('Quota limit exceeded') ||
    errMsg.includes('quota metric') ||
    errMsg.includes('RESOURCE_EXHAUSTED') ||
    errCode === 'resource-exhausted'
  ) {
    if (!isFirestoreQuotaExceeded) {
      isFirestoreQuotaExceeded = true;
      // 30-second cooldown before re-attempting cloud reads/writes
      quotaExceededResetTime = Date.now() + 30 * 1000;
      console.warn(`⚠️ [Firestore Quota] Limit notice during [${context}]. Activating fallback mode for 30s before auto-recovering.`);
    }
  } else {
    console.error(`Error in [${context}]:`, err);
  }
}

const DEFAULT_FIREBASE_CONFIG = {
  projectId: "pos1-d562e",
  appId: "1:607061495520:web:86e73b21063ba9c494ca85",
  apiKey: "AIzaSyCmeCCutt5Q9NLuILm8i_XtM1QCSV4_aUo",
  authDomain: "pos1-d562e.firebaseapp.com",
  firestoreDatabaseId: "ai-studio-6d29bd6f-50fc-4475-8e3b-86e0db64d605",
  storageBucket: "pos1-d562e.firebasestorage.app",
  messagingSenderId: "607061495520",
};

export function initFirestore(): Firestore | null {
  if (firestoreDb) return firestoreDb;

  try {
    let config = DEFAULT_FIREBASE_CONFIG;
    try {
      const configPath = path.join(process.cwd(), 'firebase-applet-config.json');
      if (fs.existsSync(configPath)) {
        const parsed = JSON.parse(fs.readFileSync(configPath, 'utf-8'));
        if (parsed && parsed.apiKey && parsed.projectId) {
          config = parsed;
        }
      }
    } catch {
      // Ignore file error and fallback to DEFAULT_FIREBASE_CONFIG
    }

    const app = getApps().length > 0 ? getApp() : initializeApp(config);
    firestoreDb = getFirestore(app, config.firestoreDatabaseId || undefined);
    isInitialized = true;
    console.log('✅ Firestore Database connected successfully to project:', config.projectId, 'Database ID:', config.firestoreDatabaseId);
    return firestoreDb;
  } catch (err) {
    console.error('❌ Failed to initialize Firestore:', err);
    return null;
  }
}

export async function fetchUsersFromFirestore(): Promise<StoredUser[] | null> {
  if (isQuotaExceeded()) return null;
  const db = initFirestore();
  if (!db) return null;

  try {
    const usersCol = collection(db, 'users');
    const snapshot = await getDocs(usersCol);
    if (snapshot.empty) {
      return [];
    }

    const users: StoredUser[] = [];
    snapshot.forEach((docSnap) => {
      const data = docSnap.data() as StoredUser;
      users.push({
        id: docSnap.id,
        ...data,
      });
    });
    return users;
  } catch (err) {
    handleFirestoreError('fetchUsersFromFirestore', err);
    return null;
  }
}

export async function saveUserToFirestore(user: StoredUser): Promise<boolean> {
  if (isQuotaExceeded()) return false;
  const db = initFirestore();
  if (!db) return false;

  try {
    const userRef = doc(db, 'users', user.id);
    await setDoc(userRef, {
      id: user.id,
      username: user.username,
      email: user.email || '',
      fullName: user.fullName || '',
      phone: user.phone || '',
      recoveryCode: user.recoveryCode || '',
      password: user.password,
      role: user.role,
      status: user.status,
      createdAt: user.createdAt,
      reviewedAt: user.reviewedAt || '',
      subscriptionStatus: user.subscriptionStatus || 'trial',
      trialDays: typeof user.trialDays === 'number' ? user.trialDays : 7,
      trialStartedAt: user.trialStartedAt || user.createdAt,
      trialEndsAt: user.trialEndsAt || '',
      isSubscribed: Boolean(user.isSubscribed),
      subscriptionPlan: user.subscriptionPlan || '',
      subscribedAt: user.subscribedAt || '',
      frozenAt: user.frozenAt || '',
      freezeReason: user.freezeReason || '',
    });
    return true;
  } catch (err) {
    handleFirestoreError(`saveUserToFirestore ${user.id}`, err);
    return false;
  }
}

export interface StoredSettings {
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

  // Founder & Site Overview
  founderLabel?: string;
  founderName?: string;
  founderTitle?: string;
  founderBio?: string;
  founderPhotoUrl?: string;
  founderQuote?: string;
  siteOverview?: string;

  // Auth Portal Dynamic Texts
  authPortalHeaderTop?: string;
  authPortalHeaderBottom?: string;
  authPortalTitle?: string;
  authPortalSubtitle?: string;
  authPortalDescription?: string;
  authPortalFeature1?: string;
  authPortalFeature2?: string;
  authPortalFeature3?: string;
  [key: string]: any;
}

export async function fetchSettingsFromFirestore(): Promise<StoredSettings | null> {
  if (isQuotaExceeded()) return null;
  const db = initFirestore();
  if (!db) return null;

  try {
    const settingsRef = doc(db, 'system_settings', 'general');
    const docSnap = await getDoc(settingsRef);
    if (!docSnap.exists()) {
      return null;
    }
    return docSnap.data() as StoredSettings;
  } catch (err) {
    handleFirestoreError('fetchSettingsFromFirestore', err);
    return null;
  }
}

export async function saveSettingsToFirestore(settings: StoredSettings): Promise<boolean> {
  if (isQuotaExceeded()) return false;
  const db = initFirestore();
  if (!db) return false;

  try {
    const settingsRef = doc(db, 'system_settings', 'general');
    // Strip undefined values to prevent Firestore errors
    const cleanSettings = Object.fromEntries(Object.entries(settings).filter(([_, v]) => v !== undefined));
    await setDoc(settingsRef, cleanSettings, { merge: true });
    return true;
  } catch (err) {
    handleFirestoreError('saveSettingsToFirestore', err);
    return false;
  }
}

export async function fetchAdminCredentialsFromFirestore(): Promise<StoredAdminCredentials | null> {
  if (isQuotaExceeded()) return null;
  const db = initFirestore();
  if (!db) return null;

  try {
    const credRef = doc(db, 'system_settings', 'admin_credentials');
    const snap = await getDoc(credRef);
    if (!snap.exists()) {
      return null;
    }
    const data = snap.data() as StoredAdminCredentials;
    if (data && data.passwordHash && data.salt) {
      return data;
    }
    return null;
  } catch (err) {
    handleFirestoreError('fetchAdminCredentialsFromFirestore', err);
    return null;
  }
}

export async function saveAdminCredentialsToFirestore(creds: StoredAdminCredentials): Promise<boolean> {
  if (isQuotaExceeded()) return false;
  const db = initFirestore();
  if (!db) return false;

  try {
    const credRef = doc(db, 'system_settings', 'admin_credentials');
    await setDoc(credRef, {
      username: creds.username || 'admin',
      passwordHash: creds.passwordHash,
      salt: creds.salt,
      iterations: creds.iterations || 100000,
      updatedAt: creds.updatedAt || new Date().toISOString(),
    });
    return true;
  } catch (err) {
    handleFirestoreError('saveAdminCredentialsToFirestore', err);
    return false;
  }
}

export async function updateUserInFirestore(
  userId: string,
  partial: Partial<StoredUser>
): Promise<boolean> {
  if (isQuotaExceeded()) return false;
  const db = initFirestore();
  if (!db) return false;

  try {
    const userRef = doc(db, 'users', userId);
    await setDoc(userRef, partial as any, { merge: true });
    return true;
  } catch (err) {
    handleFirestoreError(`updateUserInFirestore ${userId}`, err);
    return false;
  }
}

export interface StoredPasswordResetChallenge {
  id: string;
  email: string;
  userId: string;
  salt: string;
  otpHash: string;
  expiresAt: number;
  sentAt: number;
  attempts: number;
  verified: boolean;
  resetTokenHash: string;
  resetTokenExpiresAt: number;
}

function passwordResetDocId(email: string): string {
  return encodeURIComponent(String(email || '').trim().toLowerCase());
}

export async function savePasswordResetToFirestore(challenge: StoredPasswordResetChallenge): Promise<boolean> {
  if (isQuotaExceeded()) return false;
  const db = initFirestore();
  if (!db) return false;
  try {
    const ref = doc(db, 'password_resets', passwordResetDocId(challenge.email));
    await setDoc(ref, challenge);
    return true;
  } catch (err) {
    handleFirestoreError('savePasswordResetToFirestore', err);
    return false;
  }
}

export async function fetchPasswordResetFromFirestore(email: string): Promise<StoredPasswordResetChallenge | null> {
  if (isQuotaExceeded()) return null;
  const db = initFirestore();
  if (!db) return null;
  try {
    const ref = doc(db, 'password_resets', passwordResetDocId(email));
    const snap = await getDoc(ref);
    if (!snap.exists()) return null;
    return snap.data() as StoredPasswordResetChallenge;
  } catch (err) {
    handleFirestoreError('fetchPasswordResetFromFirestore', err);
    return null;
  }
}

export async function deletePasswordResetFromFirestore(email: string): Promise<boolean> {
  if (isQuotaExceeded()) return false;
  const db = initFirestore();
  if (!db) return false;
  try {
    const ref = doc(db, 'password_resets', passwordResetDocId(email));
    await deleteDoc(ref);
    return true;
  } catch (err) {
    handleFirestoreError('deletePasswordResetFromFirestore', err);
    return false;
  }
}

export async function deleteUserFromFirestore(userId: string): Promise<boolean> {
  if (isQuotaExceeded()) return false;
  const db = initFirestore();
  if (!db) {
    console.error(`Error deleting user ${userId} from Firestore: DB not initialized.`);
    return false;
  }

  try {
    const userRef = doc(db, 'users', userId);
    await deleteDoc(userRef).catch(() => {});

    try {
      const col = collection(db, 'users');
      const q1 = query(col, where('id', '==', userId));
      const snap1 = await getDocs(q1);
      if (!snap1.empty) {
        await Promise.all(snap1.docs.map((d) => deleteDoc(d.ref)));
      }
      const q2 = query(col, where('username', '==', userId));
      const snap2 = await getDocs(q2);
      if (!snap2.empty) {
        await Promise.all(snap2.docs.map((d) => deleteDoc(d.ref)));
      }
    } catch {}

    console.log(`Successfully deleted user ${userId} from Firestore.`);
    return true;
  } catch (err) {
    handleFirestoreError(`deleteUserFromFirestore ${userId}`, err);
    throw err; // Re-throw to allow the route handler to catch it
  }
}

const MAX_FIRESTORE_TEXT_BYTES = 600_000;

function getUtf8ByteLength(str: string): number {
  let bytes = 0;
  for (let i = 0; i < str.length; i++) {
    const code = str.charCodeAt(i);
    if (code <= 0x7f) bytes += 1;
    else if (code <= 0x7ff) bytes += 2;
    else if (code >= 0xd800 && code <= 0xdbff) {
      bytes += 4;
      i++;
    } else bytes += 3;
  }
  return bytes;
}

function splitTextByUtf8Bytes(text: string, maxBytes: number = MAX_FIRESTORE_TEXT_BYTES): string[] {
  if (!text) return [''];
  if (getUtf8ByteLength(text) <= maxBytes) return [text];

  const chunks: string[] = [];
  let startIdx = 0;
  let currentBytes = 0;

  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    let charBytes = 3;
    let step = 1;
    if (code <= 0x7f) charBytes = 1;
    else if (code <= 0x7ff) charBytes = 2;
    else if (code >= 0xd800 && code <= 0xdbff && i + 1 < text.length) {
      charBytes = 4;
      step = 2;
    }

    if (currentBytes + charBytes > maxBytes && i > startIdx) {
      chunks.push(text.slice(startIdx, i));
      startIdx = i;
      currentBytes = 0;
    }

    currentBytes += charBytes;
    if (step === 2) i++;
  }

  if (startIdx < text.length) {
    chunks.push(text.slice(startIdx));
  }

  return chunks;
}

async function deleteChunksForParent(db: Firestore, parentId: string): Promise<void> {
  try {
    const chunksCol = collection(db, 'law_chunks');
    const q = query(chunksCol, where('lawId', '==', parentId));
    const snap = await getDocs(q);
    if (!snap.empty) {
      await Promise.all(snap.docs.map((d) => deleteDoc(d.ref).catch(() => {})));
    }
  } catch {}
}

async function fetchChunksForParent(db: Firestore, parentId: string): Promise<string> {
  try {
    const chunksCol = collection(db, 'law_chunks');
    const q = query(chunksCol, where('lawId', '==', parentId));
    const snap = await getDocs(q);
    if (snap.empty) return '';
    const parts: Array<{ index: number; text: string }> = [];
    snap.forEach((d) => {
      const cData = d.data();
      parts.push({
        index: typeof cData.index === 'number' ? cData.index : 0,
        text: String(cData.text || ''),
      });
    });
    parts.sort((a, b) => a.index - b.index);
    return parts.map((p) => p.text).join('');
  } catch (err) {
    handleFirestoreError(`fetchChunksForParent ${parentId}`, err);
    return '';
  }
}

async function writeChunksForParent(db: Firestore, parentId: string, chunks: string[]): Promise<void> {
  for (let i = 0; i < chunks.length; i += 4) {
    const batch = chunks.slice(i, i + 4);
    await Promise.all(
      batch.map((text, offset) => {
        const idx = i + offset;
        const chunkRef = doc(db, 'law_chunks', `${parentId}__chunk__${idx}`);
        return setDoc(chunkRef, {
          lawId: parentId,
          index: idx,
          text,
        });
      })
    );
  }
}

export async function fetchLawsFromFirestore(): Promise<StoredLaw[] | null> {
  if (isQuotaExceeded()) return null;
  const db = initFirestore();
  if (!db) return null;

  try {
    const lawsCol = collection(db, 'laws');
    const snapshot = await getDocs(lawsCol);
    if (snapshot.empty) {
      return [];
    }

    const laws: StoredLaw[] = [];
    const chunkedIndices: number[] = [];

    snapshot.forEach((docSnap) => {
      const data = docSnap.data() as StoredLaw & { isChunked?: boolean };
      const lawObj: StoredLaw = {
        id: docSnap.id,
        ...data,
      };
      const idx = laws.push(lawObj) - 1;
      if (data.isChunked && !data.content) {
        chunkedIndices.push(idx);
      }
    });

    if (chunkedIndices.length > 0) {
      await Promise.all(
        chunkedIndices.map(async (idx) => {
          const assembled = await fetchChunksForParent(db, laws[idx].id);
          if (assembled) {
            laws[idx].content = assembled;
          }
        })
      );
    }

    return laws;
  } catch (err) {
    handleFirestoreError('fetchLawsFromFirestore', err);
    return null;
  }
}

export async function saveLawToFirestore(law: StoredLaw): Promise<boolean> {
  if (isQuotaExceeded()) return false;
  const db = initFirestore();
  if (!db) return false;

  try {
    const rawContent = String(law.content || '');
    const chunks = splitTextByUtf8Bytes(rawContent, MAX_FIRESTORE_TEXT_BYTES);
    const isChunked = chunks.length > 1;

    await deleteChunksForParent(db, law.id);
    if (isChunked) {
      await writeChunksForParent(db, law.id, chunks);
    }

    const lawRef = doc(db, 'laws', law.id);
    await setDoc(lawRef, {
      id: law.id,
      title: law.title,
      category: law.category,
      content: isChunked ? '' : rawContent,
      isChunked,
      chunkCount: isChunked ? chunks.length : 0,
      totalChars: rawContent.length,
      sourceFileName: law.sourceFileName || '',
      sourceFileSize: law.sourceFileSize || '',
      pageCount: law.pageCount || 0,
      createdAt: law.createdAt,
      updatedAt: law.updatedAt,
    });
    return true;
  } catch (err) {
    handleFirestoreError(`saveLawToFirestore ${law.id}`, err);
    return false;
  }
}

export async function updateLawInFirestore(
  lawId: string,
  partial: Partial<StoredLaw>
): Promise<boolean> {
  if (isQuotaExceeded()) return false;
  const db = initFirestore();
  if (!db) return false;

  try {
    const lawRef = doc(db, 'laws', lawId);
    const payload: Record<string, any> = { ...partial };

    if (typeof partial.content === 'string') {
      const chunks = splitTextByUtf8Bytes(partial.content, MAX_FIRESTORE_TEXT_BYTES);
      const isChunked = chunks.length > 1;
      await deleteChunksForParent(db, lawId);
      if (isChunked) {
        await writeChunksForParent(db, lawId, chunks);
        payload.content = '';
        payload.isChunked = true;
        payload.chunkCount = chunks.length;
        payload.totalChars = partial.content.length;
      } else {
        payload.isChunked = false;
        payload.chunkCount = 0;
        payload.totalChars = partial.content.length;
      }
    }

    await updateDoc(lawRef, payload);
    return true;
  } catch (err) {
    handleFirestoreError(`updateLawInFirestore ${lawId}`, err);
    return false;
  }
}

export async function deleteLawFromFirestore(lawId: string): Promise<boolean> {
  if (isQuotaExceeded()) return false;
  const db = initFirestore();
  if (!db) return false;

  try {
    const lawRef = doc(db, 'laws', lawId);
    await deleteDoc(lawRef).catch(() => {});
    await deleteChunksForParent(db, lawId);

    try {
      const col = collection(db, 'laws');
      const q = query(col, where('id', '==', lawId));
      const snap = await getDocs(q);
      if (!snap.empty) {
        await Promise.all(snap.docs.map((d) => deleteDoc(d.ref)));
      }
    } catch {}

    return true;
  } catch (err) {
    handleFirestoreError(`deleteLawFromFirestore ${lawId}`, err);
    return false;
  }
}

export async function recordDeletedLawInFirestore(lawId: string, lawTitle?: string): Promise<boolean> {
  if (isQuotaExceeded()) return false;
  const db = initFirestore();
  if (!db) return false;

  try {
    const deletedRef = doc(db, 'deleted_laws', lawId);
    await setDoc(deletedRef, {
      id: lawId,
      title: lawTitle || '',
      deletedAt: new Date().toISOString(),
    });
    return true;
  } catch (err) {
    handleFirestoreError(`recordDeletedLawInFirestore ${lawId}`, err);
    return false;
  }
}

export async function fetchDeletedLawIdsFromFirestore(): Promise<string[]> {
  if (isQuotaExceeded()) return [];
  const db = initFirestore();
  if (!db) return [];

  try {
    const col = collection(db, 'deleted_laws');
    const snapshot = await getDocs(col);
    const ids: string[] = [];
    snapshot.forEach((d) => {
      ids.push(d.id);
      const data = d.data();
      if (data.title) ids.push(data.title);
    });
    return ids;
  } catch (err) {
    handleFirestoreError('fetchDeletedLawIdsFromFirestore', err);
    return [];
  }
}

export async function fetchLawRequestsFromFirestore(): Promise<StoredLawRequest[] | null> {
  if (isQuotaExceeded()) return null;
  const db = initFirestore();
  if (!db) return null;

  try {
    const col = collection(db, 'law_requests');
    const snapshot = await getDocs(col);
    if (snapshot.empty) {
      return [];
    }

    const requests: StoredLawRequest[] = [];
    const chunkedIndices: number[] = [];

    snapshot.forEach((docSnap) => {
      const data = docSnap.data() as StoredLawRequest & { isChunked?: boolean };
      const reqObj: StoredLawRequest = {
        id: docSnap.id,
        ...data,
      };
      const idx = requests.push(reqObj) - 1;
      if (data.isChunked && !data.content) {
        chunkedIndices.push(idx);
      }
    });

    if (chunkedIndices.length > 0) {
      await Promise.all(
        chunkedIndices.map(async (idx) => {
          const assembled = await fetchChunksForParent(db, requests[idx].id);
          if (assembled) {
            requests[idx].content = assembled;
          }
        })
      );
    }

    return requests;
  } catch (err) {
    handleFirestoreError('fetchLawRequestsFromFirestore', err);
    return null;
  }
}

export async function saveLawRequestToFirestore(request: StoredLawRequest): Promise<boolean> {
  if (isQuotaExceeded()) return false;
  const db = initFirestore();
  if (!db) return false;

  try {
    const rawContent = String(request.content || '');
    const chunks = splitTextByUtf8Bytes(rawContent, MAX_FIRESTORE_TEXT_BYTES);
    const isChunked = chunks.length > 1;

    await deleteChunksForParent(db, request.id);
    if (isChunked) {
      await writeChunksForParent(db, request.id, chunks);
    }

    const docRef = doc(db, 'law_requests', request.id);
    await setDoc(docRef, {
      id: request.id,
      title: request.title,
      category: request.category || 'جمارك',
      content: isChunked ? '' : rawContent,
      isChunked,
      chunkCount: isChunked ? chunks.length : 0,
      totalChars: rawContent.length,
      description: request.description || '',
      sourceFileName: request.sourceFileName || null,
      sourceFileSize: request.sourceFileSize || null,
      pageCount: request.pageCount || null,
      userId: request.userId || '',
      userName: request.userName || '',
      userFullName: request.userFullName || '',
      userPhone: request.userPhone || '',
      status: request.status || 'pending',
      rejectionReason: request.rejectionReason || '',
      createdAt: request.createdAt || new Date().toISOString(),
      reviewedAt: request.reviewedAt || null,
      reviewedBy: request.reviewedBy || null,
    });
    return true;
  } catch (err) {
    handleFirestoreError(`saveLawRequestToFirestore ${request.id}`, err);
    return false;
  }
}

export async function updateLawRequestInFirestore(
  requestId: string,
  partial: Partial<StoredLawRequest>
): Promise<boolean> {
  if (isQuotaExceeded()) return false;
  const db = initFirestore();
  if (!db) return false;

  try {
    const docRef = doc(db, 'law_requests', requestId);
    await updateDoc(docRef, partial as any);
    return true;
  } catch (err) {
    handleFirestoreError(`updateLawRequestInFirestore ${requestId}`, err);
    return false;
  }
}

export async function deleteLawRequestFromFirestore(requestId: string): Promise<boolean> {
  if (isQuotaExceeded()) return false;
  const db = initFirestore();
  if (!db) return false;

  try {
    const docRef = doc(db, 'law_requests', requestId);
    await deleteDoc(docRef).catch(() => {});
    await deleteChunksForParent(db, requestId);

    try {
      const col = collection(db, 'law_requests');
      const q = query(col, where('id', '==', requestId));
      const snap = await getDocs(q);
      if (!snap.empty) {
        await Promise.all(snap.docs.map((d) => deleteDoc(d.ref)));
      }
    } catch {}

    return true;
  } catch (err) {
    handleFirestoreError(`deleteLawRequestFromFirestore ${requestId}`, err);
    return false;
  }
}

export async function fetchCategoriesFromFirestore(): Promise<StoredCategory[] | null> {
  if (isQuotaExceeded()) return null;
  const db = initFirestore();
  if (!db) return null;

  try {
    const categories: StoredCategory[] = [];
    const seenNames = new Set<string>();

    for (const colName of ['legal_categories', 'categories']) {
      try {
        const catCol = collection(db, colName);
        const snapshot = await getDocs(catCol);
        snapshot.forEach((docSnap) => {
          const data = docSnap.data() as StoredCategory;
          const name = data.name || (docSnap.data() as any).title;
          if (name && !seenNames.has(name.trim().toLowerCase())) {
            seenNames.add(name.trim().toLowerCase());
            categories.push({
              id: docSnap.id,
              name: name.trim(),
              isDefault: data.isDefault ?? false,
              createdAt: data.createdAt,
            });
          }
        });
      } catch {}
    }

    return categories.length > 0 ? categories : [];
  } catch (err) {
    handleFirestoreError('fetchCategoriesFromFirestore', err);
    return null;
  }
}

export async function saveCategoryToFirestore(category: StoredCategory): Promise<boolean> {
  if (isQuotaExceeded()) return false;
  const db = initFirestore();
  if (!db) return false;

  try {
    const data = {
      id: category.id,
      name: category.name,
      isDefault: category.isDefault ?? false,
      createdAt: category.createdAt,
    };
    await setDoc(doc(db, 'legal_categories', category.id), data, { merge: true }).catch(() => {});
    await setDoc(doc(db, 'categories', category.id), data, { merge: true }).catch(() => {});
    return true;
  } catch (err) {
    handleFirestoreError(`saveCategoryToFirestore ${category.id}`, err);
    return false;
  }
}

export async function deleteCategoryFromFirestore(categoryId: string): Promise<boolean> {
  if (isQuotaExceeded()) return false;
  const db = initFirestore();
  if (!db) return false;

  try {
    await deleteDoc(doc(db, 'legal_categories', categoryId)).catch(() => {});
    await deleteDoc(doc(db, 'categories', categoryId)).catch(() => {});

    for (const colName of ['legal_categories', 'categories']) {
      try {
        const col = collection(db, colName);
        const q = query(col, where('id', '==', categoryId));
        const snap = await getDocs(q);
        if (!snap.empty) {
          await Promise.all(snap.docs.map((d) => deleteDoc(d.ref)));
        }
      } catch {}
    }

    return true;
  } catch (err) {
    handleFirestoreError(`deleteCategoryFromFirestore ${categoryId}`, err);
    return false;
  }
}

// ----------------------------------------------------
// Supervisors Management (إدارة المشرفين)
// ----------------------------------------------------
export interface StoredSupervisor {
  id: string;
  name: string;
  title: string;
  bio: string;
  photoUrl?: string;
  email?: string;
  phone?: string;
  department?: string;
  order?: number;
  createdAt: string;
}

export async function fetchSupervisorsFromFirestore(): Promise<StoredSupervisor[] | null> {
  if (isQuotaExceeded()) return null;
  const db = initFirestore();
  if (!db) return null;

  try {
    const col = collection(db, 'supervisors');
    const snapshot = await getDocs(col);
    if (snapshot.empty) {
      return [];
    }
    const items: StoredSupervisor[] = [];
    snapshot.forEach((docSnap) => {
      items.push({
        id: docSnap.id,
        ...(docSnap.data() as StoredSupervisor),
      });
    });
    // sort by order if present
    items.sort((a, b) => (a.order ?? 99) - (b.order ?? 99));
    return items;
  } catch (err) {
    handleFirestoreError('fetchSupervisorsFromFirestore', err);
    return null;
  }
}

export async function saveSupervisorToFirestore(supervisor: StoredSupervisor): Promise<boolean> {
  if (isQuotaExceeded()) return false;
  const db = initFirestore();
  if (!db) return false;

  try {
    const docRef = doc(db, 'supervisors', supervisor.id);
    await setDoc(docRef, {
      id: supervisor.id,
      name: supervisor.name,
      title: supervisor.title,
      bio: supervisor.bio,
      photoUrl: supervisor.photoUrl || '',
      email: supervisor.email || '',
      phone: supervisor.phone || '',
      department: supervisor.department || '',
      order: typeof supervisor.order === 'number' ? supervisor.order : 1,
      createdAt: supervisor.createdAt || new Date().toISOString(),
    });
    return true;
  } catch (err) {
    handleFirestoreError(`saveSupervisorToFirestore ${supervisor.id}`, err);
    return false;
  }
}

export async function deleteSupervisorFromFirestore(supervisorId: string): Promise<boolean> {
  if (isQuotaExceeded()) return false;
  const db = initFirestore();
  if (!db) return false;

  try {
    const docRef = doc(db, 'supervisors', supervisorId);
    await deleteDoc(docRef).catch(() => {});

    try {
      const col = collection(db, 'supervisors');
      const q = query(col, where('id', '==', supervisorId));
      const snap = await getDocs(q);
      if (!snap.empty) {
        await Promise.all(snap.docs.map((d) => deleteDoc(d.ref)));
      }
    } catch {}

    return true;
  } catch (err) {
    handleFirestoreError(`deleteSupervisorFromFirestore ${supervisorId}`, err);
    return false;
  }
}

// ----------------------------------------------------
// Related Sites Management (مواقع ذات صلة)
// ----------------------------------------------------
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

export async function fetchRelatedSitesFromFirestore(): Promise<StoredRelatedSite[] | null> {
  if (isQuotaExceeded()) return null;
  const db = initFirestore();
  if (!db) return null;

  try {
    const col = collection(db, 'related_sites');
    const snapshot = await getDocs(col);
    if (snapshot.empty) {
      return [];
    }
    const items: StoredRelatedSite[] = [];
    snapshot.forEach((docSnap) => {
      items.push({
        id: docSnap.id,
        ...(docSnap.data() as StoredRelatedSite),
      });
    });
    return items;
  } catch (err) {
    handleFirestoreError('fetchRelatedSitesFromFirestore', err);
    return null;
  }
}

export async function saveRelatedSiteToFirestore(site: StoredRelatedSite): Promise<boolean> {
  if (isQuotaExceeded()) return false;
  const db = initFirestore();
  if (!db) return false;

  try {
    const docRef = doc(db, 'related_sites', site.id);
    await setDoc(docRef, {
      id: site.id,
      title: site.title,
      description: site.description,
      url: site.url,
      category: site.category || 'مواقع رسمية',
      iconType: site.iconType || 'landmark',
      isOfficial: site.isOfficial ?? true,
      createdAt: site.createdAt || new Date().toISOString(),
    });
    return true;
  } catch (err) {
    handleFirestoreError(`saveRelatedSiteToFirestore ${site.id}`, err);
    return false;
  }
}

export async function deleteRelatedSiteFromFirestore(siteId: string): Promise<boolean> {
  if (isQuotaExceeded()) return false;
  const db = initFirestore();
  if (!db) return false;

  try {
    const docRef = doc(db, 'related_sites', siteId);
    await deleteDoc(docRef).catch(() => {});

    try {
      const col = collection(db, 'related_sites');
      const q = query(col, where('id', '==', siteId));
      const snap = await getDocs(q);
      if (!snap.empty) {
        await Promise.all(snap.docs.map((d) => deleteDoc(d.ref)));
      }
    } catch {}

    return true;
  } catch (err) {
    handleFirestoreError(`deleteRelatedSiteFromFirestore ${siteId}`, err);
    return false;
  }
}

// ----------------------------------------------------
// Partners Management (شركاؤنا - المؤسسات الشريكة)
// ----------------------------------------------------
export interface StoredPartner {
  id: string;
  name: string;
  description: string;
  category: string;
  partnershipType?: string;
  logoUrl?: string;
  websiteUrl?: string;
  order?: number;
  isActive?: boolean;
  createdAt: string;
}

export const DEFAULT_PARTNERS: StoredPartner[] = [];

export async function fetchPartnersFromFirestore(): Promise<StoredPartner[] | null> {
  if (isQuotaExceeded()) return null;
  const db = initFirestore();
  if (!db) return null;

  try {
    const col = collection(db, 'partners');
    const snapshot = await getDocs(col);
    if (snapshot.empty) {
      return [];
    }
    const items: StoredPartner[] = [];
    snapshot.forEach((docSnap) => {
      items.push({
        id: docSnap.id,
        ...(docSnap.data() as StoredPartner),
      });
    });
    return items;
  } catch (err) {
    handleFirestoreError('fetchPartnersFromFirestore', err);
    return null;
  }
}

export async function savePartnerToFirestore(partner: StoredPartner): Promise<boolean> {
  if (isQuotaExceeded()) return false;
  const db = initFirestore();
  if (!db) return false;

  try {
    const docRef = doc(db, 'partners', partner.id);
    await setDoc(docRef, {
      id: partner.id,
      name: partner.name,
      description: partner.description,
      category: partner.category || 'مؤسسات شريكة',
      partnershipType: partner.partnershipType || 'شريك استراتيجي',
      logoUrl: partner.logoUrl || '',
      websiteUrl: partner.websiteUrl || '',
      order: partner.order || 0,
      isActive: partner.isActive !== false,
      createdAt: partner.createdAt || new Date().toISOString(),
    });
    return true;
  } catch (err) {
    handleFirestoreError(`savePartnerToFirestore ${partner.id}`, err);
    return false;
  }
}

export async function deletePartnerFromFirestore(partnerId: string): Promise<boolean> {
  if (isQuotaExceeded()) return false;
  const db = initFirestore();
  if (!db) return false;

  try {
    const docRef = doc(db, 'partners', partnerId);
    await deleteDoc(docRef).catch(() => {});

    try {
      const col = collection(db, 'partners');
      const q = query(col, where('id', '==', partnerId));
      const snap = await getDocs(q);
      if (!snap.empty) {
        await Promise.all(snap.docs.map((d) => deleteDoc(d.ref)));
      }
    } catch {}

    return true;
  } catch (err) {
    handleFirestoreError(`deletePartnerFromFirestore ${partnerId}`, err);
    return false;
  }
}

// --------------------------------------------------------------------------
// Subscription Plans (خطط وباقات الاشتراك)
// --------------------------------------------------------------------------
export interface StoredSubscriptionPlan {
  id: string;
  name: string;
  badge?: string;
  price: number | string;
  currency?: string;
  billingPeriod: string;
  description: string;
  features: string[];
  notIncludedFeatures?: string[];
  isPopular?: boolean;
  buttonText?: string;
  buttonActionType?: 'register' | 'contact' | 'whatsapp' | 'custom_url';
  buttonLink?: string;
  whatsappCustomMessage?: string;
  order: number;
  isActive: boolean;
  createdAt: string;
  updatedAt?: string;
}

export const DEFAULT_SUBSCRIPTION_PLANS: StoredSubscriptionPlan[] = [];

export async function fetchSubscriptionPlansFromFirestore(): Promise<StoredSubscriptionPlan[] | null> {
  if (isQuotaExceeded()) return null;
  const db = initFirestore();
  if (!db) return null;

  try {
    const col = collection(db, 'subscription_plans');
    const snapshot = await getDocs(col);
    if (snapshot.empty) {
      return [];
    }
    const items: StoredSubscriptionPlan[] = [];
    snapshot.forEach((docSnap) => {
      items.push({
        id: docSnap.id,
        ...(docSnap.data() as StoredSubscriptionPlan),
      });
    });
    // Sort by order
    items.sort((a, b) => (a.order || 0) - (b.order || 0));
    return items;
  } catch (err) {
    handleFirestoreError('fetchSubscriptionPlansFromFirestore', err);
    return null;
  }
}

export async function saveSubscriptionPlanToFirestore(plan: StoredSubscriptionPlan): Promise<boolean> {
  if (isQuotaExceeded()) return false;
  const db = initFirestore();
  if (!db) return false;

  try {
    const docRef = doc(db, 'subscription_plans', plan.id);
    await setDoc(docRef, {
      id: plan.id,
      name: plan.name,
      badge: plan.badge || '',
      price: plan.price,
      currency: plan.currency || '₪',
      billingPeriod: plan.billingPeriod || 'شهرياً',
      description: plan.description || '',
      features: plan.features || [],
      notIncludedFeatures: plan.notIncludedFeatures || [],
      isPopular: plan.isPopular ?? false,
      buttonText: plan.buttonText || 'اشترك الآن',
      buttonActionType: plan.buttonActionType || 'register',
      buttonLink: plan.buttonLink || '',
      whatsappCustomMessage: plan.whatsappCustomMessage || '',
      order: plan.order || 0,
      isActive: plan.isActive !== false,
      createdAt: plan.createdAt || new Date().toISOString(),
      updatedAt: plan.updatedAt || new Date().toISOString(),
    });
    return true;
  } catch (err) {
    handleFirestoreError(`saveSubscriptionPlanToFirestore ${plan.id}`, err);
    return false;
  }
}

export async function deleteSubscriptionPlanFromFirestore(planId: string): Promise<boolean> {
  if (isQuotaExceeded()) return false;
  const db = initFirestore();
  if (!db) return false;

  try {
    const docRef = doc(db, 'subscription_plans', planId);
    await deleteDoc(docRef);

    try {
      const col = collection(db, 'subscription_plans');
      const q = query(col, where('id', '==', planId));
      const snap = await getDocs(q);
      if (!snap.empty) {
        const promises = snap.docs.map((d) => deleteDoc(d.ref as any));
        await Promise.all(promises);
      }
    } catch {
      // Non-blocking
    }

    return true;
  } catch (err) {
    handleFirestoreError(`deleteSubscriptionPlanFromFirestore ${planId}`, err);
    return false;
  }
}

// ----------------------------------------------------
// Platform About & Vision/Mission Management (عن المنصة والرؤية والرسالة)
// ----------------------------------------------------
export interface StoredAboutCard {
  id: string;
  title: string;
  content: string;
  icon?: string;
  order?: number;
  isActive?: boolean;
  createdAt?: string;
}

export interface StoredPlatformAbout {
  pageHeaderTitle?: string;
  pageHeaderBadge?: string;
  pageHeaderSubtitle?: string;
  overviewTitle?: string;
  overviewContent: string;
  visionTitle?: string;
  visionContent: string;
  missionTitle?: string;
  missionContent: string;
  customSections?: StoredAboutCard[];
  updatedAt?: string;
}

export const DEFAULT_PLATFORM_ABOUT: StoredPlatformAbout = {
  pageHeaderTitle: 'عن منصة «سَنَد» الذكية',
  pageHeaderBadge: 'PS المنظومة الوطنية الأولى',
  pageHeaderSubtitle: 'تشريعات، ضرائب، وتدقيق مالي ذكي',
  overviewTitle: 'عن منصة «سَنَد»',
  overviewContent:
    '«سَنَد» هي منصتك القانونية والمالية الذكية الأولى في فلسطين، صُممت لتكون مرجعك الموثوق في الضرائب والقوانين والتشريعات والتحليل المالي والمساعدة في التدقيق. نحن نقدم أدوات ذكية وأنظمة متطورة لدعم المدققين والمحاسبين، وشركات التدقيق ومكاتب التدقيق والمحاسبة، والمدراء الماليين والمهتمين من القطاع الخاص، مع تحديثات مستمرة لتسهيل أعمالكم وتعزيز كفاءتكم التشغيلية.',
  visionTitle: 'رؤيتنا (Vision)',
  visionContent:
    'أن نكون المنظومة الذكية الأولى والرائدة في فلسطين والمنطقة، التي تربط التشريعات والقوانين بالحلول المالية والمحاسبية المتقدمة، لتمكين قطاع الأعمال والمحاسبين من اتخاذ قرارات دقيقة بكل ثقة.',
  missionTitle: 'رسالتنا (Mission)',
  missionContent:
    'تمكين المحاسبين، ومكاتب المحاسبة، والشركات، والقطاع الخاص من خلال توفير منصة ذكية تدمج قواعد المعرفة القانونية والضريبية بالذكاء الاصطناعي والأدوات المالية، لتوفير الوقت، وضمان الامتثال، وتبسيط أعقد الإجراءات الإدارية والقانونية بدقة متناهية ومصادر موثوقة.',
  customSections: [],
  updatedAt: new Date().toISOString(),
};

export async function fetchPlatformAboutFromFirestore(): Promise<StoredPlatformAbout | null> {
  if (isQuotaExceeded()) return null;
  const db = initFirestore();
  if (!db) return null;

  try {
    const docRef = doc(db, 'system_settings', 'platform_about');
    const docSnap = await getDoc(docRef);
    if (!docSnap.exists()) return null;
    return docSnap.data() as StoredPlatformAbout;
  } catch (err) {
    handleFirestoreError('fetchPlatformAboutFromFirestore', err);
    return null;
  }
}

export async function savePlatformAboutToFirestore(data: StoredPlatformAbout): Promise<boolean> {
  if (isQuotaExceeded()) return false;
  const db = initFirestore();
  if (!db) return false;

  try {
    const docRef = doc(db, 'system_settings', 'platform_about');
    await setDoc(docRef, {
      pageHeaderTitle: data.pageHeaderTitle || DEFAULT_PLATFORM_ABOUT.pageHeaderTitle,
      pageHeaderBadge: data.pageHeaderBadge || DEFAULT_PLATFORM_ABOUT.pageHeaderBadge,
      pageHeaderSubtitle: data.pageHeaderSubtitle || DEFAULT_PLATFORM_ABOUT.pageHeaderSubtitle,
      overviewTitle: data.overviewTitle || DEFAULT_PLATFORM_ABOUT.overviewTitle,
      overviewContent: data.overviewContent || DEFAULT_PLATFORM_ABOUT.overviewContent,
      visionTitle: data.visionTitle || DEFAULT_PLATFORM_ABOUT.visionTitle,
      visionContent: data.visionContent || DEFAULT_PLATFORM_ABOUT.visionContent,
      missionTitle: data.missionTitle || DEFAULT_PLATFORM_ABOUT.missionTitle,
      missionContent: data.missionContent || DEFAULT_PLATFORM_ABOUT.missionContent,
      customSections: data.customSections || [],
      updatedAt: new Date().toISOString(),
    }, { merge: true });
    return true;
  } catch (err) {
    console.error('Error saving platform_about to Firestore:', err);
    return false;
  }
}

// ----------------------------------------------------
// Contact Us Info Management (بيانات التواصل واتساب وبريد إلكتروني)
// ----------------------------------------------------
export interface StoredContactWhatsappItem {
  id: string;
  name: string;
  number: string;
  description?: string;
}

export interface StoredContactPhoneItem {
  id: string;
  name: string;
  number: string;
}

export interface StoredContactInfo {
  whatsappNumbers: StoredContactWhatsappItem[];
  email: string;
  secondaryEmail?: string;
  phoneNumbers?: StoredContactPhoneItem[];
  workHours?: string;
  address?: string;
  notes?: string;
  updatedAt?: string;
}

export const DEFAULT_CONTACT_INFO: StoredContactInfo = {
  whatsappNumbers: [
    {
      id: 'wa-1',
      name: 'الدعم الفني والاستفسارات العامة',
      number: '0599123456',
      description: 'متاح للرد على المشاكل التقنية واستفسارات المنظومة والمكلفين',
    },
    {
      id: 'wa-2',
      name: 'خدمة المشتركين والمراجعات الجمركية',
      number: '0568987654',
      description: 'لتفعيل وتجديد الاشتراكات الدائمة والمتابعات التشريعية',
    },
  ],
  email: 'support@pal-customs.ps',
  secondaryEmail: 'info@customs.pmof.ps',
  phoneNumbers: [
    {
      id: 'ph-1',
      name: 'هاتف الإدارة العامة (رام الله)',
      number: '+970 2 297 8888',
    },
  ],
  workHours: 'الأحد - الخميس: 8:00 صباحاً - 3:30 مساءً (الاستجابة عبر الواتساب على مدار الساعة)',
  address: 'دولة فلسطين • رام الله والبيرة • مجمع الوزارات • وزارة المالية - الإدارة العامة للجمارك وضريبة القيمة المضافة',
  notes: 'فريق العمل والمستشارون متاحون للتواصل الفوري عبر قنوات الواتساب المباشرة أو البريد الإلكتروني الرسمي.',
  updatedAt: '2026-01-01T00:00:00.000Z',
};

export async function fetchContactInfoFromFirestore(): Promise<StoredContactInfo | null> {
  if (isQuotaExceeded()) return null;
  const db = initFirestore();
  if (!db) return null;

  try {
    const docRef = doc(db, 'system_settings', 'contact_info');
    const docSnap = await getDoc(docRef);
    if (!docSnap.exists()) return null;
    return docSnap.data() as StoredContactInfo;
  } catch (err) {
    handleFirestoreError('fetchContactInfoFromFirestore', err);
    return null;
  }
}

export async function saveContactInfoToFirestore(data: StoredContactInfo): Promise<boolean> {
  if (isQuotaExceeded()) return false;
  const db = initFirestore();
  if (!db) return false;

  try {
    const docRef = doc(db, 'system_settings', 'contact_info');
    await setDoc(docRef, {
      whatsappNumbers: Array.isArray(data.whatsappNumbers) ? data.whatsappNumbers : DEFAULT_CONTACT_INFO.whatsappNumbers,
      email: data.email || DEFAULT_CONTACT_INFO.email,
      secondaryEmail: data.secondaryEmail || '',
      phoneNumbers: Array.isArray(data.phoneNumbers) ? data.phoneNumbers : (DEFAULT_CONTACT_INFO.phoneNumbers || []),
      workHours: data.workHours || DEFAULT_CONTACT_INFO.workHours,
      address: data.address || DEFAULT_CONTACT_INFO.address,
      notes: data.notes || DEFAULT_CONTACT_INFO.notes,
      updatedAt: new Date().toISOString(),
    }, { merge: true });
    return true;
  } catch (err) {
    handleFirestoreError('saveContactInfoToFirestore', err);
    return false;
  }
}

// ----------------------------------------------------
// Conversations History Management (سجل المحادثات)
// ----------------------------------------------------
export interface StoredConversation {
  id: string;
  userId: string;
  title: string;
  messages: Array<{
    id: string;
    sender: 'user' | 'bot';
    text: string;
    timestamp: string;
    sources?: string[];
  }>;
  createdAt: string;
  updatedAt: string;
}

export async function fetchConversationsFromFirestore(userId?: string): Promise<StoredConversation[] | null> {
  if (isQuotaExceeded()) return null;
  const db = initFirestore();
  if (!db) return null;

  try {
    const col = collection(db, 'conversations');
    const snapshot = await getDocs(col);
    if (snapshot.empty) {
      return [];
    }
    const items: StoredConversation[] = [];
    snapshot.forEach((docSnap) => {
      const data = docSnap.data() as StoredConversation;
      if (!userId || data.userId === userId) {
        items.push({
          id: docSnap.id,
          ...data,
        });
      }
    });
    // Sort descending by updatedAt
    items.sort((a, b) => new Date(b.updatedAt || b.createdAt).getTime() - new Date(a.updatedAt || a.createdAt).getTime());
    return items;
  } catch (err) {
    handleFirestoreError('fetchConversationsFromFirestore', err);
    return null;
  }
}

export async function saveConversationToFirestore(conv: StoredConversation): Promise<boolean> {
  if (isQuotaExceeded()) return false;
  const db = initFirestore();
  if (!db) return false;

  try {
    const docRef = doc(db, 'conversations', conv.id);
    await setDoc(docRef, {
      id: conv.id,
      userId: conv.userId,
      title: conv.title,
      messages: conv.messages || [],
      createdAt: conv.createdAt || new Date().toISOString(),
      updatedAt: conv.updatedAt || new Date().toISOString(),
    });
    return true;
  } catch (err) {
    handleFirestoreError(`saveConversationToFirestore ${conv.id}`, err);
    return false;
  }
}

export async function deleteConversationFromFirestore(convId: string): Promise<boolean> {
  if (isQuotaExceeded()) return false;
  const db = initFirestore();
  if (!db) return false;

  try {
    const docRef = doc(db, 'conversations', convId);
    await deleteDoc(docRef);
    return true;
  } catch (err) {
    handleFirestoreError(`deleteConversationFromFirestore ${convId}`, err);
    return false;
  }
}

export async function clearUserConversationsFromFirestore(userId: string): Promise<boolean> {
  if (isQuotaExceeded()) return false;
  const db = initFirestore();
  if (!db) return false;

  try {
    const col = collection(db, 'conversations');
    const snapshot = await getDocs(col);
    const deleteTasks: Promise<void>[] = [];
    snapshot.forEach((docSnap) => {
      const data = docSnap.data() as StoredConversation;
      if (data.userId === userId) {
        deleteTasks.push(deleteDoc(docSnap.ref));
      }
    });
    await Promise.all(deleteTasks);
    return true;
  } catch (err) {
    handleFirestoreError(`clearUserConversationsFromFirestore ${userId}`, err);
    return false;
  }
}

let isAlreadySeeded = false;

/**
 * Seed initial laws, users, categories, supervisors, and related sites to Firestore if they do not already exist
 */
export async function seedFirestoreIfEmpty(
  _initialUsers: StoredUser[],
  _initialLaws: StoredLaw[],
  _initialCategories: StoredCategory[],
  _initialSupervisors?: StoredSupervisor[],
  _initialRelatedSites?: StoredRelatedSite[],
  _initialPartners?: StoredPartner[]
) {
  isAlreadySeeded = true;
  return;
}

export async function fetchVideosFromFirestore(): Promise<any[] | null> {
  if (isQuotaExceeded()) return null;
  const db = initFirestore();
  if (!db) return null;

  try {
    const col = collection(db, 'videos');
    const snapshot = await getDocs(col);
    if (snapshot.empty) {
      return [];
    }
    const items: any[] = [];
    snapshot.forEach((docSnap) => {
      items.push(docSnap.data());
    });
    return items;
  } catch (err) {
    handleFirestoreError('fetchVideosFromFirestore', err);
    return null;
  }
}

export async function saveVideoToFirestore(video: any): Promise<boolean> {
  if (isQuotaExceeded()) return false;
  const db = initFirestore();
  if (!db) return false;

  try {
    const docRef = doc(db, 'videos', video.id);
    await setDoc(docRef, {
      id: video.id,
      title: video.title || '',
      description: video.description || '',
      url: video.url || '',
      thumbnailUrl: video.thumbnailUrl || '',
      order: Number(video.order) || 0,
      isActive: video.isActive !== false,
      createdAt: video.createdAt || new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });
    notifyChange('videos');
    return true;
  } catch (err) {
    handleFirestoreError(`saveVideoToFirestore ${video.id}`, err);
    return false;
  }
}

export async function deleteVideoFromFirestore(id: string): Promise<boolean> {
  if (isQuotaExceeded()) return false;
  const db = initFirestore();
  if (!db) return false;

  try {
    const docRef = doc(db, 'videos', id);
    await deleteDoc(docRef).catch(() => {});

    try {
      const col = collection(db, 'videos');
      const q = query(col, where('id', '==', id));
      const snap = await getDocs(q);
      if (!snap.empty) {
        await Promise.all(snap.docs.map((d) => deleteDoc(d.ref)));
      }
    } catch {}

    notifyChange('videos');
    return true;
  } catch (err) {
    handleFirestoreError(`deleteVideoFromFirestore ${id}`, err);
    return false;
  }
}

// Professional Directory Server Firestore Helpers
function cleanDataForFirestore(obj: any): any {
  if (obj === null || obj === undefined) return null;
  if (typeof obj !== 'object') return obj;
  if (Array.isArray(obj)) {
    return obj.map(cleanDataForFirestore);
  }
  const clean: Record<string, any> = {};
  for (const key of Object.keys(obj)) {
    const val = obj[key];
    if (val !== undefined) {
      clean[key] = cleanDataForFirestore(val);
    }
  }
  return clean;
}

export async function fetchProfessionalsFromFirestore(): Promise<any[] | null> {
  if (isQuotaExceeded()) return null;
  const db = initFirestore();
  if (!db) return null;

  try {
    const col = collection(db, 'professionals');
    const snapshot = await getDocs(col);
    if (snapshot.empty) {
      return [];
    }
    const items: any[] = [];
    snapshot.forEach((docSnap) => {
      items.push({ id: docSnap.id, ...docSnap.data() });
    });
    const mockProfIds = ['prof-firm-1', 'prof-firm-2', 'prof-firm-3', 'prof-firm-4', 'prof-auditor-1', 'prof-auditor-2', 'prof-auditor-3', 'prof-accountant-1', 'prof-accountant-2', 'prof-accountant-3'];
    return items.filter((p) => p && p.name && !mockProfIds.includes(p.id));
  } catch (err) {
    handleFirestoreError('fetchProfessionalsFromFirestore', err);
    return null;
  }
}

export async function saveProfessionalToFirestore(prof: any): Promise<boolean> {
  if (isQuotaExceeded()) return false;
  const db = initFirestore();
  if (!db) return false;

  try {
    const profId = prof.id || 'prof-' + Date.now();
    const docRef = doc(db, 'professionals', profId);
    const cleaned = cleanDataForFirestore({
      ...prof,
      id: profId,
      updatedAt: new Date().toISOString(),
    });
    await setDoc(docRef, cleaned, { merge: true });
    notifyChange('professionals');
    return true;
  } catch (err) {
    handleFirestoreError(`saveProfessionalToFirestore ${prof.id}`, err);
    return false;
  }
}

export async function deleteProfessionalFromFirestore(id: string): Promise<boolean> {
  if (isQuotaExceeded()) return false;
  const db = initFirestore();
  if (!db) return false;

  try {
    const docRef = doc(db, 'professionals', id);
    await deleteDoc(docRef).catch(() => {});
    try {
      const col = collection(db, 'professionals');
      const q = query(col, where('id', '==', id));
      const snap = await getDocs(q);
      if (!snap.empty) {
        await Promise.all(snap.docs.map((d) => deleteDoc(d.ref)));
      }
    } catch {}
    notifyChange('professionals');
    return true;
  } catch (err) {
    handleFirestoreError(`deleteProfessionalFromFirestore ${id}`, err);
    return false;
  }
}

// ==========================================
// Reference Ratings & Bot Self-Learning Firestore
// ==========================================

export async function saveReferenceEvaluationToFirestore(evaluation: any): Promise<boolean> {
  if (isQuotaExceeded()) return false;
  const db = initFirestore();
  if (!db) return false;
  try {
    const docRef = doc(db, 'reference_evaluations', evaluation.id);
    await setDoc(docRef, cleanUndefined(evaluation), { merge: true });
    notifyChange('reference_ratings');
    return true;
  } catch (err) {
    handleFirestoreError('saveReferenceEvaluationToFirestore', err);
    return false;
  }
}

export async function saveReferenceStatsToFirestore(refKey: string, stats: any): Promise<boolean> {
  if (isQuotaExceeded()) return false;
  const db = initFirestore();
  if (!db) return false;
  try {
    const safeDocId = (refKey || 'default_ref').replace(/\//g, '_').slice(0, 150);
    const docRef = doc(db, 'reference_stats', safeDocId);
    await setDoc(docRef, cleanUndefined({ ...stats, referenceKey: refKey }), { merge: true });
    notifyChange('reference_ratings');
    return true;
  } catch (err) {
    handleFirestoreError('saveReferenceStatsToFirestore', err);
    return false;
  }
}

export async function fetchReferenceEvaluationsFromFirestore(): Promise<any[] | null> {
  if (isQuotaExceeded()) return null;
  const db = initFirestore();
  if (!db) return null;
  try {
    const colRef = collection(db, 'reference_evaluations');
    const snap = await getDocs(colRef);
    if (snap.empty) return [];
    const evals: any[] = [];
    snap.forEach((d) => {
      const data = d.data();
      if (data && data.lawTitle) {
        evals.push({ id: d.id, ...data });
      }
    });
    return evals;
  } catch (err) {
    handleFirestoreError('fetchReferenceEvaluationsFromFirestore', err);
    return null;
  }
}

export async function fetchReferenceStatsFromFirestore(): Promise<Record<string, any> | null> {
  if (isQuotaExceeded()) return null;
  const db = initFirestore();
  if (!db) return null;
  try {
    const colRef = collection(db, 'reference_stats');
    const snap = await getDocs(colRef);
    if (snap.empty) return {};
    const stats: Record<string, any> = {};
    snap.forEach((d) => {
      const data = d.data();
      if (data && data.referenceKey) {
        stats[data.referenceKey] = data;
      }
    });
    return stats;
  } catch (err) {
    handleFirestoreError('fetchReferenceStatsFromFirestore', err);
    return null;
  }
}

export async function deleteReferenceEvaluationFromFirestore(evalId: string): Promise<boolean> {
  if (isQuotaExceeded()) return false;
  const db = initFirestore();
  if (!db) return false;
  try {
    const docRef = doc(db, 'reference_evaluations', evalId);
    await firebaseDeleteDoc(docRef);
    notifyChange('reference_ratings');
    return true;
  } catch (err) {
    handleFirestoreError('deleteReferenceEvaluationFromFirestore', err);
    return false;
  }
}

export async function fetchProfessionalTypesFromFirestore(): Promise<any[] | null> {
  if (isQuotaExceeded()) return null;
  const db = initFirestore();
  if (!db) return null;
  try {
    const docRef = doc(db, 'system_settings', 'professional_types');
    const docSnap = await getDoc(docRef);
    if (docSnap.exists()) {
      const data = docSnap.data();
      if (data && Array.isArray(data.types)) {
        return data.types;
      }
    }
    return null;
  } catch (err) {
    handleFirestoreError('fetchProfessionalTypesFromFirestore', err);
    return null;
  }
}

export async function saveProfessionalTypesToFirestore(types: any[]): Promise<boolean> {
  if (isQuotaExceeded()) return false;
  const db = initFirestore();
  if (!db) return false;
  try {
    const docRef = doc(db, 'system_settings', 'professional_types');
    await setDoc(docRef, {
      types: cleanUndefined(types),
      updatedAt: new Date().toISOString(),
    }, { merge: true });
    return true;
  } catch (err) {
    handleFirestoreError('saveProfessionalTypesToFirestore', err);
    return false;
  }
}

export async function fetchProfessionalServicesFromFirestore(): Promise<string[] | null> {
  if (isQuotaExceeded()) return null;
  const db = initFirestore();
  if (!db) return null;
  try {
    const docRef = doc(db, 'system_settings', 'professional_services');
    const docSnap = await getDoc(docRef);
    if (docSnap.exists()) {
      const data = docSnap.data();
      if (data && Array.isArray(data.services)) {
        return data.services;
      }
    }
    return null;
  } catch (err) {
    handleFirestoreError('fetchProfessionalServicesFromFirestore', err);
    return null;
  }
}

export async function saveProfessionalServicesToFirestore(services: string[]): Promise<boolean> {
  if (isQuotaExceeded()) return false;
  const db = initFirestore();
  if (!db) return false;
  try {
    const docRef = doc(db, 'system_settings', 'professional_services');
    await setDoc(docRef, {
      services: cleanUndefined(services),
      updatedAt: new Date().toISOString(),
    }, { merge: true });
    return true;
  } catch (err) {
    handleFirestoreError('saveProfessionalServicesToFirestore', err);
    return false;
  }
}
