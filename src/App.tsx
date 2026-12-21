/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { User } from 'firebase/auth';
import { TabType, Safra, Gasto, Venda, Producao } from './types';
import {
  CloudStorageService,
  getActiveCloudUid,
  ordenarPorDataDesc,
  revalidarAcessoNoServidor,
  traduzirErroNuvem,
} from './services/cloudStorage';
import { abrirDadosComRetentativaSegura } from './services/cloudLoadRetry';
import {
  calcularTotalGastos,
  calcularTotalVendas,
  calcularResultado,
  calcularTotalProducao,
} from './utils/calculations';
import { Header } from './components/Header';
import { BottomNav } from './components/BottomNav';
import { OfflineIndicator } from './components/OfflineIndicator';
import { RegistroGastoModal } from './components/RegistroGastoModal';
import { RegistroVendaModal } from './components/RegistroVendaModal';
import { RegistroProducaoModal } from './components/RegistroProducaoModal';
import { SafrasModal } from './components/SafrasModal';
import { OnboardingModal } from './components/OnboardingModal';
import { RelatorioWhatsappModal } from './components/RelatorioWhatsappModal';
import { CalculadoraLucroModal } from './components/CalculadoraLucroModal';
import { MigracaoLocalModal } from './components/MigracaoLocalModal';
import {
  DadosLocaisLeitura,
  lerDadosLocaisParaMigracao,
} from './services/localMigration';
import { HomeView } from './views/HomeView';
import { RegistrosView } from './views/RegistrosView';
import { ResultadoView } from './views/ResultadoView';
import { HistoricoView } from './views/HistoricoView';
import { MaisView } from './views/MaisView';
import { AuthProvider, useAuth } from './contexts/AuthContext';
import { LoginView } from './views/LoginView';
import { AcessoPendenteView } from './views/AcessoPendenteView';
import { AdminLiberacoesView } from './views/AdminLiberacoesView';
import { Sprout, AlertTriangle, RefreshCw, LogOut } from 'lucide-react';

interface AppErrorBoundaryState {
  hasError: boolean;
}

class AppErrorBoundary extends React.Component<
  { children: React.ReactNode },
  AppErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError(): AppErrorBoundaryState {
    return { hasError: true };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#14251C] text-[#F5F0E6] flex items-center justify-center p-4">
          <div className="max-w-sm w-full bg-[#20382A] rounded-3xl p-6 border-2 border-[#354A37] text-center space-y-4">
            <h2 className="text-xl font-bold text-[#F5F0E6]">Algo deu errado por aqui</h2>
            <p className="text-sm text-[#D8CEB8]">
              Toque abaixo para recarregar o aplicativo com segurança. Seus dados não foram apagados.
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="w-full min-h-[52px] py-3 bg-[#C86F42] text-[#F5F0E6] rounded-2xl font-bold text-base"
            >
              Recarregar aplicativo
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

interface AppContentProps {
  user: User;
  onAbrirPainelAdmin?: () => void;
}

function AppContent({ user, onAbrirPainelAdmin }: AppContentProps) {
  const { sair, recarregarAcesso } = useAuth();
  const uid = user.uid;
  const emailUsuario = user.email || '';
  const mountedUidRef = useRef(uid);

  const [currentTab, setCurrentTab] = useState<TabType>('inicio');
  const [safras, setSafras] = useState<Safra[]>([]);
  const [safraAtivaId, setSafraAtivaId] = useState<string | null>(null);

  // Dados brutos de todos os lançamentos da conta na nuvem
  const [todosGastos, setTodosGastos] = useState<Gasto[]>([]);
  const [todasVendas, setTodasVendas] = useState<Venda[]>([]);
  const [todasProducoes, setTodasProducoes] = useState<Producao[]>([]);

  // Estados de carregamento / erro da nuvem
  const [carregandoDados, setCarregandoDados] = useState(true);
  const [mensagemCarregamento, setMensagemCarregamento] = useState('Carregando seus dados...');
  const [erroCarregamento, setErroCarregamento] = useState<string | null>(null);

  // Estados dos Modais
  const [modalGastoAberto, setModalGastoAberto] = useState(false);
  const [gastoParaEditar, setGastoParaEditar] = useState<Gasto | null>(null);

  const [modalVendaAberto, setModalVendaAberto] = useState(false);
  const [vendaParaEditar, setVendaParaEditar] = useState<Venda | null>(null);

  const [modalProducaoAberto, setModalProducaoAberto] = useState(false);
  const [producaoParaEditar, setProducaoParaEditar] = useState<Producao | null>(null);

  const [modalSafrasAberto, setModalSafrasAberto] = useState(false);
  const [modalOnboardingAberto, setModalOnboardingAberto] = useState(false);
  const [modalWhatsappAberto, setModalWhatsappAberto] = useState(false);
  const [modalCalculadoraAberto, setModalCalculadoraAberto] = useState(false);

  // Estado da migração assistida local -> nuvem (Etapa 4)
  const [migracaoLocalConcluida, setMigracaoLocalConcluida] = useState(false);
  const [onboardingConcluido, setOnboardingConcluido] = useState(true);
  const [dadosLocaisMigracao, setDadosLocaisMigracao] = useState<DadosLocaisLeitura | null>(null);
  const [modalMigracaoAberto, setModalMigracaoAberto] = useState(false);
  const recusouMigracaoRef = useRef(false);

  useEffect(() => {
    mountedUidRef.current = uid;
    return () => {
      mountedUidRef.current = '';
    };
  }, [uid]);

  const sessaoAindaValida = useCallback(() => {
    return mountedUidRef.current === uid && getActiveCloudUid() === uid;
  }, [uid]);

  // Carregar dados do Cloud Firestore somente para o UID autenticado e liberado,
  // com nova tentativa automática segura para erros transitórios na primeira abertura.
  const carregarDados = useCallback(async () => {
    setCarregandoDados(true);
    setMensagemCarregamento('Carregando seus dados...');
    setErroCarregamento(null);
    const isCancelled = () => mountedUidRef.current !== uid;

    try {
      const resultado = await abrirDadosComRetentativaSegura({
        executarLeitura: () => CloudStorageService.carregarDados(uid, emailUsuario),
        revalidarAcesso: () => revalidarAcessoNoServidor(uid, emailUsuario),
        isCancelled,
        onNovaTentativa: () => {
          if (!isCancelled()) {
            setMensagemCarregamento('Confirmando seu acesso e carregando seus dados...');
          }
        },
      });

      if (isCancelled() || resultado.status === 'cancelado') {
        return;
      }

      if (resultado.status === 'revogado') {
        setSafras([]);
        setSafraAtivaId(null);
        setTodosGastos([]);
        setTodasVendas([]);
        setTodasProducoes([]);
        await recarregarAcesso();
        return;
      }

      const dados = resultado.dados;
      setSafras(dados.safras);
      setSafraAtivaId(dados.safraAtivaId);
      setTodosGastos(dados.gastos);
      setTodasVendas(dados.vendas);
      setTodasProducoes(dados.producoes);
      setOnboardingConcluido(dados.onboardingConcluido);
      setMigracaoLocalConcluida(dados.migracaoLocalConcluida);

      const locais = lerDadosLocaisParaMigracao();
      setDadosLocaisMigracao(locais);

      const deveOferecerMigracao =
        !dados.migracaoLocalConcluida &&
        locais.temDadosRelevantes &&
        !recusouMigracaoRef.current;

      if (deveOferecerMigracao) {
        setModalMigracaoAberto(true);
      } else if (!dados.onboardingConcluido) {
        setModalOnboardingAberto(true);
      }
    } catch (error) {
      if (isCancelled()) return;
      console.error('Erro ao carregar dados da nuvem após tentativas automáticas:', error);
      setSafras([]);
      setSafraAtivaId(null);
      setTodosGastos([]);
      setTodasVendas([]);
      setTodasProducoes([]);
      setErroCarregamento(traduzirErroNuvem(error));
    } finally {
      if (!isCancelled()) {
        setCarregandoDados(false);
      }
    }
  }, [uid, emailUsuario, recarregarAcesso]);

  useEffect(() => {
    void carregarDados();
  }, [carregarDados]);

  // Safra ativa atual
  const safraAtiva = useMemo(() => {
    return safras.find(s => s.id === safraAtivaId) || safras[0] || null;
  }, [safras, safraAtivaId]);

  // Registros vinculados à safra ativa atual
  const gastosSafra = useMemo(() => {
    if (!safraAtiva) return [];
    return todosGastos.filter(g => g.safraId === safraAtiva.id);
  }, [todosGastos, safraAtiva]);

  const vendasSafra = useMemo(() => {
    if (!safraAtiva) return [];
    return todasVendas.filter(v => v.safraId === safraAtiva.id);
  }, [todasVendas, safraAtiva]);

  const producoesSafra = useMemo(() => {
    if (!safraAtiva) return [];
    return todasProducoes.filter(p => p.safraId === safraAtiva.id);
  }, [todasProducoes, safraAtiva]);

  // Cálculos financeiros centralizados
  const totalGastos = useMemo(() => calcularTotalGastos(gastosSafra), [gastosSafra]);
  const totalVendas = useMemo(() => calcularTotalVendas(vendasSafra), [vendasSafra]);
  const resultado = useMemo(
    () => calcularResultado(totalVendas, totalGastos),
    [totalVendas, totalGastos]
  );
  const resumoProducao = useMemo(
    () => calcularTotalProducao(producoesSafra),
    [producoesSafra]
  );

  // --- HANDLERS: GASTOS ---
  const handleSalvarGasto = async (dados: Omit<Gasto, 'id' | 'createdAt'>, idParaEditar?: string) => {
    try {
      const salvo = await CloudStorageService.salvarGasto(uid, dados, idParaEditar);
      if (!sessaoAindaValida()) return;
      setTodosGastos(prev => {
        if (idParaEditar) {
          const existente = prev.find(g => g.id === idParaEditar);
          const atualizado: Gasto = {
            ...salvo,
            createdAt: existente?.createdAt || salvo.createdAt,
          };
          return ordenarPorDataDesc(prev.map(g => (g.id === idParaEditar ? atualizado : g)));
        }
        return ordenarPorDataDesc([salvo, ...prev]);
      });
    } catch (error) {
      throw new Error(traduzirErroNuvem(error));
    }
  };

  const handleExcluirGasto = async (id: string) => {
    try {
      await CloudStorageService.excluirGasto(uid, id);
      if (!sessaoAindaValida()) return;
      setTodosGastos(prev => prev.filter(g => g.id !== id));
    } catch (error) {
      throw new Error(traduzirErroNuvem(error));
    }
  };

  const handleAbrirEditarGasto = (gasto: Gasto) => {
    setGastoParaEditar(gasto);
    setModalGastoAberto(true);
  };

  // --- HANDLERS: VENDAS ---
  const handleSalvarVenda = async (dados: Omit<Venda, 'id' | 'createdAt'>, idParaEditar?: string) => {
    try {
      const salva = await CloudStorageService.salvarVenda(uid, dados, idParaEditar);
      if (!sessaoAindaValida()) return;
      setTodasVendas(prev => {
        if (idParaEditar) {
          const existente = prev.find(v => v.id === idParaEditar);
          const atualizada: Venda = {
            ...salva,
            createdAt: existente?.createdAt || salva.createdAt,
          };
          return ordenarPorDataDesc(prev.map(v => (v.id === idParaEditar ? atualizada : v)));
        }
        return ordenarPorDataDesc([salva, ...prev]);
      });
    } catch (error) {
      throw new Error(traduzirErroNuvem(error));
    }
  };

  const handleExcluirVenda = async (id: string) => {
    try {
      await CloudStorageService.excluirVenda(uid, id);
      if (!sessaoAindaValida()) return;
      setTodasVendas(prev => prev.filter(v => v.id !== id));
    } catch (error) {
      throw new Error(traduzirErroNuvem(error));
    }
  };

  const handleAbrirEditarVenda = (venda: Venda) => {
    setVendaParaEditar(venda);
    setModalVendaAberto(true);
  };

  // --- HANDLERS: PRODUÇÃO ---
  const handleSalvarProducao = async (
    dados: Omit<Producao, 'id' | 'createdAt'>,
    idParaEditar?: string
  ) => {
    try {
      const salva = await CloudStorageService.salvarProducao(uid, dados, idParaEditar);
      if (!sessaoAindaValida()) return;
      setTodasProducoes(prev => {
        if (idParaEditar) {
          const existente = prev.find(p => p.id === idParaEditar);
          const atualizada: Producao = {
            ...salva,
            createdAt: existente?.createdAt || salva.createdAt,
          };
          return ordenarPorDataDesc(prev.map(p => (p.id === idParaEditar ? atualizada : p)));
        }
        return ordenarPorDataDesc([salva, ...prev]);
      });
    } catch (error) {
      throw new Error(traduzirErroNuvem(error));
    }
  };

  const handleExcluirProducao = async (id: string) => {
    try {
      await CloudStorageService.excluirProducao(uid, id);
      if (!sessaoAindaValida()) return;
      setTodasProducoes(prev => prev.filter(p => p.id !== id));
    } catch (error) {
      throw new Error(traduzirErroNuvem(error));
    }
  };

  const handleAbrirEditarProducao = (producao: Producao) => {
    setProducaoParaEditar(producao);
    setModalProducaoAberto(true);
  };

  // --- HANDLERS: SAFRAS ---
  const handleSelecionarSafra = async (id: string) => {
    try {
      const atualizadas = await CloudStorageService.selecionarSafraAtiva(uid, id, safras);
      if (!sessaoAindaValida()) return;
      setSafras(atualizadas);
      setSafraAtivaId(id);
    } catch (error) {
      throw new Error(traduzirErroNuvem(error));
    }
  };

  const handleCriarSafra = async (dados: Omit<Safra, 'id' | 'createdAt' | 'ativa'>) => {
    try {
      const { novaSafra, safrasAtualizadas } = await CloudStorageService.criarSafra(
        uid,
        dados,
        safras
      );
      if (!sessaoAindaValida()) return;
      setSafras(safrasAtualizadas);
      setSafraAtivaId(novaSafra.id);
    } catch (error) {
      throw new Error(traduzirErroNuvem(error));
    }
  };

  const handleExcluirSafra = async (id: string) => {
    try {
      const res = await CloudStorageService.excluirSafra(
        uid,
        id,
        safras,
        todosGastos,
        todasVendas,
        todasProducoes
      );
      if (!sessaoAindaValida()) return;
      setSafras(res.safras);
      setSafraAtivaId(res.safraAtivaId);
      setTodosGastos(res.gastos);
      setTodasVendas(res.vendas);
      setTodasProducoes(res.producoes);
    } catch (error) {
      throw new Error(traduzirErroNuvem(error));
    }
  };

  // --- BACKUP & APAGAR ---
  const handleExportarBackup = () => {
    const jsonStr = CloudStorageService.exportarBackup({
      safras,
      safraAtivaId,
      gastos: todosGastos,
      vendas: todasVendas,
      producoes: todasProducoes,
    });
    const blob = new Blob([jsonStr], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    const dataHoje = new Date().toISOString().split('T')[0];
    a.download = `minha-safra-backup-${dataHoje}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handleImportarBackup = async (jsonContent: string) => {
    const res = await CloudStorageService.importarBackup(uid, jsonContent, {
      safras,
      gastos: todosGastos,
      vendas: todasVendas,
      producoes: todasProducoes,
    });
    if (res.success) {
      await carregarDados();
    }
    return res;
  };

  const handleApagarTodosDados = async () => {
    try {
      await CloudStorageService.apagarTodosOsDados(
        uid,
        safras,
        todosGastos,
        todasVendas,
        todasProducoes
      );
      if (!sessaoAindaValida()) return;
      await carregarDados();
      setCurrentTab('inicio');
    } catch (error) {
      throw new Error(traduzirErroNuvem(error));
    }
  };

  const handleFecharOnboarding = () => {
    setModalOnboardingAberto(false);
    setOnboardingConcluido(true);
    void CloudStorageService.setOnboardingConcluido(uid, true).catch(() => {
      // Não bloqueia o uso caso a conexão oscile ao fechar o guia
    });
  };

  const handleAgoraNaoMigracao = () => {
    recusouMigracaoRef.current = true;
    setModalMigracaoAberto(false);
    if (!onboardingConcluido) {
      setModalOnboardingAberto(true);
    }
  };

  const handleMigracaoConcluida = async () => {
    setModalMigracaoAberto(false);
    setMigracaoLocalConcluida(true);
    await carregarDados();
    if (!onboardingConcluido) {
      setModalOnboardingAberto(true);
    }
  };

  const temDadosLocaisParaImportar =
    !migracaoLocalConcluida && Boolean(dadosLocaisMigracao?.temDadosRelevantes);

  const nuvemJaTinhaDados =
    todosGastos.length > 0 ||
    todasVendas.length > 0 ||
    todasProducoes.length > 0 ||
    safras.some(
      s =>
        !(
          s.id === 'safra-inicial-1' &&
          s.nome.trim() === 'Safra Principal' &&
          s.produtoPrincipal.trim() === 'Geral'
        )
    );

  if (carregandoDados) {
    return (
      <div className="min-h-screen bg-[#14251C] text-[#F5F0E6] flex flex-col items-center justify-center p-6 text-center space-y-4">
        <div className="w-16 h-16 rounded-2xl bg-[#20382A] border-2 border-[#354A37] flex items-center justify-center animate-pulse">
          <Sprout className="w-9 h-9 text-[#D9AD5B]" />
        </div>
        <div className="space-y-1">
          <p className="text-xl font-bold text-[#F5F0E6]">Minha Safra</p>
          <p className="text-sm sm:text-base text-[#D8CEB8]">{mensagemCarregamento}</p>
        </div>
      </div>
    );
  }

  if (erroCarregamento) {
    return (
      <div className="min-h-screen bg-[#14251C] text-[#F5F0E6] flex items-center justify-center p-5">
        <div className="max-w-sm w-full bg-[#20382A] rounded-3xl p-6 border-2 border-[#DC4C4C]/60 text-center space-y-4 shadow-xl">
          <div className="w-14 h-14 rounded-2xl bg-[#14251C] border border-[#DC4C4C]/60 text-[#EF4444] flex items-center justify-center mx-auto">
            <AlertTriangle className="w-7 h-7" />
          </div>
          <div className="space-y-1.5">
            <h2 className="text-xl font-bold text-[#F5F0E6]">Não foi possível abrir seus dados</h2>
            <p className="text-sm text-[#D8CEB8] leading-relaxed">{erroCarregamento}</p>
          </div>
          <div className="space-y-2.5 pt-1">
            <button
              type="button"
              onClick={() => void carregarDados()}
              className="w-full min-h-[52px] py-3 bg-[#C86F42] hover:bg-[#b86134] text-[#F5F0E6] rounded-2xl font-bold text-base flex items-center justify-center gap-2 transition"
            >
              <RefreshCw className="w-5 h-5" />
              <span>Tentar novamente</span>
            </button>
            <button
              type="button"
              onClick={() => void sair()}
              className="w-full min-h-[48px] py-2.5 bg-[#14251C] hover:bg-[#354A37] text-[#D8CEB8] rounded-2xl font-bold text-sm border border-[#354A37] flex items-center justify-center gap-2 transition"
            >
              <LogOut className="w-4 h-4" />
              <span>Sair da conta</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#14251C] text-[#F5F0E6] flex flex-col font-sans antialiased selection:bg-[#C86F42]/40">
      {/* Offline Alert Bar */}
      <OfflineIndicator />

      {/* Top Header */}
      <Header
        safraAtiva={safraAtiva}
        onOpenSafras={() => setModalSafrasAberto(true)}
      />

      {/* Main Content Area */}
      <main className="flex-1 max-w-md w-full mx-auto px-4 pt-4 pb-24">
        {currentTab === 'inicio' && (
          <HomeView
            safraAtiva={safraAtiva}
            totalVendas={totalVendas}
            totalGastos={totalGastos}
            resultado={resultado}
            resumoProducao={resumoProducao}
            ultimosGastos={gastosSafra}
            ultimasVendas={vendasSafra}
            ultimasProducoes={producoesSafra}
            onOpenGastei={() => {
              setGastoParaEditar(null);
              setModalGastoAberto(true);
            }}
            onOpenVendi={() => {
              setVendaParaEditar(null);
              setModalVendaAberto(true);
            }}
            onOpenProduzi={() => {
              setProducaoParaEditar(null);
              setModalProducaoAberto(true);
            }}
            onGoToResultado={() => setCurrentTab('resultado')}
            onGoToHistorico={() => setCurrentTab('historico')}
            onOpenSafras={() => setModalSafrasAberto(true)}
            onOpenRelatorioWhatsapp={() => setModalWhatsappAberto(true)}
            onOpenCalculadoraLucros={() => setModalCalculadoraAberto(true)}
          />
        )}

        {currentTab === 'registros' && (
          <RegistrosView
            safraAtiva={safraAtiva}
            onOpenGastei={() => {
              setGastoParaEditar(null);
              setModalGastoAberto(true);
            }}
            onOpenVendi={() => {
              setVendaParaEditar(null);
              setModalVendaAberto(true);
            }}
            onOpenProduzi={() => {
              setProducaoParaEditar(null);
              setModalProducaoAberto(true);
            }}
          />
        )}

        {currentTab === 'resultado' && (
          <ResultadoView
            safraAtiva={safraAtiva}
            totalVendas={totalVendas}
            totalGastos={totalGastos}
            resultado={resultado}
            resumoProducao={resumoProducao}
            onAbrirRelatorioWhatsapp={() => setModalWhatsappAberto(true)}
            onAbrirCalculadoraLucros={() => setModalCalculadoraAberto(true)}
          />
        )}

        {currentTab === 'historico' && (
          <HistoricoView
            safraAtiva={safraAtiva}
            gastos={gastosSafra}
            vendas={vendasSafra}
            producoes={producoesSafra}
            onEditarGasto={handleAbrirEditarGasto}
            onExcluirGasto={handleExcluirGasto}
            onEditarVenda={handleAbrirEditarVenda}
            onExcluirVenda={handleExcluirVenda}
            onEditarProducao={handleAbrirEditarProducao}
            onExcluirProducao={handleExcluirProducao}
          />
        )}

        {currentTab === 'mais' && (
          <MaisView
            safraAtiva={safraAtiva}
            onOpenSafras={() => setModalSafrasAberto(true)}
            onExportarBackup={handleExportarBackup}
            onImportarBackup={handleImportarBackup}
            onApagarTodosDados={handleApagarTodosDados}
            onAbrirOnboarding={() => setModalOnboardingAberto(true)}
            onAbrirRelatorioWhatsapp={() => setModalWhatsappAberto(true)}
            onAbrirCalculadoraLucros={() => setModalCalculadoraAberto(true)}
            onAbrirPainelAdmin={onAbrirPainelAdmin}
            temDadosLocaisParaImportar={temDadosLocaisParaImportar}
            onAbrirMigracaoLocal={() => setModalMigracaoAberto(true)}
          />
        )}
      </main>

      {/* Bottom Navigation */}
      <BottomNav currentTab={currentTab} onSelectTab={setCurrentTab} />

      {/* Modal Registrar Gasto */}
      {safraAtiva && (
        <RegistroGastoModal
          isOpen={modalGastoAberto}
          onClose={() => {
            setModalGastoAberto(false);
            setGastoParaEditar(null);
          }}
          safraId={safraAtiva.id}
          safraNome={safraAtiva.nome}
          onSave={handleSalvarGasto}
          gastoParaEditar={gastoParaEditar}
        />
      )}

      {/* Modal Registrar Venda */}
      {safraAtiva && (
        <RegistroVendaModal
          isOpen={modalVendaAberto}
          onClose={() => {
            setModalVendaAberto(false);
            setVendaParaEditar(null);
          }}
          safraId={safraAtiva.id}
          safraNome={safraAtiva.nome}
          onSave={handleSalvarVenda}
          vendaParaEditar={vendaParaEditar}
        />
      )}

      {/* Modal Registrar Produção */}
      {safraAtiva && (
        <RegistroProducaoModal
          isOpen={modalProducaoAberto}
          onClose={() => {
            setModalProducaoAberto(false);
            setProducaoParaEditar(null);
          }}
          safraId={safraAtiva.id}
          safraNome={safraAtiva.nome}
          onSave={handleSalvarProducao}
          producaoParaEditar={producaoParaEditar}
        />
      )}

      {/* Modal Gerenciar Safras */}
      <SafrasModal
        isOpen={modalSafrasAberto}
        onClose={() => setModalSafrasAberto(false)}
        safras={safras}
        safraAtivaId={safraAtivaId}
        onSelectSafra={handleSelecionarSafra}
        onCreateSafra={handleCriarSafra}
        onDeleteSafra={handleExcluirSafra}
      />

      {/* Modal Primeiro Acesso / Onboarding */}
      <OnboardingModal
        isOpen={modalOnboardingAberto}
        onClose={handleFecharOnboarding}
      />

      {/* Modal Relatório WhatsApp */}
      {safraAtiva && (
        <RelatorioWhatsappModal
          isOpen={modalWhatsappAberto}
          onClose={() => setModalWhatsappAberto(false)}
          safraAtiva={safraAtiva}
          gastos={gastosSafra}
          vendas={vendasSafra}
          totalVendas={totalVendas}
          totalGastos={totalGastos}
          resultado={resultado}
          resumoProducao={resumoProducao}
        />
      )}

      {/* Modal Calculadora de Lucros */}
      {safraAtiva && (
        <CalculadoraLucroModal
          isOpen={modalCalculadoraAberto}
          onClose={() => setModalCalculadoraAberto(false)}
          safraAtiva={safraAtiva}
          totalGastos={totalGastos}
          totalVendas={totalVendas}
          resumoProducao={resumoProducao}
          onAbrirWhatsappCotacao={() => {
            setModalCalculadoraAberto(false);
            setModalWhatsappAberto(true);
          }}
        />
      )}

      {/* Modal Migração Assistida Local -> Nuvem (Etapa 4) */}
      {dadosLocaisMigracao && (
        <MigracaoLocalModal
          isOpen={modalMigracaoAberto}
          uid={uid}
          emailUsuario={emailUsuario}
          dadosLocais={dadosLocaisMigracao}
          nuvemJaTinhaDados={nuvemJaTinhaDados}
          onAgoraNao={handleAgoraNaoMigracao}
          onConcluido={handleMigracaoConcluida}
        />
      )}
    </div>
  );
}

function AppGate() {
  const { user, authReady, isAdmin, liberacao, accessStatus, accessConfirmedUid } = useAuth();
  const [mostrarPainelAdmin, setMostrarPainelAdmin] = useState(false);

  if (!authReady || accessStatus === 'carregando') {
    return (
      <div className="min-h-screen bg-[#14251C] text-[#F5F0E6] flex flex-col items-center justify-center p-6 text-center space-y-4">
        <div className="w-16 h-16 rounded-2xl bg-[#20382A] border-2 border-[#354A37] flex items-center justify-center animate-pulse">
          <Sprout className="w-9 h-9 text-[#D9AD5B]" />
        </div>
        <div className="space-y-1">
          <p className="text-xl font-bold text-[#F5F0E6]">Minha Safra</p>
          <p className="text-sm sm:text-base text-[#D8CEB8]">Verificando seu acesso...</p>
        </div>
      </div>
    );
  }

  if (mostrarPainelAdmin && isAdmin) {
    return <AdminLiberacoesView onVoltar={() => setMostrarPainelAdmin(false)} />;
  }

  if (!user || accessStatus === 'nao_autenticado') {
    return <LoginView />;
  }

  const acessoLiberadoConfirmado =
    user.emailVerified === true &&
    accessStatus === 'liberado' &&
    accessConfirmedUid === user.uid &&
    liberacao?.status === 'ativo';

  if (!acessoLiberadoConfirmado) {
    return (
      <AcessoPendenteView
        onAbrirPainelAdmin={isAdmin ? () => setMostrarPainelAdmin(true) : undefined}
      />
    );
  }

  return (
    <AppContent
      key={user.uid}
      user={user}
      onAbrirPainelAdmin={isAdmin ? () => setMostrarPainelAdmin(true) : undefined}
    />
  );
}

export default function App() {
  return (
    <AppErrorBoundary>
      <AuthProvider>
        <AppGate />
      </AuthProvider>
    </AppErrorBoundary>
  );
}
