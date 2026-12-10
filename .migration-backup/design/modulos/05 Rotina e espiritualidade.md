# Rotina e espiritualidade

Estado: desenho e simulação local com dados fictícios. Sem cron real, acervo religioso importado, IA ou notificações externas.
Âmbito pessoal. Visual: [[../visual/Sistema visual|Windows XP]]. Referências: [[../fluxos/Referencias - estudos e cotidiano]].

## Direção e navegação

Uma lista curta de ações voluntárias. Criar um hábito não exige projeto, indicadores ou configuração avançada.

| Aba | Conteúdo e ação principal |
|---|---|
| Central | Ocorrências do dia e pendências explícitas; Feito, Adiar e Pular. |
| Hábitos | Regras simples de marcação; Novo hábito. |
| Sequências | Regras com passos; Nova sequência. |
| Histórico | Marcações e adiamentos, filtro por período e abertura da ocorrência. |
| Inspiração | Reflexão opcional, troca, favorito e ocultação. |
| Revisão | Resumo de sete dias com denominador explícito e conflitos locais. |

Central usa linhas; módulos aparecem no menu do espaço e Iniciar. Nome, horário/duração e ação ficam visíveis. Composição em [[../sistemas/rotina/00 Sistema de rotina]].
Hábitos e rotinas usam o mesmo calendário de ocorrências, com tipos distintos. Histórico não é uma segunda lista editável.

## Fluxo: criar hábito ou rotina

1. Informar nome, dias da semana e duração; horário é opcional.
2. Rotina pede passos, um por linha; no protótipo, até 12.
3. Descrição fica em Mais opções. Cadastro é real em memória, com ID próprio.
4. Salvar gera uma janela finita de sete dias e inclui ocorrências em Hoje e [[04 Calendario]].
5. Horários novos conferem estudo, rotina, tarefas e blocos pessoais na janela local de até oito semanas; intervalo sem horário não bloqueia agenda. Estudos também valida repetições de Rotina ainda não materializadas.
6. Editar preserva ID e registros passados. A ocorrência de hoje já criada conserva sua configuração; a alteração vale para o futuro.
7. Pausar marca futuro pendente como retirado, preservando IDs; Retomar revalida os horários antes de recuperar a janela sem duplicar identidades.
8. Arquivar retira a regra da lista ativa, conservando ocorrências e histórico. O filtro Arquivados permite Restaurar; a regra volta pausada, sem reagendamento implícito.

Hábito atual tem marcação binária. Quantidades, metas numéricas e recorrências compostas são extensões futuras. Revisão já mostra contagens operacionais de sete dias; não produz diagnóstico ou avaliação de desempenho.
Não criar tarefa global para cada hábito. Quando houver um vínculo futuro, preservar uma única identidade operacional.

## Fluxo: realizar, adiar ou pular

1. Hoje mostra cada ocorrência uma vez, com ações textuais.
2. Feito registra somente a ocorrência escolhida; rotina com passos exige marcar seus passos antes.
3. Pular é decisão explícita distinta de concluir e de não registrar.
4. Desfazer/reabrir retorna ao estado anterior sem alterar a regra.
5. Adiar muda data/horário da ocorrência; preserva ID, regra, originalDate e a duração original. Rejeita conflito ou término depois da meia-noite.
6. Atualizar hoje não recria a ocorrência adiada. A chave lógica é regra + dia original.
7. Histórico mostra o que foi marcado ou adiado, sem atribuir culpa ou pontuação moral. Desfazer recusa edição posterior ou horário ocupado depois da alteração.

O protótipo não gera atrasos retroativos ao abrir e não executa em segundo plano com a página fechada.
Dias futuros de uma rotina são planejamento. O app nunca presume que um passo aconteceu por passagem do tempo.

## Inspiração e fontes

- Aba opcional, sem competir com a lista diária. Protótipo usa somente reflexões autorais demonstrativas.
- Trocar, guardar e ocultar alteram apenas a preferência local; não criam tarefa ou enviam conteúdo. Mostrar inspiração restaura a seção quando desejado.
- Integração futura com o Tratado de Ifá preserva texto, referência, contexto e distinção entre citação e interpretação.
- Seleção automática poderá usar somente fontes autorizadas, sem inferir obrigação religiosa, merecimento ou estado espiritual.
- Ação diária automática futura será interna, identificável, limitada e reversível; sem autorização externa implícita.
- Não mostrar textos íntimos em âmbito profissional ou prévias externas.

## Ações e alcance

| ID | Ação | Estado da entrega |
|---|---|---|
| R01 | Nova rotina/hábito | Cadastro local completo. |
| R02 | Salvar regra | Valida nome/dias/duração e gera janela finita. |
| R03 | Editar repetição | Futuro; passado e ocorrência atual preservados. |
| R04 | Concluir ocorrência | Feito explícito; passos de rotina verificados. |
| R05 | Adiar ocorrência | Mantém identidade original e atualiza calendário. |
| R06 | Pular ocorrência | Estado distinto de feito. |
| R07 | Pausar/retomar | Suspende e retoma geração futura local. |
| R08 | Arquivar | Conserva IDs/histórico; filtro Arquivados e restauração pausada. |
| R09 | Trocar frase | Reflexão demonstrativa local. |
| R10 | Favoritar/ocultar | Preferências na própria Inspiração; sem painel religioso no Dashboard. |
| R11 | Abrir fonte | Acervo real e vinculação futura. |
| R12 | Criar tarefa a partir da reflexão | Futuro, sem criação automática neste módulo. |
| R13 | Desativar ação automática | Futuro, depende de automação real. |
| R14 | Temas e privacidade | Futuro, antes de fontes reais. |
| R15 | Desfazer automação | Futuro; marcações humanas já reversíveis. |
| R16 | Buscar biblioteca | Futuro. |
| R17 | Registrar quantidade | Futuro; marcação atual é binária. |
| R18 | Desfazer marcação | Local, sem alterar a série. |
| R19 | Revisar semana | Contagens com base por dia de origem e consulta de conflitos locais. |

## Estados, validação e aceite

- Sem regras, dia livre, pulado, feito e pausado são estados diferentes.
- Não registrar tarefa compensatória, fracasso, ranking ou dívida infinita pela ausência de marcação.
- Datas válidas, duração de 1–240 minutos e horário sem atravessar meia-noite.
- Offline bloqueia mutações e preserva consulta; nenhum aviso afirma sincronização.
- IDs dos passos e snapshots por ocorrência preservam a configuração que foi executada.
- Teclado e toque alcançam todas as ações sem arrastar ou depender de hover.
- Aceitar criar hábito → marcar → desfazer → adiar → atualizar hoje sem duplicar → consultar histórico.
- Aceitar criar rotina → marcar passos → concluir → editar regra sem apagar execução.
- Regra, identidade e calendário usam código determinístico. Novas ocorrências automáticas dependem da disponibilidade da Atena; consulta e marcação manual de ocorrências existentes permanecem disponíveis. OpenAI é o único provedor, sob teto global de US$15/mês.
