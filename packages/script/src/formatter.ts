import type { Program, Statement } from '@bot-arena/contracts';
import { MAX_TEXT_BYTES } from './parser.ts';
import { measureText } from './tokens.ts';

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

/**
 * Writes a valid program as text. Up to `MAX_TEXT_BYTES`, `parseScript` turns the text back into
 * the same program.
 */
export function formatProgram(program: Program): FormatResult {
  const written: string[] = [];
  const lines = new Map<number, number>();
  const startNode = (id: number) => lines.set(id, written.length + 1);

  const writeAll = (statements: Statement[], indent: string): void => {
    const write = (line: string) => written.push(indent + line);
    const writeBody = (body: Statement[]) => {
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
            startNode(condition.id);
            const start = index === 0 ? 'if' : '} else if';
            write(`${start} ${condition.sensor} is ${condition.value} {`);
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
