# Referências funcionais — finanças

Consultadas em 24/11/2026. Fontes primárias de comportamento; o visual XP aprovado permanece em [[../visual/Sistema visual]].

| Referência | Observação | Aplicação proposta |
|---|---|---|
| [Actual Budget — registro de conta](https://actualbudget.org/docs/tour/accounts/) | Extrato com saldo, busca, filtros e conferência | Caixa por conta e detalhamento de totais |
| [Actual Budget — categorias](https://actualbudget.org/docs/budgeting/categories/) | Categorias de receita/despesa e renomeação; exclusão com registros exige destino | Categorias por natureza, identidade estável e edição de nome sem perder vínculos |
| [Actual Budget — agendamentos](https://actualbudget.org/docs/schedules/) | Previsões únicas/recorrentes e próximos movimentos | Títulos previstos independentes de baixas comprovadas |
| [Zoho Books — recorrência](https://www.zoho.com/books/api/v3/recurring-invoices/) | Perfil recorrente separado das ocorrências, com datas inicial/final e próxima emissão | Série identificada e horizonte explícito; sem envio de fatura ou integração |
| [Actual Budget — API, transferências](https://actualbudget.org/docs/api/reference/) | Registros ligados nos dois lados de uma transferência | Duas pernas atômicas, sem duplicar receitas/despesas |
| [Zoho Books — registrar pagamento](https://www.zoho.com/us/books/help/invoice/record-payment-for-invoice.html) | Registro parcial de pagamento de fatura | Baixas ligadas ao título, remanescente e histórico |

As regras de reversão, IA e privacidade são desenho próprio. Não se incorpora código, serviço, ERP fiscal ou gateway desses produtos. A referência funcional não exige assinatura nem integração.

Decisões próprias para o núcleo: mensal com valor por ocorrência e horizonte padrão de 12 meses; parcelado com total/quantidade e residual em centavos na última parcela; datas ancoradas no dia inicial, limitadas ao fim do mês. Não atribuir essas fórmulas aos fornecedores. IDs de ocorrência e cancelamento de futuras protegem baixas anteriores. A criação gera previsão, nunca movimento realizado.

No protótipo de design, `finance-domain.js` contém centavos, calendário mensal, geração/cancelamento e totais; `finance-v2.js` usa o domínio de baixas/transferências. A V1 em `frontend/` tem implementação persistente própria. Esta pesquisa não certifica nenhum dos dois; ver [[../../docs/PRIMEIRA_VERSAO]].

Especificação responsável: [[../modulos/08 Financas]]. Caixa registrado, compromisso previsto e cenário hipotético são conceitos distintos. Migração real terá seleção, corte e conferência próprios.

## Três prioridades de usabilidade e integridade

1. **Cadastro contextual curto.** Entrar por Pagar/Receber determina a natureza; flags Fixo/Parcelado revelam só seus campos. A tarefa cotidiana não exige preencher formulário de todos os modos.
2. **Compromisso, realizado e cenário distintos.** Previsto ainda não é caixa. Baixa parcial reduz aberto e registra movimento; orçamento não soma duas vezes o valor baixado.
3. **Conferência e correção rastreáveis.** Totais abrem os títulos/movimentos que os explicam; editar previsão, cancelar futuro e estornar realizado têm efeitos diferentes e claros.

Essas escolhas adaptam as fontes acima. Actual permite agendamentos com ou sem registro automático; nossa decisão é exigir baixa explícita. Seu orçamento não obriga adotar envelopes nem manter um segundo livro financeiro. Visão geral, Pagar, Receber, Contas, Caixa, Fixos e parcelas, Categorias e Planejamento permanecem os oito módulos; revisão não exige nova aba.

| ID | Critério mínimo verificável |
|---|---|
| FINREF01 | Nova despesa pede descrição/valor/contexto; vencimento, projetos e pagamento são distintos. Não inventar data real ausente. |
| FINREF02 | Fixo mostra valor por ocorrência/frequência/período; Parcelado mostra total/quantidade. Trocar modo não reaproveita campos incompatíveis em silêncio. |
| FINREF03 | Prévia mostra datas/quantidade/soma antes de gerar. Repetir operação não duplica título/parcela. |
| FINREF04 | Conta informa nome/apelido, banco opcional, tipo e moeda. Abertura declarada não vira receita do mês. |
| FINREF05 | Baixa parcial informa conta/valor/data, não excede aberto e é idempotente. |
| FINREF06 | Estorno tem origem/motivo e preserva trilha; não editar realizado apagando histórico. |
| FINREF07 | Transferência tem duas pernas atômicas, mesma moeda, contas diferentes e efeito líquido zero consolidado. |
| FINREF08 | Renomear categoria mantém IDs/vínculos; arquivar retira de novas escolhas sem apagar passado. Reclassificação em lote exige recorte/prévia. |
| FINREF09 | Orçamento mensal mostra limite, realizado líquido, comprometido ainda aberto e disponível projetado. Baixa parcial não deixa o título integral nos dois grupos. |
| FINREF10 | Resumo declara moeda, período, âmbito e base temporal: vencimento de título não equivale à data de movimento. |
| FINREF11 | Título vinculado a dois projetos aparece em ambos; soma global e caixa contam seu ID uma vez. |
| FINREF12 | Revisão abre origem de dados sem categoria, data ausente ou inconsistência; não faz baixa autônoma, pagamento externo ou cálculo por IA. |

## Percurso para avaliar o básico

- Conta sintética EUR, categoria e despesa €100: compromisso €100, sem pagamento.
- Baixar €20: aberto €80, realizado €20, um movimento. Orçamento de €120 deixa disponível projetado €20, sem dupla contagem.
- Estornar com motivo e conferir saldo/aberto/trilha; recarregar V1 para provar persistência.
- Transferir entre duas contas: duas pernas, zero despesa e total consolidado invariável.
- Gerar parcelas com total não divisível igualmente em centavos: prévia/soma fecham; repetir não duplica; cancelar futuras preserva baixas passadas.
- Abrir Planejamento e acessar títulos/movimentos dos números. Faltas aparecem como pendências, não como zero confirmado.

## Código aberto e limites

[Actual Budget publica o repositório sob MIT](https://github.com/actualbudget/actual). É opção concreta para consultar modelos/algoritmos; nenhum código foi incorporado nesta pesquisa. Reutilização futura deve registrar versão/arquivo, preservar avisos exigidos e validar centavos, âmbito, versão e idempotência. Zoho é referência funcional, sem código, assets, contratação ou integração.

Não acrescentar cartões, investimentos, câmbio automático, fiscal, Open Banking ou conciliação empresarial como condição deste núcleo. O orçamento é descrito em [[../sistemas/financeiro/00 Sistema financeiro]]; os critérios acima não substituem testes do backend nem afirmam saldo real.
