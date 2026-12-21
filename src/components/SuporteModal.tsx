import React from 'react';
import { X, HelpCircle, MessageCircle, Mail, KeyRound, Wifi } from 'lucide-react';
import { APP_COMMERCE_CONFIG } from '../services/firebase';
import { construirUrlWhatsappSuporte } from '../services/accessService';

interface SuporteModalProps {
  isOpen: boolean;
  onClose: () => void;
  emailUsuario?: string | null;
}

export const SuporteModal: React.FC<SuporteModalProps> = ({
  isOpen,
  onClose,
  emailUsuario,
}) => {
  if (!isOpen) return null;

  const whatsappUrl = construirUrlWhatsappSuporte(emailUsuario);

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/80 backdrop-blur-xs p-0 sm:p-4">
      <div className="w-full max-w-md bg-[#20382A] rounded-t-3xl sm:rounded-3xl shadow-2xl border-2 border-[#354A37] overflow-hidden text-[#F5F0E6] max-h-[90vh] flex flex-col">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 bg-[#14251C] border-b border-[#354A37]">
          <div className="flex items-center gap-2.5">
            <HelpCircle className="w-6 h-6 text-[#D9AD5B]" />
            <h2 className="text-xl font-bold text-[#F5F0E6]">Ajuda e Suporte</h2>
          </div>
          <button
            id="btn-fechar-suporte"
            type="button"
            onClick={onClose}
            aria-label="Fechar ajuda"
            className="p-2.5 text-[#D8CEB8] hover:text-[#F5F0E6] rounded-xl bg-[#20382A] hover:bg-[#354A37] transition border border-[#354A37]"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Content */}
        <div className="p-5 overflow-y-auto space-y-4">
          <div className="p-4 bg-[#14251C] rounded-2xl border border-[#354A37] space-y-2">
            <div className="flex items-center gap-2 text-[#D9AD5B] font-bold text-base">
              <Mail className="w-5 h-5 shrink-0" />
              <span>Qual e-mail devo usar?</span>
            </div>
            <p className="text-sm sm:text-base text-[#D8CEB8] leading-relaxed">
              Entre usando o <strong className="text-[#F5F0E6]">mesmo e-mail informado na compra</strong>. Se você usa Gmail no celular, pode tocar em <strong className="text-[#F5F0E6]">Entrar com Google</strong>.
            </p>
          </div>

          <div className="p-4 bg-[#14251C] rounded-2xl border border-[#354A37] space-y-2">
            <div className="flex items-center gap-2 text-[#D9AD5B] font-bold text-base">
              <KeyRound className="w-5 h-5 shrink-0" />
              <span>Não uso conta Google (iPhone, Hotmail, Yahoo)</span>
            </div>
            <p className="text-sm sm:text-base text-[#D8CEB8] leading-relaxed">
              Toque em <strong className="text-[#F5F0E6]">Primeiro acesso</strong>, digite seu e-mail e crie uma senha de 6 letras ou números. Depois, abra seu e-mail e toque no link de confirmação (olhe também no Lixo Eletrônico / Spam).
            </p>
          </div>

          <div className="p-4 bg-[#14251C] rounded-2xl border border-[#354A37] space-y-2">
            <div className="flex items-center gap-2 text-[#D9AD5B] font-bold text-base">
              <Wifi className="w-5 h-5 shrink-0" />
              <span>Preciso de internet para usar?</span>
            </div>
            <p className="text-sm sm:text-base text-[#D8CEB8] leading-relaxed">
              Sim. É preciso conexão com a internet para entrar na sua conta e salvar ou consultar seus dados na nuvem. Se ficar sem sinal, basta reconectar para continuar.
            </p>
          </div>

          <a
            id="btn-suporte-whatsapp-modal"
            href={whatsappUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="w-full min-h-[56px] py-3.5 px-5 bg-[#22C55E] hover:bg-[#1ea850] text-[#14251C] rounded-2xl font-extrabold text-base shadow-md transition flex items-center justify-center gap-2.5"
          >
            <MessageCircle className="w-6 h-6 shrink-0" />
            <span>Falar no WhatsApp ({APP_COMMERCE_CONFIG.supportWhatsappDisplay})</span>
          </a>

          <button
            type="button"
            onClick={onClose}
            className="w-full min-h-[50px] py-3 bg-[#14251C] hover:bg-[#354A37] text-[#F5F0E6] border border-[#354A37] rounded-2xl font-bold text-base transition"
          >
            Voltar
          </button>
        </div>
      </div>
    </div>
  );
};
