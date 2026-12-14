import { initializeApp } from 'firebase/app';
import {
  GoogleAuthProvider,
  getAuth,
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import {
  Timestamp,
  collection,
  deleteDoc,
  doc,
  getDocFromServer,
  getFirestore,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';
import { STORAGE_KEYS } from '../data/curriculum';
import type { ExamAttemptInput, ExamAttemptRecord, SubjectKey } from '../types/lgs';

export const ADMIN_EMAIL = 'irekod@gmail.com';

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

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

async function testConnection(): Promise<void> {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}

void testConnection();

export function isVerifiedAdminUser(user: User | null): boolean {
  if (!user) return false;
  return user.email === ADMIN_EMAIL && user.emailVerified === true;
}

export function subscribeAdminAuth(
  callback: (state: { authReady: boolean; user: User | null }) => void
): () => void {
  return onAuthStateChanged(auth, (user) => {
    callback({ authReady: true, user });
  });
}

export async function signInAdminWithGoogle(): Promise<User> {
  const credential = await signInWithPopup(auth, googleProvider);
  return credential.user;
}

export async function signOutAdmin(): Promise<void> {
  await signOut(auth);
}

function generateClientToken(): string {
  const randomPart =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/[^a-zA-Z0-9_-]/g, '')
      : `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 12)}`;
  return `stu_${randomPart}`.slice(0, 48);
}

export function getOrCreateClientId(): string {
  try {
    const existing = localStorage.getItem(STORAGE_KEYS.studentClientId);
    if (existing && /^[a-zA-Z0-9_-]{8,64}$/.test(existing)) {
      return existing;
    }
    const created = generateClientToken();
    localStorage.setItem(STORAGE_KEYS.studentClientId, created);
    return created;
  } catch {
    return generateClientToken();
  }
}

export function readStoredStudentName(): string {
  try {
    return (localStorage.getItem(STORAGE_KEYS.studentName) || '').trim();
  } catch {
    return '';
  }
}

export function saveStoredStudentName(name: string): string {
  const cleaned = name.replace(/\s+/g, ' ').trim().slice(0, 40);
  try {
    localStorage.setItem(STORAGE_KEYS.studentName, cleaned);
    getOrCreateClientId();
  } catch {
    // Ignore storage write errors
  }
  return cleaned;
}

function buildSafeAttemptId(clientId: string, mode: string): string {
  const shortClient = clientId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 16) || 'anon';
  const rand = Math.random().toString(36).slice(2, 8);
  return `${Date.now()}_${mode}_${shortClient}_${rand}`.slice(0, 80);
}

export async function logExamAttemptToCloud(payload: ExamAttemptInput): Promise<void> {
  const attemptId = buildSafeAttemptId(payload.clientId, payload.mode);
  const path = `exam_attempts/${attemptId}`;
  try {
    await setDoc(doc(db, 'exam_attempts', attemptId), {
      clientId: payload.clientId,
      studentName: payload.studentName,
      mode: payload.mode,
      packageId: payload.packageId,
      correct: Math.round(payload.correct),
      wrong: Math.round(payload.wrong),
      blank: Math.round(payload.blank),
      totalQ: Math.round(payload.totalQ),
      net: Number(payload.net.toFixed(2)),
      sozelNet: Number(payload.sozelNet.toFixed(2)),
      sayisalNet: Number(payload.sayisalNet.toFixed(2)),
      score: payload.mode === 'tam' ? Number(payload.score.toFixed(2)) : 0,
      durationSecs: Math.max(1, Math.min(10800, Math.round(payload.durationSecs))),
      subjects: payload.subjects,
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

const EMPTY_SUBJECTS = (): Record<SubjectKey, { d: number; y: number; net: number }> => ({
  tr: { d: 0, y: 0, net: 0 },
  ink: { d: 0, y: 0, net: 0 },
  din: { d: 0, y: 0, net: 0 },
  ing: { d: 0, y: 0, net: 0 },
  mat: { d: 0, y: 0, net: 0 },
  fen: { d: 0, y: 0, net: 0 },
});

export function subscribeAdminAttempts(
  onData: (records: ExamAttemptRecord[]) => void,
  onError: (message: string) => void
): () => void {
  const path = 'exam_attempts';
  const q = query(
    collection(db, path),
    orderBy('createdAt', 'desc'),
    limit(500)
  );

  return onSnapshot(
    q,
    (snapshot) => {
      const rows: ExamAttemptRecord[] = snapshot.docs.map((snap) => {
        const d = snap.data();
        const ts = d.createdAt instanceof Timestamp ? d.createdAt.toMillis() : Date.now();
        return {
          id: snap.id,
          clientId: typeof d.clientId === 'string' ? d.clientId : '',
          studentName: typeof d.studentName === 'string' ? d.studentName : 'İsimsiz',
          mode:
            d.mode === 'sozel' || d.mode === 'sayisal' || d.mode === 'tam'
              ? d.mode
              : 'tam',
          packageId: typeof d.packageId === 'string' ? d.packageId : '',
          correct: typeof d.correct === 'number' ? d.correct : 0,
          wrong: typeof d.wrong === 'number' ? d.wrong : 0,
          blank: typeof d.blank === 'number' ? d.blank : 0,
          totalQ: typeof d.totalQ === 'number' ? d.totalQ : 90,
          net: typeof d.net === 'number' ? d.net : 0,
          sozelNet: typeof d.sozelNet === 'number' ? d.sozelNet : 0,
          sayisalNet: typeof d.sayisalNet === 'number' ? d.sayisalNet : 0,
          score: typeof d.score === 'number' ? d.score : 0,
          durationSecs: typeof d.durationSecs === 'number' ? d.durationSecs : 0,
          subjects: (d.subjects as ExamAttemptRecord['subjects']) || EMPTY_SUBJECTS(),
          createdAtMs: ts,
        };
      });
      onData(rows);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        onError(wrapped instanceof Error ? wrapped.message : String(wrapped));
      }
    }
  );
}

export async function deleteAdminAttempt(attemptId: string): Promise<void> {
  const path = `exam_attempts/${attemptId}`;
  try {
    await deleteDoc(doc(db, 'exam_attempts', attemptId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}
