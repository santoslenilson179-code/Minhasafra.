import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import {
  GoogleAuthProvider,
  User,
  createUserWithEmailAndPassword,
  onAuthStateChanged,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
} from 'firebase/auth';
import { auth, testConnection } from '../services/firebase';
import {
  consultarMinhaLiberacao,
  limparCacheNuvemAoSair,
  normalizarEmail,
  verificarAdminPorUid,
} from '../services/accessService';
import { Liberacao, StatusPortaoAcesso } from '../types';
import { isFalhaPopupGoogle, traduzirErroAuth } from '../utils/authMessages';

export interface AuthActionResult {
  ok: boolean;
  message?: string;
  popupFailed?: boolean;
  needsEmailVerification?: boolean;
}

interface AuthContextValue {
  user: User | null;
  authReady: boolean;
  isAdmin: boolean;
  liberacao: Liberacao | null;
  accessStatus: StatusPortaoAcesso;
  accessErrorMessage: string | null;
  entrarComGoogle: () => Promise<AuthActionResult>;
  entrarComEmailSenha: (email: string, senha: string) => Promise<AuthActionResult>;
  criarPrimeiroAcessoEmailSenha: (email: string, senha: string) => Promise<AuthActionResult>;
  reenviarVerificacaoEmail: () => Promise<AuthActionResult>;
  enviarRecuperacaoSenha: (email: string) => Promise<AuthActionResult>;
  recarregarAcesso: () => Promise<void>;
  sair: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [isAdmin, setIsAdmin] = useState(false);
  const [liberacao, setLiberacao] = useState<Liberacao | null>(null);
  const [accessStatus, setAccessStatus] = useState<StatusPortaoAcesso>('carregando');
  const [accessErrorMessage, setAccessErrorMessage] = useState<string | null>(null);

  const avaliarAcessoUsuario = useCallback(async (currentUser: User | null) => {
    if (!currentUser) {
      setIsAdmin(false);
      setLiberacao(null);
      setAccessErrorMessage(null);
      setAccessStatus('nao_autenticado');
      return;
    }

    setAccessStatus('carregando');
    setAccessErrorMessage(null);

    if (!currentUser.emailVerified || !currentUser.email) {
      setIsAdmin(false);
      setLiberacao(null);
      setAccessStatus('email_nao_verificado');
      return;
    }

    try {
      let hasAdminClaim = false;
      try {
        const tokenRes = await currentUser.getIdTokenResult();
        hasAdminClaim = tokenRes.claims?.admin === true;
      } catch {
        hasAdminClaim = false;
      }

      const [adminPorDoc, libDoc] = await Promise.all([
        verificarAdminPorUid(currentUser.uid),
        consultarMinhaLiberacao(currentUser.email),
      ]);

      const adminOk = hasAdminClaim || adminPorDoc;
      setIsAdmin(adminOk);
      setLiberacao(libDoc);

      if (libDoc && libDoc.status === 'ativo') {
        setAccessStatus('liberado');
      } else if (libDoc && (libDoc.status === 'bloqueado' || libDoc.status === 'reembolsado')) {
        setAccessStatus('bloqueado');
      } else {
        setAccessStatus('nao_liberado');
      }
    } catch (error) {
      console.error('Erro ao verificar liberação:', error);
      setIsAdmin(false);
      setLiberacao(null);
      setAccessErrorMessage(
        'Não foi possível verificar sua liberação agora. Confira sua internet e tente novamente.'
      );
      setAccessStatus('erro_verificacao');
    }
  }, []);

  useEffect(() => {
    void testConnection();
    const unsubscribe = onAuthStateChanged(auth, async currentUser => {
      setUser(currentUser);
      setAuthReady(true);
      await avaliarAcessoUsuario(currentUser);
    });
    return unsubscribe;
  }, [avaliarAcessoUsuario]);

  const entrarComGoogle = useCallback(async (): Promise<AuthActionResult> => {
    try {
      const provider = new GoogleAuthProvider();
      provider.setCustomParameters({ prompt: 'select_account' });
      await signInWithPopup(auth, provider);
      return { ok: true };
    } catch (error) {
      return {
        ok: false,
        popupFailed: isFalhaPopupGoogle(error),
        message: traduzirErroAuth(error),
      };
    }
  }, []);

  const entrarComEmailSenha = useCallback(
    async (email: string, senha: string): Promise<AuthActionResult> => {
      try {
        const cred = await signInWithEmailAndPassword(auth, normalizarEmail(email), senha);
        if (!cred.user.emailVerified) {
          return {
            ok: true,
            needsEmailVerification: true,
            message: 'Confirme seu e-mail antes de continuar.',
          };
        }
        return { ok: true };
      } catch (error) {
        return {
          ok: false,
          message: traduzirErroAuth(error),
        };
      }
    },
    []
  );

  const criarPrimeiroAcessoEmailSenha = useCallback(
    async (email: string, senha: string): Promise<AuthActionResult> => {
      try {
        auth.languageCode = 'pt-BR';
        const cred = await createUserWithEmailAndPassword(auth, normalizarEmail(email), senha);
        try {
          await sendEmailVerification(cred.user);
        } catch {
          // Mesmo se o envio imediato oscilar, o usuário verá o botão para reenviar
        }
        return {
          ok: true,
          needsEmailVerification: true,
          message:
            'Senha criada! Enviamos um link de confirmação para o seu e-mail. Abra seu e-mail, toque no link e depois volte aqui.',
        };
      } catch (error) {
        return {
          ok: false,
          message: traduzirErroAuth(error),
        };
      }
    },
    []
  );

  const reenviarVerificacaoEmail = useCallback(async (): Promise<AuthActionResult> => {
    if (!auth.currentUser) {
      return { ok: false, message: 'Entre na sua conta primeiro.' };
    }
    try {
      auth.languageCode = 'pt-BR';
      await sendEmailVerification(auth.currentUser);
      return {
        ok: true,
        message: 'Enviamos um novo link de confirmação para o seu e-mail. Confira também a pasta de spam.',
      };
    } catch (error) {
      return {
        ok: false,
        message: traduzirErroAuth(error),
      };
    }
  }, []);

  const enviarRecuperacaoSenha = useCallback(async (email: string): Promise<AuthActionResult> => {
    try {
      auth.languageCode = 'pt-BR';
      await sendPasswordResetEmail(auth, normalizarEmail(email));
      return {
        ok: true,
        message:
          'Enviamos as instruções para criar uma nova senha no seu e-mail. Confira a caixa de entrada e o spam.',
      };
    } catch (error) {
      return {
        ok: false,
        message: traduzirErroAuth(error),
      };
    }
  }, []);

  const recarregarAcesso = useCallback(async () => {
    const current = auth.currentUser;
    if (!current) {
      await avaliarAcessoUsuario(null);
      return;
    }
    try {
      await current.reload();
      await current.getIdToken(true);
    } catch {
      // Segue para avaliar com o estado disponível ou exibir aviso de conexão
    }
    const updatedUser = auth.currentUser;
    setUser(updatedUser);
    await avaliarAcessoUsuario(updatedUser);
  }, [avaliarAcessoUsuario]);

  const sair = useCallback(async () => {
    setIsAdmin(false);
    setLiberacao(null);
    setAccessErrorMessage(null);
    setAccessStatus('nao_autenticado');
    limparCacheNuvemAoSair();
    await signOut(auth);
  }, []);

  return (
    <AuthContext.Provider
      value={{
        user,
        authReady,
        isAdmin,
        liberacao,
        accessStatus,
        accessErrorMessage,
        entrarComGoogle,
        entrarComEmailSenha,
        criarPrimeiroAcessoEmailSenha,
        reenviarVerificacaoEmail,
        enviarRecuperacaoSenha,
        recarregarAcesso,
        sair,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth deve ser utilizado dentro de AuthProvider.');
  }
  return ctx;
}
