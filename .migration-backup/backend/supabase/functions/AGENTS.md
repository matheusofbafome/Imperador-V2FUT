# Funções de produção

Herdar `../AGENTS.md` e `../../AGENTS.md`. Contrato público em `../../../contratos/v1.md`.

- `gn-api` autentica o JWT no Auth, exige allowlist no banco e valida lotes por entidade antes do commit atômico.
- Navegador não escreve tabelas nem chama RPC de commit. Chave administrativa fica exclusivamente no segredo da função.
- Os domínios determinísticos próprios em `_shared/domains/` são cópias verificáveis do protótipo, sem dados. Não inserir conteúdo real em exemplos/testes.
- Financeiro aceita intenções tipadas; nunca aceita saldo ou movimento arbitrário do cliente. Banco revalida invariantes e serializa operações.
- Erros públicos não expõem SQL/payload/conteúdo. Não registrar corpo, JWT ou chaves nos logs.
