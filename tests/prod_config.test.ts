import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  DEV_FIREBASE_PROJECT_ID,
  REQUIRED_FIREBASE_ENV_KEYS,
  ResolvedFirebaseConfig,
  getMissingFirebaseEnvKeys,
  resolveFirebaseConfig,
} from '../src/services/firebaseConfigResolver';

console.log('--- TESTES DE PREPARAÇÃO DE PRODUÇÃO (CONFIG, COPY, LIMPEZA E PWA) ---');

const fakeDevFallback: ResolvedFirebaseConfig = {
  apiKey: 'dev-api-key',
  authDomain: `${DEV_FIREBASE_PROJECT_ID}.firebaseapp.com`,
  projectId: DEV_FIREBASE_PROJECT_ID,
  storageBucket: `${DEV_FIREBASE_PROJECT_ID}.firebasestorage.app`,
  messagingSenderId: '111111111111',
  appId: '1:111111111111:web:dev',
  firestoreDatabaseId: 'dev-db',
};

const fakeProdEnv = {
  VITE_FIREBASE_API_KEY: 'prod-fake-api-key',
  VITE_FIREBASE_AUTH_DOMAIN: 'minha-safra-prod-ficticio.firebaseapp.com',
  VITE_FIREBASE_PROJECT_ID: 'minha-safra-prod-ficticio',
  VITE_FIREBASE_STORAGE_BUCKET: 'minha-safra-prod-ficticio.firebasestorage.app',
  VITE_FIREBASE_MESSAGING_SENDER_ID: '999999999999',
  VITE_FIREBASE_APP_ID: '1:999999999999:web:prod',
  VITE_FIREBASE_DATABASE_ID: '(default)',
};

// 1. Produção sem variáveis deve falhar claramente e nunca cair para dev
assert.throws(
  () =>
    resolveFirebaseConfig({
      isDev: false,
      env: {},
      devFallback: fakeDevFallback,
    }),
  (err: unknown) => {
    const msg = err instanceof Error ? err.message : '';
    return (
      msg.includes('incompleta') &&
      REQUIRED_FIREBASE_ENV_KEYS.every(k => msg.includes(k))
    );
  },
  'Produção sem variáveis deve falhar listando todas as variáveis ausentes'
);

// 2. Produção com 1 variável faltando deve falhar listando exatamente ela
const incompleteEnv = { ...fakeProdEnv, VITE_FIREBASE_DATABASE_ID: '   ' };
assert.deepEqual(getMissingFirebaseEnvKeys(incompleteEnv), ['VITE_FIREBASE_DATABASE_ID']);
assert.throws(
  () =>
    resolveFirebaseConfig({
      isDev: false,
      env: incompleteEnv,
      devFallback: fakeDevFallback,
    }),
  /VITE_FIREBASE_DATABASE_ID/
);

// 3. Produção apontando para o projeto de desenvolvimento deve ser bloqueada
assert.throws(
  () =>
    resolveFirebaseConfig({
      isDev: false,
      env: { ...fakeProdEnv, VITE_FIREBASE_PROJECT_ID: DEV_FIREBASE_PROJECT_ID },
      devFallback: fakeDevFallback,
    }),
  new RegExp(DEV_FIREBASE_PROJECT_ID)
);

// 4. Produção com todas as variáveis válidas retorna somente a config de produção
const resolvedProd = resolveFirebaseConfig({
  isDev: false,
  env: fakeProdEnv,
  devFallback: null,
});
assert.equal(resolvedProd.projectId, 'minha-safra-prod-ficticio');
assert.equal(resolvedProd.firestoreDatabaseId, '(default)');
assert.notEqual(resolvedProd.projectId, DEV_FIREBASE_PROJECT_ID);

// 5. Desenvolvimento sem variáveis usa devFallback; com variáveis completas usa env
const resolvedDevFallback = resolveFirebaseConfig({
  isDev: true,
  env: {},
  devFallback: fakeDevFallback,
});
assert.equal(resolvedDevFallback.projectId, DEV_FIREBASE_PROJECT_ID);

const resolvedDevOverride = resolveFirebaseConfig({
  isDev: true,
  env: fakeProdEnv,
  devFallback: fakeDevFallback,
});
assert.equal(resolvedDevOverride.projectId, 'minha-safra-prod-ficticio');
console.log('✓ 1. Separação de ambiente Firebase (dev vs produção) validada');

// 6. .env.example e .gitignore
const envExample = fs.readFileSync(path.resolve(process.cwd(), '.env.example'), 'utf8');
for (const key of REQUIRED_FIREBASE_ENV_KEYS) {
  assert.ok(envExample.includes(`${key}=""`), `.env.example deve documentar ${key} vazio`);
}
assert.ok(!envExample.includes('AIzaSy'), '.env.example não pode conter chaves reais');

const gitignore = fs.readFileSync(path.resolve(process.cwd(), '.gitignore'), 'utf8');
assert.ok(gitignore.includes('.env*') && gitignore.includes('!.env.example'), '.gitignore deve ignorar .env* e manter .env.example');
console.log('✓ 2. .env.example e .gitignore verificados');

// 7. Remoção de testConnection() e fallback estático em firebase.ts
const firebaseSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/services/firebase.ts'), 'utf8');
const authCtxSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/contexts/AuthContext.tsx'), 'utf8');
assert.ok(!firebaseSrc.includes('firebase-applet-config.json'), 'firebase.ts não deve importar firebase-applet-config.json diretamente');
assert.ok(firebaseSrc.includes('memoryLocalCache()'), 'memoryLocalCache() deve ser preservado');
assert.ok(!firebaseSrc.includes('testConnection'), 'testConnection não utilizada deve ser removida');
assert.ok(!authCtxSrc.includes('testConnection'), 'AuthContext não deve chamar testConnection()');
console.log('✓ 3. Limpeza técnica (testConnection e import estático removidos, memoryLocalCache preservado)');

// 8. Manifest PWA único (vite-plugin-pwa)
assert.equal(fs.existsSync(path.resolve(process.cwd(), 'public/manifest.json')), false, 'public/manifest.json duplicado deve ter sido removido');
assert.equal(fs.existsSync(path.resolve(process.cwd(), 'public/manifest.webmanifest')), false, 'public/manifest.webmanifest duplicado deve ter sido removido');
const viteConfigSrc = fs.readFileSync(path.resolve(process.cwd(), 'vite.config.ts'), 'utf8');
assert.ok(viteConfigSrc.includes("name: 'Minha Safra'") && viteConfigSrc.includes("theme_color: '#14251C'"), 'Configuração do manifest em vite.config.ts preservada');
console.log('✓ 4. Padronização do manifest PWA verificada');

// 9. Ausência de textos antigos enganosos de offline / sem cadastro em src/
const arquivosCopy = [
  'src/components/OfflineIndicator.tsx',
  'src/components/PWAInstallButton.tsx',
  'src/components/SuporteModal.tsx',
  'src/views/MaisView.tsx',
];
const frasesProibidas = [
  /Funciona sem internet/i,
  /Use na roça mesmo sem internet/i,
  /Sem cadastro ou senhas complicadas/i,
  /seus dados continuam salvos no celular/i,
  /pode usar normalmente no campo/i,
];
for (const rel of arquivosCopy) {
  const txt = fs.readFileSync(path.resolve(process.cwd(), rel), 'utf8');
  for (const regex of frasesProibidas) {
    assert.ok(!regex.test(txt), `Texto antigo proibido (${regex}) encontrado em ${rel}`);
  }
}
console.log('✓ 5. Textos de offline e acesso atualizados e consistentes');

console.log('\n✅ TODOS OS TESTES DE PREPARAÇÃO DE PRODUÇÃO PASSARAM COM SUCESSO!');
