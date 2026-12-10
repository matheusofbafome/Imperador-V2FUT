# Regras de coordenação dos agentes — Imperador V1.2

Leia isto inteiro antes de começar. Texto do programa: `docs/PROMPT_MESTRE_V1.md` (leia só as seções da sua frente).
Estado vivo: `docs/V1.md` (tabela de status). Raiz de trabalho: `v1/` (git na pasta acima), branch `codex/v1-private`.

## Regras fixas
1. **Todos trabalham na mesma árvore.** Fronteiras: edite só os arquivos da sua frente. Arquivo compartilhado
   (`packages/contracts/src/index.ts`, `packages/domain/src/index.ts`, `apps/api/src/executor.ts`,
   `apps/web/src/App.tsx`, `pages.tsx`, `state.tsx`) → só com `Edit` de trechos exatos e pequenos. Nunca reescreva o arquivo inteiro.
2. **Não faça commit, push, deploy nem toque no banco oficial ou no Supabase.** Quem commita e integra é o coordenador.
3. **Migrações:** crie só o arquivo `database/NNN_nome.sql` no número reservado para você e atualize
   `schema_version`. **Não** edite `store.ts` (lista de migrações), `serverless-db.ts`, `backup-lib.mjs` nem os
   testes `migrations.test.ts`/`g7-serverless.test.ts`/`standalone-tasks.test.ts`: o coordenador faz isso na integração.
   Para testar a sua migração localmente, avise no relatório o que precisa registrar. Constraints de comando/evento
   (`receipt_command_type`, `event_type_allowed`) exigem recriar a lista inteira na migração — copie a última.
4. **Contrato:** ao mudar comando/estado, atualize `packages/contracts/src` e `packages/contracts/openapi.local.json`
   (edite como JSON estruturado: carregue, altere, grave com indent 2 e `\n` final) e rode
   `node scripts/export-dot-openapi.mjs`.
5. **Testes proporcionais:** rode só os testes da sua frente (`node --import tsx --test --test-concurrency=1 tests/<arquivo>.test.ts`)
   e `npm run check` (tsc geral: ignore erros em arquivos de outras frentes). **Não rode Playwright** (porta única
   8871 compartilhada) **nem a suíte completa**. Escreva testes novos em `tests/<frente>-*.test.ts`, com dados fictícios e
   banco temporário (modelo: `tests/tar01-no-deadline.test.ts`).
6. **Segurança/LGPD:** dados fictícios, sem segredos, sem dados reais de saúde/finanças. Sem ações destrutivas.
7. **Padrões do código:** arquivos CRLF → Python com `replace('\r\n','\n')` e volta; sem controles HTML nativos na web
   (use primitives do `ui`/interface-engine); heredocs/sed colapsam `\\` (use Edit/Python). Heartbeats/pulsos são
   estado técnico sem revisão (ARQ-03). Concorrência: `blocked(command)` do `state.tsx`, não `busy || pending`.
8. **Orçamento:** seja direto. Não releia arquivos grandes inteiros (use Grep e `Read` com offset/limit). Não explore o
   que não é da sua frente. Quando terminar o que couber, pare e relate.

## Relatório final (máx. 25 linhas)
- Itens do programa concluídos (ID) e o que ficou pendente em cada um.
- Arquivos criados/alterados (lista curta).
- Migração criada (número) e o que o coordenador deve registrar (store.ts, versão esperada, constraints).
- Testes rodados e resultado; erros de `tsc` conhecidos fora da sua frente.
- Linhas prontas para a tabela do `docs/V1.md` (`| ID | status | resumo |`). **Não edite `docs/V1.md`.**

## Reservas de migração (atualizado)
Já registradas em store.ts: 035–039, 041, 042. **Não edite migrações já registradas**; crie uma nova no seu intervalo.
040 EST · 043–044 BIB/PRO · 045–046 ACO/CEN/CAL · 047–048 FIN · 049 ROT · 050 FOC · 051 SAU · 052+ AGE/ARQ.
