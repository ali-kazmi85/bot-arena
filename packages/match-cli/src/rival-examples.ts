import { builtInBots } from '@bot-arena/script';

export interface ExampleBot {
  name: string;
  /** What a player changed, or that nothing was. */
  change: string;
  text: string;
}

const starters: ExampleBot[] = builtInBots.map(({ name, text }) => ({
  name,
  change: 'A starter, as it comes.',
  text,
}));

/** Bots as players could make them from a starter, to see how hard each rival is. */
const edited: ExampleBot[] = [
  {
    name: 'Waiting Hunter',
    change: 'Hunter with one change: the last `move` is `shoot`.',
    text: `loop {
  if scan is enemy {
    shoot
  } else if scan is wall {
    turn right
    move
  } else if radar is left {
    turn left
  } else if radar is right {
    turn right
  } else if radar is behind {
    turn right
  } else {
    shoot
  }
}`,
  },
  {
    name: 'Watchful Sentry',
    change: 'Sentry with one more branch: it stays put while the enemy is ahead.',
    text: `loop {
  if scan is enemy {
    shoot
  } else if radar is ahead {
    shoot
  } else {
    turn right
  }
}`,
  },
  {
    name: 'Waiting Charger',
    change: 'Charger with one change: it shoots instead of moving when the enemy is ahead.',
    text: `loop {
  if scan is enemy {
    shoot
  } else if scan is wall {
    turn left
    move
  } else if radar is ahead {
    shoot
  } else {
    turn right
  }
}`,
  },
  {
    name: 'Turning Charger',
    change: 'Waiting Charger with one more branch: it turns left when the enemy is on its left.',
    text: `loop {
  if scan is enemy {
    shoot
  } else if scan is wall {
    turn left
    move
  } else if radar is ahead {
    shoot
  } else if radar is left {
    turn left
  } else {
    turn right
  }
}`,
  },
  {
    name: 'Sidestepping Hunter',
    change: 'Waiting Hunter with one more change: it takes a step before it turns left.',
    text: `loop {
  if scan is enemy {
    shoot
  } else if scan is wall {
    turn right
    move
  } else if radar is left {
    move
    turn left
  } else if radar is right {
    turn right
  } else if radar is behind {
    turn right
  } else {
    shoot
  }
}`,
  },
  {
    name: 'Hungry Hunter',
    change: 'Hunter with one more branch: it walks to energy that it sees.',
    text: `loop {
  if scan is enemy {
    shoot
  } else if scan is energy {
    move
  } else if scan is wall {
    turn right
    move
  } else if radar is left {
    turn left
  } else if radar is right {
    turn right
  } else if radar is behind {
    turn right
  } else {
    move
  }
}`,
  },
  {
    name: 'Stepper',
    change: 'A new plan: it aims at the enemy’s side for five turns, then takes one step.',
    text: `loop {
  loop 5 {
    if scan is enemy {
      shoot
    } else if radar is left {
      turn left
    } else if radar is right {
      turn right
    } else if radar is behind {
      turn right
      turn right
    } else if scan is wall {
      turn right
    } else {
      shoot
    }
  }
  if scan is enemy {
    shoot
  } else {
    move
  }
}`,
  },
];

/** The bots in the rivals' tables in `docs/balance.md`. */
export const exampleBots: readonly ExampleBot[] = [...starters, ...edited];
