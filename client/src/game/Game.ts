import type { Application } from "pixi.js";
import { Direction, directionToDelta, type GridPosition } from "shared";
import { Player } from "./Entity.js";
import { TrackerEnemy } from "./enemies/TrackerEnemy.js";
import type { InputProvider } from "./InputManager.js";
import { KeyboardInputProvider } from "./InputManager.js";
import { Renderer } from "./Renderer.js";
import { generateRoom } from "./mapgen.js";
import { MAP_PRESETS } from "./mapPresets.js";
import { Room } from "./Room.js";
import { TurnManager } from "./TurnManager.js";
import { findFullPath } from "./pathfinding.js";

const MAX_MOVE_STEPS = 3;

export class Game {
  private renderer: Renderer;
  private turnManager: TurnManager;
  private input: InputProvider;
  private cursorPos: GridPosition;
  private plannedPath: GridPosition[] = [];

  private constructor(
    renderer: Renderer,
    turnManager: TurnManager,
    input: InputProvider,
    cursorPos: GridPosition,
  ) {
    this.renderer = renderer;
    this.turnManager = turnManager;
    this.input = input;
    this.cursorPos = cursorPos;
  }

  static create(app: Application, inputProvider?: InputProvider): Game {
    const roomData = generateRoom({
      ...MAP_PRESETS.caves,
      seed: Date.now(),
    });
    const room = new Room(roomData);
    const spawns = room.data.spawns;

    const player = new Player(spawns[0]);
    const enemies = spawns.slice(1).map((pos) => new TrackerEnemy(pos));

    const turnManager = new TurnManager(room, player, enemies);
    const renderer = new Renderer(app);
    const input = inputProvider ?? new KeyboardInputProvider();

    const game = new Game(renderer, turnManager, input, { ...player.pos });

    // Wire input → targeting state machine
    input.onAction(async (action) => {
      if (action === "confirm") {
        await game.handleConfirm();
      } else {
        game.handleDirection(action);
      }
    });

    // Initial draw
    renderer.refresh(room, turnManager);
    game.drawPreview();

    return game;
  }

  private handleDirection(dir: Direction): void {
    const delta = directionToDelta(dir);
    const newCursor: GridPosition = {
      x: this.cursorPos.x + delta.x,
      y: this.cursorPos.y + delta.y,
    };

    // Cursor must land on a walkable tile
    if (!this.turnManager.room.isWalkable(newCursor)) return;

    // Compute A* path from player to new cursor position
    const path = findFullPath(
      this.turnManager.player.pos,
      newCursor,
      this.turnManager.room,
      this.turnManager.allEntities,
      1,
    );

    // Block if no path or path exceeds movement budget (path includes start pos)
    if (!path || path.length > MAX_MOVE_STEPS + 1) return;

    this.cursorPos = newCursor;
    this.plannedPath = path;
    this.drawPreview();
  }

  private async handleConfirm(): Promise<void> {
    const player = this.turnManager.player;
    const room = this.turnManager.room;

    this.input.disable();
    this.renderer.clearPreview();

    if (this.cursorPos.x === player.pos.x && this.cursorPos.y === player.pos.y) {
      // Wait in place
      this.turnManager.submitPlayerAction("wait");
    } else {
      this.turnManager.submitPlayerPath(this.plannedPath);
    }

    this.renderer.drawRoom(room);
    this.renderer.updateHud(this.turnManager);
    await this.renderer.animateTurn(this.turnManager.allEntities, (entity) => {
      if (entity !== player) return;
      // Light lanterns the instant the player finishes moving (before enemies animate)
      let lanternsChanged = false;
      for (const step of player.path) {
        if (room.lightLanternAt(step.pos)) lanternsChanged = true;
      }
      if (room.lightLanternAt(player.pos)) lanternsChanged = true;
      if (lanternsChanged) {
        this.renderer.drawLanternSprites();
        this.renderer.updateLighting(this.turnManager.allEntities);
      }
    });

    // Clear paths and snap to final positions
    for (const entity of this.turnManager.allEntities) {
      entity.clearPath();
    }
    this.renderer.syncEntityPositions(this.turnManager.allEntities);

    // Reset cursor to player's new position
    this.cursorPos = { ...player.pos };
    this.plannedPath = [];
    this.drawPreview();

    this.input.enable();
  }

  private drawPreview(): void {
    this.renderer.clearPreview();
    this.renderer.drawCursor(this.cursorPos);
    if (this.plannedPath.length >= 2) {
      this.renderer.drawPathPreview(this.plannedPath);
    }
  }

  destroy(): void {
    this.input.destroy();
  }
}
