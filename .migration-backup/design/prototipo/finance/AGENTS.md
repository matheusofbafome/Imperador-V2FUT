# Subsistema Financeiro — protótipo

Herdar `../AGENTS.md`, `../../AGENTS.md` e a raiz. Fonte operacional local: `state.finance`; não criar livros paralelos por módulo ou projeto.

- `system.js` organiza os oito módulos, visão geral, orçamento e revisão determinística; `styles.css` preserva Luna/XP e leitura no celular.
- `../finance-v2.js` conserva os editores de lançamentos, contas, categorias, séries, baixas e transferências. `../finance-domain.js` concentra dinheiro exato, escopo, operações e orçamento.
- Orçamento usa categoria + mês + moeda + âmbito. Realizado usa data efetiva; comprometido considera apenas restante de títulos ativos pelo vencimento. Transferências e movimentos estornados não são receitas/despesas.
- Prévia não altera livro. Registrar baixa é informar fato fictício; nenhuma integração ou pagamento real. Diagnósticos nunca registram baixa, transferência ou conciliação.
- IDs, vínculos múltiplos, parcelas e histórico permanecem únicos. Formulários revalidam versão/contexto; operações de caixa são atômicas e idempotentes.
- Valores desconhecidos não viram limite zero. Zero é um orçamento informado explicitamente; moedas não se somam.
- Testes devem cobrir parcial/estorno, filtros, limites de precisão, conflito de versão, escopo, prévia e submissão real dos formulários simulados.
- Produção ainda exige backend, autorização/RLS, transações concorrentes, persistência, corte/migração e recuperação verificadas.
