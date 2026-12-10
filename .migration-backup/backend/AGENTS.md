# Backend

Herdar `../AGENTS.md`. Fonte do domínio: `../agent.md`; contratos compartilhados em `../contratos/`.

- Responsável por autorização, validação, invariantes, operações transacionais, agendamento e coordenação das ações de IA.
- Supabase concentra dados e serviços. Edge Functions executam operações curtas; não criar um servidor persistente ou loop infinito.
- Validar identidade, proprietário e âmbito a cada operação, inclusive relações entre registros. Não confiar em IDs de usuário enviados pelo cliente.
- Aplicar restrições no banco e no serviço; não depender da interface para impedir acesso ou duplicação.
- Usar idempotência, controle de concorrência e tentativas limitadas. Reexecução não duplica tarefas ou avisos.
- IA recebe ferramentas restritas; o backend valida entrada/saída e executa apenas ações internas permitidas.
- Separar geração, persistência, tentativa de notificação e entrega confirmada. Não registrar sucesso apenas por enfileirar.
- Não enviar mensagens a terceiros ou alterar serviços externos como efeito implícito de um status.
- Regras de datas, recorrência e lembretes são determinísticas, mas novas automações exigem disponibilidade observada da ATENA e saldo. Indisponibilidade suspende geração automática; consulta, gravação manual, exportação e recibos confirmados permanecem utilizáveis.
- Testar autorização, isolamento, conflitos e invariantes quando implementados. Logs usam metadados mínimos e nunca segredos/conteúdo íntimo.
