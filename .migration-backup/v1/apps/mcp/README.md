# Ponte MCP — Imperador V1 (para ChatGPT / Dot)

Servidor **Model Context Protocol** (Streamable HTTP) que expõe a API do Imperador V1 Oficial como
ferramentas para o ChatGPT. Ele lê o contrato Dot (`packages/contracts/openapi.json`) e agrupa as
**291 operações** em **12 ferramentas** (uma por domínio), para caber no limite de ferramentas do
ChatGPT sem perder cobertura.

- Pacote: `@imperador/mcp` (workspace `apps/mcp`).
- Transporte: **Streamable HTTP** (o exigido pelo ChatGPT), modo stateless com resposta JSON.
- Runtime: `tsx`, Node >= 24.
- SDK: `@modelcontextprotocol/sdk@1.32.2` (versão fixada no lockfile).

---

## 1. Pré-requisitos

1. **API do Imperador** acessível na origem de destino:
   - local: `http://127.0.0.1:8762` (padrão, o `openapi.json` aponta para ela);
   - hospedado: defina `V1_PUBLIC_ORIGIN` (origem HTTPS, sem caminho) no ambiente da ponte.
2. **Token agent:dot** `iv1_dot_…`. Ele é gerado no Imperador em **Configurações → Agentes**
   (emitido e exibido uma única vez; guarde-o — a ponte NÃO o armazena).
3. Node >= 24 e dependências instaladas (`npm ci` na raiz de `v1/`).

> O token nunca é salvo em disco nem registrado em log. A ponte só o repassa.

---

## 2. Rodar local

Na raiz de `v1/`:

```bash
npm run mcp:local
```

A ponte sobe em **`http://127.0.0.1:8763`** com o endpoint MCP em **`http://127.0.0.1:8763/mcp`**.
Há também um `/health` (`{"ok":true,"operations":291,...}`) para conferir.

Para trocar a porta: `MCP_PORT=… npm run mcp:local` (padrão `8763`).

---

## 3. Túnel gratuito (Cloudflare Quick Tunnel)

Para o ChatGPT acessar a ponte a partir da internet sem deploy e sem custo:

```bash
cloudflared tunnel --url http://127.0.0.1:8763
```

O Cloudflare imprime uma URL HTTPS efêmera, ex.: `https://xxxxxxxx.trycloudflare.com`.
Use essa URL como base: `https://xxxxxxxx.trycloudflare.com/mcp`.

> O Quick Tunnel é efêmero (a URL muda a cada execução) e não exige conta. Para uma URL estável
> gratuita, use um *Named Tunnel* ou o deploy na Vercel (seção 6).

---

## 4. Adicionar no ChatGPT (passo a passo)

1. **Gere o token** no Imperador: Configurações → Agentes → nova credencial **Dot**. Copie o
   token `iv1_dot_…` (só aparece uma vez).
2. **Suba a ponte**: `npm run mcp:local` (seção 2) e, se quiser acesso remoto, o túnel
   (seção 3).
3. No ChatGPT, abra **Configurações → Aplicativos conectados → MCP** (o caminho exato pode variar
   por versão: “Integrações”/“Connected apps”/“Tools”). Clique em **Conectar um servidor MCP** /
   **Add MCP server**.
4. Preencha:
   - **Nome**: `Imperador V1` (qualquer nome).
   - **Transporte**: **HTTP** (Streamable HTTP) — não use stdio.
   - **URL**:
     - local (mesmo computador): `http://127.0.0.1:8763/mcp`
     - remoto: `https://xxxxxxxx.trycloudflare.com/mcp` (ou a origem do deploy Vercel + `/api/mcp`).
   - **Cabeçalhos / autorização**: adicione o cabeçalho
     `Authorization` com o valor `Bearer iv1_dot_…` (substitua pelo token copiado). Se a interface
     oferecer um campo “API key”/“Bearer token”, informe apenas o `iv1_dot_…`; se oferecer
     “Headers”, use `Authorization: Bearer iv1_dot_…`.
5. Salve. O ChatGPT fará o handshake (`initialize`), listará as **12 ferramentas**
   (`central`, `calendar`, `projects`, `tasks`, `followups`, `studies`, `library`, `finance`,
   `routines`, `focus`, `health`, `general`) e passará a chamá-las em seu nome.

**Dica de teste**: pergunte algo como *“liste meus projetos pessoais ativos”* — o modelo deve
chamar a ferramenta `projects` com `path=/api/v1/projects`, `method=get` e
`query={scope:'pessoal'}`.

---

## 5. Como funciona

Cada ferramenta tem uma interface genérica (JSON Schema):

| Campo | Tipo | Uso |
|---|---|---|
| `path` | string | Caminho completo, ex. `/api/v1/projects/{id}` |
| `method` | `get`/`post`/`put`/`patch`/`delete` | Método HTTP |
| `pathParams` | objeto | Substitui os `{param}` do caminho |
| `query` | objeto | Parâmetros de consulta (query string) |
| `body` | objeto | Corpo JSON das escritas |
| `version` | inteiro (opcional) | Vira `If-Match: "<versão>"` (use `0` para a primeira criação) |

O **proxy** (handler de `tools/call`):

1. Monta a URL (`V1_PUBLIC_ORIGIN` ou `http://127.0.0.1:8762` + caminho), substitui `{param}` e
   anexa a `query`.
2. Para **não-GET**, gera `Idempotency-Key` (UUID); quando `version` é informado, envia
   `If-Match: "<version>"`.
3. Repassa o `Authorization` recebido na requisição MCP (ou `TOKEN_DOT`, se o cabeçalho não vier).
4. Devolve ao modelo um texto estruturado: `HTTP <status>` + corpo JSON (resumido), nunca só o
   status cru. Erros de validação/rotas bloqueadas viram `isError: true` com mensagem clara.

### Agrupamento semântico (12 domínios)

As operações do contrato não têm tags consistentes, então o agrupamento é pelo **prefixo do
caminho** (primeiro segmento após `/api/v1/`), mais os caminhos raiz (`/api/state`,
`/api/commands`, `/api/receipts/{operationId}`, `/api/onboarding`):

| Ferramenta | Prefixos |
|---|---|
| `central` | `day`, `day-plan`, `scheduling-policy`, `search` |
| `calendar` | `calendar`, `activity`, `notices`, `notice-settings` |
| `projects` | `projects`, `project-stages`, `project-milestones`, `project-relations`, `project-templates` |
| `tasks` | `tasks`, `task-activities`, `task-batches`, `task-views` |
| `followups` | `followups` |
| `studies` | `study`, `study-subjects`, `study-programs` |
| `library` | `knowledge`, `references` |
| `finance` | `finance` |
| `routines` | `routines` |
| `focus` | `focus` |
| `health` | `health` |
| `general` | `identity`, `export`, `settings`, `receipts` + caminhos raiz |

A `description` de cada ferramenta lista os `MÉTODO caminho` disponíveis naquele domínio, para o
modelo saber exatamente o que chamar.

---

## 6. Deploy gratuito (Vercel) — compatibilidade

O handler em `apps/mcp/api/index.ts` exporta `default (req, res)` no estilo Node, espelhando
`v1/api/index.ts`. A ponte é **stateless** (um transport novo por requisição), o que é obrigatório
para Functions do Vercel (sem estado em memória entre invocações).

Para publicar, escolha uma das formas:

- **Root Directory = `v1/apps/mcp`**: o arquivo `apps/mcp/api/index.ts` vira a Function
  `/api/mcp` automaticamente. Configure `V1_PUBLIC_ORIGIN` como a origem HTTPS da API V1.
- **Root Directory = `v1`**: adicione um shim `v1/api/mcp.ts` que reexporte
  `../apps/mcp/api/index`, e ajuste o `vercel.json` para que `/api/mcp` **não** caia na rewrite
  `/api/:path*` (ex.: uma rota `/api/mcp` antes do catch-all). O contrato (`openapi.json`) é lido
  por `fs` e rastreado pelo bundler do Vercel.

> Nada é publicado automaticamente por esta entrega. O deploy é opcional e sob sua autorização.

---

## 7. Segurança

- **Rotas exclusivas da sessão humana** (Atena, onboarding por escrita, `agents`, hosted auth)
  não constam do contrato e são recusadas em duas camadas:
  1. **Allow-list**: o proxy só aceita `método + caminho` presentes em `openapi.json` (o conjunto
     Dot). Qualquer outra combinação retorna erro.
  2. **Deny-list explícita**: `/api/auth/*`, `/api/agents/*`, `/api/session*`, `/api/internal*`
     são recusadas mesmo que o contrato mudasse.
- O token vem sempre do cabeçalho `Authorization` da requisição MCP (ou de `TOKEN_DOT`) e nunca é
  gravado em disco nem registrado em log.
- O `openapi.json` é somente leitura nesta entrega; nada aqui o altera.

---

## 8. Testes

```bash
# só o teste da ponte (não rode o `npm test` completo: PGlite é sequencial)
npx tsx --test --test-concurrency=1 tests/mcp.test.ts
```

O teste `tests/mcp.test.ts` (dados fictícios, sem API/banco real) sobe um **stub** da API e a
ponte em memória, e valida:

- `tools/list` com exatamente 12 ferramentas de domínio;
- `tools/call` de leitura (`GET /api/v1/projects`) e de escrita (`POST`, com `Idempotency-Key` e
  `If-Match: "0"`), incluindo o **repasse do token**;
- recusa de `/api/auth/login` (rota da sessão humana).

---

## 9. Decisões de design e limitações

- **Stateless + JSON**: sem sessão e com `enableJsonResponse`, compatível com ChatGPT e com o
  Vercel; o SDK exige um transport novo por requisição nesse modo (por isso um `McpServer` é
  montado por requisição — barato: o contrato e o schema são carregados uma única vez).
- **12 ferramentas** (não 291): evita estourar o limite do ChatGPT e mantém cada domínio legível.
- **Limitações**:
  - A ponte é um proxy transparente: não valida campos obrigatórios de `query`/`body` (a própria
    API valida e devolve o erro estruturado ao modelo).
  - Respostas grandes são truncadas em ~20 KB no texto retornado.
  - A `description` do domínio `studies` é longa (56 caminhos); se necessário, subdivida no
    `src/contract.ts`.
  - SSE não é usado (apenas respostas JSON); clientes que exigem SSE não são o alvo (o ChatGPT
    usa Streamable HTTP com JSON).

---

## 7. Endereço secreto (clientes sem cabeçalho Authorization, como o ChatGPT)

Alguns clientes só oferecem OAuth ou "sem autenticação". Para eles existe `/api/mcp/<segredo>`:

- O **segredo** (`V1_MCP_URL_SECRET`, ≥ 32 caracteres, 256 bits recomendados) autentica o endereço; o
  **token Dot** fica só no servidor (`V1_MCP_SECRET_TOKEN`) e nunca na URL nem no cliente.
- **Padrão seguro:** somente leitura (`V1_MCP_SECRET_METHODS=get`) e sem os domínios `health`, `finance` e
  `general` (este contém `/api/v1/export` e `/api/commands`): `V1_MCP_SECRET_EXCLUDE=health,finance,general`.
  Ampliar é decisão explícita (variáveis acima, valores separados por vírgula).
- Segredo ausente, errado ou token não configurado: **404 indistinguível**. O fallback `TOKEN_DOT` do modo
  local não vale na Function.
- **Risco residual:** quem obtiver a URL lê o que o escopo permite. O caminho aparece nos logs da Vercel
  (visíveis à equipe) e no histórico do cliente. Trate a URL como senha; para trocá-la, gere outro valor,
  atualize a variável e faça redeploy. Para dados sensíveis, prefira um cliente com Bearer (seção 4).
- Configuração: `vercel env add V1_MCP_URL_SECRET production --sensitive` e
  `vercel env add V1_MCP_SECRET_TOKEN production --sensitive` (o token Dot criado em Configurações → Agentes).

---

## 8. Tarefas com campos explícitos, resultados estruturados e reenvio sem duplicatas

**Ferramenta `task`** (a 13ª; as 12 por domínio e os clientes atuais não mudam). `action` = `list` | `create` |
`update`, sempre com `scope` **obrigatório** (`pessoal` ou `profissional`; nunca inferido). Os campos espelham
`listTask`, `createTask` e `updateTask` do `openapi.json` e um teste confere que não há deriva. `update` altera só o
título (é o que o contrato `TaskPatch` declara); não há exclusão nesta ferramenta. Em qualquer ferramenta, operações
que o contrato declara com `scope` obrigatório na query são recusadas pela ponte, antes de chamar a API, se faltar
ou for inválido (`error.field = "scope"`).

**Resultado.** Toda chamada devolve `structuredContent` (`ok`, `status`, `data` | `error`, `idempotencyKey`,
`replayed`) e o mesmo texto `HTTP <status>` de antes. Erros HTTP e locais vêm com `isError: true` e
`error.kind` ∈ `validation` · `permission` · `blocked` · `not_found` · `version_conflict` · `idempotency_conflict`
· `conflict` · `transient` · `rejected`, mais `code`, `message`, `field` (quando a API informar), `retryable` e
`hint`. Credenciais, cabeçalhos e endereços de banco são removidos do que volta ao cliente.

**Reenvio sem duplicar.** Escritas aceitam `idempotencyKey` (UUID estável). Repetir o mesmo pedido com a mesma
chave devolve o resultado já confirmado (`replayed: true`); a mesma chave com conteúdo diferente é rejeitada
(`idempotency_conflict`, HTTP 409). Sem chave, a ponte gera uma e a **devolve no resultado e nos erros de
rede/tempo** (`BRIDGE_TIMEOUT`, `BRIDGE_NETWORK`) para o cliente repetir exatamente o mesmo pedido. A versão
continua em `version` → `If-Match`; `version_conflict` pede nova leitura.

**Preparação para importar do TickTick.** Em `create`, `externalRef {source:"ticktick", id}` gera uma
`idempotencyKey` determinística por (origem, âmbito, id): reimportar o mesmo id no mesmo âmbito não cria outra
tarefa; o mesmo id em outro âmbito é outro registro; o título nunca entra na chave. **Limites:** vale enquanto o
recibo da primeira criação existir na API e não enxerga tarefas criadas por outros meios; a API ainda não guarda o
identificador de origem. Se a importação precisar de deduplicação permanente ou de consulta por origem, o passo
seguinte é uma coluna própria na API (exige migração, fora desta etapa).

**Piloto de escrita (separado, desligado por padrão).** A conexão publicada continua só leitura. Para um piloto,
além de `V1_MCP_SECRET_METHODS=get`, liste explicitamente as operações: `V1_MCP_SECRET_OPERATIONS=createTask,updateTask`
(distingue maiúsculas; nada além disso é liberado, nem exclusão). Aplicar em produção exige decisão e registro à parte.
