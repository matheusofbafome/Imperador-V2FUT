# Função: estudos

Herdar as instruções do frontend. Especificação canônica: `design/modulos/07 Estudos.md`; referências: `design/fluxos/Referencias - estudos e cotidiano.md`.

- Priorizar o fluxo matéria → cronograma semanal → estudar → registrar tempo real → revisão simples.
- Submódulos na navegação esquerda: Central, Matérias, Cronograma, Sessões, Revisões e Materiais. Preservar a identidade XP aprovada.
- Cadastro de matéria precisa funcionar, com ID, nome único ativo, objetivo e vínculos com vários projetos opcionais, edição e arquivamento.
- Uma matéria pode vincular vários projetos pessoais/estudos. `projectIds[]` é canônico e sem duplicatas; `project` espelha o primeiro apenas para compatibilidade.
- Seleção múltipla deve ser clara, com links para cada projeto na matéria/plano; rejeitar projetos profissionais no salvamento.
- Editar vínculos preserva matéria, cronograma e sessões. Sessão aponta para `subject`; nunca clonar nem multiplicar horas pelo número de projetos.
- Totais gerais deduplicam por ID de sessão; recortes por projeto são visões do mesmo histórico.
- Não exigir curso, instituição, avaliações ou árvore de materiais para começar a estudar.
- Série semanal finita tem dias, hora, duração e período; ocorrências têm IDs estáveis por série/data.
- Conferir conflitos por intervalos; término igual ao próximo início é permitido. Não afirmar consulta a calendários externos.
- Plano e realização são entidades distintas. Calendário referencia o bloco original; histórico referencia a sessão.
- Cronômetro é parte do núcleo: iniciar, pausar, retomar, finalizar com confirmação e descartar sem registro.
- Usar tempo realmente decorrido, excluindo pausas; nunca preencher realização com a duração planejada.
- Uma sessão ativa por vez; navegação preserva estado e minicronômetro sem re-render periódico de formulários.
- Salvar finalização é idempotente. Cancelar confirmação deixa sessão pausada, não cria histórico.
- Tempo não prova aprendizagem ou certificação e não conclui tarefa, marco ou avaliação automaticamente.
- Revisão é tópico + matéria + origem opcional + data escolhida. Intervalos 1/7 dias são decisões explícitas, sem algoritmo adaptativo.
- Não reconstruir um ecossistema de flashcards nem simular integração com RemNote/Anki.
- Arquivar matéria/retirar série preserva passado e registros realizados; sessão aberta impede mudança incompatível.
- Preservar IDs S01–S17; S18/S19 identificam o ciclo do cronômetro. Recursos futuros ficam declarados na nota responsável.
- Contexto profissional não mostra dados pessoais ou minicronômetro. Offline só consulta, sem mutações anunciadas como salvas.
- Medição de tempo, salvamento e revisão manual continuam disponíveis sem IA. Novas práticas automáticas dependem do diagnóstico autenticado de disponibilidade da Atena; indisponibilidade ou saldo esgotado suspendem a geração. A primeira tarefa preenchida explicitamente junto ao programa é salvamento manual. Teto de IA continua global, US$15/mês.
- A V1 em `src/runtime/` usa o gateway de persistência e contratos do backend. O protótipo original continua isolado, com dados fictícios e memória temporária. Nenhum dos fluxos comprova geração com a janela fechada.
- Aceite: nova matéria disponível no seletor → semana sem sobreposição → pausa excluída → duração real salva → revisão ligada sem duplicar.

## Programa ligado ao projeto

- Fonte funcional: `design/sistemas/estudos/00 Sistema de estudos.md`; contrato semântico compartilhado em `contratos/context.mjs` na raiz. Não manter outra implementação das regras de meta/ocorrência.
- Tarefa pode vincular matéria existente ou criá-la por flag. Repetição optativa gera programa + primeira tarefa na mesma transação; programa mantém matéria/projeto/etapa e dias/duração próprios.
- Dias úteis e Todos os dias são escolhas explícitas. Título “diário” não autoriza inferir dias.
- Uma próxima tarefa aberta por programa, sem fila de dias perdidos. Projeções no cronograma não materializam tarefas nem duplicam `study_plan`.
- Central apresenta prática real e ação de iniciar antes dos programas; distingue práticas, horários avulsos e sessões realizadas. Iniciar preserva `taskId`; concluir tarefa não inventa minutos.
- Conflito de horário e parada por meta precisam aparecer na Central/detalhe. Retirar horário não pode ser silencioso. Revisão do programa oferece alterar período/horário ou pausar.
- Edição conserva a identidade da ocorrência e seu histórico. Desfazer isolado não pode apagar tarefa referenciada pelo programa; pausar/cancelar preserva vínculos.
