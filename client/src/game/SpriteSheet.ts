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
let doorTexture: Texture | null = null;

/** Create a solid brown 16x16 door texture via canvas. */
function createDoorTexture(): Texture {
  if (doorTexture) return doorTexture;
  const canvas = document.createElement("canvas");
  canvas.width = 16;
  canvas.height = 16;
  const ctx = canvas.getContext("2d")!;
  // Dark wood brown base
  ctx.fillStyle = "#5C3A1E";
  ctx.fillRect(0, 0, 16, 16);
  // Slightly lighter plank lines
  ctx.fillStyle = "#7A4E2D";
  ctx.fillRect(2, 1, 12, 6);
  ctx.fillRect(2, 9, 12, 6);
  // Door handle
  ctx.fillStyle = "#C8A84E";
  ctx.fillRect(10, 7, 2, 2);
  doorTexture = Texture.from({ resource: canvas, antialias: false });
  doorTexture.source.scaleMode = "nearest";
  return doorTexture;
}

export async function loadSpriteSheet(): Promise<void> {
  baseTexture = await Assets.load<Texture>("/sprites/walls_floor.png");
  // Disable smoothing for crisp pixel art
  baseTexture.source.scaleMode = "nearest";
}

export function getTileTexture(tileType: TileType, x: number, y: number): Texture {
  if (!baseTexture) throw new Error("SpriteSheet not loaded — call loadSpriteSheet() first");

  if (tileType === TileType.Door) return createDoorTexture();

  const frames = tileType === TileType.Wall ? WALL_FRAMES : FLOOR_FRAMES;
  // Deterministic hash with good distribution across variants
  let h = (Math.imul(x, 374761393) + Math.imul(y, 668265263)) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0;
  h = (h ^ (h >>> 16)) >>> 0;
  const idx = h % frames.length;
  const rect = frames[idx];

  return new Texture({ source: baseTexture.source, frame: rect });
}
