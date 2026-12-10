// F3 — gráfico sob demanda: a biblioteca de gráficos sai do pacote inicial sem afrouxar o limite de 500 kB.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { createElement as element } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { ImperadorChart } from '@imperador/interface-engine/ImperadorChart';
import { chunkFor } from '../apps/web/vite.config';

const source = (path: string) => readFile(new URL(`../${path}`, import.meta.url), 'utf8');

test('ImperadorChart carrega ECharts por import dinâmico e mantém a mesma caixa enquanto carrega', async () => {
  const chart = await source('packages/interface-engine/src/ImperadorChart.tsx');
  assert.doesNotMatch(chart, /^import[^;]*from\s+['"]echarts/m, 'nenhum import estático de echarts no componente');
  assert.match(chart, /import\('\.\/chart-runtime'\)/);
  const runtime = await source('packages/interface-engine/src/chart-runtime.ts');
  assert.match(runtime, /from 'echarts\/core'/);
  const html = renderToStaticMarkup(
    element(ImperadorChart, { labels: ['Jan', 'Fev'], description: 'Saldo [Fictício]', series: [{ id: 'a', label: 'A', values: [1, 2], tone: 'accent' }] }),
  );
  assert.match(html, /class="im-chart"[^>]*data-chart-state="loading"[^>]*aria-busy="true"/);
  const css = await source('packages/interface-engine/src/chart.css');
  assert.match(css, /\.im-chart\[data-chart-state='loading'\]/);
});

test('vite: blocos estáveis de fornecedores, gráfico isolado e limite de aviso intocado', async () => {
  const config = await source('apps/web/vite.config.ts');
  assert.doesNotMatch(config, /chunkSizeWarningLimit/);
  const posix = (p: string) => `C:/repo/v1/${p}`;
  assert.equal(chunkFor(posix('node_modules/echarts/lib/chart/line.js')), 'vendor-echarts');
  assert.equal(chunkFor(posix('node_modules/zrender/lib/zrender.js')), 'vendor-zrender');
  assert.equal(chunkFor('C:\\repo\\v1\\node_modules\\react-dom\\cjs\\react-dom.production.js'), 'vendor-react');
  assert.equal(chunkFor(posix('node_modules/react-router/dist/index.mjs')), 'vendor-router');
  assert.equal(chunkFor(posix('node_modules/@radix-ui/react-select/dist/index.mjs')), 'vendor-ui');
  assert.equal(chunkFor(posix('packages/domain/src/finance.ts')), 'imperador-domain');
  assert.equal(chunkFor(posix('packages/interface-engine/src/chart-runtime.ts')), undefined, 'o ponto de entrada do gráfico continua sob demanda');
  assert.equal(chunkFor(posix('apps/web/src/App.tsx')), undefined);
});
