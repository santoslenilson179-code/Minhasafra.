import React, { useState } from 'react';
import {
  Sprout,
  Eye,
  EyeOff,
  Mail,
  Lock,
  ArrowRight,
  HelpCircle,
  AlertCircle,
  CheckCircle2,
  ArrowLeft,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { isEmailValido } from '../services/accessService';
import { SuporteModal } from '../components/SuporteModal';

type ModoLogin = 'entrar' | 'primeiro_acesso' | 'recuperar';

export const LoginView: React.FC = () => {
  const {
    entrarComGoogle,
    entrarComEmailSenha,
    criarPrimeiroAcessoEmailSenha,
    enviarRecuperacaoSenha,
  } = useAuth();

  const [modo, setModo] = useState<ModoLogin>('entrar');
  const [email, setEmail] = useState('');
  const [senha, setSenha] = useState('');
  const [confirmarSenha, setConfirmarSenha] = useState('');
  const [mostrarSenha, setMostrarSenha] = useState(false);
  const [mostrarConfirmarSenha, setMostrarConfirmarSenha] = useState(false);

  const [carregandoGoogle, setCarregandoGoogle] = useState(false);
  const [carregandoForm, setCarregandoForm] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [sucesso, setSucesso] = useState<string | null>(null);
  const [alertaPopupGoogle, setAlertaPopupGoogle] = useState(false);
  const [suporteAberto, setSuporteAberto] = useState(false);

  const limparMensagens = () => {
    setErro(null);
    setSucesso(null);
  };

  const handleTrocarModo = (novoModo: ModoLogin) => {
    setModo(novoModo);
    limparMensagens();
    setSenha('');
    setConfirmarSenha('');
  };

  const handleGoogleLogin = async () => {
    limparMensagens();
    setAlertaPopupGoogle(false);
    setCarregandoGoogle(true);
    try {
      const res = await entrarComGoogle();
      if (!res.ok) {
        if (res.popupFailed) {
          setAlertaPopupGoogle(true);
        }
        setErro(res.message || 'Não foi possível entrar com Google.');
      }
    } finally {
      setCarregandoGoogle(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    limparMensagens();

    if (!isEmailValido(email)) {
      setErro('Digite um e-mail válido. Exemplo: nome@gmail.com');
      return;
    }

    if (modo === 'recuperar') {
      setCarregandoForm(true);
      try {
        const res = await enviarRecuperacaoSenha(email);
        if (res.ok) {
          setSucesso(res.message || 'Link enviado! Confira seu e-mail.');
        } else {
          setErro(res.message || 'Não foi possível enviar o link agora.');
        }
      } finally {
        setCarregandoForm(false);
      }
      return;
    }

    if (senha.length < 6) {
      setErro('A senha precisa ter pelo menos 6 letras ou números.');
      return;
    }

    if (modo === 'primeiro_acesso') {
      if (senha !== confirmarSenha) {
        setErro('As duas senhas digitadas não estão iguais. Confira por favor.');
        return;
      }

      setCarregandoForm(true);
      try {
        const res = await criarPrimeiroAcessoEmailSenha(email, senha);
        if (!res.ok) {
          setErro(res.message || 'Não foi possível criar sua senha agora.');
        }
      } finally {
        setCarregandoForm(false);
      }
      return;
    }

    // Modo entrar
    setCarregandoForm(true);
    try {
      const res = await entrarComEmailSenha(email, senha);
      if (!res.ok) {
        setErro(res.message || 'Não foi possível entrar agora.');
      }
    } finally {
      setCarregandoForm(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#14251C] text-[#F5F0E6] flex flex-col justify-center px-4 py-8">
      <div className="max-w-md w-full mx-auto space-y-5">
        {/* Identidade da marca */}
        <div className="text-center space-y-2.5">
          <div className="w-16 h-16 rounded-2xl bg-[#20382A] border-2 border-[#354A37] flex items-center justify-center mx-auto shadow-md">
            <Sprout className="w-9 h-9 text-[#D9AD5B]" />
          </div>
          <h1 className="text-3xl font-bold text-[#F5F0E6] tracking-tight">
            Minha Safra
          </h1>
          <p className="text-base text-[#D8CEB8] font-medium">
            Do campo à venda, tudo mais simples.
          </p>
        </div>

        {/* Cartão principal de acesso */}
        <div className="bg-[#20382A] rounded-3xl p-5 sm:p-6 border-2 border-[#354A37] shadow-xl space-y-5">
          {modo !== 'recuperar' ? (
            <>
              <div className="text-center">
                <h2 className="text-xl sm:text-2xl font-bold text-[#F5F0E6]">
                  {modo === 'entrar' ? 'Entrar no aplicativo' : 'Primeiro acesso'}
                </h2>
                <p className="text-sm sm:text-base text-[#D8CEB8] mt-1">
                  Use o mesmo e-mail usado na compra.
                </p>
              </div>

              {/* Botão principal: Google */}
              <button
                id="btn-login-google"
                type="button"
                onClick={handleGoogleLogin}
                disabled={carregandoGoogle || carregandoForm}
                className="w-full min-h-[56px] py-3.5 px-4 bg-[#F5F0E6] hover:bg-[#D8CEB8] active:scale-[0.99] disabled:opacity-60 text-[#14251C] rounded-2xl font-bold text-base sm:text-lg shadow-md transition flex items-center justify-center gap-3"
              >
                <span className="w-7 h-7 rounded-full bg-white border border-gray-200 flex items-center justify-center font-extrabold text-[#14251C] text-base shadow-xs">
                  G
                </span>
                <span>
                  {carregandoGoogle ? 'Abrindo Google...' : 'Entrar com Google'}
                </span>
              </button>

              {/* Aviso especial se popup falhar no celular/iPhone */}
              {alertaPopupGoogle && (
                <div className="p-4 bg-[#14251C] rounded-2xl border-2 border-[#D9AD5B] space-y-1.5 text-sm sm:text-base">
                  <p className="font-bold text-[#D9AD5B]">
                    A janela do Google não abriu neste celular?
                  </p>
                  <p className="text-[#F5F0E6] leading-relaxed">
                    Sem problema! Preencha seu e-mail e senha logo abaixo para entrar direto pelo aplicativo.
                  </p>
                </div>
              )}

              {/* Divisor */}
              <div className="flex items-center gap-3">
                <div className="flex-1 h-px bg-[#354A37]" />
                <span className="text-xs sm:text-sm font-bold text-[#D8CEB8] uppercase tracking-wider">
                  ou entre com e-mail
                </span>
                <div className="flex-1 h-px bg-[#354A37]" />
              </div>

              {/* Alternar: Já tenho senha / Primeiro acesso */}
              <div className="grid grid-cols-2 gap-2 p-1.5 bg-[#14251C] rounded-2xl border border-[#354A37]">
                <button
                  id="tab-modo-entrar"
                  type="button"
                  onClick={() => handleTrocarModo('entrar')}
                  className={`min-h-[46px] py-2.5 px-3 rounded-xl font-bold text-sm sm:text-base transition ${
                    modo === 'entrar'
                      ? 'bg-[#C86F42] text-[#F5F0E6] shadow-sm'
                      : 'text-[#D8CEB8] hover:text-[#F5F0E6]'
                  }`}
                >
                  Já tenho senha
                </button>
                <button
                  id="tab-modo-primeiro-acesso"
                  type="button"
                  onClick={() => handleTrocarModo('primeiro_acesso')}
                  className={`min-h-[46px] py-2.5 px-3 rounded-xl font-bold text-sm sm:text-base transition ${
                    modo === 'primeiro_acesso'
                      ? 'bg-[#C86F42] text-[#F5F0E6] shadow-sm'
                      : 'text-[#D8CEB8] hover:text-[#F5F0E6]'
                  }`}
                >
                  Primeiro acesso
                </button>
              </div>
            </>
          ) : (
            <div className="space-y-2">
              <button
                type="button"
                onClick={() => handleTrocarModo('entrar')}
                className="inline-flex items-center gap-1.5 text-sm font-bold text-[#D9AD5B] hover:underline"
              >
                <ArrowLeft className="w-4 h-4" />
                <span>Voltar para Entrar</span>
              </button>
              <h2 className="text-xl sm:text-2xl font-bold text-[#F5F0E6]">
                Recuperar acesso
              </h2>
              <p className="text-sm sm:text-base text-[#D8CEB8] leading-relaxed">
                Digite seu e-mail abaixo. Vamos enviar um link para você escolher uma nova senha.
              </p>
            </div>
          )}

          {/* Feedback de erro */}
          {erro && (
            <div
              role="alert"
              className="p-4 bg-[#14251C] border-2 border-[#DC4C4C]/70 rounded-2xl flex items-start gap-3 text-sm sm:text-base text-[#F5F0E6]"
            >
              <AlertCircle className="w-5 h-5 text-[#EF4444] shrink-0 mt-0.5" />
              <span className="font-medium leading-relaxed">{erro}</span>
            </div>
          )}

          {/* Feedback de sucesso */}
          {sucesso && (
            <div
              role="status"
              className="p-4 bg-[#14251C] border-2 border-[#22C55E]/70 rounded-2xl flex items-start gap-3 text-sm sm:text-base text-[#F5F0E6]"
            >
              <CheckCircle2 className="w-5 h-5 text-[#4ADE80] shrink-0 mt-0.5" />
              <span className="font-medium leading-relaxed">{sucesso}</span>
            </div>
          )}

          {/* Formulário E-mail e Senha / Recuperar */}
          <form onSubmit={handleSubmit} className="space-y-4">
            {modo === 'primeiro_acesso' && (
              <div className="p-3.5 bg-[#14251C] rounded-2xl border border-[#354A37] text-sm text-[#D8CEB8] leading-relaxed">
                Crie uma senha fácil de lembrar (pelo menos <strong className="text-[#F5F0E6]">6 letras ou números</strong>). Depois vamos mandar um link de confirmação no seu e-mail.
              </div>
            )}

            <div>
              <label htmlFor="login-email" className="block text-base font-bold text-[#F5F0E6] mb-1.5">
                Seu e-mail
              </label>
              <div className="relative">
                <Mail className="w-5 h-5 text-[#D8CEB8] absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  id="login-email"
                  type="email"
                  inputMode="email"
                  autoComplete="email"
                  value={email}
                  onChange={e => setEmail(e.target.value)}
                  placeholder="exemplo@gmail.com"
                  className="w-full min-h-[52px] pl-12 pr-4 py-3 bg-[#14251C] border-2 border-[#354A37] focus:border-[#D9AD5B] rounded-2xl text-[#F5F0E6] placeholder-[#D8CEB8]/50 text-base sm:text-lg focus:outline-none transition"
                />
              </div>
            </div>

            {modo !== 'recuperar' && (
              <div>
                <label htmlFor="login-senha" className="block text-base font-bold text-[#F5F0E6] mb-1.5">
                  {modo === 'primeiro_acesso' ? 'Crie sua senha' : 'Sua senha'}
                </label>
                <div className="relative">
                  <Lock className="w-5 h-5 text-[#D8CEB8] absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    id="login-senha"
                    type={mostrarSenha ? 'text' : 'password'}
                    autoComplete={modo === 'primeiro_acesso' ? 'new-password' : 'current-password'}
                    value={senha}
                    onChange={e => setSenha(e.target.value)}
                    placeholder="Mínimo 6 caracteres"
                    className="w-full min-h-[52px] pl-12 pr-24 py-3 bg-[#14251C] border-2 border-[#354A37] focus:border-[#D9AD5B] rounded-2xl text-[#F5F0E6] placeholder-[#D8CEB8]/50 text-base sm:text-lg focus:outline-none transition"
                  />
                  <button
                    id="btn-toggle-senha"
                    type="button"
                    onClick={() => setMostrarSenha(v => !v)}
                    className="absolute right-2 top-1/2 -translate-y-1/2 px-3 py-2 rounded-xl bg-[#20382A] border border-[#354A37] text-[#D9AD5B] text-xs font-bold flex items-center gap-1.5 hover:bg-[#354A37]"
                  >
                    {mostrarSenha ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    <span>{mostrarSenha ? 'Ocultar' : 'Ver'}</span>
                  </button>
                </div>
              </div>
            )}

            {modo === 'primeiro_acesso' && (
              <div>
                <label htmlFor="login-confirmar-senha" className="block text-base font-bold text-[#F5F0E6] mb-1.5">
                  Repita a senha
                </label>
                <div className="relative">
                  <Lock className="w-5 h-5 text-[#D8CEB8] absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    id="login-confirmar-senha"
                    type={mostrarConfirmarSenha ? 'text' : 'password'}
                    autoComplete="new-password"
                    value={confirmarSenha}
                    onChange={e => setConfirmarSenha(e.target.value)}
                    placeholder="Digite a mesma senha"
                    className="w-full min-h-[52px] pl-12 pr-24 py-3 bg-[#14251C] border-2 border-[#354A37] focus:border-[#D9AD5B] rounded-2xl text-[#F5F0E6] placeholder-[#D8CEB8]/50 text-base sm:text-lg focus:outline-none transition"
                  />
                  <button
                    type="button"
                    onClick={() => setMostrarConfirmarSenha(v => !v)}
                    className="absolute right-2 top-1/2 -translate-y-1/2 px-3 py-2 rounded-xl bg-[#20382A] border border-[#354A37] text-[#D9AD5B] text-xs font-bold flex items-center gap-1.5 hover:bg-[#354A37]"
                  >
                    {mostrarConfirmarSenha ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    <span>{mostrarConfirmarSenha ? 'Ocultar' : 'Ver'}</span>
                  </button>
                </div>
              </div>
            )}

            <button
              id="btn-submit-login"
              type="submit"
              disabled={carregandoForm || carregandoGoogle}
              className="w-full min-h-[56px] py-3.5 px-5 bg-[#C86F42] hover:bg-[#b86134] active:scale-[0.99] disabled:opacity-60 text-[#F5F0E6] rounded-2xl font-bold text-base sm:text-lg shadow-lg transition flex items-center justify-center gap-2"
            >
              <span>
                {carregandoForm
                  ? 'Aguarde...'
                  : modo === 'entrar'
                  ? 'ENTRAR COM E-MAIL'
                  : modo === 'primeiro_acesso'
                  ? 'CRIAR SENHA E ENTRAR'
                  : 'ENVIAR LINK NO E-MAIL'}
              </span>
              <ArrowRight className="w-5 h-5" />
            </button>
          </form>

          {modo === 'entrar' && (
            <div className="text-center pt-1">
              <button
                id="btn-esqueci-senha"
                type="button"
                onClick={() => handleTrocarModo('recuperar')}
                className="text-base font-bold text-[#D9AD5B] hover:underline py-1"
              >
                Esqueci minha senha
              </button>
            </div>
          )}
        </div>

        {/* Botão de Ajuda / Suporte */}
        <button
          id="btn-login-ajuda"
          type="button"
          onClick={() => setSuporteAberto(true)}
          className="w-full min-h-[52px] py-3 px-4 bg-[#20382A] hover:bg-[#354A37]/70 text-[#D8CEB8] hover:text-[#F5F0E6] rounded-2xl border border-[#354A37] font-bold text-base transition flex items-center justify-center gap-2"
        >
          <HelpCircle className="w-5 h-5 text-[#D9AD5B]" />
          <span>Precisa de ajuda? Fale com o suporte</span>
        </button>
      </div>

      <SuporteModal
        isOpen={suporteAberto}
        onClose={() => setSuporteAberto(false)}
        emailUsuario={email.trim() || null}
      />
    </div>
  );
};
