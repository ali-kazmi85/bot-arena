/** The first words of the statements that begin, end or divide a transaction. */
const TRANSACTION =
  /^(abort|begin|commit|end|release|rollback|savepoint|start|prepare transaction)\b/;

const ROUTINE = /^create (or replace )?(function|procedure)\b/;

const SPACE = String.raw`[ \t\n\r\f\v]`;
/** Between two parts of one string, which Postgres joins if they are on different lines. */
const NEXT_LINE = String.raw`[ \t\f\v]*(?:--[^\n\r]*)?[\n\r](?:${SPACE}|--[^\n\r]*[\n\r])*`;
const ESCAPED = String.raw`'[^'\\]*(?:(?:\\[^]|'')[^'\\]*)*`;

/** What one match skips or reads, as Postgres's own lexer does. The order matters. */
const TOKEN = new RegExp(
  [
    String.raw`(?<skipped>${SPACE}+|--[^\n\r]*)`,
    String.raw`(?<comment>/\*)`,
    // With backslashes, which only this kind of string has. A string or name that never ends goes
    // on to the end, and Postgres then refuses all of the text.
    String.raw`e${ESCAPED}(?:'${NEXT_LINE}${ESCAPED})*'?`,
    String.raw`'[^']*(?:''[^']*)*'?`,
    String.raw`"[^"]*(?:""[^"]*)*"?`,
    String.raw`(?<dollar>\$(?:[a-z_\u0080-\u{10ffff}][\w\u0080-\u{10ffff}]*)?\$)`,
    String.raw`[a-z_\u0080-\u{10ffff}][\w$\u0080-\u{10ffff}]*`,
    '[^]',
  ].join('|'),
  'iuy',
);

/** The end of the comment whose inside starts at `from`. Postgres's comments can be nested. */
function endOfComment(sql: string, from: number): number {
  let depth = 1;
  for (const { 0: mark, index } of sql.slice(from).matchAll(/\/\*|\*\//g)) {
    depth += mark === '/*' ? 1 : -1;
    if (depth === 0) return from + index + 2;
  }
  return sql.length;
}

/** The words and marks of `sql` in lower case, without comments and what is in dollar quotes. */
function* tokensOf(sql: string): Generator<string> {
  let at = 0;
  while (at < sql.length) {
    TOKEN.lastIndex = at;
    const match = TOKEN.exec(sql);
    if (!match) return;
    const [text] = match;
    const { skipped, comment, dollar } = match.groups ?? {};
    at += text.length;
    if (comment) {
      at = endOfComment(sql, at);
    } else if (dollar) {
      const end = sql.indexOf(dollar, at);
      at = end === -1 ? sql.length : end + dollar.length;
      yield dollar;
    } else if (!skipped) {
      yield text.toLowerCase();
    }
  }
}

/**
 * The first statement in `sql` that begins, ends or divides a transaction, such as `commit`, or
 * undefined if there is none. `sql` is what is sent to Postgres at once.
 *
 * Such words inside a comment, a string, a quoted name or a function's body are something else.
 * They can't end the transaction either: Postgres refuses a `commit` that runs in a function or a
 * `do` block of a migration.
 */
export function transactionStatement(sql: string): string | undefined {
  let statement: string[] = [];
  let parentheses = 0;
  // A body in standard SQL, `begin atomic …; …; end`, has statements inside a statement.
  let blocks = 0;
  const found = () => TRANSACTION.exec(statement.slice(0, 2).join(' '))?.[0];

  for (const token of tokensOf(sql)) {
    if (token === ';' && parentheses === 0 && blocks === 0) {
      if (found()) break;
      statement = [];
      continue;
    }
    const before = statement.at(-1);
    if (token === '(') parentheses += 1;
    else if (token === ')') parentheses -= 1;
    else if (blocks > 0) {
      // After `as`, any word is a name.
      if (token === 'case' && before !== 'as') blocks += 1;
      else if (token === 'end' && before !== 'as') blocks -= 1;
    } else if (token === 'atomic' && before === 'begin' && parentheses === 0) {
      if (ROUTINE.test(statement.slice(0, 4).join(' '))) blocks = 1;
    }
    statement.push(token);
  }
  return found();
}
