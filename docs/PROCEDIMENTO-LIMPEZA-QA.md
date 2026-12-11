# Procedimento oficial de limpeza dos registros QA (execução separada, após aceite)

Princípios: só comandos oficiais da API (nenhum DELETE direto), com `expectedVersion`; arquivar/cancelar preserva histórico; nada de baixa fictícia; nenhuma migração.

## 1. Verificação de identidade (antes de qualquer ação)
1. Liste cada candidato por `GET` do próprio módulo e registre id, título e versão.
2. Confirme que o id é de fixture QA: título com prefixo QA combinado e criação na janela das sessões de teste. Em caso de dúvida, não toque.
3. Confirme que não há vínculo real (projeto com tarefas reais, obrigação com baixa).

## 2. Ações por tipo (ordem sugerida)
| Registro | Comando | Observação |
|---|---|---|
| Obrigação QA (R$ 12,34) | `financeObligation.cancel` com motivo | Sem baixa; com baixa, estornar antes. Não é dívida real. |
| Conta / categoria QA | `financeAccount.archive` / `financeCategory.archive` | Após cancelar as obrigações vinculadas. Restaurável. |
| Cartão de revisão QA | `studyReview.archive` | Histórico de revisões permanece. |
| Matéria / aula QA | `subject.archive` / arquivar aula | Restaurável. |
| Tarefa e projeto QA | arquivar pelos comandos existentes | Projeto por último. |
| Regra de automação pausada | **sem comando** | Manter pausada (ver lacuna). |

## 3. Verificação de efeitos
Releia cada módulo: registro fora das listas ativas, presente em "arquivadas", versão incrementada, evento de histórico gravado, totais financeiros inalterados, nenhum registro real afetado.

## 4. Lacuna
`automation` só tem `save`, `setEnabled` e `run`. Menor solução: comando `automation.archive` com `expectedVersion`, coluna/estado arquivado e evento de histórico (muda contrato e schema; fora desta rodada).
