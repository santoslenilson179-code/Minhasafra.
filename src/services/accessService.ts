import {
  collection,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import {
  APP_COMMERCE_CONFIG,
  OperationType,
  db,
  handleFirestoreError,
} from './firebase';
import { Liberacao, StatusLiberacao } from '../types';

const CLOUD_CACHE_KEY_PREFIXES = [
  'minha_safra_cloud_',
  'minha_safra_session_',
  'minha_safra_user_',
];

export function normalizarEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function isEmailValido(email: string): boolean {
  const norm = normalizarEmail(email);
  return (
    norm.length >= 5 &&
    norm.length <= 254 &&
    /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(norm)
  );
}

/**
 * Prepara a limpeza de caches temporários da nuvem ao sair,
 * preservando integralmente os dados locais da safra no aparelho (minha_safra_*_v1).
 */
export function limparCacheNuvemAoSair(): void {
  try {
    const keysToRemove: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key && CLOUD_CACHE_KEY_PREFIXES.some(prefix => key.startsWith(prefix))) {
        keysToRemove.push(key);
      }
    }
    keysToRemove.forEach(k => localStorage.removeItem(k));
    sessionStorage.clear();
  } catch {
    // Ignora falhas de acesso ao storage
  }
}

export function construirUrlWhatsappSuporte(emailUsuario?: string | null): string {
  const emailTexto = emailUsuario ? ` Meu e-mail de acesso é: ${emailUsuario}.` : '';
  const mensagem = `Olá! Preciso de ajuda para acessar o aplicativo Minha Safra.${emailTexto}`;
  return `https://wa.me/${APP_COMMERCE_CONFIG.supportWhatsapp}?text=${encodeURIComponent(mensagem)}`;
}

/**
 * Verifica se o UID autenticado é administrador no documento /admins/{uid}.
 * A segurança real também é validada nas regras do Firestore (nunca apenas na tela).
 */
export async function verificarAdminPorUid(uid: string): Promise<boolean> {
  if (!uid) return false;
  const path = `admins/${uid}`;
  try {
    const ref = doc(db, 'admins', uid);
    let snap;
    try {
      snap = await getDocFromServer(ref);
    } catch {
      snap = await getDoc(ref);
    }
    return snap.exists();
  } catch (error) {
    const msg = error instanceof Error ? error.message.toLowerCase() : '';
    if (msg.includes('permission') || msg.includes('insufficient')) {
      return false;
    }
    console.warn(`Aviso ao verificar admin (${path}):`, error);
    return false;
  }
}

/**
 * Consulta somente o documento de liberação do próprio e-mail verificado direto no servidor.
 * Usada para revalidação de acesso e antes de novas tentativas automáticas.
 */
export async function consultarMinhaLiberacaoServidor(email: string): Promise<Liberacao | null> {
  const emailNorm = normalizarEmail(email);
  if (!isEmailValido(emailNorm)) return null;

  const path = `liberacoes/${emailNorm}`;
  try {
    const ref = doc(db, 'liberacoes', emailNorm);
    const snap = await getDocFromServer(ref);
    if (!snap.exists()) return null;
    return snap.data() as Liberacao;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

/**
 * Consulta somente o documento de liberação do próprio e-mail verificado.
 */
export async function consultarMinhaLiberacao(email: string): Promise<Liberacao | null> {
  const emailNorm = normalizarEmail(email);
  if (!isEmailValido(emailNorm)) return null;

  const path = `liberacoes/${emailNorm}`;
  try {
    const ref = doc(db, 'liberacoes', emailNorm);
    let snap;
    try {
      snap = await getDocFromServer(ref);
    } catch (serverErr) {
      const msg = serverErr instanceof Error ? serverErr.message.toLowerCase() : String(serverErr).toLowerCase();
      if (msg.includes('permission') || msg.includes('insufficient')) {
        throw serverErr;
      }
      snap = await getDoc(ref);
    }
    if (!snap.exists()) return null;
    return snap.data() as Liberacao;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

/**
 * Lista liberações para o Painel do Administrador.
 * Bloqueado pelas regras do Firestore para qualquer usuário não administrador.
 */
export async function listarLiberacoesAdmin(): Promise<Liberacao[]> {
  const path = 'liberacoes';
  try {
    const q = query(
      collection(db, path),
      orderBy('updatedAt', 'desc'),
      limit(200)
    );
    const snapshot = await getDocs(q);
    return snapshot.docs.map(d => d.data() as Liberacao);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export interface SalvarLiberacaoInput {
  email: string;
  status: StatusLiberacao;
  nomeCliente?: string;
  observacao?: string;
  adminUid: string;
}

/**
 * Libera, edita ou bloqueia manualmente um e-mail como administrador.
 * Registra origem 'manual', tipoAcesso 'vitalicio' e timestamps do servidor.
 */
export async function salvarLiberacaoAdmin(input: SalvarLiberacaoInput): Promise<void> {
  const emailNorm = normalizarEmail(input.email);
  if (!isEmailValido(emailNorm)) {
    throw new Error('Digite um e-mail válido.');
  }

  const path = `liberacoes/${emailNorm}`;
  const docRef = doc(db, 'liberacoes', emailNorm);

  try {
    const existing = await getDoc(docRef);
    const nomeLimpo = input.nomeCliente?.trim() || '';
    const obsLimpa = input.observacao?.trim() || '';

    if (!existing.exists()) {
      await setDoc(docRef, {
        email: emailNorm,
        status: input.status,
        tipoAcesso: 'vitalicio',
        origem: 'manual',
        ...(nomeLimpo ? { nomeCliente: nomeLimpo.slice(0, 120) } : {}),
        ...(obsLimpa ? { observacao: obsLimpa.slice(0, 300) } : {}),
        liberadoPorUid: input.adminUid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(docRef, {
        status: input.status,
        tipoAcesso: 'vitalicio',
        origem: 'manual',
        nomeCliente: nomeLimpo.slice(0, 120),
        observacao: obsLimpa.slice(0, 300),
        liberadoPorUid: input.adminUid,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}
