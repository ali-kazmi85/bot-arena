import { resolve } from 'node:path';
import { ESLint } from 'eslint';
import { describe, expect, it } from 'vitest';

const root = resolve(import.meta.dirname, '..');
const eslint = new ESLint({ cwd: root });

/** The IDs of the rules `code` breaks as the contents of an existing file. */
async function brokenRules(code: string, file = 'packages/engine/src/index.ts') {
  const [result] = await eslint.lintText(code, { filePath: resolve(root, file) });
  return new Set(result?.messages.map((message) => message.ruleId ?? message.message));
}

describe('forbidden globals', () => {
  it.each([
    'export const now = Date.now();',
    'export const now = new Date();',
    'export const now = performance.now();',
    'export const now = process.hrtime();',
    'setTimeout(() => 1, 5);',
    'setInterval(() => 1, 5);',
    'setImmediate(() => 1);',
    'queueMicrotask(() => 1);',
    'requestAnimationFrame(() => 1);',
    "export const page = fetch('/');",
    "export const socket = new WebSocket('ws://x');",
    "export const saved = localStorage.getItem('x');",
    'export const id = crypto.randomUUID();',
    "export const fs = require('node:fs');",
    'export const now = globalThis.Date.now();',
    "export const page = globalThis['fetch']('/');",
    "export const now = eval('1');",
    "export const now = new Function('return 1');",
  ])('%s', async (code) => {
    expect(await brokenRules(code)).toContain('no-restricted-globals');
  });
});

describe('Math.random', () => {
  it.each([
    ['export const n = Math.random();', 'no-restricted-properties'],
    ["export const n = Math['random']();", 'no-restricted-properties'],
    ['export const { random } = Math;', 'no-restricted-properties'],
    ['export const { random: roll } = Math;', 'no-restricted-properties'],
    ["const key = 'random';\nexport const n = Math[key]();", 'no-restricted-syntax'],
    ['const M = Math;\nexport const n = M.random();', 'no-restricted-syntax'],
    ['export const all = [Math];', 'no-restricted-syntax'],
  ])('%s', async (code, rule) => {
    expect(await brokenRules(code)).toContain(rule);
  });
});

describe('forbidden imports', () => {
  it.each([
    "import { readFileSync } from 'node:fs';\nreadFileSync('x');",
    "import { readFileSync } from 'fs';\nreadFileSync('x');",
    "import 'node:timers/promises';",
    "import 'react';",
    "import '@bot-arena/script';",
    "import '@bot-arena/contracts-extra';",
    "import '../../script/src/index.ts';",
    "import './../../script/src/index.ts';",
    "import '../node_modules/zod/index.js';",
    "import '/etc/x.js';",
    "import 'https://example.com/x.js';",
    "import 'vitest';",
    "export * from '@bot-arena/contracts/../script/src/index.ts';",
    "import '@bot-arena/contracts/../../script';",
    "import '@bot-arena/contracts/%2e%2e/script';",
    "import './%2e%2e/%2e%2e/script/src/index.ts';",
    String.raw`import './..\\..\\script/src/index.ts';`,
    String.raw`import './.\t./.\t./script/src/index.ts';`,
    "export * from '@bot-arena/script';",
    "export { x } from '@bot-arena/script';",
    "import type { x } from '@bot-arena/script';\nexport type y = x;",
    "export type y = import('@bot-arena/script').x;",
    "export const x = import('node:fs');",
    "const name = 'node:fs';\nexport const x = import(name);",
    "import fs = require('node:fs');\nexport { fs };",
  ])('%s', async (code) => {
    expect(await brokenRules(code)).toContain('engine/imports');
  });
});

describe('the machine the engine runs on', () => {
  it.each([
    'export const here = import.meta.url;',
    'export const here = import.meta.dirname;',
    'export const { filename } = import.meta;',
  ])('%s', async (code) => {
    expect(await brokenRules(code)).toContain('no-restricted-syntax');
  });
});

describe('declarations that would hide a forbidden global', () => {
  it.each([
    'declare const Date: any;\nexport const n = Date.now();',
    'declare let fetch: any, other: any;\nexport const n = [fetch, other];',
    'declare function setTimeout(run: () => void): void;\nsetTimeout(() => {});',
    'declare class WebSocket {}\nexport const socket = new WebSocket();',
    'declare enum Host {}\nexport const host = Host;',
    'declare namespace performance {\n  function now(): number;\n}\nexport const n = performance.now();',
    'declare global {\n  var fetch: () => void;\n}\nexport {};',
  ])('%s', async (code) => {
    expect(await brokenRules(code)).toContain('no-restricted-syntax');
  });
});

it('allows contracts, its own files and integer Math', async () => {
  const code = `import '@bot-arena/contracts';
import '@bot-arena/contracts/fixtures';
import '@bot-arena/contracts/fixtures/full-match.v1.json';
import './turn.ts';
import '../src/turn.ts';
export * from './turn.ts';
export const n = Math.max(1, 2);
export function twice(value: number): number;
export function twice(value: string): string;
export function twice(value: number | string) {
  return typeof value === 'number' ? value * 2 : value + value;
}
`;
  expect(await brokenRules(code)).toEqual(new Set());
});

it('ignores eslint-disable comments in the engine', async () => {
  expect(await brokenRules('/* eslint-disable */\nexport const now = Date.now();')).toContain(
    'no-restricted-globals',
  );
});

it('leaves other packages alone', async () => {
  const code = "import '@bot-arena/script';\nexport const now = Date.now() + Math.random();\n";
  expect(await brokenRules(code, 'packages/match-cli/src/index.ts')).toEqual(new Set());
});
