import { Assets, Rectangle, Texture } from "pixi.js";
import { TileType } from "shared";

const SPRITE_SIZE = 16;
const COLS = 17;

/** Pixel coordinates for a 16x16 tile in the walls_floor.png spritesheet. */
function frame(col: number, row: number): Rectangle {
  return new Rectangle(col * SPRITE_SIZE, row * SPRITE_SIZE, SPRITE_SIZE, SPRITE_SIZE);
}

/** Wall tile variants (cobblestone patterns). */
const WALL_FRAMES = [
  frame(10, 2), // 4-stone cobblestone
];

/** Floor tile variants. */
const FLOOR_FRAMES = [
  frame(9, 13),  // brick pattern A
  frame(10, 13), // brick pattern B
  frame(9, 14),  // brick pattern C
  frame(10, 14), // brick pattern D
];

let baseTexture: Texture | null = null;

export async function loadSpriteSheet(): Promise<void> {
  baseTexture = await Assets.load<Texture>("/sprites/walls_floor.png");
  // Disable smoothing for crisp pixel art
  baseTexture.source.scaleMode = "nearest";
}

export function getTileTexture(tileType: TileType, x: number, y: number): Texture {
  if (!baseTexture) throw new Error("SpriteSheet not loaded — call loadSpriteSheet() first");

  const frames = tileType === TileType.Wall ? WALL_FRAMES : FLOOR_FRAMES;
  // Deterministic hash with good distribution across variants
  let h = (Math.imul(x, 374761393) + Math.imul(y, 668265263)) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0;
  h = (h ^ (h >>> 16)) >>> 0;
  const idx = h % frames.length;
  const rect = frames[idx];

  return new Texture({ source: baseTexture.source, frame: rect });
}
