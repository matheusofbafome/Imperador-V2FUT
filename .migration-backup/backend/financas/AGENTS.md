# Domínio financeiro

Herdar `../AGENTS.md` e a definição central. Fonte funcional: `design/modulos/08 Financas.md` na raiz.

- Título, baixa, movimento, conta e transferência são entidades distintas com proprietário, âmbito, moeda e versão.
- Vínculos financeiros usam `projectIds[]` único/ordenado. `project` é alias temporário do primeiro; só inferir legado se o array estiver ausente. Validar todos os projetos/proprietários/âmbitos antes de gravar; nenhum vínculo clona título ou caixa.
- Série gera cópia independente dos vínculos em cada ocorrência. Edição individual preserva as outras; atualização explícita da série altera vínculos de todas, sem tocar valores/baixas/cancelamentos. Consolidar por ID financeiro, não por linha de vínculo.
- Baixa e movimento são atômicos; idempotência protege repetição; controle transacional impede concorrência exceder o restante.
- Estorno único referencia a operação original, recompõe saldos e preserva evidência.
- Transferências têm duas pernas atômicas; não são receita/despesa. Impedir relações entre âmbitos/proprietários.
- Cálculo monetário exato, sem IA. Datas de caixa, vencimento e competência distintas.
- Recorrência cria previsão; importação exige identidade e evidência, não correspondência numérica isolada.
- Categoria tem ID, proprietário/âmbito, natureza e nome normalizado único no mesmo grupo. Natureza de categoria em uso é imutável; renomear conserva referências.
- Série mensal usa valor por ocorrência e quantidade/horizonte finito; parcelamento usa valor total. Divisão inteira distribui base e residual na última parcela, conservando a soma exata.
- Calendário mensal ancora no dia inicial e limita ao último dia do mês quando necessário. Jan31 → Fev28/29 → Mar31, sem desvio cumulativo.
- Unicidade de ocorrência = série + posição; repetição da geração preserva edições, baixas e cancelamentos. Mesmo identificador com parâmetros distintos falha sem gravação parcial.
- Cancelamento a partir de data preserva ocorrências com baixas ativas e histórico; não apagar parcelas nem regenerar as canceladas. Estorno de uma baixa nunca modifica outras parcelas.
- Totais realizados por data efetiva, conta/categoria e moeda; ignorar transferências e operações estornadas em receitas/despesas. Saldo inicial é base datada, não renda.
- Conta tem banco, nome/apelido, tipo e moeda, sem números/credenciais bancárias neste núcleo. Mesmo ID ao editar metadados; moeda/saldo inicial/corte ficam imutáveis após qualquer movimento, inclusive estornado. Impedir troca de âmbito.
- Definir corte e fonte operacional antes de migrar dados reais.
- Testar invariantes, autorização, concorrência, repetição e recuperação. O gateway V1 em `../supabase/functions/` valida intenções financeiras no servidor e a migração revalida o commit transacional; teste local não comprova implantação cloud.
