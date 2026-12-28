# Recomendação para o tratamento diário

**Status:** análise concluída; nenhuma regra ou comportamento foi alterado.  
**Escopo:** fila de tratamento, decisões, motivos e próxima revisão.  
**Data da análise:** 15/12/2026.

## Recomendação executiva

Evoluir o tratamento como uma **fila explicável de exceções e revisões**, não como uma lista que pede decisão diária sobre toda tarefa. Separar explicitamente:

1. **O que executar hoje** — tarefas com dia planejado hoje, acompanhadas no módulo de Tarefas/Estudos.
2. **O que precisa de decisão hoje** — prazo em risco, planejamento perdido, mudança material, bloqueio novo ou revisão vencida.
3. **O que deve voltar depois** — espera com data de checagem, revisão escolhida e acompanhamento periódico.

Cada tarefa pode ter vários sinais ativos. A interface deve mostrar um motivo principal, os demais motivos e a data prevista de retorno. O usuário continua no controle: revisar, adiar, replanejar, mudar status e concluir são ações explícitas e distintas. Nenhum cálculo do motor altera a tarefa.

## 1. Como o tratamento funciona hoje

### Fila e data de referência

- A API calcula o dia civil com o fuso configurado pelo proprietário.
- A fila inclui tarefas abertas dos âmbitos Pessoal ou Profissional selecionado. Arquivadas, canceladas e concluídas ficam fora.
- A tela abre a tarefa de rascunho mais recente; se não houver, abre a primeira que pede decisão.
- A ordenação é aplicada no servidor antes de a tela apresentar a tarefa em foco.

### Sinais que pedem decisão

O avaliador considera os sinais abaixo, nesta ordem. O primeiro vira o motivo principal; os sinais seguintes ficam em `reasons`.

1. Prazo vencido; o texto distingue prazo externo.
2. Prazo hoje, exceto tarefa de estudo comum; prazo externo de estudo continua sendo exceção.
3. Dia planejado vencido, exceto enquanto a tarefa está em espera.
4. Dependência bloqueadora que surgiu desde o último retrato da tarefa.
5. Sessão de estudo que exige recuperação.
6. Espera cuja checagem venceu; espera sem data só pede organização quando ainda não existe decisão anterior.
7. Tarefa na caixa de entrada sem decisão.
8. Tarefa aberta sem prazo nem dia planejado e sem decisão anterior.
9. Mudança material desde a última decisão.
10. Prazo nos próximos três dias, com exceções para estudos comuns, espera comum e revisão recente. Prazo externo ignora essas exceções.
11. Revisão escolhida pelo usuário ou revisão periódica de sete dias. Estudo vinculado não recebe periodicidade automática; volta pela data escolhida em “Rever em”.

Quando há qualquer sinal ativo, a próxima data de revisão retorna nula. Sem sinal ativo, a fila calcula a próxima checagem para espera, revisão escolhida, revisão periódica ou proximidade do prazo.

### O que conta como mudança material

O retrato atual compara situação, prazo, dia e horário planejados, dependências, bloqueios, acompanhamento, próxima checagem e falha de execução de estudo. Mudança apenas no título não reapresenta a tarefa. **Prioridade não está no retrato**: trocar para Alta/Urgente depois de uma decisão não é detectado como mudança material.

### Ordenação atual

O servidor soma pesos: decisão pendente (+5000), prazo vencido (+1000) ou hoje (+500), prioridade (+50 por nível), dependências pendentes (+20) e andamento (+10). Empates usam prazo e, depois, identificador.

Consequências:

- Prazo vencido prevalece sobre prioridade.
- Dia planejado vencido pode pedir decisão, mas não recebe o peso de atraso na ordenação.
- A prioridade só ordena tarefas que já estão na fila; Alta ou Urgente, isoladamente, não cria uma decisão. Há teste explícito para esse caso.
- A pontuação não explica visualmente por que uma tarefa ficou acima de outra.

### Fluxo visível e decisões

- A tela separa **Decisões**, **Contexto**, **Todas** e **Decididas hoje**.
- A pessoa vê uma tarefa por vez, com motivo principal, contexto, prazo, dia planejado, prioridade e data da última decisão. A API entrega vários motivos, mas a tela mostra apenas `need.reason`.
- “Manter plano e avançar” registra uma revisão e avança na fila; não conclui a tarefa nem muda suas datas ou situação.
- “Rascunho” salva sem decidir. “Pular” registra o pulo, mas a tarefa continua pendente.
- “Rever em” define uma data manual. Sem essa data, o retorno periódico padrão é de sete dias; prazos próximos usam a janela de três dias.
- A conclusão, o registro de avanço, a alteração de situação e a alteração de datas são ações separadas e explícitas.
- Tarefas vinculadas a estudos aparecem agrupadas. A execução normal continua no fluxo de Estudos; atraso e recuperação podem ser escalados para revisão.
- O Planejamento adaptativo calcula propostas por capacidade e exige confirmação. Ele não deve ser confundido com o tratamento nem acionado por ele.

## 2. Lacunas que explicam a sensação de defasagem

1. **Execução e revisão não ficam claramente separadas.** Dia planejado hoje não é sinal de tratamento. Isso evita pedir uma decisão sobre uma atividade que deve ser executada, mas não há uma categoria “Hoje para executar” na fila diária.
2. **Atraso de planejamento pesa menos que atraso de prazo.** Uma tarefa pode entrar por “Planejamento perdido”, mas ser ordenada abaixo de tarefas com prazo vencido.
3. **Prioridade alta não basta para aparecer em Decisões.** Ela só influencia a posição depois que outro sinal já trouxe a tarefa para a fila.
4. **O usuário vê só um motivo.** Se prazo, bloqueio e mudança ocorrerem juntos, o motivo principal pode esconder sinais adicionais disponíveis pela API.
5. **“Rever em” não adia todo sinal persistente.** Prazo vencido, planejamento perdido, bloqueio novo e problema de execução continuam podendo reaparecer antes da data escolhida. Isso pode parecer que “manter plano” não foi respeitado.
6. **Esperas antigas sem data podem ficar indefinidas.** “Espera sem checagem” só é sinal se não existe decisão anterior. Uma tarefa já revisada que passa para espera sem próxima data pode não voltar para pedir uma checagem.
7. **Mudança de prioridade passa despercebida.** O retrato não guarda prioridade, apesar de ela afetar a ordenação.

## 3. Matriz: comportamento atual e comportamento recomendado

| Cenário | Hoje | Recomendação |
|---|---|---|
| Prazo externo em dois dias | Entra pela janela de três dias, mesmo com revisão futura, espera ou vínculo de estudo. | Categoria **Prazo externo** com urgência visível e data de retorno. Manter prazo vencido visível; não repetir a mesma pergunta diariamente após decisão sem mudança. |
| Prazo externo hoje ou vencido | Entra como motivo principal e pode sobrepor a revisão escolhida. | Prioridade máxima de atenção, com data e origem explícitas. A decisão não altera prazo nem conclui a tarefa. |
| Tarefa comum planejada para hoje, sem prazo | Não entra por causa do dia planejado; aparece apenas em Contexto/Todas. | Mostrar em **Hoje para executar**, sem obrigar revisão. Se outra exceção existir, mostrar também em **A decidir**. |
| Dia planejado passou | Entra como “Planejamento perdido”, salvo situação Aguardando; não recebe peso de atraso na ordenação. | Categoria **Replanejar**. Oferecer revisar o plano ou escolher nova data, sem reagendar automaticamente. Retornar na data definida ou em uma cadência curta e explícita. |
| Aguardando até uma data futura | Não pede decisão antes da checagem; mostra contexto de espera. | Categoria **Aguardando**, fora de Decisões até a data. No vencimento, pedir checagem uma vez e exigir que a pessoa confirme novo retorno ou encerre a espera. |
| Aguardando sem data, já revisada antes | Pode não gerar sinal de espera indefinida. | Não esconder a espera: pedir uma data de retorno ou manter visível como exceção sem prazo. Não inventar uma data. |
| Nova dependência pendente | Entra se o bloqueio ainda não estava no retrato; conclusão fica desabilitada. | Categoria **Bloqueada**, com o pré-requisito e ação de revisão. Não tratar como tarefa executável; prazo externo continua tendo precedência de atenção. |
| Mudança material após decisão | Mudanças rastreadas pedem nova decisão; título cosmético não. | Mostrar os campos alterados. Incluir prioridade na comparação; não disparar por ajustes cosméticos nem por dados derivados. |
| Prioridade Alta/Urgente sem outro sinal | Não entra na fila de decisões; apenas ajuda a ordenar itens já pendentes. | Prioridade ordena sinais existentes. Uma elevação nova para Urgente pode pedir uma revisão única; prioridade alta não deve gerar repetição diária por si só. |
| Tarefa ligada a estudo com aula hoje ou futura | Estudo comum segue o cronograma, sem duplicar revisão; prazo externo, atraso e recuperação são exceções. | Manter essa separação. A tarefa aparece em Estudos para execução e só volta ao tratamento por exceção real ou revisão manual. |
| Usuário escolhe “Rever em” | A data orienta revisão periódica; sinais persistentes podem reaparecer antes. | Tratar como **próxima revisão escolhida**, não como promessa ambígua. Mostrar se um sinal crítico continuará visível antes dessa data. |
| Usuário escolhe “Pular” | Continua pendente e pode reaparecer na mesma fila. | Manter “Pular” como passagem sem decisão. Oferecer ação separada **Adiar até**, que registra uma data de retorno sem mudar a tarefa. |

## 4. Modelo recomendado

### Separar três perguntas

1. **É para executar hoje?** Baseado no dia planejado e no fluxo de Estudos.
2. **É preciso tomar uma decisão hoje?** Baseado em exceções, mudanças e revisão vencida.
3. **Quando deve voltar?** Baseado em prazo, checagem de espera ou data escolhida pelo usuário.

O motor deve responder às três sem misturá-las. Planejamento para hoje não é automaticamente um pedido de tratamento.

### Categorias de fila

- **Ação urgente:** prazo externo próximo/vencido ou evento crítico de execução.
- **Replanejar:** dia planejado perdido ou mudança que invalida o plano.
- **Desbloquear:** dependência nova ou reaberta.
- **Aguardando retorno:** próxima checagem vencida ou ausente.
- **Organizar:** entrada nova ou tarefa sem prazo e sem planejamento, uma vez até haver mudança.
- **Revisão agendada:** data escolhida ou periodicidade vencida.
- **Hoje para executar:** tarefa planejada para hoje, sem decisão obrigatória.
- **Em contexto/Adiada:** continua visível, mas não exige nova decisão antes do retorno combinado.

Uma tarefa pode ter vários motivos; a categoria principal organiza a fila, e os demais aparecem como etiquetas secundárias.

### Critérios de prioridade

Preferir uma ordem por faixas explicáveis a uma soma opaca:

1. Prazo externo vencido ou hoje.
2. Problema de execução que precisa de recuperação.
3. Prazo externo próximo; depois, prazo normal vencido/hoje.
4. Planejamento perdido, bloqueio novo ou mudança material.
5. Revisão explicitamente agendada.
6. Organização inicial e manutenção periódica.

Dentro da mesma faixa, ordenar por data de urgência mais próxima, prioridade da tarefa, dia planejado e desempate estável. Bloqueio e espera devem ser visíveis como categorias próprias; não devem parecer tarefas prontas para execução.

### Motivo e retorno visíveis

Para cada tarefa, mostrar:

- **Motivo principal:** uma frase curta com campo e data, por exemplo, “Dia planejado passou em 12/12”.
- **Outros sinais:** chips/lista de prazo, bloqueio, mudança, prioridade ou execução que também influenciam a fila.
- **Próxima revisão:** uma data concreta ou “sem retorno definido”, nunca apenas “depois”.
- **Ação esperada:** decidir, replanejar, acompanhar, desbloquear ou executar em Estudos.

Manter “Adiar até” separado de “Pular”. Uma decisão de adiar não muda prazo, dia planejado, situação ou conclusão. Um prazo externo vencido pode continuar visível como alerta em contexto, mas não precisa repetir a mesma decisão diária se nada mudou.

### Cadência inicial

- Conservar a janela atual de três dias para prazo próximo e sete dias para revisão periódica como valores iniciais.
- Reavaliar imediatamente mudanças materiais, bloqueios novos e problemas de execução; depois de uma decisão, não repetir o mesmo motivo até o retorno definido, salvo prazo externo crítico.
- Tratar dia planejado perdido como exceção de replanejamento, com retorno escolhido, sem mover a data por conta própria.
- Espera futura não volta antes da checagem. Espera sem data permanece visível até a pessoa definir o retorno.
- Estudos futuros ou de hoje continuam no fluxo de Estudos; atraso real e recuperação são exceções que podem chegar ao tratamento.

## 5. Trade-offs e riscos

- **Mais explicação vs. mais informação:** mostrar todos os sinais evita surpresa, mas pode poluir a tela. Manter motivo principal e sinais secundários recolhíveis.
- **Menos repetição vs. risco de esquecer atraso:** deixar uma condição persistente fora de Decisões reduz ruído. Mantê-la visível em Atrasadas/Contexto e preservar a exceção de prazo externo reduz o risco.
- **Prioridade como sinal vs. ruído recorrente:** detectar a mudança para Urgente dá visibilidade; tratar prioridade como sinal diário pode transformar toda tarefa importante em cobrança permanente.
- **Compatibilidade de históricos:** decisões antigas não têm prioridade no retrato. A nova leitura deve aceitar snapshots antigos sem reapresentar toda a fila como “mudada”.
- **Vínculo de estudos:** é necessário preservar a fonte canônica do cronograma para não duplicar uma tarefa em execução e tratamento.
- **Fuso horário:** datas civis devem continuar usando o fuso do proprietário, incluindo limites de dia e mudanças de horário sazonal.

## 6. Sequência de implementação após aprovação

1. **Congelar a matriz de cenários.** Confirmar as regras de cada linha e os casos que continuam apenas em Contexto.
2. **Definir o contrato explicável.** A avaliação pura retorna categoria, faixa, motivos completos, ação esperada e próxima data de retorno; snapshots antigos continuam válidos.
3. **Implementar o motor em paralelo ao atual.** Comparar resultados nos mesmos dados sintéticos antes de trocar a fila. Não escrever em tarefas durante a avaliação.
4. **Atualizar a fila visual.** Separar “Hoje para executar” de “A decidir”, apresentar motivos secundários e deixar explícito “Adiar até”.
5. **Validar em navegador autenticado e por fuso.** Só ativar depois da aprovação do usuário e dos testes de regressão.

## 7. Critérios de aceite testáveis

- Cada tarefa em **A decidir** tem um motivo principal compreensível, motivos adicionais e próxima revisão explícita.
- Tarefa planejada para hoje aparece em execução, sem ser obrigada a receber uma decisão.
- Alteração de prioridade para Urgente gera no máximo uma revisão por mudança; prioridade alta estável não gera cobrança diária.
- Espera com checagem futura não pede decisão; na data, oferece registrar a próxima checagem. Espera sem data fica visível.
- Decisão adiada não altera situação, prazo, planejamento ou conclusão; pular e rascunho continuam diferentes de tratar.
- Tarefa de estudo não aparece duplicada em execução e tratamento, exceto por atraso, prazo externo ou problema de execução.
- O resultado é determinístico para a mesma tarefa, decisão, data e fuso, e permanece idempotente em repetição de comando.
- Testes de API cobrem cada linha da matriz, compatibilidade com snapshots antigos, fuso, mudanças simultâneas e ausência de mutação automática.
- Testes autenticados cobrem navegação da fila, motivos, data de retorno, rascunho, pulo, adiamento e atualização explícita da tarefa.

## Fontes verificadas

- `lib/imperador-domain/src/treatment-need.ts`
- `artifacts/api-server/src/v1/treatments.ts`
- `lib/imperador-contracts/src/treatments.ts`
- `artifacts/imperador-cockpit/src/pages/treatments.tsx`
- `artifacts/imperador-cockpit/src/components/adaptive-planning.tsx`
- `artifacts/api-server/tests/v2-treatment-need.test.ts`
- `artifacts/api-server/tests/v2-treatments.test.ts`
