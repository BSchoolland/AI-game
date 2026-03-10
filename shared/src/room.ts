import type { GridPosition } from "./grid.js";

export enum TileType {
  Floor = 0,
  Wall = 1,
  Door = 2,
  Grass = 3,
  Dirt = 4,
  Stone = 5,
}

/** All tile types the player can walk on. */
export function isWalkableTile(tile: TileType): boolean {
  return tile === TileType.Floor
    || tile === TileType.Door
    || tile === TileType.Grass
    || tile === TileType.Dirt
    || tile === TileType.Stone;
}

/** All tile types that count as "floor" for generation purposes. */
export function isFloorLike(tile: TileType): boolean {
  return tile === TileType.Floor
    || tile === TileType.Grass
    || tile === TileType.Dirt
    || tile === TileType.Stone;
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
