# Fila, orçamento e revisão da IA

Implementação local do backend; os arquivos não comprovam ativação na nuvem nem chamada OpenAI. A configuração administrativa nasce desabilitada e sem modelo/preços. O worker exige chave no segredo do backend, configuração válida e política do usuário. O modelo usado nos testes é apenas um identificador sintético de contrato; não representa seleção de produção ou tabela de preços atual.

## Fontes e limites

- Migrações aditivas: `../supabase/migrations/20261124185601_central_ai_queue_budget.sql` e `../supabase/migrations/20261124191406_ai_scheduler.sql`, geradas pela CLI. Não substituem migrações já aplicadas.
- Contexto/ações: `../supabase/functions/_shared/intelligence/context-actions.mjs`; worker: `../supabase/functions/_shared/intelligence/worker.mjs`; adaptador canônico: `openai-adapter.mjs`; gateway: `../supabase/functions/_shared/intelligence/http.mjs`.
- Tabelas `gn_private.ai_*` com RLS e sem políticas de acesso do cliente. RPCs públicas `gn_ai_*` são executáveis somente por `service_role`; o gateway deriva o proprietário da sessão/allowlist. Configuração e Cron exigem administrador, sem grant de execução ao serviço.
- A chave administrativa não chega ao navegador. O papel de serviço é confiável e privilegiado: RLS não torna seguro código arbitrário executado com essa chave.

## Política e contexto

Uma entidade canônica `runtime_preferences:pessoal`, âmbito pessoal, contém `intelligence.enabled` e as duas políticas `scopes.pessoal/profissional`. Cada política tem `enabled`, `mode: preview|create|plan`, `maxActionsPerDay: 1..20`, `allowedSourceIds: []` e `allowFinanceContext: false`. A configuração administrativa é uma barreira adicional, não substitui a política salva.

Eventos relevantes **persistidos** são agrupados por proprietário/âmbito: espera de 60 segundos, limitada a cinco minutos desde o primeiro evento. Existe também revisão diária lógica pelo fuso salvo. O hash inclui estado semântico, dia local, política e modelo; o mesmo contexto reutiliza o job. Digitação, navegação, notificações e campos de apresentação não são gatilhos de IA. A aplicação da própria IA suprime o evento da transação para evitar realimentação imediata.

Saúde/humor não entram no contexto do modelo. Fontes selecionadas e finanças exigem consentimento explícito. `day_context` precisa trazer a data local atual; texto legado sem data não é tratado como contexto de hoje. O snapshot completo usado para validar referências e preservar todos os links pertence somente ao serviço: **apenas `buildContext(...).input` segue para o adaptador**, nunca snapshot, guard ou journal.

## Contrato RPC

| Função | Entrada principal e efeito |
|---|---|
| `gn_ai_tick()` | Materializa eventos/revisão diária; retorna `disabled`, `no_owner` ou `ready`, com contagem. |
| `gn_ai_claim(runId)` | Obtém um job com lease de 150 s; retorna `job {id,ownerId,scope,contextHash,sourceRefs,triggerType}`, política e configuração versionada. |
| `gn_ai_context(jobId,runId)` | Contexto reduzido por consentimento; não é o estado completo para `prepareCommand`. |
| `gn_ai_validation_snapshot(ownerId,jobId)` | Estado operacional completo privado, revisão, proprietário, `serverTime` e `actionsUsedToday`. Helper recorta o contexto enviado ao modelo. |
| `gn_ai_reserve(jobId,runId,requestId,inputTokens,maxCostMicrousd)` | Reserva inteira, idempotente por requestId e payload; serializa a admissão no orçamento comum aos dois âmbitos. |
| `gn_ai_begin_dispatch(reservationId,runId)` | Autoriza exatamente uma tentativa HTTP. Repetir não autoriza outro envio. |
| `gn_ai_settle(reservationId,outcome,usage?,actualCostMicrousd?,providerResponseId?)` | Concilia `completed/failed`, mantém `uncertain`, ou libera `not_sent` somente antes de dispatch. |
| `gn_ai_finish(jobId,runId,status,result)` | Persiste `proposed/noop/failed`; resultado privado limitado a 64 KiB. |
| `gn_ai_commit(jobId,ownerId,operationId,requestHash,baseRevision,changes,links,journal?,reviewed)` | Valida política, limites, estado e campos; grava `gn_commit`, journal e status na mesma transação. |
| `gn_ai_undo(jobId,ownerId,operationId,requestHash,baseRevision,changes,links)` | Reverte somente o lote intacto, preservando edições/referências posteriores; funciona mesmo com IA desabilitada. |
| `gn_ai_status(ownerId)` | Configuração, orçamento do mês e até 20 jobs sanitizados, sem contexto completo. Inclui sugestão de prioridade sem mudar a prioridade humana. |
| `gn_ai_detail(ownerId,jobId)` | Resultado/journal privados e recibo `batch {operationId,requestHash,undoOperationId,undoHash,status,appliedRevision}` para replay seguro. |
| `gn_ai_review_request(ownerId,scope,requestId)` | Avaliação manual limitada e sempre em prévia; requestId tem replay. Reutiliza avaliação pendente/incerta ou iniciada há menos de 60 s. Nova solicitação explícita posterior pode avaliar novamente para recuperar disponibilidade. |
| `gn_automation_availability(ownerId)` | Diagnóstico observado da ATENA; somente serviço após autenticação. Não chama modelo. |
| `gn_ai_record_inference(reservationId,confirmed,code)` | Registra uma observação idempotente depois do consumo conciliado; confirmação exige resposta completa, uso conhecido e ausência de revisão financeira pendente. |
| `gn_ai_dismiss(ownerId,jobId)` | Dispensa proposta elegível; não cancela cobrança/resultado incerto. |
| `gn_ai_prune()` | Remove conteúdo finalizado antigo e journals vencidos; preserva reservas/custos incertos. |

Os argumentos SQL têm prefixo `p_`, conforme as migrações. `changes` e `links` de commit/undo são a saída de `prepareCommand`, não comandos brutos do navegador. O journal derivado pelo SQL usa `{kind,id,before,after,afterVersion}`; `beforeVersion` do helper é informativo. A seleção aplicada tem operationId/hash estáveis: replay é tratado antes de reconstruir um comando contra revisão posterior.

Estados de job: `pending`, `claimed`, `processing`, `validating`, `proposed`, `applied`, `undone`, `noop`, `budget_blocked`, `uncertain`, `failed`, `cancelled`. Retentativas limitadas servem apenas para trabalho comprovadamente não enviado. Lease expirado após dispatch mantém reserva incerta; resposta liquidada sem resultado persistido vira falha, nunca nova chamada ao modelo.

## Disponibilidade e novas automações

A migração aditiva `20261125125824_automation_availability_gate.sql` aplica a decisão de suspender novas automações quando a ATENA estiver indisponível. Configuração, chave e preços válidos são necessários, mas não comprovam saúde. A disponibilidade usa a última inferência confirmada com custo conciliado na configuração atual; falha posterior, observação ausente ou consumo incerto fecham o gate. O diagnóstico descreve uma observação, não promete disponibilidade contínua. Não existe heartbeat pago nem expiração temporal artificial da inferência; a leitura autenticada renova o diagnóstico por 180 segundos sem chamar o modelo.

O orçamento também precisa comportar a reserva máxima da configuração: todos os tokens de entrada ao maior preço aplicável e todos os tokens de saída. Gasto e reservas correntes entram nessa conta; limite de admissão continua US$ 13,50, dentro do teto de US$ 15. Uma reserva já existente nunca é refeita para provar saúde. Configuração desativada, preços expirados, falta de saldo ou reserva incerta impedem inclusive nova avaliação manual.

`gn_ai_tick` mantém eventos/dias pendentes enquanto bloqueado. `claim`, reserva, autorização de envio e commit automático revalidam a condição. `gn_scheduler` exige chave no backend, verifica disponibilidade por âmbito e revalida no commit. Lotes automáticos do navegador usam `Command.automation=true` e `gn_commit_automatic`; os manuais continuam em `gn_commit`. Recibos confirmados são recuperados antes do gate. Aplicação de proposta explicitamente revisada e desfazer continuam submetidos às proteções existentes, sem exigir nova inferência.

Uma avaliação manual explícita recebe `manual_request_id`, usa as mesmas reservas e limites, mas não aplica ações automaticamente mesmo com política `plan`. Isso permite confirmar/recuperar a disponibilidade sem habilitar Cron nem delegar uma permissão maior. Sucesso reconciliado anterior à migração pode fornecer a observação inicial quando seu resultado privado foi validado e persistido; a migração não chama o provedor, apaga custos, liga configurações ou altera Cron.

A migração `20261125131551_atena_assistance_reviewed.sql` acrescenta os propósitos `form_assist` e `guided_plan`, com worker síncrono no gateway autenticado. Eles usam exatamente as mesmas reservas, conciliação e observação de saúde. O worker diário ignora esses jobs e não inicia nova inferência enquanto uma assistência estiver ativa. Lease vencida de envio já autorizado é tratada como indisponibilidade incerta mesmo antes da próxima reconciliação do Cron.

A correção aditiva `20261125134337_atena_assistance_pending_replay.sql` preserva a migração já aplicada e faz um replay de assistência ainda `claimed` retornar `pending`. Somente o primeiro claim autoriza continuar o processamento; a repetição não assume outra lease nem inicia outra inferência.

Assistência usa intervalo de dez segundos por proprietário e proteção de sessenta inferências efetivamente enviadas por hora, compartilhada entre âmbitos e propósitos. Não existe cota vitalícia de formulário nem cota diária de análises. Cache/replay e falhas anteriores ao envio não consomem outro slot; respostas de frequência informam o motivo e o tempo para nova tentativa. A migração aditiva `20261125151100_atena_assistance_recoverable_limits.sql` conserva as reservas e os custos existentes. O pedido explícito revisado pode criar até oito registros, independentemente da quota de iniciativa automática; o lote recebe journal e recibo, sem debitar ações autônomas. Mudanças humanas posteriores ou novos vínculos impedem desfazer. Histórico e reversão são autenticados e funcionam depois do TTL do cache, com retenção de trinta dias. Contrato detalhado em [Assistência](../supabase/functions/_shared/intelligence/assistance/README.md).

A continuação após salvar usa `committedEntity:{kind,id,version}` e o recibo confirmado da operação, inclusive para formulários temporários como checklist, relações, documento ou baixa financeira. A migração `20261125153736_atena_assistance_committed_entity.sql` verifica proprietário, âmbito, entidade não apagada, versão atual, presença exata no recibo e revisão não futura. O descriptor deve coincidir na admissão e no guard persistido. `continuationOptions` conserva no máximo oito pares tipados de intenção/alvo, sem texto de rascunho; cada alvo exige versão corrente e tipo compatível. Isso prova identidade e gravação, sem autorizar conteúdo histórico adicional ou executar o próximo passo.

## Orçamento exato

Ledger mensal UTC em microUSD inteiros: US$ 1 = 1.000.000 microUSD. Novas reservas exigem `gasto + reservado + nova reserva <= 13.500.000`; custo incerto permanece dentro de reservado. Os dois âmbitos compartilham esse limite. O teto de US$ 15 contém margem de US$ 1,50, sem promessa de controlar outros aplicativos da conta OpenAI.

A migração aditiva `20261125121652_ai_monthly_budget_fifteen.sql` substitui o teto anterior sem alterar as migrações já aplicadas. Mantém gastos, reservas, preços, limites por execução, chaves e estado de ativação. Reabre somente trabalhos barrados por orçamento sem reserva ativa; o claim revalida contexto/política antes de executar. O estado cloud continua descrito em `../../docs/PRIMEIRA_VERSAO.md`.

O administrador usa `gn_private.configure_ai(settings, enabled=false)`. Campos obrigatórios: `model`, `prices`, `pricingSource`, `pricingVerifiedAt`, `pricingExpiresAt`, `maxInputTokens`, `maxOutputTokens`, `maxActionsPerRun` (1..5), `maxAttempts` (1..3), `maxRequestBytes`, `maxResponseBytes`, `timeoutMs`. `provider`, quando presente, só aceita `openai`; `reasoningEffort` é opcional. Preços SQL são **números JSON**, em USD por milhão de tokens, com `input/output/cachedInput` e as tarifas de cache write exigidas pelo modelo. O adaptador aplica limites adicionais e exige a página oficial de preços; configuração incompatível falha antes do HTTP.

A reserva usa o maior preço de entrada/cache/write e o limite inteiro de saída. A conciliação exige breakdown conhecido de entrada, saída, cache e totais; `reasoningTokens` pode ser nulo porque está contido na saída. SQL recalcula o mínimo cobrável com os preços registrados. Usage incompleto ou custo subdeclarado não libera reserva. Uma reserva ainda não enviada que atravessa o mês UTC é liberada antes do dispatch e exige novo ID no mês atual. Uma resposta tardia concilia no mês UTC original da tentativa; replay não soma novamente e preserva a indicação de revisão obrigatória. Custo real superior à reserva é registrado integralmente e desabilita admissões, sem ocultar o excesso.

Timeout, erro HTTP, resposta sem usage ou confirmação de envio perdida são incertos. Não liberar custo por passagem do tempo, dispensar proposta ou ausência de resposta. A conciliação exige evidência posterior do provedor; não existe retry automático do modelo. O worker pode repetir apenas um commit idempotente cujo resultado de rede foi perdido.

## Aplicar, desfazer e retenção

Prévia não cria tarefas nem reorganiza agenda automaticamente. Avisos consultivos `publish_insight` podem ser publicados em Prévia, com referências validadas, deduplicação e cota independente de oito por dia/âmbito; a cota de mutações não bloqueia novas análises. Lotes mistos com operações pendentes de revisão permanecem inteiros em prévia. Criar gera tarefas internas sem prazo/horário; planejar permite somente execução flexível autorizada. Revisão humana pode aplicar uma prévia, mas continua sujeita a limites diários/por execução, isolamento, versões, agenda e campos protegidos. Nunca muda prioridade humana, prazo rígido, finanças, tarefa concluída ou compromisso fixo.

O histórico conserva motivos curtos, referências e antes/depois necessários à revisão. Não há raciocínio interno. Propostas e journals expiram em 30 dias; desfazer exige conteúdo e versão intactos, além de ausência de novas referências. Metadados de custo/deduplicação permanecem. Jobs com reserva pendente ou incerta não perdem seu conteúdo pela poda.

`configure_ai_scheduler(url)` cria/atualiza o Cron **pausado**, nome `gn-intelligence`, intervalo de 15 minutos. Reutiliza o token dedicado já existente no Vault e `gn_scheduler_auth`; não retorna nem embute o segredo no texto da migração. O comando roda `gn_ai_prune()` antes do HTTP e limpa seu histórico Cron acima de 30 dias. Enquanto o Cron estiver pausado, a limpeza só ocorre se o administrador invocar a RPC; não há garantia de limpeza automática nessa condição. Habilitar o Cron e habilitar chamadas no `configure_ai` são ações separadas.

Esse é o padrão de criação da função administrativa. A frequência operacional vigente foi alterada no mesmo job para um minuto; regras determinísticas usam cinco minutos. Estado observado e evidências em [Primeira versão](../../docs/PRIMEIRA_VERSAO.md). Reconfigurar exige reaplicar conscientemente a frequência pretendida, sem criar jobs duplicados.

O header dedicado transita pela fila `pg_net` no servidor; acesso administrativo ao banco continua privilegiado. O plano gratuito pode pausar por inatividade e não fornece garantia de execução contínua. Referências: [agendar funções com Cron/pg_net/Vault](https://supabase.com/docs/guides/functions/schedule-functions), [limites de funções](https://supabase.com/docs/guides/functions/limits), [produção e pausa no Free](https://supabase.com/docs/guides/deployment/going-into-prod).

## Verificação local

Verificação cloud em 25/11/2026, após onze migrações: as sete RPCs de assistência usam `SECURITY INVOKER`, `search_path` vazio e execução exclusiva do serviço. O teste `../supabase/tests/assistance_negative.sql`, em transação `READ ONLY` com rollback, confirmou 21 recusas de RPC entre `anon`, `authenticated` e serviço com proprietário sintético não autorizado; esse proprietário não viu entidades nem acessou bootstrap ou tabelas privadas de IA. HTTP anônimo retornou 401 em bootstrap, histórico e resultado de assistência. Os guards de commit automático e core, além da correção de replay `pending`, foram confirmados; o esquema cloud coincidiu com o ensaio local de recuperação. Isso não substitui avaliação funcional autenticada nem demonstra autenticação real de uma segunda conta.

`node --test private/ai-queue-budget.test.mjs private/ai-budget-limit.test.mjs` executa PostgreSQL real em PGlite, com fixtures sintéticas e rollback. Cobre permissões, reserva concorrente submetida ao mesmo banco, fronteiras de US$ 13,50 e US$ 15, preservação de custos/configuração na atualização, deduplicação, lease, uso incerto, conciliação, CAS/journal/desfazer, retenção e integração SQL + helper + worker com provedor mock. Não equivale a ensaio de carga multi-processo no serviço hospedado. `../supabase/tests/ai_negative.sql` é um teste administrativo com rollback para permissões/default deny e ausência de proprietário; não faz chamada externa nem configura modelo de produção.
