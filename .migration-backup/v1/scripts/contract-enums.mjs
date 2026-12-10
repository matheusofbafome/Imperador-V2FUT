// G5 — Extrai dos TIPOS reais (packages/contracts/src) as listas fechadas de comandos e eventos:
// `Receipt['commandType']` (= Command['type']) e `DomainEvent['type']`. Usa a API do compilador
// TypeScript (já instalado como devDependency), sem lista mantida à mão.
// Uso: node scripts/contract-enums.mjs [--json]
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = resolve(here, '..');

/** Devolve { commandTypes, eventTypes } ordenados, lidos da interface Receipt e DomainEvent. */
export function contractEnums(repoRoot = REPO_ROOT) {
  const require = createRequire(join(repoRoot, 'package.json'));
  const ts = require('typescript');
  const entry = join(repoRoot, 'packages', 'contracts', 'src', 'index.ts');
  const program = ts.createProgram([entry], {
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    strict: true,
    noEmit: true,
    skipLibCheck: true,
    types: [],
  });
  const checker = program.getTypeChecker();
  const source = program.getSourceFile(entry);
  if (!source) throw new Error('packages/contracts/src/index.ts não encontrado.');
  const exported = new Map(checker.getExportsOfModule(checker.getSymbolAtLocation(source)).map((s) => [s.name, s]));
  const literalsOf = (interfaceName, property) => {
    const symbol = exported.get(interfaceName);
    if (!symbol) throw new Error(`Tipo ${interfaceName} não exportado pelos contratos.`);
    const resolved = symbol.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(symbol) : symbol;
    const type = checker.getDeclaredTypeOfSymbol(resolved);
    const prop = type.getProperty(property);
    if (!prop) throw new Error(`${interfaceName}.${property} não existe.`);
    const propType = checker.getTypeOfSymbol(prop);
    const members = propType.isUnion() ? propType.types : [propType];
    const values = new Set();
    for (const member of members) {
      if (member.isStringLiteral()) values.add(member.value);
      else if (!(member.flags & ts.TypeFlags.Undefined))
        throw new Error(`${interfaceName}.${property} contém um tipo não literal (${checker.typeToString(member)}).`);
    }
    if (values.size === 0) throw new Error(`${interfaceName}.${property} sem valores literais.`);
    return [...values].sort();
  };
  return { commandTypes: literalsOf('Receipt', 'commandType'), eventTypes: literalsOf('DomainEvent', 'type') };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const result = contractEnums();
  if (process.argv.includes('--json')) console.log(JSON.stringify(result, null, 2));
  else console.log(`Comandos: ${result.commandTypes.length}; eventos: ${result.eventTypes.length}`);
}
