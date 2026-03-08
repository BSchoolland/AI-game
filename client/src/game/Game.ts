import type { Application } from "pixi.js";
import { Direction, TileType, directionToDelta, type GridPosition } from "shared";
import { Player, type Enemy, type Entity } from "./Entity.js";
import { SlimeEnemy } from "./enemies/SlimeEnemy.js";
import { TrackerEnemy } from "./enemies/TrackerEnemy.js";
import { WispEnemy } from "./enemies/WispEnemy.js";
import type { InputProvider } from "./InputManager.js";
import { KeyboardInputProvider } from "./InputManager.js";
import { InventoryUI } from "./InventoryUI.js";
import { Renderer } from "./Renderer.js";
import { generateRoom } from "./mapgen.js";
import { MAP_PRESETS } from "./mapPresets.js";
import { Room } from "./Room.js";
import { TurnManager } from "./TurnManager.js";
import { findFullPath } from "./pathfinding.js";
import type { AttackResult } from "./CombatSystem.js";

/** Roll a random ambient light level: 25% dark (0), 50% normal (0.3), 25% bright (0.5). */
function rollAmbientLight(): number {
  const roll = Math.random();
  if (roll < 0.25) return 0;
  if (roll < 0.75) return 0.3;
  return 0.5;
}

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

  private inventoryUI: InventoryUI;

  private constructor(
    app: Application,
    renderer: Renderer,
    turnManager: TurnManager,
    input: InputProvider,
    cursorPos: GridPosition,
    inventoryUI: InventoryUI,
  ) {
    this.app = app;
    this.renderer = renderer;
    this.turnManager = turnManager;
    this.input = input;
    this.cursorPos = cursorPos;
    this.inventoryUI = inventoryUI;
  }

  static create(app: Application, inputProvider?: InputProvider): Game {
    const roomData = generateRoom({
      width: 40,
      height: 22,
      ...MAP_PRESETS.openCaves,
      seed: Date.now(),
    });
    const room = new Room(roomData);
    const spawns = room.data.spawns;

    const player = new Player(spawns[0]);
    const enemies = Game.spawnEnemies(spawns.slice(1));

    const turnManager = new TurnManager(room, player, enemies);
    const renderer = new Renderer(app);
    const input = inputProvider ?? new KeyboardInputProvider();

    const inventoryUI = new InventoryUI(
      player,
      () => {
        renderer.updateHud(turnManager);
        renderer.updateHealthDisplays(turnManager.allEntities);
      },
      () => {}, // placeholder — replaced after game is constructed
    );
    renderer.addOverlayChild(inventoryUI.container);

    const game = new Game(app, renderer, turnManager, input, { ...player.pos }, inventoryUI);

    // Wire gear-change callback: consumes the player's turn
    inventoryUI.onGearChange = () => game.handleGearChangeTurn();

    turnManager.onPlayerDeath = () => {
      game.gameOver = true;
      game.input.disable();
      renderer.showGameOver();
    };

    // Wire input
    input.onAction(async (action) => {
      if (game.gameOver) return;
      if (action === "inventory") {
        game.handleInventoryToggle();
        return;
      }
      if (game.inventoryUI.isOpen) return; // block game input while inventory is open
      if (action === "confirm") {
        await game.handleConfirm();
      } else if (action === "skip") {
        await game.handleSkipTurn();
      } else {
        game.handleDirection(action);
      }
    });

    // Initial draw
    renderer.setAmbientLight(rollAmbientLight());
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
    await this.renderer.showActionButton(`Attack ${target.stats.name}`);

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
      if (enemy.hp <= 0) continue;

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

      if (this.turnManager.player.hp <= 0) break;
    }
  }

  /** Animate an enemy attack on the player with interactive defense. */
  private async animateEnemyAttackWithDefense(enemy: Enemy, attack: AttackResult): Promise<void> {
    const player = this.turnManager.player;

    // Lunge OUT — freeze at impact
    await this.renderer.animateLungeOut(enemy.id, attack.targetPos);

    // Resolve defense
    const defenseOptions = this.turnManager.combat.getDefenseOptions(player);
    if (defenseOptions.includes("block")) {
      // Show block button — spacebar/click to confirm
      await this.renderer.showActionButton(`Block ${enemy.stats.name}`);

      // Resolve defense (sync — rolls dice, applies damage)
      this.turnManager.combat.resolveDefense(attack, "block", player);

      // Show defense dice animation
      const def = attack.defense;
      await this.renderer.animateDiceRoll(def.roll!, "Block", def.accuracy!, def.success, "BLOCKED", "FAILED");
    } else if (defenseOptions.includes("dodge")) {
      // Show dodge button
      await this.renderer.showActionButton(`Dodge ${enemy.stats.name}`);

      this.turnManager.combat.resolveDefense(attack, "dodge", player);

      const def = attack.defense;
      await this.renderer.animateDiceRoll(def.roll!, "Dodge", def.accuracy!, def.success, "DODGED", "FAILED");
    } else {
      // No defense options — apply raw damage
      this.turnManager.combat.resolveNoDefense(attack, player);
    }

    // Lunge BACK + damage popup
    await this.renderer.animateLungeBack(enemy.id, attack.attackerPos, attack);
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
    const maxMoveSteps = this.turnManager.player.inventory.getMaxMoveSteps();
    if (!path || path.length > maxMoveSteps + 1) return;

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

    // Reject confirm when cursor is on the player with no move — use skip key instead
    const isStanding = this.cursorPos.x === player.pos.x && this.cursorPos.y === player.pos.y;
    if (this.gameMode !== "attack" && isStanding) {
      this.input.disable();
      await this.renderer.shakeRejectCursor(this.cursorPos);
      this.drawPreview();
      this.input.enable();
      return;
    }

    this.input.disable();
    this.renderer.clearPreview();

    this.turnManager.beginTurn();

    if (this.gameMode === "attack" && this.attackTarget) {
      // Direct attack from standing position
      await this.playerAttackFlow(this.attackTarget);
      this.removeDeadEnemiesAndSync();
      // Enemy turns
      await this.runAndAnimateEnemyTurns();
      this.turnManager.endTurn();
      this.finishTurnCleanup();
      return;
    }

    this.turnManager.movePlayer(this.plannedPath);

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
    if (adjacentEnemies.length > 0) {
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
      this.removeDeadEnemiesAndSync();
    }

    // Enemy turns
    await this.runAndAnimateEnemyTurns();
    this.turnManager.endTurn();
    this.finishTurnCleanup();
  }

  /** Skip the player's turn entirely (dedicated key, e.g. period). */
  private async handleSkipTurn(): Promise<void> {
    if (this.awaitingFollowUp) {
      // In follow-up mode, skip means decline the follow-up attack
      this.awaitingFollowUp = false;
      this.input.disable();
      this.renderer.clearPreview();

      await this.runAndAnimateEnemyTurns();
      this.turnManager.endTurn();
      this.finishTurnCleanup();
      return;
    }

    this.input.disable();
    this.renderer.clearPreview();
    this.turnManager.beginTurn();

    // No movement, no attack — just pass
    await this.runAndAnimateEnemyTurns();
    this.turnManager.endTurn();
    this.finishTurnCleanup();
  }

  /** Gear was changed in inventory — this consumes the player's turn. */
  private async handleGearChangeTurn(): Promise<void> {
    this.input.disable();
    this.renderer.updateHud(this.turnManager);
    this.renderer.updateHealthDisplays(this.turnManager.allEntities);

    this.turnManager.beginTurn();
    await this.runAndAnimateEnemyTurns();
    this.turnManager.endTurn();
    this.finishTurnCleanup();
  }

  private handleInventoryToggle(): void {
    if (!this.inventoryUI.isOpen) {
      // Lock gear changes if the player has already acted this turn (e.g. follow-up after moving)
      this.inventoryUI.gearLocked = this.awaitingFollowUp;
      const { width, height } = this.renderer.getWorldSize();
      this.inventoryUI.centerIn(width, height);
    }
    this.inventoryUI.toggle();
  }

  /** Remove dead enemies from the game and clean up their visuals immediately. */
  private removeDeadEnemiesAndSync(): void {
    this.turnManager.removeDeadEnemies();
    this.renderer.ensureVisuals(this.turnManager.allEntities);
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

  /** Transition to the next level. Preserves player and inventory. */
  private nextLevel(): void {
    this.level++;
    const roomData = generateRoom({
      width: 30,
      height: 20,
      ...MAP_PRESETS.openCaves,
      seed: Date.now(),
    });
    const room = new Room(roomData);
    const spawns = room.data.spawns;

    // Reuse existing player — preserve inventory. Just reposition and heal.
    const player = this.turnManager.player;
    player.pos = { ...spawns[0] };
    player.hp = player.stats.maxHp;
    player.clearPath();

    const enemies = Game.spawnEnemies(spawns.slice(1));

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

    this.renderer.setAmbientLight(rollAmbientLight());
    this.renderer.refresh(room, this.turnManager);
    this.drawPreview();
    this.input.enable();
  }

  /** Find living enemies adjacent to the player. */
  private getAdjacentEnemies(): Enemy[] {
    const p = this.turnManager.player.pos;
    return this.turnManager.enemies.filter(
      (e) => e.hp > 0 && Math.abs(e.pos.x - p.x) + Math.abs(e.pos.y - p.y) === 1,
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

  /** Build the enemy roster from available spawn points. */
  private static spawnEnemies(spawns: GridPosition[]): Enemy[] {
    // Enemy template order: wisp, slime x3, tracker x2, then trackers for overflow
    const factories: Array<(pos: GridPosition) => Enemy> = [
      (pos) => new WispEnemy(pos),
      (pos) => new SlimeEnemy(pos),
      (pos) => new SlimeEnemy(pos),
      (pos) => new SlimeEnemy(pos),
      (pos) => new TrackerEnemy(pos),
      (pos) => new TrackerEnemy(pos),
    ];

    return spawns.map((pos, i) => {
      const factory = i < factories.length ? factories[i] : (p: GridPosition) => new TrackerEnemy(p);
      return factory(pos);
    });
  }

  destroy(): void {
    this.input.destroy();
  }
}
