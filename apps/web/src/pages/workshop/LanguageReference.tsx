import { MAX_LOOP_COUNT } from '@bot-arena/contracts';
import { SENSORS } from '@bot-arena/script';
import { useId, type ReactNode } from 'react';
import styles from './LanguageReference.module.css';

const either = new Intl.ListFormat('en-GB', { type: 'disjunction' });

const entries: { code: string; kind: 'action' | 'sensor' | 'logic'; meaning: ReactNode }[] = [
  { code: 'move', kind: 'action', meaning: 'One cell forward' },
  {
    code: 'turn left',
    kind: 'action',
    meaning: (
      <>
        Rotate 90°, or <code className={styles.action}>turn right</code>
      </>
    ),
  },
  { code: 'shoot', kind: 'action', meaning: '1 damage, up to 5 cells ahead' },
  { code: 'scan is', kind: 'sensor', meaning: either.format(SENSORS.scan) },
  { code: 'radar is', kind: 'sensor', meaning: either.format(SENSORS.radar) },
  {
    code: 'loop 5 { }',
    kind: 'logic',
    meaning: `Repeat 1 to ${MAX_LOOP_COUNT} times. No number means forever.`,
  },
];

/** Every command of the language, to look up beside the editor. */
export function LanguageReference() {
  const id = useId();
  return (
    <section className={styles.reference} aria-labelledby={id}>
      <h2 id={id}>Language</h2>
      <dl>
        {entries.map(({ code, kind, meaning }) => (
          <div key={code}>
            <dt>
              <code className={styles[kind]}>{code}</code>
            </dt>
            <dd>{meaning}</dd>
          </div>
        ))}
      </dl>
      <p>Moving, turning and shooting each use a turn. Sensors are free.</p>
      <p>The Tab key leaves the editor. Enter indents the next line for you.</p>
    </section>
  );
}
