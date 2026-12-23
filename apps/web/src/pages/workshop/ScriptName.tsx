import styles from './ScriptName.module.css';

/** A name the player chose. `<bdi>` keeps one with right-to-left text from reordering the rest. */
export function ScriptName({ name }: { name: string }) {
  return <bdi className={styles.name}>{name}</bdi>;
}
