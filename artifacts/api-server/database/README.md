# Banco novo da V1

O schema pertence exclusivamente à V1 Oficial. As evoluções `001_initial.sql` a `009_depth_contracts.sql` são transacionais e preservam identidades, conteúdo e recibos; não importam código, tabelas ou dados V3. O inicializador recusa banco desconhecido ou versão incompatível. As novas provas de evolução/restauração estão em andamento; o estado verificável e as contagens ficam em [docs/V1.md](../../docs/V1.md). A prova anterior do schema 6 não certifica o schema 9.

## Estrutura e integridade

Projeto da tarefa é anulável. Uma FK própria de proprietário/âmbito impede que null contorne isolamento; atividades têm FK obrigatória para identidade/âmbito/dono da tarefa. Seu projeto atual é derivado no read model, sem cópia física redundante; eventos preservam a relação no momento da operação. Etapa exige projeto e pertence ao mesmo projeto, proprietário e âmbito.

| Relação | Responsabilidade |
|---|---|
| `schema_version` | Versão exclusiva do schema V1. |
| `owners`, `local_identity` | Identidade nova do proprietário deste ambiente local. |
| `workspace_revisions` | Revisão monotônica por proprietário e âmbito. |
| `projects` | Resultado, critério, descrição, ciclo de vida, meta com precisão e arquivo. |
| `project_stages` | Etapas ordenadas; mudança nos vínculos avança a versão da etapa. |
| `project_milestones` | Marcos pendentes/alcançados; critério/evidência e data opcional. |
| `project_relations` | Dependência, hierarquia ou relação informativa, sem vínculo entre âmbitos. |
| `project_completions` | Critério/evidência e retrato das pendências na confirmação explícita; reabrir preserva o histórico. |
| `tasks` | Prazo obrigatório, natureza/fonte, situação, espera, planejamento, arquivo, vínculos e versão. |
| `task_dependencies` | Arestas dirigidas de dependência; domínio também considera a hierarquia ao impedir ciclos. |
| `task_checklist` | Itens identificados; conversão cria uma Task real e conserva o vínculo ao item. |
| `task_saved_views` | Nome, visualização e filtros fechados por âmbito; nunca cópias de tarefas. |
| `task_batches` | Antes/depois necessário à reversão, versões e vínculos protegidos contra mudanças posteriores. |
| `followups` | Regra de checagem, intervalo, limite externo, estado e sequência de ocorrência. |
| `task_activity` | Progresso e conclusão explícitos, com autoria do operador. |
| `command_receipts` | Operação idempotente, hash e resultado confirmado. |
| `domain_events` | Fato persistido, autoria e feed confirmado. |
| `mutation_audit` | Conteúdo alterado antes/depois no banco privado, incluindo textos, filtros, critérios/evidências, checklist e efeitos transacionais. |
| `agent_credentials` | Hash de token Dot, identidade dedicada, revogação e rotação. |
| `onboarding_runs`, `onboarding_action_receipts` | Estado/revisão do percurso e idempotência das ações humanas. |

Projetos, tarefas e atividades usam identidades distintas. As chaves compostas impedem vínculos entre proprietários ou âmbitos diferentes. Recibos, eventos e auditoria são confirmados com o commit; `source: user | atena | dot` e identidade do operador vêm do servidor. Versões esperadas e trava da revisão impedem sobrescrita concorrente. Histórico não fabrica horas de estudo, produtividade ou conclusão de projeto.

## Evoluções atuais

- `001`–`006`: fundação, autoria/credenciais/onboarding, tarefa avulsa, planejamento/subtarefas/dependências, prazo obrigatório/acompanhamentos, etapas e marcos. A obrigatoriedade de prazo conserva nulos anteriores para regularização explícita; não atribui datas por inferência. A ocorrência e a checagem aberta têm índices únicos.
- `007_project_depth.sql`: ciclo planned/active/paused/completed separado do arquivo, meta com precisão none/day/month/year, descrição e critério; relações tipadas e conclusões próprias. O domínio valida ciclos, revisão consultada, evidência e reconhecimento explícito das pendências antes de confirmar resultado. Arquivar conserva os registros filhos; a aplicação impede sua operação ativa enquanto o projeto estiver arquivado. Reutilização selecionada de etapas/marcos gera identidades novas e não copia realização.
- `008_task_depth.sql`: espera, natureza/fonte do prazo, horários, exceção manual de descanso, arquivo, checklist, vistas e lotes. `due_kind` nasce unspecified nos registros existentes, sem inventar se uma data era meta ou obrigação externa. `state_revision`/`state_status` conservam o último estado explícito para que uma correção histórica não ressuscite situação anterior. Lotes de prioridade/data não alteram esse marco. O índice de acompanhamento aberto exclui tarefas concluídas, canceladas, arquivadas ou removidas. Cancelar/arquivar a checagem aberta pausa a regra; arquivar uma checagem histórica concluída preserva a regra atual.
- `009_depth_contracts.sql`: amplia os valores permitidos de comandos, eventos, estados de tarefa e alvos de auditoria para as operações atuais. Não migra a aplicação anterior nem altera fatos já registrados.

O agendamento valida fonte do prazo externo, data/duração, descanso com exceção explícita e sobreposição com outras tarefas do mesmo âmbito. Essa cobertura não representa capacidade transversal dos subsistemas ainda não implementados. A conversão de checklist exige prazo da subtarefa, mantém uma única fonte de execução e ocorre na mesma transação; itens concluídos precisam ser reabertos antes de converter. Desfazer lote revalida versões, vínculos, acompanhamento e horários, preservando alterações posteriores e sem apagar registros de realização.

## Privacidade e recuperação

A auditoria privada conserva o texto necessário para explicar a alteração; esses payloads não integram o feed público da API, o DOM, o console ou logs. O diretório de dados, backups e exportações não integram o código, bundle ou fixtures. Segredos de credencial não são gravados em texto aberto no banco.

O acesso local é intermediado pelo servidor. Este schema ainda não implementa autenticação hospedada/RLS multiusuário; essas políticas pertencem à etapa de operação dedicada. O onboarding usa recibos de fonte humana; ações Dot não se tornam evidência humana.

Não copiar ou apagar bancos anteriores. A evolução local 6→9 foi precedida de cópia fechada, comparação de hashes e restauração em diretório separado. Todas as colunas anteriores das 16 tabelas existentes e os estados autenticados dos dois âmbitos foram preservados após reinício da prévia. Consulte [docs/V1.md](../../docs/V1.md) para evidências e limites; a prova local não certifica recuperação hospedada.
