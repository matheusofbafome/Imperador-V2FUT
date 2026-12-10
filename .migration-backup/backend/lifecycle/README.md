# Ciclo de vida de projetos e tarefas

Contrato da operação manual e determinística de arquivamento/exclusão. A interface da Atena apresenta o impacto e as escolhas; este fluxo não depende de inferência nem faz chamada paga. Estado de publicação e aceite: [Primeira versão](../../docs/PRIMEIRA_VERSAO.md).

## Arquivamento

`planProjectArchive(entities, {id, scope, decisions?, now?, today?})`, em [`project-archive.mjs`](../supabase/functions/_shared/project-archive.mjs), produz uma prévia sem alterar o snapshot. A entrada precisa conter apenas entidades do proprietário já autenticado; o planejador verifica o âmbito, mas não substitui a autenticação.

- O projeto e todas as suas tarefas/subtarefas recebem `archived: true`. `lifecycle`, `status`, `done`, datas e evidências ficam preservados; tarefas concluídas também podem ser arquivadas.
- Programas de estudo vinculados ficam `status: paused`, `active: false`; estados terminais são preservados. Acompanhamentos não resolvidos ficam pausados, sem avançar datas, registrar conclusão nem fabricar verificações.
- Avisos relacionados por IDs e referências estruturadas ficam arquivados, lidos, dispensados e resolvidos. Texto semelhante não constitui vínculo.
- Matérias compartilhadas, dinheiro, outros projetos, sessões realizadas, etapas e marcos permanecem. Dependências entre tarefas não fazem outros projetos entrarem na cascata.
- Cada relação recebida `depends_on` exige uma decisão para aplicar. `from` depende de `to`; aqui `to` é o projeto arquivado. `keep` mantém a referência pendente; `unlink` remove somente essa relação. Hierarquia `parent_of` e relação informativa `related_to` não entram nessa lista.
- Restaurar o projeto altera somente seu arquivamento. Tarefas continuam arquivadas e geradores continuam pausados até uma ação explícita. O servidor recusa criação/reativação de geradores e reabertura de tarefas sob projeto ainda arquivado.

`decisions` é um array de `{relationId, choice: "keep" | "unlink"}`. Na prévia sua ausência é válida e não gera bloqueador. Na aplicação o gateway exige exatamente uma escolha por relação apresentada; repetição, relação estranha e valor desconhecido são recusados.

O retorno contém `changes`, `dependents`, `counts`, `warnings` e `blockers`. `changes` usa `{op, kind, id, expectedVersion, data?}`; `dependents` usa `{relationId, projectId, name, relationType}`; contagens usam `{kind, action, count}`. As ações são `archive`, `pause`, `unlink`, `delete` ou `preserve`; avisos dispensados contam como `archive`. Só alterações efetivas entram no lote. `now`/`today` não acrescentam timestamps às mudanças: o hash da prévia não pode variar apenas porque o relógio avançou.

Sessão de foco ainda aberta, inclusive pausada com medição não salva, bloqueia a operação. Cascatas maiores que o limite atômico não são divididas silenciosamente. Vínculos incompatíveis entre projetos ou âmbitos produzem erro, sem ampliar a cascata.

## Exclusão operacional

[`lifecycle.mjs`](../supabase/functions/_shared/lifecycle.mjs) calcula a exclusão a partir do snapshot do servidor. O alvo precisa estar arquivado. A exclusão de projeto abrange seus componentes operacionais, tarefas e subtarefas; a exclusão de tarefa abrange suas subtarefas. Referências operacionais em checklist, dependências, planejamento e foco são removidas ou invalidadas conforme o tipo.

Entidades compartilhadas perdem somente o vínculo com o projeto removido. Valores, baixas, movimentos financeiros, sessões realizadas e demais históricos imutáveis são preservados. Uma sessão já existente pode conservar o `taskId` histórico de uma tarefa excluída; esse vínculo deixa de ser operacional. Novas sessões não podem apontar para esse tombstone nem reutilizá-lo para forjar atividade.

Exclusão usa tombstones e recibos de operação; não é purga física dos dados. Não há restauração pelo aplicativo para os registros excluídos. O processo de recuperação de desastre é separado. Cronômetro aberto bloqueia a exclusão para proteger a medição.

## Fronteira HTTP e persistência

`POST /lifecycle/preview` recebe `{action: "archive" | "delete", kind: "project" | "task", id, scope}`; `archive` aceita apenas projeto. A resposta contém impacto, escolhas, versão do alvo, revisão do workspace e `previewHash`.

`POST /lifecycle/apply` recebe os mesmos campos mais `{operationId, baseRevision, targetVersion, previewHash, decisions}`. O cliente não fornece `changes`. O gateway autentica o proprietário, lê novamente o snapshot, recompõe o impacto e confere revisão, hash, versão e escolhas. O lote passa pelas invariantes de domínio e pelo commit transacional com versões esperadas.

O recibo é consultado antes de reconstruir um alvo removido. A repetição do mesmo `operationId` e conteúdo retorna o resultado anterior; conteúdo diferente gera conflito de idempotência. Edição concorrente invalida a prévia; não há aplicação parcial.

O caminho genérico de comandos recusa arquivamento direto de projeto e restauração de tombstones. `prepareLifecycleCommand` é interno; não é uma permissão que o navegador possa ativar. Registros legados ativos sob projeto já arquivado não bloqueiam globalmente outros salvamentos, mas novos geradores, reativações e revínculos são proibidos enquanto o projeto permanecer arquivado.

O agendador reconcilia geradores legados dentro dos limites normais de cada lote: pausa programas e acompanhamentos ligados a projetos arquivados, sem avançar datas ou fabricar histórico/avisos. A regra de acompanhamento é a mesma no backend, runtime e protótipo de desenvolvimento; tarefas legadas de projeto arquivado não consomem a capacidade das novas verificações. O núcleo encerra avisos antigos dessas tarefas e não cria novos lembretes para elas. Projetos independentes continuam elegíveis. Disponibilidade da Atena, âmbito, lease e controle de concorrência continuam valendo.

## Verificação local

Fixtures fictícias cobrem cascata, escolhas por dependência, preservação de histórico/dinheiro, âmbito, foco, idempotência, concorrência, pausa de geradores e proteção contra retomada. O teste PostgreSQL usa banco local descartável e confere o commit atômico e centavos; não exclui dados reais.

```powershell
node --test backend/lifecycle/project-archive.test.mjs backend/lifecycle/generator-guards.test.mjs backend/lifecycle/legacy-scheduler.test.mjs backend/lifecycle/lifecycle.test.mjs
```

Passar nesses testes não comprova implantação nem aceite visual em produção.
