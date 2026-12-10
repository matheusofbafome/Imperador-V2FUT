# Cobertura de formulários da Atena

Cobertura implementada e publicada na V1 privada; as evidências de avaliação com modelo real estão em [Primeira versão](../../../../docs/PRIMEIRA_VERSAO.md). A matriz descreve o registro de formulários em `forms.ts`, sem declarar que cada cenário foi testado em produção.

| Espaço | Formulários assistidos | Campos que podem receber sugestão após aceite | Orientação sobre fatos declarados |
|---|---|---|---|
| Tarefas | Editor, captura rápida, checklist, acompanhamento | Título, descrição, projeto/etapa/matéria existentes e objetivo de aprendizagem com vínculo ativo; passo de checklist; assunto do acompanhamento | Datas, horários, prioridade, estado, estimativa, dependências, origem e intervalo permanecem humanos; nível desejado, dias, minutos, início, fim e horário do estudo entram como fatos humanos somente com repetição ativa |
| Projetos | Projeto, etapa, marco, relação e referências | Nome, resultado, critério, contexto; nome da etapa; entrega/critério do marco | Precisão e data da meta, estado, evidência, conclusão e seleção de relações/fontes nunca são preenchidos pela IA |
| Estudos | Matéria, material, revisão, programa, cronograma, início/fim de sessão e sessão manual | Nome, objetivo, referências existentes, título/anotação, tópico planejado e título da prática | Meta de nível, dias, duração e horários são declarados; sessão realizada é inteiramente orientação, sem inventar tempo ou realização |
| Financeiro | Lançamento/captura, conta, categoria, orçamento, baixa, transferência | Descrição, categoria/projetos existentes, nome/apelido da conta, nome da categoria | Instituição, valores, moeda, datas, contas, orçamento, baixa e transferência são contexto somente; não se convertem em ação financeira |
| Saúde | Registro de saúde/humor, fator e título de tarefa de cuidado | Somente título administrativo da tarefa de cuidado | Check-in/fator são orientação sobre o relato, sem diagnóstico, tratamento, humor, sono, energia ou medições inventados |
| Rotina | Hábito/rotina, adiamento e contexto do dia | Nome, lembrete e passos revisáveis | Dias, horário, duração, adiamento, compromissos e autonomia do dia não recebem preenchimento gerado |
| Conhecimento | Fonte/referência e estado documental | Nome, descrição e projetos existentes | Estado, evidência e validade de documento são declarações humanas |

## Envio e preservação

- Saúde e dados financeiros sensíveis são analisados automaticamente quando a permissão persistida do domínio está ativa. Caso contrário, a ação **Analisar este preenchimento com Atena** autoriza somente o rascunho atual, sem mudar a preferência ou enviar histórico. Fechar o formulário encerra essa permissão local.
- Campos monetários e factuais conservam strings/arrays declarados. `inputOnly` impede sugestão/aplicação nesses campos no frontend e no backend. Datas vazias não viram datas estimadas; duração declarada não vira medição.
- Um rascunho nunca é salvo pela análise. Identidade, versão, âmbito, valores atuais, validade da resposta e opções disponíveis são conferidos antes de aceitar uma sugestão. Alterações humanas prevalecem.
- Operações temporárias como baixa, transferência, checklist, documento, contexto do dia e adiamento não fingem editar a entidade de origem: enviam `entityId=null` e referências tipadas quando existem.

## Continuidade e frequência

Não há teto vitalício por formulário. A pausa de digitação (1,4 s) ou saída do campo (0,8 s) programa a análise. O último contexto espera a chamada anterior e o intervalo mínimo local de 11 s; o evento não é descartado. Limites recuperáveis do backend usam `retryAfterSeconds`, com no máximo duas retomadas automáticas por contexto; a ação manual continua disponível. Orçamento e frequência são validados pelo backend.

Cache em memória evita pagar novamente por contexto equivalente e conserva dispensas. Resposta atrasada não substitui o novo texto. Falha de rede conserva a identidade para consultar a mesma análise. Sugestões idênticas ao valor atual não geram cartões. Cartões ligados a campos recolhidos ficam visíveis sem abrir a seção ou roubar foco.

Jornadas reutilizam a resposta válida quando possível e dependem do recibo real de salvamento. Navegação exige clique e um alvo tipado existente; formulários e medições em curso continuam protegidos.

## Fora do envio automático

Senha/acesso, filtros/busca, exportação, importação, dispensas, arquivamento/exclusão, confirmações financeiras de estorno/cancelamento e revisões em lote não são formulários de geração textual. Seus controles determinísticos permanecem próprios. Versões legadas substituídas pelo runtime atual não são consideradas cobertura adicional. Avisos de fundo usam o fluxo de notificações, separado do rascunho.

## Evidência local

`tests/assistance-forms.test.ts` verifica contratos reais/novos, campos factuais, consentimento, identidade temporária e captura dinâmica. `tests/assistance-ui.test.ts` cobre continuidade além de três análises, debounce, fila de contexto, cache, respostas atrasadas, dispensas, âmbito, retomada por frequência e rede, aceitação explícita, jornada após recibo e cancelamento.

## Inventário verificado

O teste de inventário percorre todos os arquivos de produção, expande os formulários dinâmicos de Projetos e o prefixo de propostas. Um formulário novo sem classificação faz o teste falhar.

Calendário abre os mesmos registros de tarefas e os formulários de cronograma/planejamento de estudos. Blocos e prévias usam esses contratos; não há um formulário de calendário paralelo. Campos dinâmicos da captura mudam de contrato conforme Tarefa, Estudo ou Financeiro.

| Formulários com assistência | Modalidade |
|---|---|
| `capture-form` | Sugestão ou orientação conforme a matriz acima; campos factuais protegidos. |
| `day-context-form` | Sugestão ou orientação conforme a matriz acima; campos factuais protegidos. |
| `finance-system-budget-form` | Sugestão ou orientação conforme a matriz acima; campos factuais protegidos. |
| `finance2-account-form` | Sugestão ou orientação conforme a matriz acima; campos factuais protegidos. |
| `finance2-category-form` | Sugestão ou orientação conforme a matriz acima; campos factuais protegidos. |
| `finance2-entry-form` | Sugestão ou orientação conforme a matriz acima; campos factuais protegidos. |
| `finance2-settle-form` | Sugestão ou orientação conforme a matriz acima; campos factuais protegidos. |
| `finance2-transfer-form` | Sugestão ou orientação conforme a matriz acima; campos factuais protegidos. |
| `follow-edit-form` | Sugestão ou orientação conforme a matriz acima; campos factuais protegidos. |
| `follow-postpone-form` | Sugestão ou orientação conforme a matriz acima; campos factuais protegidos. |
| `health-factor-form` | Sugestão ou orientação conforme a matriz acima; campos factuais protegidos. |
| `health-record-form` | Sugestão ou orientação conforme a matriz acima; campos factuais protegidos. |
| `knowledge-document-form` | Sugestão ou orientação conforme a matriz acima; campos factuais protegidos. |
| `knowledge-editor-form` | Sugestão ou orientação conforme a matriz acima; campos factuais protegidos. |
| `learning-finish-form` | Sugestão ou orientação conforme a matriz acima; campos factuais protegidos. |
| `learning-review-form` | Sugestão ou orientação conforme a matriz acima; campos factuais protegidos. |
| `learning-schedule-form` | Sugestão ou orientação conforme a matriz acima; campos factuais protegidos. |
| `learning-start-form` | Sugestão ou orientação conforme a matriz acima; campos factuais protegidos. |
| `learning-subject-form` | Sugestão ou orientação conforme a matriz acima; campos factuais protegidos. |
| `living-postpone-form` | Sugestão ou orientação conforme a matriz acima; campos factuais protegidos. |
| `living-rule-form` | Sugestão ou orientação conforme a matriz acima; campos factuais protegidos. |
| `projects-editor-form` | Sugestão ou orientação conforme a matriz acima; campos factuais protegidos. |
| `projects-milestone-form` | Sugestão ou orientação conforme a matriz acima; campos factuais protegidos. |
| `projects-references-form` | Sugestão ou orientação conforme a matriz acima; campos factuais protegidos. |
| `projects-relation-form` | Sugestão ou orientação conforme a matriz acima; campos factuais protegidos. |
| `projects-section-form` | Sugestão ou orientação conforme a matriz acima; campos factuais protegidos. |
| `study-material-form` | Sugestão ou orientação conforme a matriz acima; campos factuais protegidos. |
| `study-program-form` | Sugestão ou orientação conforme a matriz acima; campos factuais protegidos. |
| `study-session-form` | Sugestão ou orientação conforme a matriz acima; campos factuais protegidos. |
| `ts-check-form` | Sugestão ou orientação conforme a matriz acima; campos factuais protegidos. |
| `ts-task-form` | Sugestão ou orientação conforme a matriz acima; campos factuais protegidos. |

| Formulário sem geração automática | Motivo |
|---|---|
| `login-form` | Credenciais de acesso. |
| `verify-form` | Código de autenticação. |
| `production-password` | Senha e confirmação. |
| `atena-conversation` | Conversa usa seu próprio contrato guided_plan. |
| `intelligence-policy` | Permissões e autonomia são escolhas humanas. |
| `task-auto-policy-form` | Permissões e limites são escolhas humanas. |
| `task-auto-proposal-*` | Revisão de proposta já produzida, sem recursão de análises. |
| `daily-end-form` | Seleção e capacidade para prévia determinística do próximo dia. |
| `daily-preview-form` | Aceite de alterações já calculadas. |
| `day-preview-form` | Aceite de operações do contexto do dia. |
| `projects-complete-form` | Evidência e confirmação de conclusão humana. |
| `projects-reopen-form` | Confirmação de reabertura. |
| `projects-remove-section-form` | Confirmação e destino antes de remover etapa. |
| `projects-filter-form` | Busca e filtros locais. |
| `ts-view-form` | Nome de um filtro salvo, sem novos dados de execução. |
| `ts-bulk-form` | Seleção e confirmação de alteração em lote. |
| `finance2-cancel-series-form` | Confirmação de cancelamento. |
| `finance2-reverse-form` | Motivo factual de estorno e confirmação financeira. |
| `finance2-series-projects-form` | Seleção manual de vínculos da série financeira. |
| `health-filter-form` | Filtro local de relatos. |
| `health-preferences-form` | Privacidade e lembretes escolhidos pelo dono. |
| `health-export-form` | Exportação local escolhida pelo dono. |
| `knowledge-filter-form` | Busca e filtros locais. |
| `knowledge-import-apply-form` | Revisão de importação determinística. |
| `knowledge-review-form` | Marcação explícita de revisão. |
| `knowledge-archive-form` | Confirmação de arquivo. |
| `xp-project-form` | Editor legado substituído pelo sistema Projetos. |
| `xp-task-form` | Editor legado substituído pelo sistema Tarefas. |
| `xp-section-form` | Editor legado substituído pelo sistema Projetos. |
| `xp-milestone-form` | Editor legado substituído pelo sistema Projetos. |
| `xp-source-form` | Editor legado substituído pelo sistema Conhecimento. |
| `living-health-form` | Registro legado substituído pelo sistema Saúde. |
| `living-factor-form` | Editor legado substituído pelo sistema Saúde. |
| `projects-archive-form` | Confirmação de arquivamento. |

## Continuidade após uma gravação

A submissão é correlacionada ao recibo pelo coordenador, por IDs alterados e âmbito. A referência anterior fica em memória durante o evento; os IDs são associados no envio efetivo da alteração, antes do CAS, e o listener final encerra candidatos sem mutação. Microtarefas do navegador entre listeners não podem apagar essa associação. Fechar o formulário ou receber o recibo depois de 30 segundos não descarta a jornada. `committedEntity` identifica a entidade efetivamente gravada; formulários efêmeros mantêm `entityId=null`. A continuação usa o contexto confirmado, preserva o `requestId` nas consultas de recuperação e revalida versões antes de apresentar ou abrir um destino.

O popup exibe análise pendente, uma próxima etapa, pergunta, conclusão suficiente ou indisponibilidade explícita. Não interpreta falha como estrutura completa. Quando um diálogo nativo está aberto, o aviso permanece legível dentro dele; ao fechar, volta ao ícone. Apenas o clique abre o destino. Detalhes de tarefa com checklist vazio e comprovadamente intocado podem ser fechados nesse clique; qualquer rascunho, medição ou gravação pendente impede a troca.

Destinos cobertos: tarefa/checklist/acompanhamento/plano do dia; resultado/etapa/marco/relações/referências de projeto; cronograma/material/revisão de estudos; conta/lançamento/orçamento; rotina; histórico/registro voluntário de saúde; documento/projetos de uma fonte. A abertura não executa baixa, transferência, sessão de estudo, criação ou conclusão de registro. `gn:atena-journey` comunica somente visibilidade para adiar um aviso proativo sobreposto, sem apagar o aviso da Central.

Regressões do fluxo integrado em `frontend/tests/assistance-continuation.test.ts`: runtime DOM real → submissão → recibo → validação/contexto backend, sequência projeto/tarefa/marco/relações/referências, navegação dos sete espaços, atraso, duplicação, fatos humanos e proteção de checklist. Esses testes usam dados sintéticos. A verificação separada em produção confirmou salvar edição de projeto → popup → criar/salvar etapa → popup → abrir tarefa com projeto/etapa preenchidos; a tarefa foi cancelada. Isso não comprova todas as linhas da matriz. O estado final da publicação e a suíte global de 193 testes estão em [Primeira versão](../../../../docs/PRIMEIRA_VERSAO.md).
