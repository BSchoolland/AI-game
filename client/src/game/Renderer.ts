import { Application, Container, Graphics, Sprite, Text } from "pixi.js";
import type { Entity } from "./Entity.js";
import type { Room } from "./Room.js";
import type { TurnManager } from "./TurnManager.js";
import { getTileTexture } from "./SpriteSheet.js";

import { TILE_SIZE } from "./constants.js";

const SPRITE_SCALE = TILE_SIZE / 16; // 16px sprites → 32px tiles

const COLORS = {
  hudBg: 0x000000,
  hudText: 0xffffff,
};

export class Renderer {
  private app: Application;
  private tileLayer: Container;
  private gridLayer: Graphics;
  private entityLayer: Container;
  private hudLayer: Container;
  private turnText: Text;
  private hpText: Text;

  /** Track room dimensions so we only rebuild tiles when the room changes. */
  private lastRoomKey = "";

  constructor(app: Application) {
    this.app = app;

    this.tileLayer = new Container();
    this.app.stage.addChild(this.tileLayer);

    this.gridLayer = new Graphics();
    this.app.stage.addChild(this.gridLayer);

    this.entityLayer = new Container();
    this.app.stage.addChild(this.entityLayer);

    this.hudLayer = new Container();
    this.app.stage.addChild(this.hudLayer);

    const hudStyle = { fill: COLORS.hudText, fontSize: 13, fontFamily: "monospace" };
    this.turnText = new Text({ text: "Turn: 0", style: hudStyle });
    this.turnText.position.set(8, 4);
    this.hudLayer.addChild(this.turnText);

    this.hpText = new Text({ text: "", style: hudStyle });
    this.hpText.position.set(8, 20);
    this.hudLayer.addChild(this.hpText);
  }

  drawRoom(room: Room): void {
    const roomKey = `${room.width}x${room.height}`;
    // Only rebuild tile sprites when the room actually changes
    if (this.lastRoomKey === roomKey && this.tileLayer.children.length > 0) return;
    this.lastRoomKey = roomKey;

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

    // Grid overlay — inner border shadow on each tile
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
  }

  drawEntities(entities: Entity[]): void {
    this.entityLayer.removeChildren();
    for (const entity of entities) {
      const g = new Graphics();
      g.circle(
        entity.pos.x * TILE_SIZE + TILE_SIZE / 2,
        entity.pos.y * TILE_SIZE + TILE_SIZE / 2,
        TILE_SIZE / 3,
      ).fill(entity.color);
      this.entityLayer.addChild(g);

      // Name label below the circle
      if (entity.entityType === "enemy") {
        const label = new Text({
          text: entity.stats.name,
          style: { fill: 0xcccccc, fontSize: 9, fontFamily: "monospace" },
        });
        label.anchor.set(0.5, 0);
        label.position.set(
          entity.pos.x * TILE_SIZE + TILE_SIZE / 2,
          entity.pos.y * TILE_SIZE + TILE_SIZE * 0.85,
        );
        this.entityLayer.addChild(label);
      }
    }
  }

  updateHud(turnManager: TurnManager): void {
    this.turnText.text = `Turn: ${turnManager.turn}`;
    const p = turnManager.player.stats;
    this.hpText.text = `HP: ${p.hp}/${p.maxHp}`;
  }

  /** Full redraw — call after each turn. */
  refresh(room: Room, turnManager: TurnManager): void {
    this.drawRoom(room);
    this.drawEntities(turnManager.allEntities);
    this.updateHud(turnManager);
  }
}
