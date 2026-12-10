# Contexto e plano do dia

Herdar `../AGENTS.md`. Fonte funcional canônica: `design/fluxos/Acompanhamentos e plano do dia.md` na raiz.

- Um campo de contexto no Meu dia permite descrever ações, compromissos e disponibilidade. A conversa direcionada opcional da Atena pertence a `features/assistencia`; não duplicar a conversa dentro deste campo.
- Salvar o contexto solicita organização. A assistência Atena pode analisar o rascunho após uma pausa, sem gravá-lo, alterar compromissos ou executar o plano; preservar rascunhos quando a interface atualiza.
- Diferenciar novas tarefas, ajustes em tarefas existentes e compromissos. Exibir motivo curto, origem, horário e pendências ambíguas.
- Modos de autonomia explícitos: prévia, criação interna, criação e planejamento flexível. Não exigir confirmação para cada ação que o modo já autorizou.
- Sem disponibilidade conhecida, deixar sem horário ou pedir o dado específico. Não inventar agenda livre nem converter planejamento em prazo.
- Aplicar lote uma única vez; desfazer preserva edições posteriores. Controles de seleção, edição e retorno ao texto devem funcionar por teclado.
- Texto do dia e resultados pertencem ao âmbito selecionado. Nunca executar o envio, pagamento ou contato descrito numa tarefa.
- No protótipo, apresentar interpretação local por regras como simulação. Não atribuir compreensão de linguagem ou chamadas à OpenAI que não aconteceram.
