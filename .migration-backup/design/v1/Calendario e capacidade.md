# Calendário, capacidade e Central — contrato do Item 3

Atualizado: 2026-12-04. Fonte de estado e sequência: [docs/V1.md](../../docs/V1.md). Este arquivo registra mineração, curadoria e regras do ambiente antes do código.

## Mineração da V3 (fontes)

| Capacidade | Fonte anterior (referência, sem cópia de código) |
|---|---|
| Política de descanso/capacidade, validação e cálculo por união de intervalos | `contratos/scheduling.mjs` (`capacityForDay`, `workloads`, `restDayError`); testes `backend/inteligencia/scheduling.test.mjs`, `backend/supabase/tests/scheduling-policy.test.mjs` |
| Projeção do calendário com chave estável e deduplicação tarefa × bloco | `frontend/src/runtime/modules.js` (`allCalendarEvents`), `experience.js`; teste `frontend/tests/v4-calendar.test.ts` |
| Datas da tarefa: prazo × meta × planejado × feito | `backend/supabase/functions/_shared/domains/planning.js` (`classifyTaskDates`) |
| Central “Como será seu dia?” e ordem de apresentação | `frontend/src/runtime/planning.js`, `design/fluxos/Acompanhamentos e plano do dia.md`, `contratos/daily-summary.mjs` |
| Ordem determinística de próximas ações | `frontend/src/runtime/daily.js` (`openStart`), `frontend/src/runtime/tasks/system.js` |
| Replanejamento com prévia, journal antes/depois e Desfazer protegido | `frontend/src/runtime/daily.js`, `planning.js` (`applyPlan`/`undoPlan`); testes `v4-day-plan-confirmation.test.ts`, `v3-planning-revalidation.test.ts` |
| Reservas de programa projetadas, sem histórico fabricado | `contratos/context.mjs`; testes `v3-reservations.test.ts`, `v3-rest-generators.test.ts` |

Inconsistências da V3 **não** herdadas: limite diário digitado à parte (180/90 min) e duração desconhecida contada como 0 no Encerrar dia; Europe/Madrid e sábado/domingo fixos no código (presentes hoje na V1 em `followups.ts`, `TaskCalendar.tsx`).

## Decisões de Matheus (04/12/2026)

1. **Capacidade só depois de confirmada.** Sem política salva: descanso sábado/domingo continua, mas a Central mostra “capacidade não configurada” e não calcula tempo livre. A referência (10h–23h, 120 min de trabalho em 12h–22h, Europe/Madrid, sábado/domingo) vem pré-preenchida para confirmação em um passo.
2. **Reserva de trabalho no âmbito pessoal.** No profissional a reserva é 0; o mesmo tempo não é contado duas vezes.
3. **Prioridades determinísticas** enquanto não há Atena generativa: foco escolhido → prazo externo vencido ou de hoje → planejada para hoje → precisa replanejar → prioridade → prazo → id. Exclui bloqueadas e aguardando. Em descanso: nenhuma próxima ação; prazos permanecem visíveis.
4. **Exceção de descanso por data, só manual.** Libera uma data com motivo, apenas para programação manual; geradores, Dot-automação e Atena nunca a usam. A exceção por tarefa existente (`restDayException`) continua aceita por compatibilidade.

Decisões derivadas de `docs/V1.md` (sem nova consulta): sobrecarga gera **aviso discreto e replanejamento explícito**, não recusa; tempo desconhecido permanece desconhecido; ausência de registro não é falta; Financeiro/Rotina entram depois como fontes plugáveis da mesma projeção; `dueKind: unspecified` é tratado como meta (não confirmado) na prioridade.

## Regras do domínio

**Política** (`SchedulingPolicy`): fuso IANA válido; `restDays` ⊂ 0–6 com ao menos um dia útil; janela de planejamento e de trabalho sem atravessar meia-noite, trabalho contido no planejamento; minutos 0–1440; pausa `null` = desconhecida; até 60 exceções datadas com motivo ≤ 300 caracteres, sem datas repetidas.

**Capacidade do dia** (estados `unconfigured | rest | ok | overloaded`):
- Ocupações com horário entram por **união de intervalos** recortada à janela; sobreposição conta uma vez.
- Tarefa vinculada a bloco de estudo conta uma vez (maior entre estimativa da tarefa e duração do bloco).
- Itens sem horário com duração conhecida somam à parte; duração desconhecida é contada como **desconhecida** e sinalizada, nunca preenchida.
- Reserva de trabalho flutua dentro da janela de trabalho; no profissional é 0.
- `restante = livre − trabalho − sem horário − pausa`. Motivos: `WORK_WINDOW_CAPACITY` (trabalho não cabe no livre da janela de trabalho), `TOTAL_CAPACITY` (restante < 0); incompletude: `UNKNOWN_DURATION`, `UNKNOWN_BREAK`.
- Reserva projetada de programa entra somente para hoje em diante, em dia não descanso, se a ocorrência ainda não foi materializada.

**Calendário unificado** (somente leitura, sem cópias editáveis): item com chave `(sourceType, sourceId, occurrenceKey)`; tipos `deadline` (prazo da tarefa), `execution` (dia/horário planejado), `study_block`, `study_reservation` (programa projetado). Edição delega ao comando da origem. Recorte máximo de 62 dias. Execução planejada é suprimida quando um bloco de estudo vinculado tem mesmo dia, horário e duração.

**Central**: situação do dia (capacidade com motivos) → até 3 prioridades com motivo → próxima ação elegível → atenção (prazos externos vencidos/de hoje, replanejar, duração desconhecida). Sem formulário obrigatório.

## Estado das fatias (04/12/2026, modo rápido)

1. Schema 15 (`015_day_plan.sql`) — aplicado em bancos de teste e no banco fictício do protótipo; banco principal intocado (schema 11).
2. API/OpenAPI do Dot — 8 operações (`/api/v1/day/overview`, `/calendar`, `/scheduling-policy`, `/day-plan/*`), OpenAPI 1.6.0, cobertura HTTP com dono único.
3. Telas — Central na Início ("Como será seu dia?"), `/calendario` (semana/mês), `/configuracoes/descanso-e-capacidade`; só primitivos do Motor de Interface (guard do `check` aprovado).
4. Lacuna C01 — fechada em `learning-guard.ts`: tarefa com horário × reserva projetada de programa ainda não materializada (a partir de hoje, programa ativo, projeto vivo, dentro da meta). Teste em `tests/learning-integrations.test.ts`.
5. Replanejamento — `/replanejar`: seleção do que ficou para trás, prévia obrigatória (antes/depois, folga), aplicação por impressão digital e Desfazer protegido por versão. `dayPlan.*` também passa pelo guard de estudo.

Limitações conhecidas: blocos de estudo ainda recusam fim de semana sem exceção e programas aceitam só dias 1–5 (não seguem a política configurável); como os demais ramos do guard, um conflito antigo já gravado bloqueia novas gravações de tarefa até ser resolvido; `favicon.ico` ausente no protótipo.

## Fora do recorte desta entrega

`day_context` (declaração do dia); avisos com app fechado; Financeiro/Rotina na projeção; relato parcial/não realizado dentro do replanejamento.

## Cadência

Modo rápido: `npm run check` + testes unitários do módulo. Bateria pesada única ao final de todos os subsistemas ([docs/V1.md](../../docs/V1.md)).
