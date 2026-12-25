import type { BotId, EventLog } from '@bot-arena/contracts';
import { useEffect, useState } from 'react';
import type { Playback } from '../playback.ts';
import { SoundModel } from './soundModel.ts';

/** The sound of a replay, for as long as it's open. */
export function useSound(log: EventLog, you: BotId | undefined, playback: Playback) {
  const [sound] = useState(() => new SoundModel({ log, you, playback }));
  useEffect(() => sound.open(), [sound]);
  return sound;
}
