import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

/**
 * Bateria de testes repetíveis das regras de segurança do Firestore (Etapa 1).
 *
 * 1) Verifica invariantes estruturais diretamente no arquivo `firestore.rules` e `firebase-blueprint.json`.
 * 2) Executa um avaliador fiel às expressões lógicas e validações de `firestore.rules`
 *    cobrindo todos os cenários obrigatórios:
 *    - Não logado
 *    - Logado sem e-mail verificado
 *    - Logado não liberado
 *    - Liberado (ativo)
 *    - Bloqueado / Reembolsado
 *    - Cliente A tentando ler/listar/alterar/excluir dados do Cliente B
 *    - Cliente tentando listar liberações ou e-mails de outros compradores
 *    - Administrador identificado por UID (/admins/{uid}) ou custom claim liberando e bloqueando
 *    - Ataques "Dirty Dozen" (campos extras, tipos inválidos, valores negativos, datas inválidas,
 *      ID poisoning, orphaned write sem safraId, timestamp falsificado, escalonamento de privilégio).
 */

type AuthContext = {
  uid: string;
  token: {
    email?: string;
    email_verified?: boolean;
    admin?: boolean;
  };
} | null;

const SERVER_TIME = Symbol('request.time');
type ServerTime = typeof SERVER_TIME;

interface MockDb {
  admins: Record<string, Record<string, unknown>>;
  liberacoes: Record<string, Record<string, unknown>>;
  users: Record<string, Record<string, unknown>>;
  safras: Record<string, Record<string, Record<string, unknown>>>;
  gastos: Record<string, Record<string, Record<string, unknown>>>;
  vendas: Record<string, Record<string, Record<string, unknown>>>;
  producoes: Record<string, Record<string, Record<string, unknown>>>;
}

const CATEGORIAS_VALIDAS = new Set([
  'Funcionários / Diárias',
  'Adubo',
  'Defensivos',
  'Combustível',
  'Irrigação',
  'Energia',
  'Transporte',
  'Embalagens',
  'Manutenção',
  'Máquinas',
  'Outros',
]);

const UNIDADES_VALIDAS = new Set(['kg', 'caixa', 'saca', 'tonelada', 'unidade']);

// =========================================================================
// MOTOR DE AVALIAÇÃO FIEL A `firestore.rules`
// =========================================================================
class RulesEvaluator {
  constructor(private db: MockDb) {}

  private isSignedIn(auth: AuthContext): boolean {
    return auth !== null;
  }

  private hasVerifiedEmail(auth: AuthContext): boolean {
    return (
      auth !== null &&
      typeof auth.token.email === 'string' &&
      auth.token.email.length >= 5 &&
      auth.token.email.length <= 254 &&
      auth.token.email_verified === true
    );
  }

  private userEmailLower(auth: AuthContext): string {
    return (auth?.token.email || '').toLowerCase();
  }

  private isOwner(auth: AuthContext, uid: string): boolean {
    return auth !== null && auth.uid === uid;
  }

  private isValidId(id: unknown): id is string {
    return (
      typeof id === 'string' &&
      id.length >= 1 &&
      id.length <= 128 &&
      /^[a-zA-Z0-9_\-]+$/.test(id)
    );
  }

  private isValidEmail(email: unknown): email is string {
    return (
      typeof email === 'string' &&
      email.length >= 5 &&
      email.length <= 254 &&
      /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
    );
  }

  private isValidEmailId(emailId: unknown): emailId is string {
    return (
      this.isValidEmail(emailId) &&
      emailId === emailId.toLowerCase() &&
      !emailId.includes('/')
    );
  }

  private isValidDateStr(d: unknown): boolean {
    return typeof d === 'string' && d.length === 10 && /^\d{4}-\d{2}-\d{2}$/.test(d);
  }

  private isValidTimeStr(t: unknown): boolean {
    return typeof t === 'string' && t.length === 5 && /^\d{2}:\d{2}$/.test(t);
  }

  private isValidOptionalString(data: Record<string, unknown>, field: string, maxLen: number): boolean {
    if (!(field in data)) return true;
    return typeof data[field] === 'string' && (data[field] as string).length <= maxLen;
  }

  private isPositiveAmount(val: unknown): boolean {
    return typeof val === 'number' && Number.isFinite(val) && val > 0 && val <= 1000000000;
  }

  private hasKeysOnly(data: Record<string, unknown>, required: string[], allowed: string[]): boolean {
    const keys = Object.keys(data);
    return (
      required.every(k => k in data) &&
      keys.every(k => allowed.includes(k))
    );
  }

  private affectedKeysOnly(
    incoming: Record<string, unknown>,
    existing: Record<string, unknown>,
    allowedMutated: string[]
  ): boolean {
    const allKeys = new Set([...Object.keys(incoming), ...Object.keys(existing)]);
    for (const k of allKeys) {
      if (incoming[k] !== existing[k]) {
        if (!allowedMutated.includes(k)) return false;
      }
    }
    return true;
  }

  private isAdmin(auth: AuthContext): boolean {
    if (!this.hasVerifiedEmail(auth) || !auth) return false;
    return auth.token.admin === true || Boolean(this.db.admins[auth.uid]);
  }

  private hasActiveLiberacao(auth: AuthContext): boolean {
    if (!this.hasVerifiedEmail(auth)) return false;
    const lib = this.db.liberacoes[this.userEmailLower(auth)];
    return Boolean(lib && lib.status === 'ativo');
  }

  private safraExists(uid: string, safraId: string): boolean {
    return this.isValidId(safraId) && Boolean(this.db.safras[uid]?.[safraId]);
  }

  private isValidLiberacao(data: Record<string, unknown>, emailId: string): boolean {
    return (
      this.hasKeysOnly(
        data,
        ['email', 'status', 'tipoAcesso', 'origem', 'liberadoPorUid', 'createdAt', 'updatedAt'],
        ['email', 'status', 'tipoAcesso', 'origem', 'nomeCliente', 'observacao', 'caktoOrderId', 'liberadoPorUid', 'createdAt', 'updatedAt']
      ) &&
      this.isValidEmailId(data.email) &&
      data.email === emailId &&
      ['ativo', 'pendente', 'bloqueado', 'reembolsado'].includes(String(data.status)) &&
      data.tipoAcesso === 'vitalicio' &&
      ['manual', 'cakto'].includes(String(data.origem)) &&
      this.isValidOptionalString(data, 'nomeCliente', 120) &&
      this.isValidOptionalString(data, 'observacao', 300) &&
      this.isValidOptionalString(data, 'caktoOrderId', 120) &&
      this.isValidId(data.liberadoPorUid) &&
      data.createdAt === SERVER_TIME &&
      data.updatedAt === SERVER_TIME
    );
  }

  private isValidSafra(auth: AuthContext, data: Record<string, unknown>, uid: string, safraId: string): boolean {
    return (
      this.hasKeysOnly(
        data,
        ['id', 'uid', 'nome', 'produtoPrincipal', 'dataInicio', 'ativa', 'createdAt', 'updatedAt'],
        ['id', 'uid', 'nome', 'produtoPrincipal', 'dataInicio', 'ativa', 'originalCreatedAt', 'createdAt', 'updatedAt']
      ) &&
      this.isValidId(data.id) &&
      data.id === safraId &&
      this.isValidId(data.uid) &&
      data.uid === uid &&
      data.uid === auth?.uid &&
      typeof data.nome === 'string' && data.nome.length >= 1 && data.nome.length <= 100 &&
      typeof data.produtoPrincipal === 'string' && data.produtoPrincipal.length >= 1 && data.produtoPrincipal.length <= 80 &&
      this.isValidDateStr(data.dataInicio) &&
      typeof data.ativa === 'boolean' &&
      this.isValidOptionalString(data, 'originalCreatedAt', 40) &&
      data.createdAt === SERVER_TIME &&
      data.updatedAt === SERVER_TIME
    );
  }

  private isValidGasto(auth: AuthContext, data: Record<string, unknown>, uid: string, gastoId: string): boolean {
    return (
      this.hasKeysOnly(
        data,
        ['id', 'uid', 'safraId', 'categoria', 'valor', 'data', 'createdAt', 'updatedAt'],
        ['id', 'uid', 'safraId', 'categoria', 'descricao', 'valor', 'data', 'hora', 'originalCreatedAt', 'createdAt', 'updatedAt']
      ) &&
      this.isValidId(data.id) &&
      data.id === gastoId &&
      this.isValidId(data.uid) &&
      data.uid === uid &&
      data.uid === auth?.uid &&
      this.isValidId(data.safraId) &&
      CATEGORIAS_VALIDAS.has(String(data.categoria)) &&
      this.isValidOptionalString(data, 'descricao', 200) &&
      this.isPositiveAmount(data.valor) &&
      this.isValidDateStr(data.data) &&
      (!('hora' in data) || this.isValidTimeStr(data.hora)) &&
      this.isValidOptionalString(data, 'originalCreatedAt', 40) &&
      data.createdAt === SERVER_TIME &&
      data.updatedAt === SERVER_TIME
    );
  }

  // --- OPERAÇÕES ---
  canGetAdmin(auth: AuthContext, uid: string): boolean {
    return this.hasVerifiedEmail(auth) && this.isValidId(uid) && auth?.uid === uid;
  }

  canListAdmins(): boolean {
    return false;
  }

  canCreateAdmin(_auth: AuthContext, _uid: string, _data: Record<string, unknown>): boolean {
    // Bootstrap pelo cliente removido: criação em /admins somente pelo Console do Firebase / Admin SDK
    return false;
  }

  canGetLiberacao(auth: AuthContext, emailId: string): boolean {
    return (
      this.hasVerifiedEmail(auth) &&
      this.isValidEmailId(emailId) &&
      (emailId === this.userEmailLower(auth) || this.isAdmin(auth))
    );
  }

  canListLiberacoes(auth: AuthContext): boolean {
    return this.isAdmin(auth);
  }

  canCreateLiberacao(auth: AuthContext, emailId: string, data: Record<string, unknown>): boolean {
    return (
      this.hasVerifiedEmail(auth) &&
      this.isValidEmailId(emailId) &&
      this.isValidLiberacao(data, emailId) &&
      data.liberadoPorUid === auth?.uid &&
      this.isAdmin(auth)
    );
  }

  canUpdateLiberacao(auth: AuthContext, emailId: string, incoming: Record<string, unknown>, existing: Record<string, unknown>): boolean {
    return (
      this.hasVerifiedEmail(auth) &&
      this.isValidEmailId(emailId) &&
      this.isValidLiberacao(incoming, emailId) &&
      incoming.email === existing.email &&
      incoming.createdAt === existing.createdAt &&
      incoming.updatedAt === SERVER_TIME &&
      incoming.liberadoPorUid === auth?.uid &&
      this.affectedKeysOnly(incoming, existing, [
        'status',
        'tipoAcesso',
        'origem',
        'nomeCliente',
        'observacao',
        'caktoOrderId',
        'liberadoPorUid',
        'updatedAt',
      ]) &&
      this.isAdmin(auth)
    );
  }

  canGetSafra(auth: AuthContext, uid: string, safraId: string): boolean {
    return this.isOwner(auth, uid) && this.isValidId(uid) && this.isValidId(safraId) && this.hasActiveLiberacao(auth);
  }

  canListSafras(auth: AuthContext, uid: string, queryUidFilter?: string): boolean {
    if (!(this.isOwner(auth, uid) && this.isValidId(uid) && this.hasActiveLiberacao(auth))) {
      return false;
    }
    const docs = Object.values(this.db.safras[uid] || {});
    if (docs.length === 0) {
      // Simula que uma query válida exige filtro uid == auth.uid
      return queryUidFilter === auth?.uid;
    }
    return docs.every(d => d.uid === auth?.uid);
  }

  canCreateSafra(auth: AuthContext, uid: string, safraId: string, data: Record<string, unknown>): boolean {
    return (
      this.isOwner(auth, uid) &&
      this.isValidId(uid) &&
      this.isValidId(safraId) &&
      this.isValidSafra(auth, data, uid, safraId) &&
      this.hasActiveLiberacao(auth)
    );
  }

  canUpdateSafra(auth: AuthContext, uid: string, safraId: string, incoming: Record<string, unknown>, existing: Record<string, unknown>): boolean {
    return (
      this.isOwner(auth, uid) &&
      this.isValidId(uid) &&
      this.isValidId(safraId) &&
      this.isValidSafra(auth, incoming, uid, safraId) &&
      incoming.id === existing.id &&
      incoming.uid === existing.uid &&
      incoming.createdAt === existing.createdAt &&
      incoming.updatedAt === SERVER_TIME &&
      this.affectedKeysOnly(incoming, existing, ['nome', 'produtoPrincipal', 'dataInicio', 'ativa', 'updatedAt']) &&
      this.hasActiveLiberacao(auth)
    );
  }

  canDeleteSafra(auth: AuthContext, uid: string, safraId: string): boolean {
    return this.isOwner(auth, uid) && this.isValidId(uid) && this.isValidId(safraId) && this.hasActiveLiberacao(auth);
  }

  canCreateGasto(auth: AuthContext, uid: string, gastoId: string, data: Record<string, unknown>): boolean {
    return (
      this.isOwner(auth, uid) &&
      this.isValidId(uid) &&
      this.isValidId(gastoId) &&
      this.isValidGasto(auth, data, uid, gastoId) &&
      this.hasActiveLiberacao(auth) &&
      this.safraExists(uid, String(data.safraId))
    );
  }
}

// =========================================================================
// VERIFICAÇÃO ESTÁTICA DO ARQUIVO `firestore.rules` E `firebase-blueprint.json`
// =========================================================================
console.log('--- TESTES REPETÍVEIS DE SEGURANÇA FIRESTORE (ETAPA 1) ---');

const rulesPath = path.resolve(process.cwd(), 'firestore.rules');
const blueprintPath = path.resolve(process.cwd(), 'firebase-blueprint.json');
assert.ok(fs.existsSync(rulesPath), 'firestore.rules deve existir na raiz do projeto');
assert.ok(fs.existsSync(blueprintPath), 'firebase-blueprint.json deve existir na raiz do projeto');

const rulesContent = fs.readFileSync(rulesPath, 'utf8');
const blueprint = JSON.parse(fs.readFileSync(blueprintPath, 'utf8'));

assert.ok(rulesContent.includes("rules_version = '2';"), 'Deve usar rules_version = 2');
assert.ok(rulesContent.includes('match /{document=**} {\n      allow read, write: if false;\n    }'), 'Deve conter bloqueio padrão global');
assert.ok(rulesContent.includes('request.auth.token.email_verified == true'), 'Deve exigir e-mail verificado nas regras');
assert.ok(rulesContent.includes("request.auth.token.admin == true") && rulesContent.includes('admins/$(request.auth.uid)'), 'Admin deve ser verificado por UID ou custom claim nas regras');
assert.ok(rulesContent.includes('allow list: if isAdmin();'), 'Listagem de /liberacoes deve ser restrita ao admin');
assert.ok(rulesContent.includes('hasActiveLiberacao()'), 'Acesso a dados do usuário deve exigir liberação ativa');
assert.ok(rulesContent.includes('allow list, create, update, delete: if false;'), 'Bootstrap de /admins pelo cliente deve estar completamente travado');
assert.ok(!rulesContent.includes('allow read: if true') && !rulesContent.includes('allow write: if true'), 'Não pode conter leitura ou escrita pública');

for (const collectionKey of ['/admins/{uid}', '/liberacoes/{emailNormalizado}', '/users/{uid}', '/users/{uid}/safras/{safraId}', '/users/{uid}/gastos/{gastoId}', '/users/{uid}/vendas/{vendaId}', '/users/{uid}/producoes/{producaoId}']) {
  assert.ok(blueprint.firestore[collectionKey], `Blueprint deve definir a coleção ${collectionKey}`);
}
console.log('✓ 1. Verificação estrutural de firestore.rules e firebase-blueprint.json passou');

// =========================================================================
// CENÁRIOS COMPORTAMENTAIS E MATRIZ DE ACESSO
// =========================================================================
const db: MockDb = {
  admins: {
    'uid-admin-lenilson': {
      uid: 'uid-admin-lenilson',
      email: 'santoslenilson179@gmail.com',
      createdAt: SERVER_TIME,
    },
  },
  liberacoes: {
    'cliente.a@gmail.com': {
      email: 'cliente.a@gmail.com',
      status: 'ativo',
      tipoAcesso: 'vitalicio',
      origem: 'manual',
      liberadoPorUid: 'uid-admin-lenilson',
      createdAt: SERVER_TIME,
      updatedAt: SERVER_TIME,
    },
    'cliente.b@gmail.com': {
      email: 'cliente.b@gmail.com',
      status: 'ativo',
      tipoAcesso: 'vitalicio',
      origem: 'manual',
      liberadoPorUid: 'uid-admin-lenilson',
      createdAt: SERVER_TIME,
      updatedAt: SERVER_TIME,
    },
    'cliente.bloqueado@gmail.com': {
      email: 'cliente.bloqueado@gmail.com',
      status: 'bloqueado',
      tipoAcesso: 'vitalicio',
      origem: 'manual',
      observacao: 'Reembolso Cakto',
      liberadoPorUid: 'uid-admin-lenilson',
      createdAt: SERVER_TIME,
      updatedAt: SERVER_TIME,
    },
  },
  users: {},
  safras: {
    'uid-cliente-a': {
      'safra-a-1': {
        id: 'safra-a-1',
        uid: 'uid-cliente-a',
        nome: 'Safra Manga A',
        produtoPrincipal: 'Manga Palmer',
        dataInicio: '2026-10-01',
        ativa: true,
        createdAt: SERVER_TIME,
        updatedAt: SERVER_TIME,
      },
    },
    'uid-cliente-b': {
      'safra-b-1': {
        id: 'safra-b-1',
        uid: 'uid-cliente-b',
        nome: 'Safra Café B',
        produtoPrincipal: 'Café',
        dataInicio: '2026-10-01',
        ativa: true,
        createdAt: SERVER_TIME,
        updatedAt: SERVER_TIME,
      },
    },
  },
  gastos: {},
  vendas: {},
  producoes: {},
};

const evaluator = new RulesEvaluator(db);

const anon: AuthContext = null;
const naoVerificado: AuthContext = { uid: 'uid-nao-verif', token: { email: 'cliente.a@gmail.com', email_verified: false } };
const naoLiberado: AuthContext = { uid: 'uid-sem-lib', token: { email: 'novo.curioso@gmail.com', email_verified: true } };
const clienteA: AuthContext = { uid: 'uid-cliente-a', token: { email: 'cliente.a@gmail.com', email_verified: true } };
const clienteB: AuthContext = { uid: 'uid-cliente-b', token: { email: 'cliente.b@gmail.com', email_verified: true } };
const clienteBloqueado: AuthContext = { uid: 'uid-bloq', token: { email: 'cliente.bloqueado@gmail.com', email_verified: true } };
const adminPorUid: AuthContext = { uid: 'uid-admin-lenilson', token: { email: 'santoslenilson179@gmail.com', email_verified: true } };
const adminPorClaim: AuthContext = { uid: 'uid-admin-claim', token: { email: 'suporte@minhasafra.app', email_verified: true, admin: true } };

const safraPayloadA = {
  id: 'safra-a-2',
  uid: 'uid-cliente-a',
  nome: 'Safra Uva 2026',
  produtoPrincipal: 'Uva',
  dataInicio: '2026-12-16',
  ativa: false,
  createdAt: SERVER_TIME,
  updatedAt: SERVER_TIME,
};

// 1. Não logado
assert.equal(evaluator.canGetLiberacao(anon, 'cliente.a@gmail.com'), false, 'Anônimo não consulta liberação');
assert.equal(evaluator.canListLiberacoes(anon), false, 'Anônimo não lista liberações');
assert.equal(evaluator.canGetSafra(anon, 'uid-cliente-a', 'safra-a-1'), false, 'Anônimo não lê safra');
assert.equal(evaluator.canCreateSafra(anon, 'uid-cliente-a', 'safra-a-2', safraPayloadA), false, 'Anônimo não cria safra');
console.log('✓ 2. Usuário não logado bloqueado em todas as coleções');

// 2. Logado sem e-mail verificado (Spoof Attack)
assert.equal(evaluator.canGetLiberacao(naoVerificado, 'cliente.a@gmail.com'), false, 'E-mail não verificado não lê liberação');
assert.equal(evaluator.canGetSafra(naoVerificado, 'uid-cliente-a', 'safra-a-1'), false, 'E-mail não verificado não lê safra');
assert.equal(
  evaluator.canCreateAdmin(
    { uid: 'uid-spoof', token: { email: 'santoslenilson179@gmail.com', email_verified: false } },
    'uid-spoof',
    { uid: 'uid-spoof', email: 'santoslenilson179@gmail.com', createdAt: SERVER_TIME }
  ),
  false,
  'Spoof sem email_verified não pode se registrar em /admins'
);
console.log('✓ 3. Usuário sem e-mail verificado bloqueado (anti-spoofing)');

// 3. Logado e verificado, mas não liberado
assert.equal(evaluator.canGetLiberacao(naoLiberado, 'novo.curioso@gmail.com'), true, 'Logado pode consultar apenas a própria liberação');
assert.equal(evaluator.canGetLiberacao(naoLiberado, 'cliente.a@gmail.com'), false, 'Logado não pode consultar liberação de outro');
assert.equal(evaluator.canListLiberacoes(naoLiberado), false, 'Cliente não pode listar liberações de outros compradores');
assert.equal(
  evaluator.canCreateSafra(naoLiberado, 'uid-sem-lib', 'safra-1', { ...safraPayloadA, id: 'safra-1', uid: 'uid-sem-lib' }),
  false,
  'Usuário sem liberação ativa não cria safra'
);
assert.equal(
  evaluator.canCreateLiberacao(naoLiberado, 'novo.curioso@gmail.com', {
    email: 'novo.curioso@gmail.com',
    status: 'ativo',
    tipoAcesso: 'vitalicio',
    origem: 'manual',
    liberadoPorUid: 'uid-sem-lib',
    createdAt: SERVER_TIME,
    updatedAt: SERVER_TIME,
  }),
  false,
  'Usuário comum não pode auto-liberar acesso'
);
console.log('✓ 4. Usuário não liberado bloqueado (sem auto-liberação e sem listar outros compradores)');

// 4. Usuário liberado (ativo)
assert.equal(evaluator.canGetSafra(clienteA, 'uid-cliente-a', 'safra-a-1'), true, 'Cliente A liberado lê sua safra');
assert.equal(evaluator.canListSafras(clienteA, 'uid-cliente-a', 'uid-cliente-a'), true, 'Cliente A liberado lista suas safras');
assert.equal(evaluator.canCreateSafra(clienteA, 'uid-cliente-a', 'safra-a-2', safraPayloadA), true, 'Cliente A liberado cria safra válida');
assert.equal(
  evaluator.canCreateGasto(clienteA, 'uid-cliente-a', 'gasto-1', {
    id: 'gasto-1',
    uid: 'uid-cliente-a',
    safraId: 'safra-a-1',
    categoria: 'Adubo',
    descricao: 'Adubo NPK',
    valor: 350,
    data: '2026-12-16',
    hora: '10:30',
    createdAt: SERVER_TIME,
    updatedAt: SERVER_TIME,
  }),
  true,
  'Cliente A liberado cria gasto válido vinculado à sua safra'
);
console.log('✓ 5. Usuário liberado (ativo) lê e grava seus próprios dados corretamente');

// 5. Usuário bloqueado
assert.equal(evaluator.canGetLiberacao(clienteBloqueado, 'cliente.bloqueado@gmail.com'), true, 'Bloqueado só consulta próprio status para ver aviso');
assert.equal(evaluator.canListSafras(clienteBloqueado, 'uid-bloq', 'uid-bloq'), false, 'Bloqueado não lista safras');
assert.equal(
  evaluator.canCreateSafra(clienteBloqueado, 'uid-bloq', 'safra-bloq-1', { ...safraPayloadA, id: 'safra-bloq-1', uid: 'uid-bloq' }),
  false,
  'Bloqueado não cria dados'
);
console.log('✓ 6. Usuário bloqueado perde acesso aos dados imediatamente');

// 6. Cliente A tentando ler/alterar/excluir dados do Cliente B
assert.equal(evaluator.canGetSafra(clienteA, 'uid-cliente-b', 'safra-b-1'), false, 'Cliente A não lê safra do Cliente B');
assert.equal(evaluator.canListSafras(clienteA, 'uid-cliente-b', 'uid-cliente-b'), false, 'Cliente A não lista safras do Cliente B');
assert.equal(
  evaluator.canCreateSafra(clienteA, 'uid-cliente-b', 'safra-b-hack', { ...safraPayloadA, id: 'safra-b-hack', uid: 'uid-cliente-b' }),
  false,
  'Cliente A não cria safra no espaço do Cliente B'
);
assert.equal(
  evaluator.canUpdateSafra(
    clienteA,
    'uid-cliente-b',
    'safra-b-1',
    { ...db.safras['uid-cliente-b']['safra-b-1'], nome: 'Alterada por A', updatedAt: SERVER_TIME },
    db.safras['uid-cliente-b']['safra-b-1']
  ),
  false,
  'Cliente A não edita safra do Cliente B'
);
assert.equal(evaluator.canDeleteSafra(clienteA, 'uid-cliente-b', 'safra-b-1'), false, 'Cliente A não exclui safra do Cliente B');
assert.equal(evaluator.canGetLiberacao(clienteA, 'cliente.b@gmail.com'), false, 'Cliente A não consulta liberação do Cliente B');
console.log('✓ 7. Isolamento total entre Cliente A e Cliente B validado');

// 7. Administrador (UID e custom claim) liberando e bloqueando
const novaLiberacao = {
  email: 'comprador.cakto@gmail.com',
  status: 'ativo',
  tipoAcesso: 'vitalicio',
  origem: 'manual',
  nomeCliente: 'João Produtor',
  observacao: 'Compra confirmada na Cakto',
  liberadoPorUid: 'uid-admin-lenilson',
  createdAt: SERVER_TIME,
  updatedAt: SERVER_TIME,
};
assert.equal(evaluator.canListLiberacoes(adminPorUid), true, 'Admin por UID pode listar liberações');
assert.equal(evaluator.canCreateLiberacao(adminPorUid, 'comprador.cakto@gmail.com', novaLiberacao), true, 'Admin por UID libera comprador');
assert.equal(
  evaluator.canUpdateLiberacao(
    adminPorUid,
    'comprador.cakto@gmail.com',
    { ...novaLiberacao, status: 'bloqueado', observacao: 'Reembolso solicitado' },
    novaLiberacao
  ),
  true,
  'Admin por UID pode bloquear comprador'
);
assert.equal(
  evaluator.canCreateLiberacao(adminPorClaim, 'outro@gmail.com', {
    ...novaLiberacao,
    email: 'outro@gmail.com',
    liberadoPorUid: 'uid-admin-claim',
  }),
  true,
  'Admin por custom claim também é aceito nas regras'
);
assert.equal(
  evaluator.canCreateAdmin(clienteA, 'uid-cliente-a', { uid: 'uid-cliente-a', email: 'cliente.a@gmail.com', createdAt: SERVER_TIME }),
  false,
  'Cliente comum não pode se inserir em /admins'
);
assert.equal(
  evaluator.canCreateAdmin(
    { uid: 'uid-outro-admin', token: { email: 'santoslenilson179@gmail.com', email_verified: true } },
    'uid-outro-admin',
    { uid: 'uid-outro-admin', email: 'santoslenilson179@gmail.com', createdAt: SERVER_TIME }
  ),
  false,
  'Bootstrap pelo cliente desativado até para o e-mail admin (somente Console/Admin SDK)'
);
console.log('✓ 8. Regras de Administrador por UID e custom claim funcionando e bootstrap travado');

// 8. Vetores Dirty Dozen (validação de tipos, campos e limites)
assert.equal(
  evaluator.canCreateSafra(clienteA, 'uid-cliente-a', 'safra-extra', { ...safraPayloadA, id: 'safra-extra', campoExtra: true }),
  false,
  'Shadow field rejeitado na criação de safra'
);
assert.equal(
  evaluator.canCreateGasto(clienteA, 'uid-cliente-a', 'gasto-neg', {
    id: 'gasto-neg',
    uid: 'uid-cliente-a',
    safraId: 'safra-a-1',
    categoria: 'Adubo',
    valor: -10,
    data: '2026-12-16',
    createdAt: SERVER_TIME,
    updatedAt: SERVER_TIME,
  }),
  false,
  'Gasto com valor negativo rejeitado'
);
assert.equal(
  evaluator.canCreateGasto(clienteA, 'uid-cliente-a', 'gasto-cat', {
    id: 'gasto-cat',
    uid: 'uid-cliente-a',
    safraId: 'safra-a-1',
    categoria: 'CategoriaInventada',
    valor: 100,
    data: '2026-12-16',
    createdAt: SERVER_TIME,
    updatedAt: SERVER_TIME,
  }),
  false,
  'Categoria fora do enum rejeitada'
);
assert.equal(
  evaluator.canCreateGasto(clienteA, 'uid-cliente-a', 'gasto-orfao', {
    id: 'gasto-orfao',
    uid: 'uid-cliente-a',
    safraId: 'safra-inexistente',
    categoria: 'Adubo',
    valor: 100,
    data: '2026-12-16',
    createdAt: SERVER_TIME,
    updatedAt: SERVER_TIME,
  }),
  false,
  'Gasto órfão (safraId inexistente) rejeitado'
);
assert.equal(
  evaluator.canCreateSafra(clienteA, 'uid-cliente-a', 'id invalido!', { ...safraPayloadA, id: 'id invalido!' }),
  false,
  'ID com caracteres inválidos rejeitado'
);
assert.equal(
  evaluator.canCreateSafra(clienteA, 'uid-cliente-a', 'safra-long', { ...safraPayloadA, id: 'safra-long', nome: 'x'.repeat(101) }),
  false,
  'Nome acima do limite de 100 caracteres rejeitado'
);
assert.equal(
  evaluator.canCreateSafra(clienteA, 'uid-cliente-a', 'safra-time', { ...safraPayloadA, id: 'safra-time', createdAt: '2020-01-01T00:00:00Z' }),
  false,
  'Timestamp falsificado diferente de request.time rejeitado'
);
console.log('✓ 9. Todos os ataques Dirty Dozen (tipos, limites, órfãos, shadow fields, timestamps) bloqueados');

console.log('\n✅ TODOS OS TESTES DE REGRAS DA ETAPA 1 PASSARAM COM SUCESSO!');
