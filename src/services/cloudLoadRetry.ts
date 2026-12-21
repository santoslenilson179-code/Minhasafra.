export type TipoErroNuvem =
  | 'permissao'
  | 'transitorio_rede'
  | 'cota'
  | 'sessao_alterada'
  | 'outro';

export type ResultadoRevalidacaoAcesso = 'ativo' | 'revogado' | 'indeterminado';

/**
 * Esperas curtas entre novas tentativas automáticas na primeira abertura.
 * Máximo de 3 novas tentativas (4 tentativas no total, ~3,15s de espera acumulada).
 */
export const RETRY_DELAYS_MS: readonly number[] = [450, 900, 1800];

function extrairTextoErro(error: unknown): string {
  if (!error) return '';
  if (typeof error === 'object' && error !== null) {
    const code = 'code' in error ? String((error as { code?: unknown }).code || '') : '';
    const msg = error instanceof Error ? error.message : String(error);
    let innerError = '';
    if (msg.startsWith('{') && msg.endsWith('}')) {
      try {
        const parsed = JSON.parse(msg) as { error?: unknown };
        if (typeof parsed.error === 'string') {
          innerError = parsed.error;
        }
      } catch {
        // Segue usando a mensagem original
      }
    }
    return `${code} ${innerError} ${msg}`.toLowerCase();
  }
  return String(error).toLowerCase();
}

export function classificarErroNuvem(error: unknown): TipoErroNuvem {
  const texto = extrairTextoErro(error);

  if (
    texto.includes('sessão alterada') ||
    texto.includes('sessao alterada') ||
    texto.includes('sessão encerrada') ||
    texto.includes('sessao encerrada')
  ) {
    return 'sessao_alterada';
  }

  if (texto.includes('quota') || texto.includes('resource-exhausted')) {
    return 'cota';
  }

  if (
    texto.includes('permission-denied') ||
    texto.includes('missing or insufficient permissions') ||
    texto.includes('permission') ||
    texto.includes('insufficient') ||
    texto.includes('unauthenticated')
  ) {
    return 'permissao';
  }

  if (
    texto.includes('unavailable') ||
    texto.includes('deadline-exceeded') ||
    texto.includes('network') ||
    texto.includes('offline') ||
    texto.includes('aborted') ||
    texto.includes('internal') ||
    texto.includes('tempo esgotado')
  ) {
    return 'transitorio_rede';
  }

  return 'outro';
}

function esperarMs(ms: number, isCancelled: () => boolean): Promise<boolean> {
  if (ms <= 0) return Promise.resolve(!isCancelled());
  return new Promise(resolve => {
    const timer = setTimeout(() => {
      resolve(!isCancelled());
    }, ms);
    if (typeof timer === 'object' && timer && 'unref' in timer && typeof timer.unref === 'function') {
      timer.unref();
    }
  });
}

export interface AbrirDadosComRetentativaParams<T> {
  executarLeitura: (tentativa: number) => Promise<T>;
  revalidarAcesso: () => Promise<ResultadoRevalidacaoAcesso>;
  isCancelled: () => boolean;
  onNovaTentativa?: (tentativa: number, totalTentativas: number, tipoErro: TipoErroNuvem) => void;
  delaysMs?: readonly number[];
  esperarFn?: (ms: number, isCancelled: () => boolean) => Promise<boolean>;
}

export type ResultadoAberturaDados<T> =
  | { status: 'ok'; dados: T; tentativas: number }
  | { status: 'cancelado' }
  | { status: 'revogado' };

/**
 * Executa a primeira abertura dos dados com nova tentativa automática segura e limite fixo.
 *
 * - Erros de permissão NUNCA entram em loop infinito: primeiro revalida o token + liberação
 *   diretamente no servidor. Se a conta não estiver mais ativa, interrompe na hora ('revogado').
 * - Se o servidor confirmar status 'ativo', trata como atraso transitório de propagação de token
 *   ou inicialização concorrente e tenta novamente após uma espera curta.
 * - Erros transitórios de rede/indisponibilidade também têm nova tentativa limitada.
 * - Erros de cota ou troca de sessão interrompem imediatamente.
 */
export async function abrirDadosComRetentativaSegura<T>(
  params: AbrirDadosComRetentativaParams<T>
): Promise<ResultadoAberturaDados<T>> {
  const delays = params.delaysMs ?? RETRY_DELAYS_MS;
  const maxTentativas = delays.length + 1;
  const wait = params.esperarFn ?? esperarMs;
  let ultimoErro: unknown;

  for (let i = 0; i < maxTentativas; i++) {
    if (params.isCancelled()) {
      return { status: 'cancelado' };
    }

    try {
      const dados = await params.executarLeitura(i + 1);
      if (params.isCancelled()) {
        return { status: 'cancelado' };
      }
      return { status: 'ok', dados, tentativas: i + 1 };
    } catch (error) {
      ultimoErro = error;
      if (params.isCancelled()) {
        return { status: 'cancelado' };
      }

      const tipo = classificarErroNuvem(error);

      if (tipo === 'sessao_alterada') {
        return { status: 'cancelado' };
      }

      if (tipo === 'cota' || tipo === 'outro') {
        throw error;
      }

      if (tipo === 'permissao') {
        const revalidacao = await params.revalidarAcesso();
        if (params.isCancelled()) {
          return { status: 'cancelado' };
        }
        if (revalidacao === 'revogado') {
          return { status: 'revogado' };
        }
      }

      if (i >= delays.length) {
        throw ultimoErro;
      }

      params.onNovaTentativa?.(i + 2, maxTentativas, tipo);
      const continuar = await wait(delays[i], params.isCancelled);
      if (!continuar || params.isCancelled()) {
        return { status: 'cancelado' };
      }
    }
  }

  throw ultimoErro;
}
