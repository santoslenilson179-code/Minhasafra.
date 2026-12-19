import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  ShieldCheck,
  UserPlus,
  Search,
  CheckCircle2,
  Ban,
  Edit2,
  RefreshCw,
  AlertCircle,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import {
  isEmailValido,
  listarLiberacoesAdmin,
  normalizarEmail,
  salvarLiberacaoAdmin,
} from '../services/accessService';
import { Liberacao, StatusLiberacao } from '../types';

interface AdminLiberacoesViewProps {
  onVoltar: () => void;
}

function formatarDataHoraFirestore(val: unknown): string {
  if (!val) return 'Agora';
  try {
    if (typeof val === 'object' && val !== null && 'toDate' in val && typeof (val as { toDate: () => Date }).toDate === 'function') {
      const date = (val as { toDate: () => Date }).toDate();
      return date.toLocaleString('pt-BR', {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      });
    }
    if (val instanceof Date) {
      return val.toLocaleString('pt-BR');
    }
  } catch {
    return 'Registrado';
  }
  return 'Registrado';
}

export const AdminLiberacoesView: React.FC<AdminLiberacoesViewProps> = ({ onVoltar }) => {
  const { user, isAdmin, recarregarAcesso } = useAuth();

  const [liberacoes, setLiberacoes] = useState<Liberacao[]>([]);
  const [carregandoLista, setCarregandoLista] = useState(true);
  const [salvando, setSalvando] = useState(false);

  const [emailForm, setEmailForm] = useState('');
  const [nomeCliente, setNomeCliente] = useState('');
  const [observacao, setObservacao] = useState('');
  const [statusForm, setStatusForm] = useState<StatusLiberacao>('ativo');

  const [busca, setBusca] = useState('');
  const [filtroStatus, setFiltroStatus] = useState<'todos' | 'ativo' | 'bloqueado'>('todos');
  const [feedback, setFeedback] = useState<{ tipo: 'ok' | 'erro'; texto: string } | null>(null);

  const carregarLista = useCallback(async () => {
    setCarregandoLista(true);
    try {
      const lista = await listarLiberacoesAdmin();
      setLiberacoes(lista);
    } catch {
      setFeedback({
        tipo: 'erro',
        texto: 'Não foi possível carregar as liberações. Confira se seu usuário está autorizado em /admins.',
      });
    } finally {
      setCarregandoLista(false);
    }
  }, []);

  useEffect(() => {
    if (isAdmin) {
      void carregarLista();
    }
  }, [isAdmin, carregarLista]);

  const listaFiltrada = useMemo(() => {
    const termo = busca.trim().toLowerCase();
    return liberacoes.filter(item => {
      if (filtroStatus === 'ativo' && item.status !== 'ativo') return false;
      if (filtroStatus === 'bloqueado' && item.status === 'ativo') return false;
      if (!termo) return true;
      return (
        item.email.toLowerCase().includes(termo) ||
        (item.nomeCliente || '').toLowerCase().includes(termo)
      );
    });
  }, [liberacoes, busca, filtroStatus]);

  if (!isAdmin || !user) {
    return (
      <div className="min-h-screen bg-[#14251C] text-[#F5F0E6] flex items-center justify-center p-4">
        <div className="max-w-md w-full bg-[#20382A] rounded-3xl p-6 border-2 border-[#DC4C4C]/60 text-center space-y-4">
          <p className="text-xl font-bold text-[#F5F0E6]">Acesso restrito ao administrador</p>
          <button
            type="button"
            onClick={onVoltar}
            className="w-full min-h-[52px] py-3 bg-[#C86F42] text-[#F5F0E6] rounded-2xl font-bold"
          >
            Voltar
          </button>
        </div>
      </div>
    );
  }

  const handleSalvar = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);

    if (!isEmailValido(emailForm)) {
      setFeedback({ tipo: 'erro', texto: 'Digite um e-mail válido do comprador.' });
      return;
    }

    setSalvando(true);
    try {
      await salvarLiberacaoAdmin({
        email: emailForm,
        status: statusForm,
        nomeCliente,
        observacao,
        adminUid: user.uid,
      });

      const emailNorm = normalizarEmail(emailForm);
      setFeedback({
        tipo: 'ok',
        texto:
          statusForm === 'ativo'
            ? `Acesso vitalício liberado para ${emailNorm}.`
            : `Status atualizado para "${statusForm}" em ${emailNorm}.`,
      });

      setEmailForm('');
      setNomeCliente('');
      setObservacao('');
      setStatusForm('ativo');

      await carregarLista();
      if (user.email && normalizarEmail(user.email) === emailNorm) {
        await recarregarAcesso();
      }
    } catch {
      setFeedback({
        tipo: 'erro',
        texto: 'Não foi possível salvar esta liberação. Verifique sua conexão e permissão.',
      });
    } finally {
      setSalvando(false);
    }
  };

  const handleAlternarStatusRapido = async (item: Liberacao, novoStatus: StatusLiberacao) => {
    setFeedback(null);
    setSalvando(true);
    try {
      await salvarLiberacaoAdmin({
        email: item.email,
        status: novoStatus,
        nomeCliente: item.nomeCliente,
        observacao:
          novoStatus === 'bloqueado'
            ? item.observacao || 'Bloqueio manual pelo administrador'
            : item.observacao || 'Liberação manual vitalícia',
        adminUid: user.uid,
      });
      setFeedback({
        tipo: 'ok',
        texto: `${item.email} agora está ${novoStatus === 'ativo' ? 'LIBERADO' : 'BLOQUEADO'}.`,
      });
      await carregarLista();
      if (user.email && normalizarEmail(user.email) === item.email) {
        await recarregarAcesso();
      }
    } catch {
      setFeedback({
        tipo: 'erro',
        texto: 'Erro ao atualizar status do cliente.',
      });
    } finally {
      setSalvando(false);
    }
  };

  const handlePreencherParaEditar = (item: Liberacao) => {
    setEmailForm(item.email);
    setNomeCliente(item.nomeCliente || '');
    setObservacao(item.observacao || '');
    setStatusForm(item.status);
    setFeedback(null);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  return (
    <div className="min-h-screen bg-[#14251C] text-[#F5F0E6] pb-12">
      {/* Top Bar */}
      <header className="sticky top-0 z-30 bg-[#20382A] border-b border-[#354A37] shadow-sm">
        <div className="max-w-md mx-auto px-4 py-3.5 flex items-center justify-between gap-3">
          <button
            id="btn-admin-voltar"
            type="button"
            onClick={onVoltar}
            className="min-h-[44px] px-3 py-2 bg-[#14251C] hover:bg-[#354A37] text-[#F5F0E6] rounded-xl border border-[#354A37] font-bold text-sm flex items-center gap-1.5"
          >
            <ArrowLeft className="w-4 h-4 text-[#D9AD5B]" />
            <span>Voltar</span>
          </button>

          <div className="flex items-center gap-2">
            <ShieldCheck className="w-5 h-5 text-[#D9AD5B]" />
            <h1 className="text-lg font-bold text-[#F5F0E6]">Liberações</h1>
          </div>

          <button
            id="btn-admin-recarregar"
            type="button"
            onClick={() => void carregarLista()}
            aria-label="Atualizar lista"
            className="min-h-[44px] w-11 bg-[#14251C] hover:bg-[#354A37] text-[#D9AD5B] rounded-xl border border-[#354A37] flex items-center justify-center"
          >
            <RefreshCw className={`w-4 h-4 ${carregandoLista ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </header>

      <main className="max-w-md mx-auto px-4 pt-5 space-y-5">
        {feedback && (
          <div
            className={`p-4 rounded-2xl border-2 flex items-start gap-3 text-sm sm:text-base font-semibold ${
              feedback.tipo === 'ok'
                ? 'bg-[#20382A] border-[#22C55E]/70 text-[#4ADE80]'
                : 'bg-[#20382A] border-[#DC4C4C]/70 text-[#EF4444]'
            }`}
          >
            {feedback.tipo === 'ok' ? (
              <CheckCircle2 className="w-5 h-5 shrink-0 mt-0.5" />
            ) : (
              <AlertCircle className="w-5 h-5 shrink-0 mt-0.5" />
            )}
            <span>{feedback.texto}</span>
          </div>
        )}

        {/* Formulário de Liberação / Bloqueio */}
        <form
          onSubmit={handleSalvar}
          className="bg-[#20382A] rounded-3xl p-5 border-2 border-[#354A37] space-y-4 shadow-md"
        >
          <div className="flex items-center gap-2.5 pb-2 border-b border-[#354A37]">
            <UserPlus className="w-5 h-5 text-[#D9AD5B]" />
            <div>
              <h2 className="text-lg font-bold text-[#F5F0E6]">
                Liberar ou bloquear cliente
              </h2>
              <p className="text-xs text-[#D8CEB8]">
                Origem: <strong className="text-[#D9AD5B]">Manual</strong> • Acesso: <strong className="text-[#D9AD5B]">Vitalício</strong>
              </p>
            </div>
          </div>

          <div>
            <label htmlFor="admin-email-cliente" className="block text-sm font-bold text-[#F5F0E6] mb-1">
              E-mail do comprador *
            </label>
            <input
              id="admin-email-cliente"
              type="email"
              inputMode="email"
              value={emailForm}
              onChange={e => setEmailForm(e.target.value)}
              placeholder="cliente@gmail.com"
              className="w-full min-h-[50px] px-4 py-3 bg-[#14251C] border-2 border-[#354A37] focus:border-[#D9AD5B] rounded-xl text-[#F5F0E6] text-base focus:outline-none"
            />
          </div>

          <div>
            <label htmlFor="admin-nome-cliente" className="block text-sm font-bold text-[#F5F0E6] mb-1">
              Nome do cliente (opcional)
            </label>
            <input
              id="admin-nome-cliente"
              type="text"
              value={nomeCliente}
              onChange={e => setNomeCliente(e.target.value)}
              placeholder="Ex: João da Silva"
              className="w-full min-h-[48px] px-4 py-2.5 bg-[#14251C] border-2 border-[#354A37] focus:border-[#D9AD5B] rounded-xl text-[#F5F0E6] text-base focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-sm font-bold text-[#F5F0E6] mb-1.5">
              Situação do acesso
            </label>
            <div className="grid grid-cols-3 gap-2">
              {([
                { value: 'ativo', label: 'Liberado' },
                { value: 'bloqueado', label: 'Bloqueado' },
                { value: 'reembolsado', label: 'Reembolso' },
              ] as const).map(opt => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => setStatusForm(opt.value)}
                  className={`min-h-[46px] py-2 px-2 rounded-xl font-bold text-sm border transition ${
                    statusForm === opt.value
                      ? opt.value === 'ativo'
                        ? 'bg-[#22C55E] text-[#14251C] border-[#22C55E]'
                        : 'bg-[#DC4C4C] text-white border-[#DC4C4C]'
                      : 'bg-[#14251C] text-[#D8CEB8] border-[#354A37]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label htmlFor="admin-observacao" className="block text-sm font-bold text-[#F5F0E6] mb-1">
              Observação (opcional)
            </label>
            <input
              id="admin-observacao"
              type="text"
              value={observacao}
              onChange={e => setObservacao(e.target.value)}
              placeholder="Ex: Pedido Cakto #1234 ou motivo de bloqueio"
              className="w-full min-h-[48px] px-4 py-2.5 bg-[#14251C] border-2 border-[#354A37] focus:border-[#D9AD5B] rounded-xl text-[#F5F0E6] text-base focus:outline-none"
            />
          </div>

          <button
            id="btn-admin-salvar-liberacao"
            type="submit"
            disabled={salvando}
            className="w-full min-h-[54px] py-3.5 bg-[#C86F42] hover:bg-[#b86134] disabled:opacity-60 text-[#F5F0E6] rounded-2xl font-bold text-base shadow-md transition"
          >
            {salvando ? 'Salvando...' : 'SALVAR LIBERAÇÃO'}
          </button>
        </form>

        {/* Lista de clientes liberados / bloqueados */}
        <div className="bg-[#20382A] rounded-3xl p-5 border border-[#354A37] space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-lg font-bold text-[#F5F0E6]">
              Clientes ({listaFiltrada.length})
            </h3>
            <div className="flex gap-1.5">
              {(['todos', 'ativo', 'bloqueado'] as const).map(f => (
                <button
                  key={f}
                  type="button"
                  onClick={() => setFiltroStatus(f)}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition ${
                    filtroStatus === f
                      ? 'bg-[#D9AD5B] text-[#14251C] border-[#D9AD5B]'
                      : 'bg-[#14251C] text-[#D8CEB8] border-[#354A37]'
                  }`}
                >
                  {f === 'todos' ? 'Todos' : f === 'ativo' ? 'Ativos' : 'Bloqueados'}
                </button>
              ))}
            </div>
          </div>

          <div className="relative">
            <Search className="w-4 h-4 text-[#D8CEB8] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={busca}
              onChange={e => setBusca(e.target.value)}
              placeholder="Buscar por e-mail ou nome..."
              className="w-full min-h-[46px] pl-10 pr-4 py-2.5 bg-[#14251C] border border-[#354A37] focus:border-[#D9AD5B] rounded-xl text-sm text-[#F5F0E6] focus:outline-none"
            />
          </div>

          {carregandoLista ? (
            <p className="text-center py-6 text-[#D8CEB8] text-sm">Carregando clientes...</p>
          ) : listaFiltrada.length === 0 ? (
            <div className="text-center py-6 bg-[#14251C] rounded-2xl border border-dashed border-[#354A37] text-sm text-[#D8CEB8]">
              Nenhum cliente encontrado neste filtro.
            </div>
          ) : (
            <div className="space-y-3">
              {listaFiltrada.map(item => {
                const isAtivo = item.status === 'ativo';
                return (
                  <div
                    key={item.email}
                    className="p-4 bg-[#14251C] rounded-2xl border border-[#354A37] space-y-2.5"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="font-bold text-[#F5F0E6] text-base break-all">
                          {item.email}
                        </p>
                        {item.nomeCliente && (
                          <p className="text-sm text-[#D9AD5B] font-semibold">
                            {item.nomeCliente}
                          </p>
                        )}
                      </div>
                      <span
                        className={`px-2.5 py-1 rounded-lg text-xs font-extrabold uppercase shrink-0 ${
                          isAtivo
                            ? 'bg-[#22C55E]/20 text-[#4ADE80] border border-[#22C55E]/40'
                            : 'bg-[#DC4C4C]/20 text-[#EF4444] border border-[#DC4C4C]/40'
                        }`}
                      >
                        {item.status}
                      </span>
                    </div>

                    <div className="text-xs text-[#D8CEB8] space-y-0.5">
                      <p>
                        Tipo: <strong className="text-[#F5F0E6]">{item.tipoAcesso}</strong> • Origem: <strong className="text-[#F5F0E6]">{item.origem}</strong>
                      </p>
                      <p>Atualizado: {formatarDataHoraFirestore(item.updatedAt || item.createdAt)}</p>
                      {item.observacao && <p>Obs.: {item.observacao}</p>}
                    </div>

                    <div className="flex gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => handlePreencherParaEditar(item)}
                        className="flex-1 min-h-[42px] py-2 px-3 bg-[#20382A] hover:bg-[#354A37] text-[#F5F0E6] rounded-xl border border-[#354A37] text-xs font-bold flex items-center justify-center gap-1.5"
                      >
                        <Edit2 className="w-3.5 h-3.5 text-[#D9AD5B]" />
                        <span>Editar</span>
                      </button>

                      {isAtivo ? (
                        <button
                          type="button"
                          disabled={salvando}
                          onClick={() => void handleAlternarStatusRapido(item, 'bloqueado')}
                          className="flex-1 min-h-[42px] py-2 px-3 bg-[#DC4C4C]/20 hover:bg-[#DC4C4C]/30 text-[#EF4444] rounded-xl border border-[#DC4C4C]/50 text-xs font-bold flex items-center justify-center gap-1.5"
                        >
                          <Ban className="w-3.5 h-3.5" />
                          <span>Bloquear</span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled={salvando}
                          onClick={() => void handleAlternarStatusRapido(item, 'ativo')}
                          className="flex-1 min-h-[42px] py-2 px-3 bg-[#22C55E]/20 hover:bg-[#22C55E]/30 text-[#4ADE80] rounded-xl border border-[#22C55E]/50 text-xs font-bold flex items-center justify-center gap-1.5"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>Reativar</span>
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </main>
    </div>
  );
};
