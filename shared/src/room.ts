import type { GridPosition } from "./grid.js";

export enum TileType {
  Floor = 0,
  Wall = 1,
}

export interface LanternData {
  pos: GridPosition;
  radius: number; // light radius in tiles
  color: number;  // hex color
  lit: boolean;
}

export interface RoomData {
  width: number;
  height: number;
  tiles: TileType[][];
  spawns: GridPosition[];
  lanterns: LanternData[];
}
