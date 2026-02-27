import type { GridPosition } from "./grid.js";

export enum TileType {
  Floor = 0,
  Wall = 1,
}

export interface RoomData {
  width: number;
  height: number;
  tiles: TileType[][];
  spawns: GridPosition[];
}
