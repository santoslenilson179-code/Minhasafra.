/**
 * Tradução amigável de erros de autenticação e rede para linguagem simples,
 * sem exibir códigos técnicos ao produtor rural.
 */

const POPUP_FAILURE_CODES = new Set([
  'auth/popup-blocked',
  'auth/popup-closed-by-user',
  'auth/cancelled-popup-request',
  'auth/operation-not-supported-in-this-browser',
  'auth/unauthorized-domain',
]);

export function extrairCodigoErroAuth(error: unknown): string {
  if (error && typeof error === 'object' && 'code' in error) {
    return String((error as { code?: unknown }).code || '');
  }
  return '';
}

export function isFalhaPopupGoogle(error: unknown): boolean {
  const code = extrairCodigoErroAuth(error);
  if (POPUP_FAILURE_CODES.has(code)) return true;
  const msg = error instanceof Error ? error.message.toLowerCase() : '';
  return msg.includes('popup') || msg.includes('blocked') || msg.includes('cross-origin');
}

export function traduzirErroAuth(error: unknown): string {
  const code = extrairCodigoErroAuth(error);

  switch (code) {
    case 'auth/invalid-email':
      return 'O e-mail digitado não parece válido. Confira se escreveu direitinho.';
    case 'auth/user-disabled':
      return 'Esta conta foi desativada. Fale com o suporte no WhatsApp.';
    case 'auth/user-not-found':
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
      return 'E-mail ou senha incorretos. Se for sua primeira vez, toque em "Primeiro acesso" para criar uma senha.';
    case 'auth/email-already-in-use':
      return 'Este e-mail já tem uma senha cadastrada. Volte para "Já tenho senha" para entrar ou toque em "Esqueci minha senha".';
    case 'auth/weak-password':
      return 'Escolha uma senha mais forte, com pelo menos 6 letras ou números.';
    case 'auth/too-many-requests':
      return 'Muitas tentativas seguidas. Aguarde alguns minutos e tente novamente.';
    case 'auth/network-request-failed':
      return 'Parece que você está sem sinal de internet agora. Conecte-se para entrar ou verificar sua conta.';
    case 'auth/popup-blocked':
      return 'A janelinha do Google foi bloqueada pelo celular. Use a opção "Entrar com e-mail e senha" logo abaixo.';
    case 'auth/popup-closed-by-user':
    case 'auth/cancelled-popup-request':
      return 'A entrada com Google foi fechada antes de concluir. Você pode tentar de novo ou entrar com e-mail e senha logo abaixo.';
    case 'auth/operation-not-allowed':
      return 'Este tipo de entrada ainda está sendo ativado no sistema. Tente entrar com Google ou fale com o suporte.';
    case 'auth/operation-not-supported-in-this-browser':
      return 'Seu navegador não abriu a janela do Google. Use "Entrar com e-mail e senha" logo abaixo.';
    case 'auth/requires-recent-login':
      return 'Por segurança, saia da conta e entre novamente antes de continuar.';
    default:
      return 'Não foi possível concluir agora. Confira seu e-mail, sua conexão com a internet e tente novamente.';
  }
}
