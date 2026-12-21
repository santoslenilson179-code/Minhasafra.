import { initializeApp } from 'firebase/app';
import { getAuth } from 'firebase/auth';
import {
  Firestore,
  getFirestore,
  initializeFirestore,
  memoryLocalCache,
} from 'firebase/firestore';
import devFirebaseConfig from './devFirebaseFallback';
import { resolveFirebaseConfig } from './firebaseConfigResolver';

/**
 * Configurações comerciais da aplicação.
 */
export const APP_COMMERCE_CONFIG = {
  adminEmail: 'santoslenilson179@gmail.com',
  supportWhatsapp: '5577981539584',
  supportWhatsappDisplay: '(77) 98153-9584',
  checkoutProvider: 'cakto' as const,
};

const hasMetaEnv = typeof import.meta.env !== 'undefined';

const firebaseConfig = resolveFirebaseConfig({
  isDev: hasMetaEnv ? Boolean(import.meta.env.DEV) || import.meta.env.VITE_APP_ENV === 'preview' : true,
  env: {
    VITE_FIREBASE_API_KEY: hasMetaEnv ? import.meta.env.VITE_FIREBASE_API_KEY : undefined,
    VITE_FIREBASE_AUTH_DOMAIN: hasMetaEnv ? import.meta.env.VITE_FIREBASE_AUTH_DOMAIN : undefined,
    VITE_FIREBASE_PROJECT_ID: hasMetaEnv ? import.meta.env.VITE_FIREBASE_PROJECT_ID : undefined,
    VITE_FIREBASE_STORAGE_BUCKET: hasMetaEnv ? import.meta.env.VITE_FIREBASE_STORAGE_BUCKET : undefined,
    VITE_FIREBASE_MESSAGING_SENDER_ID: hasMetaEnv ? import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID : undefined,
    VITE_FIREBASE_APP_ID: hasMetaEnv ? import.meta.env.VITE_FIREBASE_APP_ID : undefined,
    VITE_FIREBASE_DATABASE_ID: hasMetaEnv ? import.meta.env.VITE_FIREBASE_DATABASE_ID : undefined,
  },
  devFallback: devFirebaseConfig,
});

const app = initializeApp(firebaseConfig);

/**
 * Política de cache offline (Etapa 3):
 * Usamos memoryLocalCache() por segurança multiusuário.
 * Em aparelhos compartilhados, persistentLocalCache() grava documentos no IndexedDB
 * do navegador e só permite limpar com terminate() + clearIndexedDbPersistence() + recarga
 * (falhando se houver outra aba aberta). Com memoryLocalCache(), os dados ficam em cache
 * apenas na memória da aba ativa e somem instantaneamente ao sair ou trocar de conta.
 */
function createSafeFirestore(): Firestore {
  try {
    return initializeFirestore(
      app,
      { localCache: memoryLocalCache() },
      firebaseConfig.firestoreDatabaseId
    );
  } catch {
    return getFirestore(app, firebaseConfig.firestoreDatabaseId);
  }
}

export const db = createSafeFirestore();
export const auth = getAuth(app);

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
        auth.currentUser?.providerData?.map(provider => ({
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
