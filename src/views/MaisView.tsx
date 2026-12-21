import React, { useRef, useState } from 'react';
import {
  Sprout,
  Download,
  Upload,
  Info,
  Trash2,
  CheckCircle2,
  AlertTriangle,
  FileText,
  ChevronRight,
  ShieldCheck,
  Wifi,
  MessageCircle,
  Calculator,
  LogOut,
  HelpCircle,
  UserCheck,
} from 'lucide-react';
import { Safra } from '../types';
import { PWAInstallButton } from '../components/PWAInstallButton';
import { useAuth } from '../contexts/AuthContext';
import { SuporteModal } from '../components/SuporteModal';

interface MaisViewProps {
  safraAtiva: Safra | null;
  onOpenSafras: () => void;
  onExportarBackup: () => void;
  onImportarBackup: (jsonContent: string) => { success: boolean; message: string } | Promise<{ success: boolean; message: string }>;
  onApagarTodosDados: () => void | Promise<void>;
  onAbrirOnboarding: () => void;
  onAbrirRelatorioWhatsapp: () => void;
  onAbrirCalculadoraLucros: () => void;
  onAbrirPainelAdmin?: () => void;
  temDadosLocaisParaImportar?: boolean;
  onAbrirMigracaoLocal?: () => void;
}

export const MaisView: React.FC<MaisViewProps> = ({
  safraAtiva,
  onOpenSafras,
  onExportarBackup,
  onImportarBackup,
  onApagarTodosDados,
  onAbrirOnboarding,
  onAbrirRelatorioWhatsapp,
  onAbrirCalculadoraLucros,
  onAbrirPainelAdmin,
  temDadosLocaisParaImportar = false,
  onAbrirMigracaoLocal,
}) => {
  const { user, isAdmin, sair } = useAuth();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [feedback, setFeedback] = useState<{ tipo: 'sucesso' | 'erro'; texto: string } | null>(null);
  const [modalConfirmarApagar, setModalConfirmarApagar] = useState(false);
  const [modalSobre, setModalSobre] = useState(false);
  const [modalSuporte, setModalSuporte] = useState(false);
  const [modalConfirmarSair, setModalConfirmarSair] = useState(false);
  const [processando, setProcessando] = useState(false);

  const handleArquivoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = async event => {
      const content = event.target?.result as string;
      if (content) {
        setProcessando(true);
        try {
          const resultado = await onImportarBackup(content);
          if (resultado.success) {
            setFeedback({ tipo: 'sucesso', texto: resultado.message });
          } else {
            setFeedback({ tipo: 'erro', texto: resultado.message });
          }
        } catch (err) {
          setFeedback({
            tipo: 'erro',
            texto:
              err instanceof Error && err.message
                ? err.message
                : 'Não foi possível restaurar o backup agora. Confira sua internet e tente novamente.',
          });
        } finally {
          setProcessando(false);
          setTimeout(() => setFeedback(null), 4500);
        }
      }
    };
    reader.readAsText(file);
    // Limpa o input para permitir selecionar o mesmo arquivo novamente se quiser
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  return (
    <div className="space-y-5 pb-12">
      {/* Title */}
      <div className="bg-[#20382A] rounded-3xl p-5 sm:p-6 shadow-sm border border-[#354A37] text-[#F5F0E6]">
        <h2 className="text-2xl font-bold text-[#F5F0E6]">
          Ajustes & Dados
        </h2>
        <p className="text-sm sm:text-base text-[#D8CEB8] mt-1 font-medium">
          Gerencie suas safras, faça cópias de segurança (backup) ou restaure dados.
        </p>
      </div>

      {/* Feedback banner */}
      {feedback && (
        <div
          className={`p-4 rounded-2xl flex items-center gap-3 font-bold text-sm sm:text-base animate-in fade-in ${
            feedback.tipo === 'sucesso'
              ? 'bg-[#20382A] text-[#4ADE80] border-2 border-[#22C55E]/60'
              : 'bg-[#20382A] text-[#EF4444] border-2 border-[#DC4C4C]/60'
          }`}
        >
          {feedback.tipo === 'sucesso' ? (
            <CheckCircle2 className="w-6 h-6 text-[#22C55E] shrink-0" />
          ) : (
            <AlertTriangle className="w-6 h-6 text-[#EF4444] shrink-0" />
          )}
          <span>{feedback.texto}</span>
        </div>
      )}

      {/* PWA Install Card inside Settings */}
      <PWAInstallButton variant="card" />

      {/* Minha Conta e Acesso */}
      <div className="bg-[#20382A] rounded-3xl p-4 sm:p-5 shadow-sm border-2 border-[#354A37] space-y-3.5 text-[#F5F0E6]">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-11 h-11 rounded-2xl bg-[#14251C] border border-[#22C55E]/50 text-[#4ADE80] flex items-center justify-center shrink-0">
              <UserCheck className="w-6 h-6" />
            </div>
            <div className="min-w-0">
              <p className="text-xs font-bold uppercase tracking-wider text-[#D8CEB8]">
                Minha Conta
              </p>
              <p className="font-bold text-[#F5F0E6] text-sm sm:text-base truncate">
                {user?.email || 'Conectado'}
              </p>
            </div>
          </div>
          <span className="px-2.5 py-1 rounded-xl bg-[#22C55E]/20 border border-[#22C55E]/40 text-[#4ADE80] text-xs font-bold shrink-0">
            Vitalício
          </span>
        </div>

        <div className="grid grid-cols-2 gap-2.5">
          <button
            id="btn-mais-ajuda-suporte"
            type="button"
            onClick={() => setModalSuporte(true)}
            className="min-h-[48px] py-2.5 px-3 bg-[#14251C] hover:bg-[#354A37] text-[#F5F0E6] rounded-xl border border-[#354A37] font-bold text-sm flex items-center justify-center gap-2 transition"
          >
            <HelpCircle className="w-4 h-4 text-[#D9AD5B]" />
            <span>Ajuda / Suporte</span>
          </button>

          <button
            id="btn-mais-sair"
            type="button"
            onClick={() => setModalConfirmarSair(true)}
            className="min-h-[48px] py-2.5 px-3 bg-[#14251C] hover:bg-[#DC4C4C]/20 text-[#F5F0E6] hover:text-[#EF4444] rounded-xl border border-[#354A37] hover:border-[#DC4C4C]/50 font-bold text-sm flex items-center justify-center gap-2 transition"
          >
            <LogOut className="w-4 h-4 text-[#C86F42]" />
            <span>Sair da conta</span>
          </button>
        </div>

        {isAdmin && onAbrirPainelAdmin && (
          <button
            id="btn-mais-painel-admin"
            type="button"
            onClick={onAbrirPainelAdmin}
            className="w-full min-h-[50px] py-3 px-4 bg-[#D9AD5B] hover:bg-[#c99b48] text-[#14251C] rounded-2xl font-extrabold text-sm sm:text-base flex items-center justify-center gap-2 shadow-sm transition"
          >
            <ShieldCheck className="w-5 h-5" />
            <span>Painel do Administrador (Liberações)</span>
          </button>
        )}
      </div>

      {/* Menu Options Group */}
      <div className="bg-[#20382A] rounded-3xl p-2.5 shadow-sm border border-[#354A37] divide-y divide-[#354A37] text-[#F5F0E6]">
        {/* Minhas Safras */}
        <button
          id="btn-menu-minhas-safras"
          onClick={onOpenSafras}
          className="w-full p-4 flex items-center justify-between hover:bg-[#14251C]/60 transition rounded-2xl text-left min-h-[64px]"
        >
          <div className="flex items-center gap-4">
            <div className="w-12 h-12 rounded-2xl bg-[#14251C] border border-[#354A37] text-[#D9AD5B] flex items-center justify-center text-2xl shrink-0">
              <Sprout className="w-6 h-6 text-[#D9AD5B]" />
            </div>
            <div>
              <p className="font-bold text-[#F5F0E6] text-base">
                Minhas Safras
              </p>
              <p className="text-sm text-[#D8CEB8]">
                Safra atual: <strong className="text-[#D9AD5B]">{safraAtiva?.nome || 'Principal'}</strong>
              </p>
            </div>
          </div>
          <ChevronRight className="w-5 h-5 text-[#D8CEB8]" />
        </button>

        {/* Relatórios no WhatsApp */}
        <button
          id="btn-menu-relatorio-whatsapp"
          onClick={onAbrirRelatorioWhatsapp}
          className="w-full p-4 flex items-center justify-between hover:bg-[#14251C]/60 transition rounded-2xl text-left min-h-[64px]"
        >
          <div className="flex items-center gap-4">
            <div className="w-12 h-12 rounded-2xl bg-[#14251C] border border-[#22C55E]/50 text-[#22C55E] flex items-center justify-center text-2xl shrink-0">
              <MessageCircle className="w-6 h-6 text-[#22C55E]" />
            </div>
            <div>
              <p className="font-bold text-[#F5F0E6] text-base">
                Relatórios no WhatsApp
              </p>
              <p className="text-sm text-[#D8CEB8]">
                Enviar resumo financeiro ou proposta de venda
              </p>
            </div>
          </div>
          <span className="px-3 py-1.5 bg-[#14251C] border border-[#22C55E]/50 text-[#4ADE80] text-sm font-bold rounded-xl">
            Enviar
          </span>
        </button>

        {/* Calculadora de Lucros */}
        <button
          id="btn-menu-calculadora-lucros"
          onClick={onAbrirCalculadoraLucros}
          className="w-full p-4 flex items-center justify-between hover:bg-[#14251C]/60 transition rounded-2xl text-left min-h-[64px]"
        >
          <div className="flex items-center gap-4">
            <div className="w-12 h-12 rounded-2xl bg-[#14251C] border border-[#D9AD5B]/50 text-[#D9AD5B] flex items-center justify-center text-2xl shrink-0">
              <Calculator className="w-6 h-6 text-[#D9AD5B]" />
            </div>
            <div>
              <p className="font-bold text-[#F5F0E6] text-base">
                Calculadora de Lucros
              </p>
              <p className="text-sm text-[#D8CEB8]">
                Simular preços, margem e ponto de equilíbrio
              </p>
            </div>
          </div>
          <span className="px-3 py-1.5 bg-[#14251C] border border-[#354A37] text-[#D9AD5B] text-sm font-bold rounded-xl">
            Simular
          </span>
        </button>

        {/* Exportar Backup */}
        <button
          id="btn-menu-exportar-backup"
          onClick={onExportarBackup}
          className="w-full p-4 flex items-center justify-between hover:bg-[#14251C]/60 transition rounded-2xl text-left min-h-[64px]"
        >
          <div className="flex items-center gap-4">
            <div className="w-12 h-12 rounded-2xl bg-[#14251C] border border-[#354A37] text-[#D9AD5B] flex items-center justify-center text-2xl shrink-0">
              <Download className="w-6 h-6 text-[#D9AD5B]" />
            </div>
            <div>
              <p className="font-bold text-[#F5F0E6] text-base">
                Salvar Cópia dos Dados (Backup)
              </p>
              <p className="text-sm text-[#D8CEB8]">
                Baixar arquivo com todos os seus gastos e vendas
              </p>
            </div>
          </div>
          <span className="px-3 py-1.5 bg-[#14251C] border border-[#354A37] text-[#D9AD5B] text-sm font-bold rounded-xl">
            Salvar
          </span>
        </button>

        {/* Importar Backup */}
        <button
          id="btn-menu-importar-backup"
          onClick={() => fileInputRef.current?.click()}
          className="w-full p-4 flex items-center justify-between hover:bg-[#14251C]/60 transition rounded-2xl text-left min-h-[64px]"
        >
          <div className="flex items-center gap-4">
            <div className="w-12 h-12 rounded-2xl bg-[#14251C] border border-[#354A37] text-[#D8CEB8] flex items-center justify-center text-2xl shrink-0">
              <Upload className="w-6 h-6 text-[#D8CEB8]" />
            </div>
            <div>
              <p className="font-bold text-[#F5F0E6] text-base">
                Restaurar Dados (Importar)
              </p>
              <p className="text-sm text-[#D8CEB8]">
                Recuperar dados a partir de um arquivo salvo
              </p>
            </div>
          </div>
          <span className="px-3 py-1.5 bg-[#14251C] border border-[#354A37] text-[#D8CEB8] text-sm font-bold rounded-xl">
            Abrir
          </span>
        </button>

        {/* Importar dados antigos do aparelho (Etapa 4) */}
        {temDadosLocaisParaImportar && onAbrirMigracaoLocal && (
          <button
            id="btn-menu-importar-dados-aparelho"
            type="button"
            onClick={onAbrirMigracaoLocal}
            className="w-full p-4 flex items-center justify-between hover:bg-[#14251C]/60 transition rounded-2xl text-left min-h-[64px]"
          >
            <div className="flex items-center gap-4">
              <div className="w-12 h-12 rounded-2xl bg-[#14251C] border border-[#D9AD5B]/60 text-[#D9AD5B] flex items-center justify-center shrink-0">
                <Upload className="w-6 h-6 text-[#D9AD5B]" />
              </div>
              <div>
                <p className="font-bold text-[#F5F0E6] text-base">
                  Importar dados antigos do aparelho
                </p>
                <p className="text-sm text-[#D8CEB8]">
                  Copiar registros salvos localmente para esta conta
                </p>
              </div>
            </div>
            <span className="px-3 py-1.5 bg-[#14251C] border border-[#D9AD5B]/50 text-[#D9AD5B] text-sm font-bold rounded-xl shrink-0">
              Trazer
            </span>
          </button>
        )}

        {/* Input file invisível */}
        <input
          ref={fileInputRef}
          type="file"
          accept=".json,application/json"
          onChange={handleArquivoUpload}
          className="hidden"
        />

        {/* Como usar / Guia Rápido */}
        <button
          id="btn-menu-onboarding"
          onClick={onAbrirOnboarding}
          className="w-full p-4 flex items-center justify-between hover:bg-[#14251C]/60 transition rounded-2xl text-left min-h-[64px]"
        >
          <div className="flex items-center gap-4">
            <div className="w-12 h-12 rounded-2xl bg-[#14251C] border border-[#354A37] text-[#D9AD5B] flex items-center justify-center text-2xl shrink-0">
              <FileText className="w-6 h-6 text-[#D9AD5B]" />
            </div>
            <div>
              <p className="font-bold text-[#F5F0E6] text-base">
                Como usar o Minha Safra
              </p>
              <p className="text-sm text-[#D8CEB8]">
                Ver passo a passo de funcionamento simples
              </p>
            </div>
          </div>
          <ChevronRight className="w-5 h-5 text-[#D8CEB8]" />
        </button>

        {/* Sobre o Minha Safra */}
        <button
          id="btn-menu-sobre"
          onClick={() => setModalSobre(true)}
          className="w-full p-4 flex items-center justify-between hover:bg-[#14251C]/60 transition rounded-2xl text-left min-h-[64px]"
        >
          <div className="flex items-center gap-4">
            <div className="w-12 h-12 rounded-2xl bg-[#14251C] border border-[#354A37] text-[#D8CEB8] flex items-center justify-center text-2xl shrink-0">
              <Info className="w-6 h-6 text-[#D8CEB8]" />
            </div>
            <div>
              <p className="font-bold text-[#F5F0E6] text-base">
                Sobre o Minha Safra
              </p>
              <p className="text-sm text-[#D8CEB8]">
                Sua produção. Seus números. Seu resultado.
              </p>
            </div>
          </div>
          <ChevronRight className="w-5 h-5 text-[#D8CEB8]" />
        </button>

        {/* Apagar meus dados */}
        <button
          id="btn-menu-apagar-dados"
          onClick={() => setModalConfirmarApagar(true)}
          className="w-full p-4 flex items-center justify-between hover:bg-[#14251C]/60 transition rounded-2xl text-left min-h-[64px]"
        >
          <div className="flex items-center gap-4">
            <div className="w-12 h-12 rounded-2xl bg-[#14251C] border border-[#DC4C4C]/50 text-[#EF4444] flex items-center justify-center text-2xl shrink-0">
              <Trash2 className="w-6 h-6 text-[#EF4444]" />
            </div>
            <div>
              <p className="font-bold text-[#EF4444] text-base">
                Apagar todos os dados
              </p>
              <p className="text-sm text-[#D8CEB8]">
                Limpar todos os registros e recomeçar do zero
              </p>
            </div>
          </div>
          <ChevronRight className="w-5 h-5 text-[#EF4444]" />
        </button>
      </div>

      {/* Security & Cloud Guarantee Note */}
      <div className="p-4 sm:p-5 bg-[#14251C] rounded-3xl border border-[#354A37] text-sm text-[#D8CEB8] space-y-2">
        <div className="flex items-center gap-2 text-[#D9AD5B] font-bold text-base">
          <ShieldCheck className="w-5 h-5 text-[#D9AD5B]" />
          <span>Dados Protegidos na Sua Conta</span>
        </div>
        <p className="text-base leading-relaxed text-[#F5F0E6] font-medium">
          Seus registros são salvos na sua conta na nuvem, separados exclusivamente para você. Para abrir o aplicativo e carregar seus dados, é preciso internet. Você pode baixar cópias de segurança (backup) quando quiser.
        </p>
        <p className="text-xs text-[#D8CEB8]">
          Os registros antigos salvos neste aparelho continuam preservados e não são apagados automaticamente.
        </p>
      </div>

      {/* Modal Sobre */}
      {modalSobre && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-xs p-4">
          <div className="w-full max-w-sm bg-[#20382A] rounded-3xl p-6 shadow-2xl border border-[#354A37] space-y-4 text-[#F5F0E6]">
            <div className="flex items-center gap-3 pb-3 border-b border-[#354A37]">
              <div className="w-12 h-12 rounded-2xl bg-[#14251C] border border-[#354A37] text-[#D9AD5B] flex items-center justify-center text-2xl">
                🌱
              </div>
              <div>
                <h3 className="text-xl font-bold text-[#F5F0E6]">
                  Minha Safra
                </h3>
                <p className="text-sm text-[#D9AD5B] font-bold">
                  Sua produção. Seus números. Seu resultado.
                </p>
              </div>
            </div>

            <div className="space-y-3 text-sm text-[#D8CEB8] leading-relaxed">
              <p>
                O <strong className="text-[#F5F0E6]">Minha Safra</strong> foi desenvolvido sob medida para pequenos e médios produtores rurais que buscam clareza financeira sem complicações.
              </p>
              <div className="p-3.5 bg-[#14251C] rounded-xl border border-[#354A37] space-y-1.5 font-medium text-[#F5F0E6]">
                <p>✓ Dados na nuvem, separados por conta</p>
                <p>✓ Acesso liberado para o e-mail da compra</p>
                <p>✓ Cálculo automático de custo e lucro</p>
                <p>✓ Cotação e relatório fácil para WhatsApp</p>
              </div>
              <p className="text-xs text-[#D8CEB8]">
                Versão 1.0 (PWA Mobile-First) • Feito para o agricultor brasileiro 🇧🇷
              </p>
            </div>

            <button
              id="btn-fechar-modal-sobre"
              onClick={() => setModalSobre(false)}
              className="w-full py-3.5 bg-[#C86F42] hover:bg-[#C86F42]/90 text-[#F5F0E6] rounded-xl font-bold text-base transition shadow-sm min-h-[52px]"
            >
              FECHAR
            </button>
          </div>
        </div>
      )}

      {/* Modal Confirmar Apagar */}
      {modalConfirmarApagar && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-xs p-4">
          <div className="w-full max-w-sm bg-[#20382A] rounded-3xl p-6 shadow-2xl border-2 border-[#DC4C4C]/60 text-center space-y-4 text-[#F5F0E6]">
            <div className="w-16 h-16 rounded-2xl bg-[#14251C] border-2 border-[#DC4C4C]/60 text-[#EF4444] flex items-center justify-center mx-auto shadow-inner text-3xl">
              <Trash2 className="w-8 h-8" />
            </div>

            <div>
              <h3 className="text-xl sm:text-2xl font-bold text-[#F5F0E6]">
                Apagar todos os dados?
              </h3>
              <p className="text-sm text-[#D8CEB8] mt-2 leading-relaxed">
                Tem certeza? Todos os gastos, vendas, produções e safras salvos na nuvem desta conta serão excluídos permanentemente. Os dados antigos deste aparelho não são apagados.
              </p>
              <p className="text-sm text-[#D9AD5B] font-bold bg-[#14251C] p-3 rounded-xl border border-[#354A37] mt-3">
                💡 Dica: Se quiser guardar uma cópia antes, clique em Cancelar e use "Salvar Cópia dos Dados (Backup)".
              </p>
            </div>

            <div className="grid grid-cols-2 gap-3 pt-2">
              <button
                id="btn-cancelar-apagar-todos"
                disabled={processando}
                onClick={() => setModalConfirmarApagar(false)}
                className="py-3.5 bg-[#14251C] text-[#F5F0E6] border border-[#354A37] rounded-xl font-bold text-base hover:bg-[#354A37] disabled:opacity-60 transition min-h-[52px]"
              >
                Cancelar
              </button>
              <button
                id="btn-confirmar-apagar-todos"
                disabled={processando}
                onClick={async () => {
                  setProcessando(true);
                  try {
                    await onApagarTodosDados();
                    setModalConfirmarApagar(false);
                    setFeedback({ tipo: 'sucesso', texto: 'Dados da conta limpos com sucesso.' });
                  } catch (err) {
                    setModalConfirmarApagar(false);
                    setFeedback({
                      tipo: 'erro',
                      texto:
                        err instanceof Error && err.message
                          ? err.message
                          : 'Não foi possível apagar os dados agora. Confira sua internet e tente novamente.',
                    });
                  } finally {
                    setProcessando(false);
                    setTimeout(() => setFeedback(null), 4500);
                  }
                }}
                className="py-3.5 bg-[#DC4C4C] hover:bg-[#DC4C4C]/90 disabled:opacity-60 text-white rounded-xl font-bold text-base shadow-md transition min-h-[52px] flex items-center justify-center gap-1.5"
              >
                <span>{processando ? '⏳' : '🗑️'}</span>
                <span>{processando ? 'Apagando...' : 'Sim, apagar tudo'}</span>
              </button>
            </div>
          </div>
        </div>
      )}
      {/* Modal Confirmar Sair */}
      {modalConfirmarSair && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-xs p-4">
          <div className="w-full max-w-sm bg-[#20382A] rounded-3xl p-6 shadow-2xl border-2 border-[#354A37] text-center space-y-4 text-[#F5F0E6]">
            <div className="w-14 h-14 rounded-2xl bg-[#14251C] border border-[#354A37] text-[#D9AD5B] flex items-center justify-center mx-auto">
              <LogOut className="w-7 h-7" />
            </div>
            <div>
              <h3 className="text-xl font-bold text-[#F5F0E6]">Sair da sua conta?</h3>
              <p className="text-sm text-[#D8CEB8] mt-2 leading-relaxed">
                Você voltará para a tela de entrada. Seus dados na nuvem ficam protegidos na sua conta e os registros antigos do aparelho continuam preservados.
              </p>
            </div>
            <div className="grid grid-cols-2 gap-3 pt-1">
              <button
                type="button"
                onClick={() => setModalConfirmarSair(false)}
                className="min-h-[50px] py-3 bg-[#14251C] text-[#F5F0E6] border border-[#354A37] rounded-xl font-bold text-base"
              >
                Cancelar
              </button>
              <button
                id="btn-confirmar-sair-conta"
                type="button"
                onClick={() => {
                  setModalConfirmarSair(false);
                  void sair();
                }}
                className="min-h-[50px] py-3 bg-[#C86F42] hover:bg-[#b86134] text-[#F5F0E6] rounded-xl font-bold text-base"
              >
                Sim, sair
              </button>
            </div>
          </div>
        </div>
      )}

      <SuporteModal
        isOpen={modalSuporte}
        onClose={() => setModalSuporte(false)}
        emailUsuario={user?.email}
      />
    </div>
  );
};
