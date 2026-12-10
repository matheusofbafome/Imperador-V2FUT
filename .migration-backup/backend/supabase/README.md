# Backend V1

Contrato: `../../contratos/v1.md`. A pasta contém a migração do registro de entidades, a Edge Function autenticada e testes negativos de autorização. Nenhum arquivo contém o proprietário real, dados importados ou credenciais.

## Aplicação

1. Aplicar `migrations/20261124173823_neural_v1.sql` no projeto privado criado para o aplicativo.
   A extensão de metas por período e programas de estudo é aditiva: `migrations/20261124180517_goals_study_programs.sql`. A migração inicial permanece intacta.
   O agendador usa a migração aditiva `20261124183333_deterministic_study_scheduler.sql`; ela não ativa Cron. Seguir [SCHEDULER.md](SCHEDULER.md) para configuração pausada, teste e ativação posterior.
2. Criar o único usuário pelo fluxo administrativo autorizado; desabilitar signup e login anônimo.
3. Inserir somente seu UUID em `gn_allowed_owner`. A constraint singleton recusa um segundo proprietário. A workspace é criada atomicamente no primeiro commit.
4. Definir `GN_ALLOWED_ORIGINS` com as origens Vercel exatas. URL e dicionários de chaves automáticos do Supabase são lidos pela função; overrides `GN_SERVICE_KEY`/`GN_PUBLISHABLE_KEY` só quando necessários. Chaves modernas usam `apikey`; não viram Bearer. O frontend recebe apenas URL/chave publicável.
5. Implantar `functions/gn-api`. `verify_jwt=true` continua ativo e a função confere o usuário com Auth.
6. Executar `tests/v1_negative.sql` e os testes HTTP de bootstrap/comando antes de importar dados reais.
7. Importar a seleção autorizada por entidades com IDs/fontes estáveis; manter a cópia/manifesto em `private/` fora do Git/deploy.

CLI fixada usada para gerar o nome da migração: `npx --yes supabase@3.4.0 --workdir backend migration new neural_v1`. Comandos de deploy devem ser conferidos com `--help` na versão usada, com o projeto alvo explícito.

## Recuperação

- Um comando inteiro é uma transação. Falha de constraint reverte entidades, links, razão financeira, revisão e recibo.
- Falha de rede com resultado incerto: retentar o mesmo comando/ID. Repetição retorna recibo; não criar outra operação para “garantir”.
- Conflito de versão: recarregar e reconciliar a intenção. Não sobrescrever entidade atual com snapshot antigo.
- Exportação de bootstrap inclui dados privados e é somente autenticada. Para backup completo, incluir entidades, workspace, links, operações e razão financeira via ferramenta administrativa em arquivo privado; Auth/Storage têm procedimentos próprios.
- Restaurar primeiro em ambiente de teste, revalidar referências e invariantes e comparar contagens/hashes. Não declarar backup restaurável apenas porque um arquivo foi criado.
- Reverter implantação não deve derrubar tabelas ou apagar dados. Preferir correção aditiva com nova migração; não reaplicar SQL destrutivo.

## Limites explícitos desta entrega

- Gateway e banco persistem o núcleo e validam as operações. A função `gn-intelligence` concentra chamadas OpenAI; o gateway informa a capacidade conforme configuração, chave, política e scheduler, sem expor segredos. Estado real em [Inteligência](../inteligencia/README.md).
- O agendador determinístico de programas de estudo está implementado em `gn-scheduler`, com configuração/ativação separadas e job inicialmente pausado. [Operação, limites e testes](SCHEDULER.md). Migração/código isolados não comprovam uma execução cloud.
- Automação determinística e inteligência possuem funções, autorização e ativação próprias. Configuração e cobertura do núcleo ficam em [SCHEDULER.md](SCHEDULER.md); fila/reserva de orçamento OpenAI em [FILA_E_ORCAMENTO.md](../inteligencia/FILA_E_ORCAMENTO.md). Nenhuma dessas funções comprova entrega de push.
- Storage de anexos reais não está exposto. Conhecimento inicial usa metadados e trechos da seleção autorizada.
- RLS é testada por papéis diferentes; modo local do protótipo não é segurança da implantação.

Os testes locais incluem o SQL real em PostgreSQL embutido (PGlite 0.6.0), centavos, referências, datas, transações, CAS e negativos. A função foi checada com Deno 2.9.6. Testes locais não substituem a verificação do projeto cloud escolhido.
