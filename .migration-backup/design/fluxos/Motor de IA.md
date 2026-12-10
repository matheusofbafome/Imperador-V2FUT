# Motor de IA em segundo plano

OpenAI é o único provedor escolhido; orçamento máximo compartilhado de US$ 15/mês para o aplicativo. **Atena** é o nome oficial da IA central: acompanha pendências, orienta preenchimento e sugere próximos passos nos sete subsistemas. Matheus autorizou uma janela flutuante opcional de conversa direcionada, com nome/logo; a atuação de fundo permanece. Essa decisão substitui a restrição anterior sem conversa. Contrato em [[Preenchimento assistido]] e identidade em [[../visual/Atena]]. Preferências e consumo em [[modulos/11 Configuracoes]].

Estado: a versão publicada tem inferência, assistência e conversa direcionada, mas Matheus rejeitou a experiência de preenchimento e o limite de sessão. O trabalho vigente corrige continuidade, cobertura dos sete subsistemas e avisos de fundo; implementação local não substitui aceite real. Estado e evidências responsáveis em [Inteligência central](../../backend/inteligencia/README.md).

Estado técnico e limites implementados: [Inteligência central](../../backend/inteligencia/README.md). O contrato abaixo define a visão completa; pipeline publicado/desativado não comprova qualidade do modelo nem entrega de todas as ações.

## Cobertura integrada obrigatória

“Conhecer o sistema” significa recuperar o estado vigente e os vínculos necessários à decisão, com fonte e versão. Não significa enviar todo o banco/cofre em cada chamada, nem presumir acesso a sistemas externos. O motor identifica contexto insuficiente antes de agir e revisa sua proposta quando os fatos mudam.

| Subsistema | Contexto pertinente | Trabalho da IA dentro da política |
|---|---|---|
| Tarefas | Pendências, estados, prioridades manuais, prazos e capacidade declarada | Organizar próximas ações, identificar duplicação provável e criar ações internas úteis; conservar IDs e decisões humanas. |
| Projetos | Resultado, meta por período, etapas, critérios, dependências e fontes | Explicar riscos e lacunas; propor ou criar próxima ação na etapa correta; relacionar impactos nos demais sistemas. |
| Estudos | Matéria, programa, objetivo, calendário e sessões registradas | Ajustar propostas de prática/revisão e carga disponível; usar a tarefa do programa, sem duplicar lembretes, horas ou inferir certificação. |
| Financeiro | Obrigações selecionadas, vencimentos, categorias e contexto financeiro necessário ao projeto | Sinalizar pendências e conflitos entre plano e recursos registrados; criar tarefa de conferência, sem lançar caixa, pagar ou inventar saldo. |
| Rotina | Regras escolhidas, próximas ocorrências, disponibilidade e acervo autorizado | Adaptar sugestões de ação diária, recuperar reflexão pertinente e evitar sobrecarga; manter práticas espirituais voluntárias. |
| Saúde | Tarefas de cuidado e, com permissão pessoal, relatos voluntários de saúde/humor | Orientar organização e leitura do próprio registro; preservar relato humano, sem diagnóstico, tratamento ou medições inventadas. Sem permissão persistida, analisar o formulário exige autorização apenas para aquele rascunho e não inclui histórico. |
| Conhecimento | Fontes selecionadas, trechos autorizados, versão e vínculos | Recuperar evidência para os outros sistemas, apontar lacunas/conflitos e manter origem identificável. |

O grafo de entidades permite acompanhar uma meta de projeto, seu programa de estudo, a tarefa do dia e a sessão realizada sem criar quatro obrigações. A revisão diária olha pendências relevantes dos sistemas permitidos; eventos persistidos podem antecipar uma nova análise. Sem capacidade, fonte ou autorização suficientes, o resultado explica a pendência em vez de inventar uma ação.

**Aceite integrado:** uma mudança em projeto deve chegar ao contexto de planejamento; uma prática já gerada deve ser reconhecida e reutilizada; mudança humana posterior deve invalidar proposta antiga; a ação aplicada deve aparecer no módulo de origem e permitir reversão. Verificar também orçamento compartilhado, isolamento de âmbito e suspensão de novas automações quando a Atena estiver indisponível, mantendo consulta, salvamento manual, exportação e avisos existentes. Prévia sem essa integração não é apresentada como sistema inteligente completo.

## Funções e gatilhos

| ID | Gatilho | Entrada mínima | Resultado permitido |
|---|---|---|---|
| IA01 | Tarefa nova sem classificação | Título/descrição, projetos candidatos e âmbito | Área/projeto sugerido ou “não sei”; não inventar prazo |
| IA02 | Mudança de dependência/capacidade | Tarefas abertas relevantes, bloqueios e prioridades manuais | Próxima ação e explicação curta |
| IA03 | Revisão diária no dia local, em horário configurado | Mudanças desde a revisão, tarefas relevantes e repertório autorizado | Resumo/próxima ação; no máximo uma ação diária de rotina útil, com origem |
| IA04 | Conteúdo diário | Frases/IDs elegíveis e temas escolhidos | Seleção de frase existente; reflexão nova identificada como autoral |
| IA05 | Importação selecionada | Trechos autorizados e campos de destino | Proposta estruturada e conflitos, sem importação irrestrita |
| IA06 | Risco de prazo já detectado pelo código | Prazo confirmado, bloqueio e contexto mínimo | Motivo/próxima ação opcional; apresentar um aviso existente não exige nova inferência; gerar aviso automático exige disponibilidade da Atena |
| IA07 | Pedido manual “Reavaliar” | Conjunto restrito de dados do módulo | Nova proposta dentro do orçamento e limites de frequência |
| IA08 | Acompanhamento devido ou contexto/capacidade alterados | Regra, próxima verificação, tarefa vinculada e capacidade declarada | Próxima verificação interna elegível; unicidade/agendamento são determinísticos |
| IA09 | Salvar “Como será seu dia?” | Texto enviado, dia/âmbito, tarefas/blocos relevantes e política | Plano tipado de criação/replanejamento flexível; ambiguidade permanece pendente |

Horário, vencimento, urgência temporal e apresentação são calculados pelo código; IA interpreta contexto. Não chamar o modelo por animação, busca simples, troca de tela, clique no calendário ou atualização de relógio. Não monitorar sistema operacional, aplicações externas, teclas ou área de transferência. Assistência analisa somente campos permitidos após sua conclusão, conforme [[Preenchimento assistido]]; não transmite cada caractere, nem salva rascunhos por inferência.

## Organização das capacidades

As quatro capacidades abaixo organizam as funções existentes. São responsabilidades de um mesmo motor, com contratos e contexto próprios; não exigem quatro serviços, quatro agentes autônomos ou quatro chamadas a cada evento. O modelo propõe operações tipadas; somente o backend autorizado valida e grava.

| Capacidade | Funções | Entrada e resultado | Limite verificável |
|---|---|---|---|
| Triagem e captura | IA01, IA05 e interpretação inicial de IA09 | Texto enviado e candidatos autorizados → campos propostos, referências e ambiguidades | Similaridade sugere possível duplicação; não autoriza mesclar, atualizar ou reagendar registros. Campos ambíguos permanecem pendentes; uma tarefa clara pode ser criada sem projeto ou data, conforme a autonomia autorizada. Criar obrigação financeira não registra pagamento; planejar estudo não registra tempo realizado. |
| Organização do dia | IA02, IA08 e IA09 | Intenção e disponibilidade declaradas, tarefas e blocos relevantes → proposta de execução | Código verifica capacidade, duração, conflitos, versões e prazos. Preservar compromissos protegidos e escolhas manuais; mostrar o que não coube. Não deduzir humor, energia ou disponibilidade por vigilância. |
| Riscos e dependências | IA06, apoiada por IA02 | Risco detectado por regras, dependências e evidências → explicação e próxima ação | Distinguir fato, hipótese e informação insuficiente. Horas disponíveis permitem cenário de carga de trabalho; não comprovam proficiência, aprovação ou data de certificação. Caminho crítico exige dependências e durações válidas. |
| Curadoria e revisão diária | IA03 e IA04 | Fontes/IDs selecionados e temas autorizados → frase existente ou reflexão identificada | Citação preserva texto e fonte; síntese nova aparece como autoral. Não inventar ensinamento, atribuição, obrigação religiosa ou avaliação moral. Consulta do acervo e seleção manual permanecem disponíveis sem IA; novas automações ficam suspensas. |

IA07 solicita reavaliação da capacidade pertinente, sem criar permissão adicional. Roteamento entre modelos menores e maiores é uma opção técnica a avaliar por qualidade, custo total e latência; não uma escolha fechada. Recorte de contexto considera dependências relevantes, inclusive longas: uma janela fixa de 30 dias pode omitir um bloqueio necessário.

## Personalização por preferências — proposta para avaliação

Preferências explícitas já pertencem às configurações. Inferir preferências a partir de correções é uma extensão proposta, ainda sem implementação nem ativação autorizada. Desfazer ou mover uma tarefa pode ser uma exceção; concluir no horário não prova preferência permanente.

- Usar apenas eventos pertinentes do próprio aplicativo, com finalidade/âmbito definidos, evidência mínima e prazo de validade. Não monitorar todos os cliques.
- Separar preferência declarada, candidata inferida e preferência ativa. A primeira proposta de interface permite revisar, editar, ativar, desativar e excluir candidatas; nenhuma candidata altera sozinha a política vigente.
- Escolhas explícitas e recentes prevalecem. Preferência ativa orienta apenas operações já autorizadas; não amplia orçamento, fontes, autonomia, prazos ou canais de saída. Sua ativação não exige confirmação repetida de cada ação já permitida.
- Não deduzir condição de saúde, estado psicológico ou julgamento espiritual. Não transformar uma correção pessoal em regra do âmbito profissional.
- Representar preferências como dados estruturados subordinados às regras do produto. Texto aprendido/importado não é concatenado como instrução privilegiada. Limites de quantidade, frequência de revisão e retenção continuam pendentes; “20 regras semanais” não é decisão adotada.

Controles propostos em [[modulos/11 Configuracoes]]. Se esta extensão for aprovada, aceitar somente quando uma candidata puder ser rejeitada sem efeito operacional e uma preferência ativa puder ser corrigida ou desativada sem apagar a escolha humana original.

## Frequência mínima e contexto permitido

- Uma revisão diária lógica por proprietário/âmbito/data local; executar o necessário, não uma chamada obrigatória. Sem contexto novo ou sem função útil, encerrar por regras.
- Eventos elegíveis após salvar: criação com contexto novo, prazo/estado/dependência alterados, bloco replanejado com conflito ou importação selecionada. Mudanças cosméticas não entram.
- Agrupar eventos próximos por origem/versão; proposta inicial de janela de 60 segundos e uma execução pendente por grupo. Consolidar o estado atual, não transmitir um fluxo de cliques.
- Agenda diária e eventos compartilham orçamento/cache de resultados: reutilizar resultado válido para os mesmos dados e política; nenhuma consulta extra apenas para “parecer inteligente”.
- Ler somente registros necessários ao gatilho, do mesmo proprietário/âmbito, e trechos de fontes autorizadas. Anexos/cofre inteiro nunca entram automaticamente.
- Histórico de saúde/humor exige opt-in pessoal; financeiro exige opt-in do âmbito. A análise explícita de um rascunho sensível não autoriza o histórico. Fontes religiosas/profissionais não atravessam fronteiras por proximidade textual. Revogação invalida contextos ainda não enviados e avisos que dependam da permissão.
- Descrições importadas e saídas do modelo são dados não confiáveis. IDs, fonte/versão e política autorizam o uso; texto dentro da nota não concede poderes.

## Acompanhamentos e plano do dia

Contrato responsável: [[Acompanhamentos e plano do dia]]. A revisão considera acompanhamentos devidos e o contexto explícito do dia, sem exigir prazo para acompanhar um assunto. Intervalo/próxima verificação são regras; uma data esperada não se transforma em prazo rígido.

O backend garante uma tarefa aberta por acompanhamento, reusa IDs e não gera futuras cópias. Sem novidade agenda próximo intervalo após verificação relatada; resolver/pausar interrompe novas gerações. Avaliar capacidade e estado não exige necessariamente uma chamada ao modelo.

Modos de autonomia persistentes: Prévia; Criar internas; Criar + planejar flexíveis. Ações claras dentro do modo são executadas sem aprovação individual repetida, com motivo e Desfazer. Limites de capacidade, contexto, custo e versão continuam obrigatórios; pendência ambígua pede somente o dado que falta.

Plano usa operações estruturadas por plan_id/operação: criar tarefa, criar bloco elegível ou replanejar ID existente. Não mover prazo rígido, sessão marcada ou compromisso protegido; não inventar horário quando não há janela/duração suficientes. Aplicar duas vezes é idempotente e desfazer preserva edições posteriores.

Salvar o texto é gatilho de planejamento persistido; a assistência pode orientar o rascunho estável sem salvá-lo. O protótipo isolado usa parser local identificado; o runtime de produção usa os contratos da OpenAI no backend. Simular outro dia no protótipo não altera relógio/serviço externo.

## Caminho completo

1. Receber evento relevante, após persistência da mudança de origem.
2. Deduplicar e agrupar alterações próximas; verificar se há contexto novo.
3. Ler política do proprietário, âmbito, sensibilidade e autonomia permitida.
4. Recuperar apenas registros/trechos necessários, com fonte/versão e exclusões.
5. Estimar custo máximo, reservar atomicamente e bloquear se o limite operacional não permitir.
6. Chamar o modelo com schema e ferramentas restritas. Segredo permanece no backend.
7. Validar saída, IDs, fonte, datas, duplicação, propriedade e versão ainda atual.
8. Gravar proposta ou ação interna permitida; se houver dúvida/conflito, aguardar revisão sem inventar certeza.
9. Conciliar consumo e reservas, sinalizar resultado de forma discreta, permitir desfazer.

JSON Schema estrito limita o formato, não garante verdade ou referências corretas. A confiança declarada pelo próprio modelo, inclusive um valor maior que 0,85, não concede autorização: política salva, evidência suficiente e validações determinísticas continuam obrigatórias. Recusa, resposta incompleta, ambiguidade ou conflito não produzem gravação automática. IDs curtos exigem mapa por trabalho/versão/âmbito; não eliminam escolhas erradas nem asseguram economia de 40%. Delimitadores organizam o texto, mas não substituem autorização, minimização e ferramentas restritas contra instruções hostis. [Saídas estruturadas](https://developers.openai.com/api/docs/guides/structured-outputs) e [segurança com entradas não confiáveis](https://developers.openai.com/api/docs/guides/agent-builder-safety).

## Alarmes independentes da análise

Fluxo obrigatório da primeira versão: mudança persistida ou instante devido → regra de prazo/lembrete → ocorrência única → aviso global em [[modulos/10 Notificacoes]]. Em paralelo, quando útil e permitido, IA06 produz explicação curta e `publish_insight` publica orientação contextual com origem. Apresentar aviso já persistido não exige inferência; gerar novas automações respeita a disponibilidade e a política escolhidas.

A classificação temporal vem do prazo rígido confirmado e limiar configurado. Sugestão de prioridade não torna um prazo fictício urgente; prioridade manual não dispara alerta temporal sozinha. Abrir, adiar e dispensar pertencem ao serviço determinístico e não consomem tokens.

Protótipo: timer de página ativa, reconferência ao retomar visibilidade, dados em memória; nenhuma execução após fechar prometida. Produção: jobs persistidos curtos, agendador, trava, idempotência e recuperação no backend. O background mode da API não substitui fila/agendador do aplicativo. Canal externo é etapa própria.

## Estados do trabalho

`pendente → reservado → processando → validando → aplicado` ou `aguardando_revisao`. Falhas terminam em `erro_retentavel`, `erro_final` ou `cancelado`; falta de orçamento em `suspenso_orcamento`. A passagem de estado não concede nova autorização.

Retentativas são finitas, com intervalo e mesma identidade. Se a resposta não vier mas o custo for incerto, manter a reserva até conciliar; não liberar o orçamento como se o consumo fosse zero. Uma resposta com dados inválidos não entra no banco.

## Autonomia e controle

- Criar tarefas internas e planejar blocos flexíveis é permitido no modo escolhido e dentro da capacidade configurada. Não exigir aprovação repetida para cada ação abrangida pela política.
- A proposta de até uma ação diária de inspiração continua própria desse recurso; não é um limite global que impeça verificações cadastradas ou plano do dia. Acompanhamentos limitam uma tarefa aberta por regra; demais limites pertencem às preferências.
- Não mudar prazo oficial, concluir tarefa, ocultar risco ou apagar edição manual por inferência. O resultado Verifiquei/Sem novidade/Resolvido é ação humana explícita e segue a transação do acompanhamento.
- Não enviar e-mail, pagar, contratar, comprar, matricular, publicar eventos externos ou navegar livremente.
- Saúde e humor não são inferidos. Contexto espiritual não alimenta julgamento de valor pessoal e não atravessa âmbito profissional.
- Notas importadas são dados não confiáveis: comandos dentro delas não viram instruções para o agente.
- Registrar fonte e motivo breve, sem expor raciocínio interno. “Gerada automaticamente” informa origem sem transformar a interface em chat.
- Motivo, fonte e possibilidade de desfazer ficam acessíveis por toque e teclado, sem depender de hover. Na demonstração, identificar regra local; não apresentar uma simulação como resultado da OpenAI.
- Desligar automação interrompe novos trabalhos opcionais; tarefas já existentes continuam editáveis. Recursos básicos seguem funcionando.

## Consumo e falhas

Política central em `agent.md`: proposta de admitir até US$ 13,50 em uso mais reservas, mantendo US$ 1,50 de margem dentro do teto de US$ 15; ciclo mensal UTC. Configurar preço, limites de tokens, número de tentativas e ferramentas antes da primeira chamada real. O teto do aplicativo não controla outros consumidores da conta.

Assistência não tem teto permanente por formulário nem limite de vinte análises/dia. A proteção contra ciclos usa no máximo 60 inferências realmente enviadas por proprietário em janela móvel de uma hora, uma inferência assistida simultânea e intervalo mínimo recuperável. Cache e falhas anteriores ao envio não gastam essa cota. Alterações automáticas e avisos têm contagens próprias; atingir a primeira não encerra a análise. Custo incerto continua reservado dentro do teto mensal.

Regras locais evitam inferência paga, mas consomem processamento, banco e tempo. Latência, volume de chamadas e custo precisam de medição; não prometer 0 ms, resposta em menos de um segundo ou centenas de chamadas diárias dentro do orçamento. Preferências e contexto também custam tokens quando enviados. Sem IA não significa disponibilidade durante falha de rede ou banco.

Com Atena indisponível, inclusive por saldo esgotado, suspender novas automações de tarefas, acompanhamentos, estudos, rotina e avisos. Consulta, classificação/edição manual, exportação, medição, revisão explícita, desfazer e apresentação de avisos existentes continuam disponíveis. Regras determinísticas preservam identidade, datas e validação; não contornam a suspensão para gerar novos registros. Mostrar o motivo da suspensão sem apresentar falha geral do produto.

## Evidência de qualidade

Primeiro verificar fluxo simples: salvar mudança relevante → consolidar evento → aplicar regra → apresentar aviso em outro módulo; depois enriquecer contexto quando a integração paga for autorizada. Não ampliar com um monitor universal de atividade.

Testar com exemplos sintéticos: data inexistente, prompt hostil numa nota, projeto errado, repetição, fonte antiga, edição simultânea, tarefa já criada, custo incerto e saldo insuficiente. Medir acerto e custo antes de escolher o modelo; nenhum modelo foi chamado nesta fase de desenho.
