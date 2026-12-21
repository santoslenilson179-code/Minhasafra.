import type { ResolvedFirebaseConfig } from './firebaseConfigResolver';

/**
 * Stub de produção: substitui `devFirebaseFallback.ts` durante `vite build`
 * para garantir que `firebase-applet-config.json` nunca seja embutido em `dist/`.
 */
const devFirebaseConfig: ResolvedFirebaseConfig | null = null;
export default devFirebaseConfig;
