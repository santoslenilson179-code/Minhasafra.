import assert from 'node:assert/strict';
import {
  construirUrlWhatsappSuporte,
  isEmailValido,
  limparCacheNuvemAoSair,
  normalizarEmail,
} from '../src/services/accessService';
import { isFalhaPopupGoogle, traduzirErroAuth } from '../src/utils/authMessages';

console.log('--- TESTES DA ETAPA 2: AUTENTICAÇÃO, MENSAGENS E CACHE DE SAÍDA ---');

// 1. Normalização e validação de e-mail
assert.equal(normalizarEmail('  SantosLenilson179@GMAIL.com  '), 'santoslenilson179@gmail.com');
assert.equal(isEmailValido('produtor@gmail.com'), true);
assert.equal(isEmailValido('sem-arroba.com'), false);
assert.equal(isEmailValido(''), false);
console.log('✓ 1. Normalização e validação de e-mail funcionando');

// 2. Mensagens de erro em português sem códigos técnicos
const codigosAuth = [
  'auth/invalid-email',
  'auth/user-not-found',
  'auth/invalid-credential',
  'auth/wrong-password',
  'auth/email-already-in-use',
  'auth/weak-password',
  'auth/too-many-requests',
  'auth/network-request-failed',
  'auth/popup-blocked',
  'auth/popup-closed-by-user',
  'auth/operation-not-allowed',
  'auth/operation-not-supported-in-this-browser',
];

for (const code of codigosAuth) {
  const msg = traduzirErroAuth({ code });
  assert.ok(msg.length > 15, `Mensagem deve ser clara para ${code}`);
  assert.ok(!msg.includes('auth/'), `Mensagem não pode expor código técnico (${code})`);
}
assert.equal(isFalhaPopupGoogle({ code: 'auth/popup-blocked' }), true);
assert.equal(isFalhaPopupGoogle({ code: 'auth/popup-closed-by-user' }), true);
assert.equal(isFalhaPopupGoogle({ code: 'auth/wrong-password' }), false);
console.log('✓ 2. Tradução amigável de erros e detecção de falha de popup validadas');

// 3. Link de suporte no WhatsApp
const waUrl = construirUrlWhatsappSuporte('produtor@gmail.com');
assert.ok(waUrl.startsWith('https://wa.me/5577981539584?text='));
assert.ok(decodeURIComponent(waUrl).includes('produtor@gmail.com'));
console.log('✓ 3. Link público do WhatsApp de suporte (77981539584) validado');

// 4. Preservação integral dos dados locais ao limpar cache da nuvem no Sair
const mockLocal = new Map<string, string>([
  ['minha_safra_safras_v1', '[{"id":"safra-1"}]'],
  ['minha_safra_ativa_id_v1', 'safra-1'],
  ['minha_safra_gastos_v1', '[{"id":"g-1","valor":100}]'],
  ['minha_safra_vendas_v1', '[]'],
  ['minha_safra_producoes_v1', '[]'],
  ['minha_safra_onboarding_v1', 'true'],
  ['minha_safra_cloud_sync_v1', 'temp-cache'],
  ['minha_safra_session_meta', 'temp-session'],
]);

let sessionCleared = false;
(globalThis as unknown as { localStorage: Storage; sessionStorage: Storage }).localStorage = {
  get length() {
    return mockLocal.size;
  },
  key(index: number) {
    return Array.from(mockLocal.keys())[index] ?? null;
  },
  getItem(key: string) {
    return mockLocal.get(key) ?? null;
  },
  setItem(key: string, value: string) {
    mockLocal.set(key, value);
  },
  removeItem(key: string) {
    mockLocal.delete(key);
  },
  clear() {
    mockLocal.clear();
  },
};

(globalThis as unknown as { sessionStorage: Storage }).sessionStorage = {
  length: 0,
  key: () => null,
  getItem: () => null,
  setItem: () => {},
  removeItem: () => {},
  clear() {
    sessionCleared = true;
  },
};

limparCacheNuvemAoSair();

assert.equal(sessionCleared, true, 'sessionStorage deve ser limpo ao sair');
assert.equal(mockLocal.has('minha_safra_cloud_sync_v1'), false, 'Cache temporário da nuvem deve ser limpo');
assert.equal(mockLocal.has('minha_safra_session_meta'), false, 'Cache de sessão deve ser limpo');
assert.equal(mockLocal.get('minha_safra_gastos_v1'), '[{"id":"g-1","valor":100}]', 'Dados locais da safra NÃO podem ser apagados ao sair');
assert.equal(mockLocal.get('minha_safra_safras_v1'), '[{"id":"safra-1"}]', 'Safras locais NÃO podem ser apagadas ao sair');
console.log('✓ 4. Sair limpa cache de sessão sem apagar dados locais do produtor');

console.log('\n✅ TODOS OS TESTES DA ETAPA 2 PASSARAM COM SUCESSO!');
