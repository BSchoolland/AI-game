import { Direction, directionToDelta, type GridPosition } from "shared";
import type { Room } from "./Room.js";
import type { Entity } from "./Entity.js";

/**
 * BFS flood-fill from `from`, up to `maxSteps` moves, respecting walls and entity collision.
 * Returns all reachable positions (including `from`).
 */
export function getReachableTiles(
  from: GridPosition,
  maxSteps: number,
  room: Room,
  entities: Entity[],
  mover?: Entity,
): GridPosition[] {
  const occupied = new Set<string>();
  const allyOccupied = new Set<string>();
  for (const e of entities) {
    if (e.pos.x === from.x && e.pos.y === from.y) continue;
    if (mover && e.entityType === mover.entityType) {
      allyOccupied.add(`${e.pos.x},${e.pos.y}`);
    } else {
      occupied.add(`${e.pos.x},${e.pos.y}`);
    }
  }

  const visited = new Map<string, number>(); // key -> distance
  const queue: Array<{ pos: GridPosition; dist: number }> = [];
  const startKey = `${from.x},${from.y}`;
  visited.set(startKey, 0);
  queue.push({ pos: { ...from }, dist: 0 });

  const result: GridPosition[] = [{ ...from }];

  while (queue.length > 0) {
    const { pos, dist } = queue.shift()!;
    if (dist >= maxSteps) continue;

    for (const dir of [Direction.Up, Direction.Down, Direction.Left, Direction.Right]) {
      const delta = directionToDelta(dir);
      const nx = pos.x + delta.x;
      const ny = pos.y + delta.y;
      const key = `${nx},${ny}`;

      if (visited.has(key)) continue;
      if (!room.isWalkable({ x: nx, y: ny })) continue;
      if (occupied.has(key)) continue;

      visited.set(key, dist + 1);
      // Can path through allies but not stop on them
      if (!allyOccupied.has(key)) {
        result.push({ x: nx, y: ny });
      }
      queue.push({ pos: { x: nx, y: ny }, dist: dist + 1 });
    }
  }

  return result;
}

interface Node {
  x: number;
  y: number;
  g: number;
  f: number;
  parent: Node | null;
  dir: Direction | null; // direction taken to reach this node
}

const DIRS = [Direction.Up, Direction.Down, Direction.Left, Direction.Right];

/**
 * A* pathfinding on the room grid. Returns the direction of the first step
 * toward `to`, or null if no path exists. Walls and occupied tiles are
 * treated as impassable (except `to` itself, so we can path toward an
 * occupied target like the player).
 *
 * If `moverSpeed` is provided, entities farther than that manhattan distance
 * from `from` are ignored for blocking — they're too far away to matter
 * this turn.
 */
export function findPath(
  from: GridPosition,
  to: GridPosition,
  room: Room,
  entities: Entity[],
  moverSpeed?: number,
  mover?: Entity,
): Direction | null {
  if (from.x === to.x && from.y === to.y) return null;

  // Build sets of occupied positions (excluding `from` and `to`)
  // "blocked" = hard impassable (nearby entities), "soft" = prefer to avoid (far entities)
  // Allies are passable
  const blocked = new Set<string>();
  const soft = new Set<string>();
  for (const e of entities) {
    if ((e.pos.x === from.x && e.pos.y === from.y) ||
        (e.pos.x === to.x && e.pos.y === to.y)) continue;
    if (mover && e.entityType === mover.entityType) continue;
    const dist = Math.abs(e.pos.x - from.x) + Math.abs(e.pos.y - from.y);
    if (moverSpeed !== undefined && dist > moverSpeed) {
      soft.add(`${e.pos.x},${e.pos.y}`);
    } else {
      blocked.add(`${e.pos.x},${e.pos.y}`);
    }
  }

  const SOFT_COST = 3; // small penalty to prefer paths without entities
  const manhattan = (a: GridPosition, b: GridPosition) =>
    Math.abs(a.x - b.x) + Math.abs(a.y - b.y);

  const start: Node = { x: from.x, y: from.y, g: 0, f: manhattan(from, to), parent: null, dir: null };

  const open: Node[] = [start];
  const closed = new Set<string>();

  while (open.length > 0) {
    // Find node with lowest f
    let bestIdx = 0;
    for (let i = 1; i < open.length; i++) {
      if (open[i].f < open[bestIdx].f) bestIdx = i;
    }
    const current = open[bestIdx];
    open.splice(bestIdx, 1);

    if (current.x === to.x && current.y === to.y) {
      // Trace back to the first step
      let node = current;
      while (node.parent && node.parent.parent) {
        node = node.parent;
      }
      return node.dir;
    }

    const key = `${current.x},${current.y}`;
    if (closed.has(key)) continue;
    closed.add(key);

    for (const dir of DIRS) {
      const delta = directionToDelta(dir);
      const nx = current.x + delta.x;
      const ny = current.y + delta.y;
      const nKey = `${nx},${ny}`;

      if (closed.has(nKey)) continue;
      if (!room.isWalkable({ x: nx, y: ny })) continue;

      // Allow moving onto the target even if blocked
      const isTarget = nx === to.x && ny === to.y;
      if (!isTarget && blocked.has(nKey)) continue;

      const g = current.g + 1 + (soft.has(nKey) ? SOFT_COST : 0);
      const f = g + manhattan({ x: nx, y: ny }, to);
      const neighbor: Node = { x: nx, y: ny, g, f, parent: current, dir };

      open.push(neighbor);
    }
  }

  return null; // no path
}

/**
 * A* pathfinding that returns the full path as a list of positions
 * (including `from`). Returns null if no path exists.
 * Entities at `from` and `to` are excluded from blocking.
 */
export function findFullPath(
  from: GridPosition,
  to: GridPosition,
  room: Room,
  entities: Entity[],
  moverSpeed?: number,
  mover?: Entity,
): GridPosition[] | null {
  if (from.x === to.x && from.y === to.y) return [{ ...from }];

  const blocked = new Set<string>();
  const soft = new Set<string>();
  for (const e of entities) {
    if ((e.pos.x === from.x && e.pos.y === from.y) ||
        (e.pos.x === to.x && e.pos.y === to.y)) continue;
    if (mover && e.entityType === mover.entityType) continue;
    const dist = Math.abs(e.pos.x - from.x) + Math.abs(e.pos.y - from.y);
    if (moverSpeed !== undefined && dist > moverSpeed) {
      soft.add(`${e.pos.x},${e.pos.y}`);
    } else {
      blocked.add(`${e.pos.x},${e.pos.y}`);
    }
  }

  const SOFT_COST = 3;
  const manhattan = (a: GridPosition, b: GridPosition) =>
    Math.abs(a.x - b.x) + Math.abs(a.y - b.y);

  const start: Node = { x: from.x, y: from.y, g: 0, f: manhattan(from, to), parent: null, dir: null };

  const open: Node[] = [start];
  const closed = new Set<string>();

  while (open.length > 0) {
    let bestIdx = 0;
    for (let i = 1; i < open.length; i++) {
      if (open[i].f < open[bestIdx].f) bestIdx = i;
    }
    const current = open[bestIdx];
    open.splice(bestIdx, 1);

    if (current.x === to.x && current.y === to.y) {
      // Trace back the full path
      const result: GridPosition[] = [];
      let node: Node | null = current;
      while (node) {
        result.push({ x: node.x, y: node.y });
        node = node.parent;
      }
      result.reverse();
      return result;
    }

    const key = `${current.x},${current.y}`;
    if (closed.has(key)) continue;
    closed.add(key);

    for (const dir of DIRS) {
      const delta = directionToDelta(dir);
      const nx = current.x + delta.x;
      const ny = current.y + delta.y;
      const nKey = `${nx},${ny}`;

      if (closed.has(nKey)) continue;
      if (!room.isWalkable({ x: nx, y: ny })) continue;

      const isTarget = nx === to.x && ny === to.y;
      if (!isTarget && blocked.has(nKey)) continue;

      const g = current.g + 1 + (soft.has(nKey) ? SOFT_COST : 0);
      const f = g + manhattan({ x: nx, y: ny }, to);
      const neighbor: Node = { x: nx, y: ny, g, f, parent: current, dir };

      open.push(neighbor);
    }
  }

  return null;
}
