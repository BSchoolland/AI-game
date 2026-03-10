// Barrel file — re-exports everything so consumers just import from "shared"
export { Direction, directionToDelta, type GridPosition } from "./grid.js";
export { type EntityId, type EntityStats, type EntityType } from "./entity.js";
export { TileType, isWalkableTile, isFloorLike, type LanternData, type LightSource, type RoomData } from "./room.js";
