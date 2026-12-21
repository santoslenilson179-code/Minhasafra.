import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  CATEGORIAS_GASTO_VALIDAS,
  UNIDADES_VALIDAS,
  CloudStorageService,
  converterTimestampParaISO,
  gerarIdNuvem,
  getActiveCloudUid,
  isPositiveNumber,
  isValidDateStr,
  isValidId,
  isValidTimeStr,
  limparCacheEmMemoriaNuvem,
  ordenarPorDataDesc,
  ordenarSafras,
  sanitizarIdSeguro,
  setActiveCloudUid,
  traduzirErroNuvem,
  validarPayloadGasto,
  validarPayloadProducao,
  validarPayloadSafra,
  validarPayloadVenda,
} from '../src/services/cloudStorage';
import { Gasto, Producao, Safra, Venda } from '../src/types';

console.log('--- TESTES DA CAMADA DE NUVEM POR USUÁRIO (ETAPA 3) ---');

// 1. Política segura de cache offline (sem vazamento cross-account via IndexedDB)
const firebaseSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/services/firebase.ts'), 'utf8');
const firebaseCodeOnly = firebaseSrc
  .replace(/\/\*[\s\S]*?\*\//g, '')
  .replace(/\/\/.*$/gm, '');
assert.ok(
  firebaseCodeOnly.includes('memoryLocalCache()'),
  'firebase.ts deve usar memoryLocalCache() para impedir vazamento entre contas no mesmo aparelho'
);
assert.ok(
  !firebaseCodeOnly.includes('persistentLocalCache'),
  'firebase.ts não deve ativar persistentLocalCache compartilhado entre contas'
);
console.log('✓ 1. Política memoryLocalCache() verificada em src/services/firebase.ts');

// 2. Isolamento de sessão e limpeza de cache em memória (Cliente A -> sair -> Cliente B)
setActiveCloudUid('uid-cliente-a');
assert.equal(getActiveCloudUid(), 'uid-cliente-a');
limparCacheEmMemoriaNuvem();
assert.equal(getActiveCloudUid(), null, 'limparCacheEmMemoriaNuvem deve zerar UID ativo');
setActiveCloudUid('uid-cliente-b');
assert.equal(getActiveCloudUid(), 'uid-cliente-b');
assert.notEqual(getActiveCloudUid(), 'uid-cliente-a');
limparCacheEmMemoriaNuvem();

const authCtxSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/contexts/AuthContext.tsx'), 'utf8');
assert.ok(
  authCtxSrc.includes('limparCacheEmMemoriaNuvem()'),
  'AuthContext deve limpar o cache em memória ao sair ou trocar de conta'
);
const appSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/App.tsx'), 'utf8');
assert.ok(
  appSrc.includes('key={user.uid}'),
  'AppGate deve usar key={user.uid} para desmontar todo o estado da conta anterior'
);
assert.ok(
  !/\bStorageService\b/.test(appSrc),
  'App.tsx não deve mais ler/gravar dados da safra no StorageService local'
);
assert.ok(
  fs.existsSync(path.resolve(process.cwd(), 'src/services/storage.ts')),
  'src/services/storage.ts deve continuar preservado para a migração assistida na Etapa 4'
);
console.log('✓ 2. Limpeza de memória na troca de conta e preservação de storage.ts validadas');

// 3. Sanitização e geração de IDs compatíveis com firestore.rules
const generatedId = gerarIdNuvem('safra');
assert.ok(isValidId(generatedId), `ID gerado deve ser válido: ${generatedId}`);
assert.ok(isValidId(sanitizarIdSeguro('safra antigo/com espaço!')));
assert.ok(!isValidId('id com espaço'));
assert.ok(!isValidId('id/com/barra'));
assert.ok(!isValidId(''));
console.log('✓ 3. Validação e sanitização de IDs aprovadas');

// 4. Validação de datas, horários e valores positivos
assert.equal(isValidDateStr('2026-12-20'), true);
assert.equal(isValidDateStr('20/12/2026'), false);
assert.equal(isValidTimeStr('08:30'), true);
assert.equal(isValidTimeStr(''), false);
assert.equal(isValidTimeStr('8:30'), false);
assert.equal(isPositiveNumber(12.5), true);
assert.equal(isPositiveNumber(0), false);
assert.equal(isPositiveNumber(-5), false);
assert.equal(isPositiveNumber(NaN), false);
assert.equal(isPositiveNumber(1_000_000_001), false);
console.log('✓ 4. Validadores de data, hora e números positivos aprovados');

// 5. Validadores de payload alinhados às regras do Firestore
const safraOk = validarPayloadSafra({
  nome: '  Safra Manga 2026  ',
  produtoPrincipal: '',
  dataInicio: '2026-12-20',
});
assert.equal(safraOk.nome, 'Safra Manga 2026');
assert.equal(safraOk.produtoPrincipal, 'Geral');
assert.throws(() => validarPayloadSafra({ nome: '   ', produtoPrincipal: 'Café', dataInicio: '2026-12-20' }));

const gastoOk = validarPayloadGasto({
  safraId: 'safra-1',
  categoria: 'Adubo',
  descricao: undefined,
  valor: 150.456,
  data: '2026-12-20',
  hora: '',
});
assert.equal(gastoOk.valor, 150.46);
assert.ok(CATEGORIAS_GASTO_VALIDAS.has(gastoOk.categoria));
assert.equal('hora' in gastoOk, false, 'Hora vazia deve ser omitida para cumprir isValidTimeStr nas regras');
assert.throws(() =>
  validarPayloadGasto({
    safraId: 'safra-1',
    categoria: 'Adubo',
    valor: 0,
    data: '2026-12-20',
  })
);

const vendaOk = validarPayloadVenda({
  safraId: 'safra-1',
  produto: 'Manga Palmer',
  quantidade: 100,
  unidade: 'caixa',
  precoUnitario: 35.5,
  valorTotal: 0, // recalcula automaticamente
  comprador: '  Mercado Central  ',
  data: '2026-12-20',
  hora: '14:20',
});
assert.equal(vendaOk.valorTotal, 3550);
assert.equal(vendaOk.comprador, 'Mercado Central');
assert.ok(UNIDADES_VALIDAS.has(vendaOk.unidade));
assert.throws(() =>
  validarPayloadVenda({
    safraId: 'safra-1',
    produto: '',
    quantidade: 10,
    unidade: 'kg',
    precoUnitario: 2,
    valorTotal: 20,
    data: '2026-12-20',
  })
);

const prodOk = validarPayloadProducao({
  safraId: 'safra-1',
  produto: 'Café',
  quantidade: 42,
  unidade: 'saca',
  data: '2026-12-20',
  hora: '06:00',
});
assert.equal(prodOk.produto, 'Café');
assert.equal(prodOk.quantidade, 42);
assert.throws(() =>
  validarPayloadProducao({
    safraId: 'id/invalido',
    produto: 'Café',
    quantidade: 10,
    unidade: 'saca',
    data: '2026-12-20',
  })
);
console.log('✓ 5. Validadores de Safra, Gasto, Venda e Produção alinhados às regras aprovados');

// 6. Conversão de timestamps e ordenação
const fakeTimestamp = { toDate: () => new Date('2026-12-20T12:00:00.000Z') };
assert.equal(converterTimestampParaISO(fakeTimestamp), '2026-12-20T12:00:00.000Z');
assert.equal(converterTimestampParaISO('2026-11-01T08:00:00.000Z'), '2026-11-01T08:00:00.000Z');

const ordenados = ordenarPorDataDesc([
  { data: '2026-12-10', hora: '09:00', createdAt: '1' },
  { data: '2026-12-20', hora: '08:00', createdAt: '2' },
  { data: '2026-12-20', hora: '15:00', createdAt: '3' },
]);
assert.equal(ordenados[0].hora, '15:00');
assert.equal(ordenados[1].hora, '08:00');
assert.equal(ordenados[2].data, '2026-12-10');

const safrasOrd = ordenarSafras([
  { id: '1', nome: 'Antiga', produtoPrincipal: 'Café', dataInicio: '2025-01-01', ativa: false, createdAt: '2025-01-01T00:00:00Z' },
  { id: '2', nome: 'Ativa', produtoPrincipal: 'Manga', dataInicio: '2026-01-01', ativa: true, createdAt: '2026-01-01T00:00:00Z' },
]);
assert.equal(safrasOrd[0].id, '2');
console.log('✓ 6. Conversão de timestamps e ordenação aprovadas');

// 7. Exportação de backup mantém formato v1 compatível
const sampleSafra: Safra = {
  id: 'safra-1',
  nome: 'Safra Teste',
  produtoPrincipal: 'Manga',
  dataInicio: '2026-12-20',
  ativa: true,
  createdAt: '2026-12-20T10:00:00.000Z',
};
const sampleGasto: Gasto = {
  id: 'gasto-1',
  safraId: 'safra-1',
  categoria: 'Adubo',
  valor: 200,
  data: '2026-12-20',
  createdAt: '2026-12-20T10:05:00.000Z',
};
const sampleVenda: Venda = {
  id: 'venda-1',
  safraId: 'safra-1',
  produto: 'Manga',
  quantidade: 100,
  unidade: 'kg',
  precoUnitario: 5,
  valorTotal: 500,
  data: '2026-12-20',
  createdAt: '2026-12-20T11:00:00.000Z',
};
const sampleProd: Producao = {
  id: 'prod-1',
  safraId: 'safra-1',
  produto: 'Manga',
  quantidade: 120,
  unidade: 'kg',
  data: '2026-12-20',
  createdAt: '2026-12-20T09:00:00.000Z',
};
const backupJson = CloudStorageService.exportarBackup({
  safras: [sampleSafra],
  safraAtivaId: 'safra-1',
  gastos: [sampleGasto],
  vendas: [sampleVenda],
  producoes: [sampleProd],
});
const parsed = JSON.parse(backupJson);
assert.equal(parsed.version, 1);
assert.equal(parsed.safras.length, 1);
assert.equal(parsed.gastos.length, 1);
assert.equal(parsed.vendas.length, 1);
assert.equal(parsed.producoes.length, 1);
console.log('✓ 7. Exportação JSON de backup v1 compatível aprovada');

// 8. Mensagens de erro simples em português (sem códigos técnicos)
const msgPerm = traduzirErroNuvem(new Error('permission-denied: Missing or insufficient permissions'));
const msgOff = traduzirErroNuvem(new Error('Failed to get document because the client is offline'));
assert.ok(!msgPerm.includes('permission-denied') && msgPerm.includes('autorizado'));
assert.ok(!msgOff.includes('offline') && msgOff.includes('internet'));
console.log('✓ 8. Tradução amigável de erros de nuvem aprovada');

// 9. Garantir que queries de listagem em cloudStorage.ts incluem where('uid', '==', uid)
const cloudSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/services/cloudStorage.ts'), 'utf8');
const whereMatches = cloudSrc.match(/where\('uid', '==', uid\)/g) || [];
assert.equal(whereMatches.length, 4, 'As 4 queries (safras, gastos, vendas, producoes) devem filtrar por uid');
assert.ok(cloudSrc.includes('migracaoLocalConcluida: false'), 'Etapa 3 não deve marcar migração local como concluída');
console.log('✓ 9. Filtros where(uid == uid) e flag migracaoLocalConcluida=false verificados');

// 10. Garantir invariantes anti-corrida no código (StrictMode / multi-aba / confirmação de acesso)
assert.ok(
  cloudSrc.includes('runTransaction('),
  'cloudStorage.ts deve inicializar users/{uid} e safra inicial via runTransaction para evitar colisão de createdAt'
);
assert.ok(
  cloudSrc.includes('inFlightCarregarPorUid'),
  'cloudStorage.ts deve deduplicar leituras simultâneas por UID'
);
assert.ok(
  cloudSrc.includes('sessionEpoch'),
  'cloudStorage.ts deve invalidar sessões em voo ao trocar de conta ou sair'
);
assert.ok(
  authCtxSrc.includes('accessConfirmedUid') && authCtxSrc.includes('evalSeqRef'),
  'AuthContext deve expor accessConfirmedUid e descartar avaliações antigas concorrentes'
);
assert.ok(
  appSrc.includes('acessoLiberadoConfirmado') && appSrc.includes('abrirDadosComRetentativaSegura'),
  'App.tsx deve exigir acessoLiberadoConfirmado e usar abrirDadosComRetentativaSegura'
);
console.log('✓ 10. Invariantes anti-corrida (transação, deduplicação, sessionEpoch e accessConfirmedUid) verificadas');

// 11. Testes comportamentais da nova tentativa automática segura (sem espera real)
const {
  RETRY_DELAYS_MS,
  abrirDadosComRetentativaSegura,
  classificarErroNuvem,
} = await import('../src/services/cloudLoadRetry');

assert.deepEqual(RETRY_DELAYS_MS, [450, 900, 1800]);
assert.equal(classificarErroNuvem(new Error('permission-denied: Missing or insufficient permissions')), 'permissao');
assert.equal(
  classificarErroNuvem(new Error(JSON.stringify({ error: 'Missing or insufficient permissions.' }))),
  'permissao'
);
assert.equal(classificarErroNuvem(new Error('unavailable: backend temporarily unreachable')), 'transitorio_rede');
assert.equal(classificarErroNuvem(new Error('Quota exceeded')), 'cota');
assert.equal(classificarErroNuvem(new Error('Sessão alterada ou encerrada.')), 'sessao_alterada');

const noWait = async () => true;

// 11a. Conta liberada com permission-denied transitório na 1ª abertura -> revalida 'ativo' e abre sozinha na 2ª tentativa
{
  let chamadasLeitura = 0;
  let revalidacoes = 0;
  const delaysUsados: number[] = [];
  const res = await abrirDadosComRetentativaSegura({
    executarLeitura: async () => {
      chamadasLeitura++;
      if (chamadasLeitura === 1) {
        throw new Error(JSON.stringify({ error: 'Missing or insufficient permissions.' }));
      }
      return { ok: true };
    },
    revalidarAcesso: async () => {
      revalidacoes++;
      return 'ativo';
    },
    isCancelled: () => false,
    esperarFn: async ms => {
      delaysUsados.push(ms);
      return true;
    },
  });
  assert.equal(res.status, 'ok');
  if (res.status === 'ok') {
    assert.equal(res.tentativas, 2);
  }
  assert.equal(chamadasLeitura, 2);
  assert.equal(revalidacoes, 1);
  assert.deepEqual(delaysUsados, [450]);
}

// 11b. Conta liberada com falha transitória de rede na 1ª abertura -> abre na 2ª sem erro na tela
{
  let chamadasLeitura = 0;
  const res = await abrirDadosComRetentativaSegura({
    executarLeitura: async () => {
      chamadasLeitura++;
      if (chamadasLeitura === 1) {
        throw new Error('unavailable: transient network issue');
      }
      return { safras: 1 };
    },
    revalidarAcesso: async () => 'ativo',
    isCancelled: () => false,
    esperarFn: noWait,
  });
  assert.equal(res.status, 'ok');
  assert.equal(chamadasLeitura, 2);
}

// 11c. Conta sem liberação / bloqueada -> revalida 'revogado' e PARA imediatamente (0 nova tentativa)
{
  let chamadasLeitura = 0;
  let revalidacoes = 0;
  const res = await abrirDadosComRetentativaSegura({
    executarLeitura: async () => {
      chamadasLeitura++;
      throw new Error('permission-denied: Missing or insufficient permissions.');
    },
    revalidarAcesso: async () => {
      revalidacoes++;
      return 'revogado';
    },
    isCancelled: () => false,
    esperarFn: noWait,
  });
  assert.equal(res.status, 'revogado');
  assert.equal(chamadasLeitura, 1);
  assert.equal(revalidacoes, 1);
}

// 11d. Falha persistente -> respeita limite máximo (1 inicial + 3 novas tentativas = 4) e lança erro
{
  let chamadasLeitura = 0;
  const delaysUsados: number[] = [];
  await assert.rejects(async () => {
    await abrirDadosComRetentativaSegura({
      executarLeitura: async () => {
        chamadasLeitura++;
        throw new Error('unavailable: client is offline');
      },
      revalidarAcesso: async () => 'ativo',
      isCancelled: () => false,
      esperarFn: async ms => {
        delaysUsados.push(ms);
        return true;
      },
    });
  });
  assert.equal(chamadasLeitura, 4);
  assert.deepEqual(delaysUsados, [450, 900, 1800]);
}

// 11e. Cota excedida -> ZERO nova tentativa
{
  let chamadasLeitura = 0;
  await assert.rejects(async () => {
    await abrirDadosComRetentativaSegura({
      executarLeitura: async () => {
        chamadasLeitura++;
        throw new Error('Quota exceeded for free daily read units');
      },
      revalidarAcesso: async () => 'ativo',
      isCancelled: () => false,
      esperarFn: noWait,
    });
  });
  assert.equal(chamadasLeitura, 1);
}

// 11f. Troca de conta no meio da espera -> cancela imediatamente sem misturar dados
{
  let cancelado = false;
  let chamadasLeitura = 0;
  const res = await abrirDadosComRetentativaSegura({
    executarLeitura: async () => {
      chamadasLeitura++;
      throw new Error('unavailable: network switch');
    },
    revalidarAcesso: async () => 'ativo',
    isCancelled: () => cancelado,
    esperarFn: async () => {
      cancelado = true; // Usuário saiu ou trocou para Cliente B durante a espera
      return false;
    },
  });
  assert.equal(res.status, 'cancelado');
  assert.equal(chamadasLeitura, 1);
}
console.log('✓ 11. Nova tentativa automática segura (transitório, revogado, limite, cota e cancelamento) aprovada');

console.log('\n✅ TODOS OS TESTES DA CAMADA DE NUVEM (ETAPA 3) PASSARAM COM SUCESSO!');
