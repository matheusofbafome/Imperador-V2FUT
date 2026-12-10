// G7 — Vercel Function (runtime Node.js) da API V1.
// Convenção usada (CONFERIR na documentação oficial do Vercel antes do deploy): arquivo em `api/` na raiz
// do projeto Vercel (Root Directory = v1) com `export default function (req, res)` no estilo Node
// (IncomingMessage/ServerResponse). O vercel.json reescreve /api/* e /internal/* para esta Function com
// o caminho original em `?v1_path=`; apps/api/src/serverless.ts restaura o caminho.
// Defina NODEJS_HELPERS=0 no projeto (conferir) para o corpo do pedido chegar intacto ao leitor da API.
import { handleServerless } from '../apps/api/src/serverless';

export default handleServerless;
