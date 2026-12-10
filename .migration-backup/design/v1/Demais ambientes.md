# Demais ambientes — contrato do Item 4

Atualizado: 2026-12-04. Fonte de estado e sequência: [docs/V1.md](../../docs/V1.md). Mineração da V3 (somente leitura, sem cópia de código) + curadoria minimalista + referências open-source. Contratos de origem: [Sistema financeiro](../sistemas/financeiro/00%20Sistema%20financeiro.md), [Finanças](../modulos/08%20Financas.md), [Rotina](../sistemas/rotina/00%20Sistema%20de%20rotina.md), [Pomodoro Lazer](../sistemas/pomodoro-lazer/00%20Sistema%20de%20Pomodoro%20Lazer.md), [Saúde](../sistemas/saude/00%20Sistema%20de%20saude.md).

Princípios transversais: uma verdade e várias visões (calendário/Central leem os mesmos IDs); Pessoal × Profissional isolados no servidor; paridade total na API do Dot com origem `user|atena|dot`; CAS por registro (nunca pelo livro inteiro), idempotência por `operationId`; fuso vem da política do proprietário (Item 3), nunca fixo; interface só com primitivos do Motor.

## Decisões de Matheus (04/12/2026)

- Moedas: EUR, BRL e USD; moeda escolhida por conta/título com EUR pré-selecionado visível; totais separados, sem conversão no livro.
- Correção: estorno é lançamento contrário imutável com motivo; original nunca muda; transferência com duas pernas ligadas.
- Pomodoro: uma execução ativa por pessoa; o outro âmbito explica o bloqueio sem revelar conteúdo.
- Ordem: Financeiro → Rotina → Pomodoro/Lazer → Saúde.

## Financeiro (referências: Actual Budget, Firefly III)

| Capacidade | Regra curada | Fonte V3 |
|---|---|---|
| Dinheiro | Inteiros em centavos (`Number.isSafeInteger`); texto → centavos por parsing de string (≤2 casas, vírgula ou ponto); somas com verificação de limite | `finance-domain.js` `money`, `sum` |
| Moeda | Código explícito por conta/título (sem padrão silencioso); nunca somar moedas; baixa e transferência exigem a mesma moeda | `validateAccount`, `postMovement` |
| Conta | Nome ≤60, instituição (exceto dinheiro), tipo checking/savings/payment/cash, moeda, saldo inicial datado; nada de número bancário/credencial. Moeda/saldo inicial/corte imutáveis após o 1º movimento ativo | `validateAccount` |
| Saldo | base datada + entradas − saídas ativas; saldo inicial não é receita | `balance` |
| Categoria | Nome ≤60, natureza despesa/receita, única (normalizada) por âmbito+natureza; natureza imutável | `validateCategory` |
| Título | Pagar/receber, descrição ≤140, valor > 0, moeda, vencimento, competência opcional AAAA-MM (nunca inferida), categoria da mesma natureza, `projectIds[]` do mesmo âmbito sem multiplicar valor. Situação derivada: cancelado/liquidado/parcial/atrasado/aberto | `finance-v2.js`, `validateProjectLinks` |
| Baixa | Conta ativa compatível, data efetiva ≤ hoje e ≥ corte, valor ≤ restante; gera movimento na mesma transação; vencimento nunca liquida | `postMovement('settle')` |
| Estorno | Lançamento contrário imutável com motivo ≤300, uma vez por movimento; original preservado (V3 mutava o original — não herdar) | `postMovement('reverse')` |
| Transferência | Duas pernas ligadas e atômicas, mesma moeda/âmbito, fora de receita/despesa/orçamento | `postMovement('transfer')` |
| Séries | Mensal (valor por mês) e parcelado (valor total) em campos distintos; 1–120; âncora no dia original (31/01 → 28/02 → 31/03); resíduo na última parcela; chave série+posição; regerar não duplica nem sobrescreve; cancelar futuras preserva ocorrências com baixa | `seriesRecord`, `splitInstallments`, `cancelSeries` |
| Orçamento | Categoria+mês+moeda+âmbito; ausente ≠ zero; realizado = baixas pela data efetiva; comprometido = restante dos títulos que vencem no mês; projeção e margem | `budgetReport` |
| Revisão | Determinística, sem IA: vencidos, sem conta compatível, categoria sem orçamento, acima do limite; abre o registro, não grava | `reviewFinance` |
| Calendário | Títulos ativos pelo vencimento, sem hora, mesmo ID; concluído quando restante = 0 | `modules.js` |

Fatia posterior: conciliação CSV, cenários/sensibilidade e competência como relatório próprio.

**Estado (04/12/2026, modo rápido): Financeiro implementado localmente.** Schema 16 (`016_finance.sql`: contas, categorias, séries, títulos, movimentos imutáveis, orçamentos); domínio `packages/domain/src/finance.ts`; executor `apps/api/src/finance.ts`; 27 operações do Dot em `/api/v1/finance/*` (OpenAPI 1.7.0, 220 operações, partição `finance` na cobertura HTTP); telas em `/financeiro` (Visão geral, Pagar e receber, Contas com extrato e transferência, Categorias, Orçamento) só com primitivos do Motor; vencimentos no Calendário unificado como `finance_due`. Validação: `npm run check`; `tests/finance.test.ts` 7/7; `tests/finance-http.test.ts` 1/1; afetados 48/48; percurso no Chrome headless com dados fictícios sem erro de console/HTTP. Limites: leituras listam até 1000 linhas por consulta; conciliação, cenários, competência como relatório e edição de vínculos da série inteira ficam para fatia posterior; bateria pesada na auditoria final.

## Rotina (referências: Super Productivity; RFC 5545 como vocabulário)

Regra (hábito ou sequência de 1–12 passos), duração explícita 1–240 min (sem padrão silencioso), horário opcional sem atravessar a meia-noite. Repetição: dias da semana ou padrões semanal/mensal com intervalo 1–12, início, fim opcional e até 60 datas excluídas; dia do mês inexistente fica de fora (subconjunto mapeável para RRULE). Ocorrência identificada por regra + dia de origem; adiar muda só a data efetiva. Estados pendente/feito/pulado distintos; "feito" exige todos os passos; pendência antiga não volta para Hoje; sem streak, pontuação ou dívida. Quantidade opcional por hábito (unidade, meta; `null` ≠ 0; meta não conclui). Pausar/arquivar retira o futuro pendente e preserva o histórico. Descanso não gera ocorrências. Projeção (não materialização em massa) entra na capacidade do Item 3 e no guard de conflitos. Inspiração opcional e ocultável, sem inferência espiritual.

**Estado (04/12/2026, modo rápido): Rotina implementada localmente.** Schema 17 (`017_routine.sql`: `routines` + `routine_occurrences` únicas por regra e dia original); domínio `packages/domain/src/routine.ts` (recorrência semanal/mensal com intervalo, fim e datas excluídas; projeção sem materializar; revisão de 7 dias só com contagens); executor `apps/api/src/routine.ts`; 13 operações do Dot em `/api/v1/routines/*` (OpenAPI 1.8.0). Estados prevista, feita, adiada e pulada; adiar só a ocorrência (até 60 dias, nunca para descanso sem exceção manual); desfazer volta à projeção. Entra direto na capacidade da Central (`dayOccupations.routines`) e no Calendário como `routine`, com a identidade (regra, dia original). Telas `/rotina` (Hoje, Regras, Revisão). Validação: check; `routine.test.ts` 5/5; `routine-http.test.ts` 1/1; percurso no Chrome sem erros. Limites: só âmbito pessoal; descanso não projeta (como os programas de estudo); inspiração opcional e o guard de conflito de horário com tarefas ficam para fatia posterior.

## Pomodoro/Lazer (referência: Super Productivity)

Fases foco/pausa curta/pausa longa/interrupção/lazer em segmentos medidos; padrão 25/5/15 a cada 4 ciclos, editável, ou contagem livre. Uma execução ativa por proprietário; foco referencia tarefa ou estudo existente; lazer sem vínculo. Fim de intervalo aguarda decisão — nada inicia ou conclui sozinho. Tempo com app fechado nunca conta; lacuna incerta pausa e pede confirmação limitada à lacuna, com nota. Finalizar grava uma sessão; foco de estudo aponta para a sessão de estudo existente (sem segundo lançamento de horas). Retificações em cadeia, original imutável. Relatório pela data civil de início, separando medido/declarado/retificado, pausas, lazer e "fora da medição". Lazer reservado (série finita ≤120 em 365 dias) ≠ lazer vivido; sem cota de lazer.

**Estado (04/12/2026, modo rápido): Pomodoro/Lazer implementado localmente.** Schema 18 (`018_focus.sql`, índice único parcial: uma execução ativa por pessoa entre âmbitos); domínio `packages/domain/src/focus.ts`; executor `apps/api/src/focus.ts`; 9 operações em `/api/v1/focus/*` (OpenAPI 1.9.0). Segmentos foco, pausa curta/longa, interrupção, lazer e fora da medição, medidos pelo relógio do servidor; sinal a cada minuto; mais de 3 min sem sinal trava a execução até confirmar quanto conta (≤ lacuna, com justificativa); o restante vira fora da medição. Início é recusado com sessão de Estudos ativa e vice-versa; o outro âmbito vê só que há algo rodando. Relatório pela data civil de início; descartadas não contam. Telas `/foco` (Agora, Relatório). Validação: check; `focus.test.ts` 2/2; `focus-http.test.ts` 1/1; percurso no Chrome sem erros. Limites: concluir a tarefa continua na própria tarefa; ciclos automáticos 25/5/15, retificações em cadeia e lazer reservado ficam para fatia posterior.

## Saúde (séries temporais com lacunas explícitas)

Somente Pessoal. Registro com humor (5 rótulos), energia 1–5, sono 0–24 h em passos de 0,25, nota ≤1000 e fatores presente/ausente/desconhecido; ao menos um campo; vazio = `null`, nunca 0. Vários registros por dia; editar preserva ID e instante. Resumo diário usa o último valor de cada campo; dias sem registro ficam vazios; média de sono conta no máximo um valor por dia com denominador explícito. Comparação de fatores apenas descritiva. Sem peso, medicação, sintomas, diagnóstico, recomendação, IA ou envio externo; exportação local exclui notas por padrão; fora de logs e de prompts (LGPD: dado sensível).

**Estado (04/12/2026, modo rápido): Saúde implementada localmente.** Schema 19 (`019_health.sql`); domínio `packages/domain/src/health.ts`; executor `apps/api/src/health.ts`; 6 operações em `/api/v1/health/*` (OpenAPI 1.10.0). Registros voluntários (sono em múltiplos de 15 min, energia 1–5, humor com 5 rótulos, treino, nota); série diária com o último valor por campo e `null` para a ausência, junto com as ocorrências feitas/previstas da Rotina. Telas `/saude` (Séries com quatro ImperadorChart e tabela equivalente, Registrar, Registros); um dia isolado entre lacunas aparece como ponto (ajuste do Motor). Sem diagnóstico, pontuação nem IA. Validação: check; `health.test.ts` 3/3; `health-http.test.ts` 1/1; percurso no Chrome sem erros. Limites: fatores presente/ausente/desconhecido e comparação descritiva ficam para fatia posterior.

## Não herdar da V3

Fuso `Europe/Paris` fixo e "hoje" calculado só na abertura; EUR implícito; float em valores; estorno que muta o original; transferência em linha única; CAS sobre o livro inteiro; domínios duplicados front/back e formulários paralelos sem versão (`living.js`); `minutes ?? 10`; mesmo campo com dois significados na série; limites divergentes entre camadas.
