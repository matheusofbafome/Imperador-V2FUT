# Função: tarefas

Herdar as instruções do frontend. Este módulo é responsável por captura, lista geral e pop-up de gerenciamento.

- Oferecer título, descrição, projeto opcional, área, etiquetas, prioridade, estimativa, prazo, dia planejado, checklist e status.
- Não exigir projeto ou data para capturar uma tarefa. Preservar Inbox e itens aguardando informação.
- Pessoal e profissional são âmbitos; estudos é área pessoal, com filtro próprio na UI.
- Projeto, lista, pop-up e Hoje usam o mesmo registro e contratos. Não duplicar tarefas para aparecer em outra tela.
- Tornar fonte, bloqueio e criação automática compreensíveis. Prioridade sugerida não sobrescreve silenciosamente escolha manual.
- Distinguir prazo oficial, meta pessoal e horário reservado; adiar planejamento não muda uma data oficial.
- Aceite: criar, editar, concluir, cancelar e arquivar preserva consistência das visões; retentativa não duplica.
- Excluir só aparece após arquivar a tarefa. Prévia e confirmação usam o gateway de ciclo de vida compartilhado com Projetos; o servidor define impacto em subtarefas, vínculos e geradores. Preservar sessões realizadas e finanças; nenhum splice local representa exclusão confirmada. Recibo incerto conserva o mesmo pedido para retentativa.

## Quadro, prioridades e detalhe

- Fonte: `design/modulos/03 Tarefas.md` na raiz; IDs T01–T27 preservados, T28–T30 para acompanhamentos. Preservar estilo XP e componentes do sistema visual.
- Lista e Quadro consultam os mesmos IDs. Colunas padrão representam status; bloqueio é derivado e não substitui status.
- Mover cartão por gesto ou “Mover para…” aplica a mesma mutação de status; entrar em Concluídas usa o contrato de conclusão e avisos de pendências.
- Prioridades: urgente, alta, normal, baixa e sem prioridade. Escolha manual prevalece sobre sugestão; prazo/atraso/bloqueio são dimensões independentes.
- Agrupamento por prioridade altera apenas prioridade manual ao mover; alternar agrupamento nunca altera dados. Exibir critério de ordenação.
- Ordem manual pertence à vista/coluna; desabilitar reordenação com ordenação automática ou filtros que ocultem posições. Não converter posição em prioridade.
- Cartões têm ações separadas de abrir, concluir e priorizar; impedir propagação acidental de clique. Todo gesto tem alternativa de teclado/toque.
- Editor comum contém checklist, subtarefas, planejamento e origem. Subtarefas são tarefas reais com pai, IDs próprios e um nível inicial; prevenir ciclos e cruzamento de âmbito.
- Converter checklist em subtarefa é transação idempotente: criar uma vez, preservar proveniência e retirar o item como obrigação independente. Não concluir pai/filha em cascata.
- Vistas salvas guardam consulta e apresentação; seleção em lote opera nos IDs revisados e informa falha parcial.
- Aceite adicional: desfazer movimento não apaga edição concorrente; cartão retorna ao estado confirmado se salvar falhar; lista/quadro/projeto/calendário concordam.
- Função desenhada ou simulada não equivale a persistência/automação real. Usar dados fictícios no protótipo, sem conta ou chamadas pagas por inferência.

## Acompanhamentos e plano do dia

- Fonte canônica: `design/fluxos/Acompanhamentos e plano do dia.md`. Cadastro simples: assunto, intervalo1–30 (atalhos2/3) e próxima verificação; data esperada opcional e prazo rígido separados.
- Exibir regra/estado, tarefa aberta e próxima verificação sem fila futura. Todas as vistas e avisos abrem o mesmo task_id vinculado.
- Verifiquei/Sem novidade conclui a verificação e agenda o próximo intervalo; Resolvido encerra o acompanhamento. A conclusão por lista/Quadro tem o mesmo efeito explícito, sem resolver assunto por inferência.
- Pausar/adiar não duplica nem apaga a tarefa. Cancelar/arquivar não provoca recriação contínua; reabrir histórico valida ausência de outra tarefa aberta.
- Plano do dia cria/replaneja conforme política: prévia editável ou aplicação automática de internas/flexíveis elegíveis, com motivo e Desfazer. Prazos rígidos/sessões marcadas ficam intactos.
- Estado sem capacidade/ambíguo explica o motivo, sem horário inventado nem confirmação burocrática por tarefa. Mostrar parser local/dia simulado; não apresentar geração como OpenAI.

## Editor progressivo da V1

- Formulário inicial mostra título, estado e prioridade. Datas e horário, Vincular a estudos e Detalhes e dependências revelam campos sob demanda.
- Captura global começa em Entrada; tarefa criada dentro de projeto/etapa começa em A fazer. O usuário pode escolher outro estado.
- Vincular a estudos usa a entidade matéria; repetição semanal optativa delega ao programa de Estudos. O detalhe abre a matéria e inicia sessão com o mesmo `taskId`.
- Aviso de meta aparece em input/change de data/projeto, antes do submit. Exceção é confirmada com motivo no formulário, sem gravar parcialmente. Data alterada invalida a confirmação anterior e preserva o rascunho. Contrato comum em `contratos/context.mjs` na raiz.
- Vínculo de programa não pode ser desfeito removendo apenas a tarefa e deixando referência órfã. Histórico explica a limitação; edições compatíveis continuam reversíveis.
