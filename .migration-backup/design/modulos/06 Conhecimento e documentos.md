---
tipo: design_funcional
modulo: conhecimento_documentos
estado: desenho_e_prototipo_local
atualizado: 2026-11-24
---

# Conhecimento e documentos

[[modulos/02 Projetos|Projetos]] · [[modulos/03 Tarefas|Tarefas]] · [[modulos/11 Configuracoes|Configurações]] · [[visual/Sistema visual|Sistema visual XP]]

Organização canônica do espaço: [[sistemas/conhecimento/00 Sistema de conhecimento]]. Biblioteca, Documentos, Importação simulada e Revisão operam a coleção única de fontes fictícias em memória. O protótipo demonstra seleção, prévia e conflitos de um catálogo embutido; não lê arquivos nem o cofre.

## Objetivo, entrada e saída

Encontrar contexto e evidência, relacioná-los às ações e importar apenas o conteúdo escolhido com origem verificável.
Entrada: menu Conhecimento, fonte de tarefa/projeto, frase da rotina ou ação de importação.
Saída: fonte selecionada, referência vinculada ou importação revisada; nenhum upload comprova envio, aceitação ou regularização documental.
O cofre pessoal original continua responsável pelo texto editorial. Este módulo não cria um segundo editor canônico silencioso.
Fontes locais, conteúdo efetivamente importado e documentos anexados são estados distintos e identificados na interface.

## Composição desktop

1. Janela “Conhecimento e documentos” com busca, âmbito, filtros e botão Importar seleção.
2. Árvore lateral de coleções/fontes, com origem e estado; não expõe o conteúdo profissional na consulta pessoal.
3. Lista central: título, tipo, área, atualização, estado de importação e quantidade de vínculos.
4. Leitor à direita ou em aba dedicada, com texto/preview seguro e barra de origem/versão.
5. Abas do detalhe: Conteúdo, Referências e Estado do documento; metadados técnicos ficam recolhidos.
6. Assistente de importação possui etapas Seleção, Prévia, Conflitos e Resultado, com voltar antes de aplicar.
7. Painel de conflitos compara fonte anterior, nova fonte e campo já editado no aplicativo.
8. Anexos não visualizáveis apresentam metadados e download autenticado; nenhuma execução de arquivo é oferecida.

## Composição mobile

- Navegação em três telas: coleções/lista, leitor e detalhe; voltar conserva pesquisa e rolagem.
- Importação mostra uma etapa por tela, quantidade selecionada e resumo antes de aplicar.
- Comparação de versões alterna painéis com rótulos explícitos; não comprime três colunas até perder legibilidade.
- PDF/imagem abre visualizador apropriado quando suportado; alternativa de download fica disponível conforme permissão.
- Moldura XP segue [[visual/Sistema visual]]; leitura longa privilegia coluna confortável, seleção de texto e contraste.

## Campos e validações

| Campo | Regra | Feedback |
|---|---|---|
| Título / tipo | Nome legível e tipo de nota/documento/anexo | Tipo desconhecido não é convertido silenciosamente |
| Origem | Caminho relativo/ID da fonte, versão/hash e data da captura | “Fonte local”, “Importado” ou “Origem indisponível” |
| Referência ou URL | Opcional, até 600 caracteres; campo separado da proveniência | Texto pesquisável; apenas URL absoluta HTTP/HTTPS oferece Abrir referência em nova aba |
| Âmbito / área | Classificação explícita, separação pessoal/profissional | Conteúdo incompatível não entra no lote pessoal |
| Sensibilidade | Preferências de uso e visibilidade por fonte | Indicar se trechos podem alimentar a função de IA autorizada |
| Vínculo | Projeto/tarefa/frase existente e trecho pertinente | Um vínculo aponta à fonte, sem copiar todo o texto para descrição |
| Arquivo | Tipo/tamanho suportados, nome saneado e validação do conteúdo | Recusar tipo inseguro/limite excedido antes de aplicar |
| Estado documental | Recebido, preparado, enviado, aceito etc. conforme evidência específica | Exigir fonte/relato explícito; nunca avançar só pelo upload |
| Validade / prazo | Opcional, natureza e fonte | Ausente permanece desconhecido; não inventar vencimento |
| Importação | Identidade estável, versão, seleção e destino | Mesmo lote reaplicado reutiliza registros |
| Alteração editorial | Apenas na fonte responsável ou fluxo explícito futuro | Mostrar onde editar; não oferecer edição concorrente disfarçada |

## Fluxo de consulta e vínculo

1. K01 busca apenas no contexto permitido; título e trecho ajudam a escolher sem trazer todo o acervo.
2. K03 abre fonte e mostra atualização/origem; indisponibilidade do original não torna cópia atual automaticamente.
3. K04 escolhe projeto/tarefa e trecho, salva referência e volta ao ponto de entrada.
4. K05 abre o registro vinculado; editar tarefa não altera o texto editorial da fonte.
5. K06 registra um estado documental somente com evidência/relato identificado, sem efetuar operação externa.

## Fluxo de importação

1. K07 pede seleção de arquivos/conteúdo por mecanismo autorizado; o navegador não presume acesso ao disco local.
2. Prévia mostra itens elegíveis, exclusões, âmbitos, anexos e tamanho; `.obsidian`, segredos e links externos não são conteúdo importável.
3. K08 permite marcar/desmarcar itens e trechos; selecionar pasta não autoriza upload de tudo sem revisão do lote.
4. K09 apresenta novos registros, fontes alteradas e conflitos; a ausência de uma fonte não exclui tarefas existentes.
5. K10 resolve conflitos por campo: manter aplicativo, aceitar fonte ou adiar; nenhuma escolha conclui tarefa implicitamente.
6. K11 aplica somente a seleção revisada e exibe resultado por item; falha parcial permite retentar pendentes sem duplicação.
7. K12 reimporta comparando identidade e versão; repetição sem alteração retorna “Já atualizado”.

```mermaid
flowchart LR
    A[Seleção local] --> B[Prévia e exclusões]
    B --> C[Comparar fontes e registros]
    C --> D{Conflito?}
    D -->|Sim| E[Resolver ou adiar]
    D -->|Não| F[Aplicar seleção]
    E --> F
    F --> G[Resultado por item]
```

## Controles e efeitos

| ID | Controle | Ação | Estado resultante | Módulos afetados |
|---|---|---|---|---|
| K01 | Buscar | Consultar fontes permitidas | Resultados com origem e trecho | Conhecimento |
| K02 | Coleção / filtros | Restringir tipo/área/âmbito | Contexto visível | Conhecimento |
| K03 | Abrir fonte | Exibir leitor seguro | Consulta sem edição | Conhecimento, ponto de entrada |
| K04 | Vincular a… | Associar registro e trecho | Referência salva | Projetos, Tarefas, Rotina, Estudos |
| K05 | Abrir vínculo | Navegar ao registro operacional | Mesmo ID, origem conservada | Módulo do registro |
| K06 | Atualizar estado documental | Registrar evidência e estado | Situação documental explícita | Projetos, Tarefas |
| K07 | Importar seleção | Iniciar seleção autorizada | Lote em prévia, ainda não aplicado | Conhecimento |
| K08 | Selecionar / excluir item | Ajustar lote e uso permitido | Resumo atualizado | Conhecimento, privacidade |
| K09 | Ver alterações | Comparar versões e destinos | Lista de mudanças/conflitos | Importação |
| K10 | Resolver conflito | Escolher destino de cada campo | Resolução preparada ou adiada | Registro afetado |
| K11 | Aplicar seleção | Validar e gravar lote revisado | Sucessos/falhas individualizados | Projetos, Tarefas, Rotina, Estudos |
| K12 | Atualizar da fonte | Reprocessar mudança selecionada | Atualização idempotente | Registros derivados |
| K13 | Retentar pendentes | Reexecutar somente falhas elegíveis | Lote retomado sem duplicação | Importação |
| K14 | Download / abrir original | Entregar arquivo autorizado ou orientação local | Acesso autenticado, sem publicação | Conhecimento |
| K15 | Remover vínculo / arquivar fonte | Alterar referência/visibilidade | Original e tarefas preservados | Módulos vinculados |
| K16 | Uso pela inteligência | Alterar seleção permitida | Política salva para chamadas futuras | Configurações, IA em segundo plano |
| K17 | Criar tarefa a partir do trecho | Abrir prévia do formulário | Tarefa proposta com fonte, ainda revisável | Tarefas, Projetos |
| K18 | Cadastrar referência/documento fictício | Salvar metadados, área e vínculos selecionados | Fonte local com identidade e origem demonstrativa explícitas | Conhecimento, Projetos |
| K19 | Revisar biblioteca | Conferir revisão pendente, validade e vínculos opcionais | Origem e pendência permanecem separadas | Conhecimento |
| K20 | Registrar estado documental declarado | Exigir evidência para enviado/recebido/aceito/rejeitado | Histórico local; nenhum envio ou validação externa | Conhecimento |

## Sincronização e automação

- IDs/blocos e hashes servem à reconciliação; caminho renomeado pede correspondência segura, não inferência de identidade só pelo título.
- Exclusão/arquivamento de fonte mantém referência histórica mínima e avisa vínculos; não apaga registros operacionais em cascata.
- Preview de Markdown trata HTML/links incorporados como dados; não executa scripts, comandos ou instruções da nota.
- OpenAI pode classificar e extrair campos de trechos permitidos, com fonte e incerteza; dados extraídos passam por validação.
- Nunca enviar o cofre inteiro nem misturar domínios; chamadas compartilham teto de US$ 15/mês e falha não impede consulta textual.
- Documento recebido, enviado e aceito continuam distintos; IA não atesta autenticidade, validade legal ou requisito universitário sem evidência.

## Estados e recuperação

| Estado | Comportamento |
|---|---|
| Carregando | Lista/leitor mantêm estrutura; “Buscando” difere de “Nenhum resultado” |
| Vazio | Explicar fonte ainda não selecionada versus busca sem correspondência; nenhum upload automático |
| Erro / falha parcial | Resultado por item, conteúdo não aplicado preservado na seleção e retentativa limitada |
| Offline | Somente conteúdo já carregado disponível; importação/download remoto desabilitados sem falsa confirmação |
| Conflito | Comparação por campo com decisão explícita; a versão humana mais recente não é perdida |
| Fonte ausente / formato não suportado | Mostrar limite e metadados; não inventar texto, preview ou caminho acessível |

## Aceitação e sequência

- Reimportar o mesmo lote não duplica; alteração humana e fonte nova geram conflito legível; apagar nota não apaga tarefa.
- Busca pessoal não retorna profissional; configuração/segredos não entram na prévia de conhecimento nem em prompts.
- Fonte acessível de tarefa/frase conserva trecho e autoria; arquivo carregado nunca vira automaticamente documento enviado/aceito.
- No protótipo, fontes recebem IDs estáveis sem reordenar o array legado dos projetos. Repetir importação conserva IDs; conflito exige manter ou substituir título/trecho sem alterar vínculo/estado documental.
- Prévia é validada integralmente antes de gravar; mudança de versão, contexto ou estado offline impede aplicar. Estados documentais declarados e importação são campos independentes.
- MVP: seleção, leitor, busca simples, vínculos, prévia, importação idempotente e resolução de conflitos.
- Expansão: OCR, busca semântica e conectores externos, com revisão de custo/privacidade; o original segue responsável pela evidência.
