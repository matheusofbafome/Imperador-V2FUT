# Worker da inteligência

Herdar `../../AGENTS.md` e `../../../inteligencia/AGENTS.md`.

- Uma execução técnica autenticada processa no máximo um job. HTTP não recebe proprietário, prompt, comandos ou datas.
- A chave OpenAI existe apenas no ambiente do backend. Modelo/preços/limites vêm da configuração privada; ausentes ou expirados impedem chamadas.
- Reservar custo e obter autorização de envio durável antes do único POST à OpenAI. Timeout e consumo incerto conservam a reserva; não repetir inferência.
- Somente `context.input` é enviado. Snapshot, guard e journal ficam privados. Revalidar contra snapshot completo antes de gravar links e entidades.
- Gravação, cota diária, recibo e journal são transacionais. Nunca declarar ação aplicada sem recibo confirmado.
- Testes locais usam provider simulado. Configurar o worker não equivale a habilitar chamadas ou comprovar a qualidade do modelo.
