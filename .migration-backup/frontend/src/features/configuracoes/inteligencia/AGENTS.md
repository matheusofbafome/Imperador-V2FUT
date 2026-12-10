# Inteligência integrada nas configurações

Herdar `../AGENTS.md` e `../../../../AGENTS.md`. Contrato funcional: `design/fluxos/Motor de IA.md`, na raiz.

- Este painel concentra política, consumo e diagnóstico da Atena no mesmo aplicativo. A conversa direcionada opcional pertence a `features/assistencia`; não criar outro subsistema ou outra conversa neste painel.
- Mostrar configuração, política salva, consumo confirmado/reservado, propostas e ações reais retornadas pelo backend. Ausência de diagnóstico não vira consumo zero ou IA ativa.
- Autonomia tem âmbito explícito. `intelligence.contextAccess` global aceita `selected|all_app`; ausência equivale a `selected`. No modo seletivo, histórico de saúde/humor exige opt-in pessoal próprio e finanças/fontes respeitam a seleção. `all_app` autoriza leitura dos registros atuais e futuros do aplicativo, incluindo fontes e dados financeiros e de saúde do âmbito permitido; não inclui automaticamente o cofre local, não habilita automação profissional nem amplia autoria de ações. Não pedir segredo OpenAI na interface.
- O checkbox global desabilita os controles seletivos sem apagar seus valores. Salvar e voltar a `selected` preservam as escolhas do proprietário, incluindo fontes não visíveis no formulário. FormData omite controles desabilitados: não interpretar essa omissão como revogação. Diagnóstico não substitui o formulário nem o rascunho.
- Inspiração mantém seus controles próprios (`reflectionEligible`, classificação, referência, `hidePhrase`/ocultação e âmbito pessoal). Leitura completa não transforma fontes comuns ou médicas em inspiração diária.
- Aplicar, dispensar e desfazer enviam somente IDs ao backend, que revalida fontes, versões, proprietário e limites. Nunca executar a proposta localmente como autoridade.
- Atualizações de diagnóstico não substituem o formulário em edição. Não apagar a escolha do outro âmbito ao salvar.
- Chave/preço/ativação administrativos continuam separados da preferência do usuário. Ativar uma preferência não comprova configuração ou chamada concluída.
