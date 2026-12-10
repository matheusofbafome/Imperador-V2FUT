# Planejamento progressivo

Herdar `../AGENTS.md`. Modelo central em `agent.md`; contrato funcional em `design/fluxos/Acompanhamentos e plano do dia.md`, ambos na raiz.

- Persistir intenções e acompanhamentos antes de materializar tarefas. Gerar apenas a próxima ação cabível, respeitando capacidade, dependências e a política de autonomia.
- Uma restrição transacional deve garantir no máximo uma verificação aberta por acompanhamento. Usar chave por ocorrência; retentativas e dias de indisponibilidade não geram uma avalanche.
- O modelo propõe operações tipadas. Backend valida proprietário, âmbito, versão, fonte, orçamento, datas, conflitos e alvos antes de gravar.
- Horários fixados, sessões reservadas e prazos confirmados prevalecem. Ajustar tarefa existente pelo ID; não criar cópia para reagendar.
- Datas esperadas e ausência de resultado nunca confirmam um desfecho. Nenhum acesso a e-mail/site ou operação externa é inferido do acompanhamento.
- Lotes guardam dados suficientes para explicação e reversão, sem raciocínio interno. Desfazer usa controle de versão e não apaga trabalho posterior.
- Processar contexto salvo e eventos relevantes agrupados. Respeitar o limite global US$ 15/mês; fallback determinístico mantém verificações e lembretes.
- Esta pasta define implementação futura. A demonstração local não comprova fila persistente, chamada OpenAI ou execução com aplicativo fechado.
