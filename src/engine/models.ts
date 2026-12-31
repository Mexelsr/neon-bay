import * as THREE from 'three';
import type { CharacterId, NpcKind, VehicleType } from '../game/types';

export interface VehicleRig {
  group: THREE.Group;
  wheels: THREE.Object3D[];
  frontWheelPivots: THREE.Object3D[];
  lightbarRed?: THREE.Mesh;
  lightbarBlue?: THREE.Mesh;
  mainRotor?: THREE.Object3D;
  tailRotor?: THREE.Object3D;
  searchlightCone?: THREE.Mesh;
  smokeEmitter: THREE.Object3D;
}

export interface HumanoidRig {
  group: THREE.Group;
  body: THREE.Group;
  leftLeg: THREE.Mesh;
  rightLeg: THREE.Mesh;
  leftArm: THREE.Mesh;
  rightArm: THREE.Mesh;
  weaponMesh: THREE.Group;
  torsoMesh: THREE.Mesh;
  telegraphRing?: THREE.Mesh;
}

const sharedGeo = {
  wheel: new THREE.CylinderGeometry(0.36, 0.36, 0.28, 14),
  motoWheel: new THREE.CylinderGeometry(0.34, 0.34, 0.16, 14),
  hub: new THREE.CylinderGeometry(0.18, 0.18, 0.3, 10),
  headlight: new THREE.BoxGeometry(0.34, 0.16, 0.08),
  taillight: new THREE.BoxGeometry(0.38, 0.14, 0.08),
  shadowPlane: new THREE.PlaneGeometry(1, 1),
  limb: new THREE.BoxGeometry(0.22, 0.68, 0.22),
  arm: new THREE.BoxGeometry(0.18, 0.58, 0.18),
  head: new THREE.BoxGeometry(0.36, 0.36, 0.36),
  torso: new THREE.BoxGeometry(0.56, 0.66, 0.32),
};
sharedGeo.wheel.rotateZ(Math.PI / 2);
sharedGeo.motoWheel.rotateZ(Math.PI / 2);
sharedGeo.hub.rotateZ(Math.PI / 2);
sharedGeo.shadowPlane.rotateX(-Math.PI / 2);

const sharedMat = {
  tire: new THREE.MeshStandardMaterial({ color: 0x161820, roughness: 0.88, metalness: 0.05 }),
  rim: new THREE.MeshStandardMaterial({ color: 0xcbd5e1, roughness: 0.25, metalness: 0.85 }),
  glass: new THREE.MeshStandardMaterial({
    color: 0x152238,
    roughness: 0.14,
    metalness: 0.78,
  }),
  bumper: new THREE.MeshStandardMaterial({ color: 0x1e2433, roughness: 0.72, metalness: 0.2 }),
  headlight: new THREE.MeshStandardMaterial({
    color: 0xfff7d6,
    emissive: 0xffd27a,
    emissiveIntensity: 1.5,
    roughness: 0.2,
  }),
  taillight: new THREE.MeshStandardMaterial({
    color: 0xff3b3b,
    emissive: 0xef4444,
    emissiveIntensity: 1.6,
    roughness: 0.25,
  }),
  skin: new THREE.MeshStandardMaterial({ color: 0xd9a07b, roughness: 0.75, metalness: 0.0 }),
  darkMetal: new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.35, metalness: 0.8 }),
  chrome: new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.18, metalness: 0.9 }),
  policeWhite: new THREE.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.35, metalness: 0.25 }),
  policeNavy: new THREE.MeshStandardMaterial({ color: 0x131d36, roughness: 0.4, metalness: 0.45 }),
};

function createContactShadow(
  shadowTex: THREE.Texture,
  width: number,
  depth: number,
): THREE.Mesh {
  const mat = new THREE.MeshBasicMaterial({
    map: shadowTex,
    transparent: true,
    depthWrite: false,
    opacity: 0.62,
  });
  const m = new THREE.Mesh(sharedGeo.shadowPlane, mat);
  m.scale.set(width, 1, depth);
  m.position.y = 0.03;
  return m;
}

/**
 * Builds composite 6-12 part procedural 3D vehicles (bottom-center grounded pivot).
 */
export function buildVehicleModel(
  type: VehicleType,
  paintHex: number,
  shadowTex: THREE.Texture,
): VehicleRig {
  const group = new THREE.Group();
  const wheels: THREE.Object3D[] = [];
  const frontWheelPivots: THREE.Object3D[] = [];
  const smokeEmitter = new THREE.Object3D();
  smokeEmitter.position.set(0, 1.0, 1.6);
  group.add(smokeEmitter);

  const paintMat = new THREE.MeshStandardMaterial({
    color: paintHex,
    roughness: type === 'sports' ? 0.22 : type === 'truck' ? 0.62 : 0.38,
    metalness: type === 'sports' ? 0.68 : type === 'truck' ? 0.25 : 0.45,
  });

  if (type === 'helicopter') {
    // Composite NBPD Searchlight Helicopter
    const hull = new THREE.Mesh(new THREE.BoxGeometry(2.1, 1.5, 4.4), sharedMat.policeNavy);
    hull.position.set(0, 1.4, 0.2);
    group.add(hull);

    const stripe = new THREE.Mesh(new THREE.BoxGeometry(2.16, 0.3, 4.45), sharedMat.policeWhite);
    stripe.position.set(0, 1.25, 0.2);
    group.add(stripe);

    const nose = new THREE.Mesh(new THREE.BoxGeometry(1.85, 1.15, 1.4), sharedMat.glass);
    nose.position.set(0, 1.35, 2.55);
    group.add(nose);

    const tailBoom = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.5, 4.4), sharedMat.policeNavy);
    tailBoom.position.set(0, 1.6, -3.5);
    group.add(tailBoom);

    const tailFin = new THREE.Mesh(new THREE.BoxGeometry(0.18, 1.5, 0.9), sharedMat.policeWhite);
    tailFin.position.set(0, 2.1, -5.5);
    group.add(tailFin);

    // Skids
    for (const sx of [-0.95, 0.95]) {
      const skid = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.12, 3.8), sharedMat.chrome);
      skid.position.set(sx, 0.15, 0.2);
      group.add(skid);
      for (const sz of [-0.8, 1.2]) {
        const strut = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.85, 0.1), sharedMat.darkMetal);
        strut.position.set(sx, 0.58, sz);
        group.add(strut);
      }
    }

    const mainRotor = new THREE.Group();
    mainRotor.position.set(0, 2.45, 0.2);
    const bladeA = new THREE.Mesh(new THREE.BoxGeometry(7.8, 0.06, 0.26), sharedMat.darkMetal);
    const bladeB = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.06, 7.8), sharedMat.darkMetal);
    mainRotor.add(bladeA, bladeB);
    group.add(mainRotor);

    const tailRotor = new THREE.Group();
    tailRotor.position.set(0.22, 2.2, -5.5);
    const tBlade = new THREE.Mesh(new THREE.BoxGeometry(0.06, 1.5, 0.16), sharedMat.darkMetal);
    tailRotor.add(tBlade);
    group.add(tailRotor);

    const coneGeo = new THREE.ConeGeometry(6.5, 24, 14, 1, true);
    coneGeo.translate(0, -12, 0);
    const coneMat = new THREE.MeshBasicMaterial({
      color: 0xe0f2fe,
      transparent: true,
      opacity: 0.18,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const searchlightCone = new THREE.Mesh(coneGeo, coneMat);
    searchlightCone.position.set(0, 0.6, 2.6);
    searchlightCone.rotation.x = -0.25;
    group.add(searchlightCone);

    return {
      group,
      wheels,
      frontWheelPivots,
      mainRotor,
      tailRotor,
      searchlightCone,
      smokeEmitter,
    };
  }

  if (type === 'motorbike') {
    group.add(createContactShadow(shadowTex, 1.5, 2.6));
    const frame = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.44, 1.45), paintMat);
    frame.position.set(0, 0.66, 0);
    group.add(frame);

    const tank = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.3, 0.68), paintMat);
    tank.position.set(0, 0.94, 0.25);
    group.add(tank);

    const seat = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.16, 0.68), sharedMat.bumper);
    seat.position.set(0, 0.88, -0.35);
    group.add(seat);

    const fork = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.85, 0.16), sharedMat.chrome);
    fork.position.set(0, 0.72, 0.74);
    fork.rotation.x = -0.32;
    group.add(fork);

    const bars = new THREE.Mesh(new THREE.BoxGeometry(0.82, 0.08, 0.08), sharedMat.darkMetal);
    bars.position.set(0, 1.08, 0.58);
    group.add(bars);

    const visor = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.34, 0.14), sharedMat.glass);
    visor.position.set(0, 1.02, 0.78);
    visor.rotation.x = -0.45;
    group.add(visor);

    const hl = new THREE.Mesh(sharedGeo.headlight, sharedMat.headlight);
    hl.scale.set(0.75, 0.9, 1);
    hl.position.set(0, 0.86, 0.9);
    group.add(hl);

    const tl = new THREE.Mesh(sharedGeo.taillight, sharedMat.taillight);
    tl.scale.set(0.7, 0.8, 1);
    tl.position.set(0, 0.82, -0.86);
    group.add(tl);

    const wheelZs = [0.82, -0.78];
    wheelZs.forEach((wz, idx) => {
      const pivot = new THREE.Group();
      pivot.position.set(0, 0.34, wz);
      const wheel = new THREE.Mesh(sharedGeo.motoWheel, sharedMat.tire);
      const hub = new THREE.Mesh(sharedGeo.hub, sharedMat.rim);
      hub.scale.set(0.85, 0.7, 0.85);
      wheel.add(hub);
      pivot.add(wheel);
      group.add(pivot);
      wheels.push(wheel);
      if (idx === 0) frontWheelPivots.push(pivot);
    });

    smokeEmitter.position.set(0, 0.75, 0.4);
    return { group, wheels, frontWheelPivots, smokeEmitter };
  }

  // Four-wheeled vehicles (Sedan, Sports, Truck, Police Car, Armored Van)
  const isTruck = type === 'truck';
  const isVan = type === 'armored_van';
  const isSports = type === 'sports';
  const isPolice = type === 'police_car';

  const bodyW = isTruck || isVan ? 2.35 : isSports ? 2.08 : 1.98;
  const bodyL = isTruck ? 5.6 : isVan ? 5.3 : isSports ? 4.45 : 4.35;
  const bodyH = isSports ? 0.56 : isVan ? 1.15 : isTruck ? 0.72 : 0.68;

  group.add(createContactShadow(shadowTex, bodyW * 1.35, bodyL * 1.15));

  // Primary lower chassis
  const mainBodyMat = isPolice ? sharedMat.policeNavy : isVan ? sharedMat.darkMetal : paintMat;
  const chassis = new THREE.Mesh(new THREE.BoxGeometry(bodyW, bodyH, bodyL), mainBodyMat);
  chassis.position.set(0, 0.36 + bodyH * 0.5, 0);
  chassis.castShadow = true;
  chassis.receiveShadow = true;
  group.add(chassis);

  // Police white side doors contrast
  if (isPolice) {
    const doorBand = new THREE.Mesh(
      new THREE.BoxGeometry(bodyW + 0.04, bodyH * 0.92, 1.9),
      sharedMat.policeWhite,
    );
    doorBand.position.set(0, 0.36 + bodyH * 0.5, -0.05);
    group.add(doorBand);
  }

  // Bumpers
  const frontBumper = new THREE.Mesh(
    new THREE.BoxGeometry(bodyW + 0.08, 0.28, 0.28),
    sharedMat.bumper,
  );
  frontBumper.position.set(0, 0.42, bodyL * 0.5 + 0.04);
  const rearBumper = frontBumper.clone();
  rearBumper.position.z = -bodyL * 0.5 - 0.04;
  group.add(frontBumper, rearBumper);

  // Secondary upper cabin / cargo bed
  if (isTruck) {
    const cab = new THREE.Mesh(new THREE.BoxGeometry(bodyW * 0.92, 1.05, 1.85), paintMat);
    cab.position.set(0, 0.36 + bodyH + 0.48, 1.25);
    cab.castShadow = true;
    group.add(cab);

    const windshield = new THREE.Mesh(
      new THREE.BoxGeometry(bodyW * 0.86, 0.65, 1.9),
      sharedMat.glass,
    );
    windshield.position.set(0, 0.36 + bodyH + 0.52, 1.25);
    group.add(windshield);

    const bedWallL = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.65, 3.0), sharedMat.bumper);
    bedWallL.position.set(-bodyW * 0.45, 0.36 + bodyH + 0.32, -1.2);
    const bedWallR = bedWallL.clone();
    bedWallR.position.x = bodyW * 0.45;
    const cargoCrate = new THREE.Mesh(
      new THREE.BoxGeometry(bodyW * 0.72, 0.78, 2.3),
      new THREE.MeshStandardMaterial({ color: 0xb45309, roughness: 0.78, metalness: 0.1 }),
    );
    cargoCrate.position.set(0, 0.36 + bodyH + 0.38, -1.2);
    group.add(bedWallL, bedWallR, cargoCrate);
  } else if (isVan) {
    const upperBox = new THREE.Mesh(
      new THREE.BoxGeometry(bodyW * 0.96, 1.0, bodyL * 0.84),
      sharedMat.policeNavy,
    );
    upperBox.position.set(0, 0.36 + bodyH + 0.45, -0.2);
    upperBox.castShadow = true;
    group.add(upperBox);

    const visor = new THREE.Mesh(new THREE.BoxGeometry(bodyW * 0.88, 0.48, 0.16), sharedMat.glass);
    visor.position.set(0, 0.36 + bodyH + 0.46, bodyL * 0.32);
    group.add(visor);
  } else {
    const cabW = bodyW * (isSports ? 0.84 : 0.88);
    const cabH = isSports ? 0.48 : 0.58;
    const cabL = isSports ? 1.85 : 2.15;
    const cabZ = isSports ? -0.22 : -0.15;
    const cabMat = isPolice ? sharedMat.policeWhite : paintMat;
    const cabin = new THREE.Mesh(new THREE.BoxGeometry(cabW, cabH, cabL), cabMat);
    cabin.position.set(0, 0.36 + bodyH + cabH * 0.46, cabZ);
    cabin.castShadow = true;
    group.add(cabin);

    const glassBand = new THREE.Mesh(
      new THREE.BoxGeometry(cabW + 0.04, cabH * 0.62, cabL * 0.88),
      sharedMat.glass,
    );
    glassBand.position.set(0, 0.36 + bodyH + cabH * 0.44, cabZ + 0.02);
    group.add(glassBand);

    if (isSports) {
      // Sculpted rear GT wing + side hood scoop
      const wing = new THREE.Mesh(new THREE.BoxGeometry(bodyW * 0.94, 0.08, 0.36), sharedMat.bumper);
      wing.position.set(0, 0.36 + bodyH + 0.34, -bodyL * 0.44);
      const strutL = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.34, 0.16), sharedMat.bumper);
      strutL.position.set(-0.62, 0.36 + bodyH + 0.16, -bodyL * 0.44);
      const strutR = strutL.clone();
      strutR.position.x = 0.62;
      group.add(wing, strutL, strutR);
    }
  }

  // Headlights & Taillights
  for (const sx of [-bodyW * 0.33, bodyW * 0.33]) {
    const hl = new THREE.Mesh(sharedGeo.headlight, sharedMat.headlight);
    hl.position.set(sx, 0.36 + bodyH * 0.56, bodyL * 0.5 + 0.02);
    group.add(hl);

    const tl = new THREE.Mesh(sharedGeo.taillight, sharedMat.taillight);
    tl.position.set(sx, 0.36 + bodyH * 0.58, -bodyL * 0.5 - 0.02);
    group.add(tl);
  }

  // Police flashing red/blue roof lightbar
  let lightbarRed: THREE.Mesh | undefined;
  let lightbarBlue: THREE.Mesh | undefined;
  if (isPolice || isVan) {
    const barY = isVan ? 0.36 + bodyH + 1.02 : 0.36 + bodyH + 0.64;
    const redMat = new THREE.MeshStandardMaterial({
      color: 0xff2222,
      emissive: 0xff1111,
      emissiveIntensity: 2.0,
      roughness: 0.2,
    });
    const blueMat = new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      emissive: 0x0ea5e9,
      emissiveIntensity: 2.0,
      roughness: 0.2,
    });
    lightbarRed = new THREE.Mesh(new THREE.BoxGeometry(0.54, 0.16, 0.26), redMat);
    lightbarRed.position.set(-0.3, barY, isVan ? 1.1 : -0.05);
    lightbarBlue = new THREE.Mesh(new THREE.BoxGeometry(0.54, 0.16, 0.26), blueMat);
    lightbarBlue.position.set(0.3, barY, isVan ? 1.1 : -0.05);
    group.add(lightbarRed, lightbarBlue);
  }

  // Wheels (front pair pivots for steering)
  const wheelX = bodyW * 0.5 + 0.02;
  const frontZ = bodyL * 0.31;
  const rearZ = -bodyL * 0.31;
  const wheelCoords: Array<[number, number, boolean]> = [
    [-wheelX, frontZ, true],
    [wheelX, frontZ, true],
    [-wheelX, rearZ, false],
    [wheelX, rearZ, false],
  ];

  for (const [wx, wz, isFront] of wheelCoords) {
    const pivot = new THREE.Group();
    pivot.position.set(wx, 0.36, wz);
    const wheel = new THREE.Mesh(sharedGeo.wheel, sharedMat.tire);
    const hub = new THREE.Mesh(sharedGeo.hub, sharedMat.rim);
    wheel.add(hub);
    pivot.add(wheel);
    group.add(pivot);
    wheels.push(wheel);
    if (isFront) frontWheelPivots.push(pivot);
  }

  smokeEmitter.position.set(0, 0.36 + bodyH + 0.1, bodyL * 0.36);

  return {
    group,
    wheels,
    frontWheelPivots,
    lightbarRed,
    lightbarBlue,
    smokeEmitter,
  };
}

/**
 * Builds composite 8-part low-poly humanoids for playable protagonists and NPCs
 * with bottom-center grounded pivot and animated limbs.
 */
export function buildHumanoidModel(
  jacketHex: number,
  pantsHex: number,
  shadowTex: THREE.Texture,
  role?: CharacterId | NpcKind,
): HumanoidRig {
  const group = new THREE.Group();
  const body = new THREE.Group();
  group.add(body);
  group.add(createContactShadow(shadowTex, 1.0, 1.0));

  const jacketMat = new THREE.MeshStandardMaterial({
    color: jacketHex,
    roughness: 0.65,
    metalness: role === 'swat' ? 0.3 : 0.08,
  });
  const pantsMat = new THREE.MeshStandardMaterial({
    color: pantsHex,
    roughness: 0.8,
    metalness: 0.02,
  });

  // Legs (pivoted around hips at y = 0.72)
  const leftLeg = new THREE.Mesh(sharedGeo.limb, pantsMat);
  leftLeg.position.set(-0.14, 0.36, 0);
  leftLeg.castShadow = true;
  const rightLeg = new THREE.Mesh(sharedGeo.limb, pantsMat);
  rightLeg.position.set(0.14, 0.36, 0);
  rightLeg.castShadow = true;
  body.add(leftLeg, rightLeg);

  // Torso
  const torsoMesh = new THREE.Mesh(sharedGeo.torso, jacketMat);
  torsoMesh.position.set(0, 1.04, 0);
  torsoMesh.castShadow = true;
  body.add(torsoMesh);

  // Tactical vest / collar accent for protagonists & SWAT/police
  if (role === 'rico' || role === 'swat' || role === 'officer') {
    const vest = new THREE.Mesh(
      new THREE.BoxGeometry(0.6, 0.42, 0.38),
      role === 'officer' ? sharedMat.policeNavy : sharedMat.darkMetal,
    );
    vest.position.set(0, 1.08, 0);
    body.add(vest);
  }

  // Arms
  const leftArm = new THREE.Mesh(sharedGeo.arm, jacketMat);
  leftArm.position.set(-0.39, 1.04, 0);
  const rightArm = new THREE.Mesh(sharedGeo.arm, jacketMat);
  rightArm.position.set(0.39, 1.04, 0);
  body.add(leftArm, rightArm);

  // Weapon attached to right hand
  const weaponMesh = new THREE.Group();
  const barrel = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.1, 0.44), sharedMat.darkMetal);
  barrel.position.set(0, -0.22, 0.24);
  const grip = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.18, 0.09), sharedMat.bumper);
  grip.position.set(0, -0.3, 0.08);
  weaponMesh.add(barrel, grip);
  weaponMesh.visible = false;
  rightArm.add(weaponMesh);

  // Head + distinctive headgear/accent
  const head = new THREE.Mesh(sharedGeo.head, sharedMat.skin);
  head.position.set(0, 1.56, 0);
  head.castShadow = true;
  body.add(head);

  if (role === 'dana') {
    const visor = new THREE.Mesh(
      new THREE.BoxGeometry(0.39, 0.1, 0.2),
      new THREE.MeshStandardMaterial({
        color: 0x22d3ee,
        emissive: 0x06b6d4,
        emissiveIntensity: 1.4,
        roughness: 0.15,
      }),
    );
    visor.position.set(0, 1.59, 0.12);
    body.add(visor);
  } else if (role === 'officer' || role === 'swat') {
    const helmet = new THREE.Mesh(
      new THREE.BoxGeometry(0.4, 0.18, 0.42),
      role === 'swat' ? sharedMat.darkMetal : sharedMat.policeNavy,
    );
    helmet.position.set(0, 1.72, 0.02);
    body.add(helmet);
  } else {
    const hair = new THREE.Mesh(
      new THREE.BoxGeometry(0.38, 0.12, 0.38),
      new THREE.MeshStandardMaterial({
        color: role === 'marco' ? 0x1f1916 : role === 'rico' ? 0x332d29 : 0x2c2520,
        roughness: 0.85,
      }),
    );
    hair.position.set(0, 1.75, -0.01);
    body.add(hair);
  }

  // Hostile attack telegraph ring on ground (hidden unless telegraphing)
  let telegraphRing: THREE.Mesh | undefined;
  if (role === 'officer' || role === 'swat' || role === 'dock_guard' || role === 'bank_guard') {
    const ringGeo = new THREE.RingGeometry(0.55, 0.82, 20);
    ringGeo.rotateX(-Math.PI / 2);
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0xef4444,
      transparent: true,
      opacity: 0.85,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    telegraphRing = new THREE.Mesh(ringGeo, ringMat);
    telegraphRing.position.y = 0.06;
    telegraphRing.visible = false;
    group.add(telegraphRing);
  }

  return {
    group,
    body,
    leftLeg,
    rightLeg,
    leftArm,
    rightArm,
    weaponMesh,
    torsoMesh,
    telegraphRing,
  };
}
