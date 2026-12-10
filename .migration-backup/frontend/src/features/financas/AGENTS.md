# Função: finanças integradas

Herdar as instruções do frontend. Fonte funcional: `design/modulos/08 Financas.md` na raiz. Matheus ampliou o escopo para gestão financeira própria; a restrição anterior a cenários foi substituída. Instruções de subáreas em `pagar/`, `receber/`, `contas/`, `caixa/` e `planejamento/`.

- Representar horizonte, moedas, premissas, custos projetados, recursos planejados, contingência e marcos de revisão.
- O piloto usa cenário de quatro anos; duração e valores permanecem hipóteses até verificação.
- Separar previsão de saldo, patrimônio disponível e pagamento realizado. Não inventar valores ou taxas de câmbio.
- O módulo será a fonte operacional dos registros selecionados após migração conferida e corte explícito. Até lá as fontes reais existentes permanecem válidas; não manter dois livros editáveis concorrentes depois do corte.
- Usar mesmos IDs de título/baixa/conta em listas, projeto e calendário. Registrar baixa é informar fato, nunca executar operação bancária.
- Cálculos exatos por moeda; baixa/movimento e transferência atômicos no backend. IA não efetiva baixas ou conciliações.
- Não executar transações bancárias, investimentos ou contratação por decisão da IA.
- Dados empresariais permanecem no âmbito profissional, separados do orçamento pessoal.
- Núcleo local: abas Visão geral, Pagar, Receber, Contas, Caixa, Séries, Categorias e Planejamento; textos curtos, campos precisos e uma indicação de demonstração.
- Categorias têm ID, natureza receita/despesa e âmbito; renomear conserva vínculos. Não trocar natureza de categoria em uso nem aceitar nomes equivalentes no mesmo grupo.
- V1 usa formulário progressivo: Repetir ou parcelar e Vincular a projetos revelam campos; desmarcar retira o efeito na gravação. Extrato e dados pertencem ao contexto da conta, com retorno explícito. Referências verificadas na nota funcional responsável.
- Novo lançamento distingue avulso, fixo mensal (valor por ocorrência, horizonte finito) e parcelado (valor total dividido exatamente). Prévia obrigatória de datas/valores; regra de último dia do mês explícita.
- IDs da série/ocorrência permanecem em todas as vistas. Filtro de categoria não altera saldo bancário; títulos usam vencimento e realizado usa data efetiva.
- Lançamentos, séries e parcelas usam `projectIds[]` canônico único/ordenado, com `project` como primeiro vínculo legado. Array vazio prevalece sobre legado. Vários projetos do mesmo âmbito referenciam o mesmo título; não somar o valor novamente por vínculo.
- Editor de ocorrência altera só ela; “Projetos” da série aplica vínculos a todas, sem alterar valores/baixas. Filtros de projeto operam sobre a lista e não sobre apenas o alias primário.
- Contas têm banco/nome/apelido/tipo/moeda e saldo por ID. Cadastro local não conecta banco nem pede números sensíveis. Depois de histórico, moeda/saldo inicial/corte são protegidos; metadados permanecem editáveis.
- Protótipo em `design/prototipo/finance-v2.js` e `finance-domain.js`: memória sintética, prefixo de ações/eventos próprio e bloqueio offline. Backend, conciliação e migração continuam futuros.
- Aceite: premissas e moedas explícitas, valores desconhecidos não viram zero e cenários não são apresentados como resultado garantido.
