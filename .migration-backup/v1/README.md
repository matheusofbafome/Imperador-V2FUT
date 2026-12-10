# V1 Oficial — execução local

**Pausa em 04/12/2026:** a fonte de Biblioteca/Estudos está presente, mas sua validação final não terminou. Ler [estado e retomada](../docs/V1.md#passagem-para-outra-ia) antes dos comandos abaixo. A checagem atual falha em uma asserção de teste. **Não iniciar o ambiente padrão antes do ensaio em cópia:** código até schema 14, banco principal verificado até 11. Prévia principal desligada; proteger dados e confirmar qualquer bloqueio residual. [Entrada para outra IA](../COMECE_AQUI.md).

Portal React/TypeScript, Motor de Interface independente e ciclo persistente Projeto → Tarefa → Progresso. O percurso interativo da Atena usa esses mesmos controles e recibos; a API local do núcleo também aceita o operador Dot autenticado.

## Executar

Requer Node.js 24 e npm. Dentro desta pasta:

```powershell
npm ci
npm run dev
```

Abra <http://127.0.0.1:8761>. A API só escuta `127.0.0.1:8762`; o frontend começa depois de o banco estar pronto. `Ctrl+C` encerra o ambiente iniciado no terminal e fecha o banco. Portas podem ser alteradas com `V1_WEB_PORT` e `V1_API_PORT`.

O banco começa **vazio** e persiste em `../private/imperador-v1-data/`, fora de Git e do build. `V1_DATA_DIR` permite selecionar outro diretório dedicado. A leitura do estado reconcilia checagens de acompanhamentos e práticas de programas configurados, sem fila retroativa; os exemplos dos testes ficam em bancos temporários separados. Não apontar essa variável a bancos anteriores.

O modo local pertence à conta do computador. Cookie, CSRF, origem, proprietário e âmbito são verificados, mas isso não é autenticação hospedada nem acesso remoto. Não exponha este servidor na rede. [Contrato da API local](apps/api/README.md).

## Usar

Tarefas pode ser o ponto de partida: “Criar tarefa” exige título e prazo e aceita “Sem projeto”. As abas Todas/Avulsas/De projetos e as visões Lista/Quadro Kanban/Calendário mostram os mesmos registros. Filtros e troca de visão não alteram situação; Registrar avanço e Concluir confirmam operações reais. O guia de boas-vindas continua ensinando o ciclo vinculado abaixo.

“Gerenciar projeto” e “Gerenciar tarefa” permitem editar, ordenar, vincular/desvincular, reabrir e excluir conforme o tipo de registro. “Corrigir registro” altera progresso existente. Exclusões mostram o efeito antes de confirmar; alterações concorrentes conservam campos editados para revisão. Resposta perdida deve ser recuperada no aviso superior pelo mesmo pedido.

1. Abra Projetos: preencha nome/resultado e escolha as partes que deseja preparar agora. O percurso pode incluir organização, relações, etapas/marcos ou molde, Estudos, primeiras ações e referências. A revisão confirma vínculos, ocorrências e conflitos; só “Salvar projeto” grava o conjunto. Voltar preserva o rascunho.
2. Prepare tarefas com prazo durante a criação ou acrescente-as no detalhe. Se uma primeira tarefa elegível já nasceu no conjunto, o guia da Atena segue para ela sem pedir uma duplicata.
3. Na tarefa, registre um avanço ou confirme a conclusão quando realmente terminar.
4. Volte ao projeto ou ao painel: contagens e histórico refletem os registros confirmados.

“Começar com a Atena” inicia o percurso real; “Guia da Atena” na barra permite pausar/retomar ou rever sem duplicar registros. Tarefas oferece filtros de projeto/situação e ações de avanço/conclusão na linha. Todos os campos, seletores, botões e diálogos são primitivos do motor.

Etapas e marcos ficam em uma seção recolhível do projeto. Tarefas podem ser vinculadas a etapas; remover uma etapa exige destino e conserva o progresso. Alcançar um marco exige critério e evidência, sem concluir o projeto automaticamente.

O ambiente Atena reúne orientação local sobre projetos, tarefas, progresso e recuperação. “Ajuda” na barra explica a tela atual sem sair dela ou alterar o rascunho. Atividade mostra alterações confirmadas, com filtro de origem e páginas anteriores; os nomes/vínculos representam a leitura atual, sem recuperar conteúdo excluído. Ambas as áreas também estão na paleta de comandos. A conversa generativa e a conexão real com Dot continuam pendentes.

`Ctrl+K` / `Cmd+K` abre navegação, ações e densidade. Contexto pessoal/profissional e densidade são preferências locais; registros permanecem no banco. Celular e tablet indisponíveis; janelas menores de computador continuam permitidas.

Um pedido sem resposta não vira “salvo” nem é descartado. A interface consulta o recibo ou reenvia a mesma operação; contexto e identificador sobrevivem à recarga da mesma aba. Somente esse pedido temporário fica em `sessionStorage` até a confirmação.

## Verificar

```powershell
npm run build
npm test
npm run test:e2e
npm run test:engine-browser
```

As contagens e a cobertura verificadas ficam em [docs/V1.md](../docs/V1.md). As suítes usam dados fictícios isolados e verificam persistência, autorização, API Dot, recuperação, tour, controles, foco e acessibilidade automatizada. O ensaio isolado do motor inclui Checkbox/Switch, seleções e diálogos aninhados, além da geometria do guia. Resultados do navegador: `../.local/v1-implementation/browser-report/` e `browser-results/`.

TypeScript e o guard fazem parte do build. O guard percorre fontes e importações locais, bloqueando cores fora dos tokens, estilos inline, classes arbitrárias, controles crus/imports de UI externos nas telas e referências ao código anterior. ECharts tem entrada própria e não é carregado pelo portal inicial. O Rollup usa a [distribuição oficial WebAssembly](https://rollupjs.org/migration) devido à política do Windows para bibliotecas nativas, sem alterar a segurança do computador.

## Estrutura e limites

- `apps/web`: shell, rotas, formulários, painel, cliente de comandos e catálogo tipado `data-tour-id`.
- `apps/api`: sessão local, transações, recibos e repositório PostgreSQL/PGlite.
- `packages/interface-engine`: primitivos, tokens, densidade, gráficos e paleta.
- `packages/domain` e `packages/contracts`: regras puras e tipos da V1.
- `database`: schema próprio, sem migração V3.
- `tests`: testes novos, sem aproveitar contagens de versões anteriores.

Inferência Atena, conexão externa real do Dot e sessão de navegador agente, autenticação hospedada, RLS de produção, backup/restauração operacional e ambientes restantes permanecem em etapas posteriores. Biblioteca/Estudos já estão em fonte e aguardam fechamento de prova; não reconstruí-los do zero. A API já possui [OpenAPI local executável](packages/contracts/openapi.local.json): 131 caminhos/185 operações em fonte (179 semânticas), versão 1.5.0; a ampliação inclui Conhecimento/Estudos, com validação HTTP final ainda pendente. Credenciais dedicadas são emitidas/rotacionadas/revogadas pela ferramenta descrita na API; o servidor calcula source e não aceita origem forjada. Nenhum token operacional foi emitido automaticamente. A V3 e os candidatos anteriores ficam intactos.

Uma instância por diretório de dados. Queda abrupta pode deixar bloqueio residual; conferir o processo antes de liberar o bloqueio, conforme [API](apps/api/README.md). Reinício normal e persistência foram testados; isso não certifica recuperação de disco danificado.

Escopo e estado canônicos: [docs/V1.md](../docs/V1.md). Arquitetura: [design/v1](../design/v1/Arquitetura.md).


Projetos e Tarefas: o prazo civil é obrigatório e aparece na criação. Mais opções abre prioridade, estimativa, subtarefa e dependências. Mais filtros reúne busca e prioridade. Lista, Kanban e Calendário mantêm os mesmos registros; o calendário mostra prazos, sem criar horários. Projetos sugere uma próxima ação elegível e distingue ações principais/subtarefas. Planejamento e correções preservam histórico e passam pelo mesmo servidor na UI/API. As capacidades anteriores e as pendências estão na [mineração e curadoria](../design/v1/Tarefas%20e%20visoes.md).

Acompanhamentos: escolha assunto, primeira checagem e intervalo de 3/5/7/15/30 dias. Projeto e limite externo são opcionais. O servidor cria uma tarefa datada em dia útil, no máximo uma aberta; ao concluir, agenda a próxima. Pausar conserva a pendência; resolver ou excluir exige tratá-la antes. Excluir a checagem pausa a regra. O ciclo de 60 segundos e a leitura do estado retomam a geração após reinício, sem fila retroativa. Tarefas antigas sem prazo aparecem com “Definir prazo”.

## Profundidade de Projetos e Tarefas

No projeto, “Organização” reúne critério, preparação e meta; “Relações” distingue hierarquia, pré-requisito e informação. “Revisar ciclo” apresenta pendências antes de concluir ou arquivar. A conclusão exige evidência; arquivo e restauração não concluem filhos. “Usar como molde” mostra a seleção de etapas/marcos e o destino antes de copiar a estrutura limpa.

Na tarefa, o ciclo inclui Entrada, Aguardando com motivo e cancelamento. Checklist é leve; converter transfere a obrigação para uma subtarefa com prazo. Prazo e horário separam natureza/fonte, limite externo e reserva de execução. Vistas salvas preservam filtros/visão no banco. Selecionar tarefas abre alteração em lote com prévia e Desfazer protegido. Arquivados ficam em filtro próprio; revisão e recuperação preservam rascunhos.

Datas/horários não inventam progresso. A fonte atual estende colisões a Tarefas, programas e blocos curriculares no mesmo âmbito, com validação final pendente; capacidade diária e calendário unificado continuam na sequência vigente. Provas, restauração e limites permanecem em [docs/V1.md](../docs/V1.md).

## Biblioteca e Estudos — fonte em validação

Conhecimento oferece busca/lista/leitor, classificação, referências, posição de leitura, documentos/evidências e atualização seletiva. Estudos oferece currículo ordenado, fontes/materiais, replanejamento do pendente, sessões medidas/manuais, avaliações e revisão FSRS no servidor. As consultas paginadas usam os mesmos registros e não replicam horas por projeto. UI/API compartilham comandos e recuperação por recibo. Upload privado de PDF/OCR e reflexão generativa não estão encerrados por este leitor.

A [passagem técnica](../docs/V1.md#passagem-para-outra-ia) descreve precisamente os testes parciais, as quatro falhas Chrome anteriores, correções ainda sem reexecução e a restauração 11→14 pendente. Executar PGlite/Chrome sequencialmente. Usar banco fictício separado para teste/demonstração, sem inventar progresso na conta principal.
