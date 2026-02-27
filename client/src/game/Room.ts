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
    return this.getTile(pos) === TileType.Floor;
  }
}

export function createTestRoom(): Room {
  const W = 24;
  const H = 18;
  const tiles: TileType[][] = [];

  for (let y = 0; y < H; y++) {
    const row: TileType[] = [];
    for (let x = 0; x < W; x++) {
      const isEdge = x === 0 || x === W - 1 || y === 0 || y === H - 1;
      row.push(isEdge ? TileType.Wall : TileType.Floor);
    }
    tiles.push(row);
  }

  // Interior walls — upper-left L-shape
  tiles[3][6] = TileType.Wall;
  tiles[3][7] = TileType.Wall;
  tiles[3][8] = TileType.Wall;
  tiles[4][6] = TileType.Wall;
  tiles[5][6] = TileType.Wall;

  // Interior walls — lower-right L-shape
  tiles[7][15] = TileType.Wall;
  tiles[8][15] = TileType.Wall;
  tiles[9][15] = TileType.Wall;
  tiles[9][16] = TileType.Wall;
  tiles[9][17] = TileType.Wall;

  // A couple of pillars
  tiles[8][4] = TileType.Wall;
  tiles[12][10] = TileType.Wall;
  tiles[5][19] = TileType.Wall;

  const spawns: GridPosition[] = [
    { x: 4, y: 9 },   // player
    { x: 18, y: 3 },  // slime 1
    { x: 10, y: 14 }, // slime 2
    { x: 20, y: 12 }, // slime 3
  ];

  return new Room({ width: W, height: H, tiles, spawns });
}
