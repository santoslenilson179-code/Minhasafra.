import { doc, serverTimestamp, writeBatch } from 'firebase/firestore';
import { auth, db } from './firebase';
import { CloudStorageService, getCloudSessionEpoch } from './cloudStorage';
import {
  DadosLocaisLeitura,
  DadosNuvemSnapshot,
  LEGACY_STORAGE_KEYS,
  MigracaoLocalContagens,
  OperacaoMigracao,
  PlanoMigracaoLocal,
  ProgressoMigracao,
  ResultadoMigracaoLocal,
  executarPlanoMigracao,
  lerDadosLocaisParaMigracao,
  planejarMigracaoLocal,
} from './localMigrationCore';

export {
  LEGACY_STORAGE_KEYS,
  lerDadosLocaisParaMigracao,
  planejarMigracaoLocal,
  executarPlanoMigracao,
};
export type {
  DadosLocaisLeitura,
  DadosNuvemSnapshot,
  MigracaoLocalContagens,
  OperacaoMigracao,
  PlanoMigracaoLocal,
  ProgressoMigracao,
  ResultadoMigracaoLocal,
};

/**
 * Executa a migração assistida dos registros antigos do aparelho para a conta do usuário
 * no Cloud Firestore, preservando integralmente o localStorage original e sem sobrescrever
 * documentos já existentes na nuvem.
 *
 * Sempre re-lê o estado mais recente da nuvem antes de montar o plano para garantir
 * idempotência mesmo após uma falha parcial / nova tentativa.
 */
export async function executarMigracaoLocalFirestore(params: {
  uid: string;
  email: string;
  dadosLocais: DadosLocaisLeitura;
  isCancelled?: () => boolean;
  onProgresso?: (info: ProgressoMigracao) => void;
}): Promise<ResultadoMigracaoLocal> {
  const { uid, email, dadosLocais, isCancelled, onProgresso } = params;
  const epochInicial = getCloudSessionEpoch();

  const sessaoAindaValida = () =>
    !(isCancelled?.()) &&
    getCloudSessionEpoch() === epochInicial &&
    auth.currentUser?.uid === uid;

  if (!sessaoAindaValida()) {
    return {
      sucesso: false,
      cancelado: true,
      falhaParcial: false,
      enviados: { safras: 0, gastos: 0, vendas: 0, producoes: 0 },
      jaExistentes: 0,
      conflitos: 0,
      ignorados: 0,
      totalLotes: 0,
    };
  }

  // Re-lê os dados atuais da nuvem antes de gravar para evitar duplicação em retentativas
  // e detectar conflitos com edições recentes feitas em outro aparelho.
  const nuvemAtual = await CloudStorageService.carregarDados(uid, email);

  if (!sessaoAindaValida()) {
    return {
      sucesso: false,
      cancelado: true,
      falhaParcial: false,
      enviados: { safras: 0, gastos: 0, vendas: 0, producoes: 0 },
      jaExistentes: 0,
      conflitos: 0,
      ignorados: 0,
      totalLotes: 0,
    };
  }

  const plano = planejarMigracaoLocal(dadosLocais, nuvemAtual, uid);

  return executarPlanoMigracao(plano, {
    isSessaoValida: sessaoAindaValida,
    onProgresso,
    commitChunk: async chunk => {
      const batch = writeBatch(db);
      for (const op of chunk) {
        const ref = doc(db, 'users', uid, op.colecao, op.id);
        batch.set(ref, {
          ...op.payload,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      await batch.commit();
    },
    marcarConcluida: async contagens => {
      const batch = writeBatch(db);
      batch.update(doc(db, 'users', uid), {
        migracaoLocalConcluida: true,
        migracaoLocalEm: serverTimestamp(),
        migracaoLocalContagens: {
          safras: contagens.safras,
          gastos: contagens.gastos,
          vendas: contagens.vendas,
          producoes: contagens.producoes,
          conflitos: contagens.conflitos,
          ignorados: contagens.ignorados,
        },
        updatedAt: serverTimestamp(),
      });
      await batch.commit();
    },
  });
}
