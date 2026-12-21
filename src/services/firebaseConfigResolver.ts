export const DEV_FIREBASE_PROJECT_ID = 'zippy-boulevard-8mln4';

export const REQUIRED_FIREBASE_ENV_KEYS = [
  'VITE_FIREBASE_API_KEY',
  'VITE_FIREBASE_AUTH_DOMAIN',
  'VITE_FIREBASE_PROJECT_ID',
  'VITE_FIREBASE_STORAGE_BUCKET',
  'VITE_FIREBASE_MESSAGING_SENDER_ID',
  'VITE_FIREBASE_APP_ID',
  'VITE_FIREBASE_DATABASE_ID',
] as const;

export type RequiredFirebaseEnvKey = (typeof REQUIRED_FIREBASE_ENV_KEYS)[number];

export interface ResolvedFirebaseConfig {
  apiKey: string;
  authDomain: string;
  projectId: string;
  storageBucket: string;
  messagingSenderId: string;
  appId: string;
  firestoreDatabaseId: string;
}

export type FirebaseEnvMap = Partial<Record<RequiredFirebaseEnvKey, string | undefined>>;

function getTrimmed(value: string | undefined): string {
  return typeof value === 'string' ? value.trim() : '';
}

export function getMissingFirebaseEnvKeys(env: FirebaseEnvMap): RequiredFirebaseEnvKey[] {
  return REQUIRED_FIREBASE_ENV_KEYS.filter(key => getTrimmed(env[key]).length === 0);
}

/**
 * Resolve a configuração do Firebase garantindo isolamento entre desenvolvimento e produção.
 *
 * - Em produção (`isDev === false`): exige todas as 7 variáveis `VITE_FIREBASE_*` e
 *   bloqueia explicitamente o projeto de desenvolvimento (`zippy-boulevard-8mln4`).
 *   Nunca faz fallback para `firebase-applet-config.json`.
 * - Em desenvolvimento/prévia (`isDev === true`): usa as variáveis `VITE_FIREBASE_*` se
 *   todas estiverem preenchidas; caso contrário, usa `devFallback`.
 */
export function resolveFirebaseConfig(params: {
  isDev: boolean;
  env: FirebaseEnvMap;
  devFallback: ResolvedFirebaseConfig | null;
}): ResolvedFirebaseConfig {
  const { isDev, env, devFallback } = params;
  const missing = getMissingFirebaseEnvKeys(env);

  if (missing.length === 0) {
    const config: ResolvedFirebaseConfig = {
      apiKey: getTrimmed(env.VITE_FIREBASE_API_KEY),
      authDomain: getTrimmed(env.VITE_FIREBASE_AUTH_DOMAIN),
      projectId: getTrimmed(env.VITE_FIREBASE_PROJECT_ID),
      storageBucket: getTrimmed(env.VITE_FIREBASE_STORAGE_BUCKET),
      messagingSenderId: getTrimmed(env.VITE_FIREBASE_MESSAGING_SENDER_ID),
      appId: getTrimmed(env.VITE_FIREBASE_APP_ID),
      firestoreDatabaseId: getTrimmed(env.VITE_FIREBASE_DATABASE_ID),
    };

    if (!isDev && config.projectId === DEV_FIREBASE_PROJECT_ID) {
      throw new Error(
        `Configuração de produção inválida: o projeto de desenvolvimento (${DEV_FIREBASE_PROJECT_ID}) não pode ser usado em produção.`
      );
    }

    return config;
  }

  if (!isDev) {
    throw new Error(
      `Configuração do Firebase de produção incompleta. Defina as variáveis obrigatórias: ${missing.join(', ')}.`
    );
  }

  if (!devFallback) {
    throw new Error(
      `Configuração do Firebase de desenvolvimento ausente. Defina as variáveis ${missing.join(', ')} ou restaure firebase-applet-config.json.`
    );
  }

  return devFallback;
}
