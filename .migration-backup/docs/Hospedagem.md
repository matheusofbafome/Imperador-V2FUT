# Hospedagem da V1 Oficial — preparação (Item 6)

Atualizado: 2026-12-06. **Estado: estruturado e testado localmente com bancos temporários; nada publicado, nenhum serviço contratado, nenhum provedor escolhido.** A V1 oficial continua local (loopback, PGlite, `V1_AGENT_PUBLIC_ORIGIN` desligado, Dot não conectado). Publicar exige a aprovação de Matheus para o pacote concreto ([condições em V1.md](V1.md#condições-obrigatórias-para-publicação)).

> Este documento traz subsídios técnicos, não parecer jurídico. Antes de contratar ou publicar, valide com Compliance, Jurídico e o encarregado de dados (DPO): base legal, contrato com o provedor, transferência internacional e retenção. Não há preços nem números de normas aqui de propósito: confira na fonte oficial no momento da decisão.

## 1. Arquitetura alvo

```
Navegador ──HTTPS──► Proxy TLS (mesmo host/pod) ──► API V1 em 127.0.0.1:8762 ──TLS verify-full──► PostgreSQL gerenciado
   (cookie __Host-, CSRF)   │  serve apps/web/dist (estático)                 (V1_MODE=hosted)
Dot ──HTTPS + Bearer──────► │  encaminha /api/* com Host público            OpenAI (Atena) ◄── só o servidor
```

- **Uma origem pública** (`V1_PUBLIC_ORIGIN`) para interface e API: o proxy serve o build estático (`npm run build` → `apps/web/dist`) e encaminha `/api/` para a API.
- **A API continua escutando apenas em 127.0.0.1** e recusa conexões que não venham do loopback. O proxy TLS precisa rodar no mesmo host, VM ou pod (rede compartilhada). Nunca exponha a porta da API diretamente.
- **Banco:** PostgreSQL gerenciado via `DATABASE_URL` com `sslmode=verify-full` (ou `verify-ca`). O PGlite continua sendo o padrão local e não deve ir para a internet.
- **Instância única escritora:** a API segura um *advisory lock* no PostgreSQL (equivalente ao arquivo `.imperador-v1.lock` do PGlite). Uma segunda instância no mesmo banco é recusada. Escala horizontal não faz parte desta etapa.
- **Humano:** login com senha forte (scrypt) + MFA TOTP, cookie `__Host-imperador_v1` (HttpOnly, Secure, SameSite=Strict, Path=/), CSRF por sessão.
- **Dot:** somente bearer `agent:dot` (emitido, rotacionado e revogado em Configurações / Agentes), na mesma origem pública; não abre sessão humana e é recusado em `/api/auth/*`, `/api/atena/*` e `/api/agents/*`.
- **Atena:** chave `OPENAI_API_KEY` somente no ambiente do servidor; teto total compartilhado de US$ 20/mês controlado pela aplicação.

### Componentes de código (Item 6)

| Arquivo | Papel |
|---|---|
| `v1/apps/api/src/config.ts` | Validação centralizada; reúne todos os problemas numa mensagem e nunca ecoa segredos. |
| `v1/apps/api/src/db-driver.ts` | PGlite (padrão) ou PostgreSQL (`pg` por import dinâmico); bloqueio de instância; mesma superfície `query/exec/transaction` para as migrações e o domínio. |
| `v1/apps/api/src/hosted-auth.ts`, `totp.ts` | Login, sessões no banco, CSRF, limitação de tentativas, MFA (RFC 6238), troca de senha, auditoria. |
| `v1/database/025_f4_hospedagem.sql` | `hosted_credentials`, `hosted_sessions`, `hosted_login_throttle`, `hosted_auth_events` (somente acréscimo). |
| `v1/scripts/backup.mjs`, `restore.mjs`, `backup-lib.mjs` | Backup/restauração do PGlite com SHA-256, manifesto e verificação real. |
| `v1/scripts/hash-password.mjs` | Gera o hash scrypt da senha inicial (sem exibir a senha). |
| `v1/.env.example` | Todas as variáveis, com valores fictícios (os segredos de exemplo são recusados de propósito). |

## 2. Critérios para escolher o provedor (decisão de Matheus)

Nenhum provedor está decidido. Compare candidatos por escrito, com a resposta e a fonte de cada item:

1. **Contrato e LGPD:** DPA (acordo de tratamento de dados) assinável; lista pública de **subprocessadores** e aviso de mudanças; **localização dos dados** (região selecionável; se fora do Brasil, mecanismo de transferência internacional validado pelo Jurídico/DPO); **política de retenção** e exclusão comprovada de dados e backups ao encerrar; notificação de incidentes.
2. **PostgreSQL gerenciado:** versão compatível com as migrações (PL/pgSQL), TLS com certificado verificável (CA publicada), backup automático com restauração para instância **nova** (PITR desejável), criptografia em repouso, papéis sem superusuário.
3. **Execução:** processo Node 24 persistente (não apenas funções efêmeras), proxy TLS no mesmo host/pod, cofre de segredos, logs privados com retenção configurável, agendamento (avisos com navegador fechado — pendência do Item 6).
4. **Segurança operacional:** MFA obrigatório no console, papéis de menor privilégio, trilha de auditoria do console, separação de ambientes (homologação ≠ produção).
5. **Custos e quotas:** verificar na página oficial no dia da decisão; não usar recursos da V3 para contornar limites gratuitos.
6. **Saída:** exportação dos dados (pg_dump) sem dependência proprietária.

## 3. Pré-requisitos

- Decisão registrada de provedor, região e domínio; DPA assinado; aprovação de Compliance/Jurídico/DPO.
- Domínio com DNS gerenciado pela pessoa responsável; certificado TLS emitido para a origem pública.
- Pacote `pg` instalado **somente no ambiente hospedado** (instalação sujeita a aprovação; o repositório não o inclui). Sem ele, a API falha na inicialização com mensagem clara.
- Aplicativo autenticador (TOTP) para o segundo fator.
- Chamado aberto para cada mudança de DNS, IAM/papéis, firewall/regras de rede e segredos, com **dupla validação** (quem executa ≠ quem aprova) e registro do antes/depois.

## 4. Passo a passo (homologação primeiro, produção depois)

1. **Homologação separada:** banco, segredos e domínio próprios (ex.: `homolog.`), nunca compartilhados com produção.
2. **Banco:** criar banco dedicado e papel `imperador_app` (dono do schema `public` desse banco, sem `SUPERUSER`, sem `CREATEROLE`). Baixar a CA do provedor.
3. **Segredos no cofre** (nunca em arquivo versionado):
   - `V1_SECRET_KEY`: `node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"`.
   - `V1_HOSTED_INITIAL_PASSWORD_HASH`: `node --import tsx scripts/hash-password.mjs` (digite a senha forte duas vezes).
   - `DATABASE_URL` com `sslmode=verify-full`; `DATABASE_SSL_CA_FILE` se necessário.
   - `OPENAI_API_KEY` somente quando a Atena generativa for ligada.
4. **Build:** `npm ci`, `npm run check`, `npm test`, `npm run build` no mesmo pacote identificável (registrar commit/artefato).
5. **Proxy TLS:** servir `apps/web/dist`, encaminhar `/api/` para `127.0.0.1:8762` preservando `Host` público; **sobrescrever** `X-Forwarded-For` (e então `V1_TRUST_PROXY=true`); limitar tamanho de corpo a 512 KiB; aplicar limitação de taxa adicional em `/api/auth/login`; cabeçalhos de segurança para o estático (CSP, HSTS, `X-Content-Type-Options`, `Referrer-Policy`).
6. **Primeira inicialização:** `V1_MODE=hosted node --import tsx apps/api/src/server.ts`. A API aplica as migrações 001→025 pelo mesmo caminho do PGlite, registra a credencial inicial e avisa para remover `V1_HOSTED_INITIAL_PASSWORD_HASH`. Remova-o.
7. **Primeiro acesso:** entrar pela tela de entrada da web e, em **Configurações / Segurança** (`/configuracoes/seguranca`), cadastrar o TOTP: confirmar a senha → digitar a chave no aplicativo autenticador → confirmar com o código de 6 dígitos. Decisão vigente (06/12/2026): MFA **opcional** na conta (`V1_REQUIRE_MFA=false`), fortemente recomendado; com `true`, a web leva ao cadastro do TOTP antes de qualquer uso.
8. **Homologação obrigatória:** rodar a bateria de testes de domínio/API **contra o PostgreSQL real de homologação** (os testes locais usam PGlite e um driver falso que só simula a interface do `pg`), concorrência real, percursos autenticados, restauração de backup em instância nova e reversão.
9. **Dot:** gerar `openapi.json` com `node scripts/export-dot-openapi.mjs --server https://<origem-pública>`; emitir token em Configurações / Agentes; testar com escopo mínimo; registrar a data de rotação.
10. **Produção:** repetir 1–9 com segredos novos, após aprovação explícita de Matheus para o pacote concreto.

## 5. Variáveis de ambiente

| Variável | Modo | Obrigatória | Descrição |
|---|---|---|---|
| `V1_MODE` | ambos | não (padrão `local`) | `local` ou `hosted`. |
| `V1_API_PORT` | ambos | não (8762) | Porta da API em 127.0.0.1. |
| `V1_WEB_PORT`, `V1_WEB_ORIGIN` | local | não | Vite e origem local (`http://127.0.0.1:<porta>`). |
| `V1_DATA_DIR` | local | não | Diretório PGlite. Padrão: banco oficial em `private/` — para ensaios, sempre um diretório temporário. |
| `V1_AGENT_PUBLIC_ORIGIN` | local | não | Túnel HTTPS para teste controlado do Dot antes da hospedagem; desligado por padrão; proibido igual à origem pública. |
| `V1_PUBLIC_ORIGIN` | hosted | **sim** | Origem `https://` pública (sem caminho). |
| `DATABASE_URL` | hosted (opcional local) | **sim** no hosted | `postgresql://usuario:senha@host:5432/banco?sslmode=verify-full`. Parâmetros aceitos: `sslmode`, `sslrootcert`, `application_name`. `sslmode=disable` só em PostgreSQL local de desenvolvimento no loopback. |
| `DATABASE_SSL_CA_FILE` | hosted | conforme provedor | PEM da autoridade certificadora. |
| `DATABASE_POOL_MAX` | hosted | não (4) | 1–20. |
| `V1_SECRET_KEY` | hosted | **sim** | 32+ bytes aleatórios em base64. Trocar invalida sessões e o TOTP cadastrado. |
| `V1_HOSTED_INITIAL_PASSWORD_HASH` | hosted | só na 1ª inicialização | Saída de `scripts/hash-password.mjs`; remover depois. |
| `V1_REQUIRE_MFA` | hosted | sim (`false` = opcional, decisão vigente; `true` = obrigatório) | Com `true`, a sessão fica restrita até cadastrar o TOTP e o MFA não pode ser desligado. Com `false`, cada conta ativa/desativa em Configurações / Segurança. |
| `V1_SESSION_IDLE_MINUTES` | hosted | não (30) | Expiração por inatividade (5–240). |
| `V1_SESSION_ABSOLUTE_HOURS` | hosted | não (12) | Expiração absoluta (1–24). |
| `V1_TRUST_PROXY` | hosted | não (`false`) | `true` só se o proxy sobrescreve `X-Forwarded-For`. |
| `OPENAI_API_KEY` | ambos | não | Atena generativa; só no servidor. |

A aplicação não carrega `.env` automaticamente; use o cofre/variáveis do ambiente do provedor.

## 6. Modelo de ameaças (resumo)

| Ameaça | Mitigação implementada | Residual / ação |
|---|---|---|
| Força bruta de senha | scrypt N=2^17; bloqueio progressivo por cliente (5 falhas/15 min, até 24 h só para aquele cliente) e, por conta, só atraso curto (10 falhas → 30 s, no máximo 15 min); `Retry-After`; MFA | Ataque distribuído ainda atrasa o dono em até 15 min por ciclo: limite também no proxy/WAF; recuperação por `scripts/reset-access.mjs` (seção 12). |
| Roubo de cookie | `__Host-`, HttpOnly, Secure, SameSite=Strict; sessão no banco só por hash; expiração 30 min/12 h; revogação na troca de senha e no cadastro do MFA | XSS na interface ainda seria crítico: manter CSP estrita no estático. |
| CSRF | Token por sessão (HMAC), `Origin` exato obrigatório em escritas e no login, `Sec-Fetch-Site` cross-site recusado | — |
| Repetição de TOTP | Passo TOTP já aceito é recusado | Segredo TOTP cifrado (AES-256-GCM) com chave fora do banco. |
| Vazamento do banco | Sem senhas, sessões, segredos TOTP ou IPs em claro; tokens do Dot só como hash | Backups também são sensíveis: cifrar e restringir. |
| Token do Dot vazado | Bearer só em `/api/*` não humano; revogação imediata; rotação | Rotacionar periodicamente e após qualquer suspeita. |
| Interceptação | HTTPS no proxy; HSTS; PostgreSQL com `verify-full` obrigatório no modo hospedado | — |
| Exposição da API | Escuta só em loopback; recusa Host desconhecido | Garantir que o proxy é o único caminho. |
| Custo da Atena | Reserva antes de cada chamada; teto ≤ US$ 20/mês; modo local quando falta chave/teto | Conferir consumo no painel do provedor. |
| Configuração errada | `config.ts` impede iniciar sem HTTPS, TLS verificado, chave forte e hash válido | — |

## 7. Backup e restauração

**PGlite (local):** com o servidor **parado**:

```
node scripts/backup.mjs --source <diretório de dados> --dest <destino novo fora do Git>
node scripts/restore.mjs --backup <destino do backup> --dest <outro destino novo>
```

- O backup recusa origem aberta (bloqueio presente), destino não vazio e origem/destino aninhados; grava SHA-256 de cada arquivo, a lista de diretórios e o manifesto `imperador-backup-manifest.json`; confere a origem antes/depois (mudou = falha) e abre uma cópia descartável para registrar `schema_version` e contagens por tabela.
- A restauração confere o manifesto (arquivo alterado, ausente ou extra = falha), grava em destino novo, confere os hashes e verifica `schema_version` e contagens numa cópia descartável. Destino existente só com `--confirm-overwrite "<caminho absoluto exato>"`, e o conteúdo anterior é **renomeado** (`.pre-restore-<data>`), nunca apagado.
- Ensaios sempre em diretórios temporários; o banco oficial em `private/` só com autorização expressa e servidor parado.

**PostgreSQL gerenciado:** além do backup automático do provedor:

```
pg_dump  --format=custom --no-owner --no-privileges --file=<arquivo>.dump "<DATABASE_URL de leitura>"
sha256sum <arquivo>.dump > <arquivo>.dump.sha256
createdb <banco_novo>            # sempre um banco NOVO
pg_restore --no-owner --no-privileges --exit-on-error --dbname="<URL do banco novo>" <arquivo>.dump
```

Depois de restaurar: `SELECT version FROM schema_version`, contagem por tabela comparada com a origem, e abrir a API apontando para o banco novo (homologação). Guardar dumps cifrados, com acesso restrito e retenção definida. Nunca restaurar por cima do banco em uso.

## 8. Reversão (rollback)

- **Aplicativo:** manter o artefato anterior identificado; reverter = publicar o artefato anterior. Como as migrações só avançam, a reversão do aplicativo só é segura se o schema não mudou entre as versões; caso contrário, use a restauração.
- **Banco:** antes de cada migração em produção, backup verificado (seção 7). Se a evolução falhar, restaurar em banco **novo**, apontar `DATABASE_URL` para ele e preservar o banco com falha para análise; não sobrescrever dados novos.
- **Segredos:** trocar `V1_SECRET_KEY` derruba todas as sessões e exige recadastro do TOTP; revogar tokens do Dot em Configurações / Agentes.
- **DNS/IAM/firewall:** toda reversão também passa por chamado com dupla validação.

## 9. Checklist final de conexão segura — Atena e Dot em nuvem

- [ ] HTTPS válido na origem pública; HSTS ativo; HTTP redireciona para HTTPS.
- [ ] `V1_PUBLIC_ORIGIN` correto; `V1_AGENT_PUBLIC_ORIGIN` **ausente** em produção.
- [ ] API só em loopback, atrás do proxy; porta não exposta.
- [ ] `DATABASE_URL` com `sslmode=verify-full`, papel dedicado sem superusuário.
- [ ] MFA TOTP ativo na conta (recomendado mesmo com `V1_REQUIRE_MFA=false`); MFA também no console do provedor.
- [ ] `V1_HOSTED_INITIAL_PASSWORD_HASH` removido após a primeira inicialização.
- [ ] Token do Dot emitido pela sessão humana, guardado só no cofre do operador, com data de rotação definida; teste de revogação feito (token antigo → 401).
- [ ] `openapi.json` do Dot gerado com `--server https://<origem-pública>` e sem rotas humanas.
- [ ] Atena: `OPENAI_API_KEY` só no ambiente do servidor; teto ≤ US$ 20/mês configurado; comportamento no limite e na indisponibilidade comprovado; filtro de contexto (sem Saúde, Financeiro e notas da Biblioteca) mantido.
- [ ] Logs auditáveis e **sem dados sensíveis** (sem corpo de pedido, tokens, cookies, senhas, códigos TOTP); `hosted_auth_events` e recibos com origem `user | atena | dot`; retenção de logs definida.
- [ ] Menor privilégio: contas de console nominais, sem credenciais compartilhadas; revisão periódica de acessos registrada.
- [ ] Segregação de ambientes: homologação e produção com bancos, segredos, domínios e tokens distintos.
- [ ] Backup restaurado de verdade em instância nova; reversão ensaiada.
- [ ] DPA, subprocessadores, região dos dados e retenção validados por Compliance/Jurídico/DPO.
- [ ] Mudanças de DNS/IAM/firewall com chamado, dupla validação e aprovação formal.
- [ ] Aprovação de Matheus para **este pacote concreto**.

## 10. Limitações conhecidas

- Testes locais: PGlite e um driver falso com a interface do `pg`. **O teste real contra PostgreSQL gerenciado é etapa de homologação** (inclui conversão de parâmetros: o `pg` converte arrays JavaScript em arrays PostgreSQL, enquanto o PGlite usa o tipo descrito; os caminhos exercitados passaram, mas a bateria completa precisa rodar no PostgreSQL real).
- Agendamento com navegador fechado, logs centralizados e monitoramento dependem do provedor escolhido.
- Uma única instância escritora por banco (sem escala horizontal).
- Recuperação de acesso sem e-mail/SMS: perder senha **e** TOTP exige o break-glass de console `scripts/reset-access.mjs` (servidor parado, chamado e dupla validação; seção 12.3).

## Interface de entrada e driver PostgreSQL (06/12/2026)

- **Web:** portão de sessão (`apps/web/src/auth/HostedAuth.tsx`) — no modo local é transparente; no hospedado mostra a tela de entrada (senha e, se ativo, código TOTP), o cadastro do segundo fator quando obrigatório e devolve à entrada quando a sessão expira. **Configurações / Segurança** permite ativar/desativar o TOTP, trocar a senha e sair. Somente primitivos fechados do motor de interface. A chave do autenticador é exibida uma única vez para digitação manual (sem código QR, para não acrescentar dependência); o endereço `otpauth://` fica disponível para importação.
- **Validação visual:** modo local real e modo hospedado simulado por interceptação de rede no Chrome (o modo hospedado de verdade exige HTTPS e PostgreSQL). O percurso autenticado real continua sendo condição de homologação.
- **Driver:** `pg@8.23.1` instalado em `apps/api` (versão exata, `npm audit` sem vulnerabilidades). Continua carregado só quando `DATABASE_URL` é definido; sem ele, PGlite local. Provedor: região Europa, ainda a definir com DPA/subprocessadores/retenção validados por Compliance, Jurídico e DPO.

## 11. Vercel + Supabase: substituir a V3 (preparação implementada e testada localmente, 07/12/2026)

Decisão de Matheus (06/12, "opção 1"): web estática no Vercel + API como Vercel Function (Node) + Postgres e Storage num projeto Supabase **novo, região UE**. A V3 (projeto Vercel `gerenciador-neural`, Supabase da V3) continua intacta até a virada. **Nada foi publicado, nenhum login/CLI/rede foi usado e nada da V3 foi lido ou alterado.**

> Subsídio técnico, não parecer jurídico. Itens marcados **[verificar]** dependem da documentação/termos vigentes do Vercel e do Supabase e precisam ser conferidos na fonte oficial antes do uso. Validar com Compliance, Jurídico e DPO: DPA de ambos, subprocessadores, região das Functions e do banco, retenção de logs/backups e transferência internacional.

### 11.1 O que foi implementado

| Premissa do processo contínuo | Serverless (implementado) | Onde |
|---|---|---|
| `server.listen('127.0.0.1')` atrás de proxy TLS | `createRequestHandler` reutilizável (o `createApp` local só o envolve num servidor; comportamento local idêntico). Sem `localPort`, exige modo hospedado e aceita apenas o Host de `V1_PUBLIC_ORIGIN`. | `apps/api/src/app.ts` |
| Processo único | Function `v1/api/index.ts` → `handleServerless`; store criada **uma vez por instância** e reaproveitada nas invocações quentes; recriada se a criação falhar. | `apps/api/src/serverless.ts` |
| Fila em memória serializa tudo | `serialization: 'database'`: toda transação começa por `pg_advisory_xact_lock(1231906866)` (chave diferente do bloqueio de instância). Liberado no COMMIT/ROLLBACK. Idempotência e 409 preservados. | `store.ts` (ligação), `serverless-db.ts` |
| `pg_try_advisory_lock` de sessão (instância única) | `instanceLock: 'none'` só no serverless; padrão continua `'session'`. | `db-driver.ts` |
| Migra na abertura | `migrations: 'verify'`: recusa com mensagem clara se `schema_version` ≠ 30 (atrás ou à frente). Migração é passo separado: `scripts/migrate.mjs`. | `serverless-db.ts`, `scripts/migrate.mjs` |
| `setInterval` de 60 s | Vercel Cron → `GET /internal/cron/tick` (POST também aceito) com `Authorization: Bearer <CRON_SECRET>`, comparação em tempo constante; sem segredo a rota responde 404. Chama a **mesma** `runScheduledWork(store)` da G1 (reconciliação + avisos). Fora de `/api/v1` e do contrato do Dot. | `cron-route.ts` |
| Arquivos em disco | `createSupabaseStorage` implementa a interface `ObjectStorage` (G3) via REST com `fetch`, bucket privado, chave de serviço só do ambiente, caminho = chave opaca validada (nunca o nome original). | `supabase-storage.ts` |
| Proxy com cabeçalhos | `v1/vercel.json`: build da web, rewrites SPA, `/api/*` e `/internal/*` → Function, CSP/HSTS/nosniff/`frame-ancestors 'none'`/Referrer-Policy/Permissions-Policy/`X-Robots-Tag: noindex`; `v1/.vercelignore`. | `v1/vercel.json` |

**Convenção da Function [verificar]:** arquivo `api/index.ts` na raiz do projeto Vercel (Root Directory = `v1`) com `export default (req, res)` no estilo Node. Os rewrites mandam o caminho original em `?v1_path=`; `restoreOriginalUrl` o restaura (aceita só `/api/` e `/internal/`) e funciona também se a plataforma entregar a URL original. Definir `NODEJS_HELPERS=0` **[verificar]** para que o corpo do pedido chegue intacto ao leitor da API.

**Endpoints REST do Supabase Storage usados [verificar]:** `POST /storage/v1/object/{bucket}/{chave}` com `x-upsert: true` (gravar/substituir); `GET` e `HEAD /storage/v1/object/authenticated/{bucket}/{chave}` (ler/metadados); `DELETE /storage/v1/object/{bucket}` com `{"prefixes":[chave]}` (remover). Cabeçalhos `Authorization: Bearer` e `apikey`. "Não encontrado" tratado como 404 ou 400 com `statusCode: "404"`.

**CSP:** a web carrega só recursos próprios (fontes Inter/JetBrains empacotadas, sem CDN); `style-src 'unsafe-inline'` por causa de estilos injetados por bibliotecas de interface; `'wasm-unsafe-eval'`, `worker-src blob:` e `img-src data: blob:` para PDF (pdfjs) e QR code. Conferir no navegador da prévia (console sem violações).

### 11.2 Passo a passo de implantação (cada etapa com aprovação explícita)

1. **Acesso (Matheus executa):** `! npx vercel login` e `! npx supabase login` (ou o conector Vercel do Claude). Só leitura no início.
2. **Projeto Supabase novo na UE** (MFA no console; DPA e subprocessadores validados). Criar papel dedicado `imperador_app` sem superusuário, dono do schema `public`. Baixar a CA do Supabase.
3. **String de conexão:** usar a conexão **direta** ou o **session pooler** (porta a confirmar no painel) **[verificar]**; o *transaction pooler* não é recomendado (o adaptador usa transações explícitas e o migrador usa bloqueio de sessão). `DATABASE_URL=...?sslmode=verify-full` + `DATABASE_SSL_CA_FILE`/`sslrootcert` com a CA. Observação: na Function o arquivo da CA precisa estar no pacote ou o certificado precisa ser confiável pelo sistema **[verificar]**.
4. **Bucket privado** no Storage (ex.: `imperador-arquivos`), sem política pública.
5. **Backup antes** (mesmo com banco novo, habituar-se): `pg_dump` conforme a seção 7, com SHA-256.
6. **Ensaio da migração 33→60 em instância isolada** (antes de migrar a produção): restaurar o `pg_dump` de produção numa instância isolada e rodar `node --import tsx scripts/migrate.mjs --confirm-apply` contra essa instância, conferindo que chega à versão 60 sem perda (contagem de tabelas/linhas preservada).
7. **Suspender gravações durante a janela:** desligar o servidor de desenvolvimento local (o `npm run dev` que mantém o banco local bloqueado) e suspender temporariamente as escritas enquanto a migração de produção ocorre (janela curta e registrada).
8. **Integridade antes e depois:** registrar contagens por tabela (e hash de conteúdo onde aplicável) ANTES da migração e conferir DEPOIS, para provar que nenhum dado foi perdido/duplicado.
9. **Migração** a partir da máquina do operador: `node --import tsx scripts/migrate.mjs` (mostra versão e plano, sai com código 2) e depois `node --import tsx scripts/migrate.mjs --confirm-apply` (imprime versão antes/depois; recusa banco com tabelas estranhas ou à frente da aplicação; bloqueio de sessão impede duas migrações simultâneas).
10. **Projeto Vercel novo** (`imperador-v1`, Root Directory `v1`); variáveis só no painel (11.3), separadas por ambiente (Preview ≠ Production). Região das Functions próxima do banco (`regions: ["fra1"]` no vercel.json) **[verificar]**.
11. **Deploy de prévia** e **homologação** (11.4).
12. **Validação pós-deploy:** após o deploy na Vercel, confirmar o funcionamento da aplicação hospedada (login, jornadas, Estudos) e do MCP externo com as 258 operações autorizadas (`tools/list` + `tools/call` reais).
13. **Virada de domínio** da V3 para a V1: mudança de DNS/produção → chamado, dupla validação (quem executa ≠ quem aprova), aprovação formal e registro do antes/depois. Reversão: devolver o domínio ao projeto V3, que não é apagado.

### 11.3 Checklist de variáveis (painel do Vercel)

- [ ] `V1_MODE=hosted`, `V1_RUNTIME=serverless`
- [ ] `V1_PUBLIC_ORIGIN=https://<domínio>` (na prévia, a URL da prévia correspondente)
- [ ] `DATABASE_URL` (verify-full), `DATABASE_SSL_CA_FILE` se aplicável, `DATABASE_POOL_MAX=2` (a fila interna serializa; poucas conexões por instância)
- [ ] `V1_SECRET_KEY` (32+ bytes base64), `V1_REQUIRE_MFA`, `V1_SESSION_*`
- [ ] `V1_HOSTED_INITIAL_PASSWORD_HASH` só no primeiro acesso; remover depois
- [ ] `V1_TRUST_PROXY=true` somente se confirmado que o Vercel sobrescreve `X-Forwarded-For` **[verificar]**
- [ ] `CRON_SECRET` (32+ caracteres; o Vercel Cron envia como Bearer **[verificar]**)
- [ ] `SUPABASE_URL`, `SUPABASE_STORAGE_BUCKET`, `SUPABASE_SERVICE_ROLE_KEY` (as três ou nenhuma; chave só no servidor)
- [ ] `OPENAI_API_KEY` somente se a Atena generativa for ligada
- [ ] `NODEJS_HELPERS=0` **[verificar]**
- [ ] `V1_AGENT_PUBLIC_ORIGIN` **ausente** (recusada no serverless)

### 11.4 Checklist de verificação (prévia/homologação)

- [ ] `GET /api/health` = 200; `GET /api/session` sem cookie = 401; Host diferente = 403
- [ ] Partida com schema atrás → 503 e log "exige a 30 … migrate.mjs"
- [ ] Login, MFA, percurso completo, recarga, duas abas
- [ ] Concorrência real no PostgreSQL do Supabase: comandos idempotentes repetidos em paralelo (uma execução + reprises), 409 com mesma revisão, sem duplicação
- [ ] `/internal/cron/tick`: sem Bearer = 401; com Bearer = 200; execução no horário do Cron visível nos logs; avisos gerados
- [ ] Storage: enviar, ler, remover arquivo; bucket inacessível sem chave
- [ ] Cabeçalhos de segurança presentes (incl. nas respostas da Function) e console do navegador sem violação de CSP
- [ ] Backup restaurado em banco novo; reversão ensaiada

### 11.5 Limitações honestas

- **Teste local ≠ PostgreSQL real.** A concorrência foi provada com duas stores e pools `pg` reais sobre PGlite servido por `pglite-socket`; o multiplexador dele já serializa transações num único backend, então a **exclusão real do advisory lock entre backends** só é comprovada na homologação no Supabase.
- **Partida a frio:** abrir pool, verificar schema e autenticar a cada nova instância adiciona latência; o pacote inclui PGlite e pdfjs (tamanho do bundle) **[verificar limites]**.
- **Tempo máximo de execução** das Functions depende do plano; `maxDuration` não foi fixado **[verificar]**. A espera pelo advisory lock está sujeita ao `statement_timeout` de 15 s.
- **Cron:** `vercel.json` traz `0 6 * * *` (uma vez por dia) como ponto de partida conservador; a frequência mínima e a precisão do plano gratuito precisam ser conferidas **[verificar]**. Avisos com o navegador fechado ficam limitados a essa frequência.
- **Supabase Free:** projetos podem ser pausados por inatividade e têm cotas de banco/Storage **[verificar termos atuais]**.
- **TypeScript dos pacotes do monorepo** (`@imperador/domain`/`contracts` exportam `.ts`): o empacotador do Vercel precisa transpilar esses arquivos; se não o fizer, pré-empacotar a Function no build **[verificar no primeiro deploy de prévia]**.
- **Arquivos privados:** `createSupabaseStorage` está pronta e exposta em `ServerlessInstance.objectStorage`, mas a ligação com a Biblioteca (G3) depende de a store/rotas receberem uma `ObjectStorage` injetada.
- Serialização global por transação: adequada a um único usuário; não é escala horizontal de escrita.


## 12. Plataforma e segurança — G5 (07/12/2026)

### 12.1 Harness PostgreSQL pelo protocolo real
`v1/tests/pg/harness.ts` sobe um PGlite em memória atrás de `@electric-sql/pglite-socket` (portas 8781–8785; a G7 usa 8786–8789) e a camada `db-driver` conecta com o driver `pg` **real** por TCP em 127.0.0.1 (`sslmode=disable`, aceito só no loopback e fora do modo hospedado). `startPgSocket()` devolve a `DATABASE_URL` de um banco (reutilizável por outras frentes); `startPgRouter()` atende vários bancos numa só porta, escolhendo a instância pelo nome do banco da mensagem de partida do protocolo.

```
cd v1
node scripts/test-pg.mjs            # harness direto + conjunto representativo, uma suíte por vez
node scripts/test-pg.mjs --only tests/f1-projetos.test.ts
node scripts/test-pg.mjs --list
```
Nas suítes comuns, `tests/pg/preload.ts` redireciona cada `createStore({ dataDir })` para um banco próprio no roteador (gancho `setPgliteRedirectForTests` do `db-driver`, só para testes). Casos de evolução N→M e de bloqueio por arquivo dependem do formato em disco do PGlite e ficam de fora.

**Divergências do driver `pg` encontradas** (relevantes para o pooler do Supabase):
- **Array JS em parâmetro `json/jsonb`:** o `pg` envia literal de array PostgreSQL e o servidor recusa (`invalid input syntax for type json`); o PGlite aceitava. Regra: serializar com `JSON.stringify` antes de passar a `jsonb`. Arrays para `text[]`/`int[]` funcionam igual nos dois.
- **Tipos devolvidos:** com `pgliteCompatibleParser`, int8, numeric (texto), float8, date, timestamptz, jsonb, arrays, bool e bytea chegam idênticos ao PGlite (provado por teste).
- **Schema:** as migrações 001–030 aplicadas pelo `pg` produzem o mesmo catálogo (colunas, restrições, funções) que o PGlite direto.
- **Advisory lock de instância:** o PGlite tem uma única sessão de backend, então o lock de sessão é reentrante entre conexões no harness; a exclusão entre duas instâncias continua provada só pelo driver falso. No Supabase, o lock de **sessão** exige conexão direta ou *session pooler*; o *transaction pooler* (porta de transação) não preserva lock de sessão nem `SET` de sessão — com ele, use `instanceLock: 'none'` + serialização por transação (seção 11).
- **Transações no harness** são isoladas pela fila do pglite-socket (não por MVCC); concorrência real com MVCC fica para a homologação no Supabase.

### 12.2 Bloqueio de conta sem negação de serviço ao dono
- **Por cliente primeiro** (HMAC do IP, só com `V1_TRUST_PROXY=true`): 5 falhas em 15 min → bloqueio de 15 min que dobra até 24 h, só para aquele cliente.
- **Por conta:** 10 falhas na janela → apenas **atraso progressivo curto** (30 s, dobrando, no máximo 15 min por ciclo). Nunca 24 h. Um ataque distribuído atrasa o dono, não o tranca.
- **Recuperação:** o atraso expira sozinho; `scripts/reset-access.mjs --clear-throttle` limpa todos os contadores (servidor parado).
- **Proxy/WAF (obrigatório na produção):** limitar `/api/auth/login` por IP antes da aplicação (ex.: 10/min por IP com rajada pequena) e bloquear origens abusivas; no Vercel, usar as regras de firewall/limite da plataforma **[verificar recursos do plano]**. Sem `V1_TRUST_PROXY`, não há limitação por cliente na aplicação: só o atraso da conta.

### 12.3 Recuperação de acesso (break-glass)
Somente console, servidor **parado**, nunca por HTTP. Senha **e/ou** TOTP; sempre revoga todas as sessões e grava `hosted_auth_events` com origem `console` (migração 030: eventos `access.reset`, `throttle.cleared`).
```
node --import tsx scripts/hash-password.mjs            # gera o hash (a senha não aparece)
V1_RESET_PASSWORD_HASH='<hash>' node --import tsx scripts/reset-access.mjs --data-dir <dir> --set-password --disable-mfa
#   → mostra o plano e o código; nada muda
... mesmo comando ... --confirm REDEFINIR-XXXXXXXX
```
Para PostgreSQL use `--postgres` (lê `DATABASE_URL`). O "servidor parado" é verificado pelo bloqueio de instância (arquivo no PGlite, advisory lock no PostgreSQL); no serverless (sem lock de sessão) pause as implantações antes. Execução sempre com chamado e dupla validação; remova `V1_RESET_PASSWORD_HASH` depois.

### 12.4 Logs estruturados
`apps/api/src/logger.ts`: uma linha JSON por pedido em **stdout** (igual no processo local e na Vercel Function): `ts`, `level`, `msg`, `id` (correlação, devolvido em `X-Request-Id`), `method`, `route` (sem consulta; UUIDs e números viram `:id`), `status`, `ms`, `client` (HMAC do IP, só no hospedado) e, em falha inesperada, só o tipo/código técnico. Nunca corpo, cookies, tokens, cabeçalhos de autenticação, parâmetros nem mensagens de erro. Ligado sempre no hospedado; no local só com `V1_LOG_REQUESTS=true`. A entrada serverless (G7) deve passar `requestLog: createRequestLogger({ secretKey, mode: 'hosted' })` a `createRequestHandler`. Sem arquivo de log local; retenção definida no provedor.

### 12.5 QR do TOTP
O cadastro do segundo fator mostra um código QR gerado **localmente** (`qrcode`, sem rede; SVG desenhado pelo React) ao lado da chave digitável e do endereço `otpauth://`.

### 12.6 Ensaio de restauração e contrato
- `tests/g5-restore.test.ts`: dados fictícios → backup (`scripts/backup-lib.mjs`) → restauração em diretório novo → abre e compara contagens por tabela e hashes do conteúdo.
- Roteador `/api/v1/`: `tests/g5-router.test.ts` sonda todos os métodos não declarados de cada caminho do contrato e formatos fora dele: 404/405, sem evento nem revisão nova.
