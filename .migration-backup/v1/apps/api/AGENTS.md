<!-- imperador-v1-handoff:start -->
> **Passagem vigente — 04/12/2026.** Codex pausado a pedido de Matheus para continuidade por outra IA. Área ativa da V1 Oficial. OpenAPI local 1.5.0 com 185 operações em fonte. Fechar prova HTTP de Estudos e guards transversais; não emitir credenciais operacionais. Ler [estado real, retomada e critérios de publicação](../../../docs/V1.md#passagem-para-outra-ia) antes de agir; essa fonte prevalece sobre estados anteriores.
<!-- imperador-v1-handoff:end -->

# API da V1 Oficial

Herdar ../../AGENTS.md e a direção da raiz. Implementação local da fundação, API semântica para Dot e persistência do onboarding autorizadas em 03/12/2026. Não conectar conta externa, emitir credencial operacional ou publicar por inferência.

Casos de uso TypeScript próprios, com dono/âmbito, contratos, transações, idempotência e versões. Banco e credenciais exclusivos da V1. Recibos/eventos só confirmam fatos persistidos; serviço de onboarding verifica as relações reais. Atena usa OpenAI no servidor e orçamento aprovado, sem autonomia adicional pelo guia. Não importar backend ou chamar RPCs da V3.

Dot usa principal agent:dot e bearer dedicado revogável, armazenado como hash. Source vem da autenticação, nunca do cliente. API e interface compartilham a autoridade de domínio; sem fila interna de aprovação. Operações Dot não comprovam etapas humanas. Segredo somente em arquivo privado protegido, emitido por execução explícita do CLI.
