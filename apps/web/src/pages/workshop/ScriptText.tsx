import { useId } from 'react';
import styles from './ScriptText.module.css';

/** The colored words of a script the formatter wrote. “…” is where a condition is missing. */
const WORDS =
  /(?<sensor>(?:scan|radar) is \w+)|(?<action>move|shoot|turn \w+)|(?<logic>loop|if|else)|(?<missing>…)/g;

function* partsOf(line: string) {
  let end = 0;
  for (const { 0: text, index, groups = {} } of line.matchAll(WORDS)) {
    yield { text: line.slice(end, index), style: undefined };
    yield { text, style: Object.keys(groups).find((name) => groups[name] !== undefined) };
    end = index + text.length;
  }
  yield { text: line.slice(end), style: undefined };
}

/** A block script as text, to read beside the blocks. */
export function ScriptText({ text }: { text: string }) {
  const id = useId();
  return (
    <section aria-labelledby={id}>
      <div className={styles.heading}>
        <h2 id={id}>As text</h2>
        <p>read-only, updates as you edit</p>
      </div>
      {/* It takes focus so that the arrow keys can scroll it. */}
      <pre className={styles.text} tabIndex={0} aria-labelledby={id}>
        {text === '' ? (
          <span className={styles.empty}>No blocks yet.</span>
        ) : (
          text.split('\n').map((line, index) => (
            <span className={styles.line} key={index}>
              {[...partsOf(line)].map((part, position) => (
                <span className={part.style && styles[part.style]} key={position}>
                  {part.text}
                </span>
              ))}
              {'\n'}
            </span>
          ))
        )}
      </pre>
    </section>
  );
}
