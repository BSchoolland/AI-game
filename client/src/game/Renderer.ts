import { Application, Assets, Container, Graphics, RenderTexture, Sprite, Text, Texture, Ticker } from "pixi.js";
import type { Entity } from "./Entity.js";
import type { MoveStyle, PathStep } from "./Entity.js";
import type { Room } from "./Room.js";
import type { TurnManager } from "./TurnManager.js";
import type { AttackResult } from "./CombatSystem.js";
import { getTileTexture } from "./SpriteSheet.js";
import type { EntityId, GridPosition, LanternData, LightSource } from "shared";

import { TILE_SIZE } from "./constants.js";

import type { ActionTracker } from "./ActionTracker.js";

/** Map entity name → SVG sprite path. */
const ENTITY_SPRITES: Record<string, string> = {
  Player: "/sprites/player.svg",
  Fighter: "/sprites/fighter.svg",
  Rogue: "/sprites/rogue.svg",
  Sentinel: "/sprites/sentinel.svg",
  Slime: "/sprites/slime.svg",
  Wisp: "/sprites/wisp.svg",
  Tracker: "/sprites/tracker.svg",
};

const entityTextureCache = new Map<string, Texture>();

async function getEntityTexture(name: string): Promise<Texture | null> {
  const path = ENTITY_SPRITES[name];
  if (!path) return null;
  const cached = entityTextureCache.get(name);
  if (cached) return cached;
  const texture = await Assets.load<Texture>(path);
  entityTextureCache.set(name, texture);
  return texture;
}

const SPRITE_SCALE = TILE_SIZE / 16; // 16px sprites → 48px tiles
const ANIM_DURATION = 0.45; // seconds per entity

const DEFAULT_AMBIENT_LIGHT = 0.3; // minimum brightness in unlit areas

const COLORS = {
  hudBg: 0x000000,
  hudText: 0xffffff,
};

/** Cache of radial gradient textures keyed by "radius-color". */
const gradientCache = new Map<string, Texture>();

/** Create a radial gradient texture using Canvas2D. Intensity scales alpha (0–1). */
function createLightTexture(radiusPx: number, color: number, intensity = 1): Texture {
  const key = `${radiusPx}-${color}-${intensity}`;
  const cached = gradientCache.get(key);
  if (cached) return cached;

  const size = radiusPx * 2;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d")!;

  const r = (color >> 16) & 0xff;
  const g = (color >> 8) & 0xff;
  const b = color & 0xff;
  const i = Math.max(0, Math.min(1, intensity));

  const grad = ctx.createRadialGradient(radiusPx, radiusPx, 0, radiusPx, radiusPx, radiusPx);
  grad.addColorStop(0, `rgba(${r},${g},${b},${i})`);
  grad.addColorStop(0.3, `rgba(${r},${g},${b},${0.7 * i})`);
  grad.addColorStop(0.7, `rgba(${r},${g},${b},${0.2 * i})`);
  grad.addColorStop(1, `rgba(${r},${g},${b},0)`);

  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  const texture = Texture.from({ resource: canvas, antialias: false });
  gradientCache.set(key, texture);
  return texture;
}

interface EntityVisual {
  container: Container;
  graphics: Sprite | Graphics;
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
  private lanternLayer: Container;
  private entityLayer: Container;
  private lightContainer: Container;
  private lightRenderTexture: RenderTexture | null = null;
  private lightSprite: Sprite;
  private cursorLayer: Graphics;
  private hudLayer: Container;
  private turnText: Text;
  private hpText: Text;
  private playerHudTexts: Text[] = [];

  /** Click handling state. */
  private clickEnabled = true;
  private gridClickCallback: ((pos: GridPosition) => void) | null = null;

  /** End Turn button. */
  private endTurnContainer: Container | null = null;
  private endTurnBg: Graphics | null = null;
  private endTurnText: Text | null = null;

  /** World dimensions in pixels (set when room is drawn). */
  private worldWidth = 0;
  private worldHeight = 0;

  /** Ambient light level — can be changed per map. */
  private ambientLight = DEFAULT_AMBIENT_LIGHT;

  /** Persistent visuals keyed by entity ID. */
  private entityVisuals = new Map<EntityId, EntityVisual>();

  /** Track room dimensions so we only rebuild tiles when the room changes. */
  private lastRoomKey = "";

  /** Static light sources from the room. */
  private lanterns: LanternData[] = [];

  /** Sprite-less light sources from the room. */
  private lights: LightSource[] = [];

  /** Health bar texts keyed by entity ID. */
  private healthTexts = new Map<EntityId, Text>();

  /** Combat log container and lines. */
  private combatLogContainer: Container;
  private combatLogTexts: Text[] = [];

  /** Overlay layer for popups and game over. */
  private overlayLayer: Container;

  /** Action button UI container. */
  private actionButtonContainer: Container;

  /** Persistent UI layer — not cleared by refresh(). For inventory, etc. */
  private persistentUILayer: Container;

  constructor(app: Application) {
    this.app = app;

    this.worldContainer = new Container();
    this.app.stage.addChild(this.worldContainer);

    this.tileLayer = new Container();
    this.worldContainer.addChild(this.tileLayer);

    this.gridLayer = new Graphics();
    this.worldContainer.addChild(this.gridLayer);

    this.lanternLayer = new Container();
    this.worldContainer.addChild(this.lanternLayer);

    this.entityLayer = new Container();
    this.worldContainer.addChild(this.entityLayer);

    // Lighting: off-screen container rendered to a texture, displayed with multiply blend
    this.lightContainer = new Container();
    this.lightSprite = new Sprite();
    this.lightSprite.blendMode = "multiply";
    this.worldContainer.addChild(this.lightSprite);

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

    this.combatLogContainer = new Container();
    this.worldContainer.addChild(this.combatLogContainer);

    this.overlayLayer = new Container();
    this.worldContainer.addChild(this.overlayLayer);

    this.actionButtonContainer = new Container();
    this.worldContainer.addChild(this.actionButtonContainer);

    this.persistentUILayer = new Container();
    this.worldContainer.addChild(this.persistentUILayer);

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
    this.lanterns = room.data.lanterns;
    this.lights = room.data.lights;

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

    this.drawLanternSprites();
    this.rescale();
  }

  /** Draw placeholder lantern sprites. Rebuilds every call to reflect lit state changes. */
  drawLanternSprites(): void {
    this.lanternLayer.removeChildren();
    const S = TILE_SIZE; // 48
    for (const lantern of this.lanterns) {
      const cx = lantern.pos.x * S + S / 2;
      const cy = lantern.pos.y * S + S / 2;
      const g = new Graphics();

      // Base/stand (shared between lit and unlit)
      g.rect(cx - S * 0.2, cy + S * 0.15, S * 0.4, S * 0.2).fill(0x665544);
      g.rect(cx - S * 0.06, cy - S * 0.2, S * 0.12, S * 0.35).fill(0x776655);
      g.rect(cx - S * 0.18, cy - S * 0.25, S * 0.36, S * 0.08).fill(0x665544);

      if (lantern.lit) {
        // Derive a brighter variant for the flame body
        const lr = (lantern.color >> 16) & 0xff;
        const lg = (lantern.color >> 8) & 0xff;
        const lb = lantern.color & 0xff;
        const bright =
          (Math.min(lr + 60, 255) << 16) |
          (Math.min(lg + 60, 255) << 8) |
          Math.min(lb + 20, 255);

        // Outer glow
        g.circle(cx, cy - S * 0.28, S * 0.3).fill({ color: lantern.color, alpha: 0.35 });
        // Flame body
        g.circle(cx, cy - S * 0.3, S * 0.18).fill(bright);
        // Bright core
        g.circle(cx, cy - S * 0.3, S * 0.08).fill(0xffffff);
      }

      this.lanternLayer.addChild(g);
    }
  }

  /** Ensure a persistent visual exists for each entity, create/remove as needed. */
  ensureVisuals(entities: Entity[]): void {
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

      // Fallback circle while SVG loads (or if no SVG exists)
      const fallback = new Graphics();
      fallback
        .circle(TILE_SIZE / 2, TILE_SIZE / 2, TILE_SIZE / 3)
        .fill(entity.color);
      container.addChild(fallback);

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
      const visual: EntityVisual = { container, graphics: fallback, label };
      this.entityVisuals.set(entity.id, visual);

      // Async: replace circle with SVG sprite once loaded
      getEntityTexture(entity.stats.name).then((texture) => {
        if (!texture) return;
        texture.source.scaleMode = "linear";
        const sprite = new Sprite(texture);
        sprite.width = TILE_SIZE;
        sprite.height = TILE_SIZE;
        container.removeChild(fallback);
        container.addChildAt(sprite, 0);
        visual.graphics = sprite;
      });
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
  animateEntity(entity: Entity, allEntities: Entity[]): Promise<void> {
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
        this.updateLighting(allEntities);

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

  /** Full lunge animation (for simple cases: miss, or non-player-defending hits). */
  animateAttackLunge(attacker: Entity, result: AttackResult): Promise<void> {
    const visual = this.entityVisuals.get(attacker.id);
    if (!visual) return Promise.resolve();

    const startX = visual.container.position.x;
    const startY = visual.container.position.y;
    const targetX = result.targetPos.x * TILE_SIZE;
    const targetY = result.targetPos.y * TILE_SIZE;

    const lungeX = startX + (targetX - startX) * 0.45;
    const lungeY = startY + (targetY - startY) * 0.45;

    const LUNGE_OUT = 0.08;
    const LUNGE_BACK = 0.14;

    return new Promise<void>((resolve) => {
      let elapsed = 0;
      let popupShown = false;

      const onTick = (ticker: Ticker) => {
        elapsed += ticker.deltaMS / 1000;

        if (elapsed < LUNGE_OUT) {
          const t = elapsed / LUNGE_OUT;
          const e = 1 - (1 - t) * (1 - t);
          visual.container.position.set(
            startX + (lungeX - startX) * e,
            startY + (lungeY - startY) * e,
          );
        } else if (elapsed < LUNGE_OUT + LUNGE_BACK) {
          if (!popupShown) {
            popupShown = true;
            this.showDamagePopup(result);
            if (result.finalDamage > 0) {
              this.flashEntity(result.targetId, 0.2);
            }
          }
          const t = (elapsed - LUNGE_OUT) / LUNGE_BACK;
          visual.container.position.set(
            lungeX + (startX - lungeX) * t,
            lungeY + (startY - lungeY) * t,
          );
        } else {
          visual.container.position.set(startX, startY);
          this.app.ticker.remove(onTick);
          resolve();
        }
      };

      this.app.ticker.add(onTick);
    });
  }

  /** Lunge OUT: attacker moves 45% toward target, then freezes. */
  animateLungeOut(attackerId: EntityId, targetPos: GridPosition): Promise<void> {
    const visual = this.entityVisuals.get(attackerId);
    if (!visual) return Promise.resolve();

    const startX = visual.container.position.x;
    const startY = visual.container.position.y;
    const targetX = targetPos.x * TILE_SIZE;
    const targetY = targetPos.y * TILE_SIZE;
    const lungeX = startX + (targetX - startX) * 0.45;
    const lungeY = startY + (targetY - startY) * 0.45;

    const LUNGE_OUT = 0.08;

    return new Promise<void>((resolve) => {
      let elapsed = 0;
      const onTick = (ticker: Ticker) => {
        elapsed += ticker.deltaMS / 1000;
        const t = Math.min(elapsed / LUNGE_OUT, 1);
        const e = 1 - (1 - t) * (1 - t);
        visual.container.position.set(
          startX + (lungeX - startX) * e,
          startY + (lungeY - startY) * e,
        );
        if (t >= 1) {
          this.app.ticker.remove(onTick);
          resolve();
        }
      };
      this.app.ticker.add(onTick);
    });
  }

  /** Lunge BACK: return attacker to grid position. Shows popup + flash. */
  animateLungeBack(attackerId: EntityId, attackerGridPos: GridPosition, result: AttackResult): Promise<void> {
    const visual = this.entityVisuals.get(attackerId);
    if (!visual) return Promise.resolve();

    const lungeX = visual.container.position.x;
    const lungeY = visual.container.position.y;
    const startX = attackerGridPos.x * TILE_SIZE;
    const startY = attackerGridPos.y * TILE_SIZE;

    // Show popup and flash at the start of the back phase
    this.showDamagePopup(result);
    if (result.finalDamage > 0) {
      this.flashEntity(result.targetId, 0.2);
    }

    const LUNGE_BACK = 0.14;

    return new Promise<void>((resolve) => {
      let elapsed = 0;
      const onTick = (ticker: Ticker) => {
        elapsed += ticker.deltaMS / 1000;
        const t = Math.min(elapsed / LUNGE_BACK, 1);
        visual.container.position.set(
          lungeX + (startX - lungeX) * t,
          lungeY + (startY - lungeY) * t,
        );
        if (t >= 1) {
          visual.container.position.set(startX, startY);
          this.app.ticker.remove(onTick);
          resolve();
        }
      };
      this.app.ticker.add(onTick);
    });
  }

  /** Briefly flash an entity's graphics red. */
  private flashEntity(entityId: EntityId, duration: number): void {
    const visual = this.entityVisuals.get(entityId);
    if (!visual) return;

    visual.graphics.tint = 0xff0000;
    let elapsed = 0;
    const onTick = (ticker: Ticker) => {
      elapsed += ticker.deltaMS / 1000;
      if (elapsed >= duration) {
        visual.graphics.tint = 0xffffff;
        this.app.ticker.remove(onTick);
      }
    };
    this.app.ticker.add(onTick);
  }

  /** Animate all entities along their recorded paths, one at a time.
   *  Optional `onEntityDone` fires after each entity finishes animating. */
  async animateTurn(
    entities: Entity[],
    onEntityDone?: (entity: Entity) => void,
  ): Promise<void> {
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
      await this.animateEntity(entity, entities);
      onEntityDone?.(entity);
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

  /** Flash the cursor red and shake it to indicate an invalid action. */
  async shakeRejectCursor(pos: GridPosition): Promise<void> {
    this.cursorLayer.clear();
    const px = pos.x * TILE_SIZE;
    const py = pos.y * TILE_SIZE;

    // Draw red cursor
    this.cursorLayer
      .rect(px + 2, py + 2, TILE_SIZE - 4, TILE_SIZE - 4)
      .fill({ color: 0xff3333, alpha: 0.25 });
    this.cursorLayer
      .rect(px + 2, py + 2, TILE_SIZE - 4, TILE_SIZE - 4)
      .stroke({ width: 2, color: 0xff3333, alpha: 0.9 });

    // Shake animation: quick horizontal oscillation
    const duration = 300;
    const shakes = 4;
    const amplitude = 3;
    const baseX = this.cursorLayer.x;

    await new Promise<void>((resolve) => {
      const start = performance.now();
      const tick = () => {
        const elapsed = performance.now() - start;
        const t = Math.min(elapsed / duration, 1);
        const decay = 1 - t;
        this.cursorLayer.x = baseX + Math.sin(t * shakes * Math.PI * 2) * amplitude * decay;
        if (t < 1) {
          requestAnimationFrame(tick);
        } else {
          this.cursorLayer.x = baseX;
          resolve();
        }
      };
      requestAnimationFrame(tick);
    });

    // Restore normal cursor
    this.cursorLayer.clear();
  }

  updateHud(turnManager: TurnManager, actionTracker?: ActionTracker): void {
    this.turnText.text = `Turn: ${turnManager.turn}`;

    // Remove old per-player HUD texts
    for (const t of this.playerHudTexts) {
      this.hudLayer.removeChild(t);
    }
    this.playerHudTexts = [];

    // Single-line fallback hidden
    this.hpText.text = "";

    let y = 20;
    for (const player of turnManager.players) {
      const s = player.stats;
      const inv = player.inventory;
      const weapon = inv.equipped.weapon?.name ?? "Unarmed";
      const armor = inv.equipped.armor?.name ?? "None";
      const actions = actionTracker?.get(player.id);
      const actStr = actions
        ? `  Mv:${actions.hasMove ? actions.maxMoveSteps : "-"} Atk:${actions.hasAttack ? "Y" : "-"}`
        : "";
      const dead = player.hp <= 0 ? " [DEAD]" : "";
      const line = `${s.name}: ${s.hp}/${s.maxHp} HP  ${weapon} | ${armor}${actStr}${dead}`;
      const color = player.hp <= 0 ? 0x666666 : 0xffffff;
      const text = new Text({
        text: line,
        style: { fill: color, fontSize: 12, fontFamily: "monospace" },
      });
      text.position.set(8, y);
      this.hudLayer.addChild(text);
      this.playerHudTexts.push(text);
      y += 16;
    }
  }

  /** Add a persistent UI child (survives refresh). For inventory overlay, etc. */
  addOverlayChild(child: Container): void {
    this.persistentUILayer.addChild(child);
  }

  /** Get the current world pixel dimensions. */
  getWorldSize(): { width: number; height: number } {
    return { width: this.worldWidth, height: this.worldHeight };
  }

  /** Set the ambient light level (0 = pitch black, 1 = fully lit). */
  setAmbientLight(level: number): void {
    this.ambientLight = level;
  }

  /** Rebuild the light map render texture and redraw all light sources. */
  updateLighting(entities: Entity[]): void {
    if (this.worldWidth === 0 || this.worldHeight === 0) return;

    // (Re)create render texture if dimensions changed
    if (
      !this.lightRenderTexture ||
      this.lightRenderTexture.width !== this.worldWidth ||
      this.lightRenderTexture.height !== this.worldHeight
    ) {
      this.lightRenderTexture?.destroy(true);
      this.lightRenderTexture = RenderTexture.create({
        width: this.worldWidth,
        height: this.worldHeight,
      });
      this.lightSprite.texture = this.lightRenderTexture;
    }

    // Rebuild light container: ambient base + one sprite per light source
    this.lightContainer.removeChildren();

    // Ambient fill — dark grey so unlit areas aren't pure black
    const ambientBg = new Graphics();
    const amb = Math.round(this.ambientLight * 255);
    ambientBg.rect(0, 0, this.worldWidth, this.worldHeight).fill(
      (amb << 16) | (amb << 8) | amb,
    );
    this.lightContainer.addChild(ambientBg);

    // Add a light sprite for each entity that emits light
    for (const entity of entities) {
      if (entity.lightRadius <= 0) continue;

      const radiusPx = entity.lightRadius * TILE_SIZE;
      const texture = createLightTexture(radiusPx, entity.lightColor, entity.lightIntensity);
      const sprite = new Sprite(texture);
      sprite.blendMode = "add";

      // Get the visual's current pixel position (follows animations)
      const visual = this.entityVisuals.get(entity.id);
      let px: number;
      let py: number;
      if (visual) {
        px = visual.container.position.x + TILE_SIZE / 2;
        py = visual.container.position.y + TILE_SIZE / 2;
      } else {
        px = entity.pos.x * TILE_SIZE + TILE_SIZE / 2;
        py = entity.pos.y * TILE_SIZE + TILE_SIZE / 2;
      }

      sprite.anchor.set(0.5);
      sprite.position.set(px, py);
      this.lightContainer.addChild(sprite);
    }

    // Add lit lantern light sources
    for (const lantern of this.lanterns) {
      if (!lantern.lit) continue;
      const radiusPx = lantern.radius * TILE_SIZE;
      const texture = createLightTexture(radiusPx, lantern.color);
      const sprite = new Sprite(texture);
      sprite.blendMode = "add";
      sprite.anchor.set(0.5);
      sprite.position.set(
        lantern.pos.x * TILE_SIZE + TILE_SIZE / 2,
        lantern.pos.y * TILE_SIZE + TILE_SIZE / 2,
      );
      this.lightContainer.addChild(sprite);
    }

    // Add sprite-less light sources
    for (const light of this.lights) {
      const radiusPx = light.radius * TILE_SIZE;
      const texture = createLightTexture(radiusPx, light.color, light.intensity ?? 1);
      const sprite = new Sprite(texture);
      sprite.blendMode = "add";
      sprite.anchor.set(0.5);
      sprite.position.set(
        light.pos.x * TILE_SIZE + TILE_SIZE / 2,
        light.pos.y * TILE_SIZE + TILE_SIZE / 2,
      );
      this.lightContainer.addChild(sprite);
    }

    // Render light container into the texture
    this.app.renderer.render({
      container: this.lightContainer,
      target: this.lightRenderTexture,
      clear: true,
    });
  }

  /** Draw a red attack cursor at the given position. Crosshair only when targeting. */
  drawAttackCursor(pos: GridPosition, showCrosshair = true): void {
    const px = pos.x * TILE_SIZE;
    const py = pos.y * TILE_SIZE;
    // Red fill
    this.cursorLayer
      .rect(px + 2, py + 2, TILE_SIZE - 4, TILE_SIZE - 4)
      .fill({ color: 0xff4444, alpha: 0.3 });
    // Red outline
    this.cursorLayer
      .rect(px + 2, py + 2, TILE_SIZE - 4, TILE_SIZE - 4)
      .stroke({ width: 2, color: 0xff4444, alpha: 0.9 });
    if (showCrosshair) {
      // Crosshair lines
      const cx = px + TILE_SIZE / 2;
      const cy = py + TILE_SIZE / 2;
      const len = TILE_SIZE * 0.3;
      this.cursorLayer.moveTo(cx - len, cy).lineTo(cx + len, cy);
      this.cursorLayer.moveTo(cx, cy - len).lineTo(cx, cy + len);
      this.cursorLayer.stroke({ width: 1.5, color: 0xff4444, alpha: 0.8 });
    }
  }

  /** Show a floating damage popup at a grid position. */
  showDamagePopup(result: AttackResult): void {
    const text = `-${result.finalDamage}`;
    const color = 0xff6644;

    const popup = new Text({
      text,
      style: { fill: color, fontSize: 14, fontFamily: "monospace", fontWeight: "bold" },
    });
    popup.anchor.set(0.5);
    popup.position.set(
      result.targetPos.x * TILE_SIZE + TILE_SIZE / 2,
      result.targetPos.y * TILE_SIZE,
    );
    this.overlayLayer.addChild(popup);

    const startY = popup.position.y;
    let elapsed = 0;
    const duration = 1.0;

    const onTick = (ticker: Ticker) => {
      elapsed += ticker.deltaMS / 1000;
      const t = Math.min(elapsed / duration, 1);
      popup.position.y = startY - t * 30;
      popup.alpha = 1 - t;
      if (t >= 1) {
        this.app.ticker.remove(onTick);
        this.overlayLayer.removeChild(popup);
      }
    };
    this.app.ticker.add(onTick);
  }

  /** Update health display texts below each entity. */
  updateHealthDisplays(entities: Entity[]): void {
    // Remove stale health texts
    const activeIds = new Set(entities.map((e) => e.id));
    for (const [id, text] of this.healthTexts) {
      if (!activeIds.has(id)) {
        text.parent?.removeChild(text);
        this.healthTexts.delete(id);
      }
    }

    for (const entity of entities) {
      const visual = this.entityVisuals.get(entity.id);
      if (!visual) continue;

      let hpText = this.healthTexts.get(entity.id);
      if (!hpText) {
        hpText = new Text({
          text: "",
          style: { fill: 0x44ff44, fontSize: 8, fontFamily: "monospace" },
        });
        hpText.anchor.set(0.5, 0);
        hpText.position.set(TILE_SIZE / 2, TILE_SIZE * 0.72);
        visual.container.addChild(hpText);
        this.healthTexts.set(entity.id, hpText);
      }

      const { hp, maxHp } = entity.stats;
      hpText.text = `${hp}/${maxHp}`;
      const ratio = hp / maxHp;
      if (ratio > 0.66) {
        hpText.style.fill = 0x44ff44;
      } else if (ratio > 0.33) {
        hpText.style.fill = 0xffff44;
      } else {
        hpText.style.fill = 0xff4444;
      }
    }
  }

  /** Update the combat log panel with recent events. */
  updateCombatLog(events: AttackResult[]): void {
    // Remove old texts
    for (const t of this.combatLogTexts) {
      this.combatLogContainer.removeChild(t);
    }
    this.combatLogTexts = [];

    const lineHeight = 14;
    const maxLines = 6;
    const display = events.slice(-maxLines);

    for (let i = 0; i < display.length; i++) {
      const e = display[i];
      const line = `${e.attackerName} → ${e.defenderName}: -${e.finalDamage}`;
      const color = 0xff8866;

      const text = new Text({
        text: line,
        style: { fill: color, fontSize: 10, fontFamily: "monospace" },
      });
      text.position.set(this.worldWidth - 380, 4 + i * lineHeight);
      this.combatLogContainer.addChild(text);
      this.combatLogTexts.push(text);
    }
  }

  /** Show an action button (e.g. "Attack Slime"). Resolves when clicked or spacebar/enter. */
  showActionButton(label: string): Promise<void> {
    const cx = this.worldWidth / 2;
    const cy = this.worldHeight / 2 + 50;
    const btnWidth = 140;
    const btnHeight = 32;

    const btnContainer = new Container();

    const btn = new Container();
    btn.position.set(cx - btnWidth / 2, cy);
    btn.eventMode = "static";
    btn.cursor = "pointer";

    const bg = new Graphics();
    bg.roundRect(0, 0, btnWidth, btnHeight, 4).fill({ color: 0x442222, alpha: 0.9 });
    bg.roundRect(0, 0, btnWidth, btnHeight, 4).stroke({ width: 2, color: 0xff4444 });
    btn.addChild(bg);

    const text = new Text({
      text: label,
      style: { fill: 0xffffff, fontSize: 12, fontFamily: "monospace", fontWeight: "bold" },
    });
    text.anchor.set(0.5);
    text.position.set(btnWidth / 2, btnHeight / 2);
    btn.addChild(text);

    btnContainer.addChild(btn);
    this.actionButtonContainer.addChild(btnContainer);

    return new Promise<void>((resolve) => {
      let resolved = false;
      const cleanup = () => {
        if (resolved) return;
        resolved = true;
        this.actionButtonContainer.removeChild(btnContainer);
        document.removeEventListener("keydown", onKey);
      };

      const onKey = (e: KeyboardEvent) => {
        if (e.key === "Enter" || e.key === " ") {
          cleanup();
          resolve();
        }
      };
      document.addEventListener("keydown", onKey);

      btn.on("pointerdown", () => {
        cleanup();
        resolve();
      });
    });
  }

  /** Show game over overlay. */
  showGameOver(): void {
    const bg = new Graphics();
    bg.rect(0, 0, this.worldWidth, this.worldHeight).fill({ color: 0x000000, alpha: 0.6 });
    this.overlayLayer.addChild(bg);

    const text = new Text({
      text: "GAME OVER",
      style: {
        fill: 0xff4444,
        fontSize: 32,
        fontFamily: "monospace",
        fontWeight: "bold",
      },
    });
    text.anchor.set(0.5);
    text.position.set(this.worldWidth / 2, this.worldHeight / 2);
    this.overlayLayer.addChild(text);
  }

  // === Click Infrastructure ===

  /** Convert screen coordinates to grid position, accounting for world container transform. */
  screenToGrid(screenX: number, screenY: number): GridPosition | null {
    const wc = this.worldContainer;
    const scale = wc.scale.x;
    if (scale === 0) return null;
    const localX = (screenX - wc.position.x) / scale;
    const localY = (screenY - wc.position.y) / scale;
    const gx = Math.floor(localX / TILE_SIZE);
    const gy = Math.floor(localY / TILE_SIZE);
    if (gx < 0 || gy < 0 || localX < 0 || localY < 0) return null;
    return { x: gx, y: gy };
  }

  /** Register a click handler that receives grid positions. */
  onGridClick(callback: (pos: GridPosition) => void): void {
    this.gridClickCallback = callback;
    this.app.stage.eventMode = "static";
    this.app.stage.hitArea = this.app.screen;
    this.app.stage.on("pointerdown", (event) => {
      if (!this.clickEnabled) return;
      const pos = this.screenToGrid(event.globalX, event.globalY);
      if (pos && this.gridClickCallback) {
        this.gridClickCallback(pos);
      }
    });
  }

  /** Toggle whether clicks are processed. */
  setClickEnabled(enabled: boolean): void {
    this.clickEnabled = enabled;
  }

  // === Selection & Range Drawing ===

  /** Draw a bright cyan border around the selected character's tile. */
  drawSelectionHighlight(pos: GridPosition): void {
    const px = pos.x * TILE_SIZE;
    const py = pos.y * TILE_SIZE;
    this.cursorLayer
      .rect(px + 1, py + 1, TILE_SIZE - 2, TILE_SIZE - 2)
      .stroke({ width: 3, color: 0x00ffff, alpha: 0.9 });
  }

  /** Draw translucent blue fill on reachable tiles. */
  drawMovementRange(tiles: GridPosition[]): void {
    for (const tile of tiles) {
      const px = tile.x * TILE_SIZE;
      const py = tile.y * TILE_SIZE;
      this.cursorLayer
        .rect(px + 2, py + 2, TILE_SIZE - 4, TILE_SIZE - 4)
        .fill({ color: 0x4488ff, alpha: 0.2 });
    }
  }

  /** Draw translucent red fill on attackable tiles. */
  drawAttackRange(tiles: GridPosition[]): void {
    for (const tile of tiles) {
      const px = tile.x * TILE_SIZE;
      const py = tile.y * TILE_SIZE;
      this.cursorLayer
        .rect(px + 2, py + 2, TILE_SIZE - 4, TILE_SIZE - 4)
        .fill({ color: 0xff4444, alpha: 0.25 });
      this.cursorLayer
        .rect(px + 2, py + 2, TILE_SIZE - 4, TILE_SIZE - 4)
        .stroke({ width: 1, color: 0xff4444, alpha: 0.5 });
    }
  }

  // === End Turn Button ===

  /** Show a persistent End Turn button in the bottom-right area. */
  showEndTurnButton(onClick: () => void): void {
    if (this.endTurnContainer) {
      this.actionButtonContainer.removeChild(this.endTurnContainer);
    }

    const btnWidth = 120;
    const btnHeight = 32;
    const container = new Container();
    container.position.set(this.worldWidth - btnWidth - 16, this.worldHeight - btnHeight - 16);
    container.eventMode = "static";
    container.cursor = "pointer";

    const bg = new Graphics();
    bg.roundRect(0, 0, btnWidth, btnHeight, 4).fill({ color: 0x882222, alpha: 0.9 });
    bg.roundRect(0, 0, btnWidth, btnHeight, 4).stroke({ width: 2, color: 0xaa4444 });
    container.addChild(bg);

    const text = new Text({
      text: "End Turn",
      style: { fill: 0xffffff, fontSize: 12, fontFamily: "monospace", fontWeight: "bold" },
    });
    text.anchor.set(0.5);
    text.position.set(btnWidth / 2, btnHeight / 2);
    container.addChild(text);

    this.endTurnText = text;

    container.on("pointerdown", (event) => {
      event.stopPropagation();
      onClick();
    });

    this.actionButtonContainer.addChild(container);
    this.endTurnContainer = container;
    this.endTurnBg = bg;
  }

  /** Update End Turn button color based on whether all actions are spent. */
  updateEndTurnButton(allSpent: boolean): void {
    if (!this.endTurnBg || !this.endTurnContainer || !this.endTurnText) return;
    this.endTurnBg.clear();
    const btnWidth = 120;
    const btnHeight = 32;
    if (allSpent) {
      this.endTurnBg.roundRect(0, 0, btnWidth, btnHeight, 4).fill({ color: 0x224488, alpha: 0.9 });
      this.endTurnBg.roundRect(0, 0, btnWidth, btnHeight, 4).stroke({ width: 2, color: 0x4488cc });
      this.endTurnText.text = "End Turn";
    } else {
      this.endTurnBg.roundRect(0, 0, btnWidth, btnHeight, 4).fill({ color: 0x882222, alpha: 0.9 });
      this.endTurnBg.roundRect(0, 0, btnWidth, btnHeight, 4).stroke({ width: 2, color: 0xaa4444 });
      this.endTurnText.text = "End Turn";
    }
  }

  /** Briefly flash the End Turn button with a warning message. */
  flashEndTurnWarning(): void {
    if (!this.endTurnBg || !this.endTurnText) return;
    const btnWidth = 120;
    const btnHeight = 32;
    const origText = this.endTurnText.text;
    this.endTurnText.text = "Actions left!";
    this.endTurnBg.clear();
    this.endTurnBg.roundRect(0, 0, btnWidth, btnHeight, 4).fill({ color: 0xaa4400, alpha: 0.95 });
    this.endTurnBg.roundRect(0, 0, btnWidth, btnHeight, 4).stroke({ width: 2, color: 0xff6622 });
    setTimeout(() => {
      if (!this.endTurnText || !this.endTurnBg) return;
      this.endTurnText.text = origText;
      // Restore to dull red (not all spent since we only flash when actions remain)
      this.endTurnBg.clear();
      this.endTurnBg.roundRect(0, 0, btnWidth, btnHeight, 4).fill({ color: 0x882222, alpha: 0.9 });
      this.endTurnBg.roundRect(0, 0, btnWidth, btnHeight, 4).stroke({ width: 2, color: 0xaa4444 });
    }, 1000);
  }

  /** Reposition the End Turn button (call after room/world size changes). */
  repositionEndTurnButton(): void {
    if (!this.endTurnContainer) return;
    const btnWidth = 120;
    const btnHeight = 32;
    this.endTurnContainer.position.set(this.worldWidth - btnWidth - 16, this.worldHeight - btnHeight - 16);
  }

  /** Tint an entity grey (spent) or reset to normal. */
  setEntitySpent(entityId: EntityId, spent: boolean): void {
    const visual = this.entityVisuals.get(entityId);
    if (!visual) return;
    visual.graphics.tint = spent ? 0x666666 : 0xffffff;
    visual.container.alpha = spent ? 0.7 : 1;
  }

  /** Full redraw — call after each turn. */
  refresh(room: Room, turnManager: TurnManager): void {
    // Force tile rebuild by clearing cache
    this.lastRoomKey = "";
    // Clear old entity visuals
    this.entityLayer.removeChildren();
    this.entityVisuals.clear();
    this.healthTexts.clear();
    // Clear overlays
    this.overlayLayer.removeChildren();
    this.combatLogContainer.removeChildren();
    this.combatLogTexts = [];

    this.drawRoom(room);
    this.syncEntityPositions(turnManager.allEntities);
    this.updateLighting(turnManager.allEntities);
    this.updateHud(turnManager);
    this.updateHealthDisplays(turnManager.allEntities);
    this.updateCombatLog(turnManager.combat.recentEvents);
  }
}
