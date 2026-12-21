import type { ResolvedFirebaseConfig } from './firebaseConfigResolver';
import devConfig from '../../firebase-applet-config.json';

/**
 * Fallback exclusivo de desenvolvimento/prévia e testes unitários em Node.
 * Em `vite build` (produção), `vite.config.ts` substitui este módulo por
 * `devFirebaseFallback.prod.ts` (`export default null`), impedindo que
 * `firebase-applet-config.json` entre no bundle `dist/`.
 */
const devFirebaseConfig: ResolvedFirebaseConfig = devConfig;
export default devFirebaseConfig;
