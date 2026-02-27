import type { GridPosition } from "./grid.js";

export enum TileType {
  Floor = 0,
  Wall = 1,
  Door = 2,
}

export interface LanternData {
  pos: GridPosition;
  radius: number; // light radius in tiles
  color: number;  // hex color
  lit: boolean;
}

/** A pure light source with no visual sprite. */
export interface LightSource {
  pos: GridPosition;
  radius: number;
  color: number;
  intensity?: number; // 0–1, defaults to 1
}

export interface RoomData {
  width: number;
  height: number;
  tiles: TileType[][];
  spawns: GridPosition[];
  lanterns: LanternData[];
  lights: LightSource[];
}
