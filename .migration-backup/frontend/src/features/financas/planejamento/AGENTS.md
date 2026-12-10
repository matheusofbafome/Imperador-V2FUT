# Planejamento financeiro

Herdar `../AGENTS.md`. Orçamento por categoria/período, previsões e cenários de projetos.

- Cenário não cria obrigação nem altera caixa. Compromisso e realizado têm naturezas distintas.
- Horizontes, moedas e taxas explícitas; desconhecido não vira zero.
- Quatro anos é cenário solicitado, sem confirmar duração oficial ou disponibilidade financeira.
- Revisão local aponta vencidos, ausência de conta compatível, categorias sem orçamento e limite excedido; abre o registro responsável, sem criar baixas ou conciliar. Criar tarefa contextual permanece sujeito à política autorizada do motor de tarefas.
- Previsto usa apenas restante de títulos ativos no horizonte; realizado usa baixas ativas por data de caixa. Nunca adicionar total integral de título parcial ao realizado.
- Séries mensais e parcelas são compromissos previstos; geração não constitui recebimento/pagamento. Competência ausente não é preenchida por vencimento.
- Orçamento mensal já simulado em `design/prototipo/finance/system.js`: categoria + mês + moeda + âmbito, com limite de despesa ou meta de receita. Ausência é “Não definido”; zero é um valor informado explicitamente.
- Prévia mostra realizado, comprometido e projeção antes de salvar. Projeção da categoria = baixas ativas no mês pela data efetiva + restante dos títulos ativos vencendo no mês. Transferências, estornos e saldo inicial não são receitas/despesas.
- Salvar orçamento muda somente o orçamento, com unicidade da combinação e versão da edição; não cria título, altera caixa ou presume recursos disponíveis. “Origem” abre os mesmos IDs dos títulos e baixas constituintes.
- Orçamento não recebe rateio implícito por projeto. Projeção de saldo bancário, quando apresentada, é distinta: saldo registrado + recebíveis restantes − pagamentos restantes do horizonte explicitado.
- Cenários plurianuais comparáveis, conversão cambial, conciliação e migração permanecem desenho. Não apresentar essa cobertura futura como implementada pelo orçamento mensal.
- Vários projetos podem compartilhar um título; consultar `projectIds[]` e contar cada ID financeiro uma vez no consolidado. Totais individuais de projetos podem se sobrepor; rateio é regra separada, não inferida.
- Protótipo com dados fictícios em memória, bloqueio offline e cálculos determinísticos sem OpenAI. Produção ainda exige validação do proprietário/âmbito no servidor, persistência e transações concorrentes; testes locais não comprovam essas garantias.
