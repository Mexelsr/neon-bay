import type { RoadEdge, RoadNode, TrafficLightState, Vec3 } from './types';

export const ROAD_X = [-120, -60, 0, 60, 120, 180] as const;
export const ROAD_Z = [-180, -120, -60, 0, 60, 120] as const;
export const ROAD_WIDTH = 14;
export const LANE_OFFSET = 3.2;

/**
 * Deterministic terrain elevation across Neon Bay:
 * - Flat coastal Downtown, Beach Strip, and Industrial Port (y = 0)
 * - Smooth Hillside climb north of Z = -128 rising to scenic overlook plateau (y = 11.5)
 */
export function groundHeightAt(x: number, z: number): number {
  if (z >= -128) return 0;
  const climbT = Math.min(1, Math.max(0, (-128 - z) / 56));
  const smooth = climbT * climbT * (3 - 2 * climbT);
  const ridgeBonus = Math.exp(-((x * x) / (95 * 95))) * 1.4 * smooth;
  return smooth * 11.0 + ridgeBonus;
}

export interface RoadGraph {
  nodes: RoadNode[];
  edges: RoadEdge[];
  getNode: (id: number) => RoadNode | undefined;
  getOutgoingEdges: (nodeId: number) => RoadEdge[];
  findNearestNode: (x: number, z: number) => RoadNode;
  findShortestPath: (startNodeId: number, goalNodeId: number) => number[];
  isOnRoad: (x: number, z: number) => boolean;
}

export function createRoadGraph(): RoadGraph {
  const nodes: RoadNode[] = [];
  const nodeGrid = new Map<string, number>();

  // Build 6x6 intersection grid across all 4 districts
  let nextId = 0;
  for (let zi = 0; zi < ROAD_Z.length; zi++) {
    for (let xi = 0; xi < ROAD_X.length; xi++) {
      const x = ROAD_X[xi];
      const z = ROAD_Z[zi];
      // Keep Beach Strip south-west ocean clear (skip x=-120, z=120 over bay water)
      if (x === -120 && z === 120) continue;
      const hasTrafficLight =
        z >= -120 &&
        z <= 60 &&
        x >= -120 &&
        x <= 120 &&
        (xi + zi) % 2 === 0;
      nodes.push({
        id: nextId,
        x,
        z,
        hasTrafficLight,
        neighbors: [],
      });
      nodeGrid.set(`${xi},${zi}`, nextId);
      nextId++;
    }
  }

  const edges: RoadEdge[] = [];
  const outgoing = new Map<number, RoadEdge[]>();

  const addBidirectional = (aId: number, bId: number) => {
    const a = nodes[aId];
    const b = nodes[bId];
    if (!a || !b) return;
    a.neighbors.push(bId);
    b.neighbors.push(aId);

    const makeEdge = (from: RoadNode, to: RoadNode) => {
      const dx = to.x - from.x;
      const dz = to.z - from.z;
      const length = Math.hypot(dx, dz);
      const axis: 'ns' | 'ew' = Math.abs(dz) > Math.abs(dx) ? 'ns' : 'ew';
      // Right-hand driving lane offset relative to travel direction
      const dirX = dx / length;
      const dirZ = dz / length;
      // Right vector of (dirX, dirZ) in XZ plane is (-dirZ, dirX)
      const laneOffsetX = -dirZ * LANE_OFFSET;
      const laneOffsetZ = dirX * LANE_OFFSET;
      const edge: RoadEdge = {
        id: edges.length,
        from: from.id,
        to: to.id,
        dx,
        dz,
        length,
        axis,
        laneOffsetX,
        laneOffsetZ,
      };
      edges.push(edge);
      const list = outgoing.get(from.id) ?? [];
      list.push(edge);
      outgoing.set(from.id, list);
    };

    makeEdge(a, b);
    makeEdge(b, a);
  };

  for (let zi = 0; zi < ROAD_Z.length; zi++) {
    for (let xi = 0; xi < ROAD_X.length; xi++) {
      const id = nodeGrid.get(`${xi},${zi}`);
      if (id === undefined) continue;
      const eastId = nodeGrid.get(`${xi + 1},${zi}`);
      if (eastId !== undefined) addBidirectional(id, eastId);
      const southId = nodeGrid.get(`${xi},${zi + 1}`);
      if (southId !== undefined) addBidirectional(id, southId);
    }
  }

  const getNode = (id: number) => nodes[id];
  const getOutgoingEdges = (nodeId: number) => outgoing.get(nodeId) ?? [];

  const findNearestNode = (x: number, z: number): RoadNode => {
    let best = nodes[0];
    let bestDist = Infinity;
    for (const n of nodes) {
      const d = (n.x - x) * (n.x - x) + (n.z - z) * (n.z - z);
      if (d < bestDist) {
        bestDist = d;
        best = n;
      }
    }
    return best;
  };

  const findShortestPath = (startNodeId: number, goalNodeId: number): number[] => {
    if (startNodeId === goalNodeId) return [startNodeId];
    const dist = new Float64Array(nodes.length).fill(Infinity);
    const prev = new Int32Array(nodes.length).fill(-1);
    const visited = new Uint8Array(nodes.length);
    dist[startNodeId] = 0;

    for (let iter = 0; iter < nodes.length; iter++) {
      let u = -1;
      let minD = Infinity;
      for (let i = 0; i < nodes.length; i++) {
        if (!visited[i] && dist[i] < minD) {
          minD = dist[i];
          u = i;
        }
      }
      if (u === -1 || u === goalNodeId) break;
      visited[u] = 1;
      for (const edge of getOutgoingEdges(u)) {
        const alt = dist[u] + edge.length;
        if (alt < dist[edge.to]) {
          dist[edge.to] = alt;
          prev[edge.to] = u;
        }
      }
    }

    if (prev[goalNodeId] === -1) return [startNodeId];
    const path: number[] = [];
    let curr = goalNodeId;
    while (curr !== -1) {
      path.push(curr);
      curr = prev[curr];
    }
    path.reverse();
    return path;
  };

  const isOnRoad = (x: number, z: number): boolean => {
    const half = ROAD_WIDTH * 0.5 + 1;
    for (const rx of ROAD_X) {
      if (Math.abs(x - rx) <= half && z >= -187 && z <= 127) {
        if (rx === -120 && z > 67) continue;
        return true;
      }
    }
    for (const rz of ROAD_Z) {
      if (Math.abs(z - rz) <= half && x >= -127 && x <= 187) {
        if (rz === 120 && x < -67) continue;
        return true;
      }
    }
    return false;
  };

  return {
    nodes,
    edges,
    getNode,
    getOutgoingEdges,
    findNearestNode,
    findShortestPath,
    isOnRoad,
  };
}

/**
 * Computes global synchronized intersection traffic light phases (18s full cycle).
 */
export function evaluateTrafficLights(elapsedSeconds: number): TrafficLightState {
  const cycle = ((elapsedSeconds % 18) + 18) % 18;
  // 0-7: NS green, EW red
  // 7-9: NS yellow, EW red
  // 9-16: NS red, EW green
  // 16-18: NS red, EW yellow
  if (cycle < 7) {
    return { cycleTime: cycle, nsPhase: 'green', ewPhase: 'red' };
  }
  if (cycle < 9) {
    return { cycleTime: cycle, nsPhase: 'yellow', ewPhase: 'red' };
  }
  if (cycle < 16) {
    return { cycleTime: cycle, nsPhase: 'red', ewPhase: 'green' };
  }
  return { cycleTime: cycle, nsPhase: 'red', ewPhase: 'yellow' };
}

export function getEdgePoint(graph: RoadGraph, edge: RoadEdge, t: number): Vec3 {
  const from = graph.nodes[edge.from];
  const x = from.x + edge.dx * t + edge.laneOffsetX;
  const z = from.z + edge.dz * t + edge.laneOffsetZ;
  return { x, y: groundHeightAt(x, z), z };
}
