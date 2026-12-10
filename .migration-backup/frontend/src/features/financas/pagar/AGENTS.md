# Contas a pagar

Herdar `../AGENTS.md`. Responsável por títulos, vencimento, baixas parciais, restante, recorrências e parcelas.

- Obrigação não altera caixa; baixa exige conta, data efetiva e valor limitado ao restante.
- Cancelamento não apaga baixas; reversão referencia a operação original.
- Calendário abre o mesmo ID. Atraso é derivado; tarefa concluída não comprova pagamento.
- Permitir vários projetos pessoais/estudos ou vários profissionais no mesmo título via `projectIds[]`, sem cruzar âmbito. Não duplicar valor, prazo, parcela ou baixa por vínculo.
- Parcelas herdam os vínculos da série; editar uma ocorrência conserva as demais. A ação explícita de projetos da série altera apenas vínculos de todas as ocorrências.
- Exigir categoria de despesa do mesmo âmbito. Renomear categoria não muda a identidade do lançamento.
- Avulso cria um título; fixo mensal usa valor por ocorrência e quantidade finita; parcelado divide valor total em centavos, residual na última parcela.
- Dia 31 usa último dia em meses curtos e retorna ao dia âncora no mês seguinte. Mostrar prévia antes de criar.
- Cancelar futuras preserva títulos com baixa ativa e o histórico; regeneração não recria nem sobrescreve ocorrências existentes.
- Aceite futuro: baixa parcial, repetição, conflito e estorno consistentes no caixa.
