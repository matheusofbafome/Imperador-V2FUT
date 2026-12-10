# Arquivamento e exclusão operacional

Herdar `../AGENTS.md`. A implementação compartilhada está nas funções Supabase.

- Arquivar projeto arquiva suas tarefas e pausa geradores vinculados. Dependências de outros projetos exigem escolha explícita entre manter pendente ou retirar o vínculo; nunca concluir ou arquivar outro projeto por inferência.
- Excluir exige alvo arquivado, prévia autoritativa, confirmação, versões atuais e recibo idempotente. Não executar exclusão de dados reais para testar a funcionalidade.
- Excluir projeto remove seus componentes operacionais, preserva outros projetos, dinheiro e históricos realizados, e desvincula entidades compartilhadas. Tombstones e recibos não são promessa de purga física.
- Sessões realizadas preservam o conteúdo original; um vínculo histórico com tarefa excluída não vira vínculo operacional nem permite forjar novas sessões.
- Testar cascata, limites de âmbito, histórico, concorrência e retentativa com fixtures fictícias.
