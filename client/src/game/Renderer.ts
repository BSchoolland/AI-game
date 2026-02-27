import { Application, Container, Graphics, Sprite, Text, Ticker } from "pixi.js";
import type { Entity } from "./Entity.js";
import type { MoveStyle, PathStep } from "./Entity.js";
import type { Room } from "./Room.js";
import type { TurnManager } from "./TurnManager.js";
import { getTileTexture } from "./SpriteSheet.js";
import type { EntityId, GridPosition } from "shared";

import { TILE_SIZE } from "./constants.js";

const SPRITE_SCALE = TILE_SIZE / 16; // 16px sprites → 48px tiles
const ANIM_DURATION = 0.45; // seconds per entity

const COLORS = {
  hudBg: 0x000000,
  hudText: 0xffffff,
};

interface EntityVisual {
  container: Container;
  graphics: Graphics;
  label: Text | null;
}

/** Easing: fast start, slow end */
function easeOut(t: number): number {
  return 1 - (1 - t) * (1 - t);
}

export class Renderer {
  private app: Application;
  private worldContainer: Container;
  private tileLayer: Container;
  private gridLayer: Graphics;
  private entityLayer: Container;
  private cursorLayer: Graphics;
  private hudLayer: Container;
  private turnText: Text;
  private hpText: Text;

  /** World dimensions in pixels (set when room is drawn). */
  private worldWidth = 0;
  private worldHeight = 0;

  /** Persistent visuals keyed by entity ID. */
  private entityVisuals = new Map<EntityId, EntityVisual>();

  /** Track room dimensions so we only rebuild tiles when the room changes. */
  private lastRoomKey = "";

  constructor(app: Application) {
    this.app = app;

    this.worldContainer = new Container();
    this.app.stage.addChild(this.worldContainer);

    this.tileLayer = new Container();
    this.worldContainer.addChild(this.tileLayer);

    this.gridLayer = new Graphics();
    this.worldContainer.addChild(this.gridLayer);

    this.entityLayer = new Container();
    this.worldContainer.addChild(this.entityLayer);

    this.cursorLayer = new Graphics();
    this.worldContainer.addChild(this.cursorLayer);

    this.hudLayer = new Container();
    this.worldContainer.addChild(this.hudLayer);

    const hudStyle = { fill: COLORS.hudText, fontSize: 13, fontFamily: "monospace" };
    this.turnText = new Text({ text: "Turn: 0", style: hudStyle });
    this.turnText.position.set(8, 4);
    this.hudLayer.addChild(this.turnText);

    this.hpText = new Text({ text: "", style: hudStyle });
    this.hpText.position.set(8, 20);
    this.hudLayer.addChild(this.hpText);

    this.app.renderer.on("resize", () => this.rescale());
  }

  /** Scale and center the world container to fit the viewport. */
  private rescale(): void {
    if (this.worldWidth === 0 || this.worldHeight === 0) return;

    const vw = this.app.renderer.width;
    const vh = this.app.renderer.height;
    const scale = Math.min(vw / this.worldWidth, vh / this.worldHeight);

    this.worldContainer.scale.set(scale);
    this.worldContainer.position.set(
      (vw - this.worldWidth * scale) / 2,
      (vh - this.worldHeight * scale) / 2,
    );
  }

  drawRoom(room: Room): void {
    const roomKey = `${room.width}x${room.height}`;
    if (this.lastRoomKey === roomKey && this.tileLayer.children.length > 0) return;
    this.lastRoomKey = roomKey;

    this.worldWidth = room.width * TILE_SIZE;
    this.worldHeight = room.height * TILE_SIZE;

    this.tileLayer.removeChildren();
    for (let y = 0; y < room.height; y++) {
      for (let x = 0; x < room.width; x++) {
        const tile = room.getTile({ x, y });
        const texture = getTileTexture(tile, x, y);
        const sprite = new Sprite(texture);
        sprite.position.set(x * TILE_SIZE, y * TILE_SIZE);
        sprite.scale.set(SPRITE_SCALE);
        this.tileLayer.addChild(sprite);
      }
    }

    this.gridLayer.clear();
    for (let y = 0; y < room.height; y++) {
      for (let x = 0; x < room.width; x++) {
        const px = x * TILE_SIZE;
        const py = y * TILE_SIZE;
        this.gridLayer
          .rect(px, py, TILE_SIZE, TILE_SIZE)
          .stroke({ width: 2, color: 0x000000, alpha: 0.2 });
      }
    }

    this.rescale();
  }

  /** Ensure a persistent visual exists for each entity, create/remove as needed. */
  private ensureVisuals(entities: Entity[]): void {
    const activeIds = new Set(entities.map((e) => e.id));

    for (const [id, visual] of this.entityVisuals) {
      if (!activeIds.has(id)) {
        this.entityLayer.removeChild(visual.container);
        this.entityVisuals.delete(id);
      }
    }

    for (const entity of entities) {
      if (this.entityVisuals.has(entity.id)) continue;

      const container = new Container();
      const graphics = new Graphics();
      graphics
        .circle(TILE_SIZE / 2, TILE_SIZE / 2, TILE_SIZE / 3)
        .fill(entity.color);
      container.addChild(graphics);

      let label: Text | null = null;
      if (entity.entityType === "enemy") {
        label = new Text({
          text: entity.stats.name,
          style: { fill: 0xcccccc, fontSize: 9, fontFamily: "monospace" },
        });
        label.anchor.set(0.5, 0);
        label.position.set(TILE_SIZE / 2, TILE_SIZE * 0.85);
        container.addChild(label);
      }

      this.entityLayer.addChild(container);
      this.entityVisuals.set(entity.id, { container, graphics, label });
    }
  }

  /** Snap all entity visuals to their current grid positions (no animation). */
  syncEntityPositions(entities: Entity[]): void {
    this.ensureVisuals(entities);
    for (const entity of entities) {
      const visual = this.entityVisuals.get(entity.id);
      if (!visual) continue;
      visual.container.position.set(
        entity.pos.x * TILE_SIZE,
        entity.pos.y * TILE_SIZE,
      );
      visual.container.pivot.y = 0;
      visual.container.alpha = 1;
    }
  }

  /** Animate a single entity along its path. */
  private animateEntity(entity: Entity): Promise<void> {
    const visual = this.entityVisuals.get(entity.id);
    if (!visual || entity.path.length <= 1) return Promise.resolve();

    const path = this.collapsePath(entity.path);

    // Position at path start
    visual.container.position.set(
      path[0].pos.x * TILE_SIZE,
      path[0].pos.y * TILE_SIZE,
    );
    visual.container.pivot.y = 0;
    visual.container.alpha = 1;

    // Calculate per-segment durations based on style
    const segDurations = this.computeSegmentDurations(path);
    const totalDuration = segDurations.reduce((a, b) => a + b, 0);

    if (totalDuration <= 0) {
      // All segments are instant (e.g. all blinks)
      const last = path[path.length - 1];
      visual.container.position.set(
        last.pos.x * TILE_SIZE,
        last.pos.y * TILE_SIZE,
      );
      return Promise.resolve();
    }

    return new Promise<void>((resolve) => {
      let elapsed = 0;

      const onTick = (ticker: Ticker) => {
        elapsed += ticker.deltaMS / 1000;
        const t = Math.min(elapsed / totalDuration, 1);

        this.applyPathPosition(visual, path, segDurations, totalDuration, elapsed);

        if (t >= 1) {
          this.app.ticker.remove(onTick);
          visual.container.pivot.y = 0;
          visual.container.alpha = 1;
          resolve();
        }
      };

      this.app.ticker.add(onTick);
    });
  }

  /** Merge consecutive same-style segments into one (e.g. two leaps → one arc).
   *  Slide segments are kept granular so the animation follows the actual path. */
  private collapsePath(path: PathStep[]): PathStep[] {
    if (path.length <= 2) return [...path];
    const result: PathStep[] = [path[0]];
    for (let i = 1; i < path.length; i++) {
      // Never collapse slide — it needs to hit every tile to avoid clipping through walls
      if (path[i].style === "slide" || i === 1 || path[i].style !== path[i - 1].style) {
        result.push(path[i]);
      } else {
        result[result.length - 1] = path[i];
      }
    }
    return result;
  }

  /** Compute duration for each segment based on its movement style. */
  private computeSegmentDurations(path: PathStep[]): number[] {
    const durations: number[] = [];
    // Count non-instant segments to distribute ANIM_DURATION across them
    let timedCount = 0;
    for (let i = 1; i < path.length; i++) {
      if (path[i].style !== "blink") timedCount++;
    }
    const perSeg = timedCount > 0 ? ANIM_DURATION / timedCount : 0;

    for (let i = 1; i < path.length; i++) {
      durations.push(path[i].style === "blink" ? 0 : perSeg);
    }
    return durations;
  }

  /** Position a visual along its path based on elapsed time. */
  private applyPathPosition(
    visual: EntityVisual,
    path: PathStep[],
    segDurations: number[],
    totalDuration: number,
    elapsed: number,
  ): void {
    // Find which segment we're in
    let cumulative = 0;
    let segIndex = 0;
    for (let i = 0; i < segDurations.length; i++) {
      if (cumulative + segDurations[i] >= elapsed || i === segDurations.length - 1) {
        segIndex = i;
        break;
      }
      cumulative += segDurations[i];
    }

    const from = path[segIndex];
    const to = path[segIndex + 1];
    const segDur = segDurations[segIndex];

    if (segDur <= 0) {
      // Instant segment (blink)
      visual.container.position.set(
        to.pos.x * TILE_SIZE,
        to.pos.y * TILE_SIZE,
      );
      visual.container.pivot.y = 0;
      visual.container.alpha = 1;
      return;
    }

    const segElapsed = elapsed - cumulative;
    const rawT = Math.min(segElapsed / segDur, 1);
    const style = to.style;

    // Apply style-specific interpolation
    const moveT = style === "dash" ? easeOut(rawT) : rawT;
    const px = (from.pos.x + (to.pos.x - from.pos.x) * moveT) * TILE_SIZE;
    const py = (from.pos.y + (to.pos.y - from.pos.y) * moveT) * TILE_SIZE;
    visual.container.position.set(px, py);

    if (style === "leap") {
      // Sinusoidal arc: peak at midpoint, height = 1 tile
      const arc = Math.sin(rawT * Math.PI) * TILE_SIZE;
      visual.container.pivot.y = arc;
    } else {
      visual.container.pivot.y = 0;
    }

    visual.container.alpha = 1;
  }

  /** Animate all entities along their recorded paths, one at a time. */
  async animateTurn(entities: Entity[]): Promise<void> {
    this.ensureVisuals(entities);

    // Snap non-moving entities to current positions
    for (const entity of entities) {
      if (entity.path.length <= 1) {
        const visual = this.entityVisuals.get(entity.id);
        if (visual) {
          visual.container.position.set(
            entity.pos.x * TILE_SIZE,
            entity.pos.y * TILE_SIZE,
          );
        }
      }
    }

    // Animate each entity sequentially
    for (const entity of entities) {
      await this.animateEntity(entity);
    }
  }

  /** Draw a highlighted square at the cursor position. */
  drawCursor(pos: GridPosition): void {
    const px = pos.x * TILE_SIZE;
    const py = pos.y * TILE_SIZE;
    // Fill
    this.cursorLayer
      .rect(px + 2, py + 2, TILE_SIZE - 4, TILE_SIZE - 4)
      .fill({ color: 0xffffff, alpha: 0.15 });
    // Outline
    this.cursorLayer
      .rect(px + 2, py + 2, TILE_SIZE - 4, TILE_SIZE - 4)
      .stroke({ width: 2, color: 0xffffff, alpha: 0.7 });
  }

  /** Draw a smooth Catmull-Rom curve through the path tile centers. */
  drawPathPreview(path: GridPosition[]): void {
    if (path.length < 2) return;

    // Convert grid positions to pixel centers
    const points = path.map(p => ({
      x: p.x * TILE_SIZE + TILE_SIZE / 2,
      y: p.y * TILE_SIZE + TILE_SIZE / 2,
    }));

    this.cursorLayer.moveTo(points[0].x, points[0].y);

    if (points.length === 2) {
      // Simple line for 2 points
      this.cursorLayer.lineTo(points[1].x, points[1].y);
    } else {
      // Catmull-Rom → cubic bezier conversion
      for (let i = 0; i < points.length - 1; i++) {
        const p0 = points[Math.max(i - 1, 0)];
        const p1 = points[i];
        const p2 = points[i + 1];
        const p3 = points[Math.min(i + 2, points.length - 1)];

        const cp1x = p1.x + (p2.x - p0.x) / 6;
        const cp1y = p1.y + (p2.y - p0.y) / 6;
        const cp2x = p2.x - (p3.x - p1.x) / 6;
        const cp2y = p2.y - (p3.y - p1.y) / 6;

        this.cursorLayer.bezierCurveTo(cp1x, cp1y, cp2x, cp2y, p2.x, p2.y);
      }
    }

    this.cursorLayer.stroke({ width: 3, color: 0xffffff, alpha: 0.4 });

    // Arrowhead at the end
    const tip = points[points.length - 1];
    const prev = points[points.length - 2];
    const angle = Math.atan2(tip.y - prev.y, tip.x - prev.x);
    const arrowLen = 10;
    const arrowSpread = Math.PI / 5;

    this.cursorLayer.moveTo(tip.x, tip.y);
    this.cursorLayer.lineTo(
      tip.x - arrowLen * Math.cos(angle - arrowSpread),
      tip.y - arrowLen * Math.sin(angle - arrowSpread),
    );
    this.cursorLayer.lineTo(
      tip.x - arrowLen * Math.cos(angle + arrowSpread),
      tip.y - arrowLen * Math.sin(angle + arrowSpread),
    );
    this.cursorLayer.lineTo(tip.x, tip.y);
    this.cursorLayer.fill({ color: 0xffffff, alpha: 0.4 });
  }

  /** Clear cursor and path preview. */
  clearPreview(): void {
    this.cursorLayer.clear();
  }

  updateHud(turnManager: TurnManager): void {
    this.turnText.text = `Turn: ${turnManager.turn}`;
    const p = turnManager.player.stats;
    this.hpText.text = `HP: ${p.hp}/${p.maxHp}`;
  }

  /** Full redraw — call after each turn. */
  refresh(room: Room, turnManager: TurnManager): void {
    this.drawRoom(room);
    this.syncEntityPositions(turnManager.allEntities);
    this.updateHud(turnManager);
  }
}
