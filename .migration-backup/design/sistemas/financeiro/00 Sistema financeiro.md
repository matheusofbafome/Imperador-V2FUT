# Sistema financeiro

Estado: desenho aprofundado e protótipo local em memória. Oito módulos próprios, linguagem Luna/XP preservada, dados fictícios. Definição de campos/ações: [[../../modulos/08 Financas|Finanças]].

## O que este sistema resolve

Registrar o que se espera pagar/receber, o que foi efetivamente informado como realizado e quanto cabe no orçamento de cada período. Um título ou movimento tem um ID, mesmo quando aparece em vários projetos, no calendário e na revisão.

## Módulos e passagens

| Módulo | Entrada e ação principal | Saída ligada à mesma fonte |
|---|---|---|
| Visão geral | Mês/moeda; saldo registrado, próximos vencimentos e revisão | Abre título, Caixa ou Planejamento |
| Pagar | Criar/editar avulso, registrar baixa parcial/integral | Restante do título e movimento na conta |
| Receber | Previsão de receita, registrar recebimento informado | Caixa efetivo separado da previsão |
| Contas | Nome, banco/apelido, tipo, moeda, base e corte | Extrato do mesmo account_id |
| Caixa | Período/conta/categoria/projeto/moeda; transferência e estorno | Movimentos rastreáveis e saldo por moeda |
| Fixos e parcelas | Valor mensal ou total parcelado; prévia de datas/valores | Ocorrências únicas, sem baixa automática |
| Categorias | Classificar receitas/despesas; renomear | Mesmo ID nas linhas, orçamento e relatórios |
| Planejamento | Limite/meta por categoria, mês e moeda; prévia e origem | Realizado, comprometido, projeção e margem |

Navegação lateral mostra os módulos do Financeiro. A barra inferior alterna subsistemas; não cria uma cópia do livro. Recortes de contexto ficam sob a navegação compartilhada. Área Estudos continua pertencendo ao âmbito pessoal; Financeiro pessoal e profissional são livros separados.

## Jornadas verificáveis

1. **Obrigação → fato registrado:** criar EUR 100; caixa não muda. Baixar EUR 30 em conta compatível; título conserva EUR 70. Abrir Caixa mostra a baixa única. Registrar estorno com motivo restaura EUR 100 pendentes e o saldo da conta, conservando o movimento original marcado como corrigido.
2. **Transferência:** mover EUR 20 de Conta A para B. Cada conta muda, consolidado não. Transferência não participa do orçamento como receita/despesa. Moeda/âmbito incompatíveis falham antes de gravar.
3. **Parcelas:** EUR 100 / 3 produz 33,33 + 33,33 + 33,34. Dia 31 ancora cada mês; fevereiro usa o último dia e março volta a 31. Gerar novamente não duplica nem reescreve parcelas já pagas/editadas.
4. **Orçamento:** definir categoria + mês + moeda e limite/meta; conferir prévia, salvar, abrir Origem. Não altera conta/título. Para uma despesa de EUR 100 no mês, baixa de EUR 30 no mesmo mês mostra realizado 30 + comprometido 70 = projeção 100, mesmo com dois projetos vinculados.
5. **Revisão:** abrir vencidos, conta incompatível/ausente, categoria sem orçamento e limite excedido. O registro original é aberto; a revisão não registra baixa nem presume evidência de pagamento.

## Semântica e limites da primeira versão

- Orçamento é mensal, por categoria/moeda/âmbito; receitas têm meta, despesas têm limite. Não definido é distinto de zero explícito. Não há rateio inferido por projeto.
- Realizado usa data efetiva; comprometido usa somente restante de títulos ativos com vencimento no mês. Baixa em outro mês não é deslocada para o vencimento.
- Saldo registrado considera base datada e todos os movimentos ativos da conta. Filtrar categoria não cria um saldo bancário da categoria.
- Um estorno local corrige o registro original e informa motivo/data; não executa devolução bancária. Não trata um reembolso posterior real como apagamento da receita/despesa anterior.
- Formulários revalidam contexto e versão. Alteração posterior bloqueia submissão antiga; reabrir é necessário. Operações de caixa possuem chave idempotente e gravam somente depois da validação completa.
- Offline simulado é consulta. Não há fila financeira para sincronizar, autenticação, backend ou conexão bancária.
- Revisão é determinística, disponível sem OpenAI e sem custo de IA. A futura IA pode contextualizar lacunas autorizadas; nunca calcula saldos, efetiva baixas ou confirma conciliação.
- Cenários plurianuais comparáveis, conversão cambial, conciliação/importação, arquivamento de contas e movimentos avulsos sem título continuam desenhados. Não aparecem como ações implementadas neste protótipo.

## Implementação e passagem para produção

- `design/prototipo/finance/system.js`: módulos, orçamento, revisão, prévia e navegação contratada.
- `design/prototipo/finance-v2.js`: editores operacionais, baixas, estornos e transferências, reaproveitando entidades.
- `design/prototipo/finance-domain.js`: centavos, parcelas, escopo, versões, idempotência, orçamento e relatórios.
- `private/finance-system.test.cjs`: regressões de domínio e submissões dos handlers reais com DOM/FormData simulado. Navegador é verificação complementar; não representa servidor concorrente.
- Produção deve implementar transação no banco, proprietário/âmbito no servidor, RLS, precisão monetária, unicidade e retentativas persistentes, backup/recuperação e testes de concorrência. Migração requer corte, reconciliação e fonte operacional definida antes de usar registros reais.
- Preparar a primeira versão significa deixar núcleo e contratos revisáveis. Não foi provisionado Supabase, publicada Vercel, conectada OpenAI ou migrado livro financeiro nesta rodada.
