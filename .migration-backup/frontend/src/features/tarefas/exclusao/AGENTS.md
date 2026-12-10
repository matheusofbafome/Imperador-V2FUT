# Arquivar e excluir tarefas/projetos

Herdar as instruções de Tarefas, Projetos e Frontend.

- Arquivar projeto arquiva suas tarefas conforme prévia autoritativa. Projetos dependentes permanecem intactos; cada vínculo exige escolher manter pendente ou desvincular. Não concluir dependências por arquivo.
- Excluir só é oferecido após arquivar o alvo. A confirmação mostra remoções, desvinculações, preservações e bloqueios calculados pelo backend. Não reproduzir cascata no navegador.
- Exclusão retira registros da operação e não tem restauração na interface. Tombstones, recibos, históricos preservados e backups não são uma promessa de purga física.
- Matérias, sessões e finanças compartilhadas são preservadas; retirar vínculo não altera valores ou tempo realizado. Restauração do projeto não restaura suas tarefas automaticamente.
- Aplicar exige recibo e bootstrap confirmado. Após resposta incerta, conservar exatamente operationId, versões, hash e escolhas para consultar a mesma operação. Conflito exige nova prévia.
- Nunca chamar IA para decidir/confimar exclusão. Atena pode apresentar a orientação determinística, identificada como tal. Preservar âmbito, rascunhos e medição.
