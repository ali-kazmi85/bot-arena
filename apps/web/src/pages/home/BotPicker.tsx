import { useId, useState } from 'react';
import { BotIcon } from '../../bots/BotIcon.tsx';
import { builtInBots, type BuiltInBotId } from '../../bots/builtInBots.ts';
import styles from './BotPicker.module.css';

interface Props {
  chosen: BuiltInBotId;
  onChoose: (bot: BuiltInBotId) => void;
}

export function BotPicker({ chosen, onChoose }: Props) {
  const id = useId();
  // Safari drops :focus-visible when an arrow key moves the choice, so the ring needs this too.
  const [byKeyboard, setByKeyboard] = useState(false);
  return (
    <fieldset
      className={styles.picker}
      data-keyboard={byKeyboard}
      onKeyDown={() => {
        setByKeyboard(true);
      }}
      onPointerDown={() => {
        setByKeyboard(false);
      }}
    >
      <legend>Start from</legend>
      {builtInBots.map((bot) => (
        <label className={styles.bot} key={bot.id}>
          <input
            type="radio"
            name={id}
            checked={bot.id === chosen}
            onChange={() => {
              onChoose(bot.id);
            }}
            aria-labelledby={`${id}-${bot.id}-name`}
            aria-describedby={`${id}-${bot.id}-description`}
          />
          <BotIcon bot={bot.id} />
          <span>
            <span className={styles.name} id={`${id}-${bot.id}-name`}>
              {bot.name}
            </span>
            <span className={styles.description} id={`${id}-${bot.id}-description`}>
              {bot.description}
            </span>
          </span>
        </label>
      ))}
    </fieldset>
  );
}
