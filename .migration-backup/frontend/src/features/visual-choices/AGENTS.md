# Escolhas visuais

Herdar `frontend/AGENTS.md` e o contrato visual em `design/visual/`.

- Camada de apresentação progressiva para escolhas finitas explicitamente catalogadas. Select original conserva valor, nome, validação, FormData e integração Atena.
- Não transformar listas dinâmicas de projetos, contas, fontes, moedas ou datas. Opções desconhecidas, múltiplas ou grupos retornam ao controle nativo.
- Ícone acompanha rótulo; nunca comunica sozinho valor, estado ou severidade. Humor e energia continuam voluntários e não recebem valor padrão presumido.
- Teclado usa setas/Home/End e uma parada de Tab por grupo. Disabled, required, reset e preenchimento programático acompanham o controle original.
- Clique em opção só atualiza o campo e emite input/change. Não grava entidades, dispara inferência direta nem concede autonomia.
- Recriação de formulário durante change conserva a escolha e transfere o foco ao controle correspondente sem capturar outro trabalho.
- Testes usam fixtures sintéticas; cobertura local não comprova layout ou persistência em produção.
