import type { Application } from "pixi.js";
import { Player } from "./Entity.js";
import { TrackerEnemy } from "./enemies/TrackerEnemy.js";
import type { InputProvider } from "./InputManager.js";
import { KeyboardInputProvider } from "./InputManager.js";
import { Renderer } from "./Renderer.js";
import { createTestRoom } from "./Room.js";
import { TurnManager } from "./TurnManager.js";

export class Game {
  private renderer: Renderer;
  private turnManager: TurnManager;
  private input: InputProvider;

  private constructor(
    renderer: Renderer,
    turnManager: TurnManager,
    input: InputProvider,
  ) {
    this.renderer = renderer;
    this.turnManager = turnManager;
    this.input = input;
  }

  static create(app: Application, inputProvider?: InputProvider): Game {
    const room = createTestRoom();
    const spawns = room.data.spawns;

    const player = new Player(spawns[0]);
    const enemies = spawns.slice(1).map((pos) => new TrackerEnemy(pos));

    const turnManager = new TurnManager(room, player, enemies);
    const renderer = new Renderer(app);
    const input = inputProvider ?? new KeyboardInputProvider();

    const game = new Game(renderer, turnManager, input);

    // Wire input → turn → animate → render
    input.onAction(async (action) => {
      input.disable();

      turnManager.submitPlayerAction(action);
      renderer.drawRoom(room);
      renderer.updateHud(turnManager);
      await renderer.animateTurn(turnManager.allEntities);

      // Clear paths and snap to final positions
      for (const entity of turnManager.allEntities) {
        entity.clearPath();
      }
      renderer.syncEntityPositions(turnManager.allEntities);

      input.enable();
    });

    // Initial draw
    renderer.refresh(room, turnManager);

    return game;
  }

  destroy(): void {
    this.input.destroy();
  }
}
