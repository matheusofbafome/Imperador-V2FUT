---
tipo: sistema_funcional
estado: desenho_e_prototipo_local
atualizado: 2026-11-24
---

# Sistema de Conhecimento

[[modulos/06 Conhecimento e documentos|Campos e controles]] · [[sistemas/projetos/00 Sistema de projetos|Projetos]] · [[fluxos/Sincronizacao e eventos|Sincronização]] · [[visual/Sistema visual|Identidade XP]]

Conhecimento reúne fontes selecionadas, documentos e sua ligação com o trabalho. O conteúdo editorial original continua na fonte responsável; este espaço não substitui o editor do Obsidian.
O protótipo demonstra apenas textos e metadados fictícios em memória. Não lê o cofre, não abre arquivos do disco e não possui upload, download, autenticação ou IA conectada.

## Módulos

| Módulo | Uso | Operações locais |
|---|---|---|
| Biblioteca | Encontrar contexto | Buscar título/trecho/origem, filtrar disponíveis/revisar/arquivadas, cadastrar referência fictícia e abrir leitor |
| Documentos | Acompanhar declarações documentais | Cadastrar metadados, registrar estado/evidência/validade e consultar vínculos |
| Importação simulada | Escolher o que entra | Selecionar catálogo fictício, revisar prévia, resolver conflito e aplicar sem duplicação |
| Revisão | Conferir origem e pendências | Fontes marcadas para revisão, validade informada ultrapassada e ausência de vínculo opcional |

Cada módulo usa `state.sources`. Os IDs acrescentados são estáveis na sessão; o array mantém ordem e índices para os vínculos legados dos projetos.
A navegação XP conserva seção, busca e filtro por contexto. Estudos filtra fontes dessa área pessoal; o âmbito profissional continua separado.

## Biblioteca e leitor

1. A busca considera título, descrição/trecho e origem somente no contexto permitido.
2. Abrir a fonte mostra tipo, área, estado, trecho, origem, versão local, importação e vínculos de projetos.
3. Projeto vinculado abre o mesmo registro no espaço Projetos. O vínculo não copia o texto para o projeto.
4. Editar metadados e descrição da amostra local incrementa a versão e identifica uma alteração local para a próxima prévia.
5. O cadastro local é demonstrativo. Sua origem é identificada; não se apresenta como uma nota sincronizada com o Obsidian.
6. Arquivar conserva o registro e os vínculos. Restaurar reutiliza o ID, sem recriar referências.

Texto e nomes são escapados antes de renderizar. Trechos que parecem HTML permanecem texto; nenhuma instrução do conteúdo é executada.
Título repetido no cadastro local solicita revisão da fonte existente. A reconciliação de importação usa chave de origem e âmbito, não apenas título.
Nenhuma fonte é enviada automaticamente à IA. A seleção de conteúdo e permissões de produção pertence a [[modulos/11 Configuracoes]].

## Estado documental

Importação, preparo, envio, recebimento e aceitação são dimensões distintas.
Cadastrar ou importar uma amostra documental inicia em Preparado. Não existe PDF anexado ou comprovação de envio.
Estados Enviado, Recebido, Aceito e Rejeitado são rotulados como declarados e exigem evidência ou relato preenchido.
Cada alteração conserva o histórico local do estado, evidência e data da declaração. O produto não infere autenticidade nem validade jurídica.
Validade é opcional e precisa ser uma data civil válida. Ausência permanece “Não informada”. Data ultrapassada gera item de revisão, sem alterar o estado documental.
Substituir trecho em uma importação não modifica estado/evidência documental nem seus vínculos.

## Importação simulada, passo a passo

1. O catálogo é fixo e sintético, com exemplos distintos por âmbito. A tela explica que não corresponde a uma leitura do computador.
2. Selecionar uma ou mais fontes cria uma prévia em memória; não grava registros ainda.
3. A prévia mostra título, trecho, origem, versão, área e resultado esperado: nova fonte, já existente ou conflito.
4. Sem alteração, fonte já importada é preservada. Repetir a seleção não cria novo ID nem outro vínculo.
5. Alteração local gera conflito. O usuário escolhe manter a versão local ou substituir apenas título/trecho pela amostra original.
6. A escolha de substituição preserva identidade, vínculos, arquivo e estados documentais.
7. Aplicar valida toda a seleção antes de mutar. Se uma fonte mudou após a prévia, o lote é recusado e deve ser revisado novamente.
8. Trocar contexto ou ficar offline impede aplicar o lote aberto. Fontes pessoais nunca entram em prévia profissional.
9. O resultado informa criações, atualizações, versões mantidas e registros já existentes. Um registro de seleção local resume o lote.

A prévia local compara versões de objetos. Hash real, leitura de Markdown, anexos, renomeação de arquivos e atualização do cofre continuam requisitos de produção.
Importação seletiva real será um processo separado, autorizado e com exclusões. O frontend não recebe o cofre como asset ou acesso de build.

## Revisão

Fontes marcadas “Revisar” abrem uma confirmação com o trecho atual. “Marcar revisada” registra apenas a conferência desta amostra.
Validade passada permanece visível mesmo após conferir o conteúdo; revisão não renova documentos.
Fonte sem projeto é apontada como vínculo opcional. Não constitui erro, bloqueio ou obrigação de criar projeto/tarefa.
Regras locais não afirmam compreender significado, requisito universitário, tradição religiosa ou documento jurídico.
Curadoria semântica via OpenAI permanece futura, seletiva e explicável, sob teto e permissões centrais. Não há chat nesta área.

## Estados e recuperação

- Vazio: biblioteca não selecionada e filtro sem resultados são estados legíveis; cadastro/importação permanecem ações explícitas.
- Offline: leitor e lista continuam consultáveis; formulários e importação recusam gravação sem fechar o rascunho.
- Conflito: prévia mostra trecho de origem e trecho local; nenhuma escolha padrão apaga uma alteração humana.
- Fonte arquivada: leitor continua acessível pelos vínculos existentes, com estado identificado e ação de restaurar.
- Sem acesso: o handler recusa fonte de outro contexto, inclusive quando recebe seu ID diretamente.
- Erro: mensagem no formulário; ausência de backend ou arquivo nunca é mascarada como importação bem-sucedida.

## Aceite e fronteira de produção

Testes locais cobrem IDs e índices legados, formulários, vínculos N:M por referência, contexto, repetição, conflito, validação atômica, estado documental, arquivo/restauro, offline e texto seguro.
Resultados de navegador ficam em [[visual/Cobertura do desenho]]. Teste Node não comprova backend, acessibilidade completa ou sincronização.
Na primeira produção: biblioteca, busca simples, leitor, referências, documentos, prévia seletiva, deduplicação, conflitos e autorização persistente.
OCR, busca semântica, conectores, edição de arquivos e downloads autenticados não estão implementados nesta demonstração; não há controles que simulem seu sucesso.
