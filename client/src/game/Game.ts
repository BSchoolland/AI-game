import type { Application } from "pixi.js";
import { Direction, directionToDelta, type GridPosition } from "shared";
import { Player, type Enemy } from "./Entity.js";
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

type GameMode = "move" | "attack";

export class Game {
  private renderer: Renderer;
  private turnManager: TurnManager;
  private input: InputProvider;
  private cursorPos: GridPosition;
  private plannedPath: GridPosition[] = [];
  private gameMode: GameMode = "move";
  private attackTarget: Enemy | null = null;
  private gameOver = false;

  /** True when waiting for the player to pick a follow-up attack target after moving. */
  private awaitingFollowUp = false;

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

    turnManager.onPlayerDeath = () => {
      game.gameOver = true;
      game.input.disable();
      renderer.showGameOver();
    };

    // Wire input
    input.onAction(async (action) => {
      if (game.gameOver) return;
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
    const playerPos = this.turnManager.player.pos;

    // Follow-up mode: cursor constrained to tiles adjacent to player + player tile
    if (this.awaitingFollowUp) {
      const distToPlayer =
        Math.abs(newCursor.x - playerPos.x) + Math.abs(newCursor.y - playerPos.y);
      if (distToPlayer > 1) return;
      if (!this.turnManager.room.isWalkable(newCursor)) return;

      this.cursorPos = newCursor;

      // Check if an enemy is at the cursor
      const enemyAtCursor = this.turnManager.enemies.find(
        (e) => e.pos.x === newCursor.x && e.pos.y === newCursor.y,
      );
      this.gameMode = "attack"; // always red during follow-up
      this.attackTarget = enemyAtCursor ?? null;
      this.drawPreview();
      return;
    }

    // Normal mode
    if (!this.turnManager.room.isWalkable(newCursor)) return;

    // Check if an enemy is at the new cursor position AND it's adjacent to the player
    const enemyAtCursor = this.turnManager.enemies.find(
      (e) => e.pos.x === newCursor.x && e.pos.y === newCursor.y,
    );
    const isAdjacentToPlayer =
      Math.abs(newCursor.x - playerPos.x) + Math.abs(newCursor.y - playerPos.y) === 1;

    if (enemyAtCursor && isAdjacentToPlayer) {
      this.cursorPos = newCursor;
      this.gameMode = "attack";
      this.attackTarget = enemyAtCursor;
      this.plannedPath = [];
      this.drawPreview();
      return;
    }

    // Cursor can't land on enemies outside attack range
    if (enemyAtCursor) return;

    // Move mode
    const path = findFullPath(
      playerPos,
      newCursor,
      this.turnManager.room,
      this.turnManager.allEntities,
      1,
    );
    if (!path || path.length > MAX_MOVE_STEPS + 1) return;

    this.cursorPos = newCursor;
    this.plannedPath = path;
    this.gameMode = "move";
    this.attackTarget = null;
    this.drawPreview();
  }

  private async handleConfirm(): Promise<void> {
    if (this.awaitingFollowUp) {
      return this.handleFollowUpConfirm();
    }

    const player = this.turnManager.player;
    const room = this.turnManager.room;

    this.input.disable();
    this.renderer.clearPreview();

    this.turnManager.beginTurn();

    if (this.gameMode === "attack" && this.attackTarget) {
      // Direct attack from standing position
      this.turnManager.playerAttack(this.attackTarget);
      this.turnManager.finishTurn();
      await this.animateAndCleanup(room, player);
      return;
    }

    // Move or wait
    const isWait = this.cursorPos.x === player.pos.x && this.cursorPos.y === player.pos.y;
    if (!isWait) {
      this.turnManager.movePlayer(this.plannedPath);
    }

    // Check for follow-up attack opportunity after moving
    const adjacentEnemies = this.getAdjacentEnemies();
    if (!isWait && adjacentEnemies.length > 0) {
      // Animate just the player movement first
      this.renderer.drawRoom(room);
      this.renderer.updateHud(this.turnManager);
      await this.renderer.animateTurn(this.turnManager.allEntities);

      // Reset player path so it won't replay in phase 2
      player.clearPath();
      player.path.push({ pos: { ...player.pos }, style: "slide" });
      this.renderer.syncEntityPositions(this.turnManager.allEntities);
      this.renderer.updateHealthDisplays(this.turnManager.allEntities);

      // Enter follow-up attack mode
      this.awaitingFollowUp = true;
      this.cursorPos = { ...adjacentEnemies[0].pos };
      this.attackTarget = adjacentEnemies[0];
      this.gameMode = "attack";
      this.drawPreview();
      this.input.enable();
      return;
    }

    // No follow-up — finish turn normally
    this.turnManager.finishTurn();
    await this.animateAndCleanup(room, player);
  }

  private async handleFollowUpConfirm(): Promise<void> {
    this.awaitingFollowUp = false;
    this.input.disable();
    this.renderer.clearPreview();

    // Player attacks if targeting an enemy, otherwise skips
    if (this.gameMode === "attack" && this.attackTarget) {
      this.turnManager.playerAttack(this.attackTarget);
    }

    this.turnManager.finishTurn();

    const room = this.turnManager.room;
    const player = this.turnManager.player;
    await this.animateAndCleanup(room, player);
  }

  /** Animate the full turn (movements + attacks), then clean up UI state. */
  private async animateAndCleanup(room: Room, player: typeof this.turnManager.player): Promise<void> {
    const turnEvents = this.turnManager.combat.turnEvents;

    this.renderer.drawRoom(room);
    this.renderer.updateHud(this.turnManager);
    await this.renderer.animateTurn(this.turnManager.allEntities, turnEvents, (entity) => {
      if (entity !== player) return;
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

    // Snap to final positions
    for (const entity of this.turnManager.allEntities) {
      entity.clearPath();
    }
    this.renderer.syncEntityPositions(this.turnManager.allEntities);
    this.renderer.updateHealthDisplays(this.turnManager.allEntities);
    this.renderer.updateCombatLog(this.turnManager.combat.recentEvents);

    if (this.gameOver) return;

    // Reset for next turn
    this.cursorPos = { ...player.pos };
    this.plannedPath = [];
    this.gameMode = "move";
    this.attackTarget = null;
    this.drawPreview();
    this.input.enable();
  }

  /** Find living enemies adjacent to the player. */
  private getAdjacentEnemies(): Enemy[] {
    const p = this.turnManager.player.pos;
    return this.turnManager.enemies.filter(
      (e) => e.stats.hp > 0 && Math.abs(e.pos.x - p.x) + Math.abs(e.pos.y - p.y) === 1,
    );
  }

  private drawPreview(): void {
    this.renderer.clearPreview();
    if (this.gameMode === "attack") {
      this.renderer.drawAttackCursor(this.cursorPos, !!this.attackTarget);
    } else {
      this.renderer.drawCursor(this.cursorPos);
      if (this.plannedPath.length >= 2) {
        this.renderer.drawPathPreview(this.plannedPath);
      }
    }
  }

  destroy(): void {
    this.input.destroy();
  }
}
