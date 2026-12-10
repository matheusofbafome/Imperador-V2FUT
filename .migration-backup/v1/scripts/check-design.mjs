import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const codeExtensions = ['.ts', '.tsx', '.js', '.jsx', '.mjs', '.mts', '.cts', '.cjs'];
const sourceExtensions = new Set([...codeExtensions, '.css']);
const colorNames = new Set(
  'aliceblue antiquewhite aqua aquamarine azure beige bisque black blanchedalmond blue blueviolet brown burlywood cadetblue chartreuse chocolate coral cornflowerblue cornsilk crimson cyan darkblue darkcyan darkgoldenrod darkgray darkgreen darkgrey darkkhaki darkmagenta darkolivegreen darkorange darkorchid darkred darksalmon darkseagreen darkslateblue darkslategray darkslategrey darkturquoise darkviolet deeppink deepskyblue dimgray dimgrey dodgerblue firebrick floralwhite forestgreen fuchsia gainsboro ghostwhite gold goldenrod gray green greenyellow grey honeydew hotpink indianred indigo ivory khaki lavender lavenderblush lawngreen lemonchiffon lightblue lightcoral lightcyan lightgoldenrodyellow lightgray lightgreen lightgrey lightpink lightsalmon lightseagreen lightskyblue lightslategray lightslategrey lightsteelblue lightyellow lime limegreen linen magenta maroon mediumaquamarine mediumblue mediumorchid mediumpurple mediumseagreen mediumslateblue mediumspringgreen mediumturquoise mediumvioletred midnightblue mintcream mistyrose moccasin navajowhite navy oldlace olive olivedrab orange orangered orchid palegoldenrod palegreen paleturquoise palevioletred papayawhip peachpuff peru pink plum powderblue purple rebeccapurple red rosybrown royalblue saddlebrown salmon sandybrown seagreen seashell sienna silver skyblue slateblue slategray slategrey snow springgreen steelblue tan teal thistle tomato turquoise violet wheat white whitesmoke yellow yellowgreen transparent currentcolor'.split(
    ' ',
  ),
);
const colorFunctions = /\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color|device-cmyk)\s*\(/i;
const arbitraryClass = /(?:^|\s)(?:[^\s"'<>]*[-:]\[[^\]\n]+\]|\[(?:[\w-]+):[^\]\n]+\])/;
const styleKeys = new Set([
  'style',
  'dangerouslySetInnerHTML',
  'cssText',
  'innerHTML',
  'outerHTML',
]);
const presentationAttributes = new Set([
  'color',
  'fill',
  'stroke',
  'backgroundColor',
  'borderColor',
  'fontFamily',
  'fontSize',
]);
const chartTooltipGeometry =
  'box-shadow:none;border-radius:var(--radius-sm);max-width:100%;white-space:normal;';
const nativeControls = new Set([
  'button',
  'input',
  'textarea',
  'select',
  'option',
  'optgroup',
  'dialog',
]);
const controlRoles = new Set([
  'button',
  'checkbox',
  'switch',
  'combobox',
  'radio',
  'dialog',
  'listbox',
]);
const slash = (value) => value.split(path.sep).join('/');
const inside = (root, target) => {
  const relative = path.relative(root, target);
  return relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative);
};
const cssDecode = (value) =>
  value.replace(/\\([0-9a-f]{1,6})\s?|\\([^\r\n])/gi, (_, hex, char) =>
    hex ? String.fromCodePoint(Number.parseInt(hex, 16) || 0xfffd) : char,
  );
const withoutComments = (value) => value.replace(/\/\*[\s\S]*?\*\//g, '');

function colorLiteral(value, css = false) {
  const candidate = cssDecode(value).trim();
  if (
    /^#(?:[0-9a-f]{3}|[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(candidate) ||
    colorNames.has(candidate.toLowerCase()) ||
    colorFunctions.test(candidate)
  )
    return true;
  if (!css) return false;
  const visible = candidate
    .replace(/url\([\s\S]*?\)/gi, '')
    .replace(/"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'/g, '');
  return (
    /#[0-9a-f]{3,8}\b/i.test(visible) ||
    (visible.match(/[\w-]+/g) ?? []).some((word) => colorNames.has(word.toLowerCase()))
  );
}

/** Read CSS declarations without treating selectors, strings or comments as declarations. */
function declarations(source) {
  const result = [];
  let start = 0,
    quote = '',
    comment = false,
    parens = 0,
    brackets = 0;
  const add = (end) => {
    const raw = source.slice(start, end);
    const text = cssDecode(withoutComments(raw)).trim();
    const match = /^(--[\w-]+|[a-z-]+)\s*:\s*([\s\S]*)$/i.exec(text);
    if (match)
      result.push({
        property: cssDecode(match[1]),
        value: withoutComments(match[2]),
        offset: start,
      });
  };
  for (let i = 0; i < source.length; i++) {
    const character = source[i],
      next = source[i + 1];
    if (comment) {
      if (character === '*' && next === '/') {
        comment = false;
        i++;
      }
      continue;
    }
    if (quote) {
      if (character === '\\') i++;
      else if (character === quote) quote = '';
      continue;
    }
    if (character === '/' && next === '*') {
      comment = true;
      i++;
      continue;
    }
    if (character === '"' || character === "'") {
      quote = character;
      continue;
    }
    if (character === '(') parens++;
    if (character === ')') parens--;
    if (character === '[') brackets++;
    if (character === ']') brackets--;
    if (parens || brackets) continue;
    if (character === '{') start = i + 1;
    if (character === ';' || character === '}') {
      add(i);
      start = i + 1;
    }
  }
  return result;
}

/** Audit one owned source. Tokens are allowed only at the canonical absolute path. */
export function auditSource(file, source, options = {}) {
  const problems = [],
    imports = [];
  const add = (rule, message, offset = 0) =>
    problems.push({ file, line: source.slice(0, offset).split('\n').length, rule, message });
  const css = path.extname(file) === '.css';
  const tokenFile = options.tokenFile && path.resolve(file) === path.resolve(options.tokenFile);
  if (css) {
    for (const declaration of declarations(source)) {
      if (tokenFile && declaration.property.startsWith('--')) continue;
      if (colorLiteral(declaration.value, true))
        add('literal-color', 'Cor literal fora dos tokens canônicos.', declaration.offset);
    }
    const uncommented = cssDecode(withoutComments(source));
    for (const match of uncommented.matchAll(/@import\s+(?:url\(\s*)?['"]([^'"]+)['"]/gi))
      imports.push({ specifier: match[1], offset: match.index });
    if (/@import\s+(?!(?:url\(\s*)?['"])/i.test(uncommented))
      add('dynamic-import', 'Import CSS deve ter caminho literal entre aspas.');
    if (/url\(\s*['"]?(?:https?:|data:|\/\/)/i.test(uncommented))
      add('external-style', 'Assets externos ou CSS embutido não pertencem ao motor local.');
    if (/@(?:tailwind|apply)\b/i.test(uncommented) && arbitraryClass.test(uncommented))
      add('arbitrary-class', 'Valores arbitrários não fazem parte do contrato visual.');
    return { problems, imports };
  }
  const ast = ts.createSourceFile(
    file,
    source,
    ts.ScriptTarget.Latest,
    true,
    /\.[jt]sx$/.test(file) ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  );
  for (const diagnostic of ast.parseDiagnostics)
    add(
      'invalid-source',
      'A sintaxe da fonte impede uma auditoria completa.',
      diagnostic.start ?? 0,
    );
  const constants = new Map();
  const createElementNames = new Set(['createElement']);
  const textFieldNames = new Set(['TextField']);
  const collect = (node) => {
    if (ts.isImportSpecifier(node)) {
      if ((node.propertyName?.text ?? node.name.text) === 'createElement')
        createElementNames.add(node.name.text);
      if ((node.propertyName?.text ?? node.name.text) === 'TextField')
        textFieldNames.add(node.name.text);
    }
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer)
      constants.set(node.name.text, node.initializer);
    ts.forEachChild(node, collect);
  };
  collect(ast);
  const literal = (node, seen = new Set()) => {
    if (!node) return undefined;
    if (ts.isStringLiteralLike(node)) return node.text;
    if (
      ts.isParenthesizedExpression(node) ||
      ts.isAsExpression(node) ||
      ts.isSatisfiesExpression(node)
    )
      return literal(node.expression, seen);
    if (ts.isIdentifier(node) && constants.has(node.text) && !seen.has(node.text))
      return literal(constants.get(node.text), new Set([...seen, node.text]));
    if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.PlusToken) {
      const left = literal(node.left, seen),
        right = literal(node.right, seen);
      if (left !== undefined && right !== undefined) return left + right;
    }
    if (ts.isTemplateExpression(node)) {
      let value = node.head.text;
      for (const span of node.templateSpans) {
        const part = literal(span.expression, seen);
        if (part === undefined) return undefined;
        value += part + span.literal.text;
      }
      return value;
    }
    return undefined;
  };
  const propertyName = (name) =>
    ts.isComputedPropertyName(name)
      ? literal(name.expression)
      : ts.isIdentifier(name) || ts.isStringLiteralLike(name)
        ? name.text
        : undefined;
  const importValue = (node, expression) => {
    const value = literal(expression);
    if (value === undefined)
      add(
        'dynamic-import',
        'Dependências devem usar caminhos literais verificáveis.',
        node.getStart(ast),
      );
    else imports.push({ specifier: value, offset: node.getStart(ast) });
  };
  const ownsControls =
    options.engineRoot && inside(path.resolve(options.engineRoot), path.resolve(file));
  const controlTag = (node, seen = new Set()) => {
    const value = literal(node);
    if (value !== undefined) return nativeControls.has(value);
    if (ts.isConditionalExpression(node))
      return controlTag(node.whenTrue, seen) || controlTag(node.whenFalse, seen);
    if (ts.isIdentifier(node) && constants.has(node.text) && !seen.has(node.text))
      return controlTag(constants.get(node.text), new Set([...seen, node.text]));
    return false;
  };
  // Deliberately narrow: only these two custom properties may receive rounded finite
  // coordinates in the owned adapter. No JSX style, object style, color or HTML exemption.
  const finiteCheck = (node, axis) =>
    ts.isPrefixUnaryExpression(node) &&
    node.operator === ts.SyntaxKind.ExclamationToken &&
    ts.isCallExpression(node.operand) &&
    ts.isPropertyAccessExpression(node.operand.expression) &&
    ts.isIdentifier(node.operand.expression.expression) &&
    node.operand.expression.expression.text === 'Number' &&
    node.operand.expression.name.text === 'isFinite' &&
    node.operand.arguments.length === 1 &&
    ts.isIdentifier(node.operand.arguments[0]) &&
    node.operand.arguments[0].text === axis;
  const geometryAccess = (node) => {
    if (
      !options.guideGeometryFile ||
      path.resolve(file) !== path.resolve(options.guideGeometryFile)
    )
      return false;
    if (
      !ts.isPropertyAccessExpression(node) ||
      node.name.text !== 'style' ||
      !ts.isIdentifier(node.expression) ||
      node.expression.text !== 'element'
    )
      return false;
    const method = node.parent,
      call = method?.parent;
    if (
      !method ||
      !ts.isPropertyAccessExpression(method) ||
      !call ||
      !ts.isCallExpression(call) ||
      call.expression !== method
    )
      return false;
    let owner = call.parent;
    while (
      owner &&
      !ts.isFunctionDeclaration(owner) &&
      !ts.isArrowFunction(owner) &&
      !ts.isFunctionExpression(owner)
    )
      owner = owner.parent;
    if (
      !owner ||
      !ts.isFunctionDeclaration(owner) ||
      !owner.body ||
      owner.parameters[0]?.name.getText(ast) !== 'element'
    )
      return false;
    const property = literal(call.arguments[0]);
    if (!['--guide-x', '--guide-y'].includes(property)) return false;
    if (method.name.text === 'removeProperty')
      return (
        owner.name?.text === 'clearGuideGeometry' &&
        owner.parameters.length === 1 &&
        owner.body.statements.length === 2 &&
        call.arguments.length === 1
      );
    if (
      method.name.text !== 'setProperty' ||
      owner.name?.text !== 'applyGuideGeometry' ||
      owner.body.statements.length !== 3 ||
      call.arguments.length !== 2
    )
      return false;
    if (
      owner.parameters.map((parameter) => parameter.name.getText(ast)).join(',') !== 'element,x,y'
    )
      return false;
    const guard = owner.body.statements[0];
    if (
      !ts.isIfStatement(guard) ||
      guard.elseStatement ||
      !ts.isBinaryExpression(guard.expression) ||
      guard.expression.operatorToken.kind !== ts.SyntaxKind.BarBarToken ||
      !finiteCheck(guard.expression.left, 'x') ||
      !finiteCheck(guard.expression.right, 'y') ||
      !ts.isBlock(guard.thenStatement) ||
      guard.thenStatement.statements.length !== 1 ||
      !ts.isThrowStatement(guard.thenStatement.statements[0])
    )
      return false;
    const value = call.arguments[1];
    if (
      !ts.isTemplateExpression(value) ||
      value.head.text !== '' ||
      value.templateSpans.length !== 1 ||
      value.templateSpans[0].literal.text !== 'px'
    )
      return false;
    const round = value.templateSpans[0].expression;
    return (
      ts.isCallExpression(round) &&
      ts.isPropertyAccessExpression(round.expression) &&
      ts.isIdentifier(round.expression.expression) &&
      round.expression.expression.text === 'Math' &&
      round.expression.name.text === 'round' &&
      round.arguments.length === 1 &&
      ts.isIdentifier(round.arguments[0]) &&
      round.arguments[0].text === (property === '--guide-x' ? 'x' : 'y')
    );
  };
  const visit = (node) => {
    const offset = node.getStart(ast);
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) {
      if (node.moduleSpecifier) importValue(node, node.moduleSpecifier);
    }
    if (ts.isImportTypeNode(node) && ts.isLiteralTypeNode(node.argument))
      importValue(node, node.argument.literal);
    if (
      ts.isCallExpression(node) &&
      (node.expression.kind === ts.SyntaxKind.ImportKeyword ||
        (ts.isIdentifier(node.expression) && node.expression.text === 'require'))
    )
      importValue(node, node.arguments[0]);
    if (options.visual !== false) {
      if (!ownsControls) {
        if (
          (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) &&
          (nativeControls.has(node.tagName.getText(ast)) || controlTag(node.tagName))
        )
          add('native-control', 'Controles da aplicação devem usar o Motor de Interface.', offset);
        if (
          ts.isJsxAttribute(node) &&
          node.name.getText(ast) === 'role' &&
          node.initializer &&
          controlRoles.has(
            literal(
              ts.isJsxExpression(node.initializer) ? node.initializer.expression : node.initializer,
            ),
          )
        )
          add('native-control', 'Não recrie controles por role fora do motor.', offset);
        if (
          ts.isCallExpression(node) &&
          ((ts.isPropertyAccessExpression(node.expression) &&
            node.expression.name.text === 'createElement') ||
            (ts.isIdentifier(node.expression) && createElementNames.has(node.expression.text))) &&
          node.arguments[0] &&
          controlTag(node.arguments[0])
        )
          add('native-control', 'Criação programática de controles pertence ao motor.', offset);
        if (ts.isJsxAttribute(node) && node.name.getText(ast) === 'type' && node.initializer) {
          const opening = node.parent.parent;
          if (
            (ts.isJsxOpeningElement(opening) || ts.isJsxSelfClosingElement(opening)) &&
            (textFieldNames.has(opening.tagName.getText(ast)) ||
              opening.tagName.getText(ast).endsWith('.TextField'))
          ) {
            const type = literal(
              ts.isJsxExpression(node.initializer) ? node.initializer.expression : node.initializer,
            );
            if (
              [
                'checkbox',
                'radio',
                'button',
                'submit',
                'reset',
                'file',
                'color',
                'range',
                'hidden',
              ].includes(type)
            )
              add(
                'native-control',
                'TextField não é um escape para outros controles nativos.',
                offset,
              );
          }
        }
      }
      const resolved = literal(node);
      if (
        resolved !== undefined &&
        (ts.isStringLiteralLike(node) ||
          ts.isBinaryExpression(node) ||
          ts.isTemplateExpression(node))
      ) {
        if (colorLiteral(resolved))
          add('literal-color', 'Cor literal em código visual: utilize tokens do motor.', offset);
        if (arbitraryClass.test(resolved))
          add('arbitrary-class', 'Classes com valores arbitrários não são permitidas.', offset);
      }
      if (ts.isJsxAttribute(node) && styleKeys.has(node.name.getText(ast)))
        add('inline-style', 'Estilo inline/HTML injetado não é permitido.', offset);
      if (ts.isJsxAttribute(node) && presentationAttributes.has(node.name.getText(ast)))
        add(
          'inline-style',
          'Cores e tipografia devem vir de classes e tokens, inclusive em SVG.',
          offset,
        );
      if (ts.isJsxSpreadAttribute(node))
        add(
          'spread-props',
          'Espalhar propriedades permite furar o contrato de estilo. Declare os atributos explicitamente.',
          offset,
        );
      if (
        (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) &&
        ['style', 'link'].includes(node.tagName.getText(ast))
      )
        add('inline-style', 'Folhas de estilo entram somente por importação auditada.', offset);
      if (
        (ts.isPropertyAssignment(node) || ts.isShorthandPropertyAssignment(node)) &&
        styleKeys.has(propertyName(node.name))
      )
        add('inline-style', 'Objetos de estilo/HTML injetado não são permitidos.', offset);
      if (ts.isPropertyAssignment(node) && propertyName(node.name) === 'extraCssText') {
        const chartContract =
          options.chartOptionsFile &&
          path.resolve(file) === path.resolve(options.chartOptionsFile) &&
          literal(node.initializer) === chartTooltipGeometry;
        if (!chartContract)
          add(
            'inline-style',
            'CSS de fornecedor limitado ao contrato explícito de geometria do tooltip.',
            offset,
          );
      }
      if (
        !geometryAccess(node) &&
        ((ts.isPropertyAccessExpression(node) && styleKeys.has(node.name.text)) ||
          (ts.isElementAccessExpression(node) && styleKeys.has(literal(node.argumentExpression))))
      )
        add('inline-style', 'Mutação/leitura de estilo inline não é permitida.', offset);
      if (
        ts.isCallExpression(node) &&
        ts.isPropertyAccessExpression(node.expression) &&
        ['setAttribute', 'setAttributeNS'].includes(node.expression.name.text) &&
        node.arguments.some((argument) => styleKeys.has(literal(argument)))
      )
        add('inline-style', 'Estilo inline via atributo não é permitido.', offset);
      if (
        ts.isCallExpression(node) &&
        ts.isPropertyAccessExpression(node.expression) &&
        ['insertRule', 'replaceSync', 'replace'].includes(node.expression.name.text) &&
        /style|sheet/i.test(node.expression.expression.getText(ast))
      )
        add('inline-style', 'CSS dinâmico deve ser substituído por variantes do motor.', offset);
      if (
        ts.isCallExpression(node) &&
        ts.isPropertyAccessExpression(node.expression) &&
        node.expression.name.text === 'insertAdjacentHTML'
      )
        add('inline-style', 'HTML dinâmico contorna o contrato visual.', offset);
      if (
        ts.isCallExpression(node) &&
        ts.isPropertyAccessExpression(node.expression) &&
        node.expression.name.text === 'createElement' &&
        ['style', 'link'].includes(literal(node.arguments[0]))
      )
        add('inline-style', 'Folhas dinâmicas contornam a auditoria de tokens.', offset);
      if (ts.isTaggedTemplateExpression(node))
        add(
          'inline-style',
          'Templates de estilo/código executável não fazem parte do motor.',
          offset,
        );
      if (
        (ts.isCallExpression(node) || ts.isNewExpression(node)) &&
        ts.isIdentifier(node.expression) &&
        ['eval', 'Function', 'CSSStyleSheet'].includes(node.expression.text)
      )
        add('dynamic-code', 'Código/CSS dinâmico não é auditável na construção.', offset);
      if (
        ts.isCallExpression(node) &&
        ts.isPropertyAccessExpression(node.expression) &&
        ['glob', 'globEager'].includes(node.expression.name.text) &&
        node.expression.expression.kind === ts.SyntaxKind.MetaProperty
      )
        add('dynamic-import', 'Importações em lote exigem entradas explícitas auditáveis.', offset);
    }
    ts.forEachChild(node, visit);
  };
  visit(ast);
  return { problems, imports };
}

function filesWithin(directory) {
  if (!fs.existsSync(directory)) return [];
  return fs.readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(directory, entry.name);
    if (entry.isSymbolicLink()) return [full];
    return entry.isDirectory()
      ? filesWithin(full)
      : sourceExtensions.has(path.extname(full))
        ? [full]
        : [];
  });
}
function resolveSource(target) {
  const mapped = target.replace(/\.(m|c)?js$/, (_, prefix) => `.${prefix ?? ''}ts`);
  return [
    target,
    mapped,
    ...[...codeExtensions, '.css'].map((ext) => target + ext),
    ...codeExtensions.map((ext) => path.join(target, `index${ext}`)),
  ].find((candidate) => fs.existsSync(candidate) && fs.statSync(candidate).isFile());
}
function conditionalExport(value) {
  if (typeof value === 'string') return value;
  if (!value || typeof value !== 'object') return undefined;
  return conditionalExport(value.import ?? value.default ?? value.types);
}

/** Walk owned sources and their complete local dependency graph; never read outside root. */
export function auditProject(root) {
  root = fs.realpathSync(root);
  const tokenFile = path.join(root, 'packages/interface-engine/src/tokens.css');
  const engineRoot = path.join(root, 'packages/interface-engine/src');
  const webRoot = path.join(root, 'apps/web/src');
  const workspaces = new Map();
  for (const section of ['apps', 'packages']) {
    const directory = path.join(root, section);
    if (!fs.existsSync(directory)) continue;
    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      const location = path.join(directory, entry.name),
        manifestPath = path.join(location, 'package.json');
      if (fs.existsSync(manifestPath)) {
        const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
        workspaces.set(manifest.name, { location, manifest });
      }
    }
  }
  const problems = [],
    visited = new Set();
  const queue = [...filesWithin(webRoot), ...filesWithin(engineRoot)];
  const report = (file, rule, message, line = 1) => problems.push({ file, line, rule, message });
  for (const [label, directory] of [
    ['aplicação', webRoot],
    ['motor', engineRoot],
  ])
    if (!fs.existsSync(directory))
      report(directory, 'missing-source', `Fonte da ${label} ausente.`);
  const declaredPackage = (file, name) => {
    for (const { location, manifest } of workspaces.values()) {
      if (!inside(location, file)) continue;
      return Object.hasOwn(
        { ...manifest.dependencies, ...manifest.peerDependencies, ...manifest.devDependencies },
        name,
      );
    }
    return false;
  };
  while (queue.length) {
    const candidate = queue.shift();
    if (!inside(root, candidate)) {
      report(candidate, 'outside-v1', 'Dependência fora da V1.');
      continue;
    }
    const file = fs.realpathSync(candidate);
    if (!inside(root, file)) {
      report(candidate, 'outside-v1', 'Link de fonte aponta para fora da V1.');
      continue;
    }
    if (visited.has(file)) continue;
    visited.add(file);
    if (!sourceExtensions.has(path.extname(file))) {
      report(file, 'unsupported-source', 'Dependência de fonte sem auditoria suportada.');
      continue;
    }
    const source = fs.readFileSync(file, 'utf8');
    // Transitive helpers obey the same visual rules; domain sources have no style need.
    const result = auditSource(file, source, {
      tokenFile,
      chartOptionsFile: path.join(engineRoot, 'chart-options.ts'),
      guideGeometryFile: path.join(engineRoot, 'floating-geometry.ts'),
      engineRoot,
    });
    problems.push(...result.problems);
    for (const dependency of result.imports) {
      const specifier = dependency.specifier;
      const line = source.slice(0, dependency.offset).split('\n').length;
      if (!inside(engineRoot, file) && specifier.startsWith('@radix-ui/')) {
        report(
          file,
          'engine-control-import',
          'Primitivos Radix devem ser consumidos pelo Motor de Interface.',
          line,
        );
        continue;
      }
      if (specifier.startsWith('.')) {
        const target = path.resolve(path.dirname(file), specifier);
        if (!inside(root, target)) {
          report(file, 'outside-v1', `Import sai da V1: ${specifier}`, line);
          continue;
        }
        const resolved = resolveSource(target);
        if (!resolved)
          report(file, 'unresolved-import', `Import local não resolvido: ${specifier}`, line);
        else queue.push(resolved);
        continue;
      }
      if (path.isAbsolute(specifier) || /^[a-z][a-z\d+.-]*:|^\/\//i.test(specifier)) {
        report(
          file,
          'outside-v1',
          `Import externo/absoluto não pertence ao frontend: ${specifier}`,
          line,
        );
        continue;
      }
      const name = specifier.startsWith('@')
        ? specifier.split('/').slice(0, 2).join('/')
        : specifier.split('/')[0];
      const workspace = workspaces.get(name);
      if (!declaredPackage(file, name)) {
        report(file, 'undeclared-import', `Dependência não declarada no pacote: ${name}`, line);
        continue;
      }
      if (workspace) {
        const suffix = specifier.slice(name.length),
          key = suffix ? `.${suffix}` : '.';
        const entry = conditionalExport(
          workspace.manifest.exports?.[key] ??
            (key === '.' ? workspace.manifest.exports : undefined),
        );
        if (!entry) {
          report(file, 'unresolved-import', `Entrada de workspace inexistente: ${specifier}`, line);
          continue;
        }
        const target = path.resolve(workspace.location, entry);
        if (!inside(root, target)) {
          report(file, 'outside-v1', `Export do workspace sai da V1: ${specifier}`, line);
          continue;
        }
        const resolved = resolveSource(target);
        if (!resolved) report(file, 'unresolved-import', `Export sem fonte: ${specifier}`, line);
        else queue.push(resolved);
      } else if (path.extname(file) === '.css' && !name.startsWith('@fontsource/'))
        report(file, 'external-style', `CSS externo sem contrato de tokens: ${specifier}`, line);
    }
  }
  return { problems, files: [...visited] };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const result = auditProject(root);
  if (result.problems.length) {
    for (const issue of result.problems)
      process.stderr.write(
        `${slash(path.relative(root, issue.file))}:${issue.line} [${issue.rule}] ${issue.message}\n`,
      );
    process.exitCode = 1;
  } else
    process.stdout.write(
      `Motor visual: ${result.files.length} fontes verificadas; tokens e fronteira V1 preservados.\n`,
    );
}
