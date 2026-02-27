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

/**
 * Parse a visual string map into a tile grid.
 * '#' = Wall, '.' = Floor, 'P' = Floor + player spawn,
 * digits '1'-'9' = Floor + enemy spawn (ordered by digit).
 */
function parseMap(lines: string[]): { tiles: TileType[][]; spawns: GridPosition[] } {
  const spawnMap: { digit: number; pos: GridPosition }[] = [];
  const tiles: TileType[][] = [];

  for (let y = 0; y < lines.length; y++) {
    const row: TileType[] = [];
    for (let x = 0; x < lines[y].length; x++) {
      const ch = lines[y][x];
      if (ch === "#") {
        row.push(TileType.Wall);
      } else {
        row.push(TileType.Floor);
        if (ch === "P") {
          spawnMap.push({ digit: 0, pos: { x, y } });
        } else if (ch >= "1" && ch <= "9") {
          spawnMap.push({ digit: Number(ch), pos: { x, y } });
        }
      }
    }
    tiles.push(row);
  }

  spawnMap.sort((a, b) => a.digit - b.digit);
  return { tiles, spawns: spawnMap.map((s) => s.pos) };
}

export function createTestRoom(): Room {
  // 24x18 maze — P = player, 1 = tracker
  const map = [
    "########################",
    "#P.#.......#..........#",
    "#..#.#####.#.########.#",
    "#..#.#...#.#.#......#.#",
    "#..#.#.#.#.#.#.####.#.#",
    "#....#.#.#...#....#.#.#",
    "####.#.#.#####.##.#.#.#",
    "#....#.#.......#..#...#",
    "#.####.#########.##.###",
    "#.#....#.........#....#",
    "#.#.####.#######.####.#",
    "#.#......#.....#......#",
    "#.########.###.######.#",
    "#..........#.#........#",
    "#.########.#.#.######.#",
    "#.#......#...#.#....#.#",
    "#.#......#...#......#1#",
    "########################",
  ];

  const { tiles, spawns } = parseMap(map);
  const W = map[0].length;
  const H = map.length;

  return new Room({ width: W, height: H, tiles, spawns, lanterns: [], lights: [] });
}
