# Roteiro de avaliação do protótipo

Atualizado: 2026-11-24. Percurso modular, com dados fictícios.

Use **Pessoal** e estado **Normal**. Os dados são fictícios e duram só nesta sessão; recarregar restaura o cenário. Nenhum dinheiro, mensagem ou dado é enviado. O visual XP foi preservado: avalie principalmente clareza das ações e continuidade entre módulos.

## 1. Tarefas: Central, Entrada e Execução

1. No espaço **Tarefas → Central**, use **Começar** na próxima ação. Ela passa a Em andamento. Prazos confirmados e tarefas planejadas para hoje têm indicações separadas.
2. Em **Entrada → Nova tarefa**, crie uma ação fictícia sem projeto/data. Ela entra na Entrada. Use **Organizar** para editar contexto e prioridade; **A fazer** encaminha o mesmo registro à execução.
3. Em **Execução**, alterne **Quadro/Lista**. Mude o estado por **Mover para**; a prioridade é um campo independente.
4. Em **Nova tarefa** ou **Editar**, abra **Contexto e organização**, **Prazo e planejamento** e **Dependências e etapa** conforme necessário. Compare **Prazo ou meta** com **Dia de execução**; nenhum é obrigatório para capturar.
5. Abra a tarefa e adicione um item ao checklist ou uma **Subtarefa**. Ao converter um item em subtarefa, confira o vínculo ao mesmo passo. Tentar concluir com passos independentes ou subtarefas pendentes pede revisão; não conclui tudo automaticamente.
6. Use busca e filtros de **Prioridade**, **Projeto**, **Estado**, **Quando** e **Registros**. Em **Quando**, compare **Prazo vencido** com **Replanejar**. Use **Salvar vista**, mude os filtros e recupere a vista pelo seletor.
7. Selecione duas tarefas visíveis, abra **Alterar seleção** e mude a prioridade. Confira as duas e use **Desfazer última ação**. Uma edição posterior deve impedir a reversão conflitante, em vez de ser apagada.
8. Abra **Revisão** para os recortes de pendências; o percurso de arquivo, cancelamento e automação está na seção 13 deste roteiro.

Avalie se cada módulo resolve uma etapa distinta. Vistas existem somente nesta sessão; não duplicam tarefas. Arrastar cartões permanece fora desta demonstração, que usa o seletor acessível. Definição responsável: [[../sistemas/tarefas/00 Sistema de tarefas]].

## 2. Espaço Projetos

1. Na barra inferior, abra **Projetos → Portfólio** e crie um projeto com nome, resultado esperado e estado. O critério de conclusão é opcional. Projetos não é uma seção de Tarefas.
2. Em **Plano de ação**, crie uma seção e uma tarefa nela. A tarefa também aparece no quadro global.
3. Em **Marcos**, crie uma entrega com data; experimente concluir e reabrir.
4. Em **Dependências**, vincule um projeto ainda aberto. Tentar concluir o projeto dependente deve mostrar o bloqueio; cancelar preserva o estado.
5. Em **Referências**, vincule um dos documentos de exemplo. Abra-o pelo projeto.
6. Na **Visão geral**, confira resultado, próximo passo, entregas e conexões. Depois dos passos de Estudos e Finanças abaixo, abra a matéria e o lançamento pelos dois projetos vinculados: ambos devem levar ao mesmo registro de origem.

Avalie se o projeto explica o caminho até o resultado e o que falta, sem virar apenas uma pasta de tarefas.

## 3. Tarefas → Agenda

1. Abra **Tarefas → Agenda**. Alterne **Mês/Semana** e os filtros de tipos. Cor sempre acompanha um rótulo.
2. Clique em uma tarefa, marco, estudo ou vencimento financeiro. O item abre o módulo responsável e o registro correspondente; um vencimento abre o lançamento, não o cadastro da conta bancária.
3. Dias cheios mostram **+ itens**; abra para acessar todos. Datas planejadas e limites aparecem separadamente, mantendo o mesmo ID da tarefa.

## 4. Estudos

1. No grupo próprio **Estudos**, cadastre uma **Nova matéria** com objetivo opcional. Em **Projetos vinculados**, marque dois projetos pessoais/de estudos; a matéria continua única.
2. Em **Cronograma → Montar semana**, escolha matéria, tópico, dias, horário, duração e intervalo. Confira os dias já marcados antes de salvar.
3. Tente sobrepor um horário existente: o formulário deve pedir ajuste. A semana pode ser navegada sem recriar o cronograma.
4. Em **Hoje → Estudar** ou **Iniciar sessão**, inicie, pause e retome o cronômetro. Mudar de módulo conserva uma faixa de foco.
5. **Finalizar → Salvar sessão** registra o tempo efetivamente decorrido, excluindo pausas. Uma sessão de teste de segundos não vira 25 minutos estudados.
6. Escolha rever o tópico amanhã. Em **Histórico**, confira o tempo; em **Revisões**, abra um tópico e selecione o próximo intervalo ou encerre a revisão.
7. Abra a matéria por cada projeto vinculado e confira as mesmas sessões e o mesmo tempo realizado. Edite os vínculos sem recriar a matéria ou seu histórico. A visão global conta cada sessão uma vez; as visões de projetos podem se sobrepor e não devem ser somadas.

Avalie se o percurso matéria → horário → estudo → revisão ajuda a começar sem exigir um sistema de aprendizagem complexo.

## 5. Finanças

1. Em **Contas → Nova conta**, crie a **Conta D** com banco fictício, nome/apelido, tipo, moeda e saldo inicial de **250,00**. A data do saldo inicial deve ser até 24/11/2026. Confira o saldo na lista; não informe números de conta, cartão ou credenciais.
2. Edite banco, nome/apelido e tipo. Depois que houver movimento, moeda, saldo inicial e data de corte ficam preservados; isso evita reescrever o histórico.
3. Em **Categorias**, crie uma categoria de Despesa ou Receita.
4. Em **Novo lançamento**, crie uma despesa avulsa de **100,00**, na moeda da Conta D, ligada a dois projetos do mesmo âmbito. Abra-a pelos dois projetos: descrição, pendência e baixas pertencem ao mesmo lançamento.
5. Registre o pagamento de **100,00**, selecionando explicitamente a **Conta D**. O saldo passa de **250,00 para 150,00**, uma só vez. Em **Caixa**, estorne o movimento; o original continua identificado e o saldo retorna. Os vínculos com projetos permanecem.
6. Crie um lançamento **Parcelado**, total **100,00**, três parcelas e primeiro vencimento **31/01/2027**, com dois projetos. A prévia deve mostrar **33,33 + 33,33 + 33,34** em 31/jan, 28/fev e 31/mar. Criar a série não altera o caixa.
7. Em **Fixos e parcelas → Ver parcelas**, confira cada pendência. **Projetos** altera os vínculos de todas as ocorrências; editar uma parcela altera só aquela ocorrência. Nenhuma dessas ações duplica valores ou baixas.
8. Crie uma receita **Fixo mensal**, com valor por mês e horizonte explícito. Confira a diferença entre valor mensal e total parcelado. Registre uma baixa parcial e observe o restante; as outras ocorrências continuam intactas.
9. Experimente filtros de mês, categoria, projeto e moeda. O mesmo lançamento pode aparecer em dois projetos, mas o total global o conta uma vez; não some subtotais sobrepostos. **Transferir** usa contas da mesma moeda e não vira receita ou despesa. **Planejamento** mantém projeção separada do realizado.

Contas são cadastros manuais do protótipo; não há conexão bancária. As moedas permanecem separadas.

## 6. Rotina e saúde/humor

1. Cadastre um **Novo hábito**, escolha dias e horário. Em **Central**, use **Feito**, **Desfazer**, **Adiar** ou **Pular**.
2. Em **Sequências**, crie uma sequência com um passo por linha. Abra os passos e marque apenas o que foi realizado.
3. **Atualizar hoje** não deve duplicar ocorrências já existentes, mesmo se foram adiadas.
4. No espaço **Saúde → Registro**, escolha um humor e salve. Energia, sono, fatores e nota são opcionais.
5. No **Histórico**, edite o mesmo registro e confira a alteração. O módulo apresenta registros, sem diagnóstico ou julgamento.
6. **Inspiração** continua opcional e separada das marcações práticas.

## 7. Acompanhamentos graduais

O objetivo é lembrar de verificar uma resposta ou novidade, sem preencher meses de tarefas. O contrato completo está em [[Acompanhamentos e plano do dia]].

1. Em **Tarefas → Acompanhamentos → Novo acompanhamento**, use um assunto fictício, intervalo de **2 dias**, primeira verificação em **02/12/2026** e deixe **Resposta esperada até** vazia. Projeto e contexto são opcionais.
2. Abra **Avaliar a passagem dos dias**. Em **Dia do motor**, escolha **02/12/2026** e use **Avaliar dia**. Respeitados o limite de novas verificações e a capacidade diária, deve aparecer uma única tarefa, sem prazo rígido. Reavaliar o mesmo dia não cria outra.
3. Abra a verificação e use **Verifiquei · sem novidade**. Essa tarefa é concluída; a próxima verificação passa para **04/12/2026**. Isso não presume resposta recebida nem cria todas as tarefas futuras.
4. Avalie **04/12/2026** e abra a nova verificação. Use **Assunto resolvido**: o acompanhamento é encerrado e não gera outra pendência.
5. Em outro acompanhamento aberto, use **Adiar verificação**. O dia planejado muda no mesmo registro; avaliar o novo dia não deve duplicá-lo. Adiar a verificação é diferente de **Adiar 10 min** no aviso.
6. Se a capacidade ou o limite diário impedir a criação, leia o motivo exibido. A pendência permanece no acompanhamento para avaliação posterior; o motor não ignora a capacidade para gerar uma fila.

**Data simulada:** o seletor muda somente o motor de acompanhamentos. Hoje, Meu dia, finanças e os demais módulos continuam no dia fictício **24/11/2026**. Avançar o motor não executa os dias intermediários nem muda o relógio do computador. Há no máximo uma verificação aberta por acompanhamento; a resposta esperada é uma informação separada, não um prazo automático da tarefa.

## 8. Meu dia: contexto, prévia e autonomia

1. Volte a **Tarefas → Central → Como será seu dia?**. Em **Disponibilidade e autonomia**, confira a janela disponível, o projeto opcional e o máximo de novas ações por revisão. Comece com **Mostrar prévia**.
2. Em **Contexto de hoje**, experimente: “Preciso comprar material às 16:00 por 20 minutos. Preciso organizar a mochila. Tenho consulta das 14:00 às 15:00.” Use **Organizar meu dia**. Se um desses horários estiver ocupado, a prévia deve mostrar o conflito; escolha um horário livre antes de aplicar.
3. Confira as propostas de tarefa e compromisso. Edite ação, horário, duração ou projeto; desmarque o que não quer aplicar. Trechos ambíguos ficam em **Pontos para revisar**. Abrir a prévia, sozinho, não cria as tarefas.
4. Use **Aplicar ações selecionadas**. Confira as tarefas em **Central/Execução** e os horários na **Agenda**. Clique no item planejado para abrir sua origem; tarefa e compromisso não são duas cópias da mesma ação.
5. Envie “Preciso comprar material às 19:00 por 20 minutos”. Se a tarefa anterior existir, a proposta deve ajustar o registro original. Aplique e use **Ver alterações → Desfazer plano**: o horário anterior retorna, sem apagar alterações humanas posteriores.
6. Em um contexto novo, teste **Criar tarefas; revisar horários** com “Preciso comprar frutas às 19:00 por 20 minutos”. A tarefa clara é criada sem horário; em **Ver alterações → Revisar o que falta**, aplique o horário à mesma tarefa. A contagem de tarefas não deve aumentar novamente.
7. Repita o texto já aplicado no mesmo horário: o resultado deve indicar que não há alteração a fazer, sem duplicar a tarefa. Para testar conflito, mantenha um compromisso às 17h e proponha uma tarefa sobreposta: a proposta deve exigir correção, sem mover o compromisso fixo.
8. Teste **Criar e organizar horários flexíveis** apenas com exemplos fictícios dentro da disponibilidade. Se quiser incluir tarefas existentes, marque **Encaixar também tarefas existentes marcadas como flexíveis**. Confira o lote em **Ver alterações** e experimente desfazê-lo.
9. Troque para **Profissional**: o texto, as tarefas e a agenda pessoais não devem aparecer nesse âmbito. No seletor **Estado**, escolha **Sem conexão**: enviar o formulário deve mostrar o aviso, sem abrir prévia nem alterar tarefas.

| Ao salvar este contexto | Comportamento local |
|---|---|
| **Mostrar prévia** | Apresenta propostas; cria ou ajusta somente as ações selecionadas ao aplicar. |
| **Criar tarefas; revisar horários** | Cria tarefas internas claras dentro do limite; compromissos e ajustes de horário ficam para revisão. |
| **Criar e organizar horários flexíveis** | Pode criar tarefas e organizar horários elegíveis dentro da janela/capacidade; preserva compromissos fixos, prazos e conflitos para revisão. |

Os modos atuam ao enviar o formulário, não a cada tecla. O parser é local e conservador; não há OpenAI conectada. Desfazer protege registros alterados ou concluídos depois do plano e pode exigir revisão em vez de sobrescrevê-los. Os resultados confirmados estão em [[../visual/Cobertura do desenho]].

## 9. Avisos que acompanham o uso

1. Uma tarefa com prazo confirmado fictício para hoje gera um aviso comum após cerca de 30 segundos com a página visível; navegar não cria outra ocorrência. Meta pessoal ou dia planejado passado não disparam esse aviso de prazo.
2. Em **Configurações**, clique **Testar alarme em 5 segundos** e abra **Estudos**. O aviso vermelho deve aparecer sobre esse módulo sem roubar foco.
3. **Abrir tarefa** leva à origem. **Adiar 10 min** muda o próximo lembrete, preservando o prazo. **Dispensar** não conclui a tarefa; **Recolher** mantém o aviso na central.
4. **Modo silencioso** suprime pop-ups e som. A central continua disponível. O som começa desativado e exige **Ativar e testar som**.
5. A **Revisão do dia** mostra uma prévia calculada por regras locais. A OpenAI ainda não está conectada; avisos com o app fechado dependem da implementação futura do backend/canal escolhido.

## 10. Captura rápida entre módulos

1. Use **Captura rápida** na barra superior ou Ctrl/Cmd+K fora de um campo de edição. Escolha **Tarefa**, dê um título e salve sem projeto ou prazo; o detalhe abre o mesmo registro da **Entrada**. O atalho funciona dentro da página, não é um atalho global do sistema operacional.
2. Em outra tarefa, escolha dia planejado e marque **Permitir replanejamento do dia de execução**. Data planejada e prazo/meta ficam separados; um prazo confirmado não pode ficar antes do dia planejado.
3. Escolha **Estudo planejado**, título, matéria, data, horário livre e duração. Salvar reserva o horário; não inicia cronômetro nem registra tempo realizado.
4. Escolha **Lançamento financeiro**, pagar/receber, categoria, moeda, valor e vencimento. Confira a obrigação na origem: caixa não muda. Conta será escolhida somente na baixa.
5. Um diálogo aberto não deve ser substituído pelo atalho. Em **Sem conexão**, o envio é bloqueado sem criar registros.

## 11. Começar e encerrar o dia

1. Em **Tarefas → Central**, abra **Começar dia**: consulte prazos, próximas ações e agenda. Abrir uma ação leva ao registro original; o percurso é opcional.
2. Abra **Encerrar dia** e selecione **Listar critérios para a moradia**, exemplo flexível planejado para ontem. Tarefas em andamento, aguardando, bloqueadas ou protegidas explicam por que não podem ser movidas.
3. Escolha data futura, janela e capacidade; abra a prévia. Confira antes/depois, horário proposto e o que não coube. Prazos permanecem intactos, mesmo quando impedem uma mudança.
4. Aplique a seleção, confira o calendário e use **Desfazer**. O registro anterior volta sem duplicação; se houver edição posterior, a reversão deve recusá-la em vez de apagá-la.
5. Compare **Replanejar** neutro com **Prazo vencido**. A primeira indicação decorre do dia planejado; mudar a agenda não remove o risco de um prazo confirmado vencido.

## 12. Espaços pela barra XP

1. Alterne **Tarefas**, **Projetos**, **Financeiro**, **Estudos**, **Saúde**, **Rotina** e **Conhecimento** na barra inferior. O menu lateral deve mostrar apenas os módulos daquele espaço. Tarefas possui Central, Entrada, Execução, Agenda, Acompanhamentos, Revisão e Automação.
2. Abra uma seção financeira e outra de estudos; alterne os espaços e confira o retorno à última seção. A troca não reinicia cronômetro, cria registros ou muda o contexto pessoal/profissional.
3. Na **Agenda** de Tarefas, abra um horário de estudo, marco de projeto ou lançamento financeiro. O espaço responsável e o registro original devem abrir; **Voltar** conserva o caminho de navegação disponível. Uma tarefa vinculada pode abrir seu projeto no espaço Projetos.
4. Confira **Iniciar**, sino e configurações. No celular, role somente os espaços na barra; Iniciar e a faixa de módulos dão acesso às seções da área ativa.
5. Minimize a janela e escolha um espaço para restaurar. Um diálogo com rascunho não pode ser descartado silenciosamente pela troca de área.

## 13. Revisão e Automação de Tarefas

1. Abra **Tarefas → Revisão** e percorra **Prazo vencido**, **Replanejar**, **Sem projeto**, **Aguardando** e **Bloqueadas**. Abra a tarefa pela linha para consultar origem e impedimentos; aparecer em um recorte não cria outro registro.
2. No detalhe de uma tarefa fictícia, use **Arquivar**. Encontre-a em **Revisão → Arquivadas** e use **Restaurar**; o estado anterior permanece. Em outra, use **Cancelar tarefa → Confirmar cancelamento** e encontre-a em **Canceladas**; **Reabrir** recupera a ação sem marcá-la como concluída.
3. Em **Automação**, confira **Política**, **Propostas**, **Pontos de revisão** e **Ações recentes**. Comece em **Somente propor** e use **Revisar agora**. Havendo proposta, abra **Fonte e motivo**, edite o título se necessário e use **Criar tarefa**.
4. Se não houver proposta, crie no espaço **Projetos** um objetivo fictício explícito sem tarefa aberta e volte à Automação. A proposta deve citar essa fonte; não pressupor uma sequência linear de projetos.
5. Abra a tarefa criada; confira seu projeto e origem. Volte ao histórico e use **Desfazer** antes de fazer outra edição. Se editar a tarefa depois, a reversão não deve apagar essa edição.
6. Para experimentar autonomia, escolha **Criar automaticamente**, confira o limite exibido e salve a política. Observe a ação registrada e teste **Pausar criação neste espaço**. Reavaliar a mesma fonte não deve criar cópias.
7. Troque para **Profissional** e confira o isolamento de tarefas, vistas e propostas. Em **Sem conexão**, tente uma alteração; ela deve ser recusada, mantendo navegação e filtros disponíveis.

Esta seção demonstra regras locais e histórico em memória. A política de Tarefas é própria e não substitui a autonomia de Meu dia ou o motor de acompanhamentos. Regras completas e limites: [[../sistemas/tarefas/00 Sistema de tarefas]].

## 14. Revisão dos seis subsistemas

1. **Projetos:** consulte Portfólio/Revisão, abra um projeto e peça conclusão. Confira tarefas, marcos e critério; cancele para preservar a situação. Arquive/restaure e observe que os vínculos não desaparecem.
2. **Financeiro → Planejamento:** defina limite de 100,00 para Estudos/EUR no mês fictício. Compare realizado, comprometido e projeção; registre baixa parcial de 20,00 no título de 80,00 e confira 20,00 realizado + 60,00 comprometido. Estorne com motivo; confira caixa e pendência restaurados.
3. **Estudos → Materiais:** cadastre uma referência ligada à matéria, abra uma sessão/revisão a partir dela. Consulte Sessões e Revisões encerradas. Arquivo de matéria/material preserva os registros realizados.
4. **Rotina → Revisão:** abra pendência, adie com duração e confira conflito com Estudos. Arquive um hábito, consulte histórico e restaure pausado, escolhendo quando retomar.
5. **Saúde:** salve somente humor, edite e exclua/desfaça. Confira que sono/energia desconhecidos continuam vazios. Filtre Histórico e abra exportação: notas pessoais começam excluídas. Privacidade oferece lembrete ao abrir o espaço, sem aviso externo.
6. **Conhecimento:** pesquise a Biblioteca, edite estado declarado de um documento e consulte Revisão. Em Importação, selecione uma fonte fictícia, confira prévia e importe; repetir não deve duplicá-la. Arquive/restaure preservando vínculos.
7. Volte a cada espaço e confira seção/filtros; troque o contexto para Profissional e confirme que Saúde/Rotina/Estudos pessoais não se misturam. Abra Iniciar no celular para acessar os módulos de cada sistema.

Critérios e limites de publicação ficam em [Primeira versão privada](<../../docs/PRIMEIRA_VERSAO.md>). Nada neste roteiro movimenta contas bancárias ou importa o cofre real.

## Avaliação

Anote apenas: o que ficou natural, qual ação foi confusa e qual bloqueio impediria usar o sistema diariamente. Corrija bloqueios antes de ampliar módulos. Tarefas/projetos, Estudos, contas e finanças básicas, vínculos múltiplos, hábitos/sequências, acompanhamentos, contexto do dia e avisos internos integram a primeira produção planejada. Autenticação, persistência, importação real, chamadas OpenAI e implantação continuam fora desta demonstração local.
