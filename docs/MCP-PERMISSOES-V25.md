# Imperador V2.5 — Ampliação do MCP e Autorização Granular

Documento de referência e homologação da ampliação do servidor MCP e do modelo de permissões do Imperador V2.5. Todas as contagens abaixo foram medidas diretamente em runtime na versão testada.

## 1. Contagens verificadas em runtime

- **Ferramentas MCP (`GET /api/mcp`):** 69 ferramentas (68 ferramentas específicas + `imperador_execute_command`)
- **Recursos MCP (`resources/list`):** 8 recursos
- **Módulos ativos:** 15
- **Operações no catálogo (`GET /api/v1/identity`):** 109
  - **Com ferramenta MCP dedicada (`mcpTool`):** 91
  - **Delegáveis somente leitura / prévia:** 33
  - **Delegáveis mutáveis:** 64
  - **Exclusivas do proprietário (`humanOnly: true`):** 12
- **Catálogo OpenAPI sincronizado (`openapi.local.json`):** 53 tipos de contrato, 267 caminhos
- **Versão do esquema do banco:** 72 (nenhuma migração de banco foi necessária)

## 2. Modelo de autorização granular

O motor único (`artifacts/api-server/src/v1/agent-authz.ts`) valida todas as leituras REST, ferramentas MCP específicas e comandos executados via `imperador_execute_command`:

- **Ações suportadas:** `read`, `preview`, `create`, `update`, `delete`, `archive`, `restore`, `execute`, `export`, `sensitive`, `admin`, `write`, `*`.
- **Hierarquia segura:**
  - `read` autoriza `read` e `preview` (consultas e simulações nunca exigem permissão de escrita).
  - `write` autoriza `create`, `update`, `delete`, `archive`, `restore`, `execute`.
  - `delete` autoriza `archive`; `update` autoriza `restore` e `execute`.
  - `sensitive` em módulos sensíveis (`finance`, `settings`) autoriza operações do módulo sem abrir operações `humanOnly`.
  - `export` autoriza `read` e `preview` no módulo `export`, nunca `export.read`, `export.import.apply` ou `export.restore.apply`.
- **Overrides por operação:**
  - `op:<operationId>` concede uma operação específica sem abrir o módulo inteiro.
  - `!op:<operationId>` ou `!<modulo>:<acao>` bloqueia explicitamente a operação mesmo quando há grant amplo ou curinga.
- **Separação de âmbitos:** `pessoal` e `profissional` permanecem isolados em REST, MCP, auditoria e governança sanitizada. Estudos permanece exclusivo de `pessoal`.
- **Descoberta enriquecida:** `imperador_get_identity` expõe `humanOnly`, `readOnly`, `requiresConfirmation`, `reversible`, `requiredGrants` e `deniedReasonByScope` (`owner_only`, `scope_not_supported`, `scope_not_granted`, `missing_permission:<m>:<a >`). `imperador_list_commands` expõe o catálogo tipado para `imperador_execute_command`.

## 3. Perfis de acesso disponíveis para o proprietário

| Perfil | Âmbitos padrão | Escopo funcional |
| --- | --- | --- |
| `leitor_operacional` | `pessoal`, `profissional` | Leitura e prévias em projetos, tarefas, tratamento, metas, revisão semanal, planejamento, acompanhamentos, calendário, estudos, foco, avisos, atividade e governança sanitizada. Sem escrita e sem finanças. |
| `assistente_tatico` | `pessoal`, `profissional` | Leitura operacional + criação/edição de projetos, tarefas, tratamento, metas, planejamento, acompanhamentos, calendário, estudos, foco e avisos. Sem exclusão definitiva, finanças ou edição de configurações. |
| `operador_completo` | `pessoal`, `profissional` | Todos os módulos operacionais + automações internas, finanças, preferências e lixeira/prévias de portabilidade. Mantém todas as 12 operações `humanOnly` bloqueadas. |

## 4. Novas ferramentas MCP adicionadas (25)

- **Descoberta universal:** `imperador_list_commands`
- **Tratamento diário:** `imperador_get_treatment_queue`, `imperador_get_treatment_history`, `imperador_save_treatment`
- **Metas e revisão semanal:** `imperador_get_goals`, `imperador_manage_goal`, `imperador_get_weekly_review`
- **Automações internas:** `imperador_get_automations`, `imperador_preview_automation`, `imperador_manage_automation`
- **Governança sanitizada:** `imperador_get_agent_governance` (sem tokens, sem hashes, filtrada pelos âmbitos da credencial)
- **Portabilidade (somente leitura/prévia):** `imperador_get_trash`, `imperador_preview_restore`, `imperador_preview_import`
- **Planejamento diário:** `imperador_get_day_plan_proposal`, `imperador_preview_day_replan`, `imperador_apply_day_plan`, `imperador_get_day_replan_history`
- **Templates e preparação de projetos:** `imperador_get_project_templates`, `imperador_manage_project_template`, `imperador_preview_project_preparation`
- **Estudos avançados (pessoal):** `imperador_get_advanced_studies`, `imperador_manage_study_path`, `imperador_manage_study_evaluation`
- **Calendário interativo:** `imperador_calendar_interaction` (simulação + confirmação)

## 5. Operações estritamente reservadas ao proprietário (12)

Nenhum agente — mesmo com `*:*` — pode executar:

1. `settings.agents.credentials` (`GET /api/agents/dot/credentials`)
2. `settings.agents.issue` (`POST /api/agents/dot/credentials`)
3. `settings.agents.update_grants` (`PATCH /api/agents/dot/credentials/:id/grants`)
4. `settings.agents.revoke` (`POST /api/agents/dot/credentials/:id/revoke`)
5. `projects.context.access` (`projectDevelopment.access`)
6. `projects.context.convert`
7. `projects.context.archive`
8. `export.read` (`GET /api/v1/export`)
9. `export.import.apply` (`POST /api/v1/portability/import`)
10. `export.restore.apply` (`POST /api/v1/portability/restore`)
11. `activity.audit.owner` (`GET /api/activity/audit`)
12. `atena.chat` (`POST /api/atena/messages`)

## 6. Controles do proprietário e reconexão MCP

- **Painel em Configurações (`/configuracoes`):** emitir credenciais por perfil ou customizadas (token exibido uma única vez), editar âmbitos/permissões/overrides de credenciais ativas (`PATCH /api/agents/dot/credentials/:id/grants`, sincronizando automaticamente refresh tokens OAuth vinculados), alternar consentimento de notas técnicas por projeto (`Leitura` / `Escrita`), revogar acessos e consultar a trilha de alterações.
- **Reconexão OAuth / ChatGPT após publicar a V2.5:**
  1. Publique a nova versão no Replit (**Publish / Republish**).
  2. Abra o Imperador publicado no mesmo navegador e confirme que sua sessão está autenticada.
  3. Reconecte o conector MCP no cliente (ou, para uma credencial já ativa, ajuste o perfil/permissões diretamente em **Configurações → Agentes e permissões MCP → Permissões** sem precisar trocar de token).
  4. Chame `imperador_get_identity` para confirmar `toolsCount: 69` e os grants efetivos.

## 7. Homologação executada e limites observados

- **Validado em ambiente isolado com dados sintéticos:**
  - `corepack pnpm run typecheck` (4/4 projetos)
  - `corepack pnpm --filter @workspace/api-server test v2-mcp-permissions-expansion.test.ts v2-discovery.test.ts v2-treatments.test.ts v2-automations.test.ts v2-agent-governance.test.ts v2-portability.test.ts` (21/21 testes aprovados)
  - `corepack pnpm run build:replit` e `corepack pnpm run test:built` (bundles de produção API + Cockpit validados)
- **Limites declarados:**
  - Nenhum teste destrutivo ou alteração foi executado na base publicada.
  - A captura visual automatizada de `/configuracoes` exibe a tela de login/criação de conta por não possuir sessão autenticada; a interface autenticada do painel de governança foi validada via tipagem, build Vite e testes de API.
