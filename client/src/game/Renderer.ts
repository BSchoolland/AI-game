import { Application, Container, Graphics, Text } from "pixi.js";
import { TileType } from "shared";
import type { Entity } from "./Entity.js";
import type { Room } from "./Room.js";
import type { TurnManager } from "./TurnManager.js";

import { TILE_SIZE } from "./constants.js";

const COLORS = {
  floorA: 0x16213e,
  floorB: 0x0f3460,
  wall: 0x0a0a1a,
  hudBg: 0x000000,
  hudText: 0xffffff,
};

export class Renderer {
  private app: Application;
  private tileLayer: Graphics;
  private entityLayer: Container;
  private hudLayer: Container;
  private turnText: Text;
  private hpText: Text;

  constructor(app: Application) {
    this.app = app;

    this.tileLayer = new Graphics();
    this.app.stage.addChild(this.tileLayer);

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
    this.tileLayer.clear();
    for (let y = 0; y < room.height; y++) {
      for (let x = 0; x < room.width; x++) {
        const tile = room.getTile({ x, y });
        let color: number;
        if (tile === TileType.Wall) {
          color = COLORS.wall;
        } else {
          color = (x + y) % 2 === 0 ? COLORS.floorA : COLORS.floorB;
        }
        this.tileLayer.rect(x * TILE_SIZE, y * TILE_SIZE, TILE_SIZE, TILE_SIZE).fill(color);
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
