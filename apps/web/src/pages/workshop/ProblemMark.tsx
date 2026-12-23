import styles from './ProblemMark.module.css';

/** The sign beside a problem. Its shape tells an error from a warning, as well as its color. */
export function ProblemMark({ severity }: { severity: 'error' | 'warning' }) {
  return (
    <svg className={styles[severity]} viewBox="0 0 20 20" aria-hidden="true">
      <path d={severity === 'error' ? 'M6 0h8l6 6v8l-6 6H6l-6-6V6z' : 'M10 1l10 18.5H0z'} />
      <path className={styles.sign} d="M9 7h2v6H9zM9 14.5h2v2H9z" />
    </svg>
  );
}
