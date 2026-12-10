# Função: saúde e humor

Herdar as instruções do frontend. Especificação: `design/modulos/09 Saude e humor.md`; referências: `design/fluxos/Referencias - estudos e cotidiano.md`.

- Módulos Central, Registro, Histórico, Fatores e Privacidade. Relato simples e resumo descritivo, sem análise clínica.
- Humor em cinco opções textuais preservadas, apresentadas por rostos clicáveis com rótulos; energia usa uma escala visual. Ambos incluem Não informar e navegação por teclado. Energia, sono, fatores e nota são voluntários e independentes. Componente compartilhado em `../visual-choices/`.
- Salvar humor sozinho é válido. Campo não informado permanece null/ausente, nunca zero presumido.
- Data civil válida até hoje; múltiplos check-ins do dia continuam com IDs e instantes separados.
- Editar preserva ID/instante original. Excluir pede confirmação e desfazer restaura somente o registro removido.
- Fatores têm IDs e cadastro/renomeação/arquivamento; histórico conserva tags arquivadas.
- Marcado significa presença relatada; desmarcado significa desconhecido. Ausência explícita é futura.
- Histórico filtra período, humor e fator; resumo usa o último valor informado de cada campo (humor, energia, sono) por dia, sem preencher dias ausentes. Avisar que os campos podem vir de relatos diferentes; zero informado é preservado e média de sono conta no máximo um valor por dia. Exportação JSON local exclui notas por padrão; comparações e calendário histórico permanecem futuros.
- Lembrete opt-in ao abrir Saúde; tarefa de cuidado abre formulário vazio, sem copiar relatos.
- Não inferir diagnóstico, risco, prescrição, causalidade ou estado espiritual. Não alterar tarefas pela resposta de humor.
- IA desativada por padrão; visibilidade no Dashboard não autoriza envio à OpenAI.
- Conteúdo pessoal não entra em contexto profissional, logs, analytics, prévias ou prompts por padrão.
- Não integrar sensores, prontuários ou medicamentos sem finalidade/autorização próprias.
- Interface XP tem rótulos além de ícones e cores, foco visível e toque/teclado completos.
- Offline bloqueia gravação e mantém consulta. Protótipo usa apenas dados fictícios temporários.
- Preservar H01–H13, com alcance concreto na nota responsável; não confundir desenho e implementação.
- Aceite: registrar só humor → editar → consultar → excluir/desfazer, mantendo sono/energia desconhecidos e fatores históricos.
