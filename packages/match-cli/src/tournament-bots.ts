import { builtInBots } from '@bot-arena/script';

export interface TournamentBot {
  name: string;
  strategy: string;
  text: string;
}

/** Bots written for the tournament only. Players never see them. */
const extraBots: TournamentBot[] = [
  {
    name: 'Guard',
    strategy: 'A better Sentry: keeps facing the enemy’s side by radar, and never moves.',
    text: `loop {
  if scan is enemy {
    shoot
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
    name: 'Lookout',
    strategy: 'Uses cover: goes to a corner, then watches the only two open sides in turn.',
    text: `loop 30 {
  if scan is enemy {
    shoot
  } else if scan is wall {
    turn left
    if scan is wall {
      turn left
      loop {
        loop 4 {
          if scan is enemy {
            shoot
          }
        }
        turn left
        loop 4 {
          if scan is enemy {
            shoot
          }
        }
        turn right
      }
    } else {
      loop 2 {
        turn right
        if scan is enemy {
          shoot
        }
      }
    }
  } else {
    move
  }
}
loop {
  if scan is enemy {
    shoot
  } else {
    turn left
  }
}`,
  },
  {
    name: 'Sniper',
    strategy: 'Waits six turns facing the enemy, then takes one step to a new spot.',
    text: `loop {
  loop 6 {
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
  {
    name: 'Ambusher',
    strategy:
      'Made to beat Sniper: waits as long, but turns aside after each step to break its timing.',
    text: `loop {
  loop 6 {
    if scan is enemy {
      shoot
    } else if radar is left {
      turn left
    } else if radar is right {
      turn right
    } else if radar is behind {
      turn right
      turn right
    } else {
      shoot
    }
  }
  if scan is enemy {
    shoot
  } else if scan is wall {
    turn right
  } else {
    move
    turn left
  }
}`,
  },
  {
    name: 'Patrol',
    strategy: 'Follows walls on its right, and looks around after each step.',
    text: `loop {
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
}`,
  },
  {
    name: 'Collector',
    strategy: 'Looks for energy on every side and fetches it, then closes in a little.',
    text: `loop {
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
}`,
  },
  {
    name: 'Flanker',
    strategy: 'Walks past the enemy, turns in when level with it, and waits there to fire.',
    text: `loop {
  if scan is enemy {
    shoot
  } else if scan is wall {
    turn left
    if scan is wall {
      turn right
      turn right
    }
    move
  } else if radar is ahead {
    loop 2 {
      if scan is enemy {
        shoot
      } else {
        move
      }
    }
  } else if radar is left {
    turn left
    loop 3 {
      if scan is enemy {
        shoot
      }
    }
  } else if radar is right {
    turn right
    loop 3 {
      if scan is enemy {
        shoot
      }
    }
  } else {
    turn left
  }
}`,
  },
  {
    name: 'Hoarder',
    strategy:
      'Made for energy as the tie-break: looks for energy on every side at first, then guards.',
    text: `loop 4 {
  loop 4 {
    if scan is enemy {
      shoot
    } else if scan is energy {
      loop 5 {
        if scan is enemy {
          shoot
        } else if scan is energy {
          move
        }
      }
    } else {
      turn right
    }
  }
  if scan is wall {
    turn right
  }
  loop 2 {
    if scan is enemy {
      shoot
    } else if scan is wall {
      turn left
    } else {
      move
    }
  }
}
loop {
  if scan is enemy {
    shoot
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
    name: 'Magpie',
    strategy: 'Made for the same: guards, but looks for energy every few turns and takes a step.',
    text: `loop {
  loop 4 {
    if scan is enemy {
      shoot
    } else if scan is energy {
      loop 5 {
        if scan is enemy {
          shoot
        } else if scan is energy {
          move
        }
      }
    } else {
      turn left
    }
  }
  loop 14 {
    if scan is enemy {
      shoot
    } else if radar is left {
      turn left
    } else if radar is right {
      turn right
    } else if radar is behind {
      turn right
    } else {
      shoot
    }
  }
  if scan is enemy {
    shoot
  } else if scan is wall {
    turn right
  } else {
    move
  }
}`,
  },
  {
    name: 'Dodger',
    strategy:
      'Made to beat Hoarder: never stops looking for energy, and turns away from the enemy.',
    text: `loop {
  if scan is enemy {
    shoot
  } else if scan is energy {
    move
  } else if radar is ahead {
    turn left
  } else if scan is wall {
    turn left
  } else {
    move
    turn left
    if scan is enemy {
      shoot
    } else if scan is energy {
      move
    } else {
      turn right
    }
  }
}`,
  },
];

/** Every bot in the balance tournament. Changing one means playing docs/balance.md again. */
export const tournamentBots: readonly TournamentBot[] = [
  ...builtInBots.map(({ name, description, text }) => ({ name, strategy: description, text })),
  ...extraBots,
];
