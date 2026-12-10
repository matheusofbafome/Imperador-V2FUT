# Contexto e ações: integração do worker

O módulo exportado por `../context-actions.mjs` usa a implementação implantável única em `_shared/intelligence/context-actions.mjs`. O formato de saída do modelo está no export `PROPOSAL_SCHEMA`; as regras compartilhadas de negócio continuam em `prepareCommand`.

## Entradas e saídas

```js
const context = buildContext(snapshot, {
  ownerId, scope, today,
  trigger: {type: 'daily', date: today, refs: []},
  maxBytes: 16384, maxRecords: 60, maxFieldBytes: 700,
  maxActionsPerRun: 5, actionsUsedToday: 0, insightsUsedToday: 0
});
// Somente context.input é enviado ao adaptador OpenAI.
const plan = planProposal(proposal, context, currentSnapshot, {
  ownerId, scope, today, operationId: jobId, actionsUsedToday, insightsUsedToday
});
// Após revisão explícita, apenas as ações selecionadas:
const reviewed = planProposal(proposal, context, currentSnapshot, {
  ownerId, scope, today, operationId: jobId,
  reviewed: true, selectedActionIds, actionsUsedToday, insightsUsedToday
});
const undo = buildUndoCommand(currentSnapshot, storedPlan, {
  ownerId, scope, today, operationId: undoId
});
```

`snapshot` contém `ownerId`, `revision` e `entities` V1. O proprietário é injetado pelo RPC autenticado. `today` é calculado pelo servidor no fuso escolhido. Gatilhos aceitos: `daily`, `domain_event`, `manual`, `day_context_saved`; `refs` contém `{kind,id,version?}`. Nada é disparado por renderização ou digitação.

O worker resolve as raízes persistidas com `eligibleTriggerReferences(snapshot, {ownerId, scope, today, refs})` antes de aplicar limites de bytes ou quantidade de registros. O helper usa a mesma seleção autorizada de `buildContext`, devolve referências únicas com versão corrente e omite raízes apagadas, antigas, incompatíveis ou não autorizadas. Um registro elegível que ficou fora de um recorte anterior continua podendo iniciar seu próprio contexto de evento.

`context.input` contém registros minimizados, IDs/versões, fatos, datas tipadas pelos nomes originais, cobertura dos sete sistemas e truncamento explícito. `context.guard` pertence ao worker e protege política, proprietário, âmbito, dia, referências e o próprio input; não deve ser aceito de uma resposta do modelo ou do navegador. Limites máximos: 32 KiB de input, 100 registros, 1.500 bytes por campo narrativo e cinco ações por chamada.

A descrição e as regras declaradas do projeto entram no mesmo limite por campo narrativo. `facts.archived` explicita arquivo atual ou legado; não confunde `lifecycle=concluido` com arquivamento. `facts.sourceRefs` preserva vínculos somente com fontes existentes, permitidas, do mesmo âmbito e incluídas no recorte final. IDs de fontes revogadas, privadas, clínicas, apagadas ou ausentes não são enviados por esses vínculos.

`plan` contém `status: ready|preview|no_change`, `suggestions`, `skipped`, `command|null` e `journal`. O comando é o V1 existente: CAS por entidade, `baseRevision` e `finance:[]`. `ready` significa validado para tentativa de gravação, não confirmação de execução. Só recibo da transação autoriza anunciar aplicação.

Sugestão de prioridade preserva a escolha manual. A autonomia efetiva é o modo mais restritivo entre a preferência global do âmbito e o Meu dia salvo para a data atual: `preview < create < plan`. Ela vale em gatilhos diários, eventos e revisões, mesmo se a ação não citar o contexto do dia ou se ele ficar fora do recorte enviado ao modelo. Contexto atual sem modo válido permanece em prévia; contexto antigo ou de outro âmbito não autoriza nem restringe o dia atual. O limite por revisão é o menor entre `maxActions` do dia, limite da execução e saldo da cota diária global. Um limite diário explícito inválido impede a inferência. O guard conserva identidade, versão, modo e limite do contexto diário; adição, remoção ou edição antes da aplicação exige nova análise.

Criar tarefa é permitido em `create`/`plan`; replanejar requer `plan`. Revisão explícita libera somente ações selecionadas, inclusive quando a autonomia efetiva é prévia, conservando os limites e a validade do contexto. Criações são sem prazo/horário. Horário de tarefa flexível exige evidência estruturada; janela do Meu dia precisa ter `date===today`. `trigger:current` versão 1 pode sustentar o dia atual quando o worker passou `trigger.date===today` e há janela atual explícita.

Fontes e alvos usados precisam ter sido incluídos no contexto e conservar versão. Prazo confirmado, conflito, meta de projeto, dependências e vínculos são revalidados pelo domínio, inclusive na prévia. Exceções de meta não são confirmadas pela IA. Uma tarefa pertencente a programa/acompanhamento é reutilizada; regra determinística continua responsável por sua ocorrência.

Uma referência arquivada não autoriza criar tarefa, sugerir prioridade, replanejar, publicar aviso ou selecionar reflexão; o backend recusa a ação também na revisão explícita. Projetos concluídos e não arquivados conservam a regra atual da interface: podem receber uma tarefa, sem reabertura automática do projeto.

O worker persiste proposta, guard e journal em área privada. Gravação de comando e mudança de estado do job devem ser atômicas. A cota diária precisa ser reconferida na transação, incluindo workers concorrentes; `actionsUsedToday` não é um bloqueio distribuído. Idempotência de RPC permanece necessária mesmo quando o helper devolve `REPLAYED`.

Erros possuem `code` e mensagem curta. Falhas típicas: `POLICY_DISABLED`, `STALE_POLICY`, `STALE_CONTEXT`, `STALE_REFERENCE`, `ARCHIVED_REFERENCE`, `INVALID_PROPOSAL`, `FORBIDDEN_ACTION`, `PROTECTED_TASK`, `CURRENT_AVAILABILITY_REQUIRED`, `CAPACITY_EXCEEDED`, `ACTION_LIMIT`, `IDEMPOTENCY_CONFLICT` e `UNDO_CONFLICT`; o domínio também pode devolver seus códigos V1. Sem comando válido, nenhuma mutação é aplicada.

Os testes são locais e sintéticos. Este helper não reserva dinheiro de API, chama o modelo, envia notificações, implanta workers ou comprova funcionamento com o aplicativo fechado.

## Avisos consultivos nos sete sistemas

`publish_insight` usa `title`, `reason` e `references`; os demais campos da ação são nulos. A primeira referência é a origem principal. O backend grava uma notificação com `origin:"Atena"`, `automatic:false`, `urgent:false`, estados de leitura/dispensa e `insight:{version:1,subsystem,primary,references,generatedOn,dedupKey,operationId,actionId}`. `route` aponta ao subsistema; o frontend resolve o registro pela origem tipada. As referências são suaves: apagar a origem continua possível, e a interface trata sua indisponibilidade.

Avisos podem ser publicados em Prévia e depois de consumida a cota de novas tarefas. `input.policy.maxInsights` é o menor entre o limite por execução e o saldo de oito avisos por dia/âmbito. O SQL conta avisos pelo journal, inclusive desfeitos, separadamente de `action_count`. Repetir evidências atuais é deduplicado inclusive após dispensa; notificação não gera outro evento de inteligência. Se um lote também propõe operações que exigem revisão, ele permanece integralmente em prévia, preservando aplicação atômica. A seleção explícita pode aplicar avisos e operações juntos.

Histórico financeiro e histórico de saúde têm opt-ins independentes. `allowHealthContext` nasce falso e só aceita o âmbito pessoal; fontes clínicas/sensíveis continuam excluídas. Organização dos relatos de humor/energia/sono não autoriza diagnóstico nem tratamento. Para finanças, `facts.derived` vem do domínio de centavos, respeita transferências/estornos e não multiplica valores por vínculo com projetos. A versão do conjunto financeiro é revalidada, mesmo quando uma transação ficou fora do recorte. A sugestão contextual do modelo é exibida como interpretação a conferir, separada dos valores calculados pelo sistema; nenhuma análise registra pagamentos.

Desfazer aviso exige versão e conteúdo intactos. Leitura, dispensa, adiamento ou edição posterior são interação humana e impedem sua exclusão por reversão do lote. Testes sintéticos: `../insights.test.mjs` e `../../../private/background-insights-sql.test.mjs`; a migração responsável é `20261125151028_atena_background_insights.sql`.

## Gateway de revisão pela interface

`_shared/intelligence/http.mjs` exporta `createIntelligenceGateway({rpc,today})` e `normalizeIntelligenceStatus(raw)`. `rpc(name,args)` devolve o JSON da chamada privilegiada ou lança erro; `today(snapshot)` resolve a data local pelo fuso do snapshot autorizado. O módulo não chama rede por conta própria e não implementa autenticação: o handler deve autenticar antes de fornecer `ownerId`.

```js
const gateway = createIntelligenceGateway({rpc, today});
await gateway.status(ownerId);
await gateway.review(ownerId, {scope, requestId});
await gateway.apply(ownerId, {jobId, selectedActionIds});
await gateway.undo(ownerId, {jobId});
await gateway.dismiss(ownerId, {jobId});
```

O argumento `ownerId` vem de `authenticate`; nunca montar esse argumento por spread de JSON do cliente. Bodies têm campos exatos e recusam `ownerId`, comandos, contexto e journal adicionais. `requestId` é UUID estável para a solicitação de revisão; `jobId` é UUID do trabalho. Seleção deve ser explícita, única, não vazia e pertencer à proposta salva.

`status` devolve somente `IntelligenceView`: configuração/estado, orçamento mensal e até vinte jobs com ações públicas limitadas. `priority` é enum ou null; uma lista só de sugestões de prioridade possui `canApply:false`. Avisos expõem apenas referências tipadas `{kind,id,version}` para navegação. Nenhum prompt, guard, journal ou snapshot sai dessa normalização. Erros viram mensagens fixas por código, sem SQL ou conteúdo privado.

`review` chama `gn_ai_review_request` e apenas solicita revisão; não anuncia análise pronta nem dispara OpenAI diretamente. `apply` lê `gn_ai_detail`, valida seleção e usa `gn_ai_validation_snapshot` completo, `planProposal(reviewed:true)`, `prepareCommand`, `gn_ai_commit`. `undo` usa o batch/journal do servidor, o snapshot completo e `gn_ai_undo`. `dismiss` atua somente sobre estados dispensáveis, sem alterar tarefas aplicadas.

Operações devolvem reconhecimento mínimo: `jobId`, `scope`, `status`, `replayed` e, quando aplicável, `operationId`/`revision`. A interface consulta o bootstrap depois; não recebe entidades privadas do gateway. Seleção sem alteração aplicável retorna `NO_MUTABLE_ACTIONS`, sem falso sucesso.

Identidade de aplicação deriva do job e do hash da seleção ordenada. Retentativa lê `detail.batch.operationId` antes de reconstruir o comando; outra seleção não reutiliza um batch aplicado. A reversão tem identidade única por job. Corridas entre detalhe e snapshot e respostas perdidas conservam o recibo lógico, sem repetir alterações. A versão/referências atuais continuam protegidas quando há edição humana.

Testes específicos: `backend/inteligencia/http.test.mjs`. Usam mocks de RPC e o domínio real, incluindo links de registros autorizados fora do recorte enviado ao modelo.
