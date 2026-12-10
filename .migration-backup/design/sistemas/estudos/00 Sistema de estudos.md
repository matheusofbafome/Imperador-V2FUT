# Sistema de Estudos

Definição funcional de Estudos, implementada também na V1 em revisão em `frontend/`. O protótipo original em `design/prototipo/` permanece independente. O shell XP é compartilhado; Estudos conserva cronômetro e contexto durante a troca de espaço. Campos e ações em [[../../modulos/07 Estudos]].

| Módulo | Responsabilidade | Fluxo disponível |
|---|---|---|
| Central | Executar o próximo estudo | Práticas vinculadas com Abrir tarefa/Estudar agora, avisos do programa, horários avulsos e sessão em foco. |
| Matérias | Organizar o que aprender | Cadastro, objetivo e projetos compatíveis; editar, arquivar e restaurar sem duplicar sessões. |
| Cronograma | Reservar tempo | Programas por projeto, tarefas materializadas, projeções identificadas e horários avulsos; intervalos sem sobreposição. |
| Sessões | Registrar realização | Cronômetro com pausas e registro manual; filtro por matéria e origem do tempo. |
| Revisões | Retomar tópicos | Origem em sessão/material, próxima data explícita, encerramento e reabertura do mesmo ID. |
| Materiais | Guardar contexto por matéria | Referência textual e anotação, estudar o material, revisão ligada, editar/arquivar/restaurar. |

Uma matéria pode servir a vários projetos. O tempo pertence à sessão original, não a cada vínculo. Um material é contexto opcional; estudar a partir dele registra sua referência sem substituir a matéria ou clonar a sessão.

## Percurso completo

1. Criar uma matéria e selecionar os projetos que a contextualizam.
2. Montar uma semana com tópico, dias, horário e duração. Conferir conflito antes de salvar.
3. Iniciar pelo horário, matéria, revisão ou material; pausar e retomar quando necessário.
4. Finalizar e salvar somente o tempo ativo. Registrar manualmente é alternativa identificada como duração informada.
5. Escolher uma próxima revisão. Encerrar remove a pendência da agenda, mas mantém o registro consultável.
6. Arquivar a matéria quando necessário: histórico permanece; planos futuros sem realização ficam retirados. Restaurar permite voltar a planejar sem reativar toda a série automaticamente.

## Conexões e limites

- [[../../modulos/02 Projetos|Projetos]] abre matérias por vínculo, com o mesmo histórico.
- [[../../modulos/04 Calendario|Agenda]] abre o plano ou revisão original; retirada do plano não apaga a sessão realizada.
- [[../rotina/00 Sistema de rotina|Rotina]] compartilha disponibilidade. A verificação considera ocorrências já existentes e repetições ainda não materializadas dentro do período avaliado.
- Tarefas e blocos pessoais também ocupam horário; contexto profissional não entra na consulta de Estudos.
- Materiais guardam referências e anotações locais. Não há upload, leitura de páginas externas, RemNote, busca semântica nem OpenAI conectada.
- Na V1, alterações passam pelo gateway com confirmação do servidor; o protótipo original permanece temporário. Reabrir cronômetro restaura pausa, sem contar tempo com a página fechada. Tempo registrado não comprova aprendizagem nem conclui metas por inferência.

O sistema mantém uma sessão ativa por vez. Arquivo ou mudança de série incompatível com a sessão é recusado. Regras de intervalo e timer funcionam sem IA; a validação local não afirma disponibilidade em calendários externos.

## Da etapa à prática recorrente

1. Em [[../projetos/00 Sistema de projetos|Etapas e ações]], criar uma tarefa com título. O contexto projeto/etapa já está preenchido.
2. Marcar **Vincular a estudos**; selecionar matéria existente ou criar nome e objetivo. Sem a flag, continua sendo uma tarefa comum.
3. Opcionalmente repetir o estudo: escolher dias, minutos, período, horário e resultado desejado. **Todos os dias** e **Dias úteis** tornam a escolha explícita. B2 é uma meta declarada, não uma prova de nível ou requisito oficial.
4. Salvar grava matéria, programa e primeira tarefa juntos. Cada programa gera no máximo uma próxima tarefa aberta; dias perdidos não viram uma fila. A tarefa aparece em Tarefas, projeto, Estudos e calendário com o mesmo ID.
5. Central mostra a prática e **Estudar agora**. O cronômetro grava uma sessão ligada à tarefa/matéria; finalizar oferece concluir a tarefa separadamente, desmarcado por padrão. Não grava minutos apenas por concluir ou por chegar o horário.
6. Cronograma distingue a tarefa real da projeção do programa; a projeção abre a regra, sem criar um segundo bloco ou sessão. Horários avulsos continuam separados.
7. Se a meta impedir a próxima ocorrência, mostrar o motivo e abrir o programa para revisão. Se houver choque de horários ao gerar, conservar a tarefa sem horário e avisar; não inventar outra faixa.
8. Editar regra preserva a tarefa já criada. Pausar conserva histórico. Desfazer a tarefa isoladamente é recusado quando deixaria o programa sem sua referência.

As regras de precisão da meta e confirmação de exceções pertencem a [[../projetos/00 Sistema de projetos|Projetos]]. Campos e validações executáveis são compartilhados por frontend/backend; nenhuma recorrência depende de OpenAI.
