# Supabase, dados e infraestrutura

Herdar `../AGENTS.md`. Limites oficiais em `../../docs/INFRAESTRUTURA.md`.

- Esta pasta contém a configuração Supabase, migração V1 criada pela CLI, testes negativos e função implantável `gn-api`. A documentação operacional está em `README.md`; distinguir arquivos verificados localmente de implantação efetivamente confirmada.
- Cada tabela privada terá proprietário e RLS; relações, views, RPCs, funções privilegiadas e Storage também exigem revisão de acesso.
- Conta master criada administrativamente, cadastro público desativado. Nenhuma chave administrativa será usada no frontend.
- Schema deve conter constraints para unicidade, integridade e idempotência; políticas de SELECT/INSERT/UPDATE/DELETE precisam de testes negativos.
- Migrações versionadas no Git; seeds somente fictícios. Não guardar dumps reais, credenciais ou anexos no repositório.
- Cron seleciona trabalhos vencidos e funções executam lotes limitados. Prever pausa do Free, retomada e expiração de travas.
- Validar quotas e elegibilidade antes de habilitar recursos. Não ativar plano pago ou execução para mascarar inatividade.
- Exportação e restauração fazem parte da entrada em produção; não presumir backup automático do plano gratuito.
- Aceite: outro usuário e requisição anônima não acessam dados; repetição de jobs não duplica efeitos; restauração é verificada com dados de teste.
