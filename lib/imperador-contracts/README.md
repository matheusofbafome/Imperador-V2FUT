# Contratos de operação — V1 Oficial

Atualizado: 2026-12-04. Fonte do escopo: [plano V1](../../../docs/V1.md) e [arquitetura](../../../design/v1/Arquitetura.md).

## Estado e fonte responsável

[openapi.local.json](openapi.local.json) descreve a superfície implementada em fonte: **versão 1.5.0, 131 caminhos, 185 operações HTTP (179 semânticas), 150 schemas**. Inclui núcleo, preparação, recursos, Conhecimento e Estudos. A prova local do Item 1 é anterior à expansão; Conhecimento possui prova parcial e a execução HTTP final de Estudos ainda precisa ser confirmada. `implemented-local` e anotações de verificação devem ser lidas por operação e evidência, nunca como aceite integral automático. Fonte/catálogo não significam serviço hospedado ou conexão real Dot. **Codex pausado em 04/12; [estado, falhas e retomada](../../../docs/V1.md#passagem-para-outra-ia) prevalecem sobre contagens anteriores.** Execução: [API](../../apps/api/README.md).

[openapi.yaml](openapi.yaml) é o contrato **arquitetural planejado**, OpenAPI 3.1, da API semântica da V1. Todas as operações estão marcadas `x-implementation-status: planned`. Não representa um serviço publicado, um conector instalado ou cobertura já comprovada por código. O código vigente está em `src/` e no OpenAPI local; a arquitetura futura será reconciliada por capacidade durante a implementação. Os dois catálogos têm escopos diferentes, não formam percentual de conclusão.

O catálogo abaixo cobre os domínios atualmente previstos. “100% operável” é um requisito de aceite contínuo: toda ação implementada na interface precisa ter operação semântica equivalente, contrato e prova nas duas vias. Os detalhes de cada subsistema serão refinados antes de sua implementação; o catálogo não antecipa que todas as funções futuras já estejam modeladas ou disponíveis.

## Criação de projeto em uma operação

`POST /api/v1/projects` e `project.create` aceitam `details` opcional com critério, contexto, preparação e meta (precisão/valor). Quando presente, os cinco campos são validados juntos pelo mesmo domínio da edição de organização. Omitir o objeto mantém os padrões e a forma canônica dos comandos antigos. Essa operação simples continua disponível na API, com transação, recibo e origem atribuída pelo servidor. O percurso integrado da interface usa `project.prepare`, descrito abaixo, somente na confirmação final; a API Dot dispõe da mesma capacidade composta sem etapas intermediárias obrigatórias.

## Preparação integrada e confirmação atômica

`POST /api/v1/projects/preview?scope=...` recebe `{draft}` e somente lê um snapshot consistente; não salva rascunho, executa scheduler nem cria cadastros. Retorna revisão, hash do conteúdo, dia civil, contagens, ocorrências, primeira ação executável e avisos/conflitos. `POST /api/v1/projects/create/prepared?scope=...` recebe `{draft, review, guideRunId?}` e executa `project.prepare` pela mesma autoridade de `/api/commands`: revalidação sob lock, uma transação, um recibo e uma auditoria. Falha reverte o conjunto. Recibo e replay conservam `preparation`, com IDs por `clientRef` e `firstTaskId`; o onboarding considera somente recibo humano vinculado ao percurso, sem fabricar progresso.

O rascunho comporta organização, etapas/marcos próprios ou selecionados de molde, relações direcionadas, tarefas/subtarefas/checklists/dependências, planejamento, acompanhamentos, referências e matérias/práticas de estudo. Registros existentes exigem versão e âmbito compatíveis. Molde copia apenas etapas/marcos, sem datas, evidências ou execução. Matérias conservam identidade, objetivo global e vínculos anteriores; sessão realizada nunca é criada pela preparação. Referência mantém permissão explícita para Atena, desabilitada por padrão.

Toda tarefa recebe prazo civil; checagem inicial respeita descanso e não cria fila retroativa. A prévia bloqueia conflito de agenda/ciclo e exige reconhecimento de datas fora da meta. Primeira prática depois da meta é bloqueante; programa sem fim ou com fim além dela avisa que a geração será suspensa na fronteira. Não existe exceção recorrente persistente nesta entrega. Conclusão de projeto expõe `continuing.studyPrograms/followups/curricula` e exige reconhecimento de sua suspensão operacional; preserva estados e histórico, com snapshot na auditoria.

Limites explícitos: até 100 itens por coleção, 600 itens somados incluindo checklist e molde, e 240.000 bytes UTF-8 no rascunho. `clientRef` usa identificador restrito e exclusivo; chaves de protótipo são recusadas. Todas as rotas HTTP aceitam corpo de até 524.288 bytes (512 KiB), incluindo comandos e operações semânticas. Esse teto comporta o rascunho e os avisos reconhecidos no mesmo envelope. Excesso retorna 413 na camada HTTP ou erro de validação no domínio. O contrato executável está em `src/project-preparation.ts` e `src/preparation-resources.ts`; OpenAPI local 1.5.0 mantém paridade dos comandos e rotas.

## Principal e autonomia

- `agent:dot` identifica o principal dedicado com acesso pleno do proprietário: ler, criar, editar, reorganizar, vincular, concluir e excluir registros em ambos os âmbitos. Não é uma senha literal, uma chave OpenAI ou uma credencial administrativa do banco.
- Nenhuma ação do Dot passa por aprovação, confirmação humana obrigatória, pontuação de risco ou fila interna do Imperador. As Custom Rules configuradas por Matheus no Dot governam seu comportamento; salvaguardas nativas da plataforma OpenAI continuam aplicáveis e não são substituídas pelo contrato.
- Autenticação, dono correto, âmbito explícito, integridade referencial, valores exatos, versões e idempotência continuam obrigatórios para todos os operadores. São garantias de funcionamento, não uma autorização adicional por ação.
- Acesso pleno não mistura dados pessoais/profissionais. O token alcança ambos, mas um vínculo precisa respeitar o âmbito dos registros e as regras de domínio. Nenhuma operação acessa a V3.
- Token opaco, dedicado, revogável e rotacionável; armazenamento seguro e transporte TLS. Nunca incluí-lo em URL, DOM, `localStorage`, logs ou fixtures. Revogação invalida também sessões de navegador dele derivadas. O bootstrap inicial pertence à sessão autenticada do proprietário; após isso o Dot tem acesso pleno à gestão das próprias credenciais.
- Aprovação de arquitetura não instala o conector, emite tokens, conecta contas ou publica o serviço. OpenAPI não garante importação direta pelo produto Dot: o adaptador/plugin/MCP compatível e seu método de autenticação exigem validação real na integração.

## Tarefas avulsas e projeções

O contrato local permite `Task.projectId = null`. `POST /api/v1/tasks` aceita projeto omitido ou null (normalizados antes da idempotência). `POST /api/v1/tasks/{id}/move` exige projectId explícito, aceitando null para desvincular; preserva a tarefa e seu progresso. TaskActivity expõe o projeto atual derivado da tarefa, enquanto DomainEvent conserva o projeto no momento do comando, inclusive null. Projetos e IDs de entidade continuam obrigatórios nas operações que os endereçam.

`GET /api/v1/tasks?scope=pessoal&collection=all|standalone|project` aplica o mesmo recorte das abas, combinável com projectId, query e priority. Lista/Kanban/Calendário não têm endpoints de gravação próprios. As ações rápidas continuam usando progresso/conclusão, com versão esperada e recibo; nenhuma coluna local substitui a situação persistida. Fonte é atribuída no servidor para usuário/Atena/Dot. Provas: `tests/standalone-tasks.test.ts` e `tests/browser/task-views.spec.ts`.

O catálogo futuro e suas referências estão em [Expansão de domínio](../../../docs/V1.md#expansão-de-domínio-autorizada). Subtarefas/dependências sem ciclos e prazo civil já têm contrato local. Próximos endpoints deverão preservar a distinção data civil/instante, dinheiro inteiro, recorrências e identidade única de sessões. Calendário projetado delega escrita à origem; o CRUD de calendar-events atende somente eventos independentes. FSRS, biblioteca, documentos, currículo, sessões, avaliações e revisões possuem contratos/fonte locais, com aceite final pendente. Arquivos privados/OCR, capacidade, finanças e saúde continuam planejados; referências e matérias/programas mantêm identidade própria.

## Identidade, auditoria e conteúdo

`source: 'user' | 'atena' | 'dot'` é atribuído pelo servidor nos recibos e metadados; substitui o nome `createdBy` da proposta inicial. `actorId`, `ownerId`, `credentialId`, `channel`, `operationId` e horário permitem rastrear quem operou e por qual via. O cliente não pode atribuir `source` ou se autenticar por um cabeçalho declarando ser Dot.

`createdAudit` conserva a origem da criação; `lastAudit` identifica a última alteração. O histórico de eventos registra mudanças e exclusões sem copiar documentos ou dados sensíveis inteiros. A exclusão de um registro é uma operação efetiva de negócio; sua evidência mínima de auditoria permanece. O feed é uma projeção informativa paginada, nunca uma fila de aprovação.

Proveniência do conteúdo é distinta da autoria da operação: `Evidence` admite relato humano, evidência externa ou declaração do operador. Dot pode concluir e corrigir registros, com autoria `dot`; isso não é prova de que uma pessoa executou a tarefa. Recibos de domínio também não devem simular etapas humanas do onboarding. A autoria do agente permanece registrada e não altera as condições humanas do percurso.

## Cobertura semântica planejada

Todos os recursos desta tabela têm listar, consultar, criar, editar, excluir e exclusão em lote. Reorganização explícita existe para coleções ordenáveis. PATCH descreve alterações de estado com validação; não existe endpoint genérico de execução de código, SQL ou JSON arbitrário de todo o sistema.

| Área                    | Recursos                                                             | Operações específicas e critérios                                                                                                                                                                                                   |
| ----------------------- | -------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Projetos                | `projects`, `project-stages`, `project-milestones`                   | Reorganizar, arquivar/concluir/reabrir com estado e proveniência; não concluir filhos por cascata.                                                                                                                                  |
| Tarefas/progresso       | `tasks`, `task-activities`                                           | Reorganizar, vincular projeto, planejar/prazo distinto, concluir/reabrir, corrigir/excluir progresso com recálculo das projeções.                                                                                                   |
| Relações                | `relations`                                                          | Criar/remover vínculos e dependências, sem ciclos ou duplicação de tempo/dinheiro; não cruzar âmbito por acidente.                                                                                                                  |
| Biblioteca/Conhecimento | `library-items`, `sources`                                           | Reorganizar, pastas por `parentId`, proveniência/revogação; baixar/substituir/excluir conteúdo binário separadamente dos metadados.                                                                                                 |
| Estudos                 | `study-plans`, `study-topics`, `study-sessions`, `study-assessments` | Reorganizar planos/conteúdos; separar planejamento, sessão realizada e domínio demonstrado.                                                                                                                                         |
| Financeiro              | `financial-accounts`, `financial-entries`                            | Previsão, obrigação, caixa e estorno distintos; moeda/valor exatos, competência explícita; correção/exclusão auditada do caixa confirmado por compensação.                                                                          |
| Rotina                  | `routines`, `routine-occurrences`                                    | Reorganizar recorrências, configurar regra/fuso, registrar/corrigir ocorrências sem dívida retroativa automática.                                                                                                                   |
| Saúde                   | `health-records`                                                     | Relatos voluntários com proveniência, sem diagnóstico automático.                                                                                                                                                                   |
| Pomodoro/Lazer          | `focus-sessions`                                                     | Planejar, iniciar, pausar, retomar, parar e concluir por alteração explícita de estado; não inferir trabalho realizado só pelo relógio.                                                                                             |
| Calendário              | `calendar-events`                                                    | Agendamento, alteração, exclusão; prazo externo, meta pessoal e sugestão separados.                                                                                                                                                 |
| Avisos e vistas         | `notifications`, `saved-views`                                       | Ler/dispensar avisos; salvar, editar, reorganizar e excluir vistas.                                                                                                                                                                 |
| Configurações           | `settings`                                                           | União discriminada por `key`, com objetos tipados de perfil, fuso, acessibilidade, capacidade semanal/descanso, interface, disponibilidade de IA e avisos; nenhum JSON serializado em string; exclusão restaura padrão documentado. |
| Atena                   | `conversations`, `conversation-messages`, `assistant-responses`      | Contexto e conversa; assistência visual imediata, sem transformar texto em fato ou ação executada.                                                                                                                                  |
| Onboarding              | `onboarding-runs`                                                    | Início, pausa, retomada, redefinição/exclusão, recibos por tour/versão e autoria; estados canônicos `not_started`, `in_progress`, `paused`, `completed`; conclusão validada por fatos.                                              |

| Operações transversais | Contrato                                                                                              |
| ---------------------- | ----------------------------------------------------------------------------------------------------- |
| Identidade e sessão    | `GET /identity`, `POST /agent-browser-session`, `DELETE /session`; atribuição confiável do operador.  |
| Credenciais            | Emitir/listar/revogar em `/agent-credentials`; segredo exibido somente na emissão, nunca em listagem. |
| Recuperação            | `GET /operations/{operationId}` recupera resultado incerto sem duplicar o comando.                    |
| Atividade              | `GET /activity`, `after` crescente ou `order=desc`/`before`, revisão e filtro `source`; eventos confirmados com vínculos atuais, sem aprovar/rejeitar ações.           |
| Painel e busca         | `GET /dashboard`, `GET /search`; projeções do mesmo registro operacional.                             |
| Exportação             | Criar, consultar, cancelar/excluir exportação; estado assíncrono explícito e artefato com validade.   |
| Importação explícita   | `POST /imports` valida registros no schema V1; não importa V3 nem busca fontes automaticamente.       |

## Escrita e recuperação comuns às duas vias

Toda mutação usa `Idempotency-Key`; alterações/exclusões individuais usam `If-Match` com a versão lida. Lotes e reorganização levam versões por item e são atômicos. Chave igual + intenção igual recupera o mesmo resultado; chave igual + payload diferente retorna conflito. Recibo e evento só são confirmados com o commit.

Após timeout, consultar recibo e resultado seguro tipado (`receipt`, `export`, `session`, `credential` ou `assistance`) e repetir a mesma chave quando necessário. A recuperação nunca reexibe segredo de credencial nem emite cookie: segredo perdido exige revogar/emitir outra credencial; o bootstrap de navegador com a mesma chave restabelece a mesma sessão, sem duplicá-la. Trocar API por navegador não cria uma intenção nova: o cliente web deve recuperar a operação anterior antes de reenviar. Uma única autoridade de comando atende API e web; não há banco, política ou fila paralela do Dot. `401`, conflitos de versão/idempotência, indisponibilidade e limite técnico têm erros estruturados; nenhum é convertido silenciosamente em sucesso.

`DELETE` individual remove o registro e destaca relações incidentes. Exclusão em lote explicita `detach` ou `cascade`, preservando entidades compartilhadas; os efeitos são transacionais e descritos no retorno. Compensações financeiras e conservação de evidência mínima não exigem aprovação. Os testes de domínio devem verificar cada efeito antes do endpoint ser entregue.

## Contrato de navegador e aceite

Todos os controles expostos têm nome acessível, HTML semântico e ARIA quando necessário, foco previsível e `data-testid` estável. Controles usados pelo guia também têm `data-tour-id` estável. Nenhum fluxo depende exclusivamente de arrastar, hover, coordenadas, cor, canvas, toque ou gesto complexo. Reorganizar, escolher datas, carregar arquivos, confirmar exclusão e recuperar falhas têm alternativa por teclado e controles explícitos.

Cada ação distingue `idle`, `editing`, `submitting`, `succeeded`, `failed`, `conflict` e `recovering`, conforme aplicável. `aria-busy`, avisos de erro associados ao campo e regiões de status anunciam o resultado sem roubar foco. O estado confirmado mostra o registro/recibo; animação, clique ou timer não provam persistência. A sessão de navegador do Dot é atribuída no servidor ao principal `agent:dot`, nunca inferida por user-agent, seletor ou declaração do cliente.

Antes de declarar uma operação pronta:

1. Validar OpenAPI, referências, esquemas, `operationId` e paridade entre rota real e contrato; não deixar uma ação nova apenas na UI.
2. Executar cenário fictício por API e navegador autenticados como Dot e comparar entidades, efeitos, recibos e `source: dot`.
3. Cobrir edição/exclusão, recuperação após resposta perdida, replay entre vias, concorrência, token revogado, identidade forjada e limites de âmbito.
4. Verificar teclado, nomes acessíveis, seletores estáveis, zoom, estados e recuperação sem gestos complexos.
5. Demonstrar ação completa sem aprovação interna; verificar que salvaguardas técnicas retornam erros precisos e não filas de aprovação.
6. Confirmar autenticação real no produto Dot, conector compatível e acesso do navegador em nuvem ao ambiente dedicado. Um teste local não comprova integração hospedada ou operação 24/7.

O teto existente da Atena não é ampliado. Operações autenticadas de domínio via Dot não dependem de a Atena estar disponível; eventual assinatura/custo do Dot e serviços externos não estão contratados por esta documentação.


`TaskPlan` e `PATCH /api/v1/tasks/{id}/planning` são implementados localmente: prioridade, dueDate civil obrigatório, estimateMinutes inteiro anulável, parentTaskId e dependencyIds. A operação exige If-Match/Idempotency-Key e valida o conjunto na transação; devolve o mesmo recibo em replay. Criar tarefa exige dueDate; os demais campos de planejamento são opcionais. A canonicalização dos pedidos antigos é preservada para replay. Exclusão com relações exige desvincular; movimento preserva hierarquia no mesmo projeto. Origem continua atribuída no servidor. Calendário/busca/próxima ação são projeções dos registros originais, sem endpoint de escrita concorrente. Provas: `tests/task-planning.test.ts`, `tests/dot-onboarding.test.ts`, `tests/browser/task-planning.spec.ts`.

`Followup` expõe title, projectId anulável, intervalDays (3/5/7/15/30), nextCheckDate, externalDueDate anulável, status, version e activeTaskId. `GET/POST /api/v1/followups` e `GET/PATCH/DELETE /api/v1/followups/{id}` integram a superfície local verificada. PATCH/DELETE exigem If-Match e toda escrita usa Idempotency-Key. Resolver/excluir com checagem aberta retorna conflito; excluir a tarefa pausa a regra. Geração automática registra source do servidor e actorId automation:followup. Registros anteriores com prazo nulo permanecem consultáveis e editáveis; a execução exige regularização. A verificação final está em [docs/V1.md](../../../docs/V1.md).

## Etapas e marcos — implementação local verificada

`ProjectStage` e `ProjectMilestone` são entidades próprias de projeto; `WorkspaceState` inclui stages/milestones e `Task.stageId` é anulável. Etapas não alteram a situação da tarefa. Marcos usam pending/achieved e só aceitam achieved com critério/evidência, sem concluir projeto ou registrar execução. A data opcional de marco não altera a exigência de prazo das tarefas.

| Recurso | Operações semânticas |
|---|---|
| `/api/v1/project-stages` | GET/POST; filtro de projeto na leitura. |
| `/api/v1/project-stages/{id}` | GET/PATCH/DELETE; DELETE exige destinationStageId explícito, inclusive null. |
| `/api/v1/project-stages/{id}/reorder` | POST com posição inteira a partir de zero. |
| `/api/v1/project-milestones` | GET/POST; filtro de projeto na leitura. |
| `/api/v1/project-milestones/{id}` | GET/PATCH/DELETE; PATCH valida conteúdo e estado juntos. |
| `/api/v1/tasks/{id}/stage` | PATCH com stageId explícito, inclusive null para retirar o vínculo. |

Todos exigem scope; alterações/exclusões usam If-Match, e escritas usam Idempotency-Key. Oito comandos tipados atendem UI/API: stage.create/update/reorder/delete, task.stage e milestone.create/update/delete. Excluir etapa realoca tarefas para outra etapa do mesmo projeto ou para “Sem etapa”, atomicamente, sem apagar execução. As versões das tarefas e etapas afetadas avançam; alteração concorrente de vínculos invalida a versão revisada para excluir a etapa. Movimento para outro projeto limpa stageId. Origem continua atribuída no servidor, sem fila interna para `agent:dot`. Contrato funcional, mineração e aceite: [Tarefas e visões](<../../../design/v1/Tarefas e visoes.md#etapas-e-marcos-de-projeto--implementação-local-verificada>).

## Estado de paridade da expansão

O inventário local divide as 185 operações em 79 de núcleo, 2 de preparação, 29 de recursos, 10 de Conhecimento e 65 de Estudos. Recontar a partir do JSON e cruzar rotas/executor/testes antes do fechamento; número de métodos no contrato não prova resposta autenticada. Não acrescentar `scope` a `Receipt` para silenciar a asserção de teste identificada na pausa: verificar o isolamento pela entidade/estado e manter o contrato real.

Preservar autorização, origem de servidor, idempotência, versão, recuperação e paridade com a UI em todas as operações novas. Sessão de navegador Dot e conexão externa continuam requisitos de aceite próprios; a API local aceita o principal dedicado, sem que isso represente um conector instalado.
