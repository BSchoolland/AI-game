import { Application, Graphics, Text } from "pixi.js";
import type { GridPosition } from "shared";

const TILE_SIZE = 32;
const GRID_W = 24;
const GRID_H = 18;

async function init() {
  const app = new Application();
  await app.init({
    width: TILE_SIZE * GRID_W,
    height: TILE_SIZE * GRID_H,
    backgroundColor: 0x1a1a2e,
    antialias: false,
  });
  document.body.appendChild(app.canvas);

  // Draw a simple test grid
  const grid = new Graphics();
  for (let x = 0; x < GRID_W; x++) {
    for (let y = 0; y < GRID_H; y++) {
      const color = (x + y) % 2 === 0 ? 0x16213e : 0x0f3460;
      grid.rect(x * TILE_SIZE, y * TILE_SIZE, TILE_SIZE, TILE_SIZE).fill(color);
    }
  }
  app.stage.addChild(grid);

  // Placeholder player
  const player = new Graphics();
  const playerPos: GridPosition = { x: 12, y: 9 };
  player
    .circle(
      playerPos.x * TILE_SIZE + TILE_SIZE / 2,
      playerPos.y * TILE_SIZE + TILE_SIZE / 2,
      TILE_SIZE / 3
    )
    .fill(0xe94560);
  app.stage.addChild(player);

  const label = new Text({
    text: "AI Dungeon - Setup OK",
    style: { fill: 0xffffff, fontSize: 14, fontFamily: "monospace" },
  });
  label.position.set(8, 8);
  app.stage.addChild(label);

  console.log("AI Dungeon initialized");
}

init();
