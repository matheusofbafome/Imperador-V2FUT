import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { createElement as element } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  DataGrid,
  EngineProvider,
  EmptyState,
  SectionHeader,
  Skeleton,
  StatBlock,
  Surface,
} from '@imperador/interface-engine/primitives';
import { CommandPalette } from '@imperador/interface-engine/CommandPalette';
import { ImperadorChart } from '@imperador/interface-engine/ImperadorChart';
import { AtenaGuide } from '@imperador/interface-engine/AtenaGuide';
import {
  Button,
  TextField,
  TextAreaField,
  SelectField,
  CheckboxField,
  SwitchField,
} from '@imperador/interface-engine/controls';
import { isolateOutside } from '../packages/interface-engine/src/modal-isolation';
import {
  applyGuideGeometry,
  clearGuideGeometry,
} from '../packages/interface-engine/src/floating-geometry';
import { bindGuideTarget } from '../packages/interface-engine/src/guide-target';
import { guideNeedsDock } from '../packages/interface-engine/src/guide-layout';
import {
  chartKeyboardKey,
  chartPointSummary,
  createChartOption,
  formatChartTooltip,
  parseDurationMs,
  validateChartInput,
  validateChartKeys,
  type ChartInput,
  type ChartTheme,
} from '@imperador/interface-engine/chart-options';
import {
  initialLinkedState,
  linkedReducer,
  visibleSelection,
} from '@imperador/interface-engine/interaction';
import { createSparkline, describeSparkline } from '../packages/interface-engine/src/sparkline';
import {
  CONTEXT_PREFERENCE_KEY,
  readContextPreference,
  writeContextPreference,
} from '../packages/interface-engine/src/preferences';

const theme: ChartTheme = {
  accent: 'var(--color-accent)',
  muted: 'var(--chart-muted)',
  ink: 'var(--color-ink)',
  secondary: 'var(--color-secondary)',
  border: 'var(--color-border)',
  tooltipBackground: 'var(--chart-tooltip-bg)',
  tooltipText: 'var(--chart-tooltip-text)',
  font: 'JetBrains Mono',
  fontSize: 11,
  duration: 200,
  gridOpacity: 0.08,
  areaOpacity: 0.04,
};
const chart: ChartInput = {
  labels: ['Semana 1', 'Semana 2', 'Semana 3'],
  description: 'Registros do período',
  unit: 'h',
  series: [
    { id: 'real', label: 'Registrado', tone: 'accent', values: [0, null, 2.5] },
    { id: 'plan', label: 'Planejado', tone: 'muted', values: [2, 2, 3] },
  ],
};

test('engine: controles compartilham rótulos, estados e atributos sem aceitar estilos livres', () => {
  const field = renderToStaticMarkup(
    element(TextField, {
      id: 'name',
      required: true,
      'aria-label': 'Nome',
      'aria-describedby': 'name-help',
      'aria-invalid': true,
      defaultValue: '<meu projeto>',
    }),
  );
  assert.match(field, /class="engine-text-field"/);
  assert.match(field, /aria-label="Nome"/);
  assert.match(field, /aria-invalid="true"/);
  assert.match(field, /value="&lt;meu projeto&gt;"/);
  const area = renderToStaticMarkup(
    element(TextAreaField, {
      'aria-label': 'Progresso',
      rows: 4,
      readOnly: true,
      defaultValue: 'Rascunho',
    }),
  );
  assert.match(area, /rows="4"/);
  assert.match(area, /readonly=""/i);
  assert.doesNotMatch(field + area, /\bstyle=/);
  const anchor = renderToStaticMarkup(
    element(Button, {
      asChild: true,
      disabled: true,
      children: element('a', { href: '/destino' }, 'Abrir'),
    }),
  );
  assert.match(anchor, /class="engine-button-slot"/);
  assert.match(anchor, /aria-disabled="true"/);
  assert.match(anchor, /tabindex="-1"/);
});

test('engine: seleção não admite itens vazios/duplicados e controles binários expõem estado real', () => {
  const select = renderToStaticMarkup(
    element(SelectField, {
      'aria-label': 'Projeto',
      required: true,
      value: '',
      onValueChange() {},
      options: [{ value: 'a', label: 'Projeto A' }],
    }),
  );
  assert.match(select, /role="combobox"/);
  assert.match(select, /aria-required="true"/);
  assert.match(select, /Escolha uma opção/);
  assert.throws(
    () =>
      renderToStaticMarkup(
        element(SelectField, {
          value: '',
          onValueChange() {},
          options: [{ value: '', label: 'Vazio' }],
        }),
      ),
    /valor único/,
  );
  const check = renderToStaticMarkup(
    element(CheckboxField, {
      label: 'Todos os itens',
      checked: 'indeterminate',
      onCheckedChange() {},
    }),
  );
  const toggle = renderToStaticMarkup(
    element(SwitchField, { label: 'Lembrete', checked: true, onCheckedChange() {} }),
  );
  assert.match(check, /role="checkbox" aria-checked="mixed"/);
  assert.match(toggle, /role="switch" aria-checked="true"/);
  assert.match(check + toggle, /<label[^>]*for=/);
});

test('engine: isolamento nativo preserva estado prévio e libera modais aninhados sem resíduos', () => {
  class Node {
    tagName = 'DIV';
    parentElement: Node | null = null;
    children: Node[] = [];
    attributes = new Map<string, string>();
    ownerDocument: { body: Node };
    constructor(document: { body: Node }) {
      this.ownerDocument = document;
    }
    getAttribute(name: string) {
      return this.attributes.get(name) ?? null;
    }
    setAttribute(name: string, value: string) {
      this.attributes.set(name, value);
    }
    removeAttribute(name: string) {
      this.attributes.delete(name);
    }
    append(child: Node) {
      child.parentElement = this;
      this.children.push(child);
    }
  }
  const document = {} as { body: Node };
  const body = new Node(document);
  document.body = body;
  const background = new Node(document),
    previous = new Node(document),
    modal = new Node(document),
    modalContent = new Node(document);
  previous.setAttribute('inert', 'false');
  body.append(background);
  body.append(previous);
  body.append(modal);
  modal.append(modalContent);
  const closeModal = isolateOutside(modalContent as unknown as HTMLElement);
  assert.equal(background.getAttribute('inert'), '');
  const menu = new Node(document),
    menuContent = new Node(document);
  body.append(menu);
  menu.append(menuContent);
  const closeMenu = isolateOutside(menuContent as unknown as HTMLElement);
  assert.equal(modal.getAttribute('inert'), '');
  closeMenu();
  closeMenu();
  assert.equal(modal.getAttribute('inert'), null);
  assert.equal(background.getAttribute('inert'), '');
  closeModal();
  closeModal();
  assert.equal(background.getAttribute('inert'), null);
  assert.equal(previous.getAttribute('inert'), 'false');
});

test('engine: guia indisponível mantém orientação, pausa e retentativa sem modalidade', () => {
  const html = renderToStaticMarkup(
    element(AtenaGuide, {
      target: null,
      step: 2,
      title: 'Dê um nome ao seu objetivo',
      description: 'Preencha o nome no formulário real.',
      onPause() {},
      onRetry() {},
    }),
  );
  assert.match(html, /<aside[^>]*aria-labelledby=/);
  assert.match(html, /Passo 2 de 4/);
  assert.match(html, /data-guide-layout="dock"/);
  assert.match(html, /data-guide-state="target_unavailable"/);
  assert.match(html, /Pausar guia/);
  assert.match(html, /Localizar controle/);
  assert.doesNotMatch(html, /aria-modal|role="dialog"|\bstyle=|tabindex="[1-9]/);
});

test('engine: geometria de Floating UI escreve só coordenadas e rejeita valores não finitos', () => {
  const properties = new Map<string, string>();
  const target = {
    style: {
      setProperty: (name: string, value: string) => properties.set(name, value),
      removeProperty: (name: string) => properties.delete(name),
    },
  } as unknown as HTMLElement;
  applyGuideGeometry(target, 420.25, 180.75);
  assert.deepEqual(
    [...properties],
    [
      ['--guide-x', '420px'],
      ['--guide-y', '181px'],
    ],
  );
  for (const value of [NaN, Infinity, -Infinity, '10px' as unknown as number])
    assert.throws(() => applyGuideGeometry(target, value, 0), RangeError);
  assert.equal(properties.get('--guide-x'), '420px');
  clearGuideGeometry(target);
  assert.equal(properties.size, 0);
});

test('engine: descrição temporária do guia preserva ajuda e erros do controle real', () => {
  const attributes = new Map([
    ['aria-describedby', 'field-help'],
    ['data-guide-active', 'prior-marker'],
  ]);
  const target = {
    getAttribute: (name: string) => attributes.get(name) ?? null,
    setAttribute: (name: string, value: string) => attributes.set(name, value),
    removeAttribute: (name: string) => attributes.delete(name),
  } as unknown as HTMLElement;
  const cleanup = bindGuideTarget(target, 'guide-description');
  assert.equal(attributes.get('aria-describedby'), 'field-help guide-description');
  assert.equal(attributes.get('data-guide-active'), 'guide-description');
  attributes.set('aria-describedby', 'field-help guide-description server-error');
  cleanup();
  assert.equal(attributes.get('aria-describedby'), 'field-help server-error');
  assert.equal(attributes.get('data-guide-active'), 'prior-marker');
  cleanup();
  assert.equal(attributes.get('aria-describedby'), 'field-help server-error');
});

test('engine: guia não cobre alvo, outros campos, janela de 960px ou conteúdo fora da tela', () => {
  const candidate = { x: 700, y: 180, width: 352, height: 240 };
  const target = { x: 240, y: 180, width: 400, height: 40 };
  assert.equal(guideNeedsDock(candidate, target, { width: 1440, height: 900 }), false);
  assert.equal(guideNeedsDock(candidate, target, { width: 960, height: 900 }), true);
  assert.equal(guideNeedsDock(candidate, target, { width: 720, height: 450 }), true);
  assert.equal(
    guideNeedsDock({ ...candidate, x: 500 }, target, { width: 1440, height: 900 }),
    true,
  );
  assert.equal(
    guideNeedsDock(candidate, target, { width: 1440, height: 900 }, [
      { x: 740, y: 240, width: 200, height: 40 },
    ]),
    true,
  );
  assert.equal(
    guideNeedsDock(candidate, { ...target, y: 950 }, { width: 1440, height: 900 }),
    true,
  );
  assert.equal(
    guideNeedsDock({ ...candidate, x: NaN }, target, { width: 1440, height: 900 }),
    true,
  );
  assert.equal(
    guideNeedsDock({ ...candidate, y: 800 }, target, { width: 1440, height: 900 }),
    true,
  );
});

test('engine: superfície, densidade e cabeçalho mantêm estrutura semântica sem style', () => {
  const html = renderToStaticMarkup(
    element(EngineProvider, {
      density: 'compact',
      children: element(Surface, {
        label: 'Projeto atual',
        tone: 'muted',
        children: element(SectionHeader, {
          title: 'Revisar o primeiro capítulo',
          description: 'Uma próxima ação clara.',
          actions: element('button', { type: 'button' }, 'Criar tarefa'),
        }),
      }),
    }),
  );
  assert.match(html, /data-engine-density="compact"/);
  assert.match(html, /<section[^>]*aria-label="Projeto atual"/);
  assert.match(html, /<h2[^>]*>Revisar o primeiro capítulo<\/h2>/);
  assert.match(html, /<button type="button">Criar tarefa<\/button>/);
  assert.doesNotMatch(html, /\bstyle=/);
});

test('engine: DataGrid preserva zero, explicita ausência e alinha cabeçalhos/células numéricos', () => {
  type Row = { id: string; label: string; value: number | null };
  const html = renderToStaticMarkup(
    element(DataGrid<Row>, {
      caption: 'Progresso registrado',
      columns: [
        { key: 'name', label: 'Projeto', size: 'identity', render: (row) => row.label },
        {
          key: 'value',
          label: 'Registros',
          align: 'end',
          mono: true,
          size: 'numeric',
          render: (row) => row.value,
        },
      ],
      rows: [
        { id: 'a', label: 'Projeto <um>', value: 0 },
        { id: 'b', label: 'Projeto dois', value: null },
        { id: 'c', label: 'Projeto três', value: NaN },
      ],
      rowKey: (row) => row.id,
    }),
  );
  assert.match(html, /role="region" aria-labelledby="[^"]+" tabindex="0"/);
  assert.match(html, /<caption id="[^"]+">Progresso registrado<\/caption>/);
  assert.match(html, /<th scope="col" data-align="end" data-mono="true">Registros<\/th>/);
  assert.match(html, /<td data-align="end" data-mono="true">0<\/td>/);
  assert.equal((html.match(/Não informado/g) ?? []).length, 2);
  assert.match(html, /Projeto &lt;um&gt;/);
  assert.doesNotMatch(html, /role="grid"/);
});

test('engine: seleção de linha tem botão nativo, nome e estado pressionado', () => {
  const html = renderToStaticMarkup(
    element(DataGrid<{ id: string }>, {
      caption: 'Registros',
      columns: [{ key: 'name', label: 'Registro', render: (row) => row.id }],
      rows: [{ id: 'semana-1' }],
      rowKey: (row) => row.id,
      rowLabel: () => 'Semana 1',
      interaction: {
        keys: ['semana-1'],
        activeKey: null,
        selectedKey: 'semana-1',
        onHover() {},
        onFocus() {},
        onSelect() {},
      },
    }),
  );
  assert.match(
    html,
    /<button type="button"[^>]*aria-label="Selecionar Semana 1" aria-pressed="true"/,
  );
  assert.match(html, /data-selected="true"/);
  assert.doesNotMatch(html, /<tr[^>]*role="button"/);
});

test('engine: vazio e carregando têm mensagens distintas, sem registros fictícios', () => {
  const empty = renderToStaticMarkup(
    element(EmptyState, {
      title: 'Seu primeiro projeto',
      description: 'Crie um objetivo que faça sentido agora.',
    }),
  );
  const loading = renderToStaticMarkup(
    element(Skeleton, { label: 'Carregando projetos…', rows: 100 }),
  );
  assert.match(empty, /<h3>Seu primeiro projeto<\/h3>/);
  assert.doesNotMatch(empty, /aria-busy|role="status"/);
  assert.match(loading, /role="status">Carregando projetos…/);
  assert.match(loading, /aria-busy="true"/);
  assert.match(loading, /aria-hidden="true"/);
  assert.equal((loading.match(/engine-skeleton-line/g) ?? []).length, 8);
});

test('engine: StatBlock expõe rótulo, indicador e equivalente textual da sparkline', () => {
  const html = renderToStaticMarkup(
    element(StatBlock, {
      label: 'Tarefas concluídas',
      value: '2',
      detail: 'Conclusões confirmadas por você.',
      indicator: { value: '2 de 5', label: 'tarefas', tone: 'accent' },
      sparkline: { values: [0, null, 2], description: 'Registros nesta sequência.' },
    }),
  );
  assert.match(html, /<dt>Tarefas concluídas<\/dt><dd data-value-kind="number">2<\/dd>/);
  assert.match(html, /role="img" aria-labelledby="[^"]+" focusable="false"/);
  assert.match(html, /Valores na ordem apresentada: 0; sem registro; 2\./);
  assert.match(html, /2 de 5/);
  assert.equal((html.match(/<circle/g) ?? []).length, 2);
  assert.doesNotMatch(html, /<polyline/);
});

test('engine: geometria de sparkline mantém lacunas e números extremos finitos', () => {
  const geometry = createSparkline([-Number.MAX_VALUE, null, Number.MAX_VALUE, 0]);
  assert.equal(geometry.finiteCount, 3);
  assert.equal(geometry.missingCount, 1);
  assert.deepEqual(
    geometry.segments.map((segment) => segment.map((point) => point.index)),
    [[0], [2, 3]],
  );
  assert.ok(
    geometry.segments.flat().every((point) => Number.isFinite(point.x) && Number.isFinite(point.y)),
  );
  assert.equal(createSparkline([null]).segments.length, 0);
  assert.equal(describeSparkline([]), 'Nenhuma amostra informada.');
});

test('engine: gráfico usa tokens, contraste aprovado, lacunas e movimento reduzido', () => {
  const option = createChartOption(chart, theme);
  const series = option.series as Array<{
    connectNulls: boolean;
    data: unknown[];
    lineStyle: { color: string; width: number; type: string };
    areaStyle?: { color: string; opacity: number };
  }>;
  assert.deepEqual(series[0].data, [0, null, 2.5]);
  assert.equal(series[0].connectNulls, false);
  assert.deepEqual(series[0].lineStyle, { color: theme.accent, width: 2, type: 'solid' });
  assert.deepEqual(series[0].areaStyle, { color: theme.accent, opacity: 0.04 });
  assert.equal(series[1].lineStyle.type, 'dashed');
  assert.equal(option.animationDuration, 200);
  const reduced = createChartOption(chart, theme, true);
  assert.equal(reduced.animation, false);
  assert.equal(reduced.animationDuration, 0);
  assert.equal(parseDurationMs('.2s'), 200);
  assert.throws(() => parseDurationMs('200'), /inválida/);
});

test('engine: gráfico rejeita séries inconsistentes e chaves que confundem seleção', () => {
  assert.throws(
    () => validateChartInput({ ...chart, series: [{ ...chart.series[0], values: [1] }] }),
    /mesmo tamanho/,
  );
  assert.throws(
    () =>
      validateChartInput({ ...chart, series: [{ ...chart.series[0], values: [0, Infinity, 1] }] }),
    /finitos/,
  );
  assert.throws(() => validateChartKeys(['a', 'a', 'b'], 3), /chave única/);
  assert.throws(() => validateChartKeys(['a', 'b'], 3), /chave única/);
  assert.equal(chartPointSummary(chart, 1), 'Semana 2. Registrado: Não informado. Planejado: 2 h.');
});

test('engine: tooltip escapa entrada e nunca utiliza HTML do marcador do fornecedor', () => {
  const html = formatChartTooltip(
    [
      {
        axisValueLabel: '<script>ação</script>',
        seriesName: '<img onerror="x">',
        value: 2.5,
        marker: '<svg onload="x">',
      },
    ],
    '<h>',
  );
  assert.doesNotMatch(html, /<script|<img|<svg|<h>/);
  assert.match(html, /&lt;script&gt;/);
  assert.match(html, /2,5 &lt;h&gt;/);
  assert.match(formatChartTooltip([{ name: 'Semana', value: null }]), /Não informado/);
});

test('engine: gráfico interativo anuncia navegação e conserva foco independente do hover', () => {
  const html = renderToStaticMarkup(
    element(ImperadorChart, {
      ...chart,
      interaction: {
        keys: ['a', 'b', 'c'],
        activeKey: null,
        selectedKey: null,
        onHover() {},
        onFocus() {},
        onSelect() {},
      },
    }),
  );
  assert.match(html, /role="group" aria-roledescription="gráfico interativo"/);
  assert.match(html, /tabindex="0"/);
  assert.match(html, /role="status" aria-live="polite"/);
  assert.match(html, /Os mesmos valores estão na tabela/);
  const focused = linkedReducer(initialLinkedState, { type: 'focus', source: 'table', key: 'a' });
  const hover = linkedReducer(focused, { type: 'hover', source: 'chart', key: 'b' });
  assert.equal(visibleSelection(hover, ['a', 'b']).activeKey, 'b');
  const leave = linkedReducer(hover, { type: 'hover', source: 'chart', key: null });
  assert.equal(visibleSelection(leave, ['a', 'b']).activeKey, 'a');
  assert.equal(chartKeyboardKey(['a', 'b', 'c'], 'b', 'End'), 'c');
  assert.equal(chartKeyboardKey(['a', 'b'], 'a', 'ArrowLeft'), 'a');
});

test('engine: preferência visual pertence à V1 e falhas locais não bloqueiam interface', () => {
  const memory = new Map<string, string>();
  const storage = {
    getItem: (key: string) => memory.get(key) ?? null,
    setItem: (key: string, value: string) => {
      memory.set(key, value);
    },
  };
  assert.equal(CONTEXT_PREFERENCE_KEY, 'imperador:official-v1:ui:context');
  assert.equal(readContextPreference(storage), true);
  assert.equal(writeContextPreference(storage, false), true);
  assert.equal(readContextPreference(storage), false);
  memory.set(CONTEXT_PREFERENCE_KEY, '{inválido');
  assert.equal(readContextPreference(storage), true);
  assert.equal(
    writeContextPreference(
      {
        getItem: () => null,
        setItem: () => {
          throw Error('quota');
        },
      },
      false,
    ),
    false,
  );
});

test('engine: paleta tem comando nativo identificável e carregamento de gráfico separado', () => {
  const html = renderToStaticMarkup(
    element(CommandPalette, {
      commands: [{ id: 'project.new', label: 'Criar projeto', group: 'Ações', run() {} }],
    }),
  );
  assert.match(html, /<button[^>]*aria-keyshortcuts="Control\+k Meta\+k"/);
  assert.match(html, /Comandos/);
  assert.doesNotMatch(html, /role="dialog"/);
  const primitives = readFileSync(
    new URL('../packages/interface-engine/src/primitives.tsx', import.meta.url),
    'utf8',
  );
  assert.doesNotMatch(primitives, /from\s+['"][^'"]*(?:echarts|ImperadorChart|CommandPalette)/);
});
