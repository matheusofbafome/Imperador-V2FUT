# Atena: contrato de integração

Implementação local de `form_assist` e `guided_plan`. Interface e migração são integrações separadas; este módulo não instala RPC nem altera Cron. A especificação funcional é `design/fluxos/Preenchimento assistido.md`, na raiz.

## Gateway e HTTP

`createAssistanceGateway({rpc,snapshot,apiKey,now?})` exportado por `http.mjs`.

- `snapshot(ownerId)` retorna o bootstrap autenticado completo acrescido de `ownerId`. Usar o token do proprietário autenticado; nenhum owner vem do corpo.
- `rpc(name,args)` usa credencial exclusivamente do backend.
- `apiKey` é string ou getter do segredo. Não incluir em request/contexto/log/retorno.
- POST `/intelligence/assist` → `request(ownerId,body)`.
- GET `/intelligence/assist/:jobId` → `read(ownerId,jobId)`.
- POST `/intelligence/assist/apply` → `apply(ownerId,{jobId,selectedItemIds})`.
- POST `/intelligence/assist/dismiss` → `dismiss(ownerId,{jobId})`.
- POST `/intelligence/assist/undo` → `undo(ownerId,{jobId})`.

O pedido executa um job específico em `runAssistance`, durante a chamada HTTP. Não precisa do dispatcher Cron. O worker diário deve excluir esses propósitos, inclusive em recuperação de leases, para não enviar um rascunho ao analisador operacional nem repetir uma inferência perdida.

Requests fechados e schemas do provedor: `contract.mjs`. Todos os campos de uma proposta são obrigatórios; os opcionais tipados usam `null`. Propriedades desconhecidas, datas, credenciais e operações financeiras não são aceitas.

```ts
type Reference = {kind:string; id:string; version:number};
type FormRequest = {
  purpose:'form_assist'; requestId:string; scope:'pessoal'|'profissional';
  references:Reference[]; trigger:'opened'|'field_completed'|'saved';
  form:{kind:string; instanceId:string; entityId:string|null; entityVersion:number|null;
        fields:Record<string,string|string[]>};
  requestedFields:string[];
  committedOperationId?:string; // obrigatório e somente no gatilho saved
};
type GuidedRequest = {
  purpose:'guided_plan'; requestId:string; scope:'pessoal'|'profissional';
  references:Reference[]; request:string; previousJobIds?:string[];
  allowedKinds:('project'|'project_section'|'task'|'study_subject')[];
};
```

Limites: corpo12KiB, pedido dirigido2.000caracteres,12referências,até24campos declarados/6campos solicitados, contexto16KiB/24registros,3sugestões,1próximo passo,8itens de plano revisado (limite próprio, independente da cota autônoma; mesmos limites de tokens e orçamento), resposta24KiB. `finance_obligation.direction` é apenas entrada para validar categoria; não pode ser campo sugerido. Descritores completos em `FORM_FIELDS`.

Retorno: `{jobId,purpose,status,requestHash,proposal,replayed,code?}`. `proposal` é `null` ou `{version:1,purpose,message,suggestions,nextSteps,plan,questions,requiresReview,expiresAt}`.

- Sugestão: `{id,field,value:string|string[],reason,references:Reference[]}`.
- Próximo passo: `{id,intent,target:{kind,id,version},label,reason}`. `intent` está em `TARGET_INTENTS`. `current_form` usa instanceId e version:null; resolver somente depois do recibo de Salvar. Não é ID operacional.
- Item de plano: `{id,kind,name,description:null|string,goal:null|string,criteria:null|string,project:null|ref,section:null|ref,subject:null|ref,reason,references:Reference[]}`. Referência entre itens usa `{kind,id:'local:'+nodeId,version:null}`. Aplicação exige selecionar também os pais referidos.
- Sugestões idênticas ao valor atual são removidas antes de resposta/cache. `no_suggestions` preserva a mensagem útil do modelo; `no_context` indica ausência de entrada útil antes da inferência.
- Status público: `ready`, `no_suggestions`, `no_context`, `pending`, `rate_limited`, `budget_blocked`, `uncertain`, `unavailable`, `stale`, `failed`, `cancelled`, `applied`.
- Apply: `{jobId,status:'applied',operationId,revision,created:[{localId,kind,id,version}],entities,replayed}`. Entidades são as criadas confirmadas pelo recibo, nunca IDs inventados pelo modelo. Sem entidades no recibo, `created` fica vazio e a UI deve obter bootstrap antes de navegar.
- Undo: `{jobId,status:'undone',operationId,revision,replayed}`. Só desfaz criações intactas; edição humana ou vínculo posterior bloqueia o lote inteiro. Recibo de desfazer é consultado antes de qualquer revalidação.

## RPCs necessárias

Todas service-only, proprietário ativo, escopo autorizado, conteúdo privado. Nenhuma recebe SQL. Nomes/args abaixo são os usados pelo código.

1. `gn_ai_assist_begin(p_owner_id uuid,p_request_id uuid,p_request_hash text,p_run_id uuid,p_purpose text,p_scope text,p_source_refs jsonb,p_metadata jsonb)`.
   - `p_metadata`: `{formInstanceId,formKind,entityId,entityVersion,trigger,committedOperationId,baseRevision}`; não contém texto do rascunho.
   - Admite exclusivamente `form_assist|guided_plan`; mantém hash do contexto persistido independente do hash do pedido.
   - Trava por dono, deduplica requestID/hash, conflito se o mesmo requestID trouxer outro hash. Deduplicação por conteúdo/política/configuração, nunca somente pelo snapshot persistido. Inserção/claim e limites de frequência atômicos. Admissão por dono: uma assistência ativa, intervalo de 10 s e 60 inferências efetivamente enviadas na última hora, somando ambos os propósitos/âmbitos. Sem teto por formulário ou por dia. Cache e falhas pré-dispatch não consomem slot. Recusa temporária retorna `rateLimitReason: cooldown|in_progress|hourly_limit|cache_alias_limit` e `retryAfterSeconds: 1..3600`; não cria job artificial nem altera saldo.
   - `saved` exige recibo existente do mesmo dono e entidade/revisão compatíveis; UI otimista não comprova Salvar.
   - Valida política e configuração atuais. `form_assist` requer disponibilidade automática; `guided_plan` é pedido manual explícito e pode realizar a avaliação inicial permitida pelo gate. Ambos respeitam orçamento/configuração válidos e custo incerto.
   - Admissão negada pode retornar somente `{status,requestHash}`, sem criar job. Admissão/estado existente retorna `{status,job:{id,ownerId,purpose,scope},requestHash,config?}`. Claim novo: `status:'claimed'`, config efetiva privada. Cache: `status:'proposed'|'noop'`, context/proposal privados. Demais: pending/processing/uncertain/budget_blocked/rate_limited/cancelled/failed.
   - Cache expira em5min; mudança da configuração/modelo/preço não reutiliza proposta antiga. Jobs expirados com cobrança não são apagados nem reexecutados.
2. **Reutilizar** `gn_ai_reserve`, `gn_ai_begin_dispatch`, `gn_ai_settle`, sem novo ledger. O guard reconhece o propósito e valida mesmo dono/config/lease/contexto; não usar draftHash como substituto do contexto persistido. Orçamento permanece US$13,50 admissão/US$15 total.
3. **Reutilizar** `gn_ai_record_inference(p_reservation_id,p_confirmed,p_code)` após conciliação conhecida. Confirmação exige completed/usage/ID do provedor e ausência de revisão de custo. Incerto mantém reserva.
4. `gn_ai_assist_finish(p_owner_id uuid,p_job_id uuid,p_run_id uuid,p_status text,p_context jsonb,p_proposal jsonb,p_code text)`.
   - Status `proposed|noop|failed`. Não permite aplicação. Exige lease válido, propósito, dono e custo já conciliado sem reserva ativa/incerta. Falha antes de reservar é encerrável sem custo.
   - Contexto compacto: `{version:1,purpose,scope,today,form,requestedFields,allowedKinds,guard,conversation?}`; `conversation` existe somente para `guided_plan`. Form é null ou `{kind,instanceId,entityId,entityVersion,metadata}`; metadata aceita somente referências tipadas, enums direction/kind/type e identidade validada originKind/originId de adiamento. Guard é `{ownerId,revision,expiresAt,policyHash,requestHash,inputHash,refs,formRefs}`: hashes SHA-256, referências tipadas com versão e expiresAt em milissegundos. TTL servidor nunca excede5min desde início. Nunca `gn_entities` ou `gn_workspace`; não incrementa revisão operacional.
   - Texto dos campos de formulário existe somente na memória da requisição. Pedido explícito da conversa é retido por 30 dias em `context.conversation={request,previousJobIds,accessHash}` para continuidade autorizada. Nenhum fingerprint canônico com texto cru é persistido. Contexto armazenado contém somente os metadados acima; read/apply reconstituem fatos pelas referências autorizadas atuais, conferindo política, dia, versões e TTL. `formRefs` contém somente IDs/versões de registros financeiros, saúde, fontes, acompanhamentos ou ocorrências explicitamente declarados pelo formulário; permite verificar edição sem recuperar conteúdo histórico bloqueado. Não enviar guard à OpenAI ou navegador. Limpeza apaga context/proposal de formulários após cinco minutos; conversa preserva esses dados por 30 dias, sem ampliar o prazo de aplicação. Metadados, custos, reservas, recibos e execução aplicada são preservados conforme sua política.
5. `gn_ai_assist_detail(p_owner_id uuid,p_job_id uuid)` → `{id,ownerId,purpose,scope,status,requestHash,context?,proposal?,receipt?}`. Recibo aplicado continua disponível depois do TTL, antes de validar contexto antigo. Dono ativo obrigatório em toda leitura.
6. `gn_ai_assist_dismiss(p_owner_id uuid,p_job_id uuid)` → `{status:'cancelled'}`. Não cancela cobranças/leases em andamento nem reabre uma proposta dispensada por renderização/retry.
7. `gn_ai_assist_apply(p_owner_id uuid,p_job_id uuid,p_operation_id text,p_request_hash text,p_base_revision bigint,p_selected_item_ids jsonb,p_changes jsonb,p_links jsonb,p_journal jsonb,p_action_count integer)`.
   - Somente `guided_plan` proposto, explicitamente revisado. Request não pode fornecer contexto/proposta substitutos: usar os armazenados.
   - Recibo e seleção antes de CAS: replay idêntico retorna mesmo recibo; outra seleção conflita. IDs `atena:<jobUUID>:<nodeID>`; `expectedVersion:null`; somente criação project/project_section/task/study_subject. Sem delete, update, finanças, saúde clínica, datas oficiais, conclusão ou vínculos externos.
   - Revalidar TTL, referências/versões, política, limite próprio de8itens revisados e intenção. Lote/links/journal/recibo/status aplicados na mesma transação; nenhuma criação parcial. Não contornar invariantes de `gn_commit`.
   - Retorno de recibo padrão `{operationId,revision,entities,replayed?}`. Negar `form_assist` inclusive no antigo `gn_ai_commit`.
8. `gn_ai_assist_undo(p_owner_id uuid,p_job_id uuid,p_operation_id text,p_request_hash text,p_base_revision bigint,p_changes jsonb,p_links jsonb)`.
   - `detail` expõe `journal`, `batch.status` e `undoReceipt` somente ao backend autenticado. Journal conserva `before:null`, `after` e `afterVersion` das criações.
   - `prepareReviewedGuidedUndo` compara ID, proveniência, conteúdo e versão atuais com o journal. `prepareAtenaUndo` valida o grafo restante; permite remoção somente dos quatro tipos do próprio job. O comando genérico continua sem permitir apagar projetos.
   - ID `atena-undo:<jobUUID>`. Trava, referências externas, versões, exclusão lógica, recibo e status na mesma transação. TTL do rascunho não apaga journal/recibos nem impede desfazer. Nenhuma inferência ou gasto novo.

## Validação e integração restante

`prepareReviewedGuidedPlan` é puro e usa `prepareCommand` para as mesmas invariantes globais. Gera comando/journal create-only determinístico; não executa SQL. Aceitar um campo permanece exclusivamente frontend. Formulário aberto não passa por `runServerAction`.

O frontend invalida respostas pelo hash/instância/valor inicial, aplica somente com clique e revela painéis escondidos sem sobrescrever outros campos. Não envia a cada tecla. Popup de próxima ação exige recibo confirmado, alvo atual e gesto do usuário; dispensa/adiamento não chamam modelo.

Testes sintéticos: `node --test private/atena-assistance.test.mjs private/openai-adapter.test.mjs private/assistance-sql.test.mjs`. A integração SQL usa as migrações reais no PGlite com provider simulado: orçamento compartilhado, apply atômico, IDs e vínculos confirmados,8itens revisados, alias/replay apósTTL, undo depoisTTL, bloqueio de edição/dependência posterior, owner/RPC negativos. Isso não comprova provider real ou implantação cloud.

## Campos dos sete subsistemas

### Continuidade após gravação confirmada

Um pedido `form_assist` com `trigger:"saved"` inclui `committedOperationId` e pode incluir `committedEntity:{kind,id,version}`. Esse descritor é obrigatório para formulários efêmeros, cujo `form.entityId` permanece `null`. Pedidos antigos de formulário canônico continuam compatíveis: o backend deriva o descritor de `FORM_KIND`, ID e versão. `FORM_COMMIT_KINDS` limita quais entidades podem resultar de cada formulário. `continuation.mjs` também confere a relação concreta: tarefa do checklist, origem/destino/tipo da relação, fonte do documento, título/conta da baixa, contas da transferência e origem do adiamento.

A admissão SQL comprova que o mesmo proprietário gravou exatamente esse ID/versão no recibo informado e que ele continua atual no âmbito. Somente depois desse guard o provedor recebe `trigger:"saved"`, `assistanceMode:"continuation"`, `committedEntity` e até oito `continuationOptions`. As opções trazem intenções de interface e alvos existentes, nunca URLs, comandos ou operações. Guardas persistidos conservam só o descritor e `{intent,target}`; textos originais do formulário continuam temporários. Alterar a política, versão ou estrutura que justificou uma opção invalida a proposta antiga.

O modelo devolve no máximo um próximo passo elegível. Se responder validamente sem passo e sem pergunta, uma lacuna estrutural pode receber fallback determinístico, identificado pela mensagem “Pela estrutura salva, este é um próximo passo possível.” Isso nunca encobre erro, indisponibilidade ou resposta inválida. Consulta e vínculo opcional não são forçados; estrutura suficiente encerra o ciclo. A resposta pública identifica `continuationState: "next_step"|"question"|"sufficient"`, inclusive em replay e leitura do cache. Aceitar abre o formulário correto; não salva, transfere, baixa, conclui nem inicia medição.

O limite de transporte continua 32.000 bytes e a saída configurada não aumenta. A seleção conta o JSON aninhado realmente enviado junto com instruções e schema, reservando espaço para o envelope; candidatos secundários podem sair, mas campos e referências obrigatórias não são silenciosamente descartados. Campos que sozinhos excedam o limite falham antes da inferência.

Validação local: `node --test private/atena-assistance.test.mjs private/openai-adapter.test.mjs private/assistance-sql.test.mjs private/assistance-receipt-sql.test.mjs`. Inclui recibos de relações/checklists/baixas/transferências, cache, versões alteradas, orçamento compartilhado, fallback estrutural e encerramento, além do envelope real de 32 KB. Provedor continua simulado nesses testes.

`form-fields.mjs` é o registro canônico compartilhado. Campos sugeríveis só são devolvidos quando também constam em `requestedFields`. Campos declarados são `inputOnly`: números monetários permanecem no texto informado; nenhuma data, medição, avaliação, evidência ou autonomia é criada pelo modelo. Formulários de orientação aceitam `requestedFields=[]`, com resposta em `message`/`questions` e próximo passo tipado quando houver alvo permitido. O backend deriva `assistanceMode=guidance` para esses pedidos e `field_suggestions` quando existem campos sugeríveis solicitados; o modo não é escolhido livremente pelo cliente. A orientação deve analisar o conteúdo declarado, sem confundir ausência de preenchimento automático com ausência de pedido. Uma resposta com status `no_suggestions` conserva sua mensagem de orientação e não comprova, por si só, que os dados estejam adequados.

O histórico financeiro/saúde depende dos opt-ins persistidos. Sem eles, a interface oferece consentimento local para analisar somente os campos sensíveis atuais; isso não habilita leitura do histórico. Registros anteriores podem aparecer em `formRefs` exclusivamente para validar ID/versão, sem conteúdo enviado ao provedor. Fonte clínica marcada não é liberada por esse mecanismo.

No bloco de Estudos dentro de uma tarefa, `studyGoal` recebe sugestão revisável; meta de nível, dias, duração, início, fim e horário são contexto declarado. A interface só envia esses campos quando o vínculo/repetição correspondente está habilitado. Títulos claros permanecem; sugestões priorizam lacunas úteis e vínculos comprovados, sem paráfrases cosméticas.

| Form kind | Entidade | Campos sugeríveis | Campos declarados |
|---|---|---|---|
| task | task | title, description, project, section, studySubjectId, studyGoal | date, plannedDate, plannedTime, estimate, priority, status, dueType, dueTime, planningFlexible, waitingReason, labels, dependsOn, studyTargetLevel, studyDays, studyMinutes, studyStartDate, studyEndDate, studyTime |
| project | project | name, goal, criteria, description | lifecycle, targetDate, targetMonth, targetYear, goalPrecision |
| project_section | project_section | name | project |
| project_relation | efêmero (ID null) | Somente orientação | from, to, type |
| project_references | efêmero (ID null) | Somente orientação | project, sourceIds |
| followup | followup | title | source, intervalDays, nextCheckDate, expectedDate, project |
| milestone | milestone | title, criteria | date, evidence, done, project |
| checklist | efêmero (ID null) | text | task |
| study_subject | study_subject | name, goal, projectIds | — |
| study_material | study_material | title, notes, subject | reference |
| study_review | study_review | title, subject | date |
| study_program | study_program | title | targetLevel, minutes, time, startDate, endDate, days |
| study_schedule | study_schedule | topic | subject, day, date, minutes, time, startDate, endDate |
| study_session | study_log | Somente orientação | topic, note, subject, date, minutes |
| finance_obligation | finance_obligation | title, categoryId, projectIds | direction, amount, currency, date, mode, count |
| finance_account | finance_account | name, nickname | bank, type, currency, opening, date |
| finance_category | finance_category | name | direction |
| finance_budget | finance_budget | Somente orientação | category, currency, month, amount |
| finance_settlement | efêmero (ID null) | Somente orientação | obligation, account, amount, currency, date |
| finance_transfer | efêmero (ID null) | Somente orientação | from, to, amount, currency, date |
| routine | routine | title, description, steps | kind, minutes, day, time, weekdays |
| health_task | task | title | — |
| health_checkin | health_checkin | Somente orientação | mood, energy, sleep, factors, date, note |
| health_factor | health_factor | Somente orientação | name |
| source | source | name, description, projectIds | — |
| source_document | efêmero (ID null) | Somente orientação | source, documentState, evidence, validUntil |
| day_context | efêmero (ID null) | Somente orientação | text, availableFrom, availableTo, project, mode, maxActions, includeBacklog |
| postpone | efêmero (ID null) | Somente orientação | date, time, originKind, originId |


## Conversa persistente e leitura ampla

`GET /intelligence/assist/history` passa pelo gateway autenticado e devolve `jobs` de planos e `conversations:[{scope,turns:[{jobId,request,message,questions,createdAt,contextUsable}]}]`. Restaura somente a última cadeia por âmbito, até 20 turnos. O texto de pedido de um job legado pode ser `null`; conteúdo já removido pela política anterior de cinco minutos não pode ser recuperado.

`gn_ai_conversation_history(p_owner_id,p_job_ids)` é exclusivamente de serviço: IDs opcionais (máximo oito) retornam turnos do proprietário; sem IDs, recupera os últimos 120 candidatos dentro de 30 dias. O gateway revalida autorização/âmbito antes de usar qualquer turno. O cliente só envia `previousJobIds`; o modelo recebe até 6 KB de turnos completos recentes como dados históricos. Não recebe guard nem referências repetidas. Alterações de versão são sinalizadas e o contexto operacional usa a versão atual. Exclusão comum remove o alvo das referências atuais; exclusão de fonte/registro sensível ou revogação de leitura exige conversa nova. `STALE_CONVERSATION` é erro recuperável explícito, sem reenvio automático pago.

Nova conversa usa `previousJobIds=[]`; seu hash inclui o requestId para não restaurar uma cadeia antiga com o mesmo texto. Retry do mesmo requestId é idempotente. Continuações equivalentes conservam cache por conteúdo/contexto/política. Expiração de cinco minutos limita aplicação e cache da proposta, não o histórico.

`intelligence.contextAccess` vale `selected` por padrão ou `all_app` com autorização persistente. Leitura ampla inclui registros atuais/futuros de todos os sete subsistemas no mesmo âmbito, fontes clínicas somente no pessoal e finanças exatas. Seleção mostra contagens de cobertura/omissões e campos truncados; datas atuais, pendências, prioridade, correspondência nominal e observações recentes precedem ordenação estável. Arquivo/conclusão são históricos, não autorização de ação. Até 24 registros/16 KiB, envelope efetivo 32 KiB e limites de tokens/modelo/orçamento permanecem. A resposta dirigida pode usar até 2.400 caracteres para um panorama; formulário conserva 320.

Leitura profissional manual é separada de automação: `manualEnabled` pode ser verdadeiro com `scope.enabled=false`, mas formulários automáticos/background continuam desligados. `all_app` não dá acesso ao cofre inteiro, arquivos locais, segredos, SQL livre ou operações externas.
