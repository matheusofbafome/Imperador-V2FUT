# Referências — estudos e cotidiano

Atualizado: 2026-11-24. Fontes oficiais consultadas para orientar organização; nenhuma conta, integração ou dado pessoal foi acessado.
O Windows XP permanece a identidade visual. As escolhas abaixo adaptam padrões funcionais, sem copiar marcas, assets ou interfaces.

## Fontes e decisão local

| Fonte oficial | Observação sustentada | Decisão do Gerenciador Neural |
|---|---|---|
| [MyStudyLife — tour](https://mystudylife.com/tour/) | Reúne disciplinas, horários, tarefas e calendário, com períodos definidos e conflitos acadêmicos. | Matérias próprias e cronograma semanal com início/fim, mantendo planejamento distinto da realização. |
| [Focus To-Do — produto](https://www.focustodo.cn/) | Combina timer de foco, tarefas e histórico de tempo. | Iniciar/pausar/retomar/finalizar uma sessão e registrar tempo real; a escolha por cronômetro crescente é nossa. |
| [RemNote — Flashcard Basics](https://help.remnote.com/en/articles/8663109-flashcard-basics) | Apresenta cartões com frente/verso e prática por repetição espaçada ou conjunto de conteúdo. | Não reconstruir esse ecossistema. Revisões aqui são tópicos com data e origem, sem algoritmo adaptativo. |
| [Habitify — Log Check In](https://habitify.me/onboarding-instruction/log-check-in) | Registro rápido e possibilidade de pular ocorrência. | Feito, Pular e Desfazer diretamente no dia; configuração separada. |
| [Daylio — produto](https://daylio.net/) | Registro de humor e atividades com consulta ao histórico. | Humor primeiro, contexto opcional e edição simples; nenhuma interpretação clínica. |

MyStudyLife, Habitify e Daylio foram reconferidos nesta revisão. Focus To-Do e RemNote preservam a pesquisa anterior para o recorte específico, sem justificar reconstruir seu ecossistema.
Não adotamos alegações de eficácia, preço, segurança, recomendação clínica ou disponibilidade como garantia do aplicativo.
Não há integração com qualquer desses produtos. OpenAI continua a única provedora de IA escolhida, fora do protótipo estático.

## Estudos: núcleo prático

- Módulos: Central, Matérias, Cronograma, Sessões, Revisões e Materiais.
- Cadastro simples, objetivo e projeto opcionais. Cursos/avaliações/biblioteca avançada não impedem começar.
- Cronograma finito por dias/horas/duração; conflitos locais preservam formulário até resolução.
- Sessão planejada não é realizada. Cronômetro mede trechos ativos e exclui pausas.
- Minicronômetro acompanha navegação sem reconstruir a tela a cada segundo.
- Salvar finalização grava uma vez. Cancelar mantém pausa; descartar não cria histórico.
- Revisão simples liga tópico à matéria/sessão; amanhã/7 dias são escolhas explícitas.
- Fonte canônica: [[../modulos/07 Estudos]], IDs S01–S19.

## Rotina: ações e identidade

- Módulos: Central, Hábitos, Sequências, Histórico, Inspiração e Revisão.
- Cadastro real de regra, marcação rápida e edição sem apagar passado.
- Rotina tem passos; hábito atual tem marcação binária. Quantidades são extensão futura.
- A ocorrência preserva regra + dia original ao adiar; gerar novamente não duplica.
- Sem rankings, culpa, dívida retroativa ou tarefas automáticas por ausência.
- Inspiração é opcional e distingue citações/reflexões; protótipo não usa acervo religioso real.
- Fonte canônica: [[../modulos/05 Rotina e espiritualidade]], IDs R01–R19.

## Saúde: check-in voluntário

- Módulos: Central, Registro, Histórico, Fatores e Privacidade. O registro começa por uma pergunta antes das opções.
- Energia/sono/notas opcionais; desconhecido não vira zero.
- Múltiplos registros no dia têm IDs e horários distintos; edição preserva o registro.
- Fator desmarcado significa não informado. Arquivar conserva histórico.
- Sem análise clínica, causalidade ou ajuste de tarefas por humor.
- Fonte canônica: [[../modulos/09 Saude e humor]], IDs H01–H13.

## Identidade visual e demonstração

- Tokens, shell, janelas e ícones XP permanecem em [[../visual/Sistema visual]].
- Páginas novas usam poucos painéis, ações textuais, foco visível e listas que se adaptam ao mobile.
- O protótipo de design usa fixtures fictícias em memória. A V1 em `frontend/` possui implementação e validação próprias; ver [[../../docs/PRIMEIRA_VERSAO]]. Esta referência não comprova cobertura persistente.
- Offline é consulta; contexto profissional não mostra dados pessoais.
- Revisão de código e teste puro não substituem verificação do protótipo integrado no navegador.
- Funções futuras ficam descritas na nota responsável, sem botões ativos que afirmem conclusão fictícia.

## Critérios mínimos revistos dos três subsistemas

### Estudos

Três prioridades: matéria/objetivo vinculados ao projeto; programa recorrente separado da execução; tempo realizado e revisão confiáveis. [MyStudyLife](https://mystudylife.com/tour/) documenta períodos, tarefas repetidas e timer. [Todoist](https://www.todoist.com/help/todoist/features/introduction-to-recurring-dates-YUYVJJAV) documenta frequências com início/fim. A integração abaixo é adaptação própria, não uma capacidade copiada integralmente desses produtos.

- Na etapa de um projeto sintético, capturar “Praticar idioma” e ativar Estudos. A flag revela matéria, objetivo, frequência, período e duração; horário somente quando houver bloco marcado.
- Salvar programa com ID próprio e vínculo `studyProgramId`; tarefa conserva identidade. Não espelhar a regra em um segundo cronograma editável concorrente.
- Hoje, Cronograma e tarefa abrem a mesma ocorrência. Gerar duas vezes não duplica. Cada repetição tem chave própria e origem, sem cobrar automaticamente todos os dias perdidos.
- Iniciar/pausar/finalizar usa o contexto da ocorrência; salvar/recarregar conserva somente trechos ativos. Concluir tarefa sem timer não cria sessão.
- Pausar/editar regra afeta futuras elegíveis; preserva realizado e alterações humanas. Meta B2 requer evidência independente: horas não certificam proficiência.
- Revisão guarda matéria, origem e data. Amanhã/7 dias continua escolha explícita; não alegar cálculo validado de retenção.

Aceitação prioritária: projeto → etapa → tarefa com flag → programa → ocorrência → sessão → histórico, conferindo IDs e zero dupla contagem. Fazer também a captura sem flag: não deve exigir campos acadêmicos. Materiais permanecem dentro da matéria; não adicionar biblioteca avançada como condição para estudar.

### Rotina

Três prioridades: agir hoje em um toque; regra/sequência/ocorrência distintas; revisar sem punição. [Habitify](https://habitify.me/onboarding-instruction/log-check-in) fundamenta check-in rápido e Pular; [Loop Habit Tracker](https://github.com/iSoron/uhabits) documenta regras flexíveis, lembretes, histórico e exportação.

- Criar hábito nos dias escolhidos → Feito → Desfazer → Adiar → regenerar: deve existir uma única ocorrência com dia original preservado.
- Alterar frequência futura não reescreve passado. Pausar regra não apaga check-ins já realizados.
- Rotina com passos permite acompanhar pendências; tempo decorrido não conclui a sequência.
- Revisão semanal fica curta dentro de Hábitos/Rotinas. Não importar pontuação de força de hábito, comparação social ou falha automática.
- Inspiração continua voluntária, com distinção de fonte e interpretação; descanso não gera dívida religiosa ou comportamental.

### Saúde

Três prioridades: humor sozinho é suficiente; histórico corrigível; resumo descritivo privado. [Daylio](https://daylio.net/) fundamenta registro curto. Sua [gestão de humores](https://daylio.net/faq/docs/daylio-faq/tutorials/create-and-manage-moods/) distingue arquivar opções e alterar o passado; seu [backup](https://daylio.net/faq/docs/daylio-faq/backup/backup-options/) inclui registros/configurações.

- Salvar somente humor → abrir histórico → editar o mesmo ID com fator → arquivar fator → conferir relação antiga → excluir/desfazer.
- Resumo informa período e quantidade de registros/dias; não confundir vários check-ins no mesmo dia com dias distintos.
- Campo vazio continua não informado. Não converter coincidências entre fatores/humor em causa, diagnóstico ou recomendação clínica.
- Trocar contexto descarta explicitamente o rascunho íntimo; nota pessoal não aparece no profissional. Rascunho fica somente na memória.
- Exportar e restaurar precisa preservar IDs, horários, fatores arquivados e relações. Download de JSON sozinho não prova recuperação.

## Licenças, incorporação e avaliação

[Loop publica o código sob GPLv3](https://github.com/iSoron/uhabits), em stack Android/Kotlin/Java; não é componente web pronto. Nenhum código foi incorporado. Antes de reutilizar, verificar licença, versão e arquivo. MyStudyLife, Habitify, Daylio, Focus To-Do e RemNote são referências funcionais; não há autorização derivada para copiar marcas, assets ou interface integral.

Preservar shell XP, texto curto, rótulos além de cores e teclado/mobile. Os percursos desta nota são critérios para executar no runtime real, inclusive salvar/recarregar/desfazer. Não provar IA, sincronização, permissões ou lembrete com app fechado a partir de demonstração local. Avaliação dos repositórios adicionais pedidos por Matheus está somente em [[Referencias - tarefas e projetos]].
