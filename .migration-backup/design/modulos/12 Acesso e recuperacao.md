# Acesso e recuperação

Estado: especificação funcional. Método final de login/recuperação aguarda confirmação antes de implementar.
Modelo: um único proprietário master, com identidade autorizada no servidor; nenhum cadastro público.
Visual e componentes: [[../visual/Sistema visual|Sistema visual]].

## Objetivo, entradas e saídas

- Permitir acesso privado e recuperação legítima sem expor o cofre, dados ou credenciais.
- Entrada: identidade autorizada, credenciais pelo formulário seguro e comprovantes do fluxo de recuperação.
- Saída: sessão validada, encerramento de sessão ou confirmação de recuperação; nunca dados antes da autorização.
- Proposta de fluxo-base: e-mail e senha com recuperação por e-mail; OAuth/MFA dependem de escolha posterior.
- Criar o master administrativamente e desativar cadastro público; “master” não significa privilégio administrativo no navegador.
- Links: [[01 Dashboard]], [[11 Configuracoes]], [[10 Notificacoes]].

## Regiões e comportamento responsivo

- Tela pública minimalista: marca, título “Entrar”, formulário e recuperação; sem nomes de projetos ou prévias pessoais.
- Desktop: cartão central com largura controlada; mobile: formulário em uma coluna, teclado adequado e ação alcançável.
- Gerenciador de senhas, colagem e preenchimento automático permitidos; botão de mostrar senha tem rótulo acessível.
- Campo com erro recebe mensagem associada e foco; resposta de acesso negado não identifica qual credencial falhou.
- Dentro de Configurações, seção Conta mostra identidade abreviada, sessão atual e ações de recuperação/saída.
- Durante revalidação de sessão, apresentar tela neutra; nunca piscar dados privados antes do bloqueio.
- Ao retornar do login, abrir apenas rota interna permitida; destino padrão é Dashboard.

## Fluxo: entrar

1. Abrir o aplicativo; verificar a sessão sem carregar conteúdo privado antes da validação.
2. Se não houver sessão, apresentar o formulário e campo de retorno interno validado.
3. Enviar credenciais ao serviço de autenticação configurado; bloquear cliques repetidos enquanto a tentativa está em curso.
4. Backend confere a identidade autorizada; estar autenticado por outra conta não concede acesso.
5. Em sucesso, carregar preferências e navegar à rota permitida; registrar somente evidência técnica mínima.
6. Em falha, mostrar mensagem genérica e permitir nova tentativa segundo limites do serviço.
7. Se MFA for adotado, exigir etapa adicional antes de conceder a sessão suficiente ao acesso privado.

## Fluxo: recuperar acesso

1. Acionar “Esqueci a senha” e informar e-mail; retorno visual é genérico, exista ou não a conta.
2. Limitar reenvios e informar espera; não exibir token, link completo ou identidade em logs/analytics.
3. Abrir link de recuperação válido pelo canal escolhido; rejeitar expirado, reutilizado ou de destino não permitido.
4. Exibir formulário de nova senha somente com contexto de recuperação válido.
5. Validar a política real do provedor, permitir gerenciador de senhas e confirmar a atualização.
6. Encerrar sessões antigas conforme capacidade/configuração verificada do provedor; mostrar resultado sem promessa não testada.
7. Voltar ao login; recuperação não concede acesso a uma identidade fora da lista autorizada.

## Fluxo: sair e perder a sessão

1. Ao acionar “Sair”, avisar sobre rascunhos não salvos somente se existirem.
2. Encerrar sessão e limpar consultas, caches privados e conteúdo sensível da memória da interface.
3. Retornar à tela pública; botão Voltar e restauração de aba não podem revelar dados anteriores.
4. Se a sessão expirar durante edição, preservar apenas o mínimo seguro em memória enquanto a tela está bloqueada.
5. Após novo login do mesmo master, oferecer recuperar edição ainda existente e revalidar a versão do registro.
6. Não prometer preservação após recarregar/fechar; nenhum rascunho sensível persistido em disco por padrão.

## Campos e validações

| Campo | Regra e apresentação |
|---|---|
| E-mail | Formato válido, normalização compatível com Auth; não divulgar se pertence ao master. |
| Senha | Política vigente do provedor; não inventar validade ou complexidade diferente da configuração real. |
| Mostrar senha | Controle local transitório; nunca grava conteúdo, métricas ou eventos de texto digitado. |
| Nova senha | Enviada somente no fluxo válido; confirmação local e política do provedor aplicadas. |
| Retorno | Caminho interno permitido; rejeitar URL externa e esquemas não previstos. |
| Sessão | Expiração/revogação tratadas pelo SDK e backend; papel não derivado de campo editável do perfil. |
| MFA futuro | Método e recuperação definidos antes da ativação; códigos de recuperação nunca guardados no cofre do projeto. |
| Recuperação | Token de uso e prazo geridos pelo provedor; não anexar a logs, arquivos ou mensagens de erro. |
| Dispositivo | Nome amigável futuro opcional; não usar fingerprint invasivo como requisito de login. |

## Ações e sincronização

| ID / ação | Efeito | Sincronização |
|---|---|---|
| A01 Entrar | Solicita sessão e valida master. | Libera dados após autorização; segue destino interno permitido. |
| A02 Mostrar/ocultar senha | Alterna apresentação local. | Nenhuma requisição ou gravação. |
| A03 Solicitar recuperação | Aciona mecanismo configurado com resposta genérica. | Apenas canal de recuperação, sem tarefa ou aviso pessoal duplicado. |
| A04 Reenviar recuperação | Nova tentativa quando permitida. | Respeita rate limit; não cria contas. |
| A05 Definir nova senha | Atualiza credencial no contexto válido. | Revogação/retorno conforme fluxo testado. |
| A06 Sair | Encerra sessão atual e limpa dados da interface. | Outras sessões só mudam se operação explicitamente abrangê-las. |
| A07 Encerrar outras sessões | Ação futura confirmada e autenticada. | Exibe resultado real por capacidade do provedor. |
| A08 Reautenticar | Recupera acesso após expiração. | Reconsulta versões antes de permitir gravação pendente. |
| A09 Gerenciar MFA | Ação futura com ativação e recuperação verificadas. | Estado de segurança, sem alterar dados de projetos. |

## Estados e falhas

- Carregando: botão indica tentativa, campos preservados só enquanto necessário; impedir envio duplicado.
- Sem sessão: tela pública; não é “erro” nem revela quantidade de projetos ou tarefas.
- Credencial inválida: mensagem genérica, sem confirmar existência de e-mail.
- Rate limit: mostrar tempo/condição disponível e manter recuperação acessível quando permitida.
- Offline: explicar impossibilidade de validar; não liberar acesso com uma flag local.
- Sessão expirada: bloquear consultas/mutações e limpar dados visíveis; reautenticação revalida estado.
- Conflito entre abas: logout/revogação atualiza demais abas; envio iniciado antes da revogação tem resultado consultado.
- Link inválido/expirado: ação para solicitar outro, sem exibir o token ou reproduzir o link sensível.
- Erro do provedor: texto compreensível e identificador técnico sem dados pessoais; não solicitar senha no chat.

## Inteligência, entrega e critérios

- Nenhuma chamada à OpenAI participa de login, senha, recuperação, autorização ou decisão de liberar dados.
- Inicial: método confirmado, conta única, sessão, saída e recuperação testada; nenhum cadastro público.
- Expansão: MFA, gestão de sessões/dispositivos e método adicional, apenas após testar recuperação e revogação.
- Aceitar quando anônimo e outro usuário autenticado não acessarem tabelas, arquivos, funções ou rotas privadas.
- Aceitar quando token expirado/reutilizado e retorno externo forem recusados sem vazamento.
- Aceitar quando sair ocultar dados em todas as superfícies da aplicação previstas e reabrir exigir validação.
- Aceitar quando o fluxo funcionar com teclado, gerenciador de senhas, falha de rede e orçamento de IA esgotado.
