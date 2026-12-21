import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  AppDataBackup,
  CategoriaGasto,
  Gasto,
  Producao,
  Safra,
  UnidadeMedida,
  Venda,
} from '../types';
import { obterDataHojeISO } from '../utils/formatters';
import { OperationType, auth, db, handleFirestoreError } from './firebase';
import { consultarMinhaLiberacaoServidor, normalizarEmail } from './accessService';
import { ResultadoRevalidacaoAcesso, classificarErroNuvem } from './cloudLoadRetry';

export const CATEGORIAS_GASTO_VALIDAS: ReadonlySet<string> = new Set<CategoriaGasto>([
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

export const UNIDADES_VALIDAS: ReadonlySet<string> = new Set<UnidadeMedida>([
  'kg',
  'caixa',
  'saca',
  'tonelada',
  'unidade',
]);

const MAX_MONETARY_OR_QTY = 1_000_000_000;
const BATCH_CHUNK_SIZE = 400;
const DEFAULT_QUERY_LIMIT = 500;
const SAFRA_INICIAL_ID = 'safra-inicial-1';

const ID_PATTERN = /^[a-zA-Z0-9_-]{1,128}$/;
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const TIME_PATTERN = /^\d{2}:\d{2}$/;

/**
 * Rastreia em memória qual UID é o dono da sessão atual de dados carregados.
 * Limpo imediatamente ao sair ou trocar de usuário.
 */
let activeCloudUid: string | null = null;
let sessionEpoch = 0;
const inFlightCarregarPorUid = new Map<string, Promise<DadosNuvemUsuario>>();

export function setActiveCloudUid(uid: string | null): void {
  activeCloudUid = uid;
}

export function getActiveCloudUid(): string | null {
  return activeCloudUid;
}

export function getCloudSessionEpoch(): number {
  return sessionEpoch;
}

export function limparCacheEmMemoriaNuvem(): void {
  activeCloudUid = null;
  sessionEpoch += 1;
  inFlightCarregarPorUid.clear();
}

export function gerarIdNuvem(prefix = 'reg'): string {
  const safePrefix = prefix.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 16) || 'reg';
  const rand = Math.random().toString(36).slice(2, 10);
  return `${safePrefix}-${Date.now()}-${rand}`;
}

export function sanitizarIdSeguro(rawId: unknown, fallbackPrefix = 'imp'): string {
  if (typeof rawId === 'string') {
    const cleaned = rawId.trim().replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 128);
    if (cleaned.length >= 1 && ID_PATTERN.test(cleaned)) {
      return cleaned;
    }
  }
  return gerarIdNuvem(fallbackPrefix);
}

export function isValidId(id: unknown): id is string {
  return typeof id === 'string' && ID_PATTERN.test(id);
}

export function isValidDateStr(d: unknown): d is string {
  return typeof d === 'string' && DATE_PATTERN.test(d);
}

export function isValidTimeStr(t: unknown): t is string {
  return typeof t === 'string' && TIME_PATTERN.test(t);
}

export function isPositiveNumber(n: unknown): n is number {
  return typeof n === 'number' && Number.isFinite(n) && n > 0 && n <= MAX_MONETARY_OR_QTY;
}

export function converterTimestampParaISO(val: unknown): string {
  if (typeof val === 'string' && val.length > 0) return val;
  if (
    val &&
    typeof val === 'object' &&
    'toDate' in val &&
    typeof (val as { toDate?: unknown }).toDate === 'function'
  ) {
    try {
      return (val as { toDate: () => Date }).toDate().toISOString();
    } catch {
      return new Date().toISOString();
    }
  }
  return new Date().toISOString();
}

export function ordenarPorDataDesc<T extends { data: string; hora?: string; createdAt: string }>(
  itens: T[]
): T[] {
  return [...itens].sort((a, b) => {
    const cmpData = (b.data || '').localeCompare(a.data || '');
    if (cmpData !== 0) return cmpData;
    const cmpHora = (b.hora || '').localeCompare(a.hora || '');
    if (cmpHora !== 0) return cmpHora;
    return (b.createdAt || '').localeCompare(a.createdAt || '');
  });
}

export function ordenarSafras(safras: Safra[]): Safra[] {
  return [...safras].sort((a, b) => {
    if (a.ativa !== b.ativa) return a.ativa ? -1 : 1;
    return (b.createdAt || '').localeCompare(a.createdAt || '');
  });
}

export function traduzirErroNuvem(error: unknown): string {
  const tipo = classificarErroNuvem(error);
  if (tipo === 'permissao') {
    return 'Seu acesso não está autorizado para salvar ou ler estes dados agora. Verifique se sua conta continua liberada.';
  }
  if (tipo === 'transitorio_rede') {
    return 'Sem conexão com a internet no momento. Reconecte para salvar e atualizar seus dados na nuvem.';
  }
  if (tipo === 'cota') {
    return 'Limite diário gratuito do banco atingido. Tente novamente mais tarde.';
  }
  if (tipo === 'sessao_alterada') {
    return 'Sua sessão foi encerrada ou alterada. Entre novamente na sua conta.';
  }
  const raw = error instanceof Error ? error.message.toLowerCase() : String(error).toLowerCase();
  if (raw.includes('valor')) {
    return 'Informe um valor válido maior que zero.';
  }
  return 'Não foi possível salvar na nuvem agora. Confira sua internet e tente novamente.';
}

/**
 * Revalida o token de autenticação e o status real da liberação direto no servidor
 * antes de decidir entre nova tentativa automática ou bloqueio imediato.
 */
export async function revalidarAcessoNoServidor(
  uid: string,
  email: string
): Promise<ResultadoRevalidacaoAcesso> {
  const current = auth.currentUser;
  if (!current || current.uid !== uid) {
    return 'revogado';
  }
  try {
    const tokenRes = await current.getIdTokenResult(true);
    if (tokenRes.claims?.email_verified !== true) {
      return 'revogado';
    }
    const libDoc = await consultarMinhaLiberacaoServidor(email);
    if (libDoc && libDoc.status === 'ativo') {
      return 'ativo';
    }
    return 'revogado';
  } catch (err) {
    const tipo = classificarErroNuvem(err);
    if (tipo === 'permissao') {
      return 'revogado';
    }
    return 'indeterminado';
  }
}

function garantirUsuarioAutenticado(uid: string): void {
  if (!isValidId(uid)) {
    throw new Error('Identificador de usuário inválido.');
  }
  if (!auth.currentUser || auth.currentUser.uid !== uid) {
    throw new Error('Sessão alterada ou encerrada. Entre novamente na sua conta.');
  }
}

export interface DadosNuvemUsuario {
  safras: Safra[];
  safraAtivaId: string | null;
  gastos: Gasto[];
  vendas: Venda[];
  producoes: Producao[];
  onboardingConcluido: boolean;
  migracaoLocalConcluida: boolean;
}

export function validarPayloadSafra(
  dados: Omit<Safra, 'id' | 'createdAt' | 'ativa'>
): { nome: string; produtoPrincipal: string; dataInicio: string } {
  const nome = (dados.nome || '').trim().slice(0, 100);
  if (!nome) {
    throw new Error('Por favor, dê um nome para a safra.');
  }
  const produtoPrincipal = (dados.produtoPrincipal || '').trim().slice(0, 80) || 'Geral';
  const dataInicio = isValidDateStr(dados.dataInicio) ? dados.dataInicio : obterDataHojeISO();
  return { nome, produtoPrincipal, dataInicio };
}

export function validarPayloadGasto(
  dados: Omit<Gasto, 'id' | 'createdAt'>
): {
  safraId: string;
  categoria: CategoriaGasto;
  descricao: string;
  valor: number;
  data: string;
  hora?: string;
} {
  if (!isValidId(dados.safraId)) {
    throw new Error('Safra inválida para registrar o gasto.');
  }
  const categoria: CategoriaGasto = CATEGORIAS_GASTO_VALIDAS.has(dados.categoria)
    ? dados.categoria
    : 'Outros';
  const valor = Math.round(Number(dados.valor) * 100) / 100;
  if (!isPositiveNumber(valor)) {
    throw new Error('Informe um valor de gasto maior que zero.');
  }
  const data = isValidDateStr(dados.data) ? dados.data : obterDataHojeISO();
  const descricao = (dados.descricao || '').trim().slice(0, 200);
  const hora = isValidTimeStr(dados.hora) ? dados.hora : undefined;
  return { safraId: dados.safraId, categoria, descricao, valor, data, ...(hora ? { hora } : {}) };
}

export function validarPayloadVenda(
  dados: Omit<Venda, 'id' | 'createdAt'>
): {
  safraId: string;
  produto: string;
  quantidade: number;
  unidade: UnidadeMedida;
  precoUnitario: number;
  valorTotal: number;
  comprador: string;
  data: string;
  hora?: string;
} {
  if (!isValidId(dados.safraId)) {
    throw new Error('Safra inválida para registrar a venda.');
  }
  const produto = (dados.produto || '').trim().slice(0, 80);
  if (!produto) {
    throw new Error('Informe o nome do produto vendido.');
  }
  const quantidade = Number(dados.quantidade);
  const precoUnitario = Number(dados.precoUnitario);
  const valorTotalCalc = Math.round(quantidade * precoUnitario * 100) / 100;
  const valorTotal = isPositiveNumber(Number(dados.valorTotal))
    ? Math.round(Number(dados.valorTotal) * 100) / 100
    : valorTotalCalc;

  if (!isPositiveNumber(quantidade) || !isPositiveNumber(precoUnitario) || !isPositiveNumber(valorTotal)) {
    throw new Error('Informe quantidade e preço unitário maiores que zero.');
  }
  const unidade: UnidadeMedida = UNIDADES_VALIDAS.has(dados.unidade) ? dados.unidade : 'kg';
  const data = isValidDateStr(dados.data) ? dados.data : obterDataHojeISO();
  const comprador = (dados.comprador || '').trim().slice(0, 120);
  const hora = isValidTimeStr(dados.hora) ? dados.hora : undefined;
  return {
    safraId: dados.safraId,
    produto,
    quantidade,
    unidade,
    precoUnitario,
    valorTotal,
    comprador,
    data,
    ...(hora ? { hora } : {}),
  };
}

export function validarPayloadProducao(
  dados: Omit<Producao, 'id' | 'createdAt'>
): {
  safraId: string;
  produto: string;
  quantidade: number;
  unidade: UnidadeMedida;
  data: string;
  hora?: string;
} {
  if (!isValidId(dados.safraId)) {
    throw new Error('Safra inválida para registrar a produção.');
  }
  const produto = (dados.produto || '').trim().slice(0, 80);
  if (!produto) {
    throw new Error('Informe o nome do produto colhido/produzido.');
  }
  const quantidade = Number(dados.quantidade);
  if (!isPositiveNumber(quantidade)) {
    throw new Error('Informe a quantidade produzida maior que zero.');
  }
  const unidade: UnidadeMedida = UNIDADES_VALIDAS.has(dados.unidade) ? dados.unidade : 'kg';
  const data = isValidDateStr(dados.data) ? dados.data : obterDataHojeISO();
  const hora = isValidTimeStr(dados.hora) ? dados.hora : undefined;
  return {
    safraId: dados.safraId,
    produto,
    quantidade,
    unidade,
    data,
    ...(hora ? { hora } : {}),
  };
}

function docParaSafra(data: Record<string, unknown>, fallbackId: string): Safra {
  return {
    id: typeof data.id === 'string' ? data.id : fallbackId,
    nome: typeof data.nome === 'string' ? data.nome : 'Safra Principal',
    produtoPrincipal: typeof data.produtoPrincipal === 'string' ? data.produtoPrincipal : 'Geral',
    dataInicio: typeof data.dataInicio === 'string' ? data.dataInicio : obterDataHojeISO(),
    ativa: Boolean(data.ativa),
    createdAt: converterTimestampParaISO(data.originalCreatedAt || data.createdAt),
  };
}

function docParaGasto(data: Record<string, unknown>, fallbackId: string): Gasto {
  return {
    id: typeof data.id === 'string' ? data.id : fallbackId,
    safraId: String(data.safraId || ''),
    categoria: (CATEGORIAS_GASTO_VALIDAS.has(String(data.categoria))
      ? String(data.categoria)
      : 'Outros') as CategoriaGasto,
    ...(typeof data.descricao === 'string' && data.descricao.length > 0
      ? { descricao: data.descricao }
      : {}),
    valor: Number(data.valor) || 0,
    data: typeof data.data === 'string' ? data.data : obterDataHojeISO(),
    ...(typeof data.hora === 'string' && TIME_PATTERN.test(data.hora)
      ? { hora: data.hora }
      : {}),
    createdAt: converterTimestampParaISO(data.originalCreatedAt || data.createdAt),
  };
}

function docParaVenda(data: Record<string, unknown>, fallbackId: string): Venda {
  return {
    id: typeof data.id === 'string' ? data.id : fallbackId,
    safraId: String(data.safraId || ''),
    produto: String(data.produto || ''),
    quantidade: Number(data.quantidade) || 0,
    unidade: (UNIDADES_VALIDAS.has(String(data.unidade))
      ? String(data.unidade)
      : 'kg') as UnidadeMedida,
    precoUnitario: Number(data.precoUnitario) || 0,
    valorTotal: Number(data.valorTotal) || 0,
    ...(typeof data.comprador === 'string' && data.comprador.length > 0
      ? { comprador: data.comprador }
      : {}),
    data: typeof data.data === 'string' ? data.data : obterDataHojeISO(),
    ...(typeof data.hora === 'string' && TIME_PATTERN.test(data.hora)
      ? { hora: data.hora }
      : {}),
    createdAt: converterTimestampParaISO(data.originalCreatedAt || data.createdAt),
  };
}

function docParaProducao(data: Record<string, unknown>, fallbackId: string): Producao {
  return {
    id: typeof data.id === 'string' ? data.id : fallbackId,
    safraId: String(data.safraId || ''),
    produto: String(data.produto || ''),
    quantidade: Number(data.quantidade) || 0,
    unidade: (UNIDADES_VALIDAS.has(String(data.unidade))
      ? String(data.unidade)
      : 'kg') as UnidadeMedida,
    data: typeof data.data === 'string' ? data.data : obterDataHojeISO(),
    ...(typeof data.hora === 'string' && TIME_PATTERN.test(data.hora)
      ? { hora: data.hora }
      : {}),
    createdAt: converterTimestampParaISO(data.originalCreatedAt || data.createdAt),
  };
}

async function commitBatchedOperations(
  ops: Array<(batch: ReturnType<typeof writeBatch>) => void>
): Promise<void> {
  for (let i = 0; i < ops.length; i += BATCH_CHUNK_SIZE) {
    const batch = writeBatch(db);
    const slice = ops.slice(i, i + BATCH_CHUNK_SIZE);
    slice.forEach(fn => fn(batch));
    await batch.commit();
  }
}

export const CloudStorageService = {
  /**
   * Carrega todos os dados do usuário autenticado e liberado em users/{uid}.
   * Se for a primeira entrada na nuvem, cria apenas o perfil users/{uid} (com
   * migracaoLocalConcluida: false) e uma Safra Principal vazia (sem dados fictícios).
   */
  async carregarDados(uid: string, email: string): Promise<DadosNuvemUsuario> {
    garantirUsuarioAutenticado(uid);
    const epochAtStart = sessionEpoch;
    const emAndamento = inFlightCarregarPorUid.get(uid);
    if (emAndamento) {
      return emAndamento;
    }

    const emailNorm = normalizarEmail(email);
    const userPath = `users/${uid}`;

    const operacao = (async (): Promise<DadosNuvemUsuario> => {
      try {
        const userRef = doc(db, 'users', uid);
        const safrasQ = query(
          collection(db, 'users', uid, 'safras'),
          where('uid', '==', uid),
          limit(DEFAULT_QUERY_LIMIT)
        );
        const gastosQ = query(
          collection(db, 'users', uid, 'gastos'),
          where('uid', '==', uid),
          limit(DEFAULT_QUERY_LIMIT)
        );
        const vendasQ = query(
          collection(db, 'users', uid, 'vendas'),
          where('uid', '==', uid),
          limit(DEFAULT_QUERY_LIMIT)
        );
        const producoesQ = query(
          collection(db, 'users', uid, 'producoes'),
          where('uid', '==', uid),
          limit(DEFAULT_QUERY_LIMIT)
        );

        const [userSnap, safrasSnap, gastosSnap, vendasSnap, producoesSnap] = await Promise.all([
          getDoc(userRef),
          getDocs(safrasQ),
          getDocs(gastosQ),
          getDocs(vendasQ),
          getDocs(producoesQ),
        ]);

        if (sessionEpoch !== epochAtStart || auth.currentUser?.uid !== uid) {
          throw new Error('Sessão alterada ou encerrada. Entre novamente na sua conta.');
        }

        let safras = ordenarSafras(
          safrasSnap.docs.map(d => docParaSafra(d.data(), d.id))
        );
        const gastos = ordenarPorDataDesc(
          gastosSnap.docs.map(d => docParaGasto(d.data(), d.id))
        );
        const vendas = ordenarPorDataDesc(
          vendasSnap.docs.map(d => docParaVenda(d.data(), d.id))
        );
        const producoes = ordenarPorDataDesc(
          producoesSnap.docs.map(d => docParaProducao(d.data(), d.id))
        );

        let onboardingConcluido = false;
        let migracaoLocalConcluida = false;
        let safraAtivaId: string | null = null;

        if (userSnap.exists()) {
          const uData = userSnap.data();
          onboardingConcluido = Boolean(uData.onboardingConcluido);
          migracaoLocalConcluida = Boolean(uData.migracaoLocalConcluida);
          if (typeof uData.safraAtivaId === 'string' && isValidId(uData.safraAtivaId)) {
            safraAtivaId = uData.safraAtivaId;
          }
        }

        // Inicialização atômica via transação: evita colisão de createdAt em StrictMode
        // ou abertura simultânea em duas abas.
        if (safras.length === 0 || !userSnap.exists()) {
          const hoje = obterDataHojeISO();
          const inicialRef = doc(db, 'users', uid, 'safras', SAFRA_INICIAL_ID);

          const resultadoTx = await runTransaction(db, async tx => {
            const txUserSnap = await tx.get(userRef);
            const txSafraSnap = safras.length === 0 ? await tx.get(inicialRef) : null;

            let txSafraAtivaId: string | null = safraAtivaId;
            let txOnboarding = onboardingConcluido;
            let txMigracao = migracaoLocalConcluida;
            let safraCriadaOuExistente: Safra | null = null;

            if (txUserSnap.exists()) {
              const uData = txUserSnap.data();
              txOnboarding = Boolean(uData.onboardingConcluido);
              txMigracao = Boolean(uData.migracaoLocalConcluida);
              if (typeof uData.safraAtivaId === 'string' && isValidId(uData.safraAtivaId)) {
                txSafraAtivaId = uData.safraAtivaId;
              }
            }

            if (safras.length === 0) {
              if (txSafraSnap && txSafraSnap.exists()) {
                safraCriadaOuExistente = docParaSafra(txSafraSnap.data(), txSafraSnap.id);
                txSafraAtivaId = safraCriadaOuExistente.id;
              } else {
                tx.set(inicialRef, {
                  id: SAFRA_INICIAL_ID,
                  uid,
                  nome: 'Safra Principal',
                  produtoPrincipal: 'Geral',
                  dataInicio: hoje,
                  ativa: true,
                  createdAt: serverTimestamp(),
                  updatedAt: serverTimestamp(),
                });
                safraCriadaOuExistente = {
                  id: SAFRA_INICIAL_ID,
                  nome: 'Safra Principal',
                  produtoPrincipal: 'Geral',
                  dataInicio: hoje,
                  ativa: true,
                  createdAt: new Date().toISOString(),
                };
                txSafraAtivaId = SAFRA_INICIAL_ID;
              }
            } else if (!txSafraAtivaId || !safras.some(s => s.id === txSafraAtivaId)) {
              txSafraAtivaId = safras[0].id;
            }

            if (!txUserSnap.exists()) {
              tx.set(userRef, {
                uid,
                email: emailNorm,
                safraAtivaId: txSafraAtivaId,
                onboardingConcluido: false,
                migracaoLocalConcluida: false, // Migração automática fica para a Etapa 4
                createdAt: serverTimestamp(),
                updatedAt: serverTimestamp(),
              });
            } else if (txUserSnap.data().safraAtivaId !== txSafraAtivaId && txSafraAtivaId) {
              tx.update(userRef, {
                safraAtivaId: txSafraAtivaId,
                updatedAt: serverTimestamp(),
              });
            }

            return {
              txSafraAtivaId,
              txOnboarding,
              txMigracao,
              safraCriadaOuExistente,
            };
          });

          if (resultadoTx.safraCriadaOuExistente) {
            safras = [resultadoTx.safraCriadaOuExistente];
          }
          safraAtivaId = resultadoTx.txSafraAtivaId;
          onboardingConcluido = resultadoTx.txOnboarding;
          migracaoLocalConcluida = resultadoTx.txMigracao;
        }

        if (!safraAtivaId || !safras.some(s => s.id === safraAtivaId)) {
          safraAtivaId = safras[0]?.id || null;
        }

        if (sessionEpoch !== epochAtStart || auth.currentUser?.uid !== uid) {
          throw new Error('Sessão alterada ou encerrada. Entre novamente na sua conta.');
        }

        setActiveCloudUid(uid);

        return {
          safras,
          safraAtivaId,
          gastos,
          vendas,
          producoes,
          onboardingConcluido,
          migracaoLocalConcluida,
        };
      } catch (error) {
        if (sessionEpoch !== epochAtStart || auth.currentUser?.uid !== uid) {
          throw new Error('Sessão alterada ou encerrada. Entre novamente na sua conta.');
        }
        handleFirestoreError(error, OperationType.LIST, userPath);
      }
    })();

    inFlightCarregarPorUid.set(uid, operacao);
    try {
      return await operacao;
    } finally {
      if (inFlightCarregarPorUid.get(uid) === operacao) {
        inFlightCarregarPorUid.delete(uid);
      }
    }
  },

  async setOnboardingConcluido(uid: string, concluido: boolean): Promise<void> {
    garantirUsuarioAutenticado(uid);
    const path = `users/${uid}`;
    try {
      const userRef = doc(db, 'users', uid);
      const batch = writeBatch(db);
      batch.update(userRef, {
        onboardingConcluido: concluido,
        updatedAt: serverTimestamp(),
      });
      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, path);
    }
  },

  async selecionarSafraAtiva(
    uid: string,
    safraId: string,
    safrasAtuais: Safra[]
  ): Promise<Safra[]> {
    garantirUsuarioAutenticado(uid);
    if (!isValidId(safraId)) {
      throw new Error('Identificador de safra inválido.');
    }
    const path = `users/${uid}/safras/${safraId}`;
    try {
      const ops: Array<(batch: ReturnType<typeof writeBatch>) => void> = [];
      ops.push(batch => {
        batch.update(doc(db, 'users', uid), {
          safraAtivaId: safraId,
          updatedAt: serverTimestamp(),
        });
      });

      for (const s of safrasAtuais) {
        const deveAtivar = s.id === safraId;
        if (s.ativa !== deveAtivar) {
          ops.push(batch => {
            batch.update(doc(db, 'users', uid, 'safras', s.id), {
              ativa: deveAtivar,
              updatedAt: serverTimestamp(),
            });
          });
        }
      }

      await commitBatchedOperations(ops);
      return ordenarSafras(safrasAtuais.map(s => ({ ...s, ativa: s.id === safraId })));
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, path);
    }
  },

  async criarSafra(
    uid: string,
    dados: Omit<Safra, 'id' | 'createdAt' | 'ativa'>,
    safrasAtuais: Safra[]
  ): Promise<{ novaSafra: Safra; safrasAtualizadas: Safra[] }> {
    garantirUsuarioAutenticado(uid);
    const valid = validarPayloadSafra(dados);
    const id = gerarIdNuvem('safra');
    const path = `users/${uid}/safras/${id}`;

    try {
      const ops: Array<(batch: ReturnType<typeof writeBatch>) => void> = [];

      ops.push(batch => {
        batch.set(doc(db, 'users', uid, 'safras', id), {
          id,
          uid,
          nome: valid.nome,
          produtoPrincipal: valid.produtoPrincipal,
          dataInicio: valid.dataInicio,
          ativa: true,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      });

      for (const s of safrasAtuais) {
        if (s.ativa) {
          ops.push(batch => {
            batch.update(doc(db, 'users', uid, 'safras', s.id), {
              ativa: false,
              updatedAt: serverTimestamp(),
            });
          });
        }
      }

      ops.push(batch => {
        batch.update(doc(db, 'users', uid), {
          safraAtivaId: id,
          updatedAt: serverTimestamp(),
        });
      });

      await commitBatchedOperations(ops);

      const novaSafra: Safra = {
        id,
        nome: valid.nome,
        produtoPrincipal: valid.produtoPrincipal,
        dataInicio: valid.dataInicio,
        ativa: true,
        createdAt: new Date().toISOString(),
      };
      const safrasAtualizadas = ordenarSafras([
        novaSafra,
        ...safrasAtuais.map(s => ({ ...s, ativa: false })),
      ]);

      return { novaSafra, safrasAtualizadas };
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, path);
    }
  },

  async excluirSafra(
    uid: string,
    safraId: string,
    safrasAtuais: Safra[],
    gastosAtuais: Gasto[],
    vendasAtuais: Venda[],
    producoesAtuais: Producao[]
  ): Promise<{
    safras: Safra[];
    safraAtivaId: string;
    gastos: Gasto[];
    vendas: Venda[];
    producoes: Producao[];
  }> {
    garantirUsuarioAutenticado(uid);
    if (!isValidId(safraId)) {
      throw new Error('Identificador de safra inválido.');
    }
    const path = `users/${uid}/safras/${safraId}`;

    try {
      const gastosRemover = gastosAtuais.filter(g => g.safraId === safraId);
      const vendasRemover = vendasAtuais.filter(v => v.safraId === safraId);
      const producoesRemover = producoesAtuais.filter(p => p.safraId === safraId);

      const ops: Array<(batch: ReturnType<typeof writeBatch>) => void> = [];

      for (const g of gastosRemover) {
        ops.push(batch => batch.delete(doc(db, 'users', uid, 'gastos', g.id)));
      }
      for (const v of vendasRemover) {
        ops.push(batch => batch.delete(doc(db, 'users', uid, 'vendas', v.id)));
      }
      for (const p of producoesRemover) {
        ops.push(batch => batch.delete(doc(db, 'users', uid, 'producoes', p.id)));
      }
      ops.push(batch => batch.delete(doc(db, 'users', uid, 'safras', safraId)));

      let safrasRestantes = safrasAtuais.filter(s => s.id !== safraId);
      let novaSafraAtivaId: string;

      if (safrasRestantes.length > 0) {
        const ativaAindaExiste = safrasRestantes.some(s => s.ativa);
        novaSafraAtivaId = ativaAindaExiste
          ? (safrasRestantes.find(s => s.ativa)?.id || safrasRestantes[0].id)
          : safrasRestantes[0].id;

        if (!ativaAindaExiste) {
          ops.push(batch => {
            batch.update(doc(db, 'users', uid, 'safras', novaSafraAtivaId), {
              ativa: true,
              updatedAt: serverTimestamp(),
            });
          });
          safrasRestantes = safrasRestantes.map(s => ({
            ...s,
            ativa: s.id === novaSafraAtivaId,
          }));
        }
      } else {
        novaSafraAtivaId = gerarIdNuvem('safra');
        const hoje = obterDataHojeISO();
        ops.push(batch => {
          batch.set(doc(db, 'users', uid, 'safras', novaSafraAtivaId), {
            id: novaSafraAtivaId,
            uid,
            nome: 'Safra Principal',
            produtoPrincipal: 'Geral',
            dataInicio: hoje,
            ativa: true,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        });
        safrasRestantes = [
          {
            id: novaSafraAtivaId,
            nome: 'Safra Principal',
            produtoPrincipal: 'Geral',
            dataInicio: hoje,
            ativa: true,
            createdAt: new Date().toISOString(),
          },
        ];
      }

      ops.push(batch => {
        batch.update(doc(db, 'users', uid), {
          safraAtivaId: novaSafraAtivaId,
          updatedAt: serverTimestamp(),
        });
      });

      await commitBatchedOperations(ops);

      return {
        safras: ordenarSafras(safrasRestantes),
        safraAtivaId: novaSafraAtivaId,
        gastos: gastosAtuais.filter(g => g.safraId !== safraId),
        vendas: vendasAtuais.filter(v => v.safraId !== safraId),
        producoes: producoesAtuais.filter(p => p.safraId !== safraId),
      };
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, path);
    }
  },

  // --- GASTOS ---
  async salvarGasto(
    uid: string,
    dados: Omit<Gasto, 'id' | 'createdAt'>,
    idParaEditar?: string
  ): Promise<Gasto> {
    garantirUsuarioAutenticado(uid);
    const valid = validarPayloadGasto(dados);
    const id = idParaEditar && isValidId(idParaEditar) ? idParaEditar : gerarIdNuvem('gasto');
    const path = `users/${uid}/gastos/${id}`;
    const docRef = doc(db, 'users', uid, 'gastos', id);

    try {
      if (idParaEditar && isValidId(idParaEditar)) {
        const batch = writeBatch(db);
        const updatePayload: Record<string, unknown> = {
          safraId: valid.safraId,
          categoria: valid.categoria,
          descricao: valid.descricao,
          valor: valid.valor,
          data: valid.data,
          ...(valid.hora ? { hora: valid.hora } : {}),
          updatedAt: serverTimestamp(),
        };
        batch.update(docRef, updatePayload);
        await batch.commit();
        return {
          id,
          safraId: valid.safraId,
          categoria: valid.categoria,
          ...(valid.descricao ? { descricao: valid.descricao } : {}),
          valor: valid.valor,
          data: valid.data,
          ...(valid.hora ? { hora: valid.hora } : {}),
          createdAt: new Date().toISOString(),
        };
      }

      const createPayload: Record<string, unknown> = {
        id,
        uid,
        safraId: valid.safraId,
        categoria: valid.categoria,
        ...(valid.descricao ? { descricao: valid.descricao } : {}),
        valor: valid.valor,
        data: valid.data,
        ...(valid.hora ? { hora: valid.hora } : {}),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      await setDoc(docRef, createPayload);

      return {
        id,
        safraId: valid.safraId,
        categoria: valid.categoria,
        ...(valid.descricao ? { descricao: valid.descricao } : {}),
        valor: valid.valor,
        data: valid.data,
        ...(valid.hora ? { hora: valid.hora } : {}),
        createdAt: new Date().toISOString(),
      };
    } catch (error) {
      handleFirestoreError(error, idParaEditar ? OperationType.UPDATE : OperationType.CREATE, path);
    }
  },

  async excluirGasto(uid: string, gastoId: string): Promise<void> {
    garantirUsuarioAutenticado(uid);
    if (!isValidId(gastoId)) return;
    const path = `users/${uid}/gastos/${gastoId}`;
    try {
      const batch = writeBatch(db);
      batch.delete(doc(db, 'users', uid, 'gastos', gastoId));
      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, path);
    }
  },

  // --- VENDAS ---
  async salvarVenda(
    uid: string,
    dados: Omit<Venda, 'id' | 'createdAt'>,
    idParaEditar?: string
  ): Promise<Venda> {
    garantirUsuarioAutenticado(uid);
    const valid = validarPayloadVenda(dados);
    const id = idParaEditar && isValidId(idParaEditar) ? idParaEditar : gerarIdNuvem('venda');
    const path = `users/${uid}/vendas/${id}`;
    const docRef = doc(db, 'users', uid, 'vendas', id);

    try {
      if (idParaEditar && isValidId(idParaEditar)) {
        const batch = writeBatch(db);
        const updatePayload: Record<string, unknown> = {
          safraId: valid.safraId,
          produto: valid.produto,
          quantidade: valid.quantidade,
          unidade: valid.unidade,
          precoUnitario: valid.precoUnitario,
          valorTotal: valid.valorTotal,
          comprador: valid.comprador,
          data: valid.data,
          ...(valid.hora ? { hora: valid.hora } : {}),
          updatedAt: serverTimestamp(),
        };
        batch.update(docRef, updatePayload);
        await batch.commit();
        return {
          id,
          safraId: valid.safraId,
          produto: valid.produto,
          quantidade: valid.quantidade,
          unidade: valid.unidade,
          precoUnitario: valid.precoUnitario,
          valorTotal: valid.valorTotal,
          ...(valid.comprador ? { comprador: valid.comprador } : {}),
          data: valid.data,
          ...(valid.hora ? { hora: valid.hora } : {}),
          createdAt: new Date().toISOString(),
        };
      }

      const createPayload: Record<string, unknown> = {
        id,
        uid,
        safraId: valid.safraId,
        produto: valid.produto,
        quantidade: valid.quantidade,
        unidade: valid.unidade,
        precoUnitario: valid.precoUnitario,
        valorTotal: valid.valorTotal,
        ...(valid.comprador ? { comprador: valid.comprador } : {}),
        data: valid.data,
        ...(valid.hora ? { hora: valid.hora } : {}),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      await setDoc(docRef, createPayload);

      return {
        id,
        safraId: valid.safraId,
        produto: valid.produto,
        quantidade: valid.quantidade,
        unidade: valid.unidade,
        precoUnitario: valid.precoUnitario,
        valorTotal: valid.valorTotal,
        ...(valid.comprador ? { comprador: valid.comprador } : {}),
        data: valid.data,
        ...(valid.hora ? { hora: valid.hora } : {}),
        createdAt: new Date().toISOString(),
      };
    } catch (error) {
      handleFirestoreError(error, idParaEditar ? OperationType.UPDATE : OperationType.CREATE, path);
    }
  },

  async excluirVenda(uid: string, vendaId: string): Promise<void> {
    garantirUsuarioAutenticado(uid);
    if (!isValidId(vendaId)) return;
    const path = `users/${uid}/vendas/${vendaId}`;
    try {
      const batch = writeBatch(db);
      batch.delete(doc(db, 'users', uid, 'vendas', vendaId));
      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, path);
    }
  },

  // --- PRODUÇÕES ---
  async salvarProducao(
    uid: string,
    dados: Omit<Producao, 'id' | 'createdAt'>,
    idParaEditar?: string
  ): Promise<Producao> {
    garantirUsuarioAutenticado(uid);
    const valid = validarPayloadProducao(dados);
    const id = idParaEditar && isValidId(idParaEditar) ? idParaEditar : gerarIdNuvem('prod');
    const path = `users/${uid}/producoes/${id}`;
    const docRef = doc(db, 'users', uid, 'producoes', id);

    try {
      if (idParaEditar && isValidId(idParaEditar)) {
        const batch = writeBatch(db);
        const updatePayload: Record<string, unknown> = {
          safraId: valid.safraId,
          produto: valid.produto,
          quantidade: valid.quantidade,
          unidade: valid.unidade,
          data: valid.data,
          ...(valid.hora ? { hora: valid.hora } : {}),
          updatedAt: serverTimestamp(),
        };
        batch.update(docRef, updatePayload);
        await batch.commit();
        return {
          id,
          safraId: valid.safraId,
          produto: valid.produto,
          quantidade: valid.quantidade,
          unidade: valid.unidade,
          data: valid.data,
          ...(valid.hora ? { hora: valid.hora } : {}),
          createdAt: new Date().toISOString(),
        };
      }

      const createPayload: Record<string, unknown> = {
        id,
        uid,
        safraId: valid.safraId,
        produto: valid.produto,
        quantidade: valid.quantidade,
        unidade: valid.unidade,
        data: valid.data,
        ...(valid.hora ? { hora: valid.hora } : {}),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      await setDoc(docRef, createPayload);

      return {
        id,
        safraId: valid.safraId,
        produto: valid.produto,
        quantidade: valid.quantidade,
        unidade: valid.unidade,
        data: valid.data,
        ...(valid.hora ? { hora: valid.hora } : {}),
        createdAt: new Date().toISOString(),
      };
    } catch (error) {
      handleFirestoreError(error, idParaEditar ? OperationType.UPDATE : OperationType.CREATE, path);
    }
  },

  async excluirProducao(uid: string, producaoId: string): Promise<void> {
    garantirUsuarioAutenticado(uid);
    if (!isValidId(producaoId)) return;
    const path = `users/${uid}/producoes/${producaoId}`;
    try {
      const batch = writeBatch(db);
      batch.delete(doc(db, 'users', uid, 'producoes', producaoId));
      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, path);
    }
  },

  // --- BACKUP & RESTORE MANUAL NA NUVEM ---
  exportarBackup(dados: {
    safras: Safra[];
    safraAtivaId: string | null;
    gastos: Gasto[];
    vendas: Venda[];
    producoes: Producao[];
  }): string {
    const backup: AppDataBackup = {
      version: 1,
      exportedAt: new Date().toISOString(),
      safras: dados.safras,
      safraAtivaId: dados.safraAtivaId,
      gastos: dados.gastos,
      vendas: dados.vendas,
      producoes: dados.producoes,
    };
    return JSON.stringify(backup, null, 2);
  },

  async importarBackup(
    uid: string,
    jsonStr: string,
    dadosAtuais: {
      safras: Safra[];
      gastos: Gasto[];
      vendas: Venda[];
      producoes: Producao[];
    }
  ): Promise<{ success: boolean; message: string }> {
    garantirUsuarioAutenticado(uid);
    let parsed: AppDataBackup;
    try {
      parsed = JSON.parse(jsonStr) as AppDataBackup;
    } catch {
      return { success: false, message: 'Arquivo de backup inválido ou corrompido.' };
    }

    if (!parsed || !Array.isArray(parsed.safras) || parsed.safras.length === 0) {
      return { success: false, message: 'O arquivo não possui safras válidas para restaurar.' };
    }

    try {
      const ops: Array<(batch: ReturnType<typeof writeBatch>) => void> = [];
      const safraIdMap = new Map<string, string>();
      const safrasExistentesIds = new Set(dadosAtuais.safras.map(s => s.id));
      let primeiraSafraAtivaId: string | null = null;
      let totalImportado = 0;

      for (const rawSafra of parsed.safras) {
        if (!rawSafra || typeof rawSafra !== 'object') continue;
        const oldId = String(rawSafra.id || '');
        const newId = sanitizarIdSeguro(oldId, 'safra');
        safraIdMap.set(oldId, newId);

        let valid;
        try {
          valid = validarPayloadSafra({
            nome: String(rawSafra.nome || ''),
            produtoPrincipal: String(rawSafra.produtoPrincipal || 'Geral'),
            dataInicio: String(rawSafra.dataInicio || obterDataHojeISO()),
          });
        } catch {
          continue;
        }

        const isAtiva = rawSafra.id === parsed.safraAtivaId || Boolean(rawSafra.ativa);
        if (isAtiva && !primeiraSafraAtivaId) {
          primeiraSafraAtivaId = newId;
        }

        const ref = doc(db, 'users', uid, 'safras', newId);
        if (safrasExistentesIds.has(newId)) {
          ops.push(batch =>
            batch.update(ref, {
              nome: valid.nome,
              produtoPrincipal: valid.produtoPrincipal,
              dataInicio: valid.dataInicio,
              ativa: isAtiva,
              updatedAt: serverTimestamp(),
            })
          );
        } else {
          ops.push(batch =>
            batch.set(ref, {
              id: newId,
              uid,
              nome: valid.nome,
              produtoPrincipal: valid.produtoPrincipal,
              dataInicio: valid.dataInicio,
              ativa: isAtiva,
              ...(typeof rawSafra.createdAt === 'string' && rawSafra.createdAt.length <= 40
                ? { originalCreatedAt: rawSafra.createdAt }
                : {}),
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            })
          );
          safrasExistentesIds.add(newId);
        }
        totalImportado++;
      }

      if (totalImportado === 0) {
        return { success: false, message: 'Nenhuma safra válida encontrada no arquivo.' };
      }

      const targetAtiva =
        primeiraSafraAtivaId ||
        Array.from(safraIdMap.values())[0];

      const gastosExistentesIds = new Set(dadosAtuais.gastos.map(g => g.id));
      for (const rawGasto of Array.isArray(parsed.gastos) ? parsed.gastos : []) {
        if (!rawGasto || typeof rawGasto !== 'object') continue;
        const mappedSafraId = safraIdMap.get(String(rawGasto.safraId || '')) || targetAtiva;
        let valid;
        try {
          valid = validarPayloadGasto({
            safraId: mappedSafraId,
            categoria: rawGasto.categoria,
            descricao: rawGasto.descricao,
            valor: Number(rawGasto.valor),
            data: String(rawGasto.data || obterDataHojeISO()),
            hora: rawGasto.hora,
          });
        } catch {
          continue;
        }
        const newId = sanitizarIdSeguro(rawGasto.id, 'gasto');
        const ref = doc(db, 'users', uid, 'gastos', newId);
        if (gastosExistentesIds.has(newId)) {
          ops.push(batch =>
            batch.update(ref, {
              safraId: valid.safraId,
              categoria: valid.categoria,
              descricao: valid.descricao,
              valor: valid.valor,
              data: valid.data,
              ...(valid.hora ? { hora: valid.hora } : {}),
              updatedAt: serverTimestamp(),
            })
          );
        } else {
          ops.push(batch =>
            batch.set(ref, {
              id: newId,
              uid,
              safraId: valid.safraId,
              categoria: valid.categoria,
              ...(valid.descricao ? { descricao: valid.descricao } : {}),
              valor: valid.valor,
              data: valid.data,
              ...(valid.hora ? { hora: valid.hora } : {}),
              ...(typeof rawGasto.createdAt === 'string' && rawGasto.createdAt.length <= 40
                ? { originalCreatedAt: rawGasto.createdAt }
                : {}),
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            })
          );
        }
      }

      const vendasExistentesIds = new Set(dadosAtuais.vendas.map(v => v.id));
      for (const rawVenda of Array.isArray(parsed.vendas) ? parsed.vendas : []) {
        if (!rawVenda || typeof rawVenda !== 'object') continue;
        const mappedSafraId = safraIdMap.get(String(rawVenda.safraId || '')) || targetAtiva;
        let valid;
        try {
          valid = validarPayloadVenda({
            safraId: mappedSafraId,
            produto: String(rawVenda.produto || ''),
            quantidade: Number(rawVenda.quantidade),
            unidade: rawVenda.unidade,
            precoUnitario: Number(rawVenda.precoUnitario),
            valorTotal: Number(rawVenda.valorTotal),
            comprador: rawVenda.comprador,
            data: String(rawVenda.data || obterDataHojeISO()),
            hora: rawVenda.hora,
          });
        } catch {
          continue;
        }
        const newId = sanitizarIdSeguro(rawVenda.id, 'venda');
        const ref = doc(db, 'users', uid, 'vendas', newId);
        if (vendasExistentesIds.has(newId)) {
          ops.push(batch =>
            batch.update(ref, {
              safraId: valid.safraId,
              produto: valid.produto,
              quantidade: valid.quantidade,
              unidade: valid.unidade,
              precoUnitario: valid.precoUnitario,
              valorTotal: valid.valorTotal,
              comprador: valid.comprador,
              data: valid.data,
              ...(valid.hora ? { hora: valid.hora } : {}),
              updatedAt: serverTimestamp(),
            })
          );
        } else {
          ops.push(batch =>
            batch.set(ref, {
              id: newId,
              uid,
              safraId: valid.safraId,
              produto: valid.produto,
              quantidade: valid.quantidade,
              unidade: valid.unidade,
              precoUnitario: valid.precoUnitario,
              valorTotal: valid.valorTotal,
              ...(valid.comprador ? { comprador: valid.comprador } : {}),
              data: valid.data,
              ...(valid.hora ? { hora: valid.hora } : {}),
              ...(typeof rawVenda.createdAt === 'string' && rawVenda.createdAt.length <= 40
                ? { originalCreatedAt: rawVenda.createdAt }
                : {}),
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            })
          );
        }
      }

      const producoesExistentesIds = new Set(dadosAtuais.producoes.map(p => p.id));
      for (const rawProd of Array.isArray(parsed.producoes) ? parsed.producoes : []) {
        if (!rawProd || typeof rawProd !== 'object') continue;
        const mappedSafraId = safraIdMap.get(String(rawProd.safraId || '')) || targetAtiva;
        let valid;
        try {
          valid = validarPayloadProducao({
            safraId: mappedSafraId,
            produto: String(rawProd.produto || ''),
            quantidade: Number(rawProd.quantidade),
            unidade: rawProd.unidade,
            data: String(rawProd.data || obterDataHojeISO()),
            hora: rawProd.hora,
          });
        } catch {
          continue;
        }
        const newId = sanitizarIdSeguro(rawProd.id, 'prod');
        const ref = doc(db, 'users', uid, 'producoes', newId);
        if (producoesExistentesIds.has(newId)) {
          ops.push(batch =>
            batch.update(ref, {
              safraId: valid.safraId,
              produto: valid.produto,
              quantidade: valid.quantidade,
              unidade: valid.unidade,
              data: valid.data,
              ...(valid.hora ? { hora: valid.hora } : {}),
              updatedAt: serverTimestamp(),
            })
          );
        } else {
          ops.push(batch =>
            batch.set(ref, {
              id: newId,
              uid,
              safraId: valid.safraId,
              produto: valid.produto,
              quantidade: valid.quantidade,
              unidade: valid.unidade,
              data: valid.data,
              ...(valid.hora ? { hora: valid.hora } : {}),
              ...(typeof rawProd.createdAt === 'string' && rawProd.createdAt.length <= 40
                ? { originalCreatedAt: rawProd.createdAt }
                : {}),
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            })
          );
        }
      }

      ops.push(batch => {
        batch.update(doc(db, 'users', uid), {
          safraAtivaId: targetAtiva,
          updatedAt: serverTimestamp(),
        });
      });

      await commitBatchedOperations(ops);
      return { success: true, message: 'Backup restaurado na sua conta com sucesso!' };
    } catch (error) {
      console.error('Erro ao importar backup na nuvem:', error);
      return { success: false, message: traduzirErroNuvem(error) };
    }
  },

  /**
   * Apaga SOMENTE os dados salvos na nuvem da conta logada (users/{uid}/...).
   * NÃO apaga dados antigos do aparelho (localStorage).
   */
  async apagarTodosOsDados(
    uid: string,
    safrasAtuais: Safra[],
    gastosAtuais: Gasto[],
    vendasAtuais: Venda[],
    producoesAtuais: Producao[]
  ): Promise<void> {
    garantirUsuarioAutenticado(uid);
    const path = `users/${uid}`;
    try {
      const ops: Array<(batch: ReturnType<typeof writeBatch>) => void> = [];
      for (const g of gastosAtuais) {
        ops.push(batch => batch.delete(doc(db, 'users', uid, 'gastos', g.id)));
      }
      for (const v of vendasAtuais) {
        ops.push(batch => batch.delete(doc(db, 'users', uid, 'vendas', v.id)));
      }
      for (const p of producoesAtuais) {
        ops.push(batch => batch.delete(doc(db, 'users', uid, 'producoes', p.id)));
      }
      for (const s of safrasAtuais) {
        ops.push(batch => batch.delete(doc(db, 'users', uid, 'safras', s.id)));
      }

      const novaSafraId = gerarIdNuvem('safra');
      ops.push(batch =>
        batch.set(doc(db, 'users', uid, 'safras', novaSafraId), {
          id: novaSafraId,
          uid,
          nome: 'Safra Principal',
          produtoPrincipal: 'Geral',
          dataInicio: obterDataHojeISO(),
          ativa: true,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        })
      );
      ops.push(batch =>
        batch.update(doc(db, 'users', uid), {
          safraAtivaId: novaSafraId,
          updatedAt: serverTimestamp(),
        })
      );

      await commitBatchedOperations(ops);
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, path);
    }
  },
};
