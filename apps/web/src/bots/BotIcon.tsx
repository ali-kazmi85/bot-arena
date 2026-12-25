import type { BuiltInBotId } from '@bot-arena/script/bots';
import type { RivalId } from '@bot-arena/script/rivals';

const shapes: Record<BuiltInBotId | RivalId, string> = {
  charger: 'M4 5l12 11L4 27M16 5l12 11L16 27',
  sentry: 'M16 3l12 6.5v13L16 29 4 22.5v-13z',
  hunter: 'M11 11h10v10H11zM16 3v8M16 21v8M3 16h8M21 16h8',
  patrol: 'M5 21V5h22v22H11M16 21l-6 6 6 5',
  collector: 'M16 4l12 12-12 12L4 16zM16 11l5 5-5 5-5-5z',
  prowler: 'M3 16l13-9 13 9-13 9zM16 12v8',
};

interface Props {
  bot: BuiltInBotId | RivalId;
  /** Pink instead of yellow, for a bot that is only ever the opponent. */
  isOpponent?: boolean;
}

/** A bot's emblem. Always shown with the bot's name, so it has no text of its own. */
export function BotIcon({ bot, isOpponent = false }: Props) {
  const color = isOpponent ? 'var(--color-opponent)' : 'var(--color-you)';
  return (
    <svg width="32" height="32" viewBox="0 0 32 32" aria-hidden="true">
      <path d={shapes[bot]} fill="none" stroke={color} strokeWidth="2.5" />
    </svg>
  );
}
