// Lint rules that keep `packages/engine` pure (ADR-003): the same input must give the same
// match on every machine, so nothing in it may read a clock, a random source or the outside.
import { dirname, resolve, sep } from 'node:path';
import globals from 'globals';

const ENGINE = resolve(import.meta.dirname, '../packages/engine');
// Plain path segments only: dots, escapes and backslashes could lead out of the folder.
const CONTRACTS = /^@bot-arena\/contracts(\/[\w-][\w.-]*)*$/;
const RELATIVE = /^\.\.?(\/[\w.-]+)+$/;
const TEST_FILE = /\.test\.ts$/;

/** @param {string} source @param {string} filename */
function mayImport(source, filename) {
  if (RELATIVE.test(source)) {
    const target = resolve(dirname(filename), source);
    return target.startsWith(ENGINE + sep) && !target.includes(`${sep}node_modules${sep}`);
  }
  return CONTRACTS.test(source) || (source === 'vitest' && TEST_FILE.test(filename));
}

/** @type {import('eslint').Rule.RuleModule} */
const imports = {
  meta: {
    type: 'problem',
    schema: [],
    messages: {
      forbidden:
        "The engine may only import its own files and @bot-arena/contracts, not '{{source}}'.",
      dynamic: 'The engine may only import a fixed module name.',
    },
  },
  create(context) {
    /** @param {any} node the import @param {any} source its module name */
    const check = (node, source) => {
      if (typeof source?.value !== 'string') {
        context.report({ node, messageId: 'dynamic' });
      } else if (!mayImport(source.value, context.filename)) {
        context.report({ node, messageId: 'forbidden', data: { source: source.value } });
      }
    };
    return {
      ImportDeclaration: (node) => check(node, node.source),
      ExportAllDeclaration: (node) => check(node, node.source),
      ExportNamedDeclaration: (node) => {
        if (node.source) check(node, node.source);
      },
      ImportExpression: (node) => check(node, node.source),
      TSExternalModuleReference: (/** @type {any} */ node) => check(node, node.expression),
      TSImportType: (/** @type {any} */ node) => check(node, node.source),
    };
  },
};

// Everything Node or a browser adds to the language, plus the parts of the language that read
// the clock or the locale, observe garbage collection, or reach the other globals indirectly.
const forbiddenGlobals = new Set([
  ...Object.keys(globals.node),
  ...Object.keys(globals.browser),
  ...['Date', 'Temporal', 'Intl', 'WeakRef', 'FinalizationRegistry'],
  ...['globalThis', 'eval', 'Function'],
]);

/** @type {import('eslint').Linter.Config} */
export const engineConfig = {
  files: ['packages/engine/**/*.{ts,tsx,mts,cts,js,mjs,cjs}'],
  // No eslint-disable comments: an exception has to be made here, where a reviewer sees it.
  linterOptions: { noInlineConfig: true },
  plugins: { engine: { rules: { imports } } },
  rules: {
    'engine/imports': 'error',
    'no-restricted-globals': [
      'error',
      ...[...forbiddenGlobals].map((name) => ({ name, message: 'The engine must stay pure.' })),
    ],
    'no-restricted-properties': [
      'error',
      { object: 'Math', property: 'random', message: 'Use the match seed.' },
    ],
    'no-restricted-syntax': [
      'error',
      {
        selector: ':not(MemberExpression, VariableDeclarator) > Identifier[name="Math"]',
        message: 'Use Math only as Math.<function>, so that Math.random can be found.',
      },
      {
        selector: 'MemberExpression[object.name="Math"][computed=true]',
        message: 'Use Math only as Math.<function>, so that Math.random can be found.',
      },
      {
        selector: 'VariableDeclarator[init.name="Math"]',
        message: 'Use Math only as Math.<function>, so that Math.random can be found.',
      },
      {
        selector: 'MetaProperty[meta.name="import"]',
        message: "import.meta exposes the machine's file paths.",
      },
      {
        selector:
          ':matches(VariableDeclaration, TSDeclareFunction, ClassDeclaration, TSEnumDeclaration, TSModuleDeclaration)[declare=true]',
        message: 'A declaration without code can hide the use of a forbidden global.',
      },
    ],
  },
};
