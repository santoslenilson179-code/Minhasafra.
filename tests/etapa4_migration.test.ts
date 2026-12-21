import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  BATCH_CHUNK_SIZE,
  LEGACY_STORAGE_KEYS,
  MigracaoLocalContagens,
  OperacaoMigracao,
  DadosNuvemSnapshot,
  executarPlanoMigracao,
  fnv1aHashHex,
  gerarIdDeterministicoMigracao,
  lerDadosLocaisParaMigracao,
  planejarMigracaoLocal,
} from '../src/services/localMigrationCore';
import type { Gasto, Producao, Safra, Venda } from '../src/types';

console.log('--- TESTES DA ETAPA 4: MIGRAÇÃO ASSISTIDA LOCAL -> NUVEM ---');

function criarMockStorage(inicial: Record<string, string>) {
  const dados = new Map<string, string>(Object.entries(inicial));
  let escritas = 0;
  let remocoes = 0;
  return {
    getItem: (k: string) => (dados.has(k) ? dados.get(k)! : null),
    setItem: (k: string, v: string) => {
      escritas += 1;
      dados.set(k, v);
    },
    removeItem: (k: string) => {
      remocoes += 1;
      dados.delete(k);
    },
    snapshot: () => Object.fromEntries(dados.entries()),
    contadores: () => ({ escritas, remocoes }),
  };
}

function criarNuvemVazia(): DadosNuvemSnapshot {
  return {
    safras: [
      {
        id: 'safra-inicial-1',
        nome: 'Safra Principal',
        produtoPrincipal: 'Geral',
        dataInicio: '2026-12-21',
        ativa: true,
        createdAt: '2026-12-21T10:00:00.000Z',
      },
    ],
    gastos: [],
    vendas: [],
    producoes: [],
  };
}

function aplicarOpEmNuvem(nuvem: DadosNuvemSnapshot, op: OperacaoMigracao): void {
  if (op.colecao === 'safras') {
    nuvem.safras.push({
      id: op.id,
      nome: op.payload.nome,
      produtoPrincipal: op.payload.produtoPrincipal,
      dataInicio: op.payload.dataInicio,
      ativa: op.payload.ativa,
      createdAt: op.payload.originalCreatedAt || '2026-12-21T12:00:00.000Z',
    });
  } else if (op.colecao === 'gastos') {
    nuvem.gastos.push({
      id: op.id,
      safraId: op.payload.safraId,
      categoria: op.payload.categoria,
      ...(op.payload.descricao ? { descricao: op.payload.descricao } : {}),
      valor: op.payload.valor,
      data: op.payload.data,
      ...(op.payload.hora ? { hora: op.payload.hora } : {}),
      createdAt: op.payload.originalCreatedAt || '2026-12-21T12:00:00.000Z',
    });
  } else if (op.colecao === 'vendas') {
    nuvem.vendas.push({
      id: op.id,
      safraId: op.payload.safraId,
      produto: op.payload.produto,
      quantidade: op.payload.quantidade,
      unidade: op.payload.unidade,
      precoUnitario: op.payload.precoUnitario,
      valorTotal: op.payload.valorTotal,
      ...(op.payload.comprador ? { comprador: op.payload.comprador } : {}),
      data: op.payload.data,
      ...(op.payload.hora ? { hora: op.payload.hora } : {}),
      createdAt: op.payload.originalCreatedAt || '2026-12-21T12:00:00.000Z',
    });
  } else {
    nuvem.producoes.push({
      id: op.id,
      safraId: op.payload.safraId,
      produto: op.payload.produto,
      quantidade: op.payload.quantidade,
      unidade: op.payload.unidade,
      data: op.payload.data,
      ...(op.payload.hora ? { hora: op.payload.hora } : {}),
      createdAt: op.payload.originalCreatedAt || '2026-12-21T12:00:00.000Z',
    });
  }
}

// 1. Storage vazio e placeholder padrão não disparam modal
{
  const storageVazio = criarMockStorage({});
  const leituraVazia = lerDadosLocaisParaMigracao(storageVazio);
  assert.equal(leituraVazia.temDadosRelevantes, false);
  assert.equal(storageVazio.contadores().escritas, 0);
  assert.equal(storageVazio.contadores().remocoes, 0);

  const storagePlaceholder = criarMockStorage({
    [LEGACY_STORAGE_KEYS.SAFRAS]: JSON.stringify([
      {
        id: 'safra-inicial-1',
        nome: 'Safra Principal',
        produtoPrincipal: 'Geral',
        dataInicio: '2026-12-01',
        ativa: true,
        createdAt: '2026-12-01T10:00:00.000Z',
      },
    ]),
    [LEGACY_STORAGE_KEYS.GASTOS]: JSON.stringify([]),
  });
  const leituraPlaceholder = lerDadosLocaisParaMigracao(storagePlaceholder);
  assert.equal(leituraPlaceholder.somenteSafraInicialPadrao, true);
  assert.equal(leituraPlaceholder.temDadosRelevantes, false);
  assert.equal(storagePlaceholder.contadores().escritas, 0);
  assert.equal(storagePlaceholder.contadores().remocoes, 0);
}
console.log('✓ 1. Storage vazio e placeholder safra-inicial-1 não disparam modal nem sofrem escrita');

// 2. Leitura estritamente somente-leitura, ignora mock/JSON corrompido e preserva localStorage
{
  const storage = criarMockStorage({
    [LEGACY_STORAGE_KEYS.SAFRAS]: JSON.stringify([
      {
        id: 'safra-manga-2026',
        nome: 'Safra Manga 2026',
        produtoPrincipal: 'Manga Palmer',
        dataInicio: '2026-08-01',
        ativa: true,
        createdAt: '2026-08-01T09:00:00.000Z',
      },
    ]),
    [LEGACY_STORAGE_KEYS.GASTOS]: JSON.stringify([
      {
        id: 'g-real-1',
        safraId: 'safra-manga-2026',
        categoria: 'Adubo',
        descricao: 'NPK',
        valor: 450,
        data: '2026-08-10',
        createdAt: '2026-08-10T10:00:00.000Z',
      },
      {
        id: 'mock-123',
        safraId: 'safra-manga-2026',
        categoria: 'Outros',
        valor: 999,
        data: '2026-08-10',
      },
    ]),
    [LEGACY_STORAGE_KEYS.VENDAS]: '{json-quebrado',
    [LEGACY_STORAGE_KEYS.PRODUCOES]: JSON.stringify([
      {
        id: 'p-real-1',
        safraId: 'safra-manga-2026',
        produto: 'Manga Palmer',
        quantidade: 1200,
        unidade: 'kg',
        data: '2026-10-05',
        createdAt: '2026-10-05T08:00:00.000Z',
      },
    ]),
  });
  const antes = storage.snapshot();
  const leitura = lerDadosLocaisParaMigracao(storage);
  assert.equal(leitura.temDadosRelevantes, true);
  assert.deepEqual(leitura.contagensEncontradas, {
    safras: 1,
    gastos: 1,
    vendas: 0,
    producoes: 1,
  });
  assert.equal(leitura.ignoradosNaLeitura, 2, '1 mock + 1 JSON quebrado');
  assert.deepEqual(storage.snapshot(), antes, 'localStorage não pode ser alterado');
  assert.equal(storage.contadores().escritas, 0);
  assert.equal(storage.contadores().remocoes, 0);
}
console.log('✓ 2. Leitura somente-leitura preserva localStorage e filtra mocks/corrompidos');

// 3. IDs determinísticos
{
  const h1 = fnv1aHashHex('teste-deterministico');
  const h2 = fnv1aHashHex('teste-deterministico');
  assert.equal(h1, h2);
  assert.equal(
    gerarIdDeterministicoMigracao('gasto', 'gasto id com espaço!', { valor: 10, data: '2026-08-01' }),
    gerarIdDeterministicoMigracao('gasto', 'gasto id com espaço!', { data: '2026-08-01', valor: 10 }),
    'Hash deve ser independente da ordem das chaves'
  );
  assert.equal(
    gerarIdDeterministicoMigracao('gasto', 'meu-id_valido-1', { valor: 10 }),
    'meu-id_valido-1',
    'ID válido original deve ser preservado para evitar duplicação com backups JSON'
  );
}
console.log('✓ 3. Geração determinística de IDs validada');

// 4. Primeira importação + segunda importação (0 duplicatas) + conflito preservando nuvem
(async () => {
  const storage = criarMockStorage({
    [LEGACY_STORAGE_KEYS.SAFRAS]: JSON.stringify([
      {
        id: 'safra-uva-1',
        nome: 'Safra Uva',
        produtoPrincipal: 'Uva',
        dataInicio: '2026-09-01',
        ativa: true,
        createdAt: '2026-09-01T08:00:00.000Z',
      },
    ]),
    [LEGACY_STORAGE_KEYS.GASTOS]: JSON.stringify([
      {
        id: 'g-1',
        safraId: 'safra-uva-1',
        categoria: 'Energia',
        descricao: 'Bomba d’água',
        valor: 280,
        data: '2026-09-05',
        createdAt: '2026-09-05T10:00:00.000Z',
      },
      {
        id: 'g-conflito',
        safraId: 'safra-uva-1',
        categoria: 'Adubo',
        descricao: 'Versão local antiga',
        valor: 100,
        data: '2026-09-06',
        createdAt: '2026-09-06T10:00:00.000Z',
      },
    ]),
    [LEGACY_STORAGE_KEYS.VENDAS]: JSON.stringify([
      {
        id: 'v-1',
        safraId: 'safra-uva-1',
        produto: 'Uva',
        quantidade: 50,
        unidade: 'caixa',
        precoUnitario: 60,
        valorTotal: 3000,
        comprador: 'Feira',
        data: '2026-09-20',
        createdAt: '2026-09-20T11:00:00.000Z',
      },
    ]),
    [LEGACY_STORAGE_KEYS.PRODUCOES]: JSON.stringify([
      {
        id: 'p-1',
        safraId: 'safra-uva-1',
        produto: 'Uva',
        quantidade: 60,
        unidade: 'caixa',
        data: '2026-09-19',
        createdAt: '2026-09-19T07:00:00.000Z',
      },
    ]),
  });

  const snapshotLocalAntes = storage.snapshot();
  const nuvem: DadosNuvemSnapshot = criarNuvemVazia();
  const docConflitoNuvem: Gasto = {
    id: 'g-conflito',
    safraId: 'safra-inicial-1',
    categoria: 'Adubo',
    descricao: 'Versão editada na nuvem',
    valor: 999,
    data: '2026-09-06',
    createdAt: '2026-09-10T10:00:00.000Z',
  };
  nuvem.gastos.push(docConflitoNuvem);

  const leitura = lerDadosLocaisParaMigracao(storage);
  const plano1 = planejarMigracaoLocal(leitura, nuvem, 'uid-a');
  assert.equal(plano1.operacoes[0].colecao, 'safras', 'Safras devem ser gravadas primeiro');
  assert.equal(
    plano1.operacoes[0].payload.ativa,
    false,
    'Nova safra migrada não deve sequestrar a safra ativa da nuvem'
  );
  assert.equal(plano1.resumo.safrasNovas, 1);
  assert.equal(plano1.resumo.gastosNovos, 1);
  assert.equal(plano1.resumo.vendasNovas, 1);
  assert.equal(plano1.resumo.producoesNovas, 1);
  assert.equal(plano1.resumo.conflitos, 1);

  let contagensGravadas: MigracaoLocalContagens | null = null;
  const res1 = await executarPlanoMigracao(plano1, {
    commitChunk: async chunk => {
      for (const op of chunk) aplicarOpEmNuvem(nuvem, op);
    },
    marcarConcluida: async c => {
      contagensGravadas = c;
    },
  });

  assert.equal(res1.sucesso, true);
  assert.deepEqual(res1.enviados, { safras: 1, gastos: 1, vendas: 1, producoes: 1 });
  assert.equal(res1.conflitos, 1);
  assert.deepEqual(contagensGravadas, {
    safras: 1,
    gastos: 1,
    vendas: 1,
    producoes: 1,
    conflitos: 1,
    ignorados: 0,
  });
  const docApos = nuvem.gastos.find(g => g.id === 'g-conflito');
  assert.equal(docApos?.descricao, 'Versão editada na nuvem', 'Conflito deve preservar registro da nuvem');
  assert.equal(docApos?.valor, 999);

  // Segunda execução: 0 duplicatas e 0 gravações
  const plano2 = planejarMigracaoLocal(leitura, nuvem, 'uid-a');
  assert.equal(plano2.operacoes.length, 0, 'Segunda importação não deve gravar nada');
  assert.equal(plano2.resumo.jaExistentes, 4, '4 registros já presentes e idênticos');
  assert.equal(plano2.resumo.conflitos, 1);
  assert.deepEqual(storage.snapshot(), snapshotLocalAntes, 'localStorage segue intacto');
  console.log('✓ 4. Primeira importação aditiva, conflito preservado na nuvem e reimportação sem duplicar');

  // 5. Lotes <= 400 + falha parcial no lote 2 + retentativa sem duplicar
  const gastosGrandes = Array.from({ length: 450 }, (_, idx) => ({
    id: `g-lote-${idx}`,
    safraId: 'safra-lote',
    categoria: 'Outros',
    valor: idx + 1,
    data: '2026-10-01',
    createdAt: '2026-10-01T10:00:00.000Z',
  }));
  const storageGrande = criarMockStorage({
    [LEGACY_STORAGE_KEYS.SAFRAS]: JSON.stringify([
      {
        id: 'safra-lote',
        nome: 'Safra Grande',
        produtoPrincipal: 'Café',
        dataInicio: '2026-10-01',
        ativa: true,
        createdAt: '2026-10-01T08:00:00.000Z',
      },
    ]),
    [LEGACY_STORAGE_KEYS.GASTOS]: JSON.stringify(gastosGrandes),
  });
  const nuvemGrande = criarNuvemVazia();
  const leituraGrande = lerDadosLocaisParaMigracao(storageGrande);
  const planoGrande1 = planejarMigracaoLocal(leituraGrande, nuvemGrande, 'uid-b');
  assert.equal(planoGrande1.chunks.length, 2, '451 ops -> 2 lotes (400 + 51)');
  assert.equal(planoGrande1.chunks[0].length, BATCH_CHUNK_SIZE);
  assert.equal(planoGrande1.chunks[1].length, 51);
  assert.equal(planoGrande1.chunks[0][0].colecao, 'safras');

  let marcouConcluidaParcial = false;
  const resFalha = await executarPlanoMigracao(planoGrande1, {
    commitChunk: async (chunk, idx) => {
      if (idx === 1) throw new Error('unavailable');
      for (const op of chunk) aplicarOpEmNuvem(nuvemGrande, op);
    },
    marcarConcluida: async () => {
      marcouConcluidaParcial = true;
    },
  });

  assert.equal(resFalha.sucesso, false);
  assert.equal(resFalha.falhaParcial, true);
  assert.equal(resFalha.loteFalhou, 2);
  assert.equal(marcouConcluidaParcial, false, 'Falha parcial NUNCA pode marcar migracaoLocalConcluida');
  assert.equal(nuvemGrande.gastos.length, 399, '1 safra + 399 gastos foram enviados no lote 1');

  // Retentativa re-lendo estado mais recente da nuvem
  const planoGrandeRetry = planejarMigracaoLocal(leituraGrande, nuvemGrande, 'uid-b');
  assert.equal(planoGrandeRetry.operacoes.length, 51, 'Retentativa deve enviar apenas os 51 restantes');
  assert.equal(planoGrandeRetry.resumo.jaExistentes, 400);

  let marcouConcluidaRetry = false;
  const resRetry = await executarPlanoMigracao(planoGrandeRetry, {
    commitChunk: async chunk => {
      for (const op of chunk) aplicarOpEmNuvem(nuvemGrande, op);
    },
    marcarConcluida: async () => {
      marcouConcluidaRetry = true;
    },
  });

  assert.equal(resRetry.sucesso, true);
  assert.equal(marcouConcluidaRetry, true);
  assert.equal(nuvemGrande.gastos.length, 450, 'Total exato sem duplicar nenhum registro');
  assert.equal(new Set(nuvemGrande.gastos.map(g => g.id)).size, 450);
  console.log('✓ 5. Lotes <= 400, falha parcial segura e retentativa sem duplicar validados');

  // 6. Cancelamento ao trocar de conta / sair durante envio
  const planoTroca = planejarMigracaoLocal(leitura, criarNuvemVazia(), 'uid-a');
  let sessaoAtiva = true;
  let marcouAposTroca = false;
  const resCancelado = await executarPlanoMigracao(planoTroca, {
    isSessaoValida: () => sessaoAtiva,
    commitChunk: async () => {
      sessaoAtiva = false;
    },
    marcarConcluida: async () => {
      marcouAposTroca = true;
    },
  });
  assert.equal(resCancelado.sucesso, false);
  assert.equal(resCancelado.cancelado, true);
  assert.equal(marcouAposTroca, false, 'Troca de conta cancela finalização da migração');
  console.log('✓ 6. Cancelamento automático em troca de conta validado');

  // 7. Garantias estáticas no código (sem migração silenciosa e sem apagar localStorage)
  const appSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/App.tsx'), 'utf8');
  const modalSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/components/MigracaoLocalModal.tsx'), 'utf8');
  const migSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/services/localMigration.ts'), 'utf8');
  const coreSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/services/localMigrationCore.ts'), 'utf8');

  const stripComments = (src: string) =>
    src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
  const migCode = stripComments(migSrc);
  const coreCode = stripComments(coreSrc);

  assert.ok(appSrc.includes('<AppContent\n      key={user.uid}'), 'AppContent deve remontar por UID ao trocar de conta');
  assert.ok(appSrc.includes('!dados.migracaoLocalConcluida') && appSrc.includes('locais.temDadosRelevantes'), 'Modal só abre com dados pendentes');
  assert.ok(modalSrc.includes('Importar para minha conta') && modalSrc.includes('Agora não'), 'Botões obrigatórios presentes');
  assert.ok(modalSrc.includes('emailExibicao'), 'Modal deve exibir o e-mail da conta de destino');
  assert.ok(!/\bStorageService\b/.test(coreCode), 'Core de migração nunca deve chamar StorageService (evita mutação no localStorage)');
  assert.ok(!migCode.includes('removeItem') && !migCode.includes('setItem'), 'Serviço de migração nunca deve alterar/apagar localStorage');
  assert.ok(!coreCode.includes('.removeItem(') && !coreCode.includes('.setItem('), 'Core de migração nunca deve alterar/apagar localStorage');
  assert.ok(!/\bStorageService\b/.test(migCode), 'Adaptador de migração nunca deve chamar StorageService');

  // Garante que variáveis de tipo usadas acima estejam cobertas sem warning
  const _checkTypes: [Safra | null, Venda | null, Producao | null] = [null, null, null];
  assert.ok(_checkTypes.length === 3);

  console.log('✓ 7. Garantias estáticas (sem migração silenciosa, botões claros e localStorage intacto) validadas');
  console.log('\n✅ TODOS OS TESTES DA ETAPA 4 PASSARAM COM SUCESSO!');
})().catch(err => {
  console.error('❌ FALHA NOS TESTES DA ETAPA 4:', err);
  process.exit(1);
});
