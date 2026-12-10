// Autenticação hospedada (Item 6): chamadas às rotas humanas /api/auth/*. No modo local nada disso é usado.
// Senhas e códigos só trafegam no corpo do pedido; nunca são guardados no navegador.
import { request } from '../api';

export interface HostedSecurity {
  mfaEnabled: boolean;
  mfaRequired: boolean;
  passwordChangedAt: string;
  sessionExpiresAt: string;
}
export interface LoginResult {
  csrfToken: string;
  expiresAt: string;
  mfaSetupRequired: boolean;
}
export interface MfaSetup {
  secret: string;
  otpauthUri: string;
}

/** Evento global disparado quando a API responde 401 LOGIN_REQUIRED (sessão hospedada expirada ou ausente). */
export const LOGIN_REQUIRED_EVENT = 'imperador:login-required';

export function authPost<T>(path: string, body: unknown, csrfToken?: string): Promise<T> {
  return request<T>(path, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(csrfToken ? { 'X-CSRF-Token': csrfToken } : {}),
    },
    body: JSON.stringify(body),
  });
}

export const readSecurity = () => request<HostedSecurity>('/api/auth/security');

/** Agrupa o segredo base32 em blocos de 4 para digitação manual no aplicativo autenticador. */
export const groupSecret = (secret: string) => secret.replace(/(.{4})(?=.)/g, '$1 ');

/** Mesmas regras do servidor (hosted-auth.passwordProblem), para avisar antes de enviar. */
export function passwordProblem(password: string): string | null {
  const length = [...password].length;
  if (length < 14) return 'A senha deve ter pelo menos 14 caracteres.';
  if (length > 256) return 'A senha deve ter no máximo 256 caracteres.';
  if (new Set(password).size < 6) return 'A senha repete poucos caracteres; use uma frase longa e variada.';
  const classes = [/[a-z]/, /[A-Z]/, /\d/, /[^A-Za-z0-9]/].filter((re) => re.test(password)).length;
  if (classes < 3 && length < 20)
    return 'Use pelo menos 3 tipos de caractere (minúsculas, maiúsculas, números, símbolos) ou 20+ caracteres.';
  return null;
}

export const totpCode = (value: string) => value.replace(/\D/g, '').slice(0, 6);
