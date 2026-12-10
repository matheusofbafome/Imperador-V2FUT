# Contas a receber

Herdar `../AGENTS.md`. Mesmo contrato de títulos e baixas de Pagar, com direção de entrada.

- Receita esperada não é dinheiro recebido. Baixa exige conta e data efetiva.
- Mostrar total, recebido e restante; vencimento/IA não comprovam recebimento.
- Receita e parcelas podem ter vários `projectIds` do mesmo âmbito; visões de projeto compartilham o ID/valor/baixas. Um recebimento não se multiplica pelo número de vínculos.
- Selecionar conta de recebimento identificada por nome/apelido, banco e moeda, com âmbito/moeda compatíveis.
- Não enviar cobrança ou mensagem externa por mudança de status.
- Exigir categoria de receita do mesmo âmbito; receita fixa mensal informa valor por mês e horizonte finito. Não assumir recebimento após passagem do vencimento.
- Recebimento parcelado informa valor total e quantidade; centavos residuais ficam na última parcela. Compartilha datas ancoradas, IDs e cancelamento de futuras com Pagar.
- Prévia e geração não alteram caixa. Baixar/estornar uma ocorrência preserva as outras.
- Aceite futuro: recebimento parcial/estorno atualizam título, caixa e previsão uma única vez.
