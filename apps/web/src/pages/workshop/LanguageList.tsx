import { energyNote, language, turnsNote } from './language.ts';
import styles from './LanguageList.module.css';

/** What every command does, by the names it has in one of the editors. */
export function LanguageList({ editor }: { editor: 'blocks' | 'text' }) {
  const isText = editor === 'text';
  return (
    <div className={styles.language}>
      <dl>
        {language.map(({ code, block, kind, about, inText, answers, after }) => (
          <div key={code} className={answers || !isText ? styles.long : undefined}>
            <dt className={styles[kind]}>{isText ? <code>{code}</code> : block}</dt>
            <dd>
              <p>
                {about}
                {isText && inText && ` ${inText}`}
              </p>
              {answers && (
                <ul>
                  {answers.map(({ answer, meaning }) => (
                    <li key={answer}>
                      <strong className={styles[kind]}>{answer}</strong> {meaning}
                    </li>
                  ))}
                </ul>
              )}
              {after && <p>{after}</p>}
            </dd>
          </div>
        ))}
      </dl>
      <p className={styles.note}>{turnsNote}</p>
      <p className={styles.note}>{energyNote}</p>
    </div>
  );
}
