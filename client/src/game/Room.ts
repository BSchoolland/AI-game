import { TileType, type GridPosition, type RoomData } from "shared";

export class Room {
  readonly data: RoomData;

  constructor(data: RoomData) {
    this.data = data;
  }

  get width(): number {
    return this.data.width;
  }

  get height(): number {
    return this.data.height;
  }

  getTile(pos: GridPosition): TileType {
    if (pos.x < 0 || pos.x >= this.data.width || pos.y < 0 || pos.y >= this.data.height) {
      return TileType.Wall;
    }
    return this.data.tiles[pos.y][pos.x];
  }

  isWalkable(pos: GridPosition): boolean {
    const tile = this.getTile(pos);
    return tile === TileType.Floor || tile === TileType.Door;
  }

  /** Light the lantern at `pos` if one exists and is unlit. Returns true if a lantern was lit. */
  lightLanternAt(pos: GridPosition): boolean {
    const lantern = this.data.lanterns.find(
      (l) => !l.lit && l.pos.x === pos.x && l.pos.y === pos.y,
    );
    if (!lantern) return false;
    lantern.lit = true;
    return true;
  }
}
