import type { CategoriaGasto, Gasto, Producao, Safra, UnidadeMedida, Venda } from '../types';

export const LEGACY_STORAGE_KEYS = {
  SAFRAS: 'minha_safra_safras_v1',
  SAFRA_ATIVA: 'minha_safra_ativa_id_v1',
  GASTOS: 'minha_safra_gastos_v1',
  VENDAS: 'minha_safra_vendas_v1',
  PRODUCOES: 'minha_safra_producoes_v1',
  ONBOARDING: 'minha_safra_onboarding_v1',
} as const;

export const BATCH_CHUNK_SIZE = 400;
export const SAFRA_INICIAL_ID = 'safra-inicial-1';
const MAX_MONETARY_OR_QTY = 1_000_000_000;
const MAX_CONTAGEM_RULE = 100_000;
const ID_PATTERN = /^[a-zA-Z0-9_-]{1,128}$/;
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const TIME_PATTERN = /^\d{2}:\d{2}$/;

const CATEGORIAS_GASTO_VALIDAS: ReadonlySet<string> = new Set<CategoriaGasto>([
  'Funcionários / Diárias',
  'Adubo',
  'Defensivos',
  'Combustível',
  'Irrigação',
  'Energia',
  'Transporte',
  'Embalagens',
  'Manutenção',
  'Máquinas',
  'Outros',
]);

const UNIDADES_VALIDAS: ReadonlySet<string> = new Set<UnidadeMedida>([
  'kg',
  'caixa',
  'saca',
  'tonelada',
  'unidade',
]);

export interface MigracaoLocalContagens {
  safras: number;
  gastos: number;
  vendas: number;
  producoes: number;
  conflitos: number;
  ignorados: number;
}

export interface DadosLocaisLeitura {
  safras: unknown[];
  safraAtivaId: string | null;
  gastos: unknown[];
  vendas: unknown[];
  producoes: unknown[];
  contagensEncontradas: {
    safras: number;
    gastos: number;
    vendas: number;
    producoes: number;
  };
  ignoradosNaLeitura: number;
  chavesEncontradas: string[];
  somenteSafraInicialPadrao: boolean;
  temDadosRelevantes: boolean;
}

export interface DadosNuvemSnapshot {
  safras: Safra[];
  gastos: Gasto[];
  vendas: Venda[];
  producoes: Producao[];
}

export type OperacaoMigracao =
  | {
      colecao: 'safras';
      id: string;
      payload: {
        id: string;
        uid: string;
        nome: string;
        produtoPrincipal: string;
        dataInicio: string;
        ativa: boolean;
        originalCreatedAt?: string;
      };
    }
  | {
      colecao: 'gastos';
      id: string;
      payload: {
        id: string;
        uid: string;
        safraId: string;
        categoria: CategoriaGasto;
        descricao?: string;
        valor: number;
        data: string;
        hora?: string;
        originalCreatedAt?: string;
      };
    }
  | {
      colecao: 'vendas';
      id: string;
      payload: {
        id: string;
        uid: string;
        safraId: string;
        produto: string;
        quantidade: number;
        unidade: UnidadeMedida;
        precoUnitario: number;
        valorTotal: number;
        comprador?: string;
        data: string;
        hora?: string;
        originalCreatedAt?: string;
      };
    }
  | {
      colecao: 'producoes';
      id: string;
      payload: {
        id: string;
        uid: string;
        safraId: string;
        produto: string;
        quantidade: number;
        unidade: UnidadeMedida;
        data: string;
        hora?: string;
        originalCreatedAt?: string;
      };
    };

export interface PlanoMigracaoLocal {
  uid: string;
  operacoes: OperacaoMigracao[];
  chunks: OperacaoMigracao[][];
  contagensParaGravar: MigracaoLocalContagens;
  resumo: {
    safrasNovas: number;
    gastosNovos: number;
    vendasNovas: number;
    producoesNovas: number;
    jaExistentes: number;
    conflitos: number;
    ignorados: number;
    totalOperacoes: number;
    totalChunks: number;
    nuvemJaTinhaDados: boolean;
  };
}

export interface ProgressoMigracao {
  etapa: 'enviando' | 'finalizando';
  loteAtual: number;
  totalLotes: number;
  enviados: number;
  totalOperacoes: number;
}

export interface ResultadoMigracaoLocal {
  sucesso: boolean;
  cancelado?: boolean;
  falhaParcial: boolean;
  enviados: {
    safras: number;
    gastos: number;
    vendas: number;
    producoes: number;
  };
  jaExistentes: number;
  conflitos: number;
  ignorados: number;
  totalLotes: number;
  loteFalhou?: number;
  erroBruto?: unknown;
}

function clampContagem(n: number): number {
  if (!Number.isFinite(n) || n < 0) return 0;
  return Math.min(Math.floor(n), MAX_CONTAGEM_RULE);
}

function isPositiveAmount(n: unknown): n is number {
  return typeof n === 'number' && Number.isFinite(n) && n > 0 && n <= MAX_MONETARY_OR_QTY;
}

function isValidDateStr(d: unknown): d is string {
  return typeof d === 'string' && DATE_PATTERN.test(d);
}

function isValidTimeStr(t: unknown): t is string {
  return typeof t === 'string' && TIME_PATTERN.test(t);
}

function isMockRecord(item: unknown): boolean {
  if (!item || typeof item !== 'object') return true;
  const rec = item as { id?: unknown; isDemo?: unknown; isMock?: unknown };
  if (rec.isDemo === true || rec.isMock === true) return true;
  const id = typeof rec.id === 'string' ? rec.id : '';
  return (
    id.startsWith('mock-') ||
    id.startsWith('demo-') ||
    id.startsWith('seed-') ||
    id.startsWith('sample-') ||
    id.startsWith('teste-') ||
    id.startsWith('exemplo-') ||
    /^gasto-\d+$/.test(id) ||
    /^venda-\d+$/.test(id) ||
    /^prod-\d+$/.test(id) ||
    /^\d+$/.test(id)
  );
}

function isUntouchedDefaultSafra(item: unknown): boolean {
  if (!item || typeof item !== 'object') return false;
  const s = item as Record<string, unknown>;
  return (
    s.id === SAFRA_INICIAL_ID &&
    String(s.nome || '').trim() === 'Safra Principal' &&
    String(s.produtoPrincipal || '').trim() === 'Geral'
  );
}

function parseArrayFromStorage(
  storage: Pick<Storage, 'getItem'>,
  key: string,
  chavesEncontradas: string[]
): { itens: unknown[]; ignorados: number } {
  let raw: string | null = null;
  try {
    raw = storage.getItem(key);
  } catch {
    return { itens: [], ignorados: 0 };
  }
  if (!raw) return { itens: [], ignorados: 0 };
  chavesEncontradas.push(key);

  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      return { itens: [], ignorados: 1 };
    }
    const itens: unknown[] = [];
    let ignorados = 0;
    for (const item of parsed) {
      if (isMockRecord(item)) {
        ignorados += 1;
      } else {
        itens.push(item);
      }
    }
    return { itens, ignorados };
  } catch {
    return { itens: [], ignorados: 1 };
  }
}

/**
 * Leitura ESTRITAMENTE somente-leitura do localStorage legado.
 * Nunca chama setItem/removeItem e nunca aciona StorageService.get*().
 */
export function lerDadosLocaisParaMigracao(
  storageOverride?: Pick<Storage, 'getItem'> | null
): DadosLocaisLeitura {
  const storage =
    storageOverride !== undefined
      ? storageOverride
      : typeof window !== 'undefined' && typeof window.localStorage !== 'undefined'
        ? window.localStorage
        : null;

  if (!storage) {
    return {
      safras: [],
      safraAtivaId: null,
      gastos: [],
      vendas: [],
      producoes: [],
      contagensEncontradas: { safras: 0, gastos: 0, vendas: 0, producoes: 0 },
      ignoradosNaLeitura: 0,
      chavesEncontradas: [],
      somenteSafraInicialPadrao: false,
      temDadosRelevantes: false,
    };
  }

  const chavesEncontradas: string[] = [];
  const safrasRes = parseArrayFromStorage(storage, LEGACY_STORAGE_KEYS.SAFRAS, chavesEncontradas);
  const gastosRes = parseArrayFromStorage(storage, LEGACY_STORAGE_KEYS.GASTOS, chavesEncontradas);
  const vendasRes = parseArrayFromStorage(storage, LEGACY_STORAGE_KEYS.VENDAS, chavesEncontradas);
  const producoesRes = parseArrayFromStorage(
    storage,
    LEGACY_STORAGE_KEYS.PRODUCOES,
    chavesEncontradas
  );

  let safraAtivaId: string | null = null;
  try {
    const rawAtiva = storage.getItem(LEGACY_STORAGE_KEYS.SAFRA_ATIVA);
    if (rawAtiva) {
      chavesEncontradas.push(LEGACY_STORAGE_KEYS.SAFRA_ATIVA);
      safraAtivaId = rawAtiva.trim() || null;
    }
  } catch {
    safraAtivaId = null;
  }

  const semLancamentos =
    gastosRes.itens.length === 0 &&
    vendasRes.itens.length === 0 &&
    producoesRes.itens.length === 0;

  const somenteSafraInicialPadrao =
    semLancamentos &&
    safrasRes.itens.length === 1 &&
    isUntouchedDefaultSafra(safrasRes.itens[0]);

  const temDadosRelevantes =
    gastosRes.itens.length > 0 ||
    vendasRes.itens.length > 0 ||
    producoesRes.itens.length > 0 ||
    (safrasRes.itens.length > 0 && !somenteSafraInicialPadrao);

  return {
    safras: safrasRes.itens,
    safraAtivaId,
    gastos: gastosRes.itens,
    vendas: vendasRes.itens,
    producoes: producoesRes.itens,
    contagensEncontradas: {
      safras: safrasRes.itens.length,
      gastos: gastosRes.itens.length,
      vendas: vendasRes.itens.length,
      producoes: producoesRes.itens.length,
    },
    ignoradosNaLeitura:
      safrasRes.ignorados +
      gastosRes.ignorados +
      vendasRes.ignorados +
      producoesRes.ignorados,
    chavesEncontradas,
    somenteSafraInicialPadrao,
    temDadosRelevantes,
  };
}

/**
 * Hash FNV-1a determinístico (duplo 32-bit -> 16 chars hex).
 * Nunca usa Math.random() nem Date.now().
 */
export function fnv1aHashHex(input: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x050c5d1f;
  for (let i = 0; i < input.length; i++) {
    const c = input.charCodeAt(i);
    h1 ^= c;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= c ^ (i & 0xff);
    h2 = Math.imul(h2, 0x01000193);
  }
  return (h1 >>> 0).toString(16).padStart(8, '0') + (h2 >>> 0).toString(16).padStart(8, '0');
}

export function gerarIdDeterministicoMigracao(
  tipo: 'safra' | 'gasto' | 'venda' | 'producao',
  rawId: unknown,
  camposNormalizados: Record<string, unknown>
): string {
  if (typeof rawId === 'string') {
    const trimmed = rawId.trim();
    if (ID_PATTERN.test(trimmed)) {
      return trimmed;
    }
  }
  const sortedKeys = Object.keys(camposNormalizados).sort();
  const canonical = sortedKeys
    .map(k => `${k}:${String(camposNormalizados[k] ?? '')}`)
    .join('|');
  return `leg-${tipo}-${fnv1aHashHex(`${tipo}|${canonical}`)}`;
}

function normalizarOriginalCreatedAt(val: unknown): string | undefined {
  if (typeof val === 'string' && val.trim().length > 0 && val.trim().length <= 40) {
    return val.trim();
  }
  return undefined;
}

function dataFallbackDeCreatedAt(val: unknown): string {
  if (typeof val === 'string' && /^\d{4}-\d{2}-\d{2}/.test(val.trim())) {
    return val.trim().slice(0, 10);
  }
  return '2026-01-01';
}

function safrasSemanticamenteIguais(
  a: { nome: string; produtoPrincipal: string; dataInicio: string },
  b: { nome: string; produtoPrincipal: string; dataInicio: string }
): boolean {
  return (
    a.nome.trim() === b.nome.trim() &&
    a.produtoPrincipal.trim() === b.produtoPrincipal.trim() &&
    a.dataInicio.trim() === b.dataInicio.trim()
  );
}

function gastosSemanticamenteIguais(
  a: { safraId: string; categoria: string; descricao?: string; valor: number; data: string; hora?: string },
  b: { safraId: string; categoria: string; descricao?: string; valor: number; data: string; hora?: string }
): boolean {
  return (
    a.safraId === b.safraId &&
    a.categoria === b.categoria &&
    (a.descricao || '').trim() === (b.descricao || '').trim() &&
    Math.abs(a.valor - b.valor) < 0.005 &&
    a.data === b.data &&
    (a.hora || '') === (b.hora || '')
  );
}

function vendasSemanticamenteIguais(
  a: {
    safraId: string;
    produto: string;
    quantidade: number;
    unidade: string;
    precoUnitario: number;
    valorTotal: number;
    comprador?: string;
    data: string;
    hora?: string;
  },
  b: {
    safraId: string;
    produto: string;
    quantidade: number;
    unidade: string;
    precoUnitario: number;
    valorTotal: number;
    comprador?: string;
    data: string;
    hora?: string;
  }
): boolean {
  return (
    a.safraId === b.safraId &&
    a.produto.trim() === b.produto.trim() &&
    Math.abs(a.quantidade - b.quantidade) < 0.0001 &&
    a.unidade === b.unidade &&
    Math.abs(a.precoUnitario - b.precoUnitario) < 0.005 &&
    Math.abs(a.valorTotal - b.valorTotal) < 0.005 &&
    (a.comprador || '').trim() === (b.comprador || '').trim() &&
    a.data === b.data &&
    (a.hora || '') === (b.hora || '')
  );
}

function producoesSemanticamenteIguais(
  a: { safraId: string; produto: string; quantidade: number; unidade: string; data: string; hora?: string },
  b: { safraId: string; produto: string; quantidade: number; unidade: string; data: string; hora?: string }
): boolean {
  return (
    a.safraId === b.safraId &&
    a.produto.trim() === b.produto.trim() &&
    Math.abs(a.quantidade - b.quantidade) < 0.0001 &&
    a.unidade === b.unidade &&
    a.data === b.data &&
    (a.hora || '') === (b.hora || '')
  );
}

export function planejarMigracaoLocal(
  dadosLocais: DadosLocaisLeitura,
  dadosNuvem: DadosNuvemSnapshot,
  uid: string
): PlanoMigracaoLocal {
  const operacoesSafras: OperacaoMigracao[] = [];
  const operacoesGastos: OperacaoMigracao[] = [];
  const operacoesVendas: OperacaoMigracao[] = [];
  const operacoesProducoes: OperacaoMigracao[] = [];

  const safrasNuvemMap = new Map(dadosNuvem.safras.map(s => [s.id, s]));
  const gastosNuvemMap = new Map(dadosNuvem.gastos.map(g => [g.id, g]));
  const vendasNuvemMap = new Map(dadosNuvem.vendas.map(v => [v.id, v]));
  const producoesNuvemMap = new Map(dadosNuvem.producoes.map(p => [p.id, p]));

  const safraIdMap = new Map<string, string>();
  const safrasDestinoValidas = new Set<string>(dadosNuvem.safras.map(s => s.id));
  const idsSafrasVistos = new Set<string>();
  const idsGastosVistos = new Set<string>();
  const idsVendasVistos = new Set<string>();
  const idsProducoesVistos = new Set<string>();

  const nuvemJaTinhaDados =
    dadosNuvem.gastos.length > 0 ||
    dadosNuvem.vendas.length > 0 ||
    dadosNuvem.producoes.length > 0 ||
    dadosNuvem.safras.some(s => !isUntouchedDefaultSafra(s));

  let jaExistentes = 0;
  let conflitos = 0;
  let ignorados = dadosLocais.ignoradosNaLeitura;
  let jaDefiniuAtivaNova = dadosNuvem.safras.length > 0;

  // 1) SAFRAS (sempre primeiro, pois gastos/vendas/producoes dependem de safraExists nas regras)
  for (const rawItem of dadosLocais.safras) {
    if (!rawItem || typeof rawItem !== 'object') {
      ignorados += 1;
      continue;
    }
    const raw = rawItem as Record<string, unknown>;
    const nome = String(raw.nome || '').trim().slice(0, 100);
    if (!nome) {
      ignorados += 1;
      continue;
    }
    const produtoPrincipal = String(raw.produtoPrincipal || '').trim().slice(0, 80) || 'Geral';
    const dataInicio = isValidDateStr(raw.dataInicio)
      ? raw.dataInicio
      : dataFallbackDeCreatedAt(raw.createdAt);
    const originalCreatedAt = normalizarOriginalCreatedAt(raw.createdAt);

    const newId = gerarIdDeterministicoMigracao('safra', raw.id, {
      nome,
      produtoPrincipal,
      dataInicio,
      originalCreatedAt: originalCreatedAt || '',
    });

    if (typeof raw.id === 'string' && raw.id.trim().length > 0) {
      safraIdMap.set(raw.id.trim(), newId);
    }

    if (idsSafrasVistos.has(newId)) {
      jaExistentes += 1;
      continue;
    }
    idsSafrasVistos.add(newId);

    const existente = safrasNuvemMap.get(newId);
    if (existente) {
      safrasDestinoValidas.add(newId);
      // Preserva sempre a versão da nuvem em caso de conflito de ID
      if (safrasSemanticamenteIguais({ nome, produtoPrincipal, dataInicio }, existente)) {
        jaExistentes += 1;
      } else if (newId === SAFRA_INICIAL_ID && isUntouchedDefaultSafra(raw)) {
        // Placeholder padrão local não é conflito real com a safra inicial da nuvem
        jaExistentes += 1;
      } else {
        conflitos += 1;
      }
      continue;
    }

    const querAtiva =
      !jaDefiniuAtivaNova &&
      (raw.id === dadosLocais.safraAtivaId || Boolean(raw.ativa));
    if (querAtiva) {
      jaDefiniuAtivaNova = true;
    }

    operacoesSafras.push({
      colecao: 'safras',
      id: newId,
      payload: {
        id: newId,
        uid,
        nome,
        produtoPrincipal,
        dataInicio,
        ativa: querAtiva,
        ...(originalCreatedAt ? { originalCreatedAt } : {}),
      },
    });
    safrasDestinoValidas.add(newId);
  }

  const safraFallbackId =
    Array.from(safraIdMap.values()).find(id => safrasDestinoValidas.has(id)) ||
    dadosNuvem.safras[0]?.id ||
    null;

  const resolverSafraDestino = (rawSafraId: unknown): string | null => {
    const key = typeof rawSafraId === 'string' ? rawSafraId.trim() : '';
    const mapped = key ? safraIdMap.get(key) : undefined;
    if (mapped && safrasDestinoValidas.has(mapped)) return mapped;
    if (key && safrasDestinoValidas.has(key)) return key;
    return safraFallbackId;
  };

  // 2) GASTOS
  for (const rawItem of dadosLocais.gastos) {
    if (!rawItem || typeof rawItem !== 'object') {
      ignorados += 1;
      continue;
    }
    const raw = rawItem as Record<string, unknown>;
    const safraId = resolverSafraDestino(raw.safraId);
    const valor = Math.round(Number(raw.valor) * 100) / 100;
    if (!safraId || !isPositiveAmount(valor)) {
      ignorados += 1;
      continue;
    }
    const catStr = String(raw.categoria || '');
    const categoria: CategoriaGasto = CATEGORIAS_GASTO_VALIDAS.has(catStr)
      ? (catStr as CategoriaGasto)
      : 'Outros';
    const descricao = String(raw.descricao || '').trim().slice(0, 200);
    const data = isValidDateStr(raw.data)
      ? raw.data
      : dataFallbackDeCreatedAt(raw.createdAt);
    const hora = isValidTimeStr(raw.hora) ? raw.hora : undefined;
    const originalCreatedAt = normalizarOriginalCreatedAt(raw.createdAt);

    const newId = gerarIdDeterministicoMigracao('gasto', raw.id, {
      safraId,
      categoria,
      descricao,
      valor,
      data,
      hora: hora || '',
      originalCreatedAt: originalCreatedAt || '',
    });

    if (idsGastosVistos.has(newId)) {
      jaExistentes += 1;
      continue;
    }
    idsGastosVistos.add(newId);

    const existente = gastosNuvemMap.get(newId);
    if (existente) {
      if (gastosSemanticamenteIguais({ safraId, categoria, descricao, valor, data, hora }, existente)) {
        jaExistentes += 1;
      } else {
        conflitos += 1;
      }
      continue;
    }

    operacoesGastos.push({
      colecao: 'gastos',
      id: newId,
      payload: {
        id: newId,
        uid,
        safraId,
        categoria,
        ...(descricao ? { descricao } : {}),
        valor,
        data,
        ...(hora ? { hora } : {}),
        ...(originalCreatedAt ? { originalCreatedAt } : {}),
      },
    });
  }

  // 3) VENDAS
  for (const rawItem of dadosLocais.vendas) {
    if (!rawItem || typeof rawItem !== 'object') {
      ignorados += 1;
      continue;
    }
    const raw = rawItem as Record<string, unknown>;
    const safraId = resolverSafraDestino(raw.safraId);
    const produto = String(raw.produto || '').trim().slice(0, 80);
    const quantidade = Number(raw.quantidade);
    const precoUnitario = Number(raw.precoUnitario);
    const rawTotal = Number(raw.valorTotal);
    const valorTotal = isPositiveAmount(rawTotal)
      ? Math.round(rawTotal * 100) / 100
      : Math.round(quantidade * precoUnitario * 100) / 100;

    if (
      !safraId ||
      !produto ||
      !isPositiveAmount(quantidade) ||
      !isPositiveAmount(precoUnitario) ||
      !isPositiveAmount(valorTotal)
    ) {
      ignorados += 1;
      continue;
    }

    const unStr = String(raw.unidade || '');
    const unidade: UnidadeMedida = UNIDADES_VALIDAS.has(unStr) ? (unStr as UnidadeMedida) : 'kg';
    const comprador = String(raw.comprador || '').trim().slice(0, 120);
    const data = isValidDateStr(raw.data)
      ? raw.data
      : dataFallbackDeCreatedAt(raw.createdAt);
    const hora = isValidTimeStr(raw.hora) ? raw.hora : undefined;
    const originalCreatedAt = normalizarOriginalCreatedAt(raw.createdAt);

    const newId = gerarIdDeterministicoMigracao('venda', raw.id, {
      safraId,
      produto,
      quantidade,
      unidade,
      precoUnitario,
      valorTotal,
      comprador,
      data,
      hora: hora || '',
      originalCreatedAt: originalCreatedAt || '',
    });

    if (idsVendasVistos.has(newId)) {
      jaExistentes += 1;
      continue;
    }
    idsVendasVistos.add(newId);

    const existente = vendasNuvemMap.get(newId);
    if (existente) {
      if (
        vendasSemanticamenteIguais(
          { safraId, produto, quantidade, unidade, precoUnitario, valorTotal, comprador, data, hora },
          existente
        )
      ) {
        jaExistentes += 1;
      } else {
        conflitos += 1;
      }
      continue;
    }

    operacoesVendas.push({
      colecao: 'vendas',
      id: newId,
      payload: {
        id: newId,
        uid,
        safraId,
        produto,
        quantidade,
        unidade,
        precoUnitario,
        valorTotal,
        ...(comprador ? { comprador } : {}),
        data,
        ...(hora ? { hora } : {}),
        ...(originalCreatedAt ? { originalCreatedAt } : {}),
      },
    });
  }

  // 4) PRODUÇÕES
  for (const rawItem of dadosLocais.producoes) {
    if (!rawItem || typeof rawItem !== 'object') {
      ignorados += 1;
      continue;
    }
    const raw = rawItem as Record<string, unknown>;
    const safraId = resolverSafraDestino(raw.safraId);
    const produto = String(raw.produto || '').trim().slice(0, 80);
    const quantidade = Number(raw.quantidade);

    if (!safraId || !produto || !isPositiveAmount(quantidade)) {
      ignorados += 1;
      continue;
    }

    const unStr = String(raw.unidade || '');
    const unidade: UnidadeMedida = UNIDADES_VALIDAS.has(unStr) ? (unStr as UnidadeMedida) : 'kg';
    const data = isValidDateStr(raw.data)
      ? raw.data
      : dataFallbackDeCreatedAt(raw.createdAt);
    const hora = isValidTimeStr(raw.hora) ? raw.hora : undefined;
    const originalCreatedAt = normalizarOriginalCreatedAt(raw.createdAt);

    const newId = gerarIdDeterministicoMigracao('producao', raw.id, {
      safraId,
      produto,
      quantidade,
      unidade,
      data,
      hora: hora || '',
      originalCreatedAt: originalCreatedAt || '',
    });

    if (idsProducoesVistos.has(newId)) {
      jaExistentes += 1;
      continue;
    }
    idsProducoesVistos.add(newId);

    const existente = producoesNuvemMap.get(newId);
    if (existente) {
      if (producoesSemanticamenteIguais({ safraId, produto, quantidade, unidade, data, hora }, existente)) {
        jaExistentes += 1;
      } else {
        conflitos += 1;
      }
      continue;
    }

    operacoesProducoes.push({
      colecao: 'producoes',
      id: newId,
      payload: {
        id: newId,
        uid,
        safraId,
        produto,
        quantidade,
        unidade,
        data,
        ...(hora ? { hora } : {}),
        ...(originalCreatedAt ? { originalCreatedAt } : {}),
      },
    });
  }

  const operacoes: OperacaoMigracao[] = [
    ...operacoesSafras,
    ...operacoesGastos,
    ...operacoesVendas,
    ...operacoesProducoes,
  ];

  const chunks: OperacaoMigracao[][] = [];
  for (let i = 0; i < operacoes.length; i += BATCH_CHUNK_SIZE) {
    chunks.push(operacoes.slice(i, i + BATCH_CHUNK_SIZE));
  }

  const contagensParaGravar: MigracaoLocalContagens = {
    safras: clampContagem(operacoesSafras.length),
    gastos: clampContagem(operacoesGastos.length),
    vendas: clampContagem(operacoesVendas.length),
    producoes: clampContagem(operacoesProducoes.length),
    conflitos: clampContagem(conflitos),
    ignorados: clampContagem(ignorados),
  };

  return {
    uid,
    operacoes,
    chunks,
    contagensParaGravar,
    resumo: {
      safrasNovas: operacoesSafras.length,
      gastosNovos: operacoesGastos.length,
      vendasNovas: operacoesVendas.length,
      producoesNovas: operacoesProducoes.length,
      jaExistentes,
      conflitos,
      ignorados,
      totalOperacoes: operacoes.length,
      totalChunks: chunks.length,
      nuvemJaTinhaDados,
    },
  };
}

export async function executarPlanoMigracao(
  plano: PlanoMigracaoLocal,
  deps: {
    commitChunk: (chunk: OperacaoMigracao[], index: number, total: number) => Promise<void>;
    marcarConcluida: (contagens: MigracaoLocalContagens) => Promise<void>;
    isSessaoValida?: () => boolean;
    onProgresso?: (info: ProgressoMigracao) => void;
  }
): Promise<ResultadoMigracaoLocal> {
  const enviados = { safras: 0, gastos: 0, vendas: 0, producoes: 0 };
  const totalChunks = plano.chunks.length;
  const totalOperacoes = plano.operacoes.length;
  const sessaoValida = deps.isSessaoValida ?? (() => true);

  for (let i = 0; i < totalChunks; i++) {
    if (!sessaoValida()) {
      return {
        sucesso: false,
        cancelado: true,
        falhaParcial: enviados.safras + enviados.gastos + enviados.vendas + enviados.producoes > 0,
        enviados,
        jaExistentes: plano.resumo.jaExistentes,
        conflitos: plano.resumo.conflitos,
        ignorados: plano.resumo.ignorados,
        totalLotes: totalChunks,
      };
    }

    const chunk = plano.chunks[i];
    deps.onProgresso?.({
      etapa: 'enviando',
      loteAtual: i + 1,
      totalLotes: totalChunks,
      enviados: enviados.safras + enviados.gastos + enviados.vendas + enviados.producoes,
      totalOperacoes,
    });

    try {
      await deps.commitChunk(chunk, i, totalChunks);
      for (const op of chunk) {
        enviados[op.colecao] += 1;
      }
    } catch (error) {
      const enviadosTotal = enviados.safras + enviados.gastos + enviados.vendas + enviados.producoes;
      return {
        sucesso: false,
        falhaParcial: enviadosTotal > 0,
        enviados,
        jaExistentes: plano.resumo.jaExistentes,
        conflitos: plano.resumo.conflitos,
        ignorados: plano.resumo.ignorados,
        totalLotes: totalChunks,
        loteFalhou: i + 1,
        erroBruto: error,
      };
    }
  }

  if (!sessaoValida()) {
    return {
      sucesso: false,
      cancelado: true,
      falhaParcial: enviados.safras + enviados.gastos + enviados.vendas + enviados.producoes > 0,
      enviados,
      jaExistentes: plano.resumo.jaExistentes,
      conflitos: plano.resumo.conflitos,
      ignorados: plano.resumo.ignorados,
      totalLotes: totalChunks,
    };
  }

  deps.onProgresso?.({
    etapa: 'finalizando',
    loteAtual: totalChunks,
    totalLotes: totalChunks,
    enviados: enviados.safras + enviados.gastos + enviados.vendas + enviados.producoes,
    totalOperacoes,
  });

  try {
    await deps.marcarConcluida(plano.contagensParaGravar);
  } catch (error) {
    return {
      sucesso: false,
      falhaParcial: true,
      enviados,
      jaExistentes: plano.resumo.jaExistentes,
      conflitos: plano.resumo.conflitos,
      ignorados: plano.resumo.ignorados,
      totalLotes: totalChunks,
      erroBruto: error,
    };
  }

  return {
    sucesso: true,
    falhaParcial: false,
    enviados,
    jaExistentes: plano.resumo.jaExistentes,
    conflitos: plano.resumo.conflitos,
    ignorados: plano.resumo.ignorados,
    totalLotes: totalChunks,
  };
}
