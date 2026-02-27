import type { CombatSystem } from "./CombatSystem.js";
import type { Entity } from "./Entity.js";
import type { Room } from "./Room.js";

export interface TurnContext {
  room: Room;
  entities: Entity[];
  combat: CombatSystem;
}
