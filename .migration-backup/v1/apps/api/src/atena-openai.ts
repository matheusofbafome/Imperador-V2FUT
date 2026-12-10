// Item 5 — provedor único da Atena (OpenAI, Chat Completions). Somente no servidor.
// A chave vem exclusivamente de OPENAI_API_KEY no ambiente do processo da API: nunca é gravada,
// registrada em log, devolvida pela API ou enviada ao navegador. Testes injetam um provedor simulado.
export interface AtenaChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}
export interface AtenaCompletion {
  content: string;
  inputTokens: number;
  outputTokens: number;
}
export interface AtenaProvider {
  /** True when the server has what it needs to call the provider (never exposes the key). */
  configured(): boolean;
  complete(input: {
    model: string;
    messages: AtenaChatMessage[];
    maxOutputTokens: number;
    signal: AbortSignal;
  }): Promise<AtenaCompletion>;
}
export class AtenaProviderError extends Error {
  constructor(
    message: string,
    /** True when the provider may have processed (and billed) the request. */
    readonly possiblyBilled: boolean,
  ) {
    super(message);
  }
}
const ENDPOINT = 'https://api.openai.com/v1/chat/completions';

export function openAiProvider(
  env: Record<string, string | undefined> = process.env,
  fetchImpl: typeof fetch = fetch,
): AtenaProvider {
  const key = () => {
    const value = env.OPENAI_API_KEY?.trim();
    return value && /^[\x21-\x7e]{20,300}$/.test(value) ? value : null;
  };
  return {
    configured: () => key() !== null,
    async complete({ model, messages, maxOutputTokens, signal }) {
      const secret = key();
      if (!secret) throw new AtenaProviderError('Chave do provedor ausente no servidor.', false);
      let response: Response;
      try {
        response = await fetchImpl(ENDPOINT, {
          method: 'POST',
          signal,
          headers: { Authorization: `Bearer ${secret}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            model,
            messages,
            max_completion_tokens: maxOutputTokens,
            response_format: { type: 'json_object' },
            store: false,
          }),
        });
      } catch {
        // Timeout/abort/network: the request may have reached the provider.
        throw new AtenaProviderError('O provedor não respondeu a tempo.', true);
      }
      if (!response.ok) {
        // 4xx before processing (auth, quota, invalid model) is not billed; 5xx is uncertain.
        throw new AtenaProviderError(
          response.status === 401 || response.status === 403
            ? 'O provedor recusou a chave configurada no servidor.'
            : response.status === 429
              ? 'O provedor limitou as chamadas desta conta.'
              : `O provedor respondeu com erro (${response.status}).`,
          response.status >= 500,
        );
      }
      const body = (await response.json().catch(() => null)) as {
        choices?: Array<{ message?: { content?: unknown } }>;
        usage?: { prompt_tokens?: unknown; completion_tokens?: unknown };
      } | null;
      const content = body?.choices?.[0]?.message?.content;
      const inputTokens = body?.usage?.prompt_tokens;
      const outputTokens = body?.usage?.completion_tokens;
      if (
        typeof content !== 'string' ||
        !Number.isInteger(inputTokens) ||
        !Number.isInteger(outputTokens) ||
        (inputTokens as number) < 0 ||
        (outputTokens as number) < 0
      )
        throw new AtenaProviderError('Resposta do provedor sem conteúdo ou sem contagem de uso.', true);
      return { content, inputTokens: inputTokens as number, outputTokens: outputTokens as number };
    },
  };
}
