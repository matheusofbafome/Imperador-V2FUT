import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, realpathSync, readFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import { auditProject, auditSource } from '../scripts/check-design.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const sourcePath = path.join(root, 'apps/web/src/negative-fixture.tsx');
const tokenFile = path.join(root, 'packages/interface-engine/src/tokens.css');
const chartOptionsFile = path.join(root, 'packages/interface-engine/src/chart-options.ts');
const guideGeometryFile = path.join(root, 'packages/interface-engine/src/floating-geometry.ts');

test('guard: controles crus, atalhos por role e aliases não entram na aplicação', () => {
  for (const source of [
    '<button>Salvar</button>',
    '<input type="text" />',
    '<input type="checkbox" />',
    '<input type="radio" />',
    '<textarea />',
    '<select><option>Opção</option></select>',
    '<dialog />',
    "const Native = 'button'; const view = <Native />;",
    "const Native = flag ? 'input' : 'textarea'; const view = <Native />;",
    "React.createElement('select')",
    "import { createElement as h } from 'react'; h('button')",
    "document.createElement('input')",
    '<div role="combobox" />',
    '<TextField type="checkbox" />',
    '<TextField type="radio" />',
    '<TextField type="submit" />',
    '<TextField type="button" />',
    'import { TextField as Field } from "@imperador/interface-engine/controls"; const view = <Field type="checkbox" />;',
  ])
    assert.ok(
      auditSource(sourcePath, source).problems.some(
        (item: { rule: string }) => item.rule === 'native-control',
      ),
      source,
    );
  assert.deepEqual(
    auditSource(
      sourcePath,
      '<Button type="submit">Salvar</Button>; <TextField type="email" />; <SelectField value="" options={options} onValueChange={select} />',
    ).problems,
    [],
  );
});

test('guard: a fonte do motor mantém exclusividade sobre controles e Radix', () => {
  const engineRoot = path.join(root, 'packages/interface-engine/src');
  assert.deepEqual(
    auditSource(path.join(engineRoot, 'controls.tsx'), '<input type="text" />', { engineRoot })
      .problems,
    [],
  );
  assert.ok(auditSource(sourcePath, '<input type="text" />', { engineRoot }).problems.length > 0);
  fixture((directory, write) => {
    write(
      'apps/web/package.json',
      JSON.stringify({ name: '@test/web', dependencies: { '@radix-ui/react-select': '2.4.1' } }),
    );
    write('apps/web/src/main.tsx', "import * as Select from '@radix-ui/react-select';");
    assert.ok(
      auditProject(directory).problems.some(
        (item: { rule: string }) => item.rule === 'engine-control-import',
      ),
    );
  });
});

test('guard: fontes reais preservam tokens e fronteira da V1', () => {
  const result = auditProject(root);
  assert.deepEqual(result.problems, []);
  assert.ok(result.files.length >= 17);
  assert.ok(result.files.every((file: string) => file.startsWith(realpathSync(root) + path.sep)));
});

test('guard: cores literais, nomes CSS e funções modernas são rejeitados em TSX', () => {
  for (const value of [
    '#315D53',
    '#fff',
    '#aabbccdd',
    'red',
    'rebeccapurple',
    'transparent',
    'rgb(49 93 83)',
    'hsl(160 20% 30%)',
    'oklch(50% .1 150)',
    'color(display-p3 1 0 0)',
  ]) {
    const result = auditSource(sourcePath, `const value = ${JSON.stringify(value)};`);
    assert.ok(
      result.problems.some((item: { rule: string }) => item.rule === 'literal-color'),
      value,
    );
  }
  assert.ok(
    auditSource(sourcePath, "const first = 'r'; const value = first + 'ed';").problems.some(
      (item: { rule: string }) => item.rule === 'literal-color',
    ),
  );
});

test('guard: adaptador Floating UI permite somente x/y finitos e limpeza das duas propriedades', () => {
  const source = readFileSync(guideGeometryFile, 'utf8');
  assert.deepEqual(auditSource(guideGeometryFile, source, { guideGeometryFile }).problems, []);
  assert.ok(
    auditSource(sourcePath, source, { guideGeometryFile }).problems.some(
      (item: { rule: string }) => item.rule === 'inline-style',
    ),
  );
  assert.ok(
    auditSource(guideGeometryFile, source).problems.some(
      (item: { rule: string }) => item.rule === 'inline-style',
    ),
  );
  for (const altered of [
    source.replace("'--guide-x'", "'--color-accent'"),
    source.replace('`${Math.round(x)}px`', 'userValue'),
    source.replace('`${Math.round(x)}px`', "'12px; color: red'"),
    source.replace('!Number.isFinite(x) || !Number.isFinite(y)', 'false'),
    source + '\nconst view = <section style={{ width: 10 }} />;',
    source + '\nelement.style.backgroundColor = colorFromRequest;',
    source + '\nelement.innerHTML = html;',
    source + '\nconst color = "#315d53";',
    source + '\nconst props = { extraCssText: "color:red" };',
  ])
    assert.ok(
      auditSource(guideGeometryFile, altered, { guideGeometryFile }).problems.length > 0,
      altered,
    );
});

test('guard: tokens aceitam cores somente no arquivo canônico e nas declarações de token', () => {
  const source = '.engine-host { --color-accent: #315d53; --color-muted: oklch(95% .01 150); }';
  assert.deepEqual(auditSource(tokenFile, source, { tokenFile }).problems, []);
  assert.ok(
    auditSource(path.join(root, 'apps/web/src/tokens.css'), source, { tokenFile }).problems.length >
      0,
  );
  assert.ok(
    auditSource(tokenFile, '.engine-host { color: red; }', { tokenFile }).problems.length > 0,
  );
});

test('guard: CSS não escapa por comentário, escape, fallback ou sombras', () => {
  const file = path.join(root, 'apps/web/src/invalid.css');
  for (const source of [
    '.x { color: r/**/ed; }',
    String.raw`.x { color: r\65 d; }`,
    String.raw`.x { c\6f lor: red; }`,
    '.x { border-color: var(--unknown, rebeccapurple); }',
    '.x { box-shadow: 0 2px 6px #00000011; }',
    '.x { background: linear-gradient(red, blue); }',
    '.x { color: lab(50% 30 20); }',
  ])
    assert.ok(auditSource(file, source, { tokenFile }).problems.length > 0, source);
  assert.deepEqual(
    auditSource(
      file,
      '.x { color: var(--color-accent); padding: var(--space-4); font-variant-numeric: tabular-nums; }',
      { tokenFile },
    ).problems,
    [],
  );
});

test('guard: bloqueia estilo inline direto, indireto, DOM, HTML e propriedades espalhadas', () => {
  for (const source of [
    '<main style={{ padding: 8 }} />',
    'const attrs = { style: { padding: 8 } }; const view = <main {...attrs} />;',
    "const name = 'st' + 'yle'; const props = { [name]: {} };",
    "element['style'].padding = '8px';",
    "element.setAttribute('style', 'padding:8px');",
    'React.createElement("main", { style: dynamicValue });',
    '<svg fill={userColor}><path stroke={userStroke} /></svg>',
    '<main dangerouslySetInnerHTML={{ __html: html }} />',
    'element.innerHTML = html;',
    'document.createElement("style")',
    '<style>{css}</style>',
    'const sheet = css`padding: 8px;`;',
  ])
    assert.ok(
      auditSource(sourcePath, source).problems.some((item: { rule: string }) =>
        ['inline-style', 'spread-props'].includes(item.rule),
      ),
      source,
    );
});

test('guard: rejeita classes arbitrárias também em constantes e CSS apply', () => {
  for (const source of [
    '<div className="w-[13px]" />',
    'const classes = "hover:bg-[var(--color-accent)]";',
    '<div className="[color:red]" />',
  ]) {
    assert.ok(
      auditSource(sourcePath, source).problems.some(
        (item: { rule: string }) => item.rule === 'arbitrary-class',
      ),
      source,
    );
  }
  const css = auditSource(sourcePath.replace('.tsx', '.css'), '.x { @apply w-[13px]; }');
  assert.ok(css.problems.some((item: { rule: string }) => item.rule === 'arbitrary-class'));
});

test('guard: contrato ECharts autoriza só sua geometria de tooltip sem abrir escape geral', () => {
  const source =
    "const tooltip = { extraCssText: 'box-shadow:none;border-radius:var(--radius-sm);max-width:100%;white-space:normal;' };";
  assert.deepEqual(auditSource(chartOptionsFile, source, { chartOptionsFile }).problems, []);
  assert.ok(auditSource(sourcePath, source, { chartOptionsFile }).problems.length > 0);
  assert.ok(
    auditSource(chartOptionsFile, source.replace('max-width:100%', 'max-width:400px'), {
      chartOptionsFile,
    }).problems.length > 0,
  );
  assert.ok(
    auditSource(chartOptionsFile, source + ' const other = { style: {} };', { chartOptionsFile })
      .problems.length > 0,
  );
});

function fixture(run: (directory: string, write: (file: string, value: string) => void) => void) {
  const directory = mkdtempSync(path.join(os.tmpdir(), 'imperador-design-'));
  const write = (file: string, value: string) => {
    const full = path.join(directory, file);
    mkdirSync(path.dirname(full), { recursive: true });
    writeFileSync(full, value);
  };
  write(
    'apps/web/package.json',
    JSON.stringify({ name: '@test/web', dependencies: { '@test/bridge': '1.0.0' } }),
  );
  write('packages/interface-engine/package.json', JSON.stringify({ name: '@test/engine' }));
  write('packages/interface-engine/src/tokens.css', '.engine-host { --color-accent: #315d53; }');
  write('apps/web/src/main.tsx', '<main className="app-shell" />');
  try {
    run(directory, write);
  } finally {
    // The target is the exact directory returned by mkdtemp, under the OS temp root.
    assert.ok(path.resolve(directory).startsWith(path.resolve(os.tmpdir()) + path.sep));
    rmSync(directory, { recursive: true, force: true });
  }
}

test('guard: resolve imports transitivos e recusa dependência fora da V1', () =>
  fixture((directory, write) => {
    write('apps/web/src/main.tsx', "export { helper } from './bridge';");
    write('apps/web/src/bridge.ts', "export { helper } from '../../../../legacy.ts';");
    const result = auditProject(directory);
    assert.ok(
      result.problems.some(
        (item: { rule: string; file: string }) =>
          item.rule === 'outside-v1' && item.file.endsWith('bridge.ts'),
      ),
    );
  }));

test('guard: aliases de workspace não escondem reexport legado ou estilos de helpers', () =>
  fixture((directory, write) => {
    write('apps/web/src/main.tsx', "import { helper } from '@test/bridge';");
    write(
      'packages/bridge/package.json',
      JSON.stringify({ name: '@test/bridge', exports: { '.': './src/index.ts' } }),
    );
    write(
      'packages/bridge/src/index.ts',
      "export { helper } from '../../../../legacy.ts'; const value = '#315d53';",
    );
    const result = auditProject(directory);
    assert.ok(result.problems.some((item: { rule: string }) => item.rule === 'outside-v1'));
    assert.ok(result.problems.some((item: { rule: string }) => item.rule === 'literal-color'));
  }));

test('guard: export de manifesto e import CSS não podem atravessar a fronteira', () =>
  fixture((directory, write) => {
    write('apps/web/src/main.tsx', "import '@test/bridge'; import './page.css';");
    write(
      'packages/bridge/package.json',
      JSON.stringify({ name: '@test/bridge', exports: { '.': '../../../legacy.ts' } }),
    );
    write('apps/web/src/page.css', '@import "../../../../legacy.css";');
    const result = auditProject(directory);
    assert.equal(
      result.problems.filter((item: { rule: string }) => item.rule === 'outside-v1').length,
      2,
    );
  }));

test('guard: imports dinâmicos e CSS remoto não contornam a análise', () => {
  for (const source of [
    'import(pathFromUser)',
    "import.meta.glob('../../../../frontend/**/*.ts')",
    'eval(source)',
  ]) {
    assert.ok(
      auditSource(sourcePath, source).problems.some((item: { rule: string }) =>
        ['dynamic-import', 'dynamic-code'].includes(item.rule),
      ),
      source,
    );
  }
  fixture((directory, write) => {
    write('apps/web/src/page.css', '@import "https://example.invalid/style.css";');
    assert.ok(
      auditProject(directory).problems.some((item: { rule: string }) => item.rule === 'outside-v1'),
    );
  });
});
