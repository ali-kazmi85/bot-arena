// The rivals of practice. This file imports nothing, like `bots.ts`. They're opponents only: nobody
// can start from one, and the ranked ladder doesn't have them.

/** How many matches a challenge has, each from another start. */
export const CHALLENGE_STARTS = 10;

const patrol = `loop {
  if scan is enemy {
    shoot
  } else if scan is wall {
    turn left
  } else {
    move
    if scan is enemy {
      shoot
    } else if radar is left {
      turn left
      loop 3 {
        if scan is enemy {
          shoot
        }
      }
      if scan is wall {
        turn right
      }
    } else if radar is behind {
      loop 2 {
        turn left
        if scan is enemy {
          shoot
        }
      }
    } else {
      turn right
      if scan is enemy {
        shoot
      }
      if scan is wall {
        turn left
      }
    }
  }
}`;

const collector = `loop {
  loop 4 {
    if scan is enemy {
      shoot
    } else if scan is energy {
      loop 5 {
        if scan is energy {
          move
        } else if scan is enemy {
          shoot
        }
      }
    } else {
      turn right
    }
  }
  loop 3 {
    if scan is enemy {
      shoot
    } else if radar is left {
      turn left
    } else if radar is right {
      turn right
    } else if radar is behind {
      turn right
    } else if scan is wall {
      turn left
      move
    } else {
      move
    }
  }
}`;

const prowler = `loop {
  if scan is enemy {
    shoot
  } else if scan is energy {
    move
  } else if radar is left {
    turn left
  } else if radar is right {
    turn right
  } else if radar is behind {
    turn right
  } else if scan is wall {
    turn left
    move
  } else {
    shoot
    if scan is enemy {
      shoot
    } else {
      move
    }
  }
}`;

/**
 * Each rival, in the order in which they are unlocked. More can be added. An `id` is part of what
 * browsers store, so don't rename it. A `hint` is about one change, which the tests measure for the
 * bots it's meant for. `rivalPrograms` has the scripts as ASTs. If a script or a
 * target changes, `docs/balance.md` needs new numbers.
 */
export const rivals = [
  {
    id: 'patrol',
    name: 'Patrol',
    description: 'Restless. It walks its rounds along the walls and never stops.',
    hint: 'When radar says it’s ahead, shoot instead of walking or turning. Let it come to you.',
    /** How many of the ten matches the player has to win. */
    target: 7,
    text: patrol,
  },
  {
    id: 'collector',
    name: 'Collector',
    description: 'Greedy. It fetches energy first, then comes for you.',
    hint: 'When radar says it’s on your left, take one step first and then turn left.',
    target: 6,
    text: collector,
  },
  {
    id: 'prowler',
    name: 'Prowler',
    description: 'Patient. It creeps up on you, one shot and one step at a time.',
    hint: 'Whoever steps into view gets shot. Aim for a few turns, take one step, then aim again.',
    target: 6,
    text: prowler,
  },
] as const;

export type Rival = (typeof rivals)[number];
export type RivalId = Rival['id'];

/** The rival with this `id`, which may be anything a link or the browser's storage held. */
export function findRival(id: unknown): Rival | undefined {
  return rivals.find((rival) => rival.id === id);
}
