# Contas e caixa

Herdar `../AGENTS.md`. Extratos, movimentos, transferências e futura conciliação; cadastro/edição de contas em `../contas/`.

- Saldo inicial é base datada, não receita; saldo deriva dos movimentos válidos.
- Transferência própria tem duas pernas atômicas; mesma moeda/âmbito no núcleo; não é receita/despesa.
- Conferência de extrato é estado separado. Importar não comprova conciliação.
- Arquivar preserva histórico; correção mantém vínculo e evidência.
- Cadastro local pede nome, moeda, saldo inicial exato (positivo, negativo ou zero) e corte até hoje. Baixa/transferência não antecede o corte da conta.
- Extrato filtra conta, mês, categoria, projeto e moeda. Agrupamento por categoria/projeto deriva do título vinculado; transferência não possui categoria de receita/despesa ou projeto de lançamento.
- Saldo atual é da conta, considerando todos os movimentos ativos. Entradas/saídas do período usam data de caixa; não somar moedas nem contabilizar transferências/estornos como renda/gasto.
- Protótipo simula EUR, BRL e USD sem conversão; a mesma moeda deve existir em conta e título.
- Um movimento de título com vários `projectIds` aparece uma vez no consolidado e uma vez em cada filtro aplicável. Totais de projetos sobrepostos não formam rateio nem podem ser somados como partição do caixa.
- Edição de metadados da conta preserva o ID. Moeda, base e corte não mudam depois de qualquer histórico, mesmo estornado.
- Aceite futuro: transferências e estornos conservam consolidado e isolamento entre livros.
