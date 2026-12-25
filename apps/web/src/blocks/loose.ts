import * as Blockly from 'blockly/core';

/** More than how near blocks can be before Blockly joins them or moves them apart. */
const GAP = 32;

function overlaps(a: Blockly.utils.Rect, b: Blockly.utils.Rect): boolean {
  return (
    a.left < b.right + GAP &&
    a.right > b.left - GAP &&
    a.top < b.bottom + GAP &&
    a.bottom > b.top - GAP
  );
}

/** The part of the workspace's height that the page's list of problems can cover, at most. */
const COVERED = 0.4;
const lists = new WeakMap<Blockly.WorkspaceSvg, Element>();

/** Keeps blocks that come loose from under `side`, where the page then lists them at the bottom. */
export function keepClearOf(side: Element, workspace: Blockly.WorkspaceSvg): void {
  lists.set(workspace, side);
}

/** Where the list of problems can be, in the workspace's own units. */
function coveredBy(workspace: Blockly.WorkspaceSvg): Blockly.utils.Rect[] {
  const box = lists.get(workspace)?.getBoundingClientRect();
  if (!box) return [];
  const { Coordinate, Rect, svgMath } = Blockly.utils;
  const at = (x: number, y: number) =>
    svgMath.screenToWsCoordinates(workspace, new Coordinate(x, y));
  const start = at(box.left, box.bottom - box.height * COVERED);
  const end = at(box.right, box.bottom);
  return [new Rect(start.y, end.y, start.x, end.x)];
}

/** Steps across the visible part of the workspace, so the search takes as long at any zoom. */
const STEPS = 40;

/** The free place nearest to `x`, `y` that shows the whole block, if there is one. */
function visiblePlace(block: Blockly.BlockSvg, others: Blockly.utils.Rect[], x: number, y: number) {
  const { width, height } = block.getHeightWidth();
  const view = block.workspace.getMetricsManager().getViewMetrics(true);
  const edge = GAP / 4;
  const room = {
    x: view.width - width - 2 * edge,
    y: view.height - height - 2 * edge,
  };
  if (room.x < 0 || room.y < 0) return null;
  const nearest = (wanted: number, start: number, size: number) =>
    Math.min(Math.max(wanted, start), start + size);
  const places = [
    { x: nearest(x, view.left + edge, room.x), y: nearest(y, view.top + edge, room.y) },
  ];
  for (let row = 0; row <= STEPS; row += 1) {
    for (let column = 0; column <= STEPS; column += 1) {
      places.push({
        x: view.left + edge + (room.x * column) / STEPS,
        y: view.top + edge + (room.y * row) / STEPS,
      });
    }
  }
  const distance = (place: { x: number; y: number }) => Math.hypot(place.x - x, place.y - y);
  return places
    .toSorted((a, b) => distance(a) - distance(b))
    .find((place) => {
      const { Rect } = Blockly.utils;
      const own = new Rect(place.y, place.y + height, place.x, place.x + width);
      return !others.some((other) => overlaps(own, other));
    });
}

/**
 * Moves blocks that have just come loose from `owner` out from behind it, to where the player can
 * see them. That is beside the script, or as near to there as there's room.
 */
export function showLoose(owner: Blockly.BlockSvg, blocks: Blockly.BlockSvg[]): void {
  const { workspace } = owner;
  // The script takes less room without them.
  owner.render();
  const waiting = new Set(blocks);
  /** The blocks there's no room for. They go in one column, so that few scrolls show them all. */
  const column: Blockly.BlockSvg[] = [];
  for (const block of blocks) {
    waiting.delete(block);
    const others = workspace
      .getTopBlocks(false)
      .filter((other) => other !== block && !waiting.has(other))
      .map((other) => other.getBoundingRectangle());
    const x = owner.getRootBlock().getBoundingRectangle().right + GAP;
    const { y } = block.getRelativeToSurfaceXY();
    const visible =
      visiblePlace(block, [...others, ...coveredBy(workspace)], x, y) ??
      visiblePlace(block, others, x, y);
    const above = column.at(-1)?.getBoundingRectangle();
    const place =
      visible ??
      (above
        ? { x: above.left, y: above.bottom + GAP }
        : { x: Math.max(...others.map(({ right }) => right)) + GAP, y });
    block.moveTo(new Blockly.utils.Coordinate(place.x, place.y));
    if (!visible) column.push(block);
  }
  // Blockly doesn't scroll until the click that did this is over.
  void Blockly.renderManagement.finishQueuedRenders().then(() => {
    const [first] = column.filter((block) => !block.isDeadOrDying());
    if (!first) return;
    // All of the column, or its top if it's longer than the view.
    const bounds = first.getBoundingRectangle();
    for (const block of column) {
      if (block.isDeadOrDying()) continue;
      const { bottom, right } = block.getBoundingRectangle();
      bounds.bottom = Math.max(bounds.bottom, bottom);
      bounds.right = Math.max(bounds.right, right);
    }
    workspace.scrollBoundsIntoView(bounds);
  });
}
