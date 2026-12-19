import React, { useState } from 'react';
import {
  ShieldAlert,
  MailCheck,
  RefreshCw,
  MessageCircle,
  LogOut,
  HelpCircle,
  ShieldCheck,
  Copy,
  Check,
  Sprout,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { APP_COMMERCE_CONFIG } from '../services/firebase';
import { construirUrlWhatsappSuporte } from '../services/accessService';
import { SuporteModal } from '../components/SuporteModal';

interface AcessoPendenteViewProps {
  onAbrirPainelAdmin?: () => void;
}

export const AcessoPendenteView: React.FC<AcessoPendenteViewProps> = ({
  onAbrirPainelAdmin,
}) => {
  const {
    user,
    isAdmin,
    accessStatus,
    accessErrorMessage,
    reenviarVerificacaoEmail,
    recarregarAcesso,
    sair,
  } = useAuth();

  const [verificando, setVerificando] = useState(false);
  const [reenviando, setReenviando] = useState(false);
  const [feedback, setFeedback] = useState<{ tipo: 'ok' | 'erro'; texto: string } | null>(null);
  const [suporteAberto, setSuporteAberto] = useState(false);
  const [uidCopiado, setUidCopiado] = useState(false);

  const emailUsuario = user?.email || '';
  const whatsappUrl = construirUrlWhatsappSuporte(emailUsuario);
  const ehEmailAdminSemCadastroManual =
    !isAdmin &&
    user?.emailVerified &&
    emailUsuario.toLowerCase() === APP_COMMERCE_CONFIG.adminEmail.toLowerCase();

  const handleVerificarNovamente = async () => {
    setFeedback(null);
    setVerificando(true);
    try {
      await recarregarAcesso();
      setFeedback({
        tipo: 'ok',
        texto: 'Verificação atualizada.',
      });
    } finally {
      setVerificando(false);
    }
  };

  const handleReenviarConfirmacao = async () => {
    setFeedback(null);
    setReenviando(true);
    try {
      const res = await reenviarVerificacaoEmail();
      setFeedback({
        tipo: res.ok ? 'ok' : 'erro',
        texto: res.message || 'Solicitação concluída.',
      });
    } finally {
      setReenviando(false);
    }
  };

  const handleCopiarUid = async () => {
    if (!user?.uid) return;
    try {
      await navigator.clipboard.writeText(user.uid);
      setUidCopiado(true);
      setTimeout(() => setUidCopiado(false), 3000);
    } catch {
      // Silencioso caso clipboard não seja permitido
    }
  };

  return (
    <div className="min-h-screen bg-[#14251C] text-[#F5F0E6] flex flex-col justify-center px-4 py-8">
      <div className="max-w-md w-full mx-auto space-y-5">
        {/* Topo discreto da marca */}
        <div className="flex items-center justify-center gap-2.5">
          <div className="w-11 h-11 rounded-2xl bg-[#20382A] border border-[#354A37] flex items-center justify-center">
            <Sprout className="w-6 h-6 text-[#D9AD5B]" />
          </div>
          <span className="text-2xl font-bold text-[#F5F0E6]">Minha Safra</span>
        </div>

        <div className="bg-[#20382A] rounded-3xl p-5 sm:p-6 border-2 border-[#354A37] shadow-xl space-y-5">
          {/* Ícone e título conforme estado */}
          {accessStatus === 'email_nao_verificado' ? (
            <div className="text-center space-y-2">
              <div className="w-16 h-16 rounded-2xl bg-[#14251C] border-2 border-[#D9AD5B] flex items-center justify-center mx-auto">
                <MailCheck className="w-8 h-8 text-[#D9AD5B]" />
              </div>
              <h1 className="text-2xl font-bold text-[#F5F0E6]">
                Confirme seu e-mail
              </h1>
              <p className="text-sm sm:text-base text-[#D8CEB8] leading-relaxed">
                Para proteger sua conta, precisamos confirmar que este e-mail é mesmo seu.
              </p>
            </div>
          ) : (
            <div className="text-center space-y-2">
              <div className="w-16 h-16 rounded-2xl bg-[#14251C] border-2 border-[#C86F42] flex items-center justify-center mx-auto">
                <ShieldAlert className="w-8 h-8 text-[#C86F42]" />
              </div>
              <h1 className="text-2xl font-bold text-[#F5F0E6]">
                {accessStatus === 'bloqueado'
                  ? 'Acesso suspenso'
                  : accessStatus === 'erro_verificacao'
                  ? 'Não foi possível verificar agora'
                  : 'Acesso ainda não liberado'}
              </h1>
              <p className="text-sm sm:text-base text-[#D8CEB8] leading-relaxed">
                {accessStatus === 'bloqueado'
                  ? 'Este e-mail está temporariamente bloqueado ou teve a compra cancelada/reembolsada.'
                  : accessStatus === 'erro_verificacao'
                  ? accessErrorMessage || 'Confira seu sinal de internet e tente novamente.'
                  : 'Sua conta entrou certinho, mas este e-mail ainda não foi liberado para usar o Minha Safra.'}
              </p>
            </div>
          )}

          {/* E-mail conectado */}
          <div className="p-4 bg-[#14251C] rounded-2xl border border-[#354A37] text-center space-y-1">
            <span className="text-xs font-bold uppercase tracking-wider text-[#D8CEB8] block">
              E-mail conectado
            </span>
            <p className="text-base sm:text-lg font-bold text-[#D9AD5B] break-all">
              {emailUsuario || 'Não informado'}
            </p>
          </div>

          {/* Instruções claras para verificação de e-mail */}
          {accessStatus === 'email_nao_verificado' && (
            <div className="p-4 bg-[#14251C] rounded-2xl border border-[#354A37] space-y-2 text-sm sm:text-base text-[#D8CEB8]">
              <p className="font-bold text-[#F5F0E6]">Siga estes 3 passos simples:</p>
              <p>1. Abra o e-mail no seu celular (veja também no Lixo Eletrônico / Spam).</p>
              <p>2. Toque no link de confirmação enviado pelo Minha Safra.</p>
              <p>3. Volte aqui e toque em <strong className="text-[#F5F0E6]">Verificar novamente</strong>.</p>
            </div>
          )}

          {feedback && (
            <div
              className={`p-3.5 rounded-2xl border text-sm sm:text-base font-medium ${
                feedback.tipo === 'ok'
                  ? 'bg-[#14251C] border-[#22C55E]/60 text-[#4ADE80]'
                  : 'bg-[#14251C] border-[#DC4C4C]/60 text-[#EF4444]'
              }`}
            >
              {feedback.texto}
            </div>
          )}

          {/* Botões principais */}
          <div className="space-y-3">
            <button
              id="btn-verificar-novamente"
              type="button"
              onClick={handleVerificarNovamente}
              disabled={verificando}
              className="w-full min-h-[56px] py-3.5 px-5 bg-[#C86F42] hover:bg-[#b86134] disabled:opacity-60 text-[#F5F0E6] rounded-2xl font-bold text-base sm:text-lg shadow-md transition flex items-center justify-center gap-2.5"
            >
              <RefreshCw className={`w-5 h-5 ${verificando ? 'animate-spin' : ''}`} />
              <span>
                {verificando
                  ? 'Verificando...'
                  : accessStatus === 'email_nao_verificado'
                  ? 'Já confirmei meu e-mail'
                  : 'Verificar novamente'}
              </span>
            </button>

            {accessStatus === 'email_nao_verificado' && (
              <button
                id="btn-reenviar-verificacao"
                type="button"
                onClick={handleReenviarConfirmacao}
                disabled={reenviando}
                className="w-full min-h-[52px] py-3 px-4 bg-[#14251C] hover:bg-[#354A37] text-[#D9AD5B] border border-[#354A37] rounded-2xl font-bold text-base transition"
              >
                {reenviando ? 'Reenviando...' : 'Reenviar e-mail de confirmação'}
              </button>
            )}

            <a
              id="btn-pendente-whatsapp"
              href={whatsappUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="w-full min-h-[54px] py-3.5 px-5 bg-[#22C55E] hover:bg-[#1ea850] text-[#14251C] rounded-2xl font-extrabold text-base shadow-sm transition flex items-center justify-center gap-2.5"
            >
              <MessageCircle className="w-5 h-5 shrink-0" />
              <span>Falar com o suporte no WhatsApp</span>
            </a>

            <button
              id="btn-tentar-outro-email"
              type="button"
              onClick={() => void sair()}
              className="w-full min-h-[52px] py-3 px-4 bg-[#14251C] hover:bg-[#354A37] text-[#F5F0E6] border border-[#354A37] rounded-2xl font-bold text-base transition flex items-center justify-center gap-2"
            >
              <LogOut className="w-5 h-5 text-[#D8CEB8]" />
              <span>Tentar com outro e-mail</span>
            </button>
          </div>

          {/* Atalho direto ao Painel Admin caso já seja administrador verificado pelas regras */}
          {isAdmin && onAbrirPainelAdmin && (
            <div className="pt-2 border-t border-[#354A37]">
              <button
                id="btn-pendente-abrir-admin"
                type="button"
                onClick={onAbrirPainelAdmin}
                className="w-full min-h-[54px] py-3.5 px-4 bg-[#D9AD5B] hover:bg-[#c99b48] text-[#14251C] rounded-2xl font-extrabold text-base transition flex items-center justify-center gap-2 shadow-md"
              >
                <ShieldCheck className="w-5 h-5" />
                <span>Abrir Painel do Administrador</span>
              </button>
            </div>
          )}

          {/* Orientação segura ao administrador caso UID ainda não tenha sido cadastrado no Console */}
          {ehEmailAdminSemCadastroManual && (
            <div className="p-4 bg-[#14251C] rounded-2xl border-2 border-[#D9AD5B]/70 space-y-2.5 text-sm">
              <p className="font-bold text-[#D9AD5B] text-base">
                Cadastro manual do UID de Administrador
              </p>
              <p className="text-[#D8CEB8] leading-relaxed">
                Por segurança, o sistema bloqueou o autocadastro de administrador pela tela. Cadastre este UID uma única vez no Console do Firebase em <strong className="text-[#F5F0E6]">admins / {user?.uid}</strong>:
              </p>
              <div className="p-2.5 bg-[#20382A] rounded-xl border border-[#354A37] font-mono text-xs text-[#F5F0E6] break-all">
                {user?.uid}
              </div>
              <button
                type="button"
                onClick={handleCopiarUid}
                className="w-full min-h-[44px] py-2 px-3 bg-[#20382A] hover:bg-[#354A37] text-[#D9AD5B] border border-[#354A37] rounded-xl font-bold text-sm flex items-center justify-center gap-2"
              >
                {uidCopiado ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                <span>{uidCopiado ? 'UID copiado!' : 'Copiar meu UID'}</span>
              </button>
            </div>
          )}
        </div>

        <button
          id="btn-pendente-ajuda"
          type="button"
          onClick={() => setSuporteAberto(true)}
          className="w-full min-h-[50px] py-3 px-4 bg-[#20382A] hover:bg-[#354A37]/70 text-[#D8CEB8] rounded-2xl border border-[#354A37] font-bold text-base transition flex items-center justify-center gap-2"
        >
          <HelpCircle className="w-5 h-5 text-[#D9AD5B]" />
          <span>Ajuda e perguntas frequentes</span>
        </button>
      </div>

      <SuporteModal
        isOpen={suporteAberto}
        onClose={() => setSuporteAberto(false)}
        emailUsuario={emailUsuario}
      />
    </div>
  );
};
