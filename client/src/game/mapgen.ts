import { TileType, type GridPosition, type LanternData, type LightSource, type RoomData } from "shared";

export interface MapGenConfig {
  width: number;
  height: number;
  wallDensity: number;          // 0-1, fraction of interior cells targeted as wall
  wallLength: [number, number]; // [min, max] tiles per wall segment
  wallBends: [number, number];  // [min, max] bends per segment
  boulderDensity: number;       // 0-1, fraction of interior cells targeted as boulder walls
  boulderSize: [number, number]; // [min, max] radius of each boulder cluster
  breachThreshold: number;       // sigmoid midpoint: region ratio at which breach probability is 50% (lower = breach more)
  enemyCount: number;
  minEnemyDistancePct: number;  // 0-1, minimum manhattan distance from player as fraction of map width
  lanternCount: number;         // number of lanterns to place
  lanternRadius: [number, number]; // [min, max] light radius in tiles
  lanternColor: number;         // hex color for lanterns
  lanternMinSpacing: number;    // minimum manhattan distance between lanterns
  emberCount: number;            // number of pre-lit red ember lanterns
  emberRadius: [number, number]; // [min, max] light radius for embers
  emberColor: number;            // hex color for ember lanterns
  emberMinPlayerDist: number;    // minimum manhattan distance from player
  seed: number;
}

// --- Seeded PRNG (mulberry32) ---

function createRng(seed: number): () => number {
  let s = seed | 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// --- Helpers ---

function randInt(rng: () => number, min: number, max: number): number {
  return min + Math.floor(rng() * (max - min + 1));
}

const CARDINAL_DELTAS: GridPosition[] = [
  { x: 0, y: -1 }, // up
  { x: 0, y: 1 },  // down
  { x: -1, y: 0 }, // left
  { x: 1, y: 0 },  // right
];

function shuffle<T>(arr: T[], rng: () => number): T[] {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

// --- Generator ---

export function generateRoom(config: MapGenConfig): RoomData {
  const { width, height, wallDensity, wallLength, wallBends, boulderDensity, boulderSize, breachThreshold, enemyCount, minEnemyDistancePct, seed } = config;
  const minEnemyDistance = Math.floor(minEnemyDistancePct * width);
  const rng = createRng(seed);

  // 1. Initialize grid: floor interior, wall border
  const tiles: TileType[][] = [];
  for (let y = 0; y < height; y++) {
    const row: TileType[] = [];
    for (let x = 0; x < width; x++) {
      const isBorder = x === 0 || x === width - 1 || y === 0 || y === height - 1;
      row.push(isBorder ? TileType.Wall : TileType.Floor);
    }
    tiles.push(row);
  }

  // 2. Place wall segments
  const interiorCells = (width - 2) * (height - 2);
  const targetWalls = Math.floor(wallDensity * interiorCells);
  let wallsPlaced = 0;
  let attempts = 0;
  const maxAttempts = targetWalls * 10; // safety valve

  while (wallsPlaced < targetWalls && attempts < maxAttempts) {
    attempts++;

    // Random interior starting point
    const sx = randInt(rng, 1, width - 2);
    const sy = randInt(rng, 1, height - 2);
    if (tiles[sy][sx] !== TileType.Floor) continue;

    // Random direction
    let dir = CARDINAL_DELTAS[Math.floor(rng() * 4)];
    const segLen = randInt(rng, wallLength[0], wallLength[1]);
    const numBends = randInt(rng, wallBends[0], wallBends[1]);

    let cx = sx;
    let cy = sy;
    let remaining = segLen;
    let bendsLeft = numBends;

    // Walk and place walls
    while (remaining > 0) {
      // Stay within interior
      if (cx < 1 || cx >= width - 1 || cy < 1 || cy >= height - 1) break;

      if (tiles[cy][cx] === TileType.Floor) {
        tiles[cy][cx] = TileType.Wall;
        wallsPlaced++;
      }

      remaining--;
      cx += dir.x;
      cy += dir.y;

      // Bend at end of sub-segment
      if (remaining === 0 && bendsLeft > 0) {
        bendsLeft--;
        // Turn 90°: if dir is vertical, go horizontal and vice versa
        if (dir.x === 0) {
          dir = rng() < 0.5 ? { x: -1, y: 0 } : { x: 1, y: 0 };
        } else {
          dir = rng() < 0.5 ? { x: 0, y: -1 } : { x: 0, y: 1 };
        }
        remaining = randInt(rng, wallLength[0], wallLength[1]);
      }
    }
  }

  // 2b. Place boulder clusters — roughly circular blobs of wall
  const targetBoulders = Math.floor(boulderDensity * interiorCells);
  let bouldersPlaced = 0;
  let boulderAttempts = 0;
  const maxBoulderAttempts = targetBoulders * 10;

  while (bouldersPlaced < targetBoulders && boulderAttempts < maxBoulderAttempts) {
    boulderAttempts++;

    // Random interior center
    const cx = randInt(rng, 2, width - 3);
    const cy = randInt(rng, 2, height - 3);
    const radius = randInt(rng, boulderSize[0], boulderSize[1]);

    // Fill a noisy circle: for each cell within the radius, place wall
    // with probability that falls off from center (gives irregular edges)
    for (let dy = -radius; dy <= radius; dy++) {
      for (let dx = -radius; dx <= radius; dx++) {
        const px = cx + dx;
        const py = cy + dy;
        if (px < 1 || px >= width - 1 || py < 1 || py >= height - 1) continue;
        if (tiles[py][px] !== TileType.Floor) continue;

        const dist = Math.sqrt(dx * dx + dy * dy);
        if (dist > radius) continue;

        // Probability falls off toward edges for organic shape
        const falloff = 1 - dist / (radius + 1);
        if (rng() < falloff) {
          tiles[py][px] = TileType.Wall;
          bouldersPlaced++;
        }
      }
    }
  }

  // 3. Find all connected floor regions, sorted largest first
  const allRegions: GridPosition[][] = [];
  const regionVisited = new Set<string>();

  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const key = `${x},${y}`;
      if (tiles[y][x] === TileType.Floor && !regionVisited.has(key)) {
        const region: GridPosition[] = [];
        const q: GridPosition[] = [{ x, y }];
        regionVisited.add(key);
        while (q.length > 0) {
          const pos = q.shift()!;
          region.push(pos);
          for (const d of CARDINAL_DELTAS) {
            const nx = pos.x + d.x;
            const ny = pos.y + d.y;
            const nk = `${nx},${ny}`;
            if (regionVisited.has(nk)) continue;
            if (nx < 1 || nx >= width - 1 || ny < 1 || ny >= height - 1) continue;
            if (tiles[ny][nx] !== TileType.Floor) continue;
            regionVisited.add(nk);
            q.push({ x: nx, y: ny });
          }
        }
        allRegions.push(region);
      }
    }
  }

  allRegions.sort((a, b) => b.length - a.length);
  let largestRegion = allRegions[0] ?? [];

  const reachable = new Set(largestRegion.map((p) => `${p.x},${p.y}`));
  const playerSpawn = { x: -1, y: -1 }; // resolved after repair

  // 4. Repair — for each disconnected region, probabilistically breach or fill.
  //    Sigmoid centered on threshold ratio: larger regions more likely to breach,
  //    smaller ones more likely to fill, but never 0% or 100%.
  const totalFloor = allRegions.reduce((sum, r) => sum + r.length, 0);
  const steepness = 80;         // how quickly probability transitions

  for (let i = 1; i < allRegions.length; i++) {
    const region = allRegions[i];
    const ratio = region.length / totalFloor;
    // Sigmoid: 1 / (1 + e^(-steepness * (ratio - threshold)))
    const breachProb = 1 / (1 + Math.exp(-steepness * (ratio - breachThreshold)));

    if (rng() < breachProb) {
      // Breach: BFS from this region through walls to find shortest corridor to largest region
      const regionSet = new Set(region.map((p) => `${p.x},${p.y}`));
      const parent = new Map<string, string>();
      const bfsQueue: GridPosition[] = [...region];
      const bfsVisited = new Set(region.map((p) => `${p.x},${p.y}`));
      let target: GridPosition | null = null;

      outer: while (bfsQueue.length > 0) {
        const pos = bfsQueue.shift()!;
        for (const d of CARDINAL_DELTAS) {
          const nx = pos.x + d.x;
          const ny = pos.y + d.y;
          const nk = `${nx},${ny}`;
          if (bfsVisited.has(nk)) continue;
          if (nx < 1 || nx >= width - 1 || ny < 1 || ny >= height - 1) continue;
          bfsVisited.add(nk);
          parent.set(nk, `${pos.x},${pos.y}`);
          if (reachable.has(nk)) {
            target = { x: nx, y: ny };
            break outer;
          }
          bfsQueue.push({ x: nx, y: ny });
        }
      }

      if (target) {
        // Trace back and carve corridor
        let key = `${target.x},${target.y}`;
        while (key && !regionSet.has(key)) {
          const [kx, ky] = key.split(",").map(Number);
          if (tiles[ky][kx] === TileType.Wall) {
            tiles[ky][kx] = TileType.Floor;
          }
          reachable.add(key);
          key = parent.get(key)!;
        }
        // Add the entire region to reachable
        for (const p of region) {
          reachable.add(`${p.x},${p.y}`);
        }
      } else {
        // No path found (shouldn't happen), fill instead
        for (const p of region) {
          tiles[p.y][p.x] = TileType.Wall;
        }
      }
    } else {
      // Fill: convert to wall
      for (const p of region) {
        tiles[p.y][p.x] = TileType.Wall;
      }
    }
  }

  // 5. Spawn player — BFS from left-center until first floor tile
  const startX = 1;
  const startY = Math.floor(height / 2);
  const spawnBfs: GridPosition[] = [{ x: startX, y: startY }];
  const spawnVisited = new Set<string>([`${startX},${startY}`]);
  let foundSpawn = false;

  while (spawnBfs.length > 0) {
    const pos = spawnBfs.shift()!;
    if (tiles[pos.y]?.[pos.x] === TileType.Floor) {
      playerSpawn.x = pos.x;
      playerSpawn.y = pos.y;
      foundSpawn = true;
      break;
    }
    for (const d of CARDINAL_DELTAS) {
      const nx = pos.x + d.x;
      const ny = pos.y + d.y;
      const nk = `${nx},${ny}`;
      if (spawnVisited.has(nk)) continue;
      if (nx < 1 || nx >= width - 1 || ny < 1 || ny >= height - 1) continue;
      spawnVisited.add(nk);
      spawnBfs.push({ x: nx, y: ny });
    }
  }

  // Fallback (shouldn't happen)
  if (!foundSpawn) {
    const fallback = largestRegion[0];
    playerSpawn.x = fallback.x;
    playerSpawn.y = fallback.y;
  }

  // 7. Final flood-fill from player spawn to verify true connectivity,
  //    then fill anything unreachable
  const finalReachable = new Set<string>();
  const finalQueue: GridPosition[] = [playerSpawn];
  finalReachable.add(`${playerSpawn.x},${playerSpawn.y}`);

  while (finalQueue.length > 0) {
    const pos = finalQueue.shift()!;
    for (const d of CARDINAL_DELTAS) {
      const nx = pos.x + d.x;
      const ny = pos.y + d.y;
      const key = `${nx},${ny}`;
      if (finalReachable.has(key)) continue;
      if (nx < 1 || nx >= width - 1 || ny < 1 || ny >= height - 1) continue;
      if (tiles[ny][nx] !== TileType.Floor) continue;
      finalReachable.add(key);
      finalQueue.push({ x: nx, y: ny });
    }
  }

  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      if (tiles[y][x] === TileType.Floor && !finalReachable.has(`${x},${y}`)) {
        tiles[y][x] = TileType.Wall;
      }
    }
  }

  // 8. Place enemy spawns — reachable tiles with min distance from player
  const allReachable: GridPosition[] = [];
  for (const key of finalReachable) {
    const [x, y] = key.split(",").map(Number);
    allReachable.push({ x, y });
  }

  const manhattan = (a: GridPosition, b: GridPosition) =>
    Math.abs(a.x - b.x) + Math.abs(a.y - b.y);

  const nonPlayer = allReachable.filter(
    (p) => !(p.x === playerSpawn.x && p.y === playerSpawn.y),
  );

  // Try with desired min distance, then relax if not enough spawns
  let candidates = nonPlayer.filter((p) => manhattan(p, playerSpawn) >= minEnemyDistance);
  shuffle(candidates, rng);

  let enemySpawns = candidates.slice(0, enemyCount);
  if (enemySpawns.length < enemyCount) {
    // Not enough — pick the farthest available tiles instead
    const remaining = nonPlayer
      .filter((p) => !enemySpawns.some((s) => s.x === p.x && s.y === p.y))
      .sort((a, b) => manhattan(b, playerSpawn) - manhattan(a, playerSpawn));
    enemySpawns = [...enemySpawns, ...remaining.slice(0, enemyCount - enemySpawns.length)];
  }

  // 9. Place ember lanterns first — pre-lit, far from player
  const { emberCount, emberRadius, emberColor, emberMinPlayerDist } = config;
  const lanterns: LanternData[] = [];
  const spawnOccupied = new Set([
    `${playerSpawn.x},${playerSpawn.y}`,
    ...enemySpawns.map((s) => `${s.x},${s.y}`),
  ]);
  const emberCandidates = allReachable
    .filter(
      (p) => !spawnOccupied.has(`${p.x},${p.y}`) &&
             manhattan(p, playerSpawn) >= emberMinPlayerDist,
    )
    .sort((a, b) => manhattan(b, playerSpawn) - manhattan(a, playerSpawn));

  // Pick from the farthest tiles, but shuffle the top candidates for variety
  const topEmberPool = emberCandidates.slice(0, Math.max(emberCount * 5, 20));
  shuffle(topEmberPool, rng);

  for (const pos of topEmberPool) {
    if (lanterns.length >= emberCount) break;

    const tooClose = lanterns.some(
      (l) => manhattan(l.pos, pos) < 6,
    );
    if (tooClose) continue;

    lanterns.push({
      pos: { ...pos },
      radius: randInt(rng, emberRadius[0], emberRadius[1]),
      color: emberColor,
      lit: true,
    });
  }

  // 10. Place regular lanterns — spaced apart from each other AND from embers
  const { lanternCount, lanternRadius, lanternColor, lanternMinSpacing } = config;
  const lanternCandidates = allReachable.filter(
    (p) => !spawnOccupied.has(`${p.x},${p.y}`),
  );
  shuffle(lanternCandidates, rng);

  let regularPlaced = 0;
  for (const pos of lanternCandidates) {
    if (regularPlaced >= lanternCount) break;

    const tooClose = lanterns.some(
      (l) => manhattan(l.pos, pos) < lanternMinSpacing,
    );
    if (tooClose) continue;

    lanterns.push({
      pos: { ...pos },
      radius: randInt(rng, lanternRadius[0], lanternRadius[1]),
      color: lanternColor,
      lit: false,
    });
    regularPlaced++;
  }

  // 11. Place exit door on the right wall — find a floor tile adjacent to x=width-1,
  //     then carve the border wall and place a Door tile.
  //     Search from vertical center outward for the closest candidate.
  let doorPos: GridPosition | null = null;
  const midY = Math.floor(height / 2);
  for (let dy = 0; dy < height; dy++) {
    for (const sign of [0, 1, -1]) {
      const y = midY + sign * dy;
      if (y < 1 || y >= height - 1) continue;
      // Check if the tile just inside the right border is floor (reachable)
      if (tiles[y][width - 2] === TileType.Floor && finalReachable.has(`${width - 2},${y}`)) {
        // Place the door on the right border wall
        tiles[y][width - 1] = TileType.Door;
        doorPos = { x: width - 1, y };
        break;
        break;
      }
    }
    if (doorPos) break;
  }

  // Collect sprite-less light sources
  const lights: LightSource[] = [];
  if (doorPos) {
    lights.push({ pos: { ...doorPos }, radius: 2, color: 0xffcc66, intensity: 0.2 });
  }

  // 12. Terrain variety — replace plain Floor tiles with Grass, Dirt, or Stone
  //     using layered value noise to create natural-looking biome patches.
  assignTerrain(tiles, width, height, rng);

  return {
    width,
    height,
    tiles,
    spawns: [playerSpawn, ...enemySpawns],
    lanterns,
    lights,
  };
}

// --- Terrain assignment via value noise ---

/** Simple 2D value noise using seeded hash at integer lattice points + bilinear interpolation. */
function valueNoise(x: number, y: number, freq: number, rng: () => number, seed: number): number {
  const sx = x * freq;
  const sy = y * freq;
  const ix = Math.floor(sx);
  const iy = Math.floor(sy);
  const fx = sx - ix;
  const fy = sy - iy;

  // Hash-based pseudo-random at each lattice corner (deterministic from position + seed)
  const hash = (cx: number, cy: number) => {
    let h = (Math.imul(cx + seed, 374761393) + Math.imul(cy + seed * 7, 668265263)) >>> 0;
    h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0;
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  };

  const v00 = hash(ix, iy);
  const v10 = hash(ix + 1, iy);
  const v01 = hash(ix, iy + 1);
  const v11 = hash(ix + 1, iy + 1);

  // Smooth interpolation (hermite)
  const sfx = fx * fx * (3 - 2 * fx);
  const sfy = fy * fy * (3 - 2 * fy);

  const top = v00 + (v10 - v00) * sfx;
  const bot = v01 + (v11 - v01) * sfx;
  return top + (bot - top) * sfy;
}

/**
 * Assign terrain types to Floor tiles using overlapping noise fields.
 * Creates patches of Grass, Dirt, and Stone that blend naturally.
 * Some tiles remain as Floor (brick/cobble) for variety.
 */
function assignTerrain(tiles: TileType[][], width: number, height: number, rng: () => number): void {
  // Use rng to create unique seeds for each noise layer
  const seedA = Math.floor(rng() * 100000);
  const seedB = Math.floor(rng() * 100000);
  const seedC = Math.floor(rng() * 100000);

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (tiles[y][x] !== TileType.Floor) continue;

      // Layer noise at different frequencies for organic patches
      const grassNoise = valueNoise(x, y, 0.25, rng, seedA) * 0.6
                       + valueNoise(x, y, 0.5, rng, seedA + 1000) * 0.3
                       + valueNoise(x, y, 1.0, rng, seedA + 2000) * 0.1;

      const dirtNoise  = valueNoise(x, y, 0.2, rng, seedB) * 0.6
                       + valueNoise(x, y, 0.45, rng, seedB + 1000) * 0.3
                       + valueNoise(x, y, 0.9, rng, seedB + 2000) * 0.1;

      const stoneNoise = valueNoise(x, y, 0.3, rng, seedC) * 0.6
                       + valueNoise(x, y, 0.6, rng, seedC + 1000) * 0.3
                       + valueNoise(x, y, 1.2, rng, seedC + 2000) * 0.1;

      // Each biome "wins" if its noise is above a threshold
      // and higher than the others. Floor (brick) stays as default.
      const threshold = 0.48;

      if (grassNoise > threshold && grassNoise >= dirtNoise && grassNoise >= stoneNoise) {
        tiles[y][x] = TileType.Grass;
      } else if (dirtNoise > threshold && dirtNoise >= grassNoise && dirtNoise >= stoneNoise) {
        tiles[y][x] = TileType.Dirt;
      } else if (stoneNoise > threshold && stoneNoise >= grassNoise && stoneNoise >= dirtNoise) {
        tiles[y][x] = TileType.Stone;
      }
      // else: stays as TileType.Floor (brick)
    }
  }
}
