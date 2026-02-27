import {
  Direction,
  directionToDelta,
  type EntityId,
  type EntityStats,
  type EntityType,
  type GridPosition,
} from "shared";
import type { Room } from "./Room.js";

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

  constructor(
    entityType: EntityType,
    pos: GridPosition,
    stats: EntityStats,
    color: number,
  ) {
    this.id = generateId();
    this.entityType = entityType;
    this.pos = { ...pos };
    this.stats = { ...stats };
    this.color = color;
  }

  tryMove(dir: Direction, room: Room, entities: Entity[]): boolean {
    const delta = directionToDelta(dir);
    const target = { x: this.pos.x + delta.x, y: this.pos.y + delta.y };

    if (!room.isWalkable(target)) return false;

    // Check collision with other entities
    const blocked = entities.some(
      (e) => e !== this && e.pos.x === target.x && e.pos.y === target.y,
    );
    if (blocked) return false;

    this.pos = target;
    return true;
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
  constructor(pos: GridPosition, stats: EntityStats, color: number) {
    super("enemy", pos, stats, color);
  }

  /**
   * Called once per turn. Return the direction to move, or "wait" to stay put.
   * Subclasses define all enemy behavior here.
   */
  abstract decideTurn(room: Room, entities: Entity[]): Direction | "wait";
}

