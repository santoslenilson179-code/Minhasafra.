# Especificação de Segurança do Firestore — Minha Safra (Etapa 1)

## 1. Invariantes de Segurança e Dados

1. **Bloqueio padrão global:** Todo caminho não declarado explicitamente é negado (`allow read, write: if false`).
2. **Autenticação e e-mail verificado obrigatórios:** Nenhuma leitura ou escrita de dados de usuário ou consulta de liberação funciona sem `request.auth != null` e `request.auth.token.email_verified == true`.
3. **Isolamento absoluto por `uid`:** Dados em `/users/{uid}/**` exigem `request.auth.uid == uid` E `data.uid == request.auth.uid` no payload. Cliente A não lê, lista, cria, edita ou exclui registros do Cliente B.
4. **Trava de liberação comercial no banco:** Mesmo autenticado e dono do `uid`, o acesso a `/users/{uid}` e suas subcoleções (`safras`, `gastos`, `vendas`, `producoes`) exige que exista `/liberacoes/{emailNormalizado}` com `status == 'ativo'`.
5. **Privacidade e anti-enumeração de compradores:** Em `/liberacoes/{emailNormalizado}`, clientes não têm permissão `list` (impossível listar outros compradores), nem escrita. O cliente só pode fazer `get` no documento cujo ID é exatamente `request.auth.token.email.lower()`.
6. **Autoridade administrativa protegida nas regras:** Escrita e listagem em `/liberacoes/{emailNormalizado}` exigem `isAdmin()`, verificado exclusivamente nas regras por `request.auth.token.admin == true` ou `exists(/databases/$(database)/documents/admins/$(request.auth.uid))`.
7. **Consistência relacional e integridade temporal:** `gastos`, `vendas` e `producoes` exigem `safraId` existente em `/users/{uid}/safras/{safraId}` (ou criado atomicamente no mesmo batch), `createdAt` imutável após criação e timestamps `== request.time`.
8. **Validação estrita de chaves, tipos e tamanhos:** Todos os documentos rejeitam campos desconhecidos (`hasOnly`), validam enums (`categoria`, `unidade`, `status`, `tipoAcesso`, `origem`), datas (`YYYY-MM-DD`), valores positivos (`> 0`) e comprimentos máximos de string.

## 2. Vetores de Ataque ("Dirty Dozen") que Devem Ser Rejeitados

1. **Usuário anônimo (`request.auth == null`)** tentando ler ou gravar em `/users/{uid}/safras` ou `/liberacoes/{email}`.
2. **Usuário logado sem e-mail verificado (`email_verified == false`)** tentando consultar `/liberacoes/{email}` ou gravar em `/users/{uid}`.
3. **Usuário logado e verificado, mas sem registro em `/liberacoes`** tentando criar perfil ou safra em `/users/{uid}`.
4. **Usuário com liberação `bloqueado` ou `reembolsado`** tentando ler ou gravar safras, gastos, vendas ou colheitas.
5. **Cliente tentando listar `/liberacoes`** (`list`) para descobrir e-mails de outros compradores.
6. **Cliente A tentando ler (`/liberacoes/{emailB}`) ou auto-liberar (`/liberacoes/{emailA}` com `status: 'ativo'`)**.
7. **Cliente A autenticado e ativo tentando ler, listar, editar ou excluir `/users/{uidB}/safras` ou `/users/{uidB}/gastos`**.
8. **Auto-promoção de privilégio (Privilege Escalation):** Cliente comum tentando criar ou alterar `/admins/{uid}` com um e-mail diferente do administrador autorizado.
9. **Shadow Update / Campo Fantasma:** Usuário ativo enviando campo extra não permitido (ex.: `isAdmin: true`, `plano: 'gratis'`) na criação ou atualização de `safra` ou `gasto`.
10. **Value & Type Poisoning:** Envio de gasto com `valor: -50`, `valor: "100"`, `categoria: "Invalida"`, `data: "ontem"`, ou string gigante (`> 200` chars) em `descricao`.
11. **ID Poisoning:** Tentativa de criar documento com ID contendo caracteres inválidos (`../outro`, espaços, ou > 128 caracteres).
12. **Orphaned Write & Temporal Spoofing:** Criar gasto apontando para `safraId` inexistente, ou tentando forjar `createdAt` no passado/futuro diferente de `request.time`, ou alterando `uid` / `createdAt` em um `update`.
