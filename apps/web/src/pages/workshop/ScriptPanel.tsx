import { useId } from 'react';
import { Link } from 'react-router';
import { useScripts } from '../../scripts/useScripts.ts';
import { typeName } from './messages.ts';
import { ScriptName } from './ScriptName.tsx';
import styles from './ScriptPanel.module.css';
import { scriptLink } from './workshopLink.ts';

/** The player's scripts beside the open one, to switch between them. */
export function ScriptPanel({ openId }: { openId: string }) {
  const { scripts, unreadable } = useScripts();
  const headingId = useId();
  return (
    <nav aria-labelledby={headingId}>
      <h2 className={styles.heading} id={headingId}>
        Your scripts
      </h2>
      <ul className={styles.list}>
        {scripts.map(({ id, name, content, problem }) => (
          <li key={id}>
            <Link to={scriptLink(id)} aria-current={id === openId ? 'page' : undefined}>
              <ScriptName name={name} />
              <span className={styles.type}>
                {typeName(content.type)}
                {problem && ', not saved'}
              </span>
            </Link>
          </li>
        ))}
      </ul>
      {unreadable.length > 0 && (
        <p className={styles.unreadable}>
          {unreadable.length === 1
            ? 'One more can’t be read.'
            : `${unreadable.length} more can’t be read.`}
        </p>
      )}
      <Link to="/workshop">Manage your scripts</Link>
    </nav>
  );
}
