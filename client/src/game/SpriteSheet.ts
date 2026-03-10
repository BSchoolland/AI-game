import { Assets, Rectangle, Texture } from "pixi.js";
import { TileType } from "shared";

const SPRITE_SIZE = 16;

/** Pixel coordinates for a 16x16 tile in the walls_floor.png spritesheet. */
function frame(col: number, row: number): Rectangle {
  return new Rectangle(col * SPRITE_SIZE, row * SPRITE_SIZE, SPRITE_SIZE, SPRITE_SIZE);
}

/** Floor tile variants (from spritesheet — lighter brick patterns). */
const FLOOR_FRAMES = [
  frame(9, 13),  // brick pattern A
  frame(10, 13), // brick pattern B
  frame(9, 14),  // brick pattern C
  frame(10, 14), // brick pattern D
];

let baseTexture: Texture | null = null;
let doorTexture: Texture | null = null;

// Caches for canvas-drawn tile textures (4 variants each)
const wallTextures: Texture[] = [];
const grassTextures: Texture[] = [];
const dirtTextures: Texture[] = [];
const stoneTextures: Texture[] = [];

/** Deterministic spatial hash for picking variants. */
function tileHash(x: number, y: number): number {
  let h = (Math.imul(x, 374761393) + Math.imul(y, 668265263)) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0;
  h = (h ^ (h >>> 16)) >>> 0;
  return h;
}

/** Create a solid brown 16x16 door texture via canvas. */
function createDoorTexture(): Texture {
  if (doorTexture) return doorTexture;
  const canvas = document.createElement("canvas");
  canvas.width = 16;
  canvas.height = 16;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#5C3A1E";
  ctx.fillRect(0, 0, 16, 16);
  ctx.fillStyle = "#7A4E2D";
  ctx.fillRect(2, 1, 12, 6);
  ctx.fillRect(2, 9, 12, 6);
  ctx.fillStyle = "#C8A84E";
  ctx.fillRect(10, 7, 2, 2);
  doorTexture = Texture.from({ resource: canvas, antialias: false });
  doorTexture.source.scaleMode = "nearest";
  return doorTexture;
}

/** Simple seeded RNG for texture generation (so variants are deterministic). */
function seededRng(seed: number): () => number {
  let s = seed | 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Create 4 wall tile variants — mossy cave rock with green patches. */
function initWallTextures(): void {
  if (wallTextures.length > 0) return;

  for (let v = 0; v < 4; v++) {
    const canvas = document.createElement("canvas");
    canvas.width = 16;
    canvas.height = 16;
    const ctx = canvas.getContext("2d")!;
    const rng = seededRng(v * 4423 + 53);

    // Dark rocky base — slightly darker
    ctx.fillStyle = "#2E2E28";
    ctx.fillRect(0, 0, 16, 16);

    // Rough rock patches — shifted down a notch
    const rockShades = ["#4E4C3E", "#565244", "#5E5A4C", "#484638", "#4C483C"];
    for (let i = 0; i < 8; i++) {
      ctx.fillStyle = rockShades[Math.floor(rng() * rockShades.length)];
      const px = Math.floor(rng() * 11);
      const py = Math.floor(rng() * 11);
      ctx.fillRect(px, py, 3 + Math.floor(rng() * 5), 2 + Math.floor(rng() * 4));
    }

    // Rock highlights — toned down
    ctx.fillStyle = "#6A685A";
    for (let i = 0; i < 4; i++) {
      const px = Math.floor(rng() * 14);
      const py = Math.floor(rng() * 14);
      ctx.fillRect(px, py, 1 + Math.floor(rng() * 2), 1);
    }

    // Moss patches — slightly darker greens
    const mossColors = ["#3E522E", "#354828", "#485C3A"];
    for (let i = 0; i < 4; i++) {
      ctx.fillStyle = mossColors[Math.floor(rng() * mossColors.length)];
      const px = Math.floor(rng() * 13);
      const py = Math.floor(rng() * 13);
      ctx.fillRect(px, py, 1 + Math.floor(rng() * 3), 1 + Math.floor(rng() * 2));
    }

    // Dark crack lines
    ctx.fillStyle = "#242420";
    for (let c = 0; c < 2; c++) {
      const cy = 3 + Math.floor(rng() * 10);
      ctx.fillRect(Math.floor(rng() * 4), cy, 6 + Math.floor(rng() * 6), 1);
    }

    const tex = Texture.from({ resource: canvas, antialias: false });
    tex.source.scaleMode = "nearest";
    wallTextures.push(tex);
  }
}

/** Create 4 grass tile variants — earthy green with scattered tufts. */
function initGrassTextures(): void {
  if (grassTextures.length > 0) return;
  const baseColors = ["#3B5F2A", "#3A5C29", "#3D6130", "#35562A"];
  const tuftColors = ["#4A7A35", "#5A8A42", "#4E7E38", "#6B9950"];
  for (let v = 0; v < 4; v++) {
    const canvas = document.createElement("canvas");
    canvas.width = 16;
    canvas.height = 16;
    const ctx = canvas.getContext("2d")!;
    const rng = seededRng(v * 1337 + 42);
    // Base fill
    ctx.fillStyle = baseColors[v];
    ctx.fillRect(0, 0, 16, 16);
    // Darker patches for depth
    ctx.fillStyle = "#2E4D22";
    for (let i = 0; i < 3; i++) {
      const px = Math.floor(rng() * 14);
      const py = Math.floor(rng() * 14);
      ctx.fillRect(px, py, 2 + Math.floor(rng() * 2), 2);
    }
    // Grass tufts — small lighter marks
    ctx.fillStyle = tuftColors[v];
    for (let i = 0; i < 6; i++) {
      const px = Math.floor(rng() * 15);
      const py = Math.floor(rng() * 15);
      ctx.fillRect(px, py, 1, 1 + Math.floor(rng() * 2));
    }
    // Occasional bright highlight
    ctx.fillStyle = "#7DB85A";
    for (let i = 0; i < 2; i++) {
      const px = Math.floor(rng() * 14);
      const py = Math.floor(rng() * 14);
      ctx.fillRect(px, py, 1, 1);
    }
    const tex = Texture.from({ resource: canvas, antialias: false });
    tex.source.scaleMode = "nearest";
    grassTextures.push(tex);
  }
}

/** Create 4 dirt tile variants — brown earth with pebbles and texture. */
function initDirtTextures(): void {
  if (dirtTextures.length > 0) return;
  const baseColors = ["#6B4C33", "#5E4329", "#72513A", "#634530"];
  for (let v = 0; v < 4; v++) {
    const canvas = document.createElement("canvas");
    canvas.width = 16;
    canvas.height = 16;
    const ctx = canvas.getContext("2d")!;
    const rng = seededRng(v * 2749 + 99);
    // Base fill
    ctx.fillStyle = baseColors[v];
    ctx.fillRect(0, 0, 16, 16);
    // Darker cracks/texture
    ctx.fillStyle = "#4A3520";
    for (let i = 0; i < 5; i++) {
      const px = Math.floor(rng() * 14);
      const py = Math.floor(rng() * 14);
      const w = 1 + Math.floor(rng() * 3);
      ctx.fillRect(px, py, w, 1);
    }
    // Small pebbles — lighter spots
    ctx.fillStyle = "#8B6E55";
    for (let i = 0; i < 4; i++) {
      const px = Math.floor(rng() * 14);
      const py = Math.floor(rng() * 14);
      ctx.fillRect(px, py, 2, 1 + Math.floor(rng() * 2));
    }
    // Occasional very dark speck
    ctx.fillStyle = "#3A2815";
    for (let i = 0; i < 3; i++) {
      const px = Math.floor(rng() * 15);
      const py = Math.floor(rng() * 15);
      ctx.fillRect(px, py, 1, 1);
    }
    const tex = Texture.from({ resource: canvas, antialias: false });
    tex.source.scaleMode = "nearest";
    dirtTextures.push(tex);
  }
}

/** Create 4 stone tile variants — grey rock with cracks and highlights. */
function initStoneTextures(): void {
  if (stoneTextures.length > 0) return;
  const baseColors = ["#5A5A60", "#525258", "#606068", "#4E4E55"];
  for (let v = 0; v < 4; v++) {
    const canvas = document.createElement("canvas");
    canvas.width = 16;
    canvas.height = 16;
    const ctx = canvas.getContext("2d")!;
    const rng = seededRng(v * 4217 + 7);
    // Base fill
    ctx.fillStyle = baseColors[v];
    ctx.fillRect(0, 0, 16, 16);
    // Stone slab lines — horizontal and vertical cracks
    ctx.fillStyle = "#40404A";
    // Horizontal crack
    const hy = 5 + Math.floor(rng() * 6);
    ctx.fillRect(0, hy, 16, 1);
    // Vertical crack
    const vx = 5 + Math.floor(rng() * 6);
    ctx.fillRect(vx, 0, 1, 16);
    // Lighter stone highlights
    ctx.fillStyle = "#7A7A82";
    for (let i = 0; i < 4; i++) {
      const px = Math.floor(rng() * 13);
      const py = Math.floor(rng() * 13);
      ctx.fillRect(px, py, 2 + Math.floor(rng() * 2), 1 + Math.floor(rng() * 2));
    }
    // Dark mineral specks
    ctx.fillStyle = "#353540";
    for (let i = 0; i < 3; i++) {
      const px = Math.floor(rng() * 15);
      const py = Math.floor(rng() * 15);
      ctx.fillRect(px, py, 1, 1);
    }
    const tex = Texture.from({ resource: canvas, antialias: false });
    tex.source.scaleMode = "nearest";
    stoneTextures.push(tex);
  }
}

export async function loadSpriteSheet(): Promise<void> {
  baseTexture = await Assets.load<Texture>("/sprites/walls_floor.png");
  baseTexture.source.scaleMode = "nearest";
  // Pre-build canvas textures for all terrain types
  initWallTextures();
  initGrassTextures();
  initDirtTextures();
  initStoneTextures();
}

export function getTileTexture(tileType: TileType, x: number, y: number): Texture {
  if (!baseTexture) throw new Error("SpriteSheet not loaded — call loadSpriteSheet() first");

  if (tileType === TileType.Door) return createDoorTexture();

  const h = tileHash(x, y);

  if (tileType === TileType.Wall)  return wallTextures[h % wallTextures.length];
  if (tileType === TileType.Grass) return grassTextures[h % grassTextures.length];
  if (tileType === TileType.Dirt)  return dirtTextures[h % dirtTextures.length];
  if (tileType === TileType.Stone) return stoneTextures[h % stoneTextures.length];

  // Floor (brick) — from spritesheet
  const idx = h % FLOOR_FRAMES.length;
  const rect = FLOOR_FRAMES[idx];
  return new Texture({ source: baseTexture.source, frame: rect });
}
