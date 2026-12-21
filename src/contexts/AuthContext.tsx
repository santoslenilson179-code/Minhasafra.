import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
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
import { auth } from '../services/firebase';
import {
  consultarMinhaLiberacao,
  limparCacheNuvemAoSair,
  normalizarEmail,
  verificarAdminPorUid,
} from '../services/accessService';
import { limparCacheEmMemoriaNuvem } from '../services/cloudStorage';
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
  accessConfirmedUid: string | null;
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
  const [accessConfirmedUid, setAccessConfirmedUid] = useState<string | null>(null);
  const [accessErrorMessage, setAccessErrorMessage] = useState<string | null>(null);
  const lastUidRef = useRef<string | null>(null);
  const evalSeqRef = useRef(0);

  const avaliarAcessoUsuario = useCallback(async (currentUser: User | null, forceTokenRefresh = false) => {
    const seq = ++evalSeqRef.current;
    const aindaAtual = () => seq === evalSeqRef.current;

    if (!currentUser) {
      setIsAdmin(false);
      setLiberacao(null);
      setAccessConfirmedUid(null);
      setAccessErrorMessage(null);
      setAccessStatus('nao_autenticado');
      return;
    }

    setAccessStatus('carregando');
    setAccessConfirmedUid(null);
    setAccessErrorMessage(null);

    if (!currentUser.emailVerified || !currentUser.email) {
      setIsAdmin(false);
      setLiberacao(null);
      setAccessConfirmedUid(null);
      setAccessStatus('email_nao_verificado');
      return;
    }

    try {
      let hasAdminClaim = false;
      try {
        let tokenRes = await currentUser.getIdTokenResult(forceTokenRefresh);
        // Se o token em cache ainda não refletir email_verified=true (ex: logo após confirmar o link),
        // força renovação antes de consultar Firestore para evitar permission-denied transitório.
        if (!forceTokenRefresh && tokenRes.claims?.email_verified !== true) {
          tokenRes = await currentUser.getIdTokenResult(true);
        }
        hasAdminClaim = tokenRes.claims?.admin === true;
      } catch {
        hasAdminClaim = false;
      }

      if (!aindaAtual() || auth.currentUser?.uid !== currentUser.uid) return;

      let timeoutId: number | undefined;
      const [adminPorDoc, libDoc] = await Promise.race([
        Promise.all([
          verificarAdminPorUid(currentUser.uid),
          consultarMinhaLiberacao(currentUser.email),
        ]),
        new Promise<never>((_, reject) => {
          timeoutId = window.setTimeout(
            () => reject(new Error('Tempo esgotado ao verificar liberação.')),
            12000
          );
        }),
      ]).finally(() => {
        if (timeoutId !== undefined) {
          window.clearTimeout(timeoutId);
        }
      });

      if (!aindaAtual() || auth.currentUser?.uid !== currentUser.uid) return;

      const adminOk = hasAdminClaim || adminPorDoc;
      setIsAdmin(adminOk);
      setLiberacao(libDoc);

      if (libDoc && libDoc.status === 'ativo') {
        setAccessConfirmedUid(currentUser.uid);
        setAccessStatus('liberado');
      } else if (libDoc && (libDoc.status === 'bloqueado' || libDoc.status === 'reembolsado')) {
        setAccessConfirmedUid(null);
        setAccessStatus('bloqueado');
      } else {
        setAccessConfirmedUid(null);
        setAccessStatus('nao_liberado');
      }
    } catch (error) {
      if (!aindaAtual()) return;
      console.error('Erro ao verificar liberação:', error);
      setIsAdmin(false);
      setLiberacao(null);
      setAccessConfirmedUid(null);
      setAccessErrorMessage(
        'Não foi possível verificar sua liberação agora. Confira sua internet e tente novamente.'
      );
      setAccessStatus('erro_verificacao');
    }
  }, []);

  useEffect(() => {
    let authResolved = false;

    const fallbackTimer = window.setTimeout(() => {
      if (!authResolved) {
        setAuthReady(true);
        setAccessStatus(prev => (prev === 'carregando' ? 'nao_autenticado' : prev));
      }
    }, 10000);

    const unsubscribe = onAuthStateChanged(
      auth,
      async currentUser => {
        authResolved = true;
        window.clearTimeout(fallbackTimer);
        const nextUid = currentUser?.uid ?? null;
        if (lastUidRef.current !== null && lastUidRef.current !== nextUid) {
          limparCacheNuvemAoSair();
          limparCacheEmMemoriaNuvem();
        } else if (nextUid === null) {
          limparCacheEmMemoriaNuvem();
        }
        lastUidRef.current = nextUid;
        setUser(currentUser);
        setAuthReady(true);
        await avaliarAcessoUsuario(currentUser);
      },
      error => {
        authResolved = true;
        window.clearTimeout(fallbackTimer);
        console.error('Erro ao iniciar autenticação:', error);
        evalSeqRef.current++;
        lastUidRef.current = null;
        limparCacheNuvemAoSair();
        limparCacheEmMemoriaNuvem();
        setUser(null);
        setIsAdmin(false);
        setLiberacao(null);
        setAccessConfirmedUid(null);
        setAuthReady(true);
        setAccessStatus('nao_autenticado');
      }
    );

    return () => {
      window.clearTimeout(fallbackTimer);
      unsubscribe();
    };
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
    await avaliarAcessoUsuario(updatedUser, true);
  }, [avaliarAcessoUsuario]);

  const sair = useCallback(async () => {
    evalSeqRef.current++;
    lastUidRef.current = null;
    setIsAdmin(false);
    setLiberacao(null);
    setAccessConfirmedUid(null);
    setAccessErrorMessage(null);
    setAccessStatus('nao_autenticado');
    limparCacheNuvemAoSair();
    limparCacheEmMemoriaNuvem();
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
        accessConfirmedUid,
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
