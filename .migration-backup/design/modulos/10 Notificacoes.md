# Notificações

Estado: desenho da primeira versão. O protótipo usa dados fictícios e relógio da página; não comprova persistência, OpenAI, jobs de servidor ou entrega fora do aplicativo.
Âmbito: pessoal/profissional separados. Visual: [[../visual/Sistema visual|Sistema visual]]. Fontes: [[../fluxos/Referencias - tarefas e projetos|Referências]].

## Objetivo, entradas e saídas

Avisar proativamente em qualquer módulo, no momento útil e com uma ação clara. Entrada: prazos confirmados, lembretes escolhidos, marcos, ocorrências e resultados internos relevantes. Saída: uma ocorrência de aviso ligada ao registro original; nunca uma tarefa duplicada.
O shell é responsável pela apresentação; [[01 Dashboard]], [[03 Tarefas]], [[04 Calendario]] e os demais módulos não mantêm filas independentes. [[11 Configuracoes]] controla silêncio, som e privacidade.

## Composição mínima

- Sino global com quantidade; aviso comum aparece como pop-up não modal em região fixa, sem mover foco nem cobrir o campo em edição.
- Desktop: faixa/cartão compacto; celular: faixa adaptada acima da barra inferior, sem cobrir teclado. Título, momento e Abrir são visíveis.
- URGENTE: fundo vermelho claro, texto quase preto, borda/ícone vermelhos e rótulo textual; sem piscar ou depender apenas de cor.
- Prazo rígido iminente mostra pop-up **não modal** com título, prazo e Abrir / Adiar / Dispensar, sem mover foco. Urgente usa anúncio acessível de alerta; comum usa anúncio discreto. Um por vez, mantido até recolher/agir; explicação/fonte só sob demanda.
- Central: Não lidos, Todos e Adiados; linha curta. Detalhe separa prazo do alvo, horário do aviso e leitura/entrega.
- Conteúdo sensível tem prévia genérica. Um aviso de outro âmbito pode sinalizar “Prazo em outro contexto”; título e detalhe só após abrir/trocar explicitamente.
- Preservar rascunho, seleção e foco de formulário já aberto. Aviso não cria outro diálogo; Abrir usa o editor existente e segue sua proteção contra perda de alteração.

## Regra de atenção e foco

| Classe | Critério determinístico | Apresentação |
|---|---|---|
| Informativa | Contexto útil, sugestão ou atualização sem prazo crítico | Central e pop-up não modal; anúncio acessível discreto, sem som por padrão |
| Atenção | Lembrete escolhido, prazo próximo ou pendência atrasada | Pop-up não modal, rótulo específico e Abrir; atraso pessoal não vira emergência |
| Urgente | Alvo aberto, prazo rígido confirmado com instante conhecido dentro da janela configurada | Destaque URGENTE e pop-up não modal uma vez por ocorrência elegível |
| Urgente manual | Prioridade escolhida por Matheus, sem critério de prazo acima | Destaque da tarefa; não dispara alerta temporal por si só |

Proposta inicial: janela de iminência de **60 minutos**, configurável; a demonstração pode usar prazo sintético próximo e deve identificá-lo. Data sem hora não ganha vencimento inventado: usa lembrete no horário escolhido e não entra na regra de iminência por instante.
Pop-up urgente não recebe autofoco nem contém Tab. Seus controles são alcançáveis por teclado; Escape/Fechar recolhe sem dispensar, concluir ou reabrir a cada ciclo. Se outro editor estiver ativo, respeitar seu tratamento de Escape e preservar o rascunho. Abrir registro usa o editor comum com retorno de foco normal. Diálogo automático urgente é somente possibilidade futura a avaliar; não é requisito da primeira versão.

## Fluxo: criar e apresentar

1. No alvo, escolher Lembrar; conferir instante/fuso e prazo separado. Salvar gera regra/ocorrência idempotente.
2. Após persistir ou ao chegar o instante devido, código revalida estado, versão do prazo, âmbito, silêncio e deduplicação.
3. Registrar aviso antes de apresentá-lo. Gerar um novo aviso automático exige disponibilidade da Atena; apresentar um aviso já registrado não exige nova inferência e continua durante indisponibilidade.
4. Shell mostra aviso mesmo quando o módulo do alvo está fechado. Trocar módulo não gera outro aviso.
5. Nenhum lembrete toma foco da edição. Urgente elegível usa destaque/alerta acessível; registrar apresentação separada de leitura.
6. Abrir marca apenas aquele aviso lido e navega ao alvo exato. Abertura não conclui, paga ou executa o alvo.
7. Conclusão/cancelamento do alvo invalida apresentações futuras; avisos anteriores conservam histórico factual.

## Fluxo: adiar, dispensar e retomar

1. Adiar escolhe novo instante futuro e mostra prazo original. Se ultrapassar o prazo, exigir decisão explícita sem falsificar a data.
2. Manter o mesmo ID lógico da ocorrência e incrementar versão do agendamento; invalidar a apresentação anterior.
3. O adiamento explícito permite uma nova apresentação no momento escolhido. Sem adiamento/nova ocorrência, não reapresentar a cada timer, render ou rota.
4. Dispensar encerra apenas o aviso. Lido não equivale a dispensado nem cria nova tentativa externa.
5. Silêncio suprime som e pop-up; central permanece atualizada. Exceção urgente é opção explícita, desligada inicialmente.
6. Após ausência, revalidar e resumir avisos vencidos; no máximo um urgente ainda válido aparece em destaque, sem tomar foco, sem avalanche.
7. Em produção, conciliar múltiplas sessões por ocorrência/versão para evitar o mesmo som ou pop-up repetido em várias abas.

## Campos e validações

| Campo | Regra |
|---|---|
| Alvo | Tipo/ID, proprietário e âmbito autorizados; origem removida gera estado neutro |
| Prazo e certeza | Instante ou data civil, natureza rígida/pessoal e fonte; separados do horário do aviso |
| Identidade | Proprietário + alvo + regra + ocorrência lógica + versão relevante do prazo/agendamento |
| Leitura | Não lido, lido ou dispensado; independente de apresentação e entrega |
| Apresentação | Momento/versão já exibidos e último adiamento; reexecução não recria interrupção |
| Agendamento/entrega | Agendado, em tentativa, enviado, falhou ou cancelado; recibo do canal separado |
| Silêncio | Intervalos/fuso com virada do dia; exceção urgente só se habilitada |
| Conteúdo | Título curto, motivo factual e origem; sem anexar notas íntimas automaticamente |

## Ações e sincronização

| ID / ação | Efeito | Sincronização |
|---|---|---|
| N01 Criar lembrete | Salva regra/ocorrência única | Alvo e central, prazo preservado |
| N02 Abrir aviso | Marca item lido e abre tipo/ID exatos | Sino, central e módulo de origem |
| N03 Marcar lido/não lido | Muda leitura | Sem nova apresentação ou envio por esse motivo |
| N04 Adiar | Reagenda a mesma ocorrência lógica com nova versão | Cancela apresentação antiga; prazo intacto |
| N05 Dispensar | Encerra aviso | Todas as vistas; alvo continua no mesmo estado |
| N06 Marcar visíveis lidos | Aplica somente ao recorte exibido | Não afeta outros contextos ou registros ocultos |
| N07 Tentar envio novamente | Tenta canal configurado, com trava/limite | Expansão externa; nunca duplica o aviso |
| N08 Abrir preferências | Abre silêncio/som/canal | [[11 Configuracoes]], sem permissão implícita |
| N09 Cancelar lembrete | Desativa regra e ocorrências futuras | Preserva entregas já feitas |
| N10 Recolher pop-up | Fecha apresentação e preserva central | Não dispensa nem conclui; não reabre no próximo ciclo |
| N11 Abrir aviso urgente | Abre a origem por ação explícita ou troca contexto | Rascunho/retorno preservados; mesma ocorrência |

## Acompanhamentos e plano do dia

Contrato em [[../fluxos/Acompanhamentos e plano do dia|Acompanhamentos e plano do dia]]. Uma verificação devida gera aviso ligado ao task_id da ação, nunca outra tarefa. Antes da data de verificação não há fila de notificações futuras clonadas; reexecução reaproveita ocorrência/identidade.

“Verificação disponível” é aviso comum, não URGENTE: próxima verificação e data esperada não são prazo rígido. Data esperada ultrapassada pode aparecer como contexto factual, sem inventar emergência ou resposta externa. Sem capacidade, manter motivo de espera; não produzir um aviso que afirme tarefa criada quando só há sugestão.

Verifiquei/Sem novidade conclui a tarefa atual e invalida avisos pendentes; próxima verificação gera nova ocorrência apenas quando devida. Resolvido encerra futuras gerações. Pausar impede novas; aviso anterior conserva seu alvo/histórico. Adiar aviso muda só o lembrete; “Adiar verificação” altera o planejamento da ação no acompanhamento.

Aplicar plano do dia invalida/recalcula avisos das tarefas/blocos efetivamente alterados. O resumo do lote não vira notificação por cada campo nem duplica lembrete já existente. Desfazer restaura efeitos compatíveis, preservando entrega/leitura já ocorridas.

## Som, navegador e operação

Som é **desligado por padrão**. Ativar/testar exige clique/toque no controle específico; uma permissão de notificação do sistema não é solicitada junto. Bloqueio de áudio mantém o aviso visual e oferece teste manual, sem repetição automática.
Som breve, uma vez por apresentação elegível, sem loop; silêncio e revogação prevalecem. Nunca tocar áudio mudo para contornar limitação de timers.
Protótipo: timer com página ativa, reconferência ao voltar à aba e estado em memória. Um aviso comum sintético pode aparecer após 30 segundos, sem roubar foco; esse atraso de demonstração não define regra de vencimento real. Fechar/recarregar reinicia a simulação; aba oculta pode atrasar e não comprova alerta remoto.
Produção: fila persistida, agendador determinístico e jobs curtos retomáveis no backend, com invalidação/reconciliação. Frontend apresenta avisos carregados; Realtime não substitui job nem prova entrega.
Notificação do sistema/push fica para expansão: contexto seguro, compatibilidade, permissão por gesto e entrega no dispositivo precisam de implementação/teste. Nunca pedir permissão automaticamente ao abrir o aplicativo.

## Falhas, IA e aceitação

Carregando conserva estrutura; vazio difere de erro. Offline mostra última leitura sem prometer entrega/mutação. Conflito de prazo revalida o alvo antes de agir; aviso inválido é cancelado. Erro de canal mantém central disponível; “enviado” não comprova recebido/lido.
OpenAI pode interpretar contexto autorizado, nunca inventar urgência. Classificar prazo, deduplicar, aplicar silêncio, cancelar e apresentar avisos existentes usam regras. Indisponibilidade da Atena ou teto mensal de US$15 esgotado suspende a geração de novos avisos automáticos; consulta e edição manual permanecem disponíveis.
Aceite: aviso chega no módulo diferente do alvo; navegação não duplica; formulário mantém conteúdo; urgência é legível sem cor; som falho não oculta aviso; adiar não altera prazo; dispensar não conclui; silêncio vale entre módulos; job repetido produz uma ocorrência.
Primeira versão: avisos internos globais, central, pop-up urgente não modal, silêncio, leitura, adiamento, dispensa e som opcional. Expansão: canais externos verificados. Esta nota especifica; só comportamento efetivamente exercitado no protótipo conta como demonstrado.

## Cobertura atual do protótipo

- O motor local gera avisos de tarefas: exemplo comum após 30 segundos, prazo confirmado com hora dentro de 60 minutos e teste explícito após 5 segundos. Marcos, finanças e rotinas ainda seguem apenas o desenho acima.
- Pop-up não modal, central, fechar, abrir tarefa, adiar 10 minutos, dispensar, silêncio e controle opcional de som estão ligados ao estado em memória. Novos pop-ups aguardam o editor modal fechar; Abrir preserva edição ativa.
- Alterar prazo/tipo/área invalida a ocorrência anterior; renomear atualiza seu texto. Concluir/cancelar/arquivar impede nova apresentação. Fechar/navegar não duplica; adiamento preserva a data da tarefa.
- Offline simulado recolhe pop-up e bloqueia alterações/testes; abrir para consulta não marca leitura. Escopo é conferido na ação e a central atualiza sem renderização recursiva.
- Revisão local contém contagens por contexto na abertura, mudança de dados com intervalo mínimo de 3 segundos e comando manual. Não há agendador diário persistente nem chamada OpenAI; agrupamento de 60 segundos permanece proposta de produção.
- Iminência é 60 minutos no código, sem controle de ajuste na tela. Dia demonstrativo fixo e hora local Europe/Paris não equivalem a um agendador real. Reprodução audível e comportamento visual exigem verificação no navegador; lógica foi exercitada com dados sintéticos e DOM simulado.

Os fluxos de acompanhamento e plano do dia já estão integrados ao protótipo local. O comportamento esperado segue [[../fluxos/Acompanhamentos e plano do dia|a nota canônica]]; os percursos efetivamente conferidos e seus limites estão em [[../visual/Cobertura do desenho|Cobertura do desenho]]. Eles não ampliam o motor de alarmes para serviços externos nem comprovam execução com a página fechada.
