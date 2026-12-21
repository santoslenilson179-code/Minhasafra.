import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  CloudUpload,
  Loader2,
  ShieldCheck,
  Smartphone,
} from 'lucide-react';
import {
  DadosLocaisLeitura,
  ProgressoMigracao,
  ResultadoMigracaoLocal,
  executarMigracaoLocalFirestore,
} from '../services/localMigration';
import { traduzirErroNuvem } from '../services/cloudStorage';

interface MigracaoLocalModalProps {
  isOpen: boolean;
  uid: string;
  emailUsuario: string;
  dadosLocais: DadosLocaisLeitura;
  nuvemJaTinhaDados: boolean;
  onAgoraNao: () => void;
  onConcluido: () => Promise<void> | void;
}

type EstadoModal = 'confirmar' | 'importando' | 'sucesso' | 'erro';

export const MigracaoLocalModal: React.FC<MigracaoLocalModalProps> = ({
  isOpen,
  uid,
  emailUsuario,
  dadosLocais,
  nuvemJaTinhaDados,
  onAgoraNao,
  onConcluido,
}) => {
  const [estado, setEstado] = useState<EstadoModal>('confirmar');
  const [progresso, setProgresso] = useState<ProgressoMigracao | null>(null);
  const [resultado, setResultado] = useState<ResultadoMigracaoLocal | null>(null);
  const [mensagemErro, setMensagemErro] = useState<string>('');

  useEffect(() => {
    if (isOpen) {
      setEstado('confirmar');
      setProgresso(null);
      setResultado(null);
      setMensagemErro('');
    }
  }, [isOpen, uid]);

  if (!isOpen) return null;

  const { safras, gastos, vendas, producoes } = dadosLocais.contagensEncontradas;
  const emailExibicao = emailUsuario.trim() || 'sua conta conectada';

  const handleImportar = async () => {
    setEstado('importando');
    setMensagemErro('');
    setProgresso({
      etapa: 'enviando',
      loteAtual: 1,
      totalLotes: 1,
      enviados: 0,
      totalOperacoes: safras + gastos + vendas + producoes,
    });

    try {
      const res = await executarMigracaoLocalFirestore({
        uid,
        email: emailUsuario,
        dadosLocais,
        onProgresso: info => setProgresso(info),
      });

      if (res.cancelado) {
        onAgoraNao();
        return;
      }

      setResultado(res);

      if (res.sucesso) {
        setEstado('sucesso');
      } else {
        setMensagemErro(traduzirErroNuvem(res.erroBruto));
        setEstado('erro');
      }
    } catch (error) {
      setMensagemErro(traduzirErroNuvem(error));
      setResultado(null);
      setEstado('erro');
    }
  };

  const totalEnviados = resultado
    ? resultado.enviados.safras +
      resultado.enviados.gastos +
      resultado.enviados.vendas +
      resultado.enviados.producoes
    : 0;

  return (
    <div
      id="modal-migracao-local"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 backdrop-blur-xs p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="titulo-migracao-local"
    >
      <div className="w-full max-w-sm bg-[#20382A] rounded-3xl p-5 sm:p-6 shadow-2xl border-2 border-[#354A37] text-[#F5F0E6] space-y-4 my-auto">
        {/* Cabeçalho */}
        <div className="flex items-center gap-3 pb-3 border-b border-[#354A37]">
          <div
            className={`w-12 h-12 rounded-2xl border flex items-center justify-center shrink-0 ${
              estado === 'sucesso'
                ? 'bg-[#14251C] border-[#22C55E]/60 text-[#4ADE80]'
                : estado === 'erro'
                  ? 'bg-[#14251C] border-[#DC4C4C]/60 text-[#EF4444]'
                  : 'bg-[#14251C] border-[#D9AD5B]/60 text-[#D9AD5B]'
            }`}
          >
            {estado === 'sucesso' ? (
              <CheckCircle2 className="w-6 h-6" />
            ) : estado === 'erro' ? (
              <AlertTriangle className="w-6 h-6" />
            ) : estado === 'importando' ? (
              <Loader2 className="w-6 h-6 animate-spin" />
            ) : (
              <Smartphone className="w-6 h-6" />
            )}
          </div>
          <div>
            <h3 id="titulo-migracao-local" className="text-lg sm:text-xl font-bold text-[#F5F0E6] leading-tight">
              {estado === 'sucesso'
                ? 'Importação concluída'
                : estado === 'erro'
                  ? 'Não foi possível concluir'
                  : estado === 'importando'
                    ? 'Importando seus dados...'
                    : 'Encontramos dados neste aparelho'}
            </h3>
            <p className="text-xs sm:text-sm text-[#D8CEB8]">
              {estado === 'sucesso'
                ? 'Backup local mantido em segurança'
                : estado === 'importando'
                  ? 'Mantenha o aplicativo aberto'
                  : 'Cópia opcional para a nuvem'}
            </p>
          </div>
        </div>

        {/* CONFIRMAÇÃO */}
        {estado === 'confirmar' && (
          <div className="space-y-3.5">
            <p className="text-sm sm:text-base text-[#F5F0E6] leading-relaxed">
              Quer copiar os registros antigos salvos neste aparelho para a conta abaixo?
            </p>

            {/* Conta de destino destacada */}
            <div className="p-3.5 bg-[#14251C] rounded-2xl border-2 border-[#D9AD5B]/60 space-y-1">
              <p className="text-xs font-bold uppercase tracking-wider text-[#D9AD5B]">
                Conta que receberá os dados
              </p>
              <p
                id="migracao-email-destino"
                className="text-sm sm:text-base font-bold text-[#F5F0E6] break-all"
              >
                {emailExibicao}
              </p>
              <p className="text-xs text-[#D8CEB8] leading-snug pt-0.5">
                Se mais de uma pessoa usa este celular, confira o e-mail antes de confirmar.
              </p>
            </div>

            {/* Contagens encontradas */}
            <div className="grid grid-cols-2 gap-2.5 text-center">
              <div className="p-3 bg-[#14251C] rounded-2xl border border-[#354A37]">
                <p className="text-2xl font-extrabold text-[#D9AD5B]">{safras}</p>
                <p className="text-xs font-bold text-[#D8CEB8]">
                  {safras === 1 ? 'Safra' : 'Safras'}
                </p>
              </div>
              <div className="p-3 bg-[#14251C] rounded-2xl border border-[#354A37]">
                <p className="text-2xl font-extrabold text-[#F5F0E6]">{gastos}</p>
                <p className="text-xs font-bold text-[#D8CEB8]">
                  {gastos === 1 ? 'Gasto' : 'Gastos'}
                </p>
              </div>
              <div className="p-3 bg-[#14251C] rounded-2xl border border-[#354A37]">
                <p className="text-2xl font-extrabold text-[#4ADE80]">{vendas}</p>
                <p className="text-xs font-bold text-[#D8CEB8]">
                  {vendas === 1 ? 'Venda' : 'Vendas'}
                </p>
              </div>
              <div className="p-3 bg-[#14251C] rounded-2xl border border-[#354A37]">
                <p className="text-2xl font-extrabold text-[#C86F42]">{producoes}</p>
                <p className="text-xs font-bold text-[#D8CEB8]">
                  {producoes === 1 ? 'Produção' : 'Produções'}
                </p>
              </div>
            </div>

            {/* Avisos de segurança */}
            <div className="p-3 bg-[#14251C] rounded-2xl border border-[#354A37] flex items-start gap-2.5 text-xs sm:text-sm text-[#D8CEB8] leading-snug">
              <ShieldCheck className="w-5 h-5 text-[#4ADE80] shrink-0 mt-0.5" />
              <div className="space-y-1">
                <p className="text-[#F5F0E6] font-medium">
                  Os dados serão apenas <strong>copiados</strong>. Nada será apagado deste aparelho.
                </p>
                {nuvemJaTinhaDados && (
                  <p>
                    Sua conta já tem registros na nuvem. Vamos somar os dados antigos sem substituir o que já existe lá.
                  </p>
                )}
              </div>
            </div>

            <div className="space-y-2.5 pt-1">
              <button
                id="btn-migracao-importar"
                type="button"
                onClick={() => void handleImportar()}
                className="w-full min-h-[54px] py-3 px-4 bg-[#C86F42] hover:bg-[#b86134] text-[#F5F0E6] rounded-2xl font-bold text-base flex items-center justify-center gap-2 shadow-md transition"
              >
                <CloudUpload className="w-5 h-5" />
                <span>Importar para minha conta</span>
              </button>
              <button
                id="btn-migracao-agora-nao"
                type="button"
                onClick={onAgoraNao}
                className="w-full min-h-[50px] py-3 px-4 bg-[#14251C] hover:bg-[#354A37] text-[#D8CEB8] rounded-2xl font-bold text-base border border-[#354A37] transition"
              >
                Agora não
              </button>
            </div>
          </div>
        )}

        {/* IMPORTANDO */}
        {estado === 'importando' && (
          <div className="py-4 text-center space-y-3">
            <p className="text-base font-bold text-[#F5F0E6]">
              {progresso?.etapa === 'finalizando'
                ? 'Finalizando e conferindo sua conta...'
                : progresso && progresso.totalLotes > 1
                  ? `Enviando parte ${progresso.loteAtual} de ${progresso.totalLotes}...`
                  : 'Copiando seus registros para a nuvem...'}
            </p>
            <p className="text-sm text-[#D8CEB8]">
              Destino: <strong className="text-[#F5F0E6] break-all">{emailExibicao}</strong>
            </p>
            <p className="text-xs text-[#D8CEB8]">
              Não feche o aplicativo até terminar.
            </p>
          </div>
        )}

        {/* SUCESSO */}
        {estado === 'sucesso' && resultado && (
          <div className="space-y-3.5">
            <p className="text-sm sm:text-base text-[#F5F0E6] leading-relaxed">
              Seus registros foram copiados com segurança para{' '}
              <strong className="text-[#D9AD5B] break-all">{emailExibicao}</strong>.
            </p>

            <div className="p-3.5 bg-[#14251C] rounded-2xl border border-[#22C55E]/40 space-y-1.5 text-sm text-[#F5F0E6]">
              <p>✓ {resultado.enviados.safras} {resultado.enviados.safras === 1 ? 'safra enviada' : 'safras enviadas'}</p>
              <p>✓ {resultado.enviados.gastos} {resultado.enviados.gastos === 1 ? 'gasto enviado' : 'gastos enviados'}</p>
              <p>✓ {resultado.enviados.vendas} {resultado.enviados.vendas === 1 ? 'venda enviada' : 'vendas enviadas'}</p>
              <p>✓ {resultado.enviados.producoes} {resultado.enviados.producoes === 1 ? 'produção enviada' : 'produções enviadas'}</p>
            </div>

            {(resultado.jaExistentes > 0 || resultado.conflitos > 0 || resultado.ignorados > 0) && (
              <div className="p-3 bg-[#14251C] rounded-2xl border border-[#354A37] space-y-1 text-xs sm:text-sm text-[#D8CEB8]">
                {resultado.jaExistentes > 0 && (
                  <p>• {resultado.jaExistentes} {resultado.jaExistentes === 1 ? 'registro já estava' : 'registros já estavam'} na nuvem (não duplicado).</p>
                )}
                {resultado.conflitos > 0 && (
                  <p>• {resultado.conflitos} {resultado.conflitos === 1 ? 'conflito encontrado' : 'conflitos encontrados'}: a versão já salva na nuvem foi mantida.</p>
                )}
                {resultado.ignorados > 0 && (
                  <p>• {resultado.ignorados} {resultado.ignorados === 1 ? 'item inválido ou de exemplo foi ignorado' : 'itens inválidos ou de exemplo foram ignorados'}.</p>
                )}
              </div>
            )}

            <p className="text-xs text-[#D8CEB8] leading-snug">
              A cópia antiga continua guardada neste aparelho como segurança.
            </p>

            <button
              id="btn-migracao-continuar"
              type="button"
              onClick={() => void onConcluido()}
              className="w-full min-h-[54px] py-3 px-4 bg-[#22C55E] hover:bg-[#16a34a] text-[#14251C] rounded-2xl font-extrabold text-base transition"
            >
              Continuar para o app
            </button>
          </div>
        )}

        {/* ERRO / FALHA PARCIAL */}
        {estado === 'erro' && (
          <div className="space-y-3.5">
            <p className="text-sm sm:text-base text-[#F5F0E6] leading-relaxed">
              {mensagemErro || 'Não foi possível terminar a importação agora. Confira sua internet e tente novamente.'}
            </p>

            {resultado?.falhaParcial && (
              <div className="p-3 bg-[#14251C] rounded-2xl border border-[#D9AD5B]/50 text-xs sm:text-sm text-[#D8CEB8] space-y-1">
                <p className="font-bold text-[#D9AD5B]">
                  Envio interrompido no meio
                </p>
                <p>
                  {totalEnviados} {totalEnviados === 1 ? 'registro já foi salvo' : 'registros já foram salvos'} na nuvem com segurança. Ao tocar em <strong>Tentar novamente</strong>, o restante será enviado sem duplicar nada.
                </p>
              </div>
            )}

            <p className="text-xs text-[#D8CEB8] leading-snug">
              Seus dados antigos continuam preservados neste aparelho e nada foi apagado.
            </p>

            <div className="space-y-2.5 pt-1">
              <button
                id="btn-migracao-tentar-novamente"
                type="button"
                onClick={() => void handleImportar()}
                className="w-full min-h-[52px] py-3 px-4 bg-[#C86F42] hover:bg-[#b86134] text-[#F5F0E6] rounded-2xl font-bold text-base transition"
              >
                Tentar novamente
              </button>
              <button
                id="btn-migracao-fechar-erro"
                type="button"
                onClick={onAgoraNao}
                className="w-full min-h-[48px] py-2.5 px-4 bg-[#14251C] hover:bg-[#354A37] text-[#D8CEB8] rounded-2xl font-bold text-sm border border-[#354A37] transition"
              >
                Agora não
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
