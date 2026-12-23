# Balance tournament

## What counts as a problem

The PRD names two risks, one strategy always winning and too many draws, but gives no limits. These were set and committed before any tournament was played, and haven't moved since. The only results known at the time were the ones for the three built-in bots in issue #14, where 28% of matches between different bots were draws.

- **Points.** A win is 1 point and a draw is half a point, as in ranked play. A bot's *share* is the points it won out of those it played for.
- **Clearly.** A share is clearly above 50% if it is above by more than the margin of error.
- **One bot dominates** if no other bot's share against it is clearly above 50%, and its average share against the others is at least 65%. So it has no counter, and it also wins a lot.
- **Draws are too common** if more than 25% of the matches between different bots are draws. A bot against itself is counted separately.
