import type { Condition } from '@bot-arena/contracts';
import { MAX_TEXT_BYTES } from './parser.ts';
import { measureText } from './tokens.ts';

type WithoutId<Node> = Node extends unknown ? Omit<Node, 'id'> : never;

/**
 * A statement of a script that may be unfinished: a condition can be missing, and IDs are optional.
 * Every statement of a `Program` is one too.
 */
export type OpenStatement = { id?: number } & (
  | { type: 'move' | 'shoot' }
  | { type: 'turn'; direction: 'left' | 'right' }
  | { type: 'loop'; count: number | null; body: OpenStatement[] }
  | {
      type: 'if';
      branches: { condition: OpenCondition | null; body: OpenStatement[] }[];
      else: OpenStatement[] | null;
    }
);
export type OpenCondition = { id?: number } & WithoutId<Condition>;

export interface FormatResult {
  /** The whole script, however long it is. It has no line break at the end. */
  text: string;
  /** The line each node is on, by ID and counted from 1. An `if` or `loop` has its first line. */
  lines: Map<number, number>;
  /**
   * The size of the text in UTF-8. Some valid programs need more than `MAX_TEXT_BYTES`. Their text
   * is fine to show, but `parseScript` refuses it, so check this before making a text script of it.
   */
  bytes: number;
}

/** Stands for a condition that is missing. No parser takes it. */
const MISSING = '…';

/**
 * Writes a program as text, even an unfinished one. `parseScript` turns the text of a valid program
 * back into the same program, up to `MAX_TEXT_BYTES`.
 */
export function formatProgram(program: { body: OpenStatement[] }): FormatResult {
  const written: string[] = [];
  const lines = new Map<number, number>();
  const startNode = (id?: number) => {
    if (id !== undefined) lines.set(id, written.length + 1);
  };

  const writeAll = (statements: OpenStatement[], indent: string): void => {
    const write = (line: string) => written.push(indent + line);
    const writeBody = (body: OpenStatement[]) => {
      writeAll(body, `${indent}  `);
    };
    for (const statement of statements) {
      startNode(statement.id);
      switch (statement.type) {
        case 'move':
        case 'shoot':
          write(statement.type);
          break;
        case 'turn':
          write(`turn ${statement.direction}`);
          break;
        case 'loop':
          write(statement.count === null ? 'loop {' : `loop ${statement.count} {`);
          writeBody(statement.body);
          write('}');
          break;
        case 'if':
          for (const [index, { condition, body }] of statement.branches.entries()) {
            startNode(condition?.id);
            const start = index === 0 ? 'if' : '} else if';
            write(
              `${start} ${condition ? `${condition.sensor} is ${condition.value}` : MISSING} {`,
            );
            writeBody(body);
          }
          if (statement.else) {
            write('} else {');
            writeBody(statement.else);
          }
          write('}');
      }
    }
  };
  writeAll(program.body, '');

  const text = written.join('\n');
  return { text, lines, bytes: measureText(text, MAX_TEXT_BYTES).bytes };
}
