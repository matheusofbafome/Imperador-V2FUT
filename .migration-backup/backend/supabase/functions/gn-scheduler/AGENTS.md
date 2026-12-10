# Agendador de programas de estudo

Herdar `../AGENTS.md`. Regras compartilhadas em `../_shared/context.mjs`; orquestração em `../_shared/study-scheduler.mjs`.

- Endpoint técnico sem JWT de usuário: autenticação própria obrigatória por token dedicado; verificar o hash com RPC exclusiva de service_role antes de qualquer claim ou escrita. Nunca aceitar proprietário, data, comandos ou prioridades no body.
- Segredo original somente no Vault e na requisição interna do Cron. Nunca usar ou enviar a chave administrativa como token do Cron; Edge usa somente suas variáveis automáticas para chamar RPC.
- Identidade vem da allowlist ativa única. Fuso vem das preferências persistidas; tempo vem do banco. Retentativas/CAS usam `gn_commit`; lote limitado e lease recuperável.
- Uma tarefa aberta por programa, identidade por ocorrência, sem fila de dias perdidos. Avisos persistentes para conflitos de horário e meta; sem prazos inventados, tempo realizado, certificação ou OpenAI.
- Migração e código não significam job ativo. Ativação exige configuração administrativa, teste real e confirmação de liveness. Pausa do plano Free interrompe o agendamento; retomada conserva a regra gradual.
