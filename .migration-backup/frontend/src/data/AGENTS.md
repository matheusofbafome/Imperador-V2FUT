# Persistência do frontend

Herdar `../../AGENTS.md` e o contrato V1 em `../../../contratos/v1.json`.

- Adaptador puro entre o estado de domínio do runtime e entidades autenticadas. Não acessar rede, sessão, armazenamento do navegador ou arquivos privados aqui.
- Preservar IDs, âmbito, precisão das datas e referências. Índices de fontes são compatibilidade de apresentação, nunca identidade persistida.
- Tarefa, horário planejado e sessão realizada são registros diferentes. Vincular `studySubjectId` não cria sessão, soma horas nem conclui tarefa.
- Gravações usam versões e operações idempotentes. Movimentos financeiros saem como intenções tipadas; jamais enviar caixa ou recibos locais como alterações genéricas.
- Reconciliar em memória preservando referências de objetos/arrays utilizados pelas telas. Rascunhos e navegação não entram no payload persistente.
- Testes usam somente dados sintéticos. O backend continua responsável por autorização e invariantes.
