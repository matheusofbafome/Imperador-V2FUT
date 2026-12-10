---
tipo: contrato_funcional
estado: desenho_e_simulacao_local
atualizado: 2026-11-24
---

# Acompanhamentos e plano do dia

Dois fluxos para transformar contexto em próxima ação, sem encher o calendário nem pedir confirmação para cada tarefa autorizada. Contratos usados por [[modulos/01 Dashboard]], [[modulos/03 Tarefas]], [[modulos/05 Rotina e espiritualidade]], [[modulos/10 Notificacoes]] e [[Motor de IA]].
Visual XP preservado. A implementação de produção e a OpenAI continuam futuras; o protótipo usa regras locais declaradas, dados fictícios e estado em memória.

## 1. Acompanhamento: esperar sem perder o assunto

Exemplo fictício: “Acompanhar retorno sobre documentos”. Matheus escolhe verificar a cada dois ou três dias; pode informar uma data esperada para resposta sem transformar essa expectativa em prazo rígido.
O acompanhamento é a regra/contexto persistente. A tarefa “Verificar retorno sobre documentos” é a próxima ação executável, criada somente quando chega o dia e a política permite. Notificação e calendário apontam para essa mesma tarefa.

| Dado | Regra |
|---|---|
| ID / assunto | Identidade estável e nome obrigatório; mesmo assunto não implica mesmo ID |
| Âmbito / área / projeto | Pessoal ou profissional, área e projeto opcional compatíveis; estudos continua pessoal |
| Intervalo | Inteiro de 1 a 30 dias; atalhos visíveis de 2 e 3 dias |
| Próxima verificação | Data civil no fuso do perfil; é o gatilho, não um prazo de entrega |
| Data esperada | Opcional, separada de próxima verificação e prazo rígido; ultrapassá-la não encerra o acompanhamento |
| Estado | Ativo, pausado ou resolvido; retomada é ação explícita |
| Tarefa aberta vinculada | Zero ou um task_id por acompanhamento; guardar histórico das verificações, sem fila futura |
| Última verificação | Dia e resultado relatados, com observação opcional; não inferir resposta de terceiros |
| Estimativa / capacidade | Estimativa editável quando conhecida; política diária usa capacidade declarada e limite de novas ações |
| Motivo de espera | Próxima data ainda não chegou, tarefa aberta, pausado, capacidade insuficiente ou contexto ambíguo |

Não exigir prazo rígido, data esperada, projeto ou texto longo para cadastrar. Primeira tela: assunto, intervalo e próxima verificação. Data esperada e contexto ficam em “Mais detalhes”.

## 2. Quando a tarefa é criada

1. Ao abrir o dia, salvar mudança relevante ou executar o job de produção, ler o acompanhamento ativo e sua versão.
2. Se próxima verificação ainda não chegou, manter somente a regra. Não pré-criar tarefas de amanhã, da semana ou de todo o mês.
3. Se já existe tarefa aberta vinculada, reutilizar o ID. Atraso, nova revisão, título parecido ou mudança de tela não justificam uma cópia.
4. Verificar âmbito, dados suficientes, dependências e política de capacidade. Considerar compromissos fixos e tarefas já planejadas no dia.
5. Criar somente uma tarefa interna permitida: sem prazo inventado (`date=''` no protótipo), dia planejado igual ao dia avaliado e vínculo com o acompanhamento.
6. A criação não precisa de aprovação individual quando a política já permite esse tipo de ação. Motivo curto e Desfazer ficam acessíveis.
7. Persistir criação e vínculo atomicamente; restrição de unicidade para tarefa aberta + chave da verificação tornam reexecuções e sessões concorrentes idempotentes.
8. Aviso deriva da tarefa criada, com sua identidade. Se ela já existe, atualizar sua apresentação; não criar outra tarefa para produzir uma notificação.

Capacidade segue a política salva, não humor inferido. Usar tempo disponível declarado menos blocos protegidos e tarefas planejadas; ações sem duração conhecida não ganham horário inventado. Limite de novas tarefas e estimativa padrão, se usados, precisam aparecer como preferências do aplicativo, não como “tempo livre detectado”.
Sem informação suficiente para planejar, manter a verificação elegível com motivo “Capacidade a definir”, ou uma sugestão sem horário conforme a autonomia escolhida. Isso não bloqueia tarefas manuais nem exige preencher um questionário diário.
Após vários dias sem abrir, avaliar o estado atual e gerar no máximo a próxima ação devida; não recuperar cada intervalo perdido como dívida.

## 3. Verificar, adiar e encerrar

| ID / ação | Efeito atômico | O que permanece |
|---|---|---|
| AC01 Criar/editar acompanhamento | Salva contexto, intervalo e próxima verificação | Sem tarefa futura automática e sem prazo obrigatório |
| AC02 Avaliar agora/dia | Executa elegibilidade e reutiliza ou cria um task_id | Sem pular capacidade, estado ou unicidade |
| AC03 Verifiquei / Sem novidade | Registra verificação, conclui tarefa atual e define próxima verificação = dia verificado + intervalo | Acompanhamento ativo; expectativa e prazo externo preservados |
| AC04 Resolvido | Marca acompanhamento resolvido e encerra a tarefa de verificação ainda aberta | Histórico, contexto e resultado relatado |
| AC05 Pausar / retomar | Pausa novas gerações; retomar reavalia a próxima verificação | Tarefa já existente não é concluída nem apagada por inferência |
| AC06 Adiar verificação | Troca próxima data; se houver tarefa aberta, muda apenas seu dia planejado | Mesmo task_id, intervalo e data esperada |
| AC07 Abrir tarefa/contexto | Abre registro específico e permite voltar | Mesmo ID nas vistas, sem operação externa |
| AC08 Desfazer operação | Restaura estado anterior quando versões ainda compatíveis | Edições posteriores protegidas, nunca sobrescritas silenciosamente |

“Verifiquei” é uma ação humana explícita. Sem novidade significa que a checagem ocorreu, não que uma resposta chegou. Permitir observação curta, sem exigir justificativa para cada execução.
Concluir a tarefa vinculada pela lista geral registra a verificação realizada e agenda a seguinte; não marca o assunto resolvido. O controle deve informar “Concluir verificação” para tornar esse efeito claro.
Reabrir uma verificação histórica respeita a unicidade: se já há outra tarefa aberta, abrir a atual em vez de produzir duas; desfazer a conclusão reverte a programação somente quando a versão ainda é compatível.
Cancelar ou arquivar a tarefa não comprova verificação: pausar a geração vinculada e oferecer retomar/adiar, evitando recriar indefinidamente uma ação descartada.
Pausar mantém eventual tarefa aberta acessível e pode retirá-la do plano automático; não a transforma em concluída. Resolver encerra o ciclo por decisão explícita, sem afirmar que houve contato ou resposta externa.
Adiar aviso em [[modulos/10 Notificacoes]] muda apenas o lembrete. AC06 adia a própria verificação; os dois controles têm rótulos distintos.
Mudança de intervalo altera a programação futura exibida; não recria a tarefa aberta. Se existir verificação realizada, sugerir próxima data a partir dela, sem mover silenciosamente a data escolhida manualmente.
Texto como “enviar mensagem” pode virar uma tarefa interna; o aplicativo não envia a mensagem por ter criado ou concluído essa tarefa.

## 4. Meu dia: “Como será seu dia?”

Campo opcional no [[modulos/01 Dashboard]] para informar contexto do dia, seguido de **Organizar meu dia**. Não há chat, histórico de conversa ou obrigação de responder antes de usar o aplicativo.
Exemplo fictício: “Tenho 40 minutos livres entre 18h e 19h. Revisar documento por 20 minutos e praticar inglês por 20. Deixar a revisão do orçamento para amanhã.”
Salvar/enviar o texto dispara uma revisão; digitação, foco no campo e navegação não enviam conteúdo. Limitar contexto ao dia/âmbito, registros pertinentes e fontes permitidas.

1. Interpretar somente ações e restrições reconhecidas; separar fatos informados, preferências e trechos ambíguos.
2. Buscar tarefas existentes por identidade/contexto. Título parecido não autoriza unir registros; havendo dúvida, oferecer seletor da tarefa.
3. Montar operações tipadas: criar tarefa, criar bloco ou replanejar dia/bloco flexível de um ID existente. Relacionar acompanhamento à sua tarefa antes de propor criação.
4. Usar horário explícito ou encaixe somente dentro de janela declarada e livre. Tarefa sem duração suficiente para encaixe fica sem horário ou pendente.
5. Preservar prazos rígidos, eventos fixos, sessões já marcadas, blocos protegidos e decisões manuais. Não mover compromisso para “abrir espaço”.
6. Mostrar resultado compacto: “2 tarefas · 1 bloco · 1 ajuste”, com nome, antes → depois e motivo por item. Campos/seleção editáveis; ambiguidade fica em “A definir”.
7. Aplicar a seleção conforme a autonomia escolhida; confirmar efeitos reais com Abrir e Desfazer. Não pedir confirmação novamente para cada operação já autorizada.

## 5. Prévia, autonomia e reversão

| Modo | Comportamento |
|---|---|
| Prévia | Interpretar e mostrar operações; Aplicar executa a seleção de uma vez |
| Criar internas | Criar automaticamente tarefas claras dentro dos limites; mudanças de agenda continuam como proposta |
| Criar + planejar flexíveis | Além de criar, reservar/replanejar blocos elegíveis dentro de janela e capacidade declaradas; resumo com Desfazer |

A escolha de modo é autorização persistente para esse escopo, não uma caixa de confirmação a cada tarefa. Todos os modos conservam controle manual, rótulo de ação automática, limite de capacidade e possibilidade de pausar.
Bloco flexível é o explicitamente elegível à automação. Ter data ou estar aberto não torna compromisso flexível. Sessões marcadas e intervalos protegidos são excluídos da mudança automática.
Replanejamento altera `plannedDate` ou início/fim do bloco, nunca a data de prazo. Se o novo plano ultrapassa prazo rígido, mostrar conflito e manter como pendência; não aplicar silenciosamente.
Texto ambíguo não vira dado confirmado. “Hoje está difícil” não define horas livres, saúde ou estado emocional; “mais tarde” não vira um horário arbitrário.
A prévia guarda plan_id, versão do contexto/política e operações com IDs. Aplicar de novo não cria outra tarefa/bloco. Texto sem mudança relevante reutiliza o plano válido ou mostra os resultados já aplicados.
Antes de aplicar, revalidar versões, âmbito, capacidade, conflitos e acompanhamento aberto. Mudança concorrente invalida somente a proposta desatualizada; conservar o texto e explicar o campo que exige revisão.
Desfazer usa o lote aplicado e valores anteriores: remove somente criações ainda intactas e reverte campos que não mudaram depois. Tarefa já concluída/editada não é apagada; apresentar conflito e manter trabalho posterior.
Não registrar tarefa como feita porque foi planejada, não converter bloco em sessão realizada e não publicar eventos externos.

| ID / ação | Efeito | Conexão |
|---|---|---|
| PD01 Salvar contexto do dia | Guarda dia/âmbito/texto e inicia revisão | Política e contexto autorizado |
| PD02 Ver/editar prévia | Seleciona operações, duração, horário ou alvo existente | Mesmo plan_id, operações versionadas |
| PD03 Aplicar plano | Executa operações válidas, sem duplicação | Tarefas, calendário e avisos derivados |
| PD04 Desfazer plano | Reverte efeitos ainda compatíveis | Mesmo lote; preserva edições posteriores |
| PD05 Alterar autonomia | Define modo e limites persistentes | Trabalhos futuros; não reaplica lotes antigos |
| PD06 Resolver pendência | Informa apenas o dado faltante ou exclui a proposta | Revalida sem recomeçar o texto inteiro |
| PD07 Simular outro dia | Troca referência explícita da demonstração local | Não altera relógio do computador nem programa jobs reais |

## 6. Estados e limites de inteligência

Carregando/analisando preserva texto; vazio aceita cadastro simples; erro conserva rascunho. Offline permite consulta e bloqueia aplicação. Conflito conserva alterações atuais; capacidade insuficiente explica o impedimento sem esconder a tarefa. Pausado e sem novidade são estados legítimos, sem punição visual.
OpenAI é a única IA, com o nome Atena e processamento no backend, sob teto de US$15/mês (admissões até US$13,50 + margem de US$1,50). Indisponibilidade ou saldo esgotado suspende novas automações. Regras continuam validando datas, unicidade e capacidade; operações manuais, consulta, exportação e avisos existentes permanecem disponíveis.
O protótipo usa parser conservador local: frases/tarefas e horários explicitamente reconhecidos. Não afirmar compreensão livre, previsão de comportamento, monitoramento do SO ou sincronização com agenda externa.
Simular outro dia serve para avaliar elegibilidade: referência visível, nenhuma fila de ocorrências futuras. Repetir o dia conserva a mesma tarefa aberta; voltar no calendário não apaga verificações.
Cobertura do código precisa ser conferida separadamente. Esta nota define critérios; a presença de um botão desenhado não comprova produção ou execução com a página fechada.

## 7. Critérios verificáveis

1. Cadastrar acompanhamento sem prazo e sem data esperada; antes de vencer a verificação não existe tarefa derivada.
2. No dia devido, duas avaliações criam uma tarefa aberta; notificações e Hoje abrem esse mesmo ID, com prazo vazio.
3. Avançar vários intervalos mantendo a tarefa aberta não cria cópias. Capacidade insuficiente deixa motivo visível e nenhum bloco fictício.
4. Sem novidade conclui a verificação, mantém acompanhamento ativo e calcula próxima data pelo intervalo; data esperada ultrapassada permanece apenas expectativa.
5. Resolver/pausar impede nova geração; adiar verificação reaproveita a tarefa; adiar aviso não altera a programação.
6. Contexto do dia reconhecido gera prévia editável; item ambíguo permanece pendente. Nada é enviado durante digitação.
7. Replanejar tarefa existente mantém seu ID/prazo; nenhuma sessão marcada, bloco protegido ou compromisso fixo é deslocado.
8. Aplicar duas vezes não duplica; Desfazer reverte o lote intacto e conserva edições posteriores.
9. Modo automático executa internas elegíveis sem aprovação repetida; limites de capacidade, contexto e custo continuam obrigatórios.
10. Offline, IA indisponível e orçamento esgotado não geram efeitos parciais indevidos nem impedem uso manual.
