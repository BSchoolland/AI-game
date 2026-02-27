import { Application } from "pixi.js";
import { Game } from "./game/Game.js";
import { loadSpriteSheet } from "./game/SpriteSheet.js";

async function init() {
  const app = new Application();
  await app.init({
    resizeTo: window,
    backgroundColor: 0x1a1a2e,
    antialias: false,
  });
  document.body.appendChild(app.canvas);

  await loadSpriteSheet();
  Game.create(app);

  console.log("AI Dungeon initialized");
}

init();
