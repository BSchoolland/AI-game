import type { Application } from "pixi.js";
import { Direction, TileType, directionToDelta, type GridPosition } from "shared";
import { Player, type Enemy, type Entity } from "./Entity.js";
import { TrackerEnemy } from "./enemies/TrackerEnemy.js";
import type { InputProvider } from "./InputManager.js";
import { KeyboardInputProvider } from "./InputManager.js";
import { Renderer } from "./Renderer.js";
import { generateRoom } from "./mapgen.js";
import { MAP_PRESETS } from "./mapPresets.js";
import { Room } from "./Room.js";
import { TurnManager } from "./TurnManager.js";
import { findFullPath } from "./pathfinding.js";
import type { AttackResult, DefenseType } from "./CombatSystem.js";

const MAX_MOVE_STEPS = 3;

type GameMode = "move" | "attack";

export class Game {
  private app: Application;
  private renderer: Renderer;
  private turnManager: TurnManager;
  private input: InputProvider;
  private cursorPos: GridPosition;
  private plannedPath: GridPosition[] = [];
  private gameMode: GameMode = "move";
  private attackTarget: Enemy | null = null;
  private gameOver = false;
  private level = 1;

  /** True when waiting for the player to pick a follow-up attack target after moving. */
  private awaitingFollowUp = false;

  private constructor(
    app: Application,
    renderer: Renderer,
    turnManager: TurnManager,
    input: InputProvider,
    cursorPos: GridPosition,
  ) {
    this.app = app;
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

    const game = new Game(app, renderer, turnManager, input, { ...player.pos });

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

  // ==========================================================================
  // Player Attack Visual Flow
  // ==========================================================================

  /** Full player attack flow with visuals: button → dice → lunge → damage. */
  private async playerAttackFlow(target: Entity): Promise<void> {
    // Show "Attack [name]" button and wait for confirmation
    await this.renderer.showAttackButton(target.stats.name);

    // Compute attack (sync)
    const result = this.turnManager.playerAttack(target);

    // Dice animation
    await this.renderer.animateDiceRoll(result.attackRoll, "Attack", result.accuracy, result.hit);

    if (result.hit) {
      // Player attacks enemy — enemy defense already auto-resolved in CombatSystem
      await this.renderer.animateAttackLunge(this.turnManager.player, result);
    } else {
      // Miss popup at target position
      this.renderer.showDamagePopup(result);
    }

    this.renderer.updateHealthDisplays(this.turnManager.allEntities);
  }

  // ==========================================================================
  // Enemy Turn Visual Flow
  // ==========================================================================

  /** Run and animate all enemy turns with interactive defense for player-targeting attacks. */
  private async runAndAnimateEnemyTurns(): Promise<void> {
    const sorted = this.turnManager.getSortedEnemies();
    const allEntities = this.turnManager.allEntities;

    for (const enemy of sorted) {
      if (enemy.stats.hp <= 0) continue;

      // Run this enemy's game logic (sync)
      const attacks = this.turnManager.runSingleEnemyTurn(enemy);

      // Animate this enemy's movement
      this.renderer.ensureVisuals(allEntities);
      await this.renderer.animateEntity(enemy, allEntities);

      // Handle attacks this enemy made
      for (const attack of attacks) {
        if (attack.isPlayerDefending && attack.hit) {
          // Interactive defense flow
          await this.animateEnemyAttackWithDefense(enemy, attack);
        } else {
          // Simple lunge (miss, or attack on non-player)
          await this.renderer.animateAttackLunge(enemy, attack);
        }

        this.renderer.updateHealthDisplays(allEntities);
      }

      if (this.turnManager.player.stats.hp <= 0) break;
    }
  }

  /** Animate an enemy attack on the player with interactive defense. */
  private async animateEnemyAttackWithDefense(enemy: Enemy, attack: AttackResult): Promise<void> {
    const player = this.turnManager.player;

    // Lunge OUT — freeze at impact
    await this.renderer.animateLungeOut(enemy.id, attack.targetPos);

    // Resolve defense
    const options = this.turnManager.combat.getDefenseOptions(player);
    if (options.length > 0) {
      // Prompt player for defense choice
      const choice = await this.promptPlayerDefense(options);

      // Resolve defense (sync — rolls dice, applies damage)
      this.turnManager.combat.resolveDefense(attack, choice, player);

      // Show defense dice animation
      const def = attack.defense;
      await this.renderer.animateDiceRoll(def.roll!, choice === "dodge" ? "Dodge" : "Block", def.accuracy!, def.success);
    } else {
      // No defense options — apply raw damage
      this.turnManager.combat.resolveNoDefense(attack, player);
    }

    // Lunge BACK + damage popup
    await this.renderer.animateLungeBack(enemy.id, attack.attackerPos, attack);
  }

  /** Prompt the player to choose a defense type. Shows buttons + listens for keyboard. */
  private promptPlayerDefense(options: DefenseType[]): Promise<DefenseType> {
    const stats = this.turnManager.player.stats;

    // If only one option, auto-select it (no buttons needed)
    if (options.length === 1) {
      return Promise.resolve(options[0]);
    }

    return new Promise<DefenseType>((resolve) => {
      let resolved = false;
      const cleanup = () => {
        if (resolved) return;
        resolved = true;
        this.renderer.hideDefenseChoice();
        document.removeEventListener("keydown", onKey);
      };

      const onKey = (e: KeyboardEvent) => {
        const key = e.key.toLowerCase();
        if ((key === "1" || key === "d") && options.includes("dodge")) {
          cleanup();
          resolve("dodge");
        } else if ((key === "2" || key === "b") && options.includes("block")) {
          cleanup();
          resolve("block");
        }
      };

      document.addEventListener("keydown", onKey);

      // Show clickable buttons via renderer
      this.renderer.showDefenseChoice(options, stats).then((choice) => {
        if (!resolved) {
          resolved = true;
          document.removeEventListener("keydown", onKey);
          resolve(choice);
        }
      });
    });
  }

  // ==========================================================================
  // Input Handling
  // ==========================================================================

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

      const enemyAtCursor = this.turnManager.enemies.find(
        (e) => e.pos.x === newCursor.x && e.pos.y === newCursor.y,
      );
      this.gameMode = "attack";
      this.attackTarget = enemyAtCursor ?? null;
      this.drawPreview();
      return;
    }

    // Normal mode
    if (!this.turnManager.room.isWalkable(newCursor)) return;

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

    if (enemyAtCursor) return;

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
      await this.playerAttackFlow(this.attackTarget);
      // Enemy turns
      await this.runAndAnimateEnemyTurns();
      this.turnManager.endTurn();
      this.finishTurnCleanup();
      return;
    }

    // Move or wait
    const isWait = this.cursorPos.x === player.pos.x && this.cursorPos.y === player.pos.y;
    if (!isWait) {
      this.turnManager.movePlayer(this.plannedPath);
    }

    // Animate player movement
    this.renderer.drawRoom(room);
    this.renderer.updateHud(this.turnManager);
    await this.renderer.animateTurn(this.turnManager.allEntities, (entity) => {
      if (entity !== player) return;
      if (room.lightLanternAt(player.pos)) {
        this.renderer.drawLanternSprites();
        this.renderer.updateLighting(this.turnManager.allEntities);
      }
    });

    // Reset player path so it won't replay
    player.clearPath();
    player.path.push({ pos: { ...player.pos }, style: "slide" });
    this.renderer.syncEntityPositions(this.turnManager.allEntities);

    // Check if player reached the exit door
    if (room.getTile(player.pos) === TileType.Door) {
      this.nextLevel();
      return;
    }

    // Check for follow-up attack opportunity after moving
    const adjacentEnemies = this.getAdjacentEnemies();
    if (!isWait && adjacentEnemies.length > 0) {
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

    // No follow-up — run enemy turns
    await this.runAndAnimateEnemyTurns();
    this.turnManager.endTurn();
    this.finishTurnCleanup();
  }

  private async handleFollowUpConfirm(): Promise<void> {
    this.awaitingFollowUp = false;
    this.input.disable();
    this.renderer.clearPreview();

    // Player attacks if targeting an enemy, otherwise skips
    if (this.gameMode === "attack" && this.attackTarget) {
      await this.playerAttackFlow(this.attackTarget);
    }

    // Enemy turns
    await this.runAndAnimateEnemyTurns();
    this.turnManager.endTurn();
    this.finishTurnCleanup();
  }

  /** Clean up after all animations are done: sync positions, update UI, re-enable input. */
  private finishTurnCleanup(): void {
    for (const entity of this.turnManager.allEntities) {
      entity.clearPath();
    }
    this.renderer.syncEntityPositions(this.turnManager.allEntities);
    this.renderer.updateHealthDisplays(this.turnManager.allEntities);
    this.renderer.updateCombatLog(this.turnManager.combat.recentEvents);
    this.renderer.updateHud(this.turnManager);

    if (this.gameOver) return;

    // Reset for next turn
    this.cursorPos = { ...this.turnManager.player.pos };
    this.plannedPath = [];
    this.gameMode = "move";
    this.attackTarget = null;
    this.drawPreview();
    this.input.enable();
  }

  /** Transition to the next level. */
  private nextLevel(): void {
    this.level++;
    const roomData = generateRoom({
      ...MAP_PRESETS.caves,
      seed: Date.now(),
    });
    const room = new Room(roomData);
    const spawns = room.data.spawns;

    const player = new Player(spawns[0]);
    const enemies = spawns.slice(1).map((pos) => new TrackerEnemy(pos));

    this.turnManager = new TurnManager(room, player, enemies);
    this.turnManager.onPlayerDeath = () => {
      this.gameOver = true;
      this.input.disable();
      this.renderer.showGameOver();
    };

    this.cursorPos = { ...player.pos };
    this.plannedPath = [];
    this.gameMode = "move";
    this.attackTarget = null;
    this.awaitingFollowUp = false;

    this.renderer.refresh(room, this.turnManager);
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
