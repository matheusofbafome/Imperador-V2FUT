> REFERÊNCIA ENCERRADA EM 03/12/2026. Não é uma instrução vigente de implementação ou publicação. A direção atual está em [V1 Oficial](../V1.md). O conteúdo abaixo preserva o projeto anterior.

# Gerenciador Neural

Base de um aplicativo pessoal para projetos, tarefas, rotina e calendário, com OpenAI em segundo plano e referências do Obsidian.

Código no [repositório privado do GitHub](https://github.com/matheusofbafome/gerenciador-neural), branch `codex/v1-private`. Cofre, dados operacionais, backups e credenciais permanecem fora do repositório. A publicação na Vercel continua pelo fluxo de release validado; o envio ao GitHub não configura deploy automático.

**Estado:** V1 privada publicada e liberada para uso em [gerenciador-neural.vercel.app](https://gerenciador-neural.vercel.app), preservando o visual Windows XP. Frontend TypeScript/Vite e backend Supabase com RLS e comandos versionados, nos planos gratuitos. Login, preferências e importação seletiva de Engenharia foram confirmados; reimportação idempotente. Atena tem identidade visual, assistência nos formulários, jornadas e conversa direcionada com histórico e desfazer implementados e publicados.

Atena já respondeu a formulários reais e concluiu um fluxo guiado com proposta, criação vinculada a projeto/matéria, recarga do histórico e desfazer confirmado. Os dois agendamentos estão ativos e chamadas técnicas retornaram `noop`; isso não comprova geração contínua de todos os fluxos. O backup final teve restauração local conferida. A verificação técnica final em produção confirmou os rótulos, a preservação de registros e a resposta contextual da Atena sem sobrescrever o formulário. Isso não equivale a aprovação de todos os cenários dos sete subsistemas. Evidências e limites em [Primeira versão privada](<../PRIMEIRA_VERSAO.md>).

- [Definição funcional, dados, piloto e sequência de construção](<Contrato anterior.md>)
- [Preparação da primeira versão privada](<../PRIMEIRA_VERSAO.md>)
- [Relatório completo do projeto e revisão das pendências](<../RELATORIO_DO_PROJETO.md>)
- [Desenho do sistema — entrada do cofre Obsidian exclusivo](<Indice de design anterior.md>)
- [Protótipo navegável XP — abrir no navegador](<../../design/prototipo/index.html>)
- [Instruções gerais e mapa de agentes por área](<Diretrizes anteriores.md>)
- [Infraestrutura, orçamento e fontes oficiais](<../INFRAESTRUTURA.md>)
- [Design](<../../design/AGENTS.md>) · [Frontend](<../../frontend/AGENTS.md>) · [Backend](<../../backend/AGENTS.md>) · [IA](<../../backend/inteligencia/AGENTS.md>)

Frontend: Vercel gratuita. Backend: Supabase gratuito. IA: somente OpenAI API, com teto de US$ 15/mês. A implementação segue os contratos de `agent.md` e `contratos/v1.md`.

## Desenho e protótipo

Abrir `design/` como cofre no Obsidian. `00 Inicio.md` conduz aos 12 módulos de especificação, às jornadas e aos sete quadros: mapa, dashboard, sincronização, design/estados, módulos/submódulos, sistema de Tarefas e subsistemas/primeira versão. Referências oficiais orientam o aprofundamento funcional; o visual XP foi aprovado e preservado.

`design/prototipo/index.html` abre diretamente no navegador, sem instalação nem rede. Dados fictícios ficam apenas em memória e recarregar reinicia a demonstração. Esse protótipo permite avaliar navegação e interações; não comprova autenticação, armazenamento, IA ou notificações de produção.

**Protótipo para avaliação de Matheus, com visual XP preservado.** Os sete subsistemas têm navegação e fluxos próprios; a base do Calendário permanece. A versão local inclui:

- [Sistema de Tarefas](<../../design/sistemas/tarefas/00 Sistema de tarefas.md>): Central, Entrada, Execução, Agenda, Acompanhamentos, Revisão e Automação. Triagem, Kanban/lista, checklist/subtarefas, dependências, filtros/vistas locais, cancelamento/arquivo e lotes reversíveis usam os mesmos registros.
- Projetos em espaço independente, com portfólio e plano por etapas, critérios, marcos, dependências e referências; tarefas continuam vinculadas por ID; conclusão revisada, arquivo e restauração não encerram registros vinculados automaticamente.
- Estudos em grupo próprio: matérias vinculáveis a vários projetos, cronograma, cronômetro com pausas, sessões, revisões e materiais; tempo contado uma única vez.
- Finanças: contas identificadas por banco/nome/apelido/tipo/moeda; categorias, avulsos, fixos e parcelas vinculáveis a vários projetos sem duplicar valores; baixas, estornos com motivo, transferências, caixa e orçamento mensal com realizado/comprometido/projeção.
- Rotina com Central, Hábitos, Sequências, Histórico, Inspiração e Revisão; Saúde com Central, Registro, Histórico, Fatores e Privacidade.
- Conhecimento com Biblioteca, Documentos, Importação simulada e Revisão; estados e fontes identificáveis, sem leitura real do cofre.
- Avisos internos que acompanham a navegação enquanto a página está visível, com adiamento, dispensa e silêncio; sem OpenAI conectada.
- Acompanhamentos por intervalo, com no máximo uma tarefa aberta e geração gradual; data esperada separada de prazo. Meu dia recebe texto e oferece prévia, aplicação e desfazer conforme três modos de autonomia.
- Captura rápida de tarefas, horários de estudo e contas a pagar/receber, pelo botão global ou Ctrl/Cmd+K; sem registrar pagamento ou estudo realizado automaticamente.
- Começar/Encerrar dia opcionais, com seleção de pendências flexíveis, prévia de capacidade/conflitos, aplicação e Desfazer. Prazo confirmado e dia planejado têm rótulos próprios; planejamento passado recebe Replanejar.
- Barra inferior com sete espaços: Tarefas, Projetos, Financeiro, Estudos, Saúde, Rotina e Conhecimento. Cada espaço conserva sua última seção por contexto, mantendo os registros e vínculos compartilhados.

[Acompanhamentos e plano do dia](<../../design/fluxos/Acompanhamentos e plano do dia.md>) define esse fluxo. O protótipo interpreta somente padrões reconhecidos por regras locais; texto ambíguo permanece pendente, sem simular compreensão livre por IA.

Esses básicos pertencem à primeira versão de produção planejada. A implementação local e as verificações estão na [cobertura do desenho](<../../design/visual/Cobertura do desenho.md>). O runtime de produção fica em `frontend/`; persistência, autorização e operações financeiras foram implementadas e passam por testes locais e cloud. O scheduler implementa persistência de ocorrências e avisos internos com a página fechada, com os agendamentos ativados e chamadas técnicas confirmadas sem novas ocorrências; pop-up/som exigem aplicativo aberto e push externo não está implementado. A assistência da Atena está publicada e teve respostas reais de formulário e um fluxo guiado com criação/reversão após recarga confirmadas. Os cenários reais dos sete subsistemas não foram todos exercitados. A cópia vazia reservada a Matheus fica em `private/prototipo-matheus/` e não recebe alterações desta implementação.

## Contexto local privado

`Obsidian/` contém a cópia do cofre solicitada para referência. O original permanece a fonte canônica. Não editar essa cópia como um segundo cofre principal, enviá-la ao modelo por inteiro ou usá-la como conteúdo público do site.

`private/obsidian-copy-manifest.json` registra origem, destino, arquivos, tamanhos e hashes da verificação local. A cópia e o manifesto são ignorados por Git e Vercel. Não representam sincronização contínua nem incluem documentos externos apenas vinculados pelas notas.

Publicação usa somente `frontend/` como raiz, a partir de staging explícito sem dados privados. Nenhuma chave deve entrar no repositório. O protótipo não deve ser confundido com a implementação de produção.
