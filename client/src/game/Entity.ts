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
import { findPath } from "./pathfinding.js";
import { Inventory, createStartingInventory } from "./Inventory.js";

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

  /** Light emission — 0 = no light. Radius in tiles. */
  lightRadius = 0;
  /** Light color (hex). */
  lightColor = 0xffffff;
  /** Light intensity — 0 = invisible, 1 = full brightness. */
  lightIntensity = 1;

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

  /** Move toward a target position using A* pathfinding. Returns direction taken, or "wait". */
  moveToward(target: GridPosition, ctx: TurnContext, style: MoveStyle = "slide"): Direction | "wait" {
    const dir = findPath(this.pos, target, ctx.room, ctx.entities, 1);
    if (dir && this.move(dir, ctx, style)) {
      return dir;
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
  readonly inventory: Inventory;

  constructor(pos: GridPosition, inventory?: Inventory) {
    const inv = inventory ?? createStartingInventory();
    const computed = inv.getComputedStats();
    super("player", pos, computed, 0xe94560);
    this.inventory = inv;
    // Start at full HP
    this.stats.hp = this.stats.maxHp;
    this.lightRadius = 6;
    this.lightColor = 0xffeedd;
  }

  /** Recompute stats from inventory. Call after equip/unequip. Preserves current HP (clamped to new maxHp). */
  recomputeStats(): void {
    const currentHp = this.stats.hp;
    const computed = this.inventory.getComputedStats();
    this.stats = computed;
    this.stats.hp = Math.min(currentHp, this.stats.maxHp);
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
