import * as THREE from 'three';

export interface ProceduralTextureSet {
  roadAsphalt: THREE.CanvasTexture;
  sidewalk: THREE.CanvasTexture;
  buildingFacade: THREE.CanvasTexture;
  bankFacade: THREE.CanvasTexture;
  containerMetal: THREE.CanvasTexture;
  boardwalkWood: THREE.CanvasTexture;
  contactShadow: THREE.CanvasTexture;
  dispose: () => void;
}

function finalizeTexture(
  canvas: HTMLCanvasElement,
  anisotropy: number,
  repeatX = 1,
  repeatY = 1,
  isColor = true,
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  if (isColor) {
    tex.colorSpace = THREE.SRGBColorSpace;
  }
  tex.anisotropy = Math.max(1, anisotropy);
  tex.needsUpdate = true;
  return tex;
}

export function createProceduralTextures(maxAnisotropy: number): ProceduralTextureSet {
  // 1. Asphalt Road Texture (double yellow center stripe + subtle aggregate grain)
  const roadCanvas = document.createElement('canvas');
  roadCanvas.width = 256;
  roadCanvas.height = 256;
  const rctx = roadCanvas.getContext('2d')!;
  rctx.fillStyle = '#252834';
  rctx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 1600; i++) {
    const x = (i * 73) % 256;
    const y = (i * 137) % 256;
    const v = 30 + ((i * 19) % 22);
    rctx.fillStyle = `rgb(${v},${v + 2},${v + 8})`;
    rctx.fillRect(x, y, 2, 2);
  }
  // Subtle shoulder lines
  rctx.fillStyle = 'rgba(226, 232, 240, 0.5)';
  rctx.fillRect(10, 0, 4, 256);
  rctx.fillRect(242, 0, 4, 256);
  // Warm amber center double stripes
  rctx.fillStyle = '#e6a832';
  rctx.fillRect(122, 0, 4, 256);
  rctx.fillRect(130, 0, 4, 256);
  const roadAsphalt = finalizeTexture(roadCanvas, maxAnisotropy, 1, 1);

  // 2. Sidewalk Concrete Grid
  const swCanvas = document.createElement('canvas');
  swCanvas.width = 128;
  swCanvas.height = 128;
  const swctx = swCanvas.getContext('2d')!;
  swctx.fillStyle = '#535869';
  swctx.fillRect(0, 0, 128, 128);
  swctx.strokeStyle = '#3f4454';
  swctx.lineWidth = 2;
  for (let i = 0; i <= 128; i += 32) {
    swctx.beginPath();
    swctx.moveTo(i, 0);
    swctx.lineTo(i, 128);
    swctx.stroke();
    swctx.beginPath();
    swctx.moveTo(0, i);
    swctx.lineTo(128, i);
    swctx.stroke();
  }
  const sidewalk = finalizeTexture(swCanvas, maxAnisotropy, 1, 1);

  // 3. Evening Building Facade (warm sunset lit & unlit windows)
  const bCanvas = document.createElement('canvas');
  bCanvas.width = 256;
  bCanvas.height = 256;
  const bctx = bCanvas.getContext('2d')!;
  bctx.fillStyle = '#31374d';
  bctx.fillRect(0, 0, 256, 256);
  const cols = 8;
  const rows = 8;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const hash = ((r * 31 + c * 17) ^ (r * 7)) % 13;
      const lit = hash < 5;
      const warm = hash % 2 === 0;
      bctx.fillStyle = lit
        ? warm
          ? '#fbbf5b'
          : '#7dd3fc'
        : '#1e2233';
      bctx.fillRect(c * 32 + 6, r * 32 + 7, 20, 18);
    }
  }
  const buildingFacade = finalizeTexture(bCanvas, maxAnisotropy, 1, 1);

  // 4. Bank Tower Signature Glass & Gold Mullion Facade
  const bankCanvas = document.createElement('canvas');
  bankCanvas.width = 256;
  bankCanvas.height = 256;
  const bkctx = bankCanvas.getContext('2d')!;
  bkctx.fillStyle = '#1b2238';
  bkctx.fillRect(0, 0, 256, 256);
  for (let r = 0; r < 10; r++) {
    const y = r * 25.6;
    bkctx.fillStyle = r % 3 === 0 ? '#f59e0b' : '#334155';
    bkctx.fillRect(0, y, 256, 3);
    for (let c = 0; c < 8; c++) {
      const lit = (r * 5 + c * 3) % 7 < 4;
      bkctx.fillStyle = lit ? '#fde68a' : '#263452';
      bkctx.fillRect(c * 32 + 4, y + 5, 24, 17);
    }
  }
  const bankFacade = finalizeTexture(bankCanvas, maxAnisotropy, 1, 2);

  // 5. Industrial Port Corrugated Container Steel
  const cCanvas = document.createElement('canvas');
  cCanvas.width = 128;
  cCanvas.height = 128;
  const cctx = cCanvas.getContext('2d')!;
  cctx.fillStyle = '#cbd5e1';
  cctx.fillRect(0, 0, 128, 128);
  for (let x = 0; x < 128; x += 8) {
    cctx.fillStyle = x % 16 === 0 ? 'rgba(15,23,42,0.22)' : 'rgba(255,255,255,0.16)';
    cctx.fillRect(x, 0, 4, 128);
  }
  const containerMetal = finalizeTexture(cCanvas, maxAnisotropy, 2, 1);

  // 6. Beach Boardwalk Wood Planks
  const wCanvas = document.createElement('canvas');
  wCanvas.width = 128;
  wCanvas.height = 128;
  const wctx = wCanvas.getContext('2d')!;
  wctx.fillStyle = '#8b6343';
  wctx.fillRect(0, 0, 128, 128);
  for (let y = 0; y < 128; y += 16) {
    wctx.fillStyle = y % 32 === 0 ? '#9c714e' : '#7a5538';
    wctx.fillRect(0, y, 128, 14);
    wctx.fillStyle = '#4a3220';
    wctx.fillRect(0, y + 14, 128, 2);
  }
  const boardwalkWood = finalizeTexture(wCanvas, maxAnisotropy, 4, 2);

  // 7. Soft Radial Contact Shadow Disc
  const sCanvas = document.createElement('canvas');
  sCanvas.width = 128;
  sCanvas.height = 128;
  const sctx = sCanvas.getContext('2d')!;
  const grad = sctx.createRadialGradient(64, 64, 8, 64, 64, 60);
  grad.addColorStop(0, 'rgba(6, 8, 16, 0.72)');
  grad.addColorStop(0.55, 'rgba(6, 8, 16, 0.35)');
  grad.addColorStop(1, 'rgba(6, 8, 16, 0)');
  sctx.fillStyle = grad;
  sctx.fillRect(0, 0, 128, 128);
  const contactShadow = finalizeTexture(sCanvas, 1, 1, 1, true);
  contactShadow.wrapS = THREE.ClampToEdgeWrapping;
  contactShadow.wrapT = THREE.ClampToEdgeWrapping;

  return {
    roadAsphalt,
    sidewalk,
    buildingFacade,
    bankFacade,
    containerMetal,
    boardwalkWood,
    contactShadow,
    dispose: () => {
      roadAsphalt.dispose();
      sidewalk.dispose();
      buildingFacade.dispose();
      bankFacade.dispose();
      containerMetal.dispose();
      boardwalkWood.dispose();
      contactShadow.dispose();
    },
  };
}
