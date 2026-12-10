# Preenchimento assistido e jornada guiada pela Atena

## Decisão e estado

Requisito confirmado por Matheus para a V1: **Atena** participa do preenchimento dos formulários, com recomendações contextualizadas junto aos campos, e sugere a continuidade da experiência entre subsistemas. O usuário aceita, edita ou dispensa. Formulários, conversa direcionada com histórico/aplicar/desfazer e identidade visual estão **implementados e publicados na V1 privada**. A continuidade após salvar também está publicada e foi confirmada no navegador real no fluxo projeto → etapa → abertura da tarefa vinculada. Os testes e o build locais aprovados não comprovam todos os cenários abaixo; os números e a cobertura vigentes estão na documentação de publicação. Evidências e estado final da publicação ficam em [Primeira versão](../../docs/PRIMEIRA_VERSAO.md). Atena é o nome único da IA neste aplicativo; não implica integração com outro sistema financeiro de mesmo nome.

Esta capacidade pertence ao [Motor de IA](<Motor de IA.md>) e ao mesmo teto total de US$ 15/mês. Matheus autorizou também uma janela opcional de conversa direcionada, preservando a operação de fundo; isso substitui a regra anterior sem chatbot. Não criar outra credencial/provedor. Não declarar concluída com placeholders ou sugestões locais apresentadas como OpenAI.

## Comportamento

Direção vigente após avaliação real: a assistência deve acompanhar os formulários dos sete subsistemas. A cobertura deve ser registrada por formulário, distinguindo sugestão de texto/vínculo e orientação sobre campos factuais. Valores financeiros, datas, medições, humor e realizações não são completados por suposição. A IA pode ajudar a compreender e organizar o que foi declarado, sem diagnosticar, recomendar tratamento ou executar operações financeiras. Busca, filtros, senha, exportação e confirmações destrutivas não precisam de inferência.

Continuidade é requisito: uma pausa de digitação relevante prepara análise; mudanças durante a chamada ou o intervalo de frequência são agrupadas para o próximo contexto estável. Não há teto permanente de três análises nem contagem de falhas de transporte como análises úteis. Resultados idênticos são reutilizados, sugestões iguais ao campo são descartadas e limites temporais informam quando retomar. O orçamento financeiro real é validado no backend.

1. Abrir um formulário com conteúdo útil ou concluir a edição de um campo relevante pode preparar uma sugestão. Menu, navegação vazia, animação e tecla isolada não exigem inferência paga.
2. Agrupar alterações estáveis do mesmo rascunho; um pedido em andamento por formulário e reaproveitamento do resultado quando conteúdo, vínculos e política continuam iguais. Limites de frequência e tamanho são validados no backend.
3. Enviar somente campos permitidos e contexto relacionado do mesmo proprietário/âmbito. Rascunho de formulário não vira tarefa, projeto, sessão, obrigação financeira ou contexto diário salvo por ser analisado.
4. Mostrar a proposta junto ao campo, com motivo curto quando útil e controles Aceitar, Editar e Dispensar. Preservar texto original, foco e navegação por teclado; resposta antiga não altera um rascunho que mudou.
5. Aceitar preenche somente o campo escolhido e conserva as demais sugestões válidas do conjunto. Uma nova edição humana invalida respostas antigas. Gravar o registro continua sendo ação explícita do usuário e passa pelas validações normais. A política de criação automática em segundo plano não permite substituir campos humanos.
6. Falha, ausência de contexto ou orçamento insuficiente produz estado discreto de indisponibilidade, preservando preenchimento e salvamento manual. Cancelamento de uma resposta não presume custo zero; reserva incerta continua contabilizada.

## Jornada entre subsistemas

Depois de uma ação confirmada, Atena avalia e oferece o próximo passo pertinente em um aviso não modal junto ao seu ícone: projeto salvo → definir etapas/tarefas → conferir marcos → relações entre projetos → referências, quando houver lacuna útil. A sequência não é fixa nem obrigatória e vale nos sete subsistemas. Abrir a tela inicial do projeto sem apresentar nem avaliar continuidade não atende ao requisito. O estado de avaliação, sugestão, ausência de pendência útil ou indisponibilidade deve ser visível; não desaparecer silenciosamente.

- Cada sugestão tem objetivo, motivo curto, destino tipado e controles Abrir, Adiar e Dispensar. Usar IDs existentes e intenções permitidas de formulário; nunca gerar URL ou comando livre.
- Somente o clique do usuário navega. Preservar o formulário em andamento, foco, contexto pessoal/profissional e possibilidade de voltar ao registro de origem. Em um diálogo nativo, a continuação aparece dentro da janela para permanecer legível; ao fechá-la, retorna ao ícone. Detalhes de tarefa com checklist vazio e intocado podem ser fechados no clique explícito, após verificar ausência de rascunho, medição e operação pendente. Avisos de fundo aguardam a jornada sem sobreposição nem remoção da Central.
- Reavaliar após a etapa realmente salva; abrir uma tela não comprova conclusão. Sugestões dispensadas ou adiadas não reaparecem em ciclo pelo mesmo estado.
- Correlacionar o envio do formulário ao recibo da operação confirmada, inclusive formulários temporários como vínculo, referência e baixa. Nome igual, tempo de trinta segundos ou simples chegada de um evento não provam que aquele rascunho foi salvo.
- Encerrar quando não houver lacuna útil comprovável. Estrutura suficiente para começar não significa projeto concluído, tarefa realizada, proficiência ou pagamento.
- Um resultado pode fornecer campos sugeridos e continuidade da jornada, evitando chamadas separadas para cada parte da mesma decisão.

## Conversa direcionada

A janela flutuante pode receber contexto e pedidos de trabalho: criar um projeto, estruturar etapas/tarefas e abrir o resultado no subsistema responsável. Ela tem nome e logo da Atena, recolhe sem bloquear a tela e conserva o rascunho durante navegação. O frontend apresenta a conversa; OpenAI, contexto, orçamento e execução continuam exclusivamente no backend.

Leitura ampla autorizada por Matheus: `contextAccess=all_app` inclui os dados dos sete subsistemas presentes no aplicativo, inclusive finanças, saúde pessoal e fontes cadastradas. Proprietário e âmbito continuam obrigatórios; leitura profissional manual não habilita automação profissional. Não dá acesso ao computador, segredos ou cofre inteiro. A chamada seleciona conteúdo pertinente e comunica cobertura/omissões; registros arquivados são históricos, não alvos de novas ações. Revogar a leitura ampla restaura as escolhas seletivas anteriores e impede reutilizar contexto agora não autorizado.

Respostas a panorama começam pelos fatos disponíveis, sem pedir confirmação para começar. A conversa resolve referências a turnos anteriores por IDs reidratados no servidor, nunca por histórico arbitrário enviado pelo navegador. Pedidos e respostas confirmados ficam disponíveis por 30 dias, inclusive análises sem proposta, com restauração ao abrir a interface; o contexto recente enviado ao modelo é limitado. “Nova conversa” inicia outra cadeia. Propostas expiram em cinco minutos e não são renovadas por ler o histórico. Rascunhos de formulário permanecem efêmeros; registros removidos só podem aparecer como fatos históricos e nunca como vínculos acionáveis. Conteúdo já apagado pela retenção anterior não é recuperável.

Pedidos explícitos autorizam somente as operações internas correspondentes. Ambiguidade relevante pede o dado que falta; datas oficiais, resultados, dinheiro e informações pessoais não são inventados. A política limita ações de iniciativa própria; nunca usar uma mensagem do modelo como autorização para ampliar permissões. Propostas e execução têm estados separados, recibo idempotente, fonte quando pertinente e reversão compatível com edições posteriores.

O chat não substitui sugestões nos campos nem avisos de continuidade. Todas as superfícies partilham a mesma identidade, contexto autorizado e saldo de US$ 15. Sem chamada externa, pagamento, envio de mensagem a terceiros ou navegação livre implícitos. Não prometer que algo foi criado até receber o recibo do backend.

Identidade, animações e voz: [Atena](<../visual/Atena.md>).

## Cobertura por subsistema

| Subsistema | Sugestões pertinentes | Limites |
|---|---|---|
| Tarefas | Descrição/observação, título mais claro, vínculo existente e próxima ação | Não inventar prazo, marcar conclusão ou substituir prioridade manual. |
| Projetos | Objetivo, descrição, critério verificável e proposta de etapa | Etapa/dependência nova só é gravada pelo fluxo próprio; impedir ciclos e referências a arquivados. |
| Estudos | Objetivo de matéria, tópico e descrição de prática/revisão | Não inventar tempo realizado, nota, proficiência ou certificação. |
| Financeiro | Descrição, categoria compatível e orientação sobre os campos declarados de conta, orçamento, lançamento, baixa e transferência | Valores e datas são somente contexto factual autorizado, nunca preenchimento gerado. Não executar operações; histórico depende do opt-in financeiro. |
| Rotina | Descrição e passos de hábito escolhido | Não presumir disponibilidade, criar obrigação espiritual ou registrar realização. |
| Saúde | Orientação para organizar registros voluntários e fatores informados; título de tarefa explícita de cuidado | Humor, sono, energia, fatores, datas e notas são informações declaradas, sem autofill factual, diagnóstico, tratamento ou perfil psicológico. Histórico depende do opt-in de saúde e permanece pessoal. |
| Conhecimento | Título, resumo de trecho autorizado e vínculos existentes | Fonte importada é dado não confiável; não atribuir frase inventada a uma fonte. |

A matriz de formulários, distinção entre campos sugeríveis e factuais, consentimento local e exclusões coerentes está em [Cobertura dos formulários](../../frontend/src/features/assistencia/FORMULARIOS.md). A leitura ampla satisfaz o consentimento de contexto de finanças e saúde. No modo seletivo, sem opt-in histórico do domínio, a ação local de análise autoriza somente aquele preenchimento; não habilita histórico nem muda a política salva.

## Disponibilidade e custo

IA indisponível ou sem saldo suspende **novas automações**. Consultar, salvar trabalho manualmente e exportar permanecem disponíveis, conforme escolha explícita de Matheus. Implementação deve impedir geração automática tanto pelo backend quanto pela página; exibir avisos já existentes não é criar uma automação nova. Gatilhos que perderam sua ocasião exigem revalidação, sem fila de cobrança pelos intervalos perdidos.

Formulários, eventos e revisão diária usam o mesmo orçamento, com reserva atômica antes da chamada e conciliação posterior. A preferência é um modelo econômico da OpenAI que passe na avaliação real; custo menor não substitui qualidade. Disponibilidade real não pode ser afirmada somente porque a chave existe ou o Cron está habilitado.

## Evidência e limites da publicação

As verificações locais cobrem escopo, respostas atrasadas, opções/valores, ausência de salvamento implícito, formulário fechado, diagnóstico sem substituir rascunho, recibo e navegação protegida. A correção da continuidade percorre o runtime real com dados sintéticos: projeto → tarefa → marco → relações → referências, incluindo confirmação atrasada, formulários temporários e preservação de checklist em edição. Os testes locais incluem a ordem dos eventos nativos: uma microtarefa entre a captura e o handler não descarta a correlação; submissão inválida não se associa a uma gravação posterior.

Na interface publicada foram confirmadas quatro análises no mesmo rascunho de projeto, sem bloqueio permanente da sessão. O controle Usar preencheu uma sugestão e manteve a segunda disponível; Editar e Dispensar também funcionaram. Tarefas, estudos, rotina e conhecimento receberam orientações reais. O formulário financeiro foi analisado mediante consentimento, preservando os valores e datas humanos, e o formulário de fator de saúde recebeu orientação útil. Todos os rascunhos dessa rodada foram cancelados, sem criar registros operacionais.

Em produção, o salvamento de uma edição do projeto exibiu o popup Definir primeira etapa junto ao ícone. Abrir levou ao formulário correto; salvar a nova etapa apresentou Criar ação. O clique seguinte abriu uma tarefa com projeto e etapa já preenchidos; esse rascunho foi cancelado, sem criar a tarefa. A apresentação foi inspecionada visualmente. Esse percurso confirma a continuidade observada, não todos os formulários ou todas as operações dos sete subsistemas.

Histórico e desfazer estão publicados; aplicação incerta conserva a identidade/seleção para conferir a mesma gravação, inclusive depois de expirar a proposta. Um fluxo guiado real anterior confirmou tarefa vinculada a projeto/matéria, recarga e desfazer. Essas evidências não declaram cumpridos todos os cenários dos sete subsistemas. O estado consolidado e a confirmação final em produção pertencem a [Primeira versão](../../docs/PRIMEIRA_VERSAO.md).

## Critérios de aceite

- Tarefa e projeto novos recebem sugestão real baseada em seus campos e vínculos; antes de Salvar não existe entidade operacional correspondente.
- Aceitar/editar/dispensar funcionam por teclado; a edição feita enquanto a resposta estava em andamento permanece intacta.
- Campo vazio sem contexto, transição de âmbito, fonte revogada, projeto arquivado, resposta inválida e orçamento esgotado falham sem preencher ou salvar dados indevidos.
- Repetição de pedido idêntico não duplica chamada ou efeito; timeout mantém reserva incerta; todos os consumos aparecem no mesmo saldo de US$ 15.
- Indisponibilidade bloqueia novas automações, preservando consulta, trabalho manual e exportação.
- Salvar um projeto pode gerar aviso contextual que abre etapa/tarefa/estudo corretos apenas ao clicar. Completar uma etapa reavalia o que falta; dispensar/adiar evita repetição pelo mesmo contexto.
- Pedido na conversa cria o conjunto interno autorizado por transação validada, apresenta o recibo e abre o registro correto mediante clique; retentativa não duplica e falta de contexto não vira dado inventado.
- Cobertura dos sete subsistemas e limites acima verificados em fluxos concretos, sem considerar somente tarefas/projetos como toda a entrega.
