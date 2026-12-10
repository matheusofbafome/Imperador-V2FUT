# Finanças

Estado: oito módulos próprios; protótipo sintético preservado e implementação V1 separada em `frontend/`, com comandos financeiros validados pelo backend. Nenhum livro real foi migrado; validação autenticada em produção ainda pendente.
Entrada do subsistema: [[../sistemas/financeiro/00 Sistema financeiro|Sistema financeiro]].
Âmbito: pessoal por padrão. Área: finanças. Cenários profissionais permanecem separados e identificados.
Visual e componentes: [[../visual/Sistema visual|Sistema visual]].

## Objetivo, entradas e saídas

- Matheus ampliou o escopo: contas a pagar, contas a receber e caixa próprios, além do planejamento de projetos. Isso substitui a antiga restrição a cenários.
- Entrada: títulos, fatos financeiros informados, movimentos, contas, valores projetados e evidências datadas.
- Saída: saldo registrado, compromissos pendentes, previsões e cenários, com naturezas explicitamente distintas.
- Após migração selecionada e conferida, o módulo será a fonte operacional dos registros transferidos, sem dependência permanente de outro aplicativo financeiro. Até esse corte, as fontes reais existentes permanecem responsáveis.
- Registrar uma baixa descreve um pagamento/recebimento informado; não executa operação bancária. Nenhum sistema real é alterado pelo protótipo.
- Referências de comportamento: [[../fluxos/Referencias - financas]]. Preservar a identidade visual XP aprovada.
- Links: [[02 Projetos]], [[03 Tarefas]], [[04 Calendario]], [[06 Conhecimento e documentos]], [[01 Dashboard]].

## Regiões e comportamento responsivo

- Desktop: navegação lateral própria em Visão geral, Pagar, Receber, Contas, Caixa, Fixos e parcelas, Categorias e Planejamento. Sem repetir uma barra global de abas dentro de cada módulo. Títulos/caixa têm filtros de mês, categoria, projeto, situação e moeda; orçamento usa mês/moeda e categoria, sem rateio implícito por projeto.
- Painel lateral: detalhes da linha, origem, validade e impacto; abaixo, comparação de cenários e pendências.
- Exibir “Registrado”, “Pendente” e “Projeção” junto aos totais correspondentes; saldo inclui conta, moeda e data de corte.
- Mobile: resumo compacto, lista mensal e editor de linha em tela inteira; tabela tem alternativa em cartões.
- Comparação mobile é sequencial, com valores dos cenários identificados; evitar gráficos sem tabela equivalente.
- Cor acompanha rótulos “Necessidade estimada” e “Margem projetada”; nenhum dado depende apenas de verde/vermelho.
- Troca de âmbito limpa projeto selecionado e consultas; não transporta dados empresariais para o cenário pessoal.

## Submódulos e fluxo financeiro principal

### Entrada progressiva e espaço de conta

O padrão de conta com extrato e a opção que revela recorrência foram confrontados com o [Actual Budget — contas](https://actualbudget.org/docs/accounts/) e [agendamentos](https://actualbudget.org/docs/schedules/). São referências de comportamento; o Gerenciador Neural preserva baixa explícita, sem lançamento de caixa automático por vencimento.

- Novo lançamento começa com descrição, natureza, categoria, valor, moeda e vencimento. **Repetir ou parcelar** revela tipo, quantidade e prévia de datas/valores; **Vincular a projetos** revela seleção múltipla. Desmarcar a opção remove seu efeito na gravação.
- Edição de parcela conserva a identidade da ocorrência e o valor protegido; os vínculos existentes aparecem expandidos. Abrir o editor não altera a série.
- Mês e moeda ficam visíveis; categoria, projeto, situação e conta ficam em **Mais filtros**, aberto quando há filtros adicionais ativos.
- **Contas → Extrato** entra no espaço da conta, com navegação lateral própria: **Extrato** e **Dados da conta**, nome/banco/moeda e **Todas as contas** para sair. Não mistura os oito módulos globais com opções internas da conta.
- Trocar de subsistema e retornar preserva a conta e o módulo selecionados no mesmo âmbito. Moeda e conta do extrato ficam fixas nesse contexto; filtros não modificam saldo registrado.
- Aceite verificado localmente: três parcelas de 10,01 no total conservam 1.001 centavos; janeiro/fevereiro/março respeitam a âncora mensal; desmarcar opções gera um avulso sem vínculos; navegar não gera caixa. Testes em `frontend/tests/finance-flows.test.ts`.

| Submódulo | Conteúdo | Ação principal |
|---|---|---|
| Visão geral | Saldo por moeda, títulos vencidos, pagar/receber e previsão do período | Abrir os registros que formam cada total |
| Pagar | Descrição, contraparte, vencimento, categoria, projetos vinculados, total, baixado e restante | Criar título e registrar pagamento informado |
| Receber | Recebíveis e baixas, com o mesmo contrato de Pagar | Registrar recebimento informado |
| Contas | Banco, nome/apelido, tipo, moeda, saldo inicial/corte e saldo atual | Cadastrar/editar conta ou abrir seu extrato |
| Caixa | Extrato por conta, transferências, totais por período/categoria/projeto e conferência | Consultar ou registrar movimento |
| Fixos e parcelas | Receitas/despesas mensais e parceladas, horizonte e ocorrências | Abrir parcelas ou cancelar futuras |
| Categorias | Classificação separada por receita/despesa e âmbito | Criar ou renomear categoria |
| Planejamento | Limites de despesas/metas de receitas por categoria, mês e moeda | Pré-visualizar, salvar e abrir origem de realizado/comprometido |

1. Criar título com direção pagar/receber, descrição, moeda, valor positivo, vencimento se conhecido e projetos opcionais do mesmo âmbito. Não alterar caixa.
2. Abrir o mesmo título pela lista, calendário ou projeto; usar sempre seu ID.
3. Ao registrar uma baixa, informar conta, data efetiva e valor. Mostrar restante e impacto antes de salvar.
4. Gravar baixa e movimento na mesma transação. Repetição com mesma chave tem um efeito; versão concorrente exige reconsulta.
5. Baixa parcial mantém saldo pendente; integral liquida o título. Vencimento sozinho nunca liquida.
6. Estornar pela baixa original, com motivo, recompondo caixa e restante uma única vez. Preservar evidência.
7. Atualizar previsão e avisos. Tarefa associada não é concluída automaticamente por leitura de aviso ou mudança de previsão.

## Caixa, recorrências e previsão

- Conta registra nome, moeda, âmbito, saldo inicial e corte. Saldo inicial não entra como receita do período.
- Saldo = base datada + entradas − saídas válidas; conferir extrato é estado independente do registro.
- Transferência entre contas próprias do mesmo âmbito/moeda gera duas pernas relacionadas e atômicas, sem receita/despesa no consolidado.
- Moedas diferentes não se somam sem taxa, direção, data, fonte e tarifa separada. O núcleo pode restringir operações a uma moeda.
- Entrada/saída avulsa e baixa vinculada são caminhos distintos: não lançar duas vezes o mesmo fato.
- Recorrência gera títulos previstos pela chave série + ocorrência, nunca baixa comprovada. Edição de ocorrência, próximas ou série inteira são decisões distintas.
- Parcelamento mantém número/total e soma exata; o arredondamento residual fica explícito na última parcela.
- Previsão = saldo registrado na data de corte + recebíveis remanescentes − pagamentos remanescentes do horizonte. Vencidos pendentes aparecem identificados e são incluídos por regra visível.
- Cenário hipotético não é somado ao caixa-base. Conciliação futura usa evidência selecionada; igualdade de valor/data gera candidato, não confirmação.
- Orçamento inicial usa regime de caixa: realizado por data efetiva e comprometido apenas pelo restante previsto no horizonte. Consulta por competência futura precisa de base indicada; competência ausente fica em grupo separado, sem substituir silenciosamente por vencimento. Nunca somar valor integral de título já parcialmente baixado com seu realizado.
- Arquivar conta preserva movimentos. Cancelar título com baixa ativa exige tratar a baixa; não apagar histórico financeiro.

## Fluxo implementado localmente: orçamento e revisão

1. Escolher mês e moeda. Limite ausente aparece como “Não definido”; zero só existe quando informado explicitamente.
2. Definir categoria de despesa ou receita e valor. Despesa recebe limite; receita recebe meta. Uma combinação categoria/mês/moeda/âmbito tem um orçamento.
3. Conferir a prévia: realizado = baixas ativas pela data efetiva; comprometido = restante dos títulos ativos pelo vencimento; projeção = ambos. Prévia não grava.
4. Salvar altera apenas o orçamento. Edição revalida versão e contexto; conta, título, baixa, tarefa e projeto não são alterados.
5. “Origem” abre títulos e baixas que compõem cada linha, com seus IDs. Um título com dois projetos não duplica valor.
6. Revisão determinística aponta vencidos, falta de conta compatível, categoria sem orçamento e despesas acima do limite. O botão abre o registro, sem criar baixa ou conciliação.
7. Estorno pede motivo, registra a operação original e recompõe restante/caixa. É correção do registro, não reembolso bancário.
8. Submissão financeira com dados/contexto modificados mantém o formulário e exige reabertura. Offline permanece consulta.

## Fluxo desenhado: construir um cenário

1. Escolher projeto e acionar “Novo cenário”; informar nome, moeda-base e início/fim do horizonte.
2. Inserir custos e recursos previstos, distinguindo recorrente, pontual e estimativa ainda a validar.
3. Informar período e origem; valores desconhecidos permanecem sem valor e aparecem como lacuna.
4. Adicionar contingência explícita; mostrar base de cálculo e evitar incidência duplicada.
5. Se houver outras moedas, registrar taxa manual, data e fonte; sem taxa, não consolidar essas linhas.
6. Revisar totais por período, premissas ausentes e eventual necessidade de recursos adicionais.
7. Salvar cenário; gerar tarefas de validação apenas por ação explícita ou regra de automação autorizada.

## Fluxo desenhado: comparar cenários e revisar

1. Duplicar um cenário como hipótese nomeada, preservando as referências e identificando a nova versão lógica.
2. Alterar premissas; comparar cenários com mesma moeda-base, horizonte e regras de conversão.
3. Se os horizontes diferirem, escolher período comum e mostrar claramente os meses excluídos.
4. Abrir a fonte de um valor antes de confirmar sua atualização; registro antigo não comprova saldo atual.
5. Escolher cenário de referência do projeto; isso não contrata nem executa qualquer despesa.
6. Criar marco de revisão ligado ao projeto e, opcionalmente, um lembrete determinístico.
7. Revisar tarefas vinculadas sem duplicá-las ou concluir obrigações pelo preenchimento do cenário.

## Campos e validações

| Campo | Regra e apresentação |
|---|---|
| Cenário | Nome obrigatório, projeto, proprietário e âmbito; não compartilhar referências entre âmbitos. |
| Horizonte | Datas inicial/final e granularidade mensal; fim igual/posterior ao início, sem “quatro anos” fixo. |
| Linha | Categoria, descrição, direção custo/recurso e natureza pontual/recorrente; sem sinal ambíguo. |
| Valor de cenário | Decimal monetário não negativo; zero válido; vazio significa desconhecido, não zero. |
| Moeda | Código de moeda por linha; armazenar precisão decimal, sem aritmética binária para totais. |
| Recorrência | Início/fim e frequência; meses parciais têm regra declarada, sem rateio implícito. |
| Taxa de conversão | Positiva, par de moedas, direção, data e fonte; não buscar taxa silenciosamente. |
| Contingência | Percentual ou valor explícito, base identificada; impedir inclusão duplicada na soma. |
| Fonte real | Referência ao documento/importação e data; até o corte de migração, fonte existente continua responsável. |
| Confirmação | Relato, estimativa ou evidência; uma proposta não vira preço confirmado por edição. |
| Conta | ID, proprietário, âmbito, banco/instituição, nome, apelido opcional, tipo, moeda, saldo inicial e data de corte. Sem números bancários ou credenciais. |
| Título | ID, direção, descrição, valor obrigatório positivo, moeda, vencimento, competência opcional, categoria, `projectIds[]` e origem. |
| Situação | Aberto, parcial, liquidado ou cancelado; atraso deriva de data e remanescente. |
| Baixa | ID, título, conta, data efetiva, valor positivo <= restante, moeda igual à do título/conta no núcleo, chave idempotente, versão e estado ativa/estornada. |
| Movimento | Conta, direção, valor, moeda, data e vínculo à baixa/transferência; caixa não é campo livre. |
| Dinheiro | Decimal exato ou inteiro na unidade mínima; EUR em centavos, sem acumular ponto flutuante. |
| Restante | Total menos baixas ativas; não negativo. Impedir baixa excedente e edição que deixe total menor que baixas. |
| Datas financeiras | Vencimento/competência não são data de caixa. Data futura é previsão, não registro realizado. |
| Categoria | ID estável, nome até 60 caracteres, receita/despesa e âmbito; impedir nome equivalente na mesma natureza/âmbito. |
| Série | ID, tipo mensal/parcelado, primeiro vencimento, dia âncora, quantidade finita, moeda, categoria, `projectIds[]` e cancelamento a partir de data. |
| Ocorrência financeira | ID estável por série + posição, número/total, valor e vencimento próprios; preservada após edição, baixa ou cancelamento. |

## Fluxo básico: avulso, fixo mensal e parcelado

1. “Novo lançamento” abre natureza Receita/Despesa e tipo Avulso/Fixo mensal/Parcelado.
2. Informar descrição, valor, moeda, primeiro vencimento, categoria e marcar zero, um ou vários projetos do mesmo âmbito.
3. Avulso cria um título. Fixo mensal pede **valor por mês** e horizonte finito: padrão 12 meses, de 1 a 120 no protótipo.
4. Parcelado pede **valor total** e quantidade de parcelas: padrão 3, de 1 a 120, com ao menos um centavo por parcela.
5. Conferir prévia de quantidade, soma, datas e valores. EUR 100 em 3 parcelas resulta em EUR 33,33; 33,33; 33,34.
6. Meses sem o dia âncora usam seu último dia. Dia 31: janeiro 31 → fevereiro 28/29 → março 31; não deriva para dia 28 nos meses seguintes.
7. Salvar gera apenas títulos previstos. Não cria baixa, movimento nem altera saldo; mensal e parcelado servem tanto a receitas quanto despesas.
8. Cada ocorrência abre o mesmo registro em Pagar/Receber, Séries e Calendário. Baixar/estornar uma não altera as demais.
9. Repetir geração com o mesmo ID/configuração não duplica e não sobrescreve ocorrências editadas. Mesmo ID com configuração diferente falha antes de gravar.
10. “Cancelar futuras” pede hoje ou data posterior. Cancela títulos sem baixa ativa a partir do corte; preserva títulos com baixa parcial/total e todo histórico de estorno. Geração repetida não recria os cancelados.
11. Editar ocorrência afeta apenas descrição, categoria, projetos e vencimento escolhidos. Valor de parcela/série fica preservado no protótipo; reestruturação de dívida é expansão específica.

## Um lançamento em vários projetos

- `projectIds[]` é a lista canônica, ordenada e sem duplicatas; `project` mantém temporariamente o primeiro ID como alias legado. Array vazio significa sem projetos; recorrer ao legado somente quando o array estiver ausente.
- Vincular Projetos A e B conserva um título, um valor e um conjunto de baixas. Calendário e caixa não ganham cópias; o filtro de qualquer projeto localiza o mesmo registro.
- Visões de projetos podem se sobrepor: seus totais não são parcelas de um rateio nem devem ser somados para produzir o consolidado. O consolidado conta cada título/movimento uma única vez.
- Nova série transmite vínculos a cada ocorrência. Editar um título altera só seus vínculos; “Projetos” na aba Séries aplica a seleção a todas as ocorrências, preservando valores, baixas e cancelamentos.
- O editor e o domínio rejeitam projetos inexistentes ou de outro âmbito antes de gravar. A mesma fronteira vale para receitas, despesas, séries e suas parcelas.

## Categorias, contas e consulta

- Criar categoria em Receitas ou Despesas. Renomear mantém ID e atualiza rótulos nas listas e relatórios; natureza/âmbito de categoria em uso não mudam.
- A aba Contas distingue Conta A/B/C por banco/instituição, nome/apelido, tipo, moeda e saldo atual. Os exemplos são sintéticos; não representam conexão bancária.
- Cadastro/edição pede nome até 60 caracteres, banco até 60, apelido opcional até 40, tipo corrente/poupança/pagamento/dinheiro, moeda, saldo inicial assinado e corte até hoje. Banco é obrigatório exceto para dinheiro.
- Depois de qualquer movimento, mesmo estornado, moeda/saldo inicial/corte ficam preservados. Banco, nome, apelido e tipo continuam editáveis sem trocar o ID ou alterar os saldos.
- Saldo inicial não é receita; movimentos anteriores ao corte não são aceitos nesse fluxo. Não pedir agência, número de conta/cartão, senha, token ou autorização bancária.
- Baixa seleciona conta do mesmo âmbito/moeda do título; transferência seleciona origem e destino distintos da mesma moeda. Seletores exibem conta, banco e moeda para distinguir os registros.
- “Extrato” em Contas abre o Caixa daquela conta; consultar por mês, categoria, projeto e moeda. Receitas/despesas realizadas usam data efetiva de baixa; transferências e estornos não entram nos totais realizados.
- Saldo atual da conta usa todos os movimentos ativos desde o saldo inicial; não se torna “saldo da categoria” por aplicar um filtro. Entradas/saídas do período ficam identificadas separadamente.
- Títulos previstos são filtrados por vencimento. Competência continua opcional e não é inferida do vencimento.
- Cada total permanece separado por moeda; EUR, BRL e USD são simulados sem conversão. Transferência exige contas do mesmo âmbito e moeda.
- Interface usa rótulos e valores; explicações longas ficam no desenho. A indicação “Dados fictícios · apenas nesta sessão” aparece uma vez no módulo.

## Ações e sincronização

| ID / ação | Efeito | Sincronização |
|---|---|---|
| F01 Novo cenário | Cria hipótese vinculada ao projeto. | Projeto e lista de cenários. |
| F02 Adicionar linha | Salva premissa e recalcula períodos afetados. | Resumo e comparação, sem movimentação financeira. |
| F03 Alterar premissa | Atualiza somente a linha/versionamento escolhidos. | Totais; mostra impacto antes de confirmar. |
| F04 Duplicar cenário | Cria hipótese independente com novo ID. | Comparação; não duplica tarefas de revisão. |
| F05 Comparar | Calcula visão comum dos cenários selecionados. | Apenas consulta; não muda cenário de referência. |
| F06 Definir referência | Marca cenário preferido do projeto. | Projeto/Dashboard mostram projeção identificada. |
| F07 Abrir fonte | Consulta referência autorizada na origem. | Não modifica o livro nem reconcilia valores. |
| F08 Criar revisão | Cria tarefa com vínculo ao cenário. | Tarefas, projeto e calendário quando houver prazo. |
| F09 Exportar cenário | Gera arquivo escolhido com premissas e data. | Exportação privada; não publica ou envia terceiros. |
| F10 Arquivar cenário | Oculta da lista ativa após revisar referência. | Preserva vínculos e não apaga lançamentos externos. |
| F11 Criar título | Registra pagar ou receber, sem baixa. | Previsão e calendário. |
| F12 Editar título | Valida datas, valor e baixas existentes. | Mesmo ID em todas as vistas. |
| F13 Registrar baixa | Grava baixa e movimento atômicos. | Caixa, restante, previsão e avisos. |
| F14 Estornar baixa | Reversão única ligada à operação original. | Restaura saldo e pendência. |
| F15 Cancelar título | Cancela obrigação sem baixa ativa. | Retira previsão, preserva evidência. |
| F16 Cadastrar conta | Saldo inicial e corte explícitos. | Caixa por moeda. |
| F17 Registrar movimento | Entrada/saída avulsa validada. | Extrato e totais realizados. |
| F18 Transferir entre contas | Duas pernas do mesmo registro lógico. | Consolidado inalterado. |
| F19 Filtrar conta/período | Abre componentes dos totais. | Consulta. |
| F20 Criar recorrência/parcelas | Gera títulos previstos únicos. | Calendário, sem baixa automática. |
| F21 Conferir extrato | Revisa correspondências com evidência. | Conciliação separada. |
| F22 Arquivar conta | Retira conta ativa sem apagar movimentos. | Preserva histórico. |
| F23 Orçar categoria | Define limite de despesa/meta de receita por mês e moeda, com versão. | Só orçamento; não altera títulos, caixa ou projetos. |
| F24 Abrir pelo calendário | Encaminha ao título/cenário correto. | Preserva origem e contexto. |
| F25 Criar categoria | Valida nome, natureza e âmbito. | Seletores e relatórios do mesmo espaço. |
| F26 Editar categoria | Renomeia sem trocar identidade; natureza em uso bloqueada. | Títulos, séries e agrupamento do caixa. |
| F27 Filtrar categoria | Restringe títulos/realizado; não atribui saldo bancário à categoria. | Consulta por período e moeda. |
| F28 Pré-visualizar série | Calcula datas ancoradas e centavos, antes de salvar. | Formulário, sem gravação/caixa. |
| F29 Abrir série | Lista ocorrências e estados independentes. | Mesmo ID de cada título. |
| F30 Cancelar futuras | Cancela ocorrências sem baixa ativa após corte explícito. | Retira previsões/calendário; preserva baixas e histórico. |
| F31 Vincular vários projetos | Atualiza a lista única de vínculos do título. | Projetos e filtros referenciam o mesmo ID; nenhum valor é duplicado. |
| F32 Projetos da série | Aplica vínculos a todas as ocorrências. | Conserva títulos, valores, baixas e cancelamentos. |
| F33 Editar conta | Atualiza metadados; preserva moeda/base/corte quando há histórico. | Mesmo ID nos seletores e movimentos; saldo não é reescrito. |
| F34 Abrir extrato da conta | Seleciona a conta e sua moeda no Caixa. | Consulta sem criar movimentação. |
| F35 Filtrar projeto | Seleciona títulos/séries/realizado com o vínculo escolhido. | Cada registro aparece uma vez; não reparte nem duplica valores. |

| F36 Prévia do orçamento | Expõe realizado, restante comprometido e diferença para limite/meta. | Sem gravação; zero explícito difere de ausência. |
| F37 Abrir origem do orçamento | Lista títulos e baixas constituintes. | Mesmos IDs, sem duplicação por projeto. |
| F38 Revisar financeiro | Deriva pendências por regras locais e abre origem. | Consulta; não gera pagamentos nem conciliação. |

## Estados e falhas

- Carregando: esconder totais finais até todas as premissas necessárias estarem disponíveis.
- Vazio: orientar a primeira premissa; cenário sem linhas não aparece como viabilidade comprovada.
- Incompleto: total parcial identificado e lista de moedas/valores/períodos ainda não consolidados.
- Erro: preservar edição em memória; cálculos anteriores mostram que estão desatualizados.
- Offline: leitura do cenário carregado, sem afirmar atualização do livro; bloquear gravação no MVP.
- Conflito: comparar premissa local e remota, recalcular após resolução; não mesclar números automaticamente.
- Fonte indisponível: manter valor como referência datada e indicar que não foi revalidado.
- Excluir premissa recalcula o cenário; exclusão de documento não transforma estimativa em valor confirmado.

## Inteligência e limites

- OpenAI pode apontar premissas ausentes, inconsistências de períodos e criar tarefa interna de revisão autorizada.
- IA não registra baixas, executa pagamentos/transferências nem confirma conciliação. Pode apontar lacunas e propor revisão/classificação, sem substituir escolhas humanas.
- Cálculos monetários, conversões e orçamento são determinísticos; o modelo não define o resultado financeiro.
- Enviar somente o cenário/trechos necessários; números profissionais não entram em prompts pessoais.
- Teto global de IA: US$ 15/mês; proposta de admissão até US$ 13,50 com margem de US$ 1,50, sem bloquear o módulo.

## Entrega e critérios de aceitação

- Primeiro núcleo financeiro: categoria/conta → título avulso, mensal ou parcelado → baixa parcial → saldo/restante → estorno. Finanças básicas compõem a primeira entrega de produção junto aos demais básicos confirmados. Orçamento mensal por categoria/moeda também integra este núcleo e já é simulado. Cenários plurianuais comparáveis, conciliação e migração continuam separados.
- Migração tem seleção, corte, conferência e fonte operacional única; não manter dois livros concorrentes depois do corte.
- Título EUR 100 não altera caixa; baixa EUR 40 deixa EUR 60 pendentes. Repetir baixa idempotente não duplica; estornar duas vezes é impedido.
- Transferência EUR 20 altera contas individuais, não consolidado ou receita/despesa.
- Um item do calendário abre o registro responsável. Editar vencimento atualiza o mesmo evento derivado.
- Aceitar quando vazio e zero forem distintos e moedas diferentes nunca forem somadas sem conversão explícita.
- Aceitar quando recurso projetado, saldo datado e despesa realizada tiverem naturezas visualmente distintas.
- Aceitar quando duplicar cenário não duplicar obrigações, pagamentos ou tarefas existentes.
- Aceitar quando editar uma premissa atualizar os totais corretos e nunca alterar a fonte financeira.
- No backend futuro, provar acesso negado sem sessão e para outro proprietário, transações atômicas e concorrência entre baixas.
- Protótipo local: categorias, contas, avulsos, fixos mensais, parcelas, filtros, baixas, estornos, transferências, orçamento e revisão determinística usam apenas memória e exemplos sintéticos. Núcleo de centavos, datas, idempotência e isolamento de parcelas verificado com Node; integração visual registrada em [[../visual/Cobertura do desenho]].
- Critério: gerar duas vezes uma série mantém quantidade e saldos; cancelar futuras não apaga baixas; renomear categoria conserva referências; uma parcela paga/estornada não altera outra.
- Critério: EUR 100 ligado a dois projetos continua EUR 100 no consolidado; editar vínculos não altera caixa. Parcelas herdam IDs de projeto sem compartilhar arrays mutáveis entre ocorrências.
- Critério: editar nome/banco/apelido da conta mantém seu saldo/ID; moeda/base/corte rejeitam alteração após movimento, mesmo estornado. Projeto ou conta de outro âmbito/moeda são recusados.
- Implementação local em `finance/system.js`, `finance-v2.js` e `finance-domain.js`. Testes exercitam cálculos/atomicidade/idempotência e os handlers reais com DOM/FormData simulados; testes locais não substituem navegador nem concorrência de servidor.
- Produção, persistência, autorização de servidor, concorrência real, conciliação, importação, conversão cambial e migração continuam fora desta simulação. Não alegar proteção de backend com base nos testes locais.
