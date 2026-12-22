import type { BuiltInBotId } from '@bot-arena/script/bots';

const shapes: Record<BuiltInBotId, string> = {
  charger: 'M4 5l12 11L4 27M16 5l12 11L16 27',
  sentry: 'M16 3l12 6.5v13L16 29 4 22.5v-13z',
  hunter: 'M11 11h10v10H11zM16 3v8M16 21v8M3 16h8M21 16h8',
};

/** A built-in bot's emblem. Always shown with the bot's name, so it has no text of its own. */
export function BotIcon({ bot }: { bot: BuiltInBotId }) {
  return (
    <svg width="32" height="32" viewBox="0 0 32 32" aria-hidden="true">
      <path d={shapes[bot]} fill="none" stroke="var(--color-you)" strokeWidth="2.5" />
    </svg>
  );
}
