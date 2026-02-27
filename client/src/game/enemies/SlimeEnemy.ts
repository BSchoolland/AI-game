import { Direction, directionToDelta, type GridPosition } from "shared";
import { Enemy, type Entity } from "../Entity.js";
import type { Room } from "../Room.js";

export class SlimeEnemy extends Enemy {
  constructor(pos: GridPosition) {
    super(pos, { hp: 3, maxHp: 3, name: "Slime" }, 0x44bd32);
  }

  decideTurn(room: Room, entities: Entity[]): Direction | "wait" {
    const dirs = [Direction.Up, Direction.Down, Direction.Left, Direction.Right];
    // Shuffle and try each direction; wait if all blocked
    const shuffled = dirs.sort(() => Math.random() - 0.5);
    for (const dir of shuffled) {
      const delta = directionToDelta(dir);
      const target = { x: this.pos.x + delta.x, y: this.pos.y + delta.y };
      if (
        room.isWalkable(target) &&
        !entities.some(
          (e) => e !== this && e.pos.x === target.x && e.pos.y === target.y,
        )
      ) {
        return dir;
      }
    }
    return "wait";
  }
}
