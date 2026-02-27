import type { Application } from "pixi.js";
import { Player } from "./Entity.js";
import { SlimeEnemy } from "./enemies/SlimeEnemy.js";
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
    const enemies = spawns.slice(1).map((pos) => new SlimeEnemy(pos));

    const turnManager = new TurnManager(room, player, enemies);
    const renderer = new Renderer(app);
    const input = inputProvider ?? new KeyboardInputProvider();

    const game = new Game(renderer, turnManager, input);

    // Wire input → turn → render
    input.onAction((action) => {
      turnManager.submitPlayerAction(action);
      renderer.refresh(room, turnManager);
    });

    // Initial draw
    renderer.refresh(room, turnManager);

    return game;
  }

  destroy(): void {
    this.input.destroy();
  }
}
