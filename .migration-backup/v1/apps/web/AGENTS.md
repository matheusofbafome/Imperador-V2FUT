<!-- imperador-v1-handoff:start -->
> **Passagem vigente — 04/12/2026.** Codex pausado a pedido de Matheus para continuidade por outra IA. Área ativa da V1 Oficial. Biblioteca e Estudos já têm UI nativa. Fechar os percursos novos, recuperação, estados visuais e regressão sem redesenhar o motor. Ler [estado real, retomada e critérios de publicação](../../../docs/V1.md#passagem-para-outra-ia) antes de agir; essa fonte prevalece sobre estados anteriores.
<!-- imperador-v1-handoff:end -->

# Web da V1 Oficial

Herdar ../../AGENTS.md e a direção da raiz. Implementação local do ciclo, ergonomia, onboarding real e controles fechados no motor autorizada em 03/12/2026.

Aplicação React/TypeScript nativa: shell, rotas, sessão, formulários, painel e onboarding. Consumir apenas pacotes V1 e API V1. Não montar ilhas, importar runtime anterior ou gravar estado autoritativo no localStorage. UI usa Motor de Interface; tour registra alvos estáveis e preserva handlers/recibos reais. PC, teclado, foco e zoom são critérios obrigatórios. Segredos não entram no cliente.

Usar somente os controles tipados de @imperador/interface-engine/controls. Não escrever select, input, textarea, button, dialog, checkbox/radio cru, nem construir equivalentes por createElement, injeção HTML ou import direto de biblioteca. HTML semântico interno pertence ao motor; campos ocultos de compatibilidade das bibliotecas não são uma segunda apresentação nativa. Não reestilizar controles por CSS das páginas. DialogModal também conduz confirmação de saída/troca de contexto com rascunho. beforeunload conserva exclusivamente a proteção obrigatória do navegador ao fechar/recarregar uma página não salva.
