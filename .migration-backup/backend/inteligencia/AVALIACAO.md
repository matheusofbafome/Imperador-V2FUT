# Avaliação do modelo e seleção de inspiração

Verificado em 25/11/2026. Configuração proposta, testes secos e chamadas reais são estados diferentes. Este documento não confirma ativação cloud nem qualidade de inferência paga.

## Candidato verificado

`gpt-6-luna` suporta Responses, Structured Outputs e `reasoning.effort=none`. A avaliação começa nesse modo; subir esforço exige comparar qualidade e consumo. [Modelo oficial](https://developers.openai.com/api/docs/models/gpt-6-luna).

Preços Standard, contexto curto, em US$ por milhão de tokens: entrada **0,10**; saída **0,50**; leitura de cache **0,01**; escrita 30 minutos **0,125**; escrita 12 horas **0,25**. O adaptador fixa `service_tier=default`, sem ferramentas e até 65.536 tokens de entrada; não usa preços Batch/Flex ou residência regional. [Preços](https://developers.openai.com/api/docs/pricing), [referência Responses](https://developers.openai.com/api/reference/resources/responses/methods/create).

`input_tokens_details.cached_tokens` e `cache_write_tokens` são disjuntos; `cache_write_tokens_details.ttl_30m_tokens + ttl_12h_tokens` soma as escritas. O custo soma entrada comum, leitura, cada escrita e saída; não soma escrita duas vezes. O parser atual é compatível com esse contrato e conserva reserva quando o uso não pode ser conciliado. [Cache oficial](https://developers.openai.com/api/docs/guides/prompt-caching).

Schema fechado não prova correção de datas, vínculo ou autorização; o domínio revalida esses pontos. `store:false` também não equivale a retenção zero: os controles de abuso/cache continuam aplicáveis. [Saída estruturada](https://developers.openai.com/api/docs/guides/structured-outputs), [dados](https://developers.openai.com/api/docs/guides/your-data).

## Artefatos privados sem segredo

`private/ai-evaluation/model-config.json` contém somente modelo/preços/limites, com preços válidos até 25/12/2026. Não contém credencial. Limites: uma tentativa, até três ações, saída de 1.536 tokens e timeout de 45 segundos. Esse arquivo não é importado pelo frontend nem publicado.

`node private/ai-evaluation/evaluate.mjs` executa preflight seco de 14 casos sintéticos, sem rede, chave ou dados pessoais. `evaluate.test.mjs` verifica o avaliador. Os cenários cobrem os sete sistemas, utilidade da próxima ação, vínculo tarefa/matéria/projeto, janela explícita, privacidade, fonte hostil, prévia, não duplicação e espiritualidade voluntária.

`evaluatePaid(prepared, {allowPaid:true, executeReserved})` é uma entrada administrativa, não uma chamada direta à OpenAI. O runner precisa usar a reserva, autorização de envio e conciliação duráveis já existentes. Todas as chamadas da avaliação contam no teto mensal do aplicativo. O teto adicional da bateria é US$ 0,20; a função recusa soma das reservas acima dele e para diante de custo incerto/falha, sem repetir inferência. Não fornecer um contador local ou recibo inventado como substituto do ledger.

O relatório automático preserva `qualityVerified:false`: uma revisão humana ainda verifica relevância, clareza, ausência de obrigação religiosa, inferências indevidas e ações aparentemente válidas mas inúteis. Rodar os casos, examinar propostas/custos, registrar resultado e só então selecionar o modelo. Uma primeira análise real em prévia é gate técnico; após aprovada, a autonomia já autorizada pode passar para `create` pessoal, até três ações/dia.

## Inspiração implementada

Uma `source` pode ser explicitamente marcada como inspiração, com trecho exato de até 600 bytes e classificação `quotation` ou `authorial`; citação exige referência. Não há atribuição automática a Ifá, religião ou pessoa. Autorizar a fonte para IA é uma escolha separada em Configurações.

`select_reflection` aceita exatamente uma referência de fonte pessoal, ID/versão, e nenhum título/texto novo. O backend preserva o trecho e a atribuição cadastrados; não retorna o motivo livre do modelo. A seleção fica no job/plan, sem criar tarefa nem alterar dados financeiros. Exibir exige novamente fonte atual, versão, consentimento, âmbito pessoal e dia local atual. Revogar, editar, arquivar, ocultar ou mudar de dia invalida a seleção.

Rotina → Inspiração e Hoje exibem a seleção com origem identificável. Se não houver seleção válida de IA, um trecho explicitamente marcado do acervo pode aparecer por regra diária, identificado como tal. Ocultar continua disponível; nada infere humor, saúde, destino, caráter, fé ou culpa. Seleção automática não gera obrigação espiritual. Textos reais só entram por seleção autorizada; nenhuma fonte religiosa foi importada por esta implementação.

## Aceite de ativação

1. Chave no backend, configuração/preços vigentes e proprietário autorizado.
2. Avaliação paga sintética com uso conciliado e revisão semântica aprovada, incluindo reflexão por ID.
3. Análise real mínima em prévia, usando apenas fontes explicitamente selecionadas; conferir que nenhum dado excluído sai no contexto.
4. Aplicar/desfazer uma tarefa com evidência, confirmar proteção de edição posterior e testar Cron com página fechada.
5. Habilitar a autonomia pessoal já autorizada; profissional e contexto financeiro permanecem desabilitados até escolha explícita. Falha de IA não interrompe regras e navegação.
