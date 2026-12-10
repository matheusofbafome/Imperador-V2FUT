# API local — V1 Oficial

Fonte local: núcleo Projeto → Tarefa → Progresso, preparação integrada, Conhecimento/Biblioteca, Estudos e onboarding humano. O [OpenAPI local](../../packages/contracts/openapi.local.json) 1.5.0 contém **131 caminhos, 185 operações e 150 schemas**; 179 operações são semânticas. O núcleo anterior tem provas próprias; as operações novas de Estudos aguardam execução HTTP final confirmada. Contagem de fonte não é aceite. [Estado e retomada](../../../docs/V1.md#passagem-para-outra-ia).

**Pausa em 04/12/2026. Não abrir o banco principal com a API atual antes da prova em cópia:** a fonte evolui até schema 14; a última verificação principal confirmou 11. O ambiente estava desligado; revalidar processos/bloqueio. Nenhuma publicação, conexão externa Dot ou credencial operacional está autorizada por estas instruções de uso.

## Iniciar

Na pasta `v1`, `npm run dev` inicia portal e API. Somente a API: `node --import tsx apps/api/src/server.ts`.

| Configuração    | Padrão                                             |
| --------------- | -------------------------------------------------- |
| `V1_API_PORT`   | `8762`                                             |
| `V1_WEB_ORIGIN` | `http://127.0.0.1:8761`                            |
| `V1_DATA_DIR`   | `private/imperador-v1-data` na raiz do repositório |

A API escuta somente `127.0.0.1`; o portal encaminha `/api` para ela. A origem configurada também deve usar `http://127.0.0.1`, sem caminho. O banco PostgreSQL embutido PGlite 0.6.1 grava em `<V1_DATA_DIR>/postgres`. A identidade do proprietário local nasce uma vez e permanece no mesmo banco.

## Contrato de acesso

- `GET /api/session`: retorna `{owner,csrfToken,mode:'local'}` e cookie `HttpOnly`, `SameSite=Strict`, `Path=/api`. A sessão expira após 12 horas; reiniciar a API exige obter uma nova sessão, preservando o proprietário e os dados.
- `GET /api/state?scope=pessoal|profissional`: fotografia consistente do âmbito, com revisão, projetos, tarefas, atividades, acompanhamentos, etapas, marcos, relações/conclusões de projeto, checklist, vistas salvas, lotes, referências/vínculos, matérias e programas de estudo.
- `POST /api/commands`: recebe `CommandRequest`; usa cookie, `Origin` e `X-CSRF-Token` no navegador, ou bearer Dot no operador local. JSON de até 512 KiB, com o mesmo limite nas vias genérica e semântica para preservar textos Unicode e comportar o envelope da confirmação composta. O rascunho composto tem limite próprio de 240.000 bytes e 600 itens agregados. Retorna `201` na primeira confirmação e `200` no replay.
- `GET /api/receipts/:operationId?scope=pessoal|profissional`: recupera o resultado confirmado com `replayed:true`, ou `404` se ainda não existe naquele âmbito.

Os tipos estão no pacote `@imperador/contracts`. O proprietário vem da sessão, nunca do corpo. Uma operação UUID é única por proprietário, inclusive entre âmbitos. Repetir a mesma operação com o mesmo comando retorna o recibo original; mudar o conteúdo retorna conflito. `task.progress` aponta a tarefa em `receipt.entityId` e `event.entityId`; a atividade tem sua própria identidade no estado.

Erros conhecidos de validação, vínculo, sessão, versão e idempotência retornam `4xx` sem confirmar a escrita. Erro `503` ou resposta perdida tem resultado incerto: reabra a sessão se necessário e consulte o recibo da mesma operação antes de reenviar. A ausência de recibo permite repetir **o mesmo identificador e conteúdo**. Não criar outra operação automaticamente.

Isto é uma sessão para desenvolvimento e uso local pelo proprietário do computador, não autenticação de produção. O cookie não usa `Secure` porque a origem é HTTP local. Hospedagem exige autenticação própria, TLS, gestão de sessão, autorização e infraestrutura dedicada; esta etapa não provisiona nada.

## Operação do Dot

`GET /api/v1/identity` identifica o principal e a fonte atribuídos pelo servidor. Projetos, tarefas e registros de progresso oferecem listar/criar na coleção e consultar/editar/excluir por ID em `/api/v1/projects`, `/tasks` e `/task-activities`. Todos usam `?scope=pessoal|profissional`. PATCH é parcial para projeto e atividade; um objeto vazio é rejeitado. Tarefas permitem editar o título.

As escritas usam `Idempotency-Key` UUID. Alterações/exclusões usam `If-Match: "versão"`, obtida pelo `ETag` da consulta individual. Criar uma atividade também exige a versão da tarefa. `POST .../reorder` reorganiza projeto ou tarefa com posição a partir de zero; tarefas oferecem `/move`, `/complete` e `/reopen`. Não existe fila de aprovação. Projeto com tarefas ativas retorna conflito explicando como mover/remover os filhos primeiro.

Excluir tarefa retira também suas atividades das projeções, preservando a evidência mínima. Corrigir/excluir uma atividade considera os registros posteriores ao marco de estado/reabertura explícita. Sem registro posterior, usa o estado-base persistido; corrigir um texto antigo não desfaz uma mudança humana mais recente. A ordem factual é a revisão original de criação; corrigir texto não inventa uma data ou sessão. Reorganização incrementa também as versões dos registros deslocados. Uma reabertura preserva as conclusões anteriores no histórico.

`GET /api/v1/receipts/:operationId` recupera o mesmo resultado entre as vias web/API. `GET /api/v1/activity` oferece feed confirmado com `after` crescente (padrão) ou `order=desc`/`before`, `limit` (até 100) e filtro opcional `source`. Cursor exclusivo, ordem e filtros são validados. A resposta traz a revisão do contexto e `record` com vínculo/nome atuais, obtidos na mesma transação; `null` representa entidade removida, sem conteúdo histórico duplicado. Recibos e eventos conservam a autoria de cada operação; a projeção de progresso mostra a origem da última correção. A fonte não pode ser escolhida pelo corpo, por cabeçalho declarativo ou parâmetro de escrita.

O token é dedicado a `agent:dot`, alcança ambos os âmbitos do proprietário e é guardado somente como hash no banco. Cada requisição autentica a credencial; a transação de escrita revalida revogação. Não há sessão de navegador Dot nesta etapa, conexão externa ou autenticação hospedada. A sessão humana continua confiando na conta e no ambiente local do computador; isso não comprova presença física de uma pessoa.

## Profundidade funcional e rotas atuais

Todas as rotas abaixo usam o prefixo `/api/v1` e `?scope=pessoal|profissional`. Leituras refletem os mesmos registros do portal; não há banco paralelo do Dot.

| Recurso | Operações |
|---|---|
| `/projects/preview` | POST autenticado de leitura pura: rascunho tipado, revisão/hash/dia civil, contagens, vínculos e conflitos. Não gera ocorrências nem recibos. |
| `/projects/create/prepared` | POST de `project.prepare` com prévia reconhecida; uma transação e um mapa de identidades novas/reutilizadas no recibo. |
| `/references`, `/references/{id}`, `/archive`, `/restore`, `/links` | CRUD, arquivo/restauro e vínculos por ID; título/tipo/origem, trecho/proveniência e consentimento Atena separados. |
| `/study-subjects`, `/study-subjects/{id}`, `/archive`, `/restore`, `/projects` | CRUD pessoal, arquivo/restauro e vínculos N:M; relacionar não reescreve o objetivo da matéria compartilhada. |
| `/study-programs`, `/study-programs/{id}`, `/archive`, `/restore`, `/state` | CRUD e ciclo explícito; regra gradual pessoal com uma prática aberta, sem sessões inventadas. |
| `/tasks/{id}/study` | PATCH de matéria de uma tarefa; um programa conserva matéria/projeto/etapa de origem. |
| `/projects/{id}/details` | PATCH de critério, descrição, ciclo e meta com precisão. |
| `/projects/{id}/review` | GET da revisão das pendências, vínculos e horizonte antes de concluir/arquivar. |
| `/projects/{id}/complete`, `/reopen`, `/archive`, `/restore` | POST explícito; conclusão exige critério/evidência e revisão atual. Arquivo e ciclo permanecem distintos. |
| `/projects/{id}/structure` | GET de estrutura; POST aplica etapas/marcos selecionados de outro projeto, com IDs novos e sem copiar execução. |
| `/projects/{id}/relations` | GET/POST; dependência, hierarquia ou relação informativa. |
| `/project-relations`, `/project-relations/{id}` | GET; DELETE individual exige versão. |
| `/project-stages`, `/project-stages/{id}`, `/project-stages/{id}/reorder` | GET/POST, GET/PATCH/DELETE e POST de ordem. Remoção realoca tarefas para destino explícito do mesmo projeto ou sem etapa, atomicamente. |
| `/project-milestones`, `/project-milestones/{id}` | GET/POST e GET/PATCH/DELETE; alcançar exige critério/evidência, sem concluir projeto. |
| `/tasks/{id}/planning`, `/stage` | PATCH do planejamento básico ou vínculo de etapa; prazo civil segue obrigatório. |
| `/tasks/{id}/state`, `/details` | PATCH de Entrada/A fazer/Aguardando/Cancelada e de natureza/fonte do prazo/horário; espera exige motivo. Progresso/conclusão continuam operações próprias. |
| `/tasks/{id}/archive`, `/restore` | POST de arquivo/restauro, preservando identidade e execução. |
| `/tasks/{id}/checklist`, `/tasks/{id}/checklist/{itemId}` | GET/POST e GET/PATCH/DELETE; a versão esperada é a da tarefa principal. |
| `/tasks/{id}/checklist/{itemId}/convert` | POST com prazo explícito: cria subtarefa real e preserva o vínculo do item na mesma transação. |
| `/task-views`, `/task-views/{id}` | GET/POST e GET/PATCH/DELETE de vistas com filtros fechados por âmbito. |
| `/task-batches`, `/task-batches/{id}`, `/task-batches/{id}/undo` | GET/POST, GET e POST de reversão protegida. Lote leva versão individual por tarefa e confirma tudo ou nada. |
| `/followups`, `/followups/{id}` | GET/POST e GET/PATCH/DELETE de acompanhamentos, com uma checagem aberta por vez. |

A listagem de tarefas aceita coleção, situação, projeto, prioridade, busca e registros ativos/arquivados. Vistas salvas guardam apenas essas escolhas e o tipo de visualização. Etapa organiza o projeto, sem equivaler à situação Kanban. Reaproveitar estrutura não conclui marcos ou tarefas.

Alterações individuais usam `If-Match`, e toda escrita usa `Idempotency-Key`. Revisão de projeto e versões por tarefa complementam o controle de concorrência. A mesma intenção é recuperada pela mesma operação entre API e navegador; uma versão desatualizada ou vínculo incompatível retorna conflito, sem confirmação parcial. A origem user/atena/dot permanece atribuída no servidor, sem fila interna de aprovação para o agente.

`dueKind` distingue unspecified/target/external sem classificar datas antigas por inferência; prazo externo exige fonte. Dia/horário de execução são separados do prazo. Reservar horário exige estimativa, respeita o mesmo dia, limite externo, descanso e conflitos de tarefas no âmbito. `restDayException` registra a exceção manual. O cálculo ainda não representa capacidade global dos ambientes futuros.

Cancelar/arquivar uma checagem aberta pausa seu acompanhamento. Arquivar histórico já concluído não pausa a ocorrência atual. Resolver/excluir acompanhamento com checagem aberta exige tratá-la primeiro. O agendador local roda enquanto o servidor permanece aberto, respeita descanso e recupera no máximo uma checagem devida por regra, sem fila retroativa.

Desfazer lote exige que tarefas, vínculos e regras afetadas continuem compatíveis com o resultado confirmado. O servidor revalida também os horários, e recusa apagar efeitos de alterações posteriores. Progresso e conclusão não são desfeitos por um lote de metadados. `state_revision` e `state_status` registram a intenção explícita de situação; lote de prioridade/data conserva esse marco.

A tabela privada `mutation_audit` guarda antes/depois dos campos alterados, inclusive textos necessários, filtros, critérios/evidências, checklist, subtarefa convertida e efeitos do lote. Esses payloads não são publicados no feed de atividade nem em logs/console. Eventos e recibos expõem identidade, revisão, tipo e autoria, sem transportar o conteúdo privado da auditoria.

## Preparação integrada e recursos compartilhados

A preparação usa referências locais `clientRef` apenas no rascunho; o servidor resolve IDs reais. A prévia verifica dono/âmbito/versões, grafo de projetos/tarefas, períodos, descanso, metas e colisões. A confirmação repete essas verificações sob a mesma trava de revisão. Mudança de dia, dados, conteúdo ou versão exige nova revisão; qualquer falha reverte todo o conjunto. Não há rede ou IA dentro da transação. As versões e o mapa de IDs integram o recibo recuperável.

Uma matéria/fonte existente recebe vínculos, sem cópia de histórico ou alteração do objetivo/consentimento por inferência. Referências podem ligar projeto, tarefa, marco, matéria e programa. Exclusões exigem resolver os vínculos; arquivo mantém identidade. O arquivo do projeto também protege operações sobre programas e vínculos filhos.

Práticas usam 5–240 minutos, dias úteis, início/fim e horário opcional. Há no máximo uma tarefa aberta por programa; conclusão humana libera a próxima data e não registra minutos estudados. Cancelar/arquivar/excluir a prática pausa a regra. Restaurar/reabrir tarefa não retoma automaticamente o programa. Meta ultrapassada, projeto indisponível e período encerrado têm motivo visível; não equivalem a programa concluído. A revisão formal do projeto inclui programas/acompanhamentos ainda existentes e registra reconhecimento da suspensão, preservando estados dos filhos.

A auditoria registra a preparação, vínculos e alterações de programa decorrentes de tarefas, transferência de etapa e Desfazer. Biblioteca/leitor, currículo, sessões reais e FSRS têm fonte própria nesta expansão, com validação final pendente. Capacidade global continua etapa posterior. O agendador depende do servidor local aberto.

## Emissão explícita de credencial

Com a API local encerrada, execute na pasta `v1`:

```text
node --import tsx apps/api/src/dot-credential.ts issue --output <arquivo privado novo>
node --import tsx apps/api/src/dot-credential.ts rotate --id <UUID anterior> --output <outro arquivo privado novo>
node --import tsx apps/api/src/dot-credential.ts revoke --id <UUID da credencial>
```

O arquivo precisa ficar fora do repositório ou em `private/` confirmado como ignorado pelo Git. O CLI recusa sobrescrever arquivo existente. Antes de escrever o segredo, restringe a ACL à conta atual no Windows ou usa permissão `0600` em sistemas POSIX. A emissão não devolve segredo no console, em respostas HTTP, no navegador ou em logs; o operador o utiliza apenas no cabeçalho Bearer do serviço local. A rotação só revoga a credencial anterior depois que o novo arquivo foi gravado e sincronizado. Nenhuma credencial operacional é emitida automaticamente ao iniciar a aplicação.

## Percurso humano da Atena

`GET /api/onboarding?scope=...` não escreve; projeta o estado por proprietário/âmbito/versão a partir de recibos humanos vinculados por `guideRunId`. IDs de projeto/tarefa são conservados após remoção ou movimento incompatível para que a interface explique a recuperação sem criar substitutos. Progresso excluído ou cuja última correção seja do Dot deixa de servir como evidência humana.

`POST /api/onboarding/actions` recebe operação UUID, âmbito, revisão esperada e `start`, `pause`, `resume`, `defer` ou `finish`. Exige sessão humana e CSRF; bearer Dot é rejeitado. Ações têm idempotência e CAS próprios. Finalizar exige projeto, tarefa vinculada, progresso humano válido e revisão do painel observada entre a mínima necessária e a revisão atual. `completedAt` vem do servidor; retomar um percurso concluído não apaga essa conclusão.

O recibo de negócio e a referência ao percurso são salvos na mesma transação. Perder a resposta não exige um segundo POST visual: GET reconstrói a etapa. Um pedido humano já em voo pode ser confirmado enquanto o percurso está pausado. Comandos sem `guideRunId` continuam funcionando normalmente.

## Concorrência e encerramento

A instância serializa leituras e transações. Progresso exige `expectedVersion`; duas abas concorrentes não sobrescrevem silenciosamente. O banco impõe proprietário/âmbito/projeto por chaves estrangeiras. Nova conclusão requer tarefa executável, com prazo e impedimentos resolvidos; checklist pendente e dependências são validados no servidor. Reabrir é uma operação explícita separada. O schema próprio possui fonte até 14: base de projetos/tarefas/preparação até 11, Conhecimento 12, Estudos 13 e integração 14. A prova de preservação/restauração principal permanece em 11; a promoção local das novas evoluções depende do ensaio separado. O resultado da evolução/restauração local fica no plano V1; código e suíte local não certificam recuperação hospedada.

O arquivo `.imperador-v1.lock` bloqueia a abertura simultânea do diretório. `store.close()`, `SIGINT`, `SIGTERM` e a mensagem IPC `{type:'shutdown'}` encerram a API e liberam o bloqueio. Uma interrupção abrupta pode deixar o arquivo: a próxima abertura falha de forma explícita. Antes de remover um bloqueio residual, confirme pelo PID nele que a instância terminou; nunca remova enquanto estiver ativa. Não há recuperação automática que arrisque dois bancos gravando no mesmo diretório.

## Interfaces para testes

`createStore({dataDir})` retorna `owner`, `getState(ownerId,scope)`, `execute(ownerId,request)`, `getReceipt(ownerId,scope,operationId)` e `close()`. `createApp({store,webOrigin})` retorna `http.Server`; o chamador controla `listen` e `close`, e encerra o store depois das requisições.

`npm test` executa os testes próprios. O arquivo `tests/domain-api.test.ts` usa diretórios temporários e PostgreSQL real: ciclo completo, reinício, replay concorrente, CAS, âmbito/dono, FK, rollback provocado após escrita, bloqueio de segunda instância e proteção HTTP. Nenhum teste usa a base operacional do usuário.

`tests/dot-onboarding.test.ts` acrescenta migração 1→2 com conteúdo, credencial temporária protegida, rotação/revogação, CRUD semântico, autoria, recálculo, feed, recuperação entre vias e fatos humanos do onboarding. As suítes de profundidade acrescentam estados, arquivo, prazo/fonte/horário, checklist/conversão, vistas, lotes/reversão e auditoria privada. Resultados correntes ficam em [docs/V1.md](../../../docs/V1.md); a existência dos testes não equivale à sua aprovação. Esses testes não comprovam integração do produto Dot em nuvem.

Referências da implementação: [API PGlite](https://pglite.dev/docs/api) e [persistência no sistema de arquivos](https://pglite.dev/docs/filesystems).

## Conhecimento, Estudos e revisões concorrentes

A superfície atual inclui referência enriquecida, leitor, documentos e sincronização seletiva; currículos, sessões, avaliações e revisões FSRS têm repositórios/consultas próprios. O estado geral não carrega todo o currículo. FSRS executa apenas no servidor, com versão/parâmetros/log persistidos. Vínculos não duplicam sessões; duração e progresso são fatos distintos.

`review-revision.ts` mantém CAS global, permitindo uma prévia ainda válida somente quando todo avanço intermediário está demonstrado como heartbeat de sessão. Outra mutação invalida a prévia. Guards de agenda/integridade cobrem tarefas/programas/blocos, restauro e horizonte; teste final da consolidação ainda pendente. Procedimento de restauração e lista de testes: plano canônico, sem executar helpers de evolução cegamente.
