// Item 6 — a tela de segurança avisa com as mesmas regras de senha que o servidor aplica, e normaliza o código TOTP.
import assert from 'node:assert/strict';
import test from 'node:test';
import { passwordProblem as serverRule } from '../apps/api/src/hosted-auth';
import { groupSecret, passwordProblem as clientRule, totpCode } from '../apps/web/src/auth/auth-api';

test('regras de senha: navegador e servidor dão o mesmo veredito', () => {
  for (const sample of [
    'curta',
    'aaaaaaaaaaaaaaaaaaaa',
    'abcdefghijklmn',
    'Abcdefghijklm1',
    '[Fictício] Frase-Longa 2030',
    'frase longa so com minusculas e espacos',
    'x'.repeat(257),
  ])
    assert.equal(clientRule(sample), serverRule(sample), sample);
});

test('código TOTP: aceita colagem com espaços e guarda só 6 dígitos; segredo agrupado em blocos de 4', () => {
  assert.equal(totpCode('123 456'), '123456');
  assert.equal(totpCode(' 12-34-56-78 '), '123456');
  assert.equal(groupSecret('JBSWY3DPEHPK3PXP'), 'JBSW Y3DP EHPK 3PXP');
});
