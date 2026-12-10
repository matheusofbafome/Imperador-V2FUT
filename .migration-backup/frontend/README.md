# Frontend privado

Interface XP do Gerenciador Neural, com sete espaços conectados: Tarefas, Projetos, Financeiro, Estudos, Saúde, Rotina e Conhecimento. TypeScript/Vite monta o runtime DOM somente depois de autenticar e obter permissão do backend.

## Executar

Copiar `.env.example` para configuração local e preencher somente URL e chave pública do Supabase. `VITE_AUTH_METHOD=password` usa email/senha; `otp` exige canal de email configurado no backend. Não há cadastro público nem email proprietário no código.

```text
npm ci
npm run dev
npm test
npm run build
```

Implantação: raiz `frontend/`, saída `dist/`. O build não lê o Obsidian nem a pasta privada. A autenticação não publica os dados: as consultas e comandos exigem o proprietário autorizado no Supabase.

## Persistência

O bootstrap retorna entidades por ID e versão. O adaptador mantém uma entidade para todas as visões. Lotes têm identificador idempotente, revisão base e versões esperadas. O servidor valida e confirma a transação; falha não vira sucesso local. Operações de caixa usam comandos financeiros próprios.

O runtime conserva os componentes e regras determinísticas testadas no protótipo, com inicializadores vazios, IDs únicos e datas reais. O protótipo original permanece separado. Não há envio do cofre ou conexão OpenAI pelo frontend.

Avisos internos são verificados enquanto a aplicação está aberta. Um cronômetro reaberto é restaurado pausado a partir do último tempo confirmado; tempo de página fechada não é contado como estudo. Concluir uma tarefa não gera minutos. A finalização da sessão pode concluir explicitamente a tarefa vinculada, na mesma gravação.

## Fontes técnicas

- [Autenticação por senha](https://supabase.com/docs/guides/auth/passwords)
- [Email OTP e prevenção de cadastro automático](https://supabase.com/docs/guides/auth/auth-email-passwordless)
- [Validação do usuário autenticado](https://supabase.com/docs/reference/javascript/auth-getuser)

Decisão: TypeScript/Vite com módulos DOM próprios, sem uma segunda árvore React sobre a interface existente. Isso preserva os controles XP e mantém autenticação, transporte e persistência fora da demonstração.
