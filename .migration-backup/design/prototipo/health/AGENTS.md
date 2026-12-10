# Protótipo de Saúde

Herdar `../AGENTS.md` e a raiz. `system.js` organiza Central, Registro, Histórico, Fatores e Privacidade com os mesmos registros `wellness` existentes.

- Somente relatos fictícios e voluntários, pessoais. Não inferir diagnóstico, causalidade ou alteração de tarefas.
- Campos ausentes permanecem desconhecidos; resumo por dia usa o último relato e declara sua base.
- Edição e exclusão validam versão; reversão não sobrescreve outra alteração. Exportação local exige recorte explícito; notas ficam excluídas por padrão.
- Sem OpenAI, sensores ou integração clínica. Não duplicar dados de saúde em automação de outros sistemas.
