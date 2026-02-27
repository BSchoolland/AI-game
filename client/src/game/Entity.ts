import {
  Direction,
  directionToDelta,
  type EntityId,
  type EntityStats,
  type EntityType,
  type GridPosition,
} from "shared";
import type { Room } from "./Room.js";
import type { TurnContext } from "./TurnContext.js";

export type MoveStyle = "slide" | "blink" | "leap" | "dash";

export interface PathStep {
  pos: GridPosition;
  style: MoveStyle;
}

let nextId = 0;
function generateId(): EntityId {
  return `entity_${nextId++}`;
}

export class Entity {
  readonly id: EntityId;
  readonly entityType: EntityType;
  pos: GridPosition;
  stats: EntityStats;
  color: number;
  speed: number;
  path: PathStep[] = [];

  constructor(
    entityType: EntityType,
    pos: GridPosition,
    stats: EntityStats,
    color: number,
    speed = 1,
  ) {
    this.id = generateId();
    this.entityType = entityType;
    this.pos = { ...pos };
    this.stats = { ...stats };
    this.color = color;
    this.speed = speed;
  }

  tryMove(dir: Direction, room: Room, entities: Entity[], style: MoveStyle = "slide"): boolean {
    const delta = directionToDelta(dir);
    const target = { x: this.pos.x + delta.x, y: this.pos.y + delta.y };

    if (!room.isWalkable(target)) return false;

    // Check collision with other entities
    const blocked = entities.some(
      (e) => e !== this && e.pos.x === target.x && e.pos.y === target.y,
    );
    if (blocked) return false;

    this.pos = target;
    this.path.push({ pos: { ...target }, style });
    return true;
  }

  clearPath(): void {
    this.path = [];
  }

  // === Movement Helpers ===

  /** Check if moving in a direction is valid (walkable + unoccupied). */
  canMove(dir: Direction, ctx: TurnContext): boolean {
    const delta = directionToDelta(dir);
    const target = { x: this.pos.x + delta.x, y: this.pos.y + delta.y };
    if (!ctx.room.isWalkable(target)) return false;
    return !ctx.entities.some(
      (e) => e !== this && e.pos.x === target.x && e.pos.y === target.y,
    );
  }

  /** Move in a direction. Returns true if the move succeeded. */
  move(dir: Direction, ctx: TurnContext, style: MoveStyle = "slide"): boolean {
    return this.tryMove(dir, ctx.room, ctx.entities, style);
  }

  /** Move in a random valid direction. Returns the direction taken, or "wait". */
  moveRandom(ctx: TurnContext, style: MoveStyle = "slide"): Direction | "wait" {
    const dirs = [Direction.Up, Direction.Down, Direction.Left, Direction.Right];
    const shuffled = dirs.sort(() => Math.random() - 0.5);
    for (const dir of shuffled) {
      if (this.canMove(dir, ctx)) {
        this.move(dir, ctx, style);
        return dir;
      }
    }
    return "wait";
  }

  /** Move toward a target position (greedy closest-axis). Returns direction taken, or "wait". */
  moveToward(target: GridPosition, ctx: TurnContext, style: MoveStyle = "slide"): Direction | "wait" {
    const dx = target.x - this.pos.x;
    const dy = target.y - this.pos.y;

    // Build priority list: prefer the axis with greater distance
    const dirs: Direction[] = [];
    if (Math.abs(dx) >= Math.abs(dy)) {
      if (dx > 0) dirs.push(Direction.Right);
      if (dx < 0) dirs.push(Direction.Left);
      if (dy > 0) dirs.push(Direction.Down);
      if (dy < 0) dirs.push(Direction.Up);
    } else {
      if (dy > 0) dirs.push(Direction.Down);
      if (dy < 0) dirs.push(Direction.Up);
      if (dx > 0) dirs.push(Direction.Right);
      if (dx < 0) dirs.push(Direction.Left);
    }

    for (const dir of dirs) {
      if (this.canMove(dir, ctx)) {
        this.move(dir, ctx, style);
        return dir;
      }
    }
    return "wait";
  }

  /** Move away from a target position. Returns direction taken, or "wait". */
  moveAway(target: GridPosition, ctx: TurnContext, style: MoveStyle = "slide"): Direction | "wait" {
    const dx = target.x - this.pos.x;
    const dy = target.y - this.pos.y;

    // Opposite of moveToward: flee along the axis with greater distance
    const dirs: Direction[] = [];
    if (Math.abs(dx) >= Math.abs(dy)) {
      if (dx > 0) dirs.push(Direction.Left);
      if (dx < 0) dirs.push(Direction.Right);
      if (dy > 0) dirs.push(Direction.Up);
      if (dy < 0) dirs.push(Direction.Down);
    } else {
      if (dy > 0) dirs.push(Direction.Up);
      if (dy < 0) dirs.push(Direction.Down);
      if (dx > 0) dirs.push(Direction.Left);
      if (dx < 0) dirs.push(Direction.Right);
    }

    for (const dir of dirs) {
      if (this.canMove(dir, ctx)) {
        this.move(dir, ctx, style);
        return dir;
      }
    }
    return "wait";
  }

  // === Query Helpers ===

  /** Manhattan distance to a position. */
  distanceTo(pos: GridPosition): number {
    return Math.abs(this.pos.x - pos.x) + Math.abs(this.pos.y - pos.y);
  }

  /** True if exactly one tile away (cardinal). */
  isAdjacentTo(pos: GridPosition): boolean {
    return this.distanceTo(pos) === 1;
  }

  /** Find the nearest entity of a given type by Manhattan distance. */
  findNearest(entityType: EntityType, ctx: TurnContext): Entity | null {
    let nearest: Entity | null = null;
    let minDist = Infinity;
    for (const entity of ctx.entities) {
      if (entity === this || entity.entityType !== entityType) continue;
      const dist = this.distanceTo(entity.pos);
      if (dist < minDist) {
        minDist = dist;
        nearest = entity;
      }
    }
    return nearest;
  }

  /** Get info about all cardinal neighbors: direction, walkability, and any occupying entity. */
  getNeighbors(
    ctx: TurnContext,
  ): Array<{ dir: Direction; walkable: boolean; entity?: Entity }> {
    const dirs = [Direction.Up, Direction.Down, Direction.Left, Direction.Right];
    return dirs.map((dir) => {
      const delta = directionToDelta(dir);
      const target = { x: this.pos.x + delta.x, y: this.pos.y + delta.y };
      const walkable = ctx.room.isWalkable(target);
      const entity = ctx.entities.find(
        (e) => e !== this && e.pos.x === target.x && e.pos.y === target.y,
      );
      return { dir, walkable, entity };
    });
  }
}

export class Player extends Entity {
  constructor(pos: GridPosition) {
    super("player", pos, { hp: 10, maxHp: 10, name: "Player" }, 0xe94560);
  }
}

/**
 * Base enemy class. Subclass this and override `decideTurn` to create
 * new enemy types — this is the hook the LLM will use later to generate
 * custom enemies at runtime.
 */
export abstract class Enemy extends Entity {
  constructor(
    pos: GridPosition,
    stats: EntityStats,
    color: number,
    speed = 1,
  ) {
    super("enemy", pos, stats, color, speed);
  }

  /**
   * Called once per turn. Use helper methods (moveRandom, moveToward, etc.)
   * to move — they update position directly. Loop `this.speed` times for
   * multi-step movement.
   */
  abstract decideTurn(ctx: TurnContext): void;
}
