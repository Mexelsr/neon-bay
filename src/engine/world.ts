import * as THREE from 'three';
import { CLINICS, WORLD_LANDMARKS } from '../game/config';
import { ROAD_WIDTH, ROAD_X, ROAD_Z, groundHeightAt, type RoadGraph } from '../game/roadGraph';
import type { AABB, TrafficLightState, Vec3 } from '../game/types';
import type { ProceduralTextureSet } from './textures';

export interface TrafficLightPoleVisual {
  nsRed: THREE.Mesh;
  nsYellow: THREE.Mesh;
  nsGreen: THREE.Mesh;
  ewRed: THREE.Mesh;
  ewYellow: THREE.Mesh;
  ewGreen: THREE.Mesh;
}

export interface WorldBuildResult {
  group: THREE.Group;
  aabbs: AABB[];
  portGateMesh: THREE.Group;
  portGateAabbId: string;
  missionBeacon: THREE.Group;
  waterMesh: THREE.Mesh;
  updateTrafficLights: (state: TrafficLightState) => void;
  updateGateOpen: (openProgress: number) => void;
  setMissionBeacon: (pos: Vec3 | null, colorHex?: number) => void;
  updateAnimatedProps: (elapsed: number) => void;
}

function addBoxAabb(
  aabbs: AABB[],
  id: string,
  cx: number,
  cy: number,
  cz: number,
  w: number,
  h: number,
  d: number,
  tag: AABB['tag'] = 'building',
): void {
  aabbs.push({
    id,
    minX: cx - w * 0.5,
    maxX: cx + w * 0.5,
    minY: cy,
    maxY: cy + h,
    minZ: cz - d * 0.5,
    maxZ: cz + d * 0.5,
    tag,
  });
}

function createSunsetSkyDome(): THREE.Mesh {
  const skyGeo = new THREE.SphereGeometry(620, 28, 18);
  const skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: {
      uZenith: { value: new THREE.Color(0x161a36) },
      uMid: { value: new THREE.Color(0x4b2b5b) },
      uHorizon: { value: new THREE.Color(0xe97d4b) },
      uSunGlow: { value: new THREE.Color(0xffcf77) },
      uSunDir: { value: new THREE.Vector3(-0.78, 0.16, 0.42).normalize() },
    },
    vertexShader: `
      varying vec3 vWorldDir;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldDir = normalize(position);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform vec3 uZenith;
      uniform vec3 uMid;
      uniform vec3 uHorizon;
      uniform vec3 uSunGlow;
      uniform vec3 uSunDir;
      varying vec3 vWorldDir;
      void main() {
        vec3 d = normalize(vWorldDir);
        float h = clamp(d.y, 0.0, 1.0);
        vec3 col = mix(uHorizon, uMid, smoothstep(0.0, 0.28, h));
        col = mix(col, uZenith, smoothstep(0.24, 0.85, h));
        float sunAmt = max(dot(d, uSunDir), 0.0);
        col += uSunGlow * pow(sunAmt, 14.0) * 0.72;
        col += vec3(1.0, 0.96, 0.85) * smoothstep(0.996, 0.9992, sunAmt);
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  return new THREE.Mesh(skyGeo, skyMat);
}

export function buildNeonBayWorld(
  graph: RoadGraph,
  textures: ProceduralTextureSet,
): WorldBuildResult {
  const group = new THREE.Group();
  const aabbs: AABB[] = [];

  // 1. Coastal Sunset Sky Dome
  group.add(createSunsetSkyDome());

  // 2. Shimmering Coastal Ocean Bay extending out to sunset horizon
  const waterGeo = new THREE.PlaneGeometry(1400, 1400, 1, 1);
  waterGeo.rotateX(-Math.PI / 2);
  const waterMat = new THREE.MeshStandardMaterial({
    color: 0x1d3557,
    roughness: 0.22,
    metalness: 0.65,
    emissive: 0x261a30,
    emissiveIntensity: 0.35,
  });
  const waterMesh = new THREE.Mesh(waterGeo, waterMat);
  waterMesh.position.set(0, -1.65, 0);
  waterMesh.receiveShadow = true;
  group.add(waterMesh);

  // 3. Displaced Terrain Base Mesh matching groundHeightAt(x, z)
  const terrainW = 460;
  const terrainD = 430;
  const terrainGeo = new THREE.PlaneGeometry(terrainW, terrainD, 46, 44);
  terrainGeo.rotateX(-Math.PI / 2);
  const posAttr = terrainGeo.attributes.position;
  const colors = new Float32Array(posAttr.count * 3);
  const cDowntown = new THREE.Color(0x3a3f52);
  const cBeach = new THREE.Color(0xd2a876);
  const cPort = new THREE.Color(0x424756);
  const cHill = new THREE.Color(0x3b5944);
  const tmpColor = new THREE.Color();

  for (let i = 0; i < posAttr.count; i++) {
    const vx = posAttr.getX(i) + 12;
    const vz = posAttr.getZ(i) - 18;
    posAttr.setX(i, vx);
    posAttr.setZ(i, vz);
    let y = groundHeightAt(vx, vz);
    // Slope shoreline gracefully into the bay on West & South edges
    if (vx < -144) {
      const drop = Math.min(1, (-144 - vx) / 28);
      y -= drop * 3.0;
    }
    if (vz > 164) {
      const drop = Math.min(1, (vz - 164) / 22);
      y -= drop * 3.0;
    }
    posAttr.setY(i, y);

    if (vz < -126) {
      tmpColor.copy(cHill);
    } else if (vx < -118) {
      tmpColor.copy(cBeach);
    } else if (vz > 82 && vx > -12) {
      tmpColor.copy(cPort);
    } else {
      tmpColor.copy(cDowntown);
    }
    colors[i * 3] = tmpColor.r;
    colors[i * 3 + 1] = tmpColor.g;
    colors[i * 3 + 2] = tmpColor.b;
  }
  terrainGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  terrainGeo.computeVertexNormals();

  const terrainMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.9,
    metalness: 0.04,
  });
  const terrainMesh = new THREE.Mesh(terrainGeo, terrainMat);
  terrainMesh.receiveShadow = true;
  group.add(terrainMesh);

  // Natural Northern & Eastern Coastal Backdrop Ridges (no rectangular void walls!)
  const ridgeMat = new THREE.MeshStandardMaterial({ color: 0x2a3b34, roughness: 0.92, metalness: 0.02 });
  const ridgeSpecs: Array<[number, number, number, number, number]> = [
    [-190, -248, 120, 44, 60],
    [-60, -258, 145, 58, 65],
    [80, -255, 150, 52, 65],
    [210, -238, 110, 42, 70],
    [248, -110, 62, 34, 160],
    [252, 60, 62, 26, 170],
  ];
  for (const [rx, rz, rw, rh, rd] of ridgeSpecs) {
    const ridge = new THREE.Mesh(new THREE.ConeGeometry(Math.max(rw, rd) * 0.6, rh, 7), ridgeMat);
    ridge.position.set(rx, rh * 0.35, rz);
    ridge.scale.set(rw / Math.max(rw, rd), 1, rd / Math.max(rw, rd));
    group.add(ridge);
  }

  // 4. Asphalt Roads (offset +0.05 on Y so zero Z-fighting)
  const roadMatNS = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: textures.roadAsphalt.clone(),
    roughness: 0.82,
    metalness: 0.08,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  roadMatNS.map!.repeat.set(1, 22);
  roadMatNS.map!.needsUpdate = true;

  const roadMatEW = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: textures.roadAsphalt.clone(),
    roughness: 0.82,
    metalness: 0.08,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  roadMatEW.map!.repeat.set(1, 22);
  roadMatEW.map!.needsUpdate = true;

  // Build segmented vertical road ribbons following Hillside slope
  for (const rx of ROAD_X) {
    const zMin = -180;
    const zMax = rx === -120 ? 60 : 120;
    const segs = 24;
    const rGeo = new THREE.PlaneGeometry(ROAD_WIDTH, zMax - zMin, 1, segs);
    rGeo.rotateX(-Math.PI / 2);
    const p = rGeo.attributes.position;
    const midZ = (zMin + zMax) * 0.5;
    for (let i = 0; i < p.count; i++) {
      const worldX = rx + p.getX(i);
      const worldZ = midZ + p.getZ(i);
      p.setY(i, groundHeightAt(worldX, worldZ) + 0.06);
    }
    rGeo.computeVertexNormals();
    const rMesh = new THREE.Mesh(rGeo, roadMatNS);
    rMesh.position.set(rx, 0, midZ);
    rMesh.receiveShadow = true;
    group.add(rMesh);
  }

  for (const rz of ROAD_Z) {
    const xMin = rz === 120 ? -60 : -120;
    const xMax = 180;
    const segs = 24;
    const rGeo = new THREE.PlaneGeometry(ROAD_WIDTH, xMax - xMin, 1, segs);
    rGeo.rotateX(-Math.PI / 2);
    rGeo.rotateY(Math.PI / 2);
    const p = rGeo.attributes.position;
    const midX = (xMin + xMax) * 0.5;
    for (let i = 0; i < p.count; i++) {
      const worldX = midX + p.getX(i);
      const worldZ = rz + p.getZ(i);
      p.setY(i, groundHeightAt(worldX, worldZ) + 0.08);
    }
    rGeo.computeVertexNormals();
    const rMesh = new THREE.Mesh(rGeo, roadMatEW);
    rMesh.position.set(midX, 0, rz);
    rMesh.receiveShadow = true;
    group.add(rMesh);
  }

  // 5. Working 3D Traffic Lights at grid intersections
  const trafficPoles: TrafficLightPoleVisual[] = [];
  const poleMat = new THREE.MeshStandardMaterial({ color: 0x262c3a, roughness: 0.5, metalness: 0.6 });
  const housingMat = new THREE.MeshStandardMaterial({ color: 0x111520, roughness: 0.6 });
  const bulbGeo = new THREE.SphereGeometry(0.18, 8, 8);
  const redOffMat = new THREE.MeshStandardMaterial({ color: 0x451212, roughness: 0.4 });
  const yelOffMat = new THREE.MeshStandardMaterial({ color: 0x453512, roughness: 0.4 });
  const grnOffMat = new THREE.MeshStandardMaterial({ color: 0x123d23, roughness: 0.4 });
  const redOnMat = new THREE.MeshStandardMaterial({ color: 0xff3b3b, emissive: 0xef4444, emissiveIntensity: 2.2 });
  const yelOnMat = new THREE.MeshStandardMaterial({ color: 0xfbbf24, emissive: 0xf59e0b, emissiveIntensity: 2.2 });
  const grnOnMat = new THREE.MeshStandardMaterial({ color: 0x34d399, emissive: 0x10b981, emissiveIntensity: 2.2 });

  for (const node of graph.nodes) {
    if (!node.hasTrafficLight) continue;
    const ny = groundHeightAt(node.x, node.z);
    const poleGroup = new THREE.Group();
    poleGroup.position.set(node.x + 8.5, ny, node.z + 8.5);
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.18, 5.4, 8), poleMat);
    post.position.y = 2.7;
    const arm = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.18, 0.18), poleMat);
    arm.position.set(-1.5, 5.1, 0);
    const box = new THREE.Mesh(new THREE.BoxGeometry(0.65, 1.45, 0.65), housingMat);
    box.position.set(-2.6, 4.6, 0);
    poleGroup.add(post, arm, box);

    const makeBulb = (x: number, y: number, z: number, mat: THREE.Material) => {
      const m = new THREE.Mesh(bulbGeo, mat);
      m.position.set(x, y, z);
      poleGroup.add(m);
      return m;
    };
    const nsRed = makeBulb(-2.6, 5.02, 0.34, redOffMat);
    const nsYellow = makeBulb(-2.6, 4.6, 0.34, yelOffMat);
    const nsGreen = makeBulb(-2.6, 4.18, 0.34, grnOnMat);
    const ewRed = makeBulb(-2.94, 5.02, 0, redOnMat);
    const ewYellow = makeBulb(-2.94, 4.6, 0, yelOffMat);
    const ewGreen = makeBulb(-2.94, 4.18, 0, grnOffMat);

    trafficPoles.push({ nsRed, nsYellow, nsGreen, ewRed, ewYellow, ewGreen });
    group.add(poleGroup);
  }

  // 6. Signature Landmarks Across All 4 Districts
  const roofMat = new THREE.MeshStandardMaterial({
    color: 0x252b3b,
    roughness: 0.88,
    metalness: 0.08,
  });
  const facadeMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: textures.buildingFacade,
    roughness: 0.55,
    metalness: 0.25,
    emissive: 0xffa94d,
    emissiveMap: textures.buildingFacade,
    emissiveIntensity: 0.3,
  });
  const buildingMaterials = [facadeMat, facadeMat, roofMat, roofMat, facadeMat, facadeMat];

  // Instanced Urban Sidewalk Pads (clean 44m x 44m concrete blocks inside road grid)
  {
    const blockPadCoords: Array<[number, number]> = [];
    for (const bx of [-90, -30, 30, 90, 150]) {
      for (const bz of [-90, -30, 30, 90]) {
        if (bx === -90 && bz === 90) continue; // Beach shoreline
        blockPadCoords.push([bx, bz]);
      }
    }
    const padTex = textures.sidewalk.clone();
    padTex.repeat.set(8, 8);
    padTex.needsUpdate = true;
    const padGeo = new THREE.BoxGeometry(44, 0.22, 44);
    const padMat = new THREE.MeshStandardMaterial({
      color: 0xd8dee9,
      map: padTex,
      roughness: 0.88,
      metalness: 0.04,
    });
    const padInst = new THREE.InstancedMesh(padGeo, padMat, blockPadCoords.length);
    padInst.receiveShadow = true;
    const dummy = new THREE.Object3D();
    blockPadCoords.forEach(([bx, bz], i) => {
      dummy.position.set(bx, 0.06, bz);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      padInst.setMatrixAt(i, dummy.matrix);
    });
    padInst.instanceMatrix.needsUpdate = true;
    padInst.computeBoundingSphere();
    group.add(padInst);
  }

  // --- DOWNTOWN: Neon Bay Bank Tower (Grand Focal Landmark) ---
  {
    const bx = WORLD_LANDMARKS.bankTower.x;
    const bz = WORLD_LANDMARKS.bankTower.z;
    const podiumTex = textures.bankFacade.clone();
    podiumTex.repeat.set(2, 1);
    podiumTex.needsUpdate = true;
    const shaftTex = textures.bankFacade.clone();
    shaftTex.repeat.set(1.5, 2.5);
    shaftTex.needsUpdate = true;

    const bankPodiumMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: podiumTex,
      roughness: 0.32,
      metalness: 0.62,
      emissive: 0xf59e0b,
      emissiveMap: podiumTex,
      emissiveIntensity: 0.38,
    });
    const bankShaftMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: shaftTex,
      roughness: 0.28,
      metalness: 0.68,
      emissive: 0xf59e0b,
      emissiveMap: shaftTex,
      emissiveIntensity: 0.42,
    });
    const podiumMats = [bankPodiumMat, bankPodiumMat, roofMat, roofMat, bankPodiumMat, bankPodiumMat];
    const shaftMats = [bankShaftMat, bankShaftMat, roofMat, roofMat, bankShaftMat, bankShaftMat];

    const podium = new THREE.Mesh(new THREE.BoxGeometry(30, 10, 26), podiumMats);
    podium.position.set(bx, 5, bz);
    podium.castShadow = true;
    podium.receiveShadow = true;
    const shaft = new THREE.Mesh(new THREE.BoxGeometry(20, 32, 18), shaftMats);
    shaft.position.set(bx, 26, bz);
    shaft.castShadow = true;
    const crown = new THREE.Mesh(new THREE.BoxGeometry(13, 8, 12), podiumMats);
    crown.position.set(bx, 46, bz);
    const spire = new THREE.Mesh(
      new THREE.CylinderGeometry(0.18, 0.6, 12, 8),
      new THREE.MeshStandardMaterial({ color: 0xfbbf24, emissive: 0xf59e0b, emissiveIntensity: 1.4, metalness: 0.8, roughness: 0.2 }),
    );
    spire.position.set(bx, 56, bz);
    const goldBand = new THREE.Mesh(
      new THREE.BoxGeometry(21, 1.1, 19),
      new THREE.MeshStandardMaterial({ color: 0xfde68a, emissive: 0xf59e0b, emissiveIntensity: 1.8 }),
    );
    goldBand.position.set(bx, 42.5, bz);
    // Glowing vault entrance arch facing South (Z = -17)
    const arch = new THREE.Mesh(
      new THREE.BoxGeometry(8, 5.2, 1.8),
      new THREE.MeshStandardMaterial({ color: 0xf59e0b, emissive: 0xd97706, emissiveIntensity: 0.85, roughness: 0.3, metalness: 0.7 }),
    );
    arch.position.set(bx, 2.6, bz + 13.5);
    group.add(podium, shaft, crown, spire, goldBand, arch);
    addBoxAabb(aabbs, 'bank_tower', bx, 0, bz, 30.5, 50, 26.5, 'building');
  }

  // --- DOWNTOWN: Police HQ ---
  {
    const px = WORLD_LANDMARKS.policeStation.x;
    const pz = WORLD_LANDMARKS.policeStation.z;
    const hqBody = new THREE.Mesh(
      new THREE.BoxGeometry(28, 14, 24),
      new THREE.MeshStandardMaterial({ color: 0x26344d, roughness: 0.55, metalness: 0.3 }),
    );
    hqBody.position.set(px, 7, pz);
    hqBody.castShadow = true;
    const blueBeacon = new THREE.Mesh(
      new THREE.BoxGeometry(28.5, 1.1, 24.5),
      new THREE.MeshStandardMaterial({ color: 0x38bdf8, emissive: 0x0284c7, emissiveIntensity: 1.7 }),
    );
    blueBeacon.position.set(px, 14.2, pz);
    group.add(hqBody, blueBeacon);
    addBoxAabb(aabbs, 'police_hq', px, 0, pz, 28.5, 15, 24.5, 'building');
  }

  // --- DOWNTOWN: Civic Plaza & Glowing Fountain ---
  {
    const px = WORLD_LANDMARKS.plaza.x;
    const pz = WORLD_LANDMARKS.plaza.z;
    const pad = new THREE.Mesh(
      new THREE.BoxGeometry(34, 0.25, 34),
      new THREE.MeshStandardMaterial({ color: 0xffffff, map: textures.sidewalk, roughness: 0.85 }),
    );
    pad.position.set(px, 0.22, pz);
    const basin = new THREE.Mesh(
      new THREE.CylinderGeometry(5.2, 5.8, 0.9, 16),
      new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.6 }),
    );
    basin.position.set(px, 0.55, pz);
    const pool = new THREE.Mesh(
      new THREE.CylinderGeometry(4.5, 4.5, 0.95, 16),
      new THREE.MeshStandardMaterial({ color: 0x38bdf8, emissive: 0x0ea5e9, emissiveIntensity: 0.9, roughness: 0.15 }),
    );
    pool.position.set(px, 0.56, pz);
    const obelisk = new THREE.Mesh(
      new THREE.CylinderGeometry(0.45, 0.95, 4.2, 8),
      new THREE.MeshStandardMaterial({ color: 0xfde68a, emissive: 0xf59e0b, emissiveIntensity: 0.65, metalness: 0.7, roughness: 0.25 }),
    );
    obelisk.position.set(px, 2.5, pz);
    group.add(pad, basin, pool, obelisk);
    addBoxAabb(aabbs, 'plaza_fountain', px, 0, pz, 9.5, 4, 9.5, 'prop');
  }

  // --- DOWNTOWN: Gear Shop Building & Glowing Amber Sign ---
  {
    const sx = 30;
    const sz = 32;
    const shopMesh = new THREE.Mesh(
      new THREE.BoxGeometry(22, 8, 18),
      new THREE.MeshStandardMaterial({ color: 0x2c3347, roughness: 0.6, metalness: 0.2 }),
    );
    shopMesh.position.set(sx, 4, sz);
    shopMesh.castShadow = true;
    const sign = new THREE.Mesh(
      new THREE.BoxGeometry(12, 1.3, 0.8),
      new THREE.MeshStandardMaterial({ color: 0xfbbf24, emissive: 0xf59e0b, emissiveIntensity: 1.9 }),
    );
    sign.position.set(sx, 7.6, sz - 9.3);
    const shopZoneRing = new THREE.Mesh(
      new THREE.RingGeometry(2.1, 2.6, 24),
      new THREE.MeshBasicMaterial({ color: 0xf59e0b, side: THREE.DoubleSide, transparent: true, opacity: 0.8 }),
    );
    shopZoneRing.rotation.x = -Math.PI / 2;
    shopZoneRing.position.set(WORLD_LANDMARKS.downtownShop.x, 0.2, WORLD_LANDMARKS.downtownShop.z);
    group.add(shopMesh, sign, shopZoneRing);
    addBoxAabb(aabbs, 'downtown_shop', sx, 0, sz, 22.5, 9, 18.5, 'building');
  }

  // --- CLINICS (3 Medical Stations with glowing cross beacon) ---
  for (let i = 0; i < CLINICS.length; i++) {
    const c = CLINICS[i];
    const cx = c.pos.x + 14;
    const cz = c.pos.z;
    const clinicMesh = new THREE.Mesh(
      new THREE.BoxGeometry(18, 9, 18),
      new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.5, metalness: 0.1 }),
    );
    clinicMesh.position.set(cx, 4.5, cz);
    const crossMat = new THREE.MeshStandardMaterial({
      color: 0x34d399,
      emissive: 0x10b981,
      emissiveIntensity: 1.8,
    });
    const crossV = new THREE.Mesh(new THREE.BoxGeometry(0.9, 3.2, 0.5), crossMat);
    crossV.position.set(cx - 9.2, 6.2, cz);
    const crossH = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.9, 3.2), crossMat);
    crossH.position.set(cx - 9.2, 6.2, cz);
    group.add(clinicMesh, crossV, crossH);
    addBoxAabb(aabbs, `clinic_${i}`, cx, 0, cz, 18.5, 9.5, 18.5, 'building');
  }

  // --- BEACH STRIP: Oceanfront Boardwalk, Wooden Pier & Sunset Diner ---
  {
    const bwMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: textures.boardwalkWood,
      roughness: 0.85,
      metalness: 0.02,
    });
    const boardwalk = new THREE.Mesh(new THREE.BoxGeometry(10, 0.4, 210), bwMat);
    boardwalk.position.set(-134, 0.15, 12);
    boardwalk.receiveShadow = true;

    // Wooden Pier jutting West over the sunset bay
    const pierDeck = new THREE.Mesh(new THREE.BoxGeometry(52, 0.45, 14), bwMat);
    pierDeck.position.set(-160, 0.25, 10);
    pierDeck.receiveShadow = true;
    const pilingMat = new THREE.MeshStandardMaterial({ color: 0x4a3423, roughness: 0.9 });
    for (let px = -142; px >= -184; px -= 10) {
      for (const pz of [4.2, 15.8]) {
        const piling = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.38, 4.2, 8), pilingMat);
        piling.position.set(px, -1.5, pz);
        group.add(piling);
      }
    }
    // Glowing pier end lantern arch
    const pierLamp = new THREE.Mesh(
      new THREE.BoxGeometry(1.2, 0.8, 12),
      new THREE.MeshStandardMaterial({ color: 0xfde68a, emissive: 0xf59e0b, emissiveIntensity: 1.7 }),
    );
    pierLamp.position.set(-184, 4.2, 10);
    group.add(boardwalk, pierDeck, pierLamp);

    // Sunset Diner
    const dx = WORLD_LANDMARKS.beachDiner.x;
    const dz = WORLD_LANDMARKS.beachDiner.z;
    const dinerBody = new THREE.Mesh(
      new THREE.BoxGeometry(20, 6.2, 14),
      new THREE.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.4, metalness: 0.3 }),
    );
    dinerBody.position.set(dx, 3.1, dz);
    dinerBody.castShadow = true;
    const coralStripe = new THREE.Mesh(
      new THREE.BoxGeometry(20.6, 0.85, 14.6),
      new THREE.MeshStandardMaterial({ color: 0xfb7185, emissive: 0xf43f5e, emissiveIntensity: 1.7 }),
    );
    coralStripe.position.set(dx, 5.9, dz);
    const cyanStripe = new THREE.Mesh(
      new THREE.BoxGeometry(20.6, 0.55, 14.6),
      new THREE.MeshStandardMaterial({ color: 0x22d3ee, emissive: 0x06b6d4, emissiveIntensity: 1.8 }),
    );
    cyanStripe.position.set(dx, 4.9, dz);
    group.add(dinerBody, coralStripe, cyanStripe);
    addBoxAabb(aabbs, 'sunset_diner', dx, 0, dz, 20.5, 7, 14.5, 'building');

    // Race Start Arch along Beach Strip
    const archMat = new THREE.MeshStandardMaterial({ color: 0x22d3ee, emissive: 0x06b6d4, emissiveIntensity: 1.4 });
    const postL = new THREE.Mesh(new THREE.BoxGeometry(0.6, 7, 0.6), poleMat);
    postL.position.set(-128, 3.5, -12);
    const postR = postL.clone();
    postR.position.x = -112;
    const topBar = new THREE.Mesh(new THREE.BoxGeometry(16.6, 0.8, 0.8), archMat);
    topBar.position.set(-120, 7.1, -12);
    group.add(postL, postR, topBar);
  }

  // --- INDUSTRIAL PORT: Gantry Cranes, Warehouses, Containers & Animated Security Gate ---
  const craneBeacons: THREE.Mesh[] = [];
  {
    const craneMat = new THREE.MeshStandardMaterial({ color: 0xd97706, roughness: 0.55, metalness: 0.5 });
    const beaconMat = new THREE.MeshStandardMaterial({
      color: 0xfbbf24,
      emissive: 0xf59e0b,
      emissiveIntensity: 2.2,
    });
    for (const cx of [30, 95, 155]) {
      const cz = 156;
      const legL = new THREE.Mesh(new THREE.BoxGeometry(1.4, 24, 1.4), craneMat);
      legL.position.set(cx - 5, 12, cz);
      const legR = legL.clone();
      legR.position.x = cx + 5;
      const beam = new THREE.Mesh(new THREE.BoxGeometry(14, 1.8, 22), craneMat);
      beam.position.set(cx, 24.2, cz + 2);
      const cabin = new THREE.Mesh(new THREE.BoxGeometry(4, 3, 4), sharedMatDark());
      cabin.position.set(cx, 21.5, cz + 4);
      const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.65, 10, 10), beaconMat);
      beacon.position.set(cx, 25.8, cz);
      craneBeacons.push(beacon);
      group.add(legL, legR, beam, cabin, beacon);
      addBoxAabb(aabbs, `crane_l_${cx}`, cx - 5, 0, cz, 2.2, 24, 2.2, 'prop');
      addBoxAabb(aabbs, `crane_r_${cx}`, cx + 5, 0, cz, 2.2, 24, 2.2, 'prop');
    }

    // Warehouses
    const whMat = new THREE.MeshStandardMaterial({ color: 0x3b4459, roughness: 0.72, metalness: 0.35 });
    const wh1 = new THREE.Mesh(new THREE.BoxGeometry(26, 10, 22), whMat);
    wh1.position.set(22, 5, 125);
    const wh2 = new THREE.Mesh(new THREE.BoxGeometry(26, 10, 22), whMat);
    wh2.position.set(148, 5, 125);
    group.add(wh1, wh2);
    addBoxAabb(aabbs, 'port_wh_1', 22, 0, 125, 26.5, 10, 22.5, 'building');
    addBoxAabb(aabbs, 'port_wh_2', 148, 0, 125, 26.5, 10, 22.5, 'building');

    // Port Perimeter Fence (with gap at Security Gate X=60, Z=92)
    const fenceMat = new THREE.MeshStandardMaterial({ color: 0x475569, roughness: 0.65, metalness: 0.55 });
    const fenceLeft = new THREE.Mesh(new THREE.BoxGeometry(58, 3.6, 0.8), fenceMat);
    fenceLeft.position.set(21, 1.8, 92);
    const fenceRight = new THREE.Mesh(new THREE.BoxGeometry(108, 3.6, 0.8), fenceMat);
    fenceRight.position.set(124, 1.8, 92);
    group.add(fenceLeft, fenceRight);
    addBoxAabb(aabbs, 'port_fence_l', 21, 0, 92, 58, 4, 1.4, 'building');
    addBoxAabb(aabbs, 'port_fence_r', 124, 0, 92, 108, 4, 1.4, 'building');

    // Glowing Cyan Hack Console next to Gate (for Dana in Port Run)
    const consolePost = new THREE.Mesh(new THREE.BoxGeometry(1.1, 1.9, 0.8), sharedMatDark());
    consolePost.position.set(WORLD_LANDMARKS.portGateConsole.x, 0.95, WORLD_LANDMARKS.portGateConsole.z);
    const screen = new THREE.Mesh(
      new THREE.BoxGeometry(0.85, 0.55, 0.1),
      new THREE.MeshStandardMaterial({ color: 0x22d3ee, emissive: 0x06b6d4, emissiveIntensity: 2.0 }),
    );
    screen.position.set(WORLD_LANDMARKS.portGateConsole.x, 1.35, WORLD_LANDMARKS.portGateConsole.z - 0.42);
    group.add(consolePost, screen);

    // Instanced Shipping Containers
    const containerGeo = new THREE.BoxGeometry(3.2, 3.0, 8.0);
    const containerMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: textures.containerMetal,
      roughness: 0.62,
      metalness: 0.45,
    });
    const containerSpecs: Array<[number, number, number, number]> = [
      [42, 1.5, 138, 0xb91c1c],
      [46, 1.5, 138, 0x0369a1],
      [44, 4.5, 138, 0xd97706],
      [115, 1.5, 136, 0x0f766e],
      [119, 1.5, 136, 0xb45309],
      [117, 4.5, 136, 0x1e40af],
      [70, 1.5, 146, 0x991b1b],
      [128, 1.5, 108, 0x0369a1],
    ];
    const contInst = new THREE.InstancedMesh(containerGeo, containerMat, containerSpecs.length);
    const dummy = new THREE.Object3D();
    const col = new THREE.Color();
    containerSpecs.forEach(([cx, cy, cz, hex], idx) => {
      dummy.position.set(cx, cy, cz);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      contInst.setMatrixAt(idx, dummy.matrix);
      contInst.setColorAt(idx, col.setHex(hex));
      if (cy < 2) {
        addBoxAabb(aabbs, `container_${idx}`, cx, 0, cz, 3.4, 6, 8.2, 'prop');
      }
    });
    contInst.instanceMatrix.needsUpdate = true;
    if (contInst.instanceColor) contInst.instanceColor.needsUpdate = true;
    contInst.computeBoundingSphere();
    group.add(contInst);
  }

  // Animated Port Security Gate (opens when Dana hacks it)
  const portGateMesh = new THREE.Group();
  const portGateAabbId = 'port_security_gate';
  {
    const gateBar = new THREE.Mesh(
      new THREE.BoxGeometry(19.5, 3.6, 0.9),
      new THREE.MeshStandardMaterial({ color: 0xef4444, roughness: 0.45, metalness: 0.55 }),
    );
    gateBar.position.set(0, 1.8, 0);
    const stripe = new THREE.Mesh(
      new THREE.BoxGeometry(19.6, 0.55, 0.96),
      new THREE.MeshStandardMaterial({ color: 0xfbbf24, emissive: 0xf59e0b, emissiveIntensity: 1.2 }),
    );
    stripe.position.set(0, 2.7, 0);
    portGateMesh.add(gateBar, stripe);
    portGateMesh.position.set(60, 0, 92);
    group.add(portGateMesh);
    addBoxAabb(aabbs, portGateAabbId, 60, 0, 92, 19.8, 4, 1.6, 'gate');
  }

  // --- HILLSIDE: Mansions, Lookout, Starter Safehouse & Extra Villa Safehouse ---
  {
    const mansionMat = new THREE.MeshStandardMaterial({ color: 0xe7dfd5, roughness: 0.55, metalness: 0.1 });
    const glowWinMat = new THREE.MeshStandardMaterial({
      color: 0xfde68a,
      emissive: 0xf59e0b,
      emissiveIntensity: 1.35,
      roughness: 0.2,
    });
    const villas: Array<{ id: string; x: number; z: number; accent: number }> = [
      { id: 'starter_safehouse', x: -144, z: -162, accent: 0xf59e0b },
      { id: 'hillside_mansion_w', x: -75, z: -198, accent: 0xfb923c },
      { id: 'hillside_mansion_e', x: 75, z: -198, accent: 0x38bdf8 },
      { id: 'extra_safehouse', x: 144, z: -162, accent: 0x22d3ee },
    ];
    for (const v of villas) {
      const vy = groundHeightAt(v.x, v.z);
      const base = new THREE.Mesh(new THREE.BoxGeometry(20, 6.2, 14), mansionMat);
      base.position.set(v.x, vy + 3.1, v.z);
      base.castShadow = true;
      const upper = new THREE.Mesh(new THREE.BoxGeometry(14, 4.2, 10), mansionMat);
      upper.position.set(v.x + 1.5, vy + 7.8, v.z - 1);
      const glass = new THREE.Mesh(new THREE.BoxGeometry(16, 2.2, 0.3), glowWinMat);
      glass.position.set(v.x, vy + 3.2, v.z + 7.05);
      const roofTrim = new THREE.Mesh(
        new THREE.BoxGeometry(21, 0.45, 15),
        new THREE.MeshStandardMaterial({ color: v.accent, emissive: v.accent, emissiveIntensity: 0.9 }),
      );
      roofTrim.position.set(v.x, vy + 6.3, v.z);
      group.add(base, upper, glass, roofTrim);
      addBoxAabb(aabbs, v.id, v.x, vy, v.z, 20.5, 12, 14.5, 'building');
    }

    // Hillside Lookout Terrace
    const lx = WORLD_LANDMARKS.hillsideLookout.x;
    const lz = WORLD_LANDMARKS.hillsideLookout.z;
    const ly = groundHeightAt(lx, lz);
    const terrace = new THREE.Mesh(
      new THREE.CylinderGeometry(12, 13, 1.2, 16),
      new THREE.MeshStandardMaterial({ color: 0x64748b, roughness: 0.75 }),
    );
    terrace.position.set(lx, ly + 0.3, lz);
    const rail = new THREE.Mesh(
      new THREE.TorusGeometry(11.4, 0.28, 8, 24, Math.PI),
      new THREE.MeshStandardMaterial({ color: 0xfde68a, emissive: 0xf59e0b, emissiveIntensity: 0.7 }),
    );
    rail.rotation.x = Math.PI / 2;
    rail.position.set(lx, ly + 1.4, lz);
    group.add(terrace, rail);
  }

  // 7. Instanced City Fill Buildings (respecting road corridors & landmark parcels!)
  {
    const blockCenters: Array<{ x: number; z: number; h: number; w: number; d: number; tint: number }> = [];
    const reserved = [
      { x: 90, z: -30, r: 30 }, // Bank Tower
      { x: 150, z: 30, r: 28 }, // Police HQ
      { x: 30, z: -30, r: 28 }, // Civic Plaza
      { x: 30, z: 30, r: 25 }, // Downtown Shop
      { x: 150, z: -90, r: 26 }, // Downtown Clinic
      { x: -90, z: -90, r: 26 }, // Beach Clinic
      { x: -90, z: 30, r: 25 }, // Sunset Diner
      { x: 150, z: 90, r: 28 }, // Harbor Clinic
    ];

    const colCenters = [-90, -30, 30, 90, 150];
    const rowCenters = [-90, -30, 30];

    for (let ri = 0; ri < rowCenters.length; ri++) {
      for (let ci = 0; ci < colCenters.length; ci++) {
        const bx = colCenters[ci];
        const bz = rowCenters[ri];
        if (reserved.some((res) => Math.hypot(res.x - bx, res.z - bz) < res.r)) continue;
        const hash = Math.abs((ri * 17 + ci * 31) % 11);
        const isDowntown = bx >= 0;
        const h = isDowntown ? 14 + hash * 2.4 : 8 + (hash % 5) * 2.1;
        const w = 24 + (hash % 3) * 3;
        const d = 22 + ((hash + 1) % 3) * 3;
        const palette = [0x475569, 0x52526b, 0x645b6e, 0x3b4d63, 0x6b5b59];
        blockCenters.push({
          x: bx,
          z: bz,
          h,
          w,
          d,
          tint: palette[hash % palette.length],
        });
      }
    }

    const bGeo = new THREE.BoxGeometry(1, 1, 1);
    const bInst = new THREE.InstancedMesh(bGeo, buildingMaterials, blockCenters.length);
    bInst.castShadow = true;
    bInst.receiveShadow = true;
    const dummy = new THREE.Object3D();
    const c = new THREE.Color();
    blockCenters.forEach((b, i) => {
      const y = groundHeightAt(b.x, b.z);
      dummy.position.set(b.x, y + b.h * 0.5, b.z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(b.w, b.h, b.d);
      dummy.updateMatrix();
      bInst.setMatrixAt(i, dummy.matrix);
      bInst.setColorAt(i, c.setHex(b.tint));
      addBoxAabb(aabbs, `bldg_${i}`, b.x, y, b.z, b.w + 0.5, b.h, b.d + 0.5, 'building');
    });
    bInst.instanceMatrix.needsUpdate = true;
    if (bInst.instanceColor) bInst.instanceColor.needsUpdate = true;
    bInst.computeBoundingSphere();
    group.add(bInst);
  }

  // 8. Instanced Coastal Palms, Hillside Pines & Glowing Streetlights
  {
    const treePositions: Array<{ x: number; z: number; scale: number; isPalm: boolean }> = [];
    // Palm boulevard along Beach Strip & Civic Plaza
    for (let z = -105; z <= 105; z += 22) {
      treePositions.push({ x: -129, z, scale: 0.92 + ((Math.abs(z) % 5) * 0.06), isPalm: true });
      if (Math.abs(z % 60) > 12) {
        treePositions.push({ x: -108, z, scale: 0.88 + ((Math.abs(z) % 4) * 0.07), isPalm: true });
      }
    }
    // Hillside Pines
    for (let x = -170; x <= 170; x += 26) {
      if (Math.abs(x) < 18) continue;
      treePositions.push({ x, z: -144, scale: 1.0 + ((Math.abs(x) % 3) * 0.12), isPalm: false });
      treePositions.push({ x: x + 8, z: -206, scale: 1.15, isPalm: false });
    }

    const trunkGeo = new THREE.CylinderGeometry(0.22, 0.36, 5.2, 7);
    const trunkMat = new THREE.MeshStandardMaterial({ color: 0x6b4f3a, roughness: 0.9 });
    const crownGeo = new THREE.ConeGeometry(2.4, 3.6, 7);
    const crownMat = new THREE.MeshStandardMaterial({ color: 0x2f6b47, roughness: 0.82 });

    const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, treePositions.length);
    const crowns = new THREE.InstancedMesh(crownGeo, crownMat, treePositions.length);
    const dummy = new THREE.Object3D();
    const col = new THREE.Color();

    treePositions.forEach((t, idx) => {
      const y = groundHeightAt(t.x, t.z);
      dummy.position.set(t.x, y + 2.6 * t.scale, t.z);
      dummy.rotation.set(0, idx * 0.9, t.isPalm ? 0.08 : 0);
      dummy.scale.set(t.scale, t.scale, t.scale);
      dummy.updateMatrix();
      trunks.setMatrixAt(idx, dummy.matrix);

      dummy.position.set(t.x + (t.isPalm ? 0.25 : 0), y + 5.6 * t.scale, t.z);
      dummy.scale.set(t.scale * (t.isPalm ? 1.15 : 0.95), t.scale * (t.isPalm ? 0.65 : 1.35), t.scale * (t.isPalm ? 1.15 : 0.95));
      dummy.updateMatrix();
      crowns.setMatrixAt(idx, dummy.matrix);
      crowns.setColorAt(idx, col.setHex(t.isPalm ? 0x3b7a4a : 0x244d38));
    });
    trunks.instanceMatrix.needsUpdate = true;
    crowns.instanceMatrix.needsUpdate = true;
    if (crowns.instanceColor) crowns.instanceColor.needsUpdate = true;
    trunks.computeBoundingSphere();
    crowns.computeBoundingSphere();
    group.add(trunks, crowns);

    // Instanced Streetlight Poles + Warm Sodium Glow Bulbs
    const lampCoords: Array<[number, number]> = [];
    for (const rx of [-120, -60, 0, 60, 120]) {
      for (const rz of [-150, -90, -30, 30, 90]) {
        if (rx === -120 && rz > 60) continue;
        lampCoords.push([rx + 8.5, rz]);
      }
    }
    const lPoleGeo = new THREE.CylinderGeometry(0.1, 0.14, 6.2, 6);
    const lBulbGeo = new THREE.SphereGeometry(0.32, 8, 8);
    const lBulbMat = new THREE.MeshStandardMaterial({
      color: 0xffedd5,
      emissive: 0xf59e0b,
      emissiveIntensity: 2.0,
    });
    const lPoles = new THREE.InstancedMesh(lPoleGeo, poleMat, lampCoords.length);
    const lBulbs = new THREE.InstancedMesh(lBulbGeo, lBulbMat, lampCoords.length);
    lampCoords.forEach(([lx, lz], idx) => {
      const y = groundHeightAt(lx, lz);
      dummy.position.set(lx, y + 3.1, lz);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      lPoles.setMatrixAt(idx, dummy.matrix);
      dummy.position.set(lx - 0.6, y + 6.1, lz);
      dummy.updateMatrix();
      lBulbs.setMatrixAt(idx, dummy.matrix);
    });
    lPoles.instanceMatrix.needsUpdate = true;
    lBulbs.instanceMatrix.needsUpdate = true;
    lPoles.computeBoundingSphere();
    lBulbs.computeBoundingSphere();
    group.add(lPoles, lBulbs);
  }

  // 9. Dynamic 3D Mission / Side-Job Objective Beacon
  const missionBeacon = new THREE.Group();
  const beaconBeamMat = new THREE.MeshBasicMaterial({
    color: 0xf59e0b,
    transparent: true,
    opacity: 0.28,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const beaconBeam = new THREE.Mesh(new THREE.CylinderGeometry(1.4, 2.2, 42, 16, 1, true), beaconBeamMat);
  beaconBeam.position.y = 21;
  const beaconRingMat = new THREE.MeshBasicMaterial({
    color: 0xfbbf24,
    transparent: true,
    opacity: 0.9,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const beaconRing = new THREE.Mesh(new THREE.RingGeometry(2.2, 3.0, 24), beaconRingMat);
  beaconRing.rotation.x = -Math.PI / 2;
  beaconRing.position.y = 0.14;
  missionBeacon.add(beaconBeam, beaconRing);
  missionBeacon.visible = false;
  group.add(missionBeacon);

  const updateTrafficLights = (state: TrafficLightState) => {
    for (const p of trafficPoles) {
      p.nsRed.material = state.nsPhase === 'red' ? redOnMat : redOffMat;
      p.nsYellow.material = state.nsPhase === 'yellow' ? yelOnMat : yelOffMat;
      p.nsGreen.material = state.nsPhase === 'green' ? grnOnMat : grnOffMat;
      p.ewRed.material = state.ewPhase === 'red' ? redOnMat : redOffMat;
      p.ewYellow.material = state.ewPhase === 'yellow' ? yelOnMat : yelOffMat;
      p.ewGreen.material = state.ewPhase === 'green' ? grnOnMat : grnOffMat;
    }
  };

  const updateGateOpen = (openProgress: number) => {
    const t = Math.max(0, Math.min(1, openProgress));
    portGateMesh.position.x = 60 + t * 18.5;
  };

  const setMissionBeacon = (pos: Vec3 | null, colorHex = 0xf59e0b) => {
    if (!pos) {
      missionBeacon.visible = false;
      return;
    }
    missionBeacon.visible = true;
    missionBeacon.position.set(pos.x, groundHeightAt(pos.x, pos.z), pos.z);
    beaconBeamMat.color.setHex(colorHex);
    beaconRingMat.color.setHex(colorHex);
  };

  const updateAnimatedProps = (elapsed: number) => {
    if (missionBeacon.visible) {
      const s = 1 + Math.sin(elapsed * 4) * 0.12;
      beaconRing.scale.set(s, s, 1);
    }
    // Gentle bay water shimmer
    waterMesh.position.y = -1.65 + Math.sin(elapsed * 0.9) * 0.08;
    // Aviation hazard flash on Port Gantry Cranes
    const flash = Math.sin(elapsed * 3.5) > 0 ? 2.4 : 0.4;
    for (const b of craneBeacons) {
      (b.material as THREE.MeshStandardMaterial).emissiveIntensity = flash;
    }
  };

  return {
    group,
    aabbs,
    portGateMesh,
    portGateAabbId,
    missionBeacon,
    waterMesh,
    updateTrafficLights,
    updateGateOpen,
    setMissionBeacon,
    updateAnimatedProps,
  };
}

function sharedMatDark(): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.45, metalness: 0.6 });
}
