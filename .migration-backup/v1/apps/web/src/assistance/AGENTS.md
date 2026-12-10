<!-- imperador-v1-handoff:start -->
> **Passagem vigente — 04/12/2026.** Codex pausado a pedido de Matheus para continuidade por outra IA. Área ativa da V1 Oficial. Conversa da Atena implementada (Item 5): modo local por padrão; generativo só com OPENAI_API_KEY no servidor e ativação em Configurações / Agentes, teto de US$ 20/mês. Conexão real do Dot é etapa futura de publicação. Ler [estado real, retomada e critérios de publicação](../../../../../docs/V1.md#passagem-para-outra-ia) antes de agir; essa fonte prevalece sobre estados anteriores.
<!-- imperador-v1-handoff:end -->

# Atena contextual e Atividade

Herdar ../../AGENTS.md e a cadeia v1. Contrato visual em design/v1/Sistema visual.md.

Orientação local é determinística, explícita e somente de leitura; ajuda não navega nem altera rascunhos; guia reutiliza onboarding existente. Conversa (Item 5): o servidor monta o contexto autorizado e decide entre OpenAI (teto mensal) e modo local; a interface nunca envia contexto próprio nem guarda chave. Propostas só gravam após confirmação humana explícita, com origem `atena`. Não simular inferência, execução ou confirmação humana.

Atividade usa apenas eventos confirmados da API autenticada V1, por âmbito/origem e cursor. Falhas e respostas obsoletas não apagam nem misturam dados; links dependem de entidades atualmente existentes. Sem aprovação interna do Dot, segredos ou dados fictícios no produto. Controles exclusivamente do motor.
