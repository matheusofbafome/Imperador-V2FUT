# Estudos

Estado: desenho e protótipo local com dados fictícios; persistência, backend e integrações não implementados.
Âmbito pessoal, área estudos. Visual: [[../visual/Sistema visual|Windows XP]]. Referências: [[../fluxos/Referencias - estudos e cotidiano]].

## Direção e navegação

O módulo começa pela ação de estudar. Cadastrar uma matéria, reservar horários e registrar o tempo realizado são os três fluxos centrais.
Cursos, avaliações, certificados, árvores extensas de conteúdo e sistemas de flashcards não são requisitos para começar.

| Aba | Conteúdo e ação principal |
|---|---|
| Central | Sessão em foco, horários do dia e acesso a revisões; Iniciar sessão. |
| Matérias | Nome, objetivo opcional e projetos vinculados; Nova matéria. |
| Cronograma | Semana e horários recorrentes; Montar semana. |
| Sessões | Tempo realizado por cronômetro ou duração manual informada; filtro por matéria e Revisar tópico. |
| Revisões | Tópicos abertos/encerrados, próxima data e reabertura; filtro por matéria. |
| Materiais | Referências e anotações por matéria; estudar, revisar, editar, arquivar e restaurar. |

A composição do espaço está em [[../sistemas/estudos/00 Sistema de estudos]]. Menu lateral e Iniciar oferecem esses módulos; o cronômetro global conserva a sessão em andamento.

Matéria tem ID próprio e pode servir a vários projetos pessoais/estudos ao mesmo tempo. Cada projeto continua sendo o registro de [[02 Projetos]].
Blocos aparecem em [[04 Calendario]] com o mesmo ID e abrem o horário correspondente.
Sessão realizada referencia matéria, tarefa e bloco opcionais, sem converter intenção em realização.

## Integração Tarefas → Estudos → Projetos

Uma ação como “Praticar inglês por 25 minutos” tem um único ID de tarefa, `studySubjectId` apontando à matéria Inglês e projeto principal opcional. O título não cria o vínculo por interpretação de palavras. O editor oferece a seleção explícita da matéria; backend confere proprietário, âmbito pessoal e compatibilidade dos projetos.

No detalhe, Matéria e Projeto são links para seus registros. Iniciar estudo abre o cronômetro com matéria e `taskId` preservados, além do plano quando existir. Finalizar registra uma sessão única com tempo ativo real, tópico e essas referências; a mesma sessão aparece em Estudos e nos contextos dos projetos, sem multiplicar minutos. A confirmação pode oferecer “Concluir tarefa vinculada”, desmarcada por padrão; escolher essa opção grava sessão e mudança da tarefa atomicamente. Sem essa escolha, a tarefa permanece como estava.

Concluir pelo Kanban muda a mesma tarefa vista no projeto, sem fabricar sessão. Vinte e cinco minutos planejados podem resultar em dezoito realizados; progresso de aprendizagem, certificação e conclusão do projeto continuam separados. Na cópia demonstrativa anterior havia vínculo indireto pelo horário; a V1 acrescenta a relação direta e verificável.

## Fluxo: cadastrar matéria

1. Nova matéria pede nome. Objetivo e vínculos com um ou mais projetos são opcionais.
2. Nome vazio ou repetido entre matérias ativas é recusado.
3. Salvar disponibiliza a matéria no início de sessão, cronograma e revisões.
4. Editar permite marcar/desmarcar projetos, preservando a matéria, seu ID, cronograma e sessões já realizadas.
5. Arquivar pede confirmação, mantém histórico e marca horários futuros sem realização como retirados, preservando os IDs. Matérias arquivadas podem ser consultadas/restauradas; restaurar não reativa séries automaticamente.
6. Uma sessão aberta impede arquivar sua matéria até ser finalizada ou descartada.

## Vínculos com vários projetos

- O editor oferece checkboxes de projetos pessoais/estudos, permitindo nenhum, um ou vários vínculos.
- Projetos profissionais não aparecem na seleção e são recusados também na validação de salvamento.
- `projectIds[]` é o conjunto canônico de IDs únicos. `project` espelha o primeiro ID apenas para compatibilidade local; não é um segundo vínculo independente.
- Ao adicionar vínculos, o primeiro projeto anterior permanece como referência legada se continuar selecionado. Ao remover todos, `projectIds=[]` e `project=''`.
- Os detalhes de matéria/horário mostram links para todos os projetos associados.
- Abrir um projeto pessoal a partir do recorte Estudos ajusta o contexto para Pessoal sem permitir travessia ao profissional.
- Sessões apontam para `subject`, não geram uma cópia por projeto. Uma sessão de 25 minutos continua sendo uma sessão de 25 minutos com dois vínculos.
- Totais gerais contam IDs de sessão uma vez. Um resumo por projeto pode mostrar o contexto associado, sem somar novamente o mesmo tempo entre projetos.
- Editar vínculos não muda tempo, ID, data ou bloco das sessões; não cria ou conclui tarefas/marcos automaticamente.

## Fluxo: montar o cronograma semanal

1. Escolher matéria e tópico, dias da semana, horário e duração.
2. Informar primeiro e último dia; o protótipo permite até oito semanas e sugere quatro.
3. Gerar somente datas válidas nos dias escolhidos; não criar sessões realizadas.
4. Comparar intervalos de estudo, rotina já materializada/projetada, tarefas e blocos pessoais. Um término às 10h30 permite começar outro bloco às 10h30. Salvar Rotina também verifica os planos de estudo.
5. Havendo sobreposição, mostrar data, horário e registro conflitante, preservando o formulário.
6. Salvar a série atomicamente e exibir todos os blocos na semana e no calendário comum.
7. Editar altera somente futuro sem realização; passado e blocos com histórico são preservados.
8. Retirar horários futuros conserva os registros com indicação de retirada e mantém as sessões já registradas. Série de uma sessão aberta não pode ser alterada.

Duração permitida no protótipo: 5–240 minutos; o bloco não atravessa meia-noite.
Conflitos verificados são locais; não há consulta a calendários externos nem promessa de disponibilidade real.
A série é finita e tem ID; cada ocorrência usa série + data como identidade estável.

## Fluxo: estudar com tempo real

1. Iniciar a partir de uma matéria, material, tópico de revisão ou bloco planejado.
2. O cronômetro começa em zero e mede o tempo decorrido, sem preencher automaticamente a duração planejada.
3. Pausar congela o tempo realizado; retomar abre novo trecho. Pausas não contam.
4. Só uma sessão pode ficar aberta. Ao navegar, o minicronômetro mantém acesso à sessão atual.
5. O contador atualiza seu próprio texto sem recriar telas ou apagar formulários.
6. Finalizar pausa e abre confirmação com duração realizada, tópico, nota opcional e próxima revisão opcional.
7. Salvar grava uma sessão uma vez; cancelar deixa a sessão pausada para retomar.
8. Descartar exige confirmação e não gera realização.

Planejado e realizado permanecem separados. Uma sessão de 7 segundos não vira 25 minutos porque seu bloco tinha essa duração.
A implementação local usa relógio monotônico; registros guardam segundos e vínculo ao bloco. A data do cenário continua fictícia.
Fechar/recarregar a página perde estado. Não há recuperação, execução após fechamento ou persistência deste protótipo.
Cronômetro não comprova aprendizagem, presença, certificação ou cumprimento de tarefa; nenhuma tarefa é concluída pelo tempo.

Em Sessões, **Registrar sessão** permite declarar matéria, tópico, data até hoje e minutos efetivamente realizados. A origem fica identificada como duração informada; não modifica o cronômetro, preenche automaticamente um bloco ou multiplica horas por vínculo de projeto.

## Fluxo: revisões simples

1. Adicionar tópico ou usar uma sessão já concluída como origem.
2. Escolher matéria, título e uma data a partir de hoje.
3. Abrir mostra tópico e origem; Estudar este tópico inicia uma sessão voluntária.
4. Depois de revisar, escolher rever amanhã, em sete dias ou encerrar.
5. Uma próxima data atualiza o mesmo ID; encerrar retira a revisão da agenda e conserva o tópico em Encerradas. Reabrir para amanhã reutiliza esse mesmo ID.

Os intervalos de 1 e 7 dias são escolhas explícitas, não algoritmo adaptativo ou prescrição de aprendizagem.
Não existe fila concorrente de tarefas obrigatórias: revisão é entidade própria; vínculo com tarefa futura será opcional e unívoco.
Não há flashcards, notas de memória, conectores RemNote/Anki ou criação automática de conteúdo neste fluxo.

## Materiais contextualizados

Materiais oferece título, matéria, referência textual opcional e anotação. Abrir mostra o contexto; Estudar inicia a sessão ligada ao material e à matéria; Agendar revisão reutiliza a fonte sem gerar outra revisão aberta do mesmo material. Arquivar/Restaurar não apaga sessões nem revisões existentes. O filtro por matéria atua sobre os mesmos registros.

Referência textual não significa leitura ou importação da fonte. Não há navegação externa, upload ou integração com RemNote; Conhecimento continua responsável pela biblioteca geral.

## Ações estáveis e alcance

| ID | Ação | Estado da entrega |
|---|---|---|
| S01 | Criar plano/cronograma | Série semanal local. |
| S02 | Vincular projetos | Seleção múltipla validada, links clicáveis e uma única matéria/histórico. |
| S03 | Planejar sessão | Blocos da série e detalhe no calendário. |
| S04 | Registrar estudo | Finalizar cronômetro ou registrar duração manual identificada. |
| S05 | Corrigir registro realizado | Previsto; sem controle ativo nesta revisão. |
| S06 | Concluir marco | Responsabilidade de Projetos. |
| S07 | Abrir material | Referência/anotação local por matéria; biblioteca geral pertence a Conhecimento. |
| S08 | Pausar/retirar plano | Retirar futuro sem apagar histórico. |
| S09 | Criar tarefa | Editor comum em Tarefas; atalho por matéria futuro. |
| S10 | Remover registro realizado | Previsto; descartar sessão aberta já funciona. |
| S11 | Criar curso | Extensão futura, fora do núcleo atual. |
| S12 | Criar/editar matéria | Cadastro, edição, arquivamento e restauração locais. |
| S13 | Tópicos/materiais | Cadastro local e vínculo opcional ao estudo/revisão; sem serviço externo. |
| S14 | Adicionar revisão | Tópico, matéria, origem e data. |
| S15 | Registrar revisão | Próxima data explícita ou encerramento. |
| S16 | Gerenciar avaliação | Extensão futura. |
| S17 | Navegar semana/submódulo | Consulta sem alterar registros. |
| S18 | Iniciar/pausar/retomar foco | Cronômetro real, uma sessão aberta. |
| S19 | Finalizar/descartar foco | Confirmação; grava somente ao salvar. |

## Estados e critérios de aceite

- Vazio oferece a próxima ação: cadastrar matéria, montar semana ou iniciar sessão avulsa.
- Offline permite consulta do que está carregado; bloqueia criação, edição e finalização. Não anuncia sincronização.
- Erros preservam rascunho; datas civis impossíveis são recusadas.
- Contexto profissional não expõe matéria, sessão, revisão nem minicronômetro pessoal.
- OpenAI não participa do cronômetro ou das recorrências. Uso futuro autorizado respeita o teto global de US$15/mês.
- Teclado, botões textuais e foco visível prevalecem. Semana se reorganiza no mobile sem arraste obrigatório.
- Aceitar cadastro → cronograma sem conflito → iniciar → pausar → retomar → finalizar → revisão ligada.
- Verificar pausa longa excluída, repetição sem duplicação e tempo realizado diferente do planejado.
- Verificar dois projetos na mesma matéria, edição/remoção dos vínculos sem alterar sessões, rejeição de projeto profissional e total único de tempo.
- Testes puros cobrem tempo, recorrência, datas e intervalos; navegação/teclado exigem revisão do protótipo integrado.

## Programa e prática na V1 em revisão

O fluxo canônico adicional está em [[../sistemas/estudos/00 Sistema de estudos#Da etapa à prática recorrente]]. A Central prioriza tarefas de estudo reais, diferencia horários avulsos e sessões realizadas e exibe impedimentos de meta/horário. O cronograma projeta programas sem materializar filas nem criar planos duplicados. A demonstração original permanece isolada; esta implementação é a V1 em `frontend/`.
