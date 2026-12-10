<!-- imperador-v1-handoff:start -->
> **Passagem vigente — 04/12/2026 (atualizada).** Itens 1 e 2 validados localmente (check, 187/187 testes, build, 60/60 Chrome, restauração 11→14 em cópia). Próximo: Item 3. Durante cada frente, só `npm run check` + testes unitários do módulo; bateria pesada única no fim. Não abrir o banco principal com código novo. Ler [estado real, retomada e critérios de publicação](../docs/V1.md#passagem-para-outra-ia) antes de agir.
<!-- imperador-v1-handoff:end -->

# V1 Oficial — escopo ativo

Herdar ../AGENTS.md; ler ../agent.md, ../docs/V1.md e ../design/v1/Arquitetura.md.

- Fundação aprovada. O guia interativo, a ergonomia e a API plena local foram entregues na base anterior; a frente vigente é fechar Biblioteca/Estudos, com paridade para agent:dot e sem fila interna de aprovação. Conclusão exige provas de cada fluxo, sem confundir API de teste com conexão real Dot.
- Aplicação nova em React/TypeScript e banco próprio; nenhuma dependência de frontend/, backend/, contratos/ ou bancos anteriores.
- O motor visual aprovado foi consolidado na fonte independente packages/interface-engine, sem reexports para o legado. O build verifica tokens e fronteiras.
- Controles de formulário e diálogos são fechados no motor: Button, TextField, TextAreaField, SelectField, CheckboxField, SwitchField e DialogModal. apps/web não pode declarar tags nativas de entrada/seleção/botão/diálogo nem importar primitivas externas para contornar o motor. A checagem estática é obrigatória no build.
- IDs, dados, sessão, operações e testes pertencem à V1. Não herdar métricas nem inventar migração de dados.
- Reaproveitar a definição funcional já construída: ler design/v1/Continuidade funcional.md e as fontes do ambiente antes de codar. Base nova não autoriza descartar etapas, marcos, acompanhamento, revisão, recuperação ou outras funções específicas em favor de CRUD genérico. Preservar objetivo/regra/caso de uso com implementação nativa e testes próprios.
- Sequência obrigatória por subsistema: mineração do código/documentação/testes V3 → curadoria da essência com interface minimalista → reconstrução nativa tipada/transacional no motor. Localizar divergências, separar código de prova hospedada e preservar funcionalidades pendentes no contrato do ambiente, sem copiar implementação ou aparência antigas.
- Separar responsabilidades por pacote; onboarding é uma feature da aplicação com confirmação no servidor, não regra de domínio dentro do motor visual.
- Nenhuma publicação/provisão/conta/custo por inferência. Preservar toda a árvore e produção anteriores.
