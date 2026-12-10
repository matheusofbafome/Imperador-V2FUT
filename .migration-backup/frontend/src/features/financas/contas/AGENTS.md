# Contas bancárias e carteiras

Herdar `../AGENTS.md`. A aba Contas é responsável pelo cadastro e identificação; movimentos e saldos derivados também aparecem em `../caixa/`.

- Campos: ID, âmbito, banco/instituição, nome, apelido opcional, tipo corrente/poupança/pagamento/dinheiro, moeda, saldo inicial e corte.
- Banco é obrigatório exceto para dinheiro. Não coletar agência, número de conta/cartão, credenciais nem autorização bancária neste núcleo.
- Cadastro e edição são locais na demonstração. Banco A/B/C são exemplos; nenhuma conexão ou sincronização bancária é presumida.
- Preservar ID ao editar banco, nome, apelido e tipo. Depois de qualquer movimento, inclusive estornado, bloquear moeda/saldo inicial/corte.
- Apresentar saldo atual de cada conta na própria moeda. Saldo inicial é base datada; não é receita e não é recontado por projeto.
- Baixas e transferências selecionam contas identificadas por apelido/nome, banco e moeda; mesma moeda e âmbito são obrigatórios.
- “Extrato” abre o espaço próprio da conta na V1, com Extrato/Dados da conta e retorno a Todas as contas. Conta e moeda ficam fixas nesse contexto; seleção é preservada entre subsistemas no mesmo âmbito. Nenhuma navegação ou alteração de vínculo gera movimento.
- Aceite: editar metadados não muda saldo/identidade; conta de outra moeda ou âmbito não recebe baixa incompatível; nenhuma soma implícita de moedas.
