import { useId } from 'react';
import { LanguageList } from './LanguageList.tsx';
import styles from './LanguageReference.module.css';

/** Every command of the language, to look up beside the text editor. */
export function LanguageReference() {
  const id = useId();
  return (
    <section className={styles.reference} aria-labelledby={id}>
      <h2 id={id}>Language</h2>
      <LanguageList editor="text" />
      <p>The Tab key leaves the editor. Enter indents the next line for you.</p>
    </section>
  );
}
