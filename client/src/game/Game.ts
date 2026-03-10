import type { Application } from "pixi.js";
import { TileType, type GridPosition } from "shared";
import { Player, type Enemy, type Entity } from "./Entity.js";
import { SlimeEnemy } from "./enemies/SlimeEnemy.js";
import { TrackerEnemy } from "./enemies/TrackerEnemy.js";
import { WispEnemy } from "./enemies/WispEnemy.js";
import { Renderer } from "./Renderer.js";
import { generateRoom } from "./mapgen.js";
import { MAP_PRESETS } from "./mapPresets.js";
import { Room } from "./Room.js";
import { TurnManager } from "./TurnManager.js";
import { findFullPath, getReachableTiles } from "./pathfinding.js";
import { ActionTracker } from "./ActionTracker.js";
import { createFighterInventory, createRogueInventory, createSentinelInventory } from "./Inventory.js";

/** Roll a random ambient light level: 25% dark (0), 50% normal (0.3), 25% bright (0.5). */
function rollAmbientLight(): number {
  const roll = Math.random();
  if (roll < 0.25) return 0;
  if (roll < 0.75) return 0.3;
  return 0.5;
}

export class Game {
  private app: Application;
  private renderer: Renderer;
  private turnManager: TurnManager;
  private players: Player[];
  private selectedCharacter: Player | null = null;
  private actionTracker: ActionTracker;
  private animating = false;
  private gameOver = false;
  private endTurnConfirmPending = false;
  private level = 1;

  private constructor(
    app: Application,
    renderer: Renderer,
    turnManager: TurnManager,
    players: Player[],
    actionTracker: ActionTracker,
  ) {
    this.app = app;
    this.renderer = renderer;
    this.turnManager = turnManager;
    this.players = players;
    this.actionTracker = actionTracker;
  }

  static create(app: Application): Game {
    const roomData = generateRoom({
      width: 20,
      height: 12,
      ...MAP_PRESETS.openCaves,
      seed: Date.now(),
    });
    const room = new Room(roomData);
    const spawns = room.data.spawns;

    // Create 3 player characters near the first spawn point
    const playerSpawns = Game.findNearbySpawns(spawns[0], 3, room, []);
    const fighter = new Player(playerSpawns[0], createFighterInventory(), "Fighter", 0xe94560);
    const rogue = new Player(playerSpawns[Math.min(1, playerSpawns.length - 1)], createRogueInventory(), "Rogue", 0x4488ff);
    const sentinel = new Player(playerSpawns[Math.min(2, playerSpawns.length - 1)], createSentinelInventory(), "Sentinel", 0x44cc66);
    const players = [fighter, rogue, sentinel];

    const enemies = Game.spawnEnemies(spawns.slice(1));
    const turnManager = new TurnManager(room, players, enemies);
    const renderer = new Renderer(app);
    const actionTracker = new ActionTracker();

    const game = new Game(app, renderer, turnManager, players, actionTracker);

    turnManager.onPlayerDeath = () => {
      game.gameOver = true;
      game.renderer.setClickEnabled(false);
      renderer.showGameOver();
    };

    // Wire click handler
    renderer.onGridClick((pos) => game.handleGridClick(pos));

    // Initial setup
    actionTracker.resetForTurn(players);
    turnManager.beginTurn();

    renderer.setAmbientLight(rollAmbientLight());
    renderer.refresh(room, turnManager);
    renderer.updateHud(turnManager, actionTracker);

    // Show End Turn button
    renderer.showEndTurnButton(() => game.handleEndTurn());
    renderer.repositionEndTurnButton();
    renderer.updateEndTurnButton(actionTracker.allSpent());

    return game;
  }

  // ==========================================================================
  // Click Handling
  // ==========================================================================

  private handleGridClick(pos: GridPosition): void {
    if (this.animating || this.gameOver) return;
    this.endTurnConfirmPending = false;

    const room = this.turnManager.room;
    // Ignore clicks outside the map
    if (pos.x < 0 || pos.y < 0 || pos.x >= room.width || pos.y >= room.height) return;

    // What's at the clicked position?
    const clickedPlayer = this.getLivingPlayerAt(pos);
    const clickedEnemy = this.getEnemyAt(pos);

    if (!this.selectedCharacter) {
      // No selection: click player to select
      if (clickedPlayer) {
        this.selectCharacter(clickedPlayer);
      }
      return;
    }

    const selected = this.selectedCharacter;

    // Click same character → deselect
    if (clickedPlayer === selected) {
      this.deselect();
      return;
    }

    // Click different player → switch selection
    if (clickedPlayer) {
      this.selectCharacter(clickedPlayer);
      return;
    }

    const actions = this.actionTracker.get(selected.id);
    if (!actions) return;

    // Click adjacent enemy + has attack → attack
    if (clickedEnemy && actions.hasAttack && selected.isAdjacentTo(pos)) {
      this.executeAttack(selected, clickedEnemy);
      return;
    }

    // Click walkable empty tile + has moves → move
    if (!clickedEnemy && room.isWalkable(pos) && actions.hasMove) {
      this.executeMove(selected, pos);
      return;
    }

    // Anything else → deselect
    this.deselect();
  }

  // ==========================================================================
  // Selection
  // ==========================================================================

  private selectCharacter(player: Player): void {
    if (player.hp <= 0) return;
    this.selectedCharacter = player;
    this.drawSelectionUI(player);
  }

  private deselect(): void {
    this.selectedCharacter = null;
    this.renderer.clearPreview();
  }

  private drawSelectionUI(player: Player): void {
    this.renderer.clearPreview();
    this.renderer.drawSelectionHighlight(player.pos);

    const actions = this.actionTracker.get(player.id);
    if (!actions) return;

    // Movement range
    if (actions.hasMove) {
      const reachable = getReachableTiles(
        player.pos,
        actions.maxMoveSteps,
        this.turnManager.room,
        this.turnManager.allEntities,
        player,
      );
      // Exclude the player's own tile from blue highlights
      const moveTiles = reachable.filter((t) => t.x !== player.pos.x || t.y !== player.pos.y);
      this.renderer.drawMovementRange(moveTiles);
    }

    // Attack range (adjacent enemies)
    if (actions.hasAttack) {
      const attackTiles: GridPosition[] = [];
      for (const enemy of this.turnManager.enemies) {
        if (enemy.hp > 0 && player.isAdjacentTo(enemy.pos)) {
          attackTiles.push({ ...enemy.pos });
        }
      }
      if (attackTiles.length > 0) {
        this.renderer.drawAttackRange(attackTiles);
      }
    }
  }

  // ==========================================================================
  // Execute Move
  // ==========================================================================

  private async executeMove(player: Player, targetPos: GridPosition): Promise<void> {
    const path = findFullPath(
      player.pos,
      targetPos,
      this.turnManager.room,
      this.turnManager.allEntities,
      1,
      player,
    );
    if (!path) return;

    const actions = this.actionTracker.get(player.id);
    if (!actions) return;
    const steps = path.length - 1; // path includes starting position
    if (steps > actions.maxMoveSteps) return;

    this.animating = true;
    this.renderer.setClickEnabled(false);
    this.renderer.clearPreview();

    this.actionTracker.spendMove(player.id);
    this.turnManager.movePlayer(player, path);

    // Animate
    const allEntities = this.turnManager.allEntities;
    this.renderer.ensureVisuals(allEntities);
    await this.renderer.animateEntity(player, allEntities);

    // Light lanterns at new position
    const room = this.turnManager.room;
    if (room.lightLanternAt(player.pos)) {
      this.renderer.drawLanternSprites();
      this.renderer.updateLighting(allEntities);
    }

    // Clear path and sync
    player.clearPath();
    player.path.push({ pos: { ...player.pos }, style: "slide" });
    this.renderer.syncEntityPositions(allEntities);

    this.animating = false;
    this.renderer.setClickEnabled(true);

    // Check exit door
    if (room.getTile(player.pos) === TileType.Door) {
      this.nextLevel();
      return;
    }

    // Auto-spend attack if no adjacent enemies to attack
    const hasAdjacentEnemy = this.turnManager.enemies.some(
      (e) => e.hp > 0 && player.isAdjacentTo(e.pos),
    );
    if (!hasAdjacentEnemy) {
      this.actionTracker.spendAttack(player.id);
    }

    // Re-select to refresh highlights
    this.selectCharacter(player);
    this.updateSpentTints();
    this.renderer.updateHud(this.turnManager, this.actionTracker);
    this.renderer.updateEndTurnButton(this.actionTracker.allSpent());
  }

  // ==========================================================================
  // Execute Attack
  // ==========================================================================

  private async executeAttack(player: Player, target: Entity): Promise<void> {
    this.animating = true;
    this.renderer.setClickEnabled(false);

    this.actionTracker.spendAttack(player.id);
    const result = this.turnManager.playerAttack(player, target);
    await this.renderer.animateAttackLunge(player, result);

    // Remove dead enemies
    this.turnManager.removeDeadEnemies();
    const allEntities = this.turnManager.allEntities;
    this.renderer.ensureVisuals(allEntities);
    this.renderer.updateHealthDisplays(allEntities);

    // Auto-spend attacks for all players if no enemies remain
    if (this.turnManager.enemies.every((e) => e.hp <= 0)) {
      for (const p of this.turnManager.livingPlayers) {
        this.actionTracker.spendAttack(p.id);
      }
    }

    this.animating = false;
    this.renderer.setClickEnabled(true);

    // Re-select to refresh highlights
    this.selectCharacter(player);
    this.updateSpentTints();
    this.renderer.updateHud(this.turnManager, this.actionTracker);
    this.renderer.updateEndTurnButton(this.actionTracker.allSpent());
  }

  // ==========================================================================
  // End Turn
  // ==========================================================================

  private async handleEndTurn(): Promise<void> {
    if (this.animating || this.gameOver) return;

    // Warn if actions remain — require a second click to confirm
    if (!this.actionTracker.allSpent() && !this.endTurnConfirmPending) {
      this.endTurnConfirmPending = true;
      this.renderer.flashEndTurnWarning();
      return;
    }
    this.endTurnConfirmPending = false;

    this.animating = true;
    this.renderer.setClickEnabled(false);
    this.deselect();
    this.clearSpentTints();

    // Enemy phase
    await this.runAndAnimateEnemyTurns();

    // End turn processing
    this.turnManager.endTurn();

    // Remove dead players from visuals
    const allEntities = this.turnManager.allEntities;
    this.renderer.ensureVisuals(allEntities.filter((e) => e.hp > 0));
    this.renderer.syncEntityPositions(allEntities.filter((e) => e.hp > 0));
    this.renderer.updateHealthDisplays(allEntities);
    this.renderer.updateCombatLog(this.turnManager.combat.recentEvents);

    if (this.gameOver) return;

    // Start new turn
    const livingPlayers = this.turnManager.livingPlayers;
    this.actionTracker.resetForTurn(livingPlayers);
    this.turnManager.beginTurn();

    this.renderer.updateHud(this.turnManager, this.actionTracker);
    this.renderer.updateEndTurnButton(this.actionTracker.allSpent());

    this.animating = false;
    this.renderer.setClickEnabled(true);
  }

  // ==========================================================================
  // Enemy Turn Visual Flow
  // ==========================================================================

  private async runAndAnimateEnemyTurns(): Promise<void> {
    const sorted = this.turnManager.getSortedEnemies();
    const allEntities = this.turnManager.allEntities;

    for (const enemy of sorted) {
      if (enemy.hp <= 0) continue;

      const attacks = this.turnManager.runSingleEnemyTurn(enemy);

      this.renderer.ensureVisuals(allEntities);
      await this.renderer.animateEntity(enemy, allEntities);

      for (const attack of attacks) {
        await this.renderer.animateAttackLunge(enemy, attack);
        this.renderer.updateHealthDisplays(allEntities);
      }

      if (this.players.every((p) => p.hp <= 0)) break;
    }
  }

  // ==========================================================================
  // Level Transition
  // ==========================================================================

  private nextLevel(): void {
    this.level++;
    const roomData = generateRoom({
      width: 23,
      height: 15,
      ...MAP_PRESETS.openCaves,
      seed: Date.now(),
    });
    const room = new Room(roomData);
    const spawns = room.data.spawns;

    // Respawn ALL players (including dead ones) at full HP, clustered near first spawn
    const playerSpawns = Game.findNearbySpawns(spawns[0], this.players.length, room, []);
    for (let i = 0; i < this.players.length; i++) {
      const player = this.players[i];
      player.pos = { ...playerSpawns[Math.min(i, playerSpawns.length - 1)] };
      player.hp = player.stats.maxHp;
      player.clearPath();
    }

    const enemies = Game.spawnEnemies(spawns.slice(1));
    this.turnManager = new TurnManager(room, this.players, enemies);
    this.turnManager.onPlayerDeath = () => {
      this.gameOver = true;
      this.renderer.setClickEnabled(false);
      this.renderer.showGameOver();
    };

    this.selectedCharacter = null;
    this.actionTracker.resetForTurn(this.players);
    this.turnManager.beginTurn();

    this.renderer.setAmbientLight(rollAmbientLight());
    this.renderer.refresh(room, this.turnManager);
    this.renderer.updateHud(this.turnManager, this.actionTracker);
    this.renderer.showEndTurnButton(() => this.handleEndTurn());
    this.renderer.repositionEndTurnButton();
    this.renderer.updateEndTurnButton(this.actionTracker.allSpent());
    this.renderer.setClickEnabled(true);
  }

  // ==========================================================================
  // Helpers
  // ==========================================================================

  /** Update grey tint on all players based on remaining actions. */
  private updateSpentTints(): void {
    for (const player of this.players) {
      if (player.hp <= 0) continue;
      const actions = this.actionTracker.get(player.id);
      if (!actions) {
        this.renderer.setEntitySpent(player.id, true);
        continue;
      }
      const hasUsefulAttack = actions.hasAttack && this.turnManager.enemies.some(
        (e) => e.hp > 0 && player.isAdjacentTo(e.pos),
      );
      const spent = !actions.hasMove && !hasUsefulAttack;
      this.renderer.setEntitySpent(player.id, spent);
    }
  }

  /** Clear grey tint on all players (call at turn start). */
  private clearSpentTints(): void {
    for (const player of this.players) {
      this.renderer.setEntitySpent(player.id, false);
    }
  }

  /** Find `count` walkable positions near `origin`, avoiding occupied tiles. */
  private static findNearbySpawns(origin: GridPosition, count: number, room: Room, occupied: GridPosition[]): GridPosition[] {
    const usedKeys = new Set(occupied.map((p) => `${p.x},${p.y}`));
    const result: GridPosition[] = [];
    // BFS outward from origin
    const visited = new Set<string>();
    const queue: GridPosition[] = [origin];
    visited.add(`${origin.x},${origin.y}`);

    while (queue.length > 0 && result.length < count) {
      const pos = queue.shift()!;
      const key = `${pos.x},${pos.y}`;
      if (room.isWalkable(pos) && !usedKeys.has(key)) {
        result.push({ ...pos });
        usedKeys.add(key);
      }
      for (const [dx, dy] of [[0, -1], [0, 1], [-1, 0], [1, 0]]) {
        const nx = pos.x + dx;
        const ny = pos.y + dy;
        const nk = `${nx},${ny}`;
        if (!visited.has(nk)) {
          visited.add(nk);
          if (room.isWalkable({ x: nx, y: ny })) {
            queue.push({ x: nx, y: ny });
          }
        }
      }
    }
    return result;
  }

  private getLivingPlayerAt(pos: GridPosition): Player | null {
    return this.players.find(
      (p) => p.hp > 0 && p.pos.x === pos.x && p.pos.y === pos.y,
    ) ?? null;
  }

  private getEnemyAt(pos: GridPosition): Enemy | null {
    return this.turnManager.enemies.find(
      (e) => e.hp > 0 && e.pos.x === pos.x && e.pos.y === pos.y,
    ) ?? null;
  }

  private static spawnEnemies(spawns: GridPosition[]): Enemy[] {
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
    // No input provider to clean up
  }
}
