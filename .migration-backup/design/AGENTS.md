# Design

Herdar `../AGENTS.md`. Escopo e dados: `../agent.md`.

- Responsável pela navegação, fluxos, linguagem visual, componentes, estados vazios/erro/carregamento e acessibilidade.
- Desenhar primeiro o fluxo Hoje → Projeto → criar tarefa → lista/pop-up → calendário. Design não altera a semântica de prazo, status ou autorização.
- Prever computador e celular, teclado, contraste, foco e informação além da cor. Usar português claro, datas locais e rótulos de fonte/automação sem jargão técnico.
- Atena atua em segundo plano e oferece sugestões nos campos, próximos passos e conversa direcionada opcional, conforme `fluxos/Preenchimento assistido.md`. Nome/logo seguem `visual/Atena.md`. Avisos e tarefas automáticas permitem entender o motivo, editar, dispensar e desfazer.
- Indisponibilidade da Atena ou saldo de IA esgotado suspende novas automações. Consulta, salvamento manual, exportação, medição e apresentação de avisos existentes permanecem disponíveis; indisponibilidade de rede/banco tem tratamento próprio.
- Separar pessoal, profissional e estudos nos filtros; não mostrar conteúdo íntimo em previews externos.
- Usar dados fictícios em wireframes, imagens e protótipos. Não incorporar notas, documentos ou capturas reais do cofre a assets.
- Documentar tokens e componentes aqui quando escolhidos; frontend implementa o sistema visual, sem uma segunda especificação divergente.
- Critério: o usuário identifica a próxima ação, o prazo e a origem sem depender de cor ou conhecimento técnico.

## Direção escolhida e organização atual

- Matheus escolheu **Windows XP como base visual**: linguagem Luna, barras azuis, creme, ícones coloridos, botões em relevo e barra Iniciar. A aplicação mantém comportamento web, acessibilidade e adaptação móvel; não é um sistema operacional.
- `design/` é o cofre Obsidian exclusivo do desenho técnico. Sua entrada é `00 Inicio.md`; Canvas, módulos, fluxos e sistema visual são fontes complementares, sem copiar o cofre pessoal para cá.
- `modulos/` detalha função a função. `fluxos/` define integração, sincronização e automação. `visual/` define tokens, componentes e movimento. `prototipo/` materializa a proposta com dados fictícios.
- Canvas referencia as notas canônicas; não manter cópias do texto completo dentro dos cards. Wireframes mostram composição, não estado real de implementação.
- O protótipo é uma simulação local, sem backend, API, serviços externos ou dados pessoais. Diferenciar interações demonstradas e funcionalidades apenas previstas.
- IDs de ações de cada módulo permanecem estáveis para vincular função, comportamento, teste e desenho.
- Visual XP aprovado: preservar tokens, shell e identidade. Esta revisão aprofunda comportamento e submódulos; Estudos e Finanças têm grupos próprios. Referências funcionais de mercado ficam em `fluxos/Referencias - *.md` e não autorizam integrações.
