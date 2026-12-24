/** What a display name is for and can have, below the field for it. */
export const NameRules = ({ id }: { id: string }) => (
  <p id={id}>
    Other players see it on the leaderboard and in your ranked matches. 3 to 20 letters (A to Z),
    digits, _ or -.
  </p>
);
