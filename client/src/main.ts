import { Application } from "pixi.js";
import { GRID_H, GRID_W, TILE_SIZE } from "./game/constants.js";
import { Game } from "./game/Game.js";
import { loadSpriteSheet } from "./game/SpriteSheet.js";

async function init() {
  const app = new Application();
  await app.init({
    width: TILE_SIZE * GRID_W,
    height: TILE_SIZE * GRID_H,
    backgroundColor: 0x1a1a2e,
    antialias: false,
  });
  document.body.appendChild(app.canvas);

  await loadSpriteSheet();
  Game.create(app);

  console.log("AI Dungeon initialized");
}

init();
