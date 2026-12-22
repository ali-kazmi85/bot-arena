import styles from './ArenaPicture.module.css';

/*
 * A still picture of a fight, drawn from docs/design/01-home.png. It isn't a viewer: nothing here
 * comes from a match. One cell is 80 wide and 50 high, and the arena is 12 by 12 cells.
 */
type Cell = readonly [x: number, y: number];

const walls: readonly Cell[] = [
  [6, 1],
  [8, 2],
  [9, 2],
  [6, 3],
  [4, 4],
  [1, 5],
  [4, 5],
  [7, 6],
  [10, 6],
  [7, 7],
  [5, 8],
  [2, 9],
  [3, 9],
  [5, 10],
];
const energy: readonly Cell[] = [
  [4, 1],
  [1, 8],
  [10, 3],
];
const nearestEnergy: Cell = [7, 10];
const you: Cell = [6, 9];
const opponent: Cell = [10, 9];
const shotCells: readonly Cell[] = [
  [7, 9],
  [8, 9],
  [9, 9],
];

/** The screen position of a point on the floor. */
function project(x: number, y: number) {
  return { left: 480 + (x - y) * 40, top: (x + y) * 25 };
}
const middle = ([x, y]: Cell) => project(x + 0.5, y + 0.5);

/** A cell-shaped diamond, `width` across. */
function diamond(left: number, top: number, width: number) {
  const x = width / 2;
  const y = x * 0.625;
  return `M${left} ${top - y}l${x} ${y}l${-x} ${y}l${-x} ${-y}z`;
}

function Block({ cell, width, height }: { cell: Cell; width: number; height: number }) {
  const { left, top } = middle(cell);
  const x = width / 2;
  const y = x * 0.625;
  return (
    <>
      <path className={styles.left} d={`M${left - x} ${top}v${-height}l${x} ${y}v${height}z`} />
      <path className={styles.right} d={`M${left + x} ${top}v${-height}l${-x} ${y}v${height}z`} />
      <path className={styles.top} d={diamond(left, top - height, width)} />
    </>
  );
}

function Wall({ cell }: { cell: Cell }) {
  return (
    <g className={styles.wall}>
      <Block cell={cell} width={76} height={30} />
    </g>
  );
}

function Energy({ cell }: { cell: Cell }) {
  const { left, top } = middle(cell);
  return (
    <g className={styles.energy}>
      <path className={styles.shadow} d={diamond(left, top, 48)} />
      <path className={styles.gem} d={`M${left} ${top - 37.5}l17.5 17.5l-17.5 17.5l-17.5-17.5z`} />
    </g>
  );
}

function You() {
  const { left, top } = middle(you);
  return (
    <g className={styles.you}>
      <path className={styles.ring} d={diamond(left, top, 73)} />
      <path className={styles.left} d={`M${left} ${top - 57}l-31 57l31 19z`} />
      <path className={styles.right} d={`M${left} ${top - 57}l31 57l-31 19z`} />
    </g>
  );
}

function Shot() {
  const { left, top } = middle(you);
  return (
    <g className={styles.shot}>
      <path className={styles.beam} d={`M${left + 14} ${top - 18}l122 76.25`} />
      <path className={styles.core} d={`M${left + 14} ${top - 18}l122 76.25`} />
      <path className={styles.sparks} d="M483 420.5l16 30.5M508 413l-2 36M467.5 468.5l27-3.5" />
    </g>
  );
}

function Opponent() {
  const { left, top } = middle(opponent);
  return (
    <g className={styles.opponent}>
      <path className={styles.ring} d={diamond(left, top, 73)} />
      <Block cell={opponent} width={55} height={38} />
    </g>
  );
}

function Floor() {
  const lines = Array.from({ length: 11 }, (_, index) => index + 1).map((n) => {
    const [a, b, c, d] = [project(n, 0), project(n, 12), project(0, n), project(12, n)];
    return `M${a.left} ${a.top}L${b.left} ${b.top}M${c.left} ${c.top}L${d.left} ${d.top}`;
  });
  return (
    <>
      <path className={styles.sideLeft} d="M0 300v20l480 300v-20z" />
      <path className={styles.sideRight} d="M960 300v20l-480 300v-20z" />
      <path className={styles.floor} d={diamond(480, 300, 960)} />
      <path className={styles.grid} d={lines.join('')} />
    </>
  );
}

/** Drawn from the far corner to the near one, so that nearer pieces cover those behind them. */
const scenery = [
  ...walls.map((cell) => ({ Piece: Wall, cell })),
  ...energy.map((cell) => ({ Piece: Energy, cell })),
].sort((a, b) => a.cell[0] + a.cell[1] - (b.cell[0] + b.cell[1]));

export function ArenaPicture() {
  return (
    <svg
      className={styles.arena}
      viewBox="-1.5 -87.5 963 709.5"
      role="img"
      aria-label="Two bots in a walled arena. The yellow triangle shoots the pink block."
    >
      <Floor />
      {shotCells.map((cell) => {
        const { left, top } = middle(cell);
        return <path className={styles.lit} key={cell.join()} d={diamond(left, top, 72)} />;
      })}
      {scenery.map(({ Piece, cell }) => (
        <Piece key={cell.join()} cell={cell} />
      ))}
      <You />
      <Shot />
      <Opponent />
      <Energy cell={nearestEnergy} />
    </svg>
  );
}
