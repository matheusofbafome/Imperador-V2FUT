# Imperador V2

Aplicação pessoal e profissional para projetos, tarefas, estudos, calendário, foco, finanças e revisão diária. Estado da entrega e limites de validação: [matriz V2](docs/V2-MATRIZ.md). Critérios recuperados do projeto original: [planos](docs/V2-CRITERIOS.md).

## Fonte e arquitetura

Base integrada no Replit (`gerenciador-neural`, `matheusofbafome/Imperador-V2FUT`, branch `main`, Pull da entrega V2 do Codex com os commits locais anteriores preservados no histórico).

- Node.js 24 e pnpm (`packageManager: pnpm@10.34.9` no `package.json`; `.npmrc` define `manage-package-manager-versions=false` para compatibilidade com o pnpm 10.x instalado no contêiner do Replit). Lockfile congelado; não instalar com pnpm 11.
- Interface ativa: `artifacts/imperador-cockpit`, React/TypeScript/Vite.
- API ativa: `artifacts/api-server/src/v1`, HTTP nativo do Node e executor transacional de comandos. `src/index.ts` serve também o cockpit compilado, na mesma origem. No workflow de preview de desenvolvimento (`artifacts/api-server: API Server`), o script `dev` roda em modo local com PGlite descartável (`/tmp/imperador-v2-replit-preview`), preservando a validação estrita de `DATABASE_URL` no runtime hospedado (`src/index.ts`).
- Contratos e validação: `lib/imperador-contracts` e `lib/imperador-domain`. `openapi.local.json` descreve operações implementadas. `openapi.yaml` é catálogo planejado, sem comprovação de publicação.
- Banco: SQL versionado em `artifacts/api-server/database`; PGlite descartável nos testes e no preview de dev, PostgreSQL com TLS verificado em produção. Migrações aplicadas pelo `createStore`, versão esperada **74** (`074_v251_lifecycle_deletion.sql`). Não usar `db push` ou migrar pelo esquema Drizzle de outro artefato.
- Sistema visual ativo: `artifacts/imperador-design-system` (tokens e componentes usados por `artifacts/imperador-cockpit`). O diretório histórico `.migration-backup` foi removido; `pnpm run check:no-migration-backup` impede regressões de import.

## Instalar, validar e compilar

Na raiz do repositório, Windows ou Linux:

```sh
corepack pnpm install --frozen-lockfile
corepack pnpm run typecheck
corepack pnpm --filter @workspace/api-server test
corepack pnpm run test:study-ui
corepack pnpm run test:finance-ui
corepack pnpm run test:project-ui
corepack pnpm run build:replit
corepack pnpm run test:built
corepack pnpm run test:chart-chunks
```

`build:replit` define `PORT=5000` e `BASE_PATH=/` somente quando ausentes, executa a tipagem e compila os artefatos. `test:built` inicia os bundles reais com ambiente mínimo, banco temporário e bind local; testa sessão, API, arquivos estáticos e links internos e limpa seu próprio banco ao terminar. `test:chart-chunks` recompila o Cockpit em produção, testa Início, Geral, Foco e o Fluxo de caixa em Chromium contra esse bundle e usa um banco PGlite descartável, removido ao terminar. As suítes não acessam serviços reais. Para uma regressão específica: `corepack pnpm --filter @workspace/api-server test v2-calendar-interaction.test.ts`.

Preview interativo com dados fictícios:

```sh
node scripts/start-study-preview.mjs
# Em outro terminal, para encerrar com limpeza:
node scripts/start-study-preview.mjs --stop
```

Use a porta informada no terminal. Cada execução cria um banco novo, mantém o servidor em loopback e desativa IA externa e agendamento periódico. Os relógios e registros são sintéticos. Não use esse banco como fonte operacional.

## Estado real no Replit (homologação e publicação)

O Pull da entrega V2 já foi integrado na `main` do projeto `gerenciador-neural` no Replit, preservando os commits locais anteriores no histórico.

Estado confirmado no ambiente Replit em 12/12/2026:
- **Publicação vigente atual:** ativa em `https://Imperadorv1.replit.app`, tipo `autoscale`, geografia `europe` (região `europe-west1`), visibilidade `public`. As rotas `/api/v1/*` exigem autenticação de conta (`LOGIN_REQUIRED` sem login), enquanto o endpoint legado `/api/session` ainda reporta `mode: "local"`.
- **MCP em produção:** OAuth 2.1 ativo em `https://imperadorv1.replit.app/api/mcp` e rotas `/.well-known/*`, com clientes OAuth, refresh token e credencial de agente registrados no banco de produção.
- **Banco de produção:** PostgreSQL Replit gerenciado (Neon / `neondb`) provisionado e ativo com `103` tabelas em `public` e `schema_version = 73`. `replitManagedMigrations = false` em `.replit` (migrações SQL aplicadas pela própria API ao iniciar).
- **Banco de desenvolvimento (`DATABASE_URL`):** PostgreSQL Replit gerenciado (Helium / `heliumdb`) com `103` tabelas em `public` e `schema_version = 72` (não utilizado pelo workflow de preview local, que usa PGlite em `/tmp/imperador-v2-replit-preview`).
- **Secrets/Variáveis:** apenas `SESSION_SECRET` configurado; `V1_MODE`, `V1_SECRET_KEY` e `V1_PUBLIC_ORIGIN` não estão definidos.

Para publicar em modo hospedado estrito (`V1_MODE=hosted`) ou mudar a arquitetura da máquina, é necessário:
1. Aprovação visual de Matheus após inspeção no Preview.
2. O usuário escolheu **Reserved VM, uma única instância**. A configuração local está preparada, mas a publicação ativa continua em `autoscale` até o usuário iniciar **Change deployment type** em Publishing. Essa troca retira a publicação atual, remove o domínio `.replit.app` e o histórico, desconecta domínios personalizados e remove secrets exclusivos do deployment; a aplicação fica offline até novo Publish. Não iniciar essa ação sem autorização explícita.
3. Configurar os Secrets/variáveis necessários (`V1_MODE`, `V1_SECRET_KEY`, `V1_PUBLIC_ORIGIN`) antes de acionar **Publish/Republish** se optar por `V1_MODE=hosted`.


A configuração `.replit` prepara build e execução explícitos conforme a [documentação do Replit](https://docs.replit.com/features/project-setup/configuration). O destino escolhido é **Reserved VM, uma única instância**, porque este runtime usa lock de processo e agendamento contínuo. A alteração local não contrata nem publica uma máquina; a publicação vigente permanece em `autoscale` até a troca explícita de tipo no Replit.

`corepack pnpm run start:replit` exige `V1_MODE=hosted`; falha antes de abrir o servidor se isso não estiver definido. A configuração central valida, sem imprimir valores secretos:

- `DATABASE_URL`: PostgreSQL efetivo com TLS verificado; `DATABASE_SSL_CA_FILE` quando necessário. Banco publicado ainda precisa ser confirmado na instância real.
- `V1_PUBLIC_ORIGIN`: origem HTTPS pública exata.
- `V1_SECRET_KEY`: chave do servidor em base64, pelo menos 32 bytes aleatórios; manter a chave vigente para preservar autenticação/dados protegidos.
- `V1_HOSTED_INITIAL_PASSWORD_HASH`: somente quando ainda não existe credencial humana; gere localmente com `node scripts/hash-password.mjs` (entrada oculta, mesma implementação de autenticação). Não substituir a credencial existente nem copiar hashes de exemplos. Remover o bootstrap após sua utilização.
- `V1_TRUST_PROXY`: configurar de acordo com o proxy TLS real; `V1_REQUIRE_MFA` de acordo com a política vigente. Não desativar proteções para contornar um erro de configuração.
- `PORT`: fornecida pelo ambiente, padrão do wrapper 5000. `MCP_PUBLIC_ORIGIN` assume a origem HTTPS validada quando ausente.

O servidor hospedado requer PostgreSQL; o modo local só escuta `127.0.0.1`. `DATABASE_URL` nunca é descartada silenciosamente. A versão do schema de produção foi consultada somente para leitura e está em **73**; o código espera **74**. Nenhuma migração de produção foi aplicada.

Antes de aplicar em produção: comparar o código atual do Replit com a base acima, preservar mudanças remotas, confirmar backend e schema, fazer backup e testar sua restauração em banco separado. Aplicar código/API/contratos/interface/migrações juntos, primeiro em ambiente de homologação. O export JSON preserva relações, mas **não inclui credenciais nem conteúdo binário de anexos**, portanto não substitui backup integral do banco e do armazenamento. Migrações são para frente; rollback operacional exige o backup compatível, não apenas trocar o bundle.

O envio autorizado ao GitHub não executa Pull, aplicação, migração nem publicação no Replit. A homologação e o Publish/Republish continuam separados da transferência do código.

## Integrações e fontes

REST e MCP usam o mesmo executor, versões e idempotência. Lotes e alterações de calendário têm simulação e confirmação. Agentes exigem credencial com âmbitos e permissões explícitos; contexto técnico de projeto exige ainda consentimento revogável por projeto. Portabilidade, automações e tratamento diário são operações do proprietário.

O antigo atalho `IMPERADOR_MCP_TOKEN` deixou de autorizar acesso irrestrito: conexões que dependem dele precisam ser reconectadas via OAuth ou credencial revogável do banco. Nenhum Secret foi rotacionado automaticamente. Credenciais eventualmente presentes no anexo original não foram copiadas para este pacote; a rotação delas ainda não foi confirmada.

Finanças guardam centavos inteiros e moeda identificada; não enviam pagamentos. Estudos registram tempo uma única vez e distinguem conteúdo realizado, prática, avaliação e revisão. O modo Geral agrega dados e exige escolher Pessoal/Profissional ao criar; não existe terceiro âmbito persistido. Avisos e automações usam somente o canal interno, sem promessa de e-mail/push.

## Manutenção

Preserve fonte operacional única, IDs, prazos externos, permissões e consentimentos. Não concluir tarefas por cronômetro, tratamento ou exposição a conteúdo. Erro de versão preserva o rascunho e exige nova confirmação após releitura. Atualize contratos, migrações e regressões afetadas juntos. O script `node scripts/update-v2-openapi.mjs` atualiza a extensão V2 do catálogo a partir dos tipos e rotas declaradas; a validação de domínio em runtime continua sendo a autoridade.

##REGRA CRÍTICA DE INTERFACE

Antes de criar ou editar qualquer componente visual, página ou layout, leia obrigatoriamente o arquivo design-system.md e siga 100% das regras de espaçamento, tipografia, paleta e componentes especificadas nele.