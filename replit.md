# Imperador V2

Aplicação pessoal e profissional para projetos, tarefas, estudos, calendário, foco, finanças e revisão diária. Estado da entrega e limites de validação: [matriz V2](docs/V2-MATRIZ.md). Critérios recuperados do projeto original: [planos](docs/V2-CRITERIOS.md).

## Fonte e arquitetura

Base importada integralmente de `matheusofbafome/Imperador-V2FUT`, commit `7c3dd3c5ba2e74eb1af7e5a9245272cc39cdd9b0`. Branch local `codex/v2-completo`. O Replit original é `https://replit.com/@matheusrjzbr1/gerenciador-neural`; esta entrega ainda não foi enviada nem publicada nele.

- Node.js 24 e pnpm **10.34.9**, via Corepack; lockfile congelado. Não instalar com pnpm 11.
- Interface ativa: `artifacts/imperador-cockpit`, React/TypeScript/Vite.
- API ativa: `artifacts/api-server/src/v1`, HTTP nativo do Node e executor transacional de comandos. `src/index.ts` serve também o cockpit compilado, na mesma origem.
- Contratos e validação: `lib/imperador-contracts` e `lib/imperador-domain`. `openapi.local.json` descreve operações implementadas. `openapi.yaml` é catálogo planejado, sem comprovação de publicação.
- Banco: SQL versionado em `artifacts/api-server/database`; PGlite descartável nos testes, PostgreSQL com TLS verificado no modo hospedado. Migrações aplicadas pelo `createStore`, versão esperada **72**. Não usar `db push` ou migrar pelo esquema Drizzle de outro artefato.
- `.migration-backup` é material histórico, não aplicação ativa. Não reinstalar módulos removidos a partir desse diretório.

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
```

`build:replit` define `PORT=5000` e `BASE_PATH=/` somente quando ausentes, executa a tipagem e compila os artefatos. `test:built` inicia os bundles reais com ambiente mínimo, banco temporário e bind local; testa sessão, API, arquivos estáticos e links internos e limpa seu próprio banco ao terminar. As suítes não acessam serviços reais. Para uma regressão específica: `corepack pnpm --filter @workspace/api-server test v2-calendar-interaction.test.ts`.

Preview interativo com dados fictícios:

```sh
node scripts/start-study-preview.mjs
# Em outro terminal, para encerrar com limpeza:
node scripts/start-study-preview.mjs --stop
```

Use a porta informada no terminal. Cada execução cria um banco novo, mantém o servidor em loopback e desativa IA externa e agendamento periódico. Os relógios e registros são sintéticos. Não use esse banco como fonte operacional.

## Retorno ao Replit

Caminho autorizado por Matheus: **cópia local → `main` no GitHub → Pull no projeto Replit existente → homologação → publicação**. O Replit foi consultado e está na `main`, ligado ao mesmo repositório, com árvore limpa e dois commits locais de documentação/metadados (`3713006`, `1b1f944`) ainda não enviados ao GitHub. Eles devem ser preservados ao mesclar o Pull; não usar reset para descartar o histórico. A publicação exige Publish/Republish separado. A [interface Git do Replit](https://docs.replit.com/pt/references/workspace-tools/git-interface) permite buscar alterações e alternar branches. O transporte usa os arquivos prontos; não depende de pedir ao Agent para reimplementar o prompt.

1. Fechar o aceite visual com Matheus. O [checklist atual](docs/V2-MATRIZ.md#checklist-de-aceite) distingue implementação de homologação. O Tratamento foi ajustado ao cockpit V1 da base GitHub; isso ainda não certifica todos os módulos contra a instância original.
2. Comparar a base GitHub `7c3dd3c5ba2e74eb1af7e5a9245272cc39cdd9b0`, o código local e o estado atual do Replit. Preservar alterações que existam apenas no Replit e resolver conflitos antes da integração. Registrar a entrega no GitHub sem reescrever histórico, atualizando a `main` com controle do SHA remoto esperado. O envio ao GitHub foi autorizado; Matheus fará o Pull no Replit.
3. No projeto `gerenciador-neural`, preservar o trabalho vigente e buscar a branch pelo painel Git. Validar primeiro em ambiente separado com banco descartável; não apontar a homologação ao banco operacional. Trazer fonte, lockfile, contratos, API, interface e migrações juntos. Secrets e dados continuam fora do Git. ZIP e patch em `deliverables/` são alternativas de transporte; o patch só foi comprovado contra a base exata acima.
4. Confirmar o banco publicado e o procedimento de recuperação abaixo. Executar a compilação, conferir login, tarefas/tratamento, Estudos, finanças e integrações autenticadas no ambiente Replit. Publicar somente após homologação e autorização de produção; voltar código sem restaurar o banco compatível não desfaz migrações.


A configuração `.replit` prepara build e execução explícitos conforme a [documentação do Replit](https://docs.replit.com/features/project-setup/configuration). O destino indicado é **Reserved VM, uma única instância**, porque este runtime usa lock de processo e agendamento contínuo. Autoscale com múltiplas instâncias requer outra estratégia de serialização e agendamento; não foi preparado nem validado nesta entrega. A alteração do arquivo local não contrata nem publica uma máquina.

`corepack pnpm run start:replit` exige `V1_MODE=hosted`; falha antes de abrir o servidor se isso não estiver definido. A configuração central valida, sem imprimir valores secretos:

- `DATABASE_URL`: PostgreSQL efetivo com TLS verificado; `DATABASE_SSL_CA_FILE` quando necessário. Banco publicado ainda precisa ser confirmado na instância real.
- `V1_PUBLIC_ORIGIN`: origem HTTPS pública exata.
- `V1_SECRET_KEY`: chave do servidor em base64, pelo menos 32 bytes aleatórios; manter a chave vigente para preservar autenticação/dados protegidos.
- `V1_HOSTED_INITIAL_PASSWORD_HASH`: somente quando ainda não existe credencial humana; gere localmente com `node scripts/hash-password.mjs` (entrada oculta, mesma implementação de autenticação). Não substituir a credencial existente nem copiar hashes de exemplos. Remover o bootstrap após sua utilização.
- `V1_TRUST_PROXY`: configurar de acordo com o proxy TLS real; `V1_REQUIRE_MFA` de acordo com a política vigente. Não desativar proteções para contornar um erro de configuração.
- `PORT`: fornecida pelo ambiente, padrão do wrapper 5000. `MCP_PUBLIC_ORIGIN` assume a origem HTTPS validada quando ausente.

O servidor hospedado requer PostgreSQL; o modo local só escuta `127.0.0.1`. `DATABASE_URL` nunca é descartada silenciosamente. O banco operacional e a versão efetiva do Replit não foram consultados/migrados nesta entrega.

Antes de aplicar em produção: comparar o código atual do Replit com a base acima, preservar mudanças remotas, confirmar backend e schema, fazer backup e testar sua restauração em banco separado. Aplicar código/API/contratos/interface/migrações juntos, primeiro em ambiente de homologação. O export JSON preserva relações, mas **não inclui credenciais nem conteúdo binário de anexos**, portanto não substitui backup integral do banco e do armazenamento. Migrações são para frente; rollback operacional exige o backup compatível, não apenas trocar o bundle.

O envio autorizado ao GitHub não executa Pull, aplicação, migração nem publicação no Replit. A homologação e o Publish/Republish continuam separados da transferência do código.

## Integrações e fontes

REST e MCP usam o mesmo executor, versões e idempotência. Lotes e alterações de calendário têm simulação e confirmação. Agentes exigem credencial com âmbitos e permissões explícitos; contexto técnico de projeto exige ainda consentimento revogável por projeto. Portabilidade, automações e tratamento diário são operações do proprietário.

O antigo atalho `IMPERADOR_MCP_TOKEN` deixou de autorizar acesso irrestrito: conexões que dependem dele precisam ser reconectadas via OAuth ou credencial revogável do banco. Nenhum Secret foi rotacionado automaticamente. Credenciais eventualmente presentes no anexo original não foram copiadas para este pacote; a rotação delas ainda não foi confirmada.

Finanças guardam centavos inteiros e moeda identificada; não enviam pagamentos. Estudos registram tempo uma única vez e distinguem conteúdo realizado, prática, avaliação e revisão. O modo Geral agrega dados e exige escolher Pessoal/Profissional ao criar; não existe terceiro âmbito persistido. Avisos e automações usam somente o canal interno, sem promessa de e-mail/push.

## Manutenção

Preserve fonte operacional única, IDs, prazos externos, permissões e consentimentos. Não concluir tarefas por cronômetro, tratamento ou exposição a conteúdo. Erro de versão preserva o rascunho e exige nova confirmação após releitura. Atualize contratos, migrações e regressões afetadas juntos. O script `node scripts/update-v2-openapi.mjs` atualiza a extensão V2 do catálogo a partir dos tipos e rotas declaradas; a validação de domínio em runtime continua sendo a autoridade.
