import * as THREE from 'three';

export interface TextureBank {
  toonGradient3: THREE.DataTexture;
  toonGradient4: THREE.DataTexture;
  magicCircleZoltraak: THREE.Texture;
  magicCircleGrand: THREE.Texture;
  hexGrid: THREE.Texture;
  glowSprite: THREE.Texture;
  petal: THREE.Texture;
  grassFloor: THREE.Texture;
  marbleFloor: THREE.Texture;
  cobbleFloor: THREE.Texture;
  stonePillar: THREE.Texture;
  obsidianRune: THREE.Texture;
  scorchDecal: THREE.Texture;
  blobShadow: THREE.Texture;
  stripeShirt: THREE.Texture;
  getFaceTexture(eyeColorHex: string, skinHex?: string, sharp?: boolean): THREE.Texture;
  dispose(): void;
}

function makeCanvas(width: number, height: number): HTMLCanvasElement | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = width;
  c.height = height;
  return c;
}

function fallbackDataTexture(
  r: number,
  g: number,
  b: number,
  a = 255,
): THREE.DataTexture {
  const data = new Uint8Array([r, g, b, a]);
  const tex = new THREE.DataTexture(data, 1, 1, THREE.RGBAFormat);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createToonRamp(steps: readonly number[]): THREE.DataTexture {
  const width = steps.length;
  const data = new Uint8Array(width * 4);
  for (let i = 0; i < width; i++) {
    const v = steps[i] ?? 255;
    data[i * 4 + 0] = v;
    data[i * 4 + 1] = v;
    data[i * 4 + 2] = v;
    data[i * 4 + 3] = 255;
  }
  const tex = new THREE.DataTexture(data, width, 1, THREE.RGBAFormat);
  tex.minFilter = THREE.NearestFilter;
  tex.magFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  return tex;
}

function createMagicCircleTexture(variant: 'zoltraak' | 'grand'): THREE.Texture {
  const size = 512;
  const canvas = makeCanvas(size, size);
  if (!canvas) return fallbackDataTexture(200, 245, 255, 255);
  const ctx = canvas.getContext('2d');
  if (!ctx) return fallbackDataTexture(200, 245, 255, 255);

  const cx = size * 0.5;
  const cy = size * 0.5;
  const r = size * 0.46;

  ctx.clearRect(0, 0, size, size);
  ctx.translate(cx, cy);

  // Soft outer radiant halo
  const halo = ctx.createRadialGradient(0, 0, r * 0.2, 0, 0, r * 1.06);
  halo.addColorStop(0, 'rgba(255,255,255,0.20)');
  halo.addColorStop(0.65, 'rgba(255,255,255,0.12)');
  halo.addColorStop(0.9, 'rgba(255,255,255,0.32)');
  halo.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = halo;
  ctx.beginPath();
  ctx.arc(0, 0, r * 1.06, 0, Math.PI * 2);
  ctx.fill();

  const drawRing = (radius: number, width: number, alpha = 1) => {
    ctx.strokeStyle = `rgba(255,255,255,${alpha})`;
    ctx.lineWidth = width;
    ctx.beginPath();
    ctx.arc(0, 0, radius, 0, Math.PI * 2);
    ctx.stroke();
  };

  drawRing(r * 0.96, 5.5, 0.98);
  drawRing(r * 0.88, 2.5, 0.85);
  drawRing(r * 0.72, 3.5, 0.95);
  drawRing(r * 0.66, 1.8, 0.75);
  drawRing(r * 0.41, 2.6, 0.9);
  drawRing(r * 0.16, 2.2, 0.95);

  // Pseudo-runic ticks between outer and mid rings
  const tickCount = variant === 'zoltraak' ? 48 : 64;
  ctx.strokeStyle = 'rgba(255,255,255,0.88)';
  for (let i = 0; i < tickCount; i++) {
    const a = (i / tickCount) * Math.PI * 2;
    const isMajor = i % 4 === 0;
    const r0 = r * (isMajor ? 0.725 : 0.755);
    const r1 = r * (isMajor ? 0.87 : 0.845);
    ctx.lineWidth = isMajor ? 2.8 : 1.5;
    ctx.beginPath();
    ctx.moveTo(Math.cos(a) * r0, Math.sin(a) * r0);
    ctx.lineTo(Math.cos(a) * r1, Math.sin(a) * r1);
    ctx.stroke();

    if (i % 2 === 0 && variant === 'zoltraak') {
      // Tiny angular glyph chevron
      const gm = r * 0.8;
      const gA = a + Math.PI / tickCount;
      const gx = Math.cos(gA) * gm;
      const gy = Math.sin(gA) * gm;
      ctx.save();
      ctx.translate(gx, gy);
      ctx.rotate(gA + Math.PI * 0.5);
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(-4, 6);
      ctx.lineTo(0, -6);
      ctx.lineTo(4, 6);
      if (i % 6 === 0) {
        ctx.moveTo(-5, 0);
        ctx.lineTo(5, 0);
      }
      ctx.stroke();
      ctx.restore();
    } else if (i % 2 === 1 && variant === 'grand') {
      const gm = r * 0.8;
      const gA = a + Math.PI / tickCount;
      ctx.save();
      ctx.translate(Math.cos(gA) * gm, Math.sin(gA) * gm);
      ctx.rotate(gA + Math.PI * 0.5);
      ctx.lineWidth = 1.7;
      ctx.beginPath();
      ctx.moveTo(-5, -5);
      ctx.lineTo(5, -5);
      ctx.lineTo(0, 6);
      ctx.closePath();
      ctx.stroke();
      ctx.restore();
    }
  }

  // Star polygons
  const drawPoly = (sides: number, radius: number, rotOffset: number, lw: number) => {
    ctx.lineWidth = lw;
    ctx.beginPath();
    for (let i = 0; i <= sides; i++) {
      const a = rotOffset + (i / sides) * Math.PI * 2;
      const x = Math.cos(a) * radius;
      const y = Math.sin(a) * radius;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
  };

  if (variant === 'zoltraak') {
    // 8-petal lotus flower motif (iconic Frieren Zoltraak circle!)
    const petals = 8;
    for (let i = 0; i < petals; i++) {
      const a = (i / petals) * Math.PI * 2;
      ctx.save();
      ctx.rotate(a);
      ctx.beginPath();
      ctx.moveTo(0, r * 0.14);
      ctx.quadraticCurveTo(r * 0.17, r * 0.36, 0, r * 0.65);
      ctx.quadraticCurveTo(-r * 0.17, r * 0.36, 0, r * 0.14);
      ctx.fillStyle = 'rgba(255,255,255,0.16)';
      ctx.fill();
      ctx.lineWidth = 2.6;
      ctx.strokeStyle = 'rgba(255,255,255,0.95)';
      ctx.stroke();

      // Inner petal rib
      ctx.beginPath();
      ctx.moveTo(0, r * 0.2);
      ctx.lineTo(0, r * 0.57);
      ctx.lineWidth = 1.4;
      ctx.stroke();

      // Outer petal diamond tip
      ctx.beginPath();
      ctx.arc(0, r * 0.92, 4.5, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(255,255,255,1)';
      ctx.fill();
      ctx.restore();
    }
    drawPoly(4, r * 0.66, 0, 2.2);
    drawPoly(4, r * 0.66, Math.PI * 0.25, 2.2);
  } else {
    // 12-point grand grimoire star + nested triangles
    drawPoly(3, r * 0.66, 0, 2.8);
    drawPoly(3, r * 0.66, Math.PI, 2.8);
    drawPoly(3, r * 0.66, Math.PI / 6, 2.1);
    drawPoly(3, r * 0.66, Math.PI / 6 + Math.PI, 2.1);
    drawPoly(6, r * 0.41, 0, 2.4);
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      const sx = Math.cos(a) * r * 0.69;
      const sy = Math.sin(a) * r * 0.69;
      ctx.beginPath();
      ctx.arc(sx, sy, 6.5, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(255,255,255,0.9)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,1)';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(sx, sy, 12, 0, Math.PI * 2);
      ctx.stroke();
    }
  }

  // Center blossom star
  const coreGrad = ctx.createRadialGradient(0, 0, 2, 0, 0, r * 0.16);
  coreGrad.addColorStop(0, 'rgba(255,255,255,1)');
  coreGrad.addColorStop(0.5, 'rgba(255,255,255,0.55)');
  coreGrad.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = coreGrad;
  ctx.beginPath();
  ctx.arc(0, 0, r * 0.16, 0, Math.PI * 2);
  ctx.fill();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createHexGridTexture(): THREE.Texture {
  const size = 512;
  const canvas = makeCanvas(size, size);
  if (!canvas) return fallbackDataTexture(160, 225, 255, 180);
  const ctx = canvas.getContext('2d');
  if (!ctx) return fallbackDataTexture(160, 225, 255, 180);

  ctx.clearRect(0, 0, size, size);
  const hexR = 32;
  const hexW = hexR * 1.5;
  const hexH = Math.sqrt(3) * hexR;

  const drawHex = (cx: number, cy: number, rad: number) => {
    ctx.beginPath();
    for (let i = 0; i < 6; i++) {
      const a = (i * Math.PI) / 3;
      const x = cx + Math.cos(a) * rad;
      const y = cy + Math.sin(a) * rad;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.closePath();
  };

  for (let col = -1; col < Math.ceil(size / hexW) + 2; col++) {
    for (let row = -1; row < Math.ceil(size / hexH) + 2; row++) {
      const cx = col * hexW;
      const cy = row * hexH + (col % 2 === 0 ? 0 : hexH * 0.5);
      drawHex(cx, cy, hexR - 2.2);
      ctx.fillStyle = 'rgba(255,255,255,0.08)';
      ctx.fill();
      ctx.lineWidth = 2.6;
      ctx.strokeStyle = 'rgba(255,255,255,0.85)';
      ctx.stroke();

      drawHex(cx, cy, hexR - 6.5);
      ctx.lineWidth = 1.0;
      ctx.strokeStyle = 'rgba(255,255,255,0.35)';
      ctx.stroke();
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createGlowSpriteTexture(): THREE.Texture {
  const size = 128;
  const canvas = makeCanvas(size, size);
  if (!canvas) return fallbackDataTexture(255, 255, 255, 255);
  const ctx = canvas.getContext('2d');
  if (!ctx) return fallbackDataTexture(255, 255, 255, 255);

  const g = ctx.createRadialGradient(64, 64, 2, 64, 64, 62);
  g.addColorStop(0, 'rgba(255,255,255,1.0)');
  g.addColorStop(0.22, 'rgba(255,255,255,0.72)');
  g.addColorStop(0.55, 'rgba(255,255,255,0.22)');
  g.addColorStop(1, 'rgba(255,255,255,0.0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createPetalTexture(): THREE.Texture {
  const size = 64;
  const canvas = makeCanvas(size, size);
  if (!canvas) return fallbackDataTexture(160, 220, 255, 255);
  const ctx = canvas.getContext('2d');
  if (!ctx) return fallbackDataTexture(160, 220, 255, 255);

  ctx.clearRect(0, 0, size, size);
  ctx.translate(32, 32);
  const grad = ctx.createLinearGradient(0, -26, 0, 26);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.65, 'rgba(220,242,255,0.95)');
  grad.addColorStop(1, 'rgba(130,205,255,0.85)');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.moveTo(0, -26);
  ctx.bezierCurveTo(18, -10, 16, 18, 0, 26);
  ctx.bezierCurveTo(-16, 18, -18, -10, 0, -26);
  ctx.fill();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function seededRand(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function createGrassFloorTexture(): THREE.Texture {
  const size = 512;
  const canvas = makeCanvas(size, size);
  if (!canvas) return fallbackDataTexture(76, 117, 73, 255);
  const ctx = canvas.getContext('2d');
  if (!ctx) return fallbackDataTexture(76, 117, 73, 255);

  const rand = seededRand(101);
  // Muted sunlit meadow base (low contrast so spells pop!)
  ctx.fillStyle = '#4B6B46';
  ctx.fillRect(0, 0, size, size);

  for (let i = 0; i < 420; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const r = 10 + rand() * 34;
    const tone = rand();
    ctx.fillStyle =
      tone < 0.35
        ? 'rgba(62,90,58,0.36)'
        : tone < 0.72
          ? 'rgba(92,126,76,0.28)'
          : 'rgba(130,148,96,0.16)';
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }

  // Soft grass strokes
  ctx.lineCap = 'round';
  for (let i = 0; i < 900; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const len = 5 + rand() * 10;
    ctx.strokeStyle =
      rand() > 0.45 ? 'rgba(116,152,92,0.24)' : 'rgba(54,78,52,0.28)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + (rand() - 0.5) * 4, y - len);
    ctx.stroke();
  }

  // Subtle wildflower specks (pale blue-moon weed hint)
  for (let i = 0; i < 48; i++) {
    const x = rand() * size;
    const y = rand() * size;
    ctx.fillStyle =
      rand() > 0.4 ? 'rgba(196,232,255,0.45)' : 'rgba(244,247,252,0.42)';
    ctx.beginPath();
    ctx.arc(x, y, 1.5 + rand() * 1.6, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(7, 7);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createMarbleFloorTexture(): THREE.Texture {
  const size = 512;
  const canvas = makeCanvas(size, size);
  if (!canvas) return fallbackDataTexture(31, 36, 48, 255);
  const ctx = canvas.getContext('2d');
  if (!ctx) return fallbackDataTexture(31, 36, 48, 255);

  const rand = seededRand(202);
  const tiles = 4;
  const step = size / tiles;
  for (let gx = 0; gx < tiles; gx++) {
    for (let gy = 0; gy < tiles; gy++) {
      const dark = (gx + gy) % 2 === 0;
      ctx.fillStyle = dark ? '#1B212E' : '#2C3445';
      ctx.fillRect(gx * step, gy * step, step, step);

      // Subtle marble veins
      ctx.strokeStyle = dark
        ? 'rgba(120,150,195,0.10)'
        : 'rgba(198,215,240,0.12)';
      ctx.lineWidth = 1.6;
      for (let v = 0; v < 4; v++) {
        ctx.beginPath();
        let vx = gx * step + rand() * step;
        let vy = gy * step;
        ctx.moveTo(vx, vy);
        for (let s = 1; s <= 4; s++) {
          vx += (rand() - 0.5) * 32;
          vy = gy * step + (step * s) / 4;
          ctx.lineTo(vx, vy);
        }
        ctx.stroke();
      }

      // Tile seam + delicate sapphire inlay border
      ctx.strokeStyle = '#0D1119';
      ctx.lineWidth = 3;
      ctx.strokeRect(gx * step + 1.5, gy * step + 1.5, step - 3, step - 3);
      ctx.strokeStyle = 'rgba(102,224,255,0.14)';
      ctx.lineWidth = 1.2;
      ctx.strokeRect(gx * step + 9, gy * step + 9, step - 18, step - 18);
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(6, 6);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createCobbleFloorTexture(): THREE.Texture {
  const size = 512;
  const canvas = makeCanvas(size, size);
  if (!canvas) return fallbackDataTexture(42, 37, 51, 255);
  const ctx = canvas.getContext('2d');
  if (!ctx) return fallbackDataTexture(42, 37, 51, 255);

  const rand = seededRand(303);
  ctx.fillStyle = '#1D1825';
  ctx.fillRect(0, 0, size, size);

  const rows = 8;
  const cols = 6;
  const rh = size / rows;
  const cw = size / cols;

  for (let r = 0; r < rows; r++) {
    const offset = r % 2 === 0 ? 0 : cw * 0.5;
    for (let c = -1; c <= cols; c++) {
      const x = c * cw + offset + 3;
      const y = r * rh + 3;
      const w = cw - 6;
      const h = rh - 6;
      const v = Math.floor(40 + rand() * 20);
      ctx.fillStyle = `rgb(${v + 4}, ${v - 2}, ${v + 16})`;
      ctx.fillRect(x, y, w, h);

      ctx.strokeStyle = 'rgba(130,104,160,0.15)';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(x + 2, y + 2, w - 4, h - 4);

      if (rand() > 0.62) {
        ctx.strokeStyle = 'rgba(14,10,20,0.5)';
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.moveTo(x + rand() * w, y);
        ctx.lineTo(x + rand() * w, y + h);
        ctx.stroke();
      }
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(7, 7);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createStonePillarTexture(): THREE.Texture {
  const w = 256;
  const h = 512;
  const canvas = makeCanvas(w, h);
  if (!canvas) return fallbackDataTexture(206, 199, 184, 255);
  const ctx = canvas.getContext('2d');
  if (!ctx) return fallbackDataTexture(206, 199, 184, 255);

  const rand = seededRand(404);
  ctx.fillStyle = '#C9C1B0';
  ctx.fillRect(0, 0, w, h);

  // Fluted vertical grooves
  const flutes = 12;
  const fw = w / flutes;
  for (let i = 0; i < flutes; i++) {
    const g = ctx.createLinearGradient(i * fw, 0, (i + 1) * fw, 0);
    g.addColorStop(0, 'rgba(92,84,70,0.34)');
    g.addColorStop(0.5, 'rgba(248,242,230,0.22)');
    g.addColorStop(1, 'rgba(84,76,62,0.34)');
    ctx.fillStyle = g;
    ctx.fillRect(i * fw, 0, fw, h);
  }

  // Horizontal block joints
  for (let y = 64; y < h; y += 96) {
    ctx.fillStyle = 'rgba(72,66,56,0.35)';
    ctx.fillRect(0, y, w, 3);
  }

  // Soft moss climbing from base
  const moss = ctx.createLinearGradient(0, h, 0, h * 0.45);
  moss.addColorStop(0, 'rgba(70,110,64,0.68)');
  moss.addColorStop(0.45, 'rgba(78,120,70,0.24)');
  moss.addColorStop(1, 'rgba(78,120,70,0)');
  ctx.fillStyle = moss;
  ctx.fillRect(0, h * 0.45, w, h * 0.55);

  for (let i = 0; i < 120; i++) {
    ctx.fillStyle =
      rand() > 0.5 ? 'rgba(90,82,68,0.16)' : 'rgba(255,250,240,0.12)';
    ctx.fillRect(rand() * w, rand() * h, 4 + rand() * 14, 2 + rand() * 6);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createObsidianRuneTexture(): THREE.Texture {
  const w = 256;
  const h = 512;
  const canvas = makeCanvas(w, h);
  if (!canvas) return fallbackDataTexture(160, 172, 194, 255);
  const ctx = canvas.getContext('2d');
  if (!ctx) return fallbackDataTexture(160, 172, 194, 255);

  ctx.fillStyle = '#333C4F';
  ctx.fillRect(0, 0, w, h);

  // Alabaster side bevels
  for (let i = 0; i < 4; i++) {
    const bx = i * 64;
    ctx.fillStyle = 'rgba(212,218,228,0.22)';
    ctx.fillRect(bx + 6, 0, 52, h);
    ctx.fillStyle = 'rgba(18,24,38,0.48)';
    ctx.fillRect(bx, 0, 6, h);

    // Glowing vertical rune line
    ctx.strokeStyle = 'rgba(102,224,255,0.88)';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(bx + 32, 32);
    ctx.lineTo(bx + 32, h - 32);
    ctx.stroke();

    // Diamond glyphs along channel
    for (let y = 72; y < h - 48; y += 68) {
      ctx.beginPath();
      ctx.moveTo(bx + 32, y - 14);
      ctx.lineTo(bx + 43, y);
      ctx.lineTo(bx + 32, y + 14);
      ctx.lineTo(bx + 21, y);
      ctx.closePath();
      ctx.stroke();
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createScorchDecalTexture(): THREE.Texture {
  const size = 128;
  const canvas = makeCanvas(size, size);
  if (!canvas) return fallbackDataTexture(18, 16, 22, 180);
  const ctx = canvas.getContext('2d');
  if (!ctx) return fallbackDataTexture(18, 16, 22, 180);

  const g = ctx.createRadialGradient(64, 64, 6, 64, 64, 62);
  g.addColorStop(0, 'rgba(12,10,16,0.88)');
  g.addColorStop(0.42, 'rgba(28,22,30,0.62)');
  g.addColorStop(0.75, 'rgba(60,40,34,0.22)');
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);

  // Subtle crack rays
  ctx.strokeStyle = 'rgba(10,8,14,0.7)';
  ctx.lineWidth = 2;
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + 0.2;
    ctx.beginPath();
    ctx.moveTo(64 + Math.cos(a) * 14, 64 + Math.sin(a) * 14);
    ctx.lineTo(64 + Math.cos(a + 0.08) * 52, 64 + Math.sin(a + 0.08) * 52);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createBlobShadowTexture(): THREE.Texture {
  const size = 128;
  const canvas = makeCanvas(size, size);
  if (!canvas) return fallbackDataTexture(0, 0, 0, 140);
  const ctx = canvas.getContext('2d');
  if (!ctx) return fallbackDataTexture(0, 0, 0, 140);

  const g = ctx.createRadialGradient(64, 64, 8, 64, 64, 60);
  g.addColorStop(0, 'rgba(12,10,18,0.58)');
  g.addColorStop(0.55, 'rgba(12,10,18,0.26)');
  g.addColorStop(1, 'rgba(12,10,18,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);

  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

function createStripeShirtTexture(): THREE.Texture {
  const size = 128;
  const canvas = makeCanvas(size, size);
  if (!canvas) return fallbackDataTexture(44, 48, 58, 255);
  const ctx = canvas.getContext('2d');
  if (!ctx) return fallbackDataTexture(44, 48, 58, 255);

  ctx.fillStyle = '#F2F3F7';
  ctx.fillRect(0, 0, size, size);
  ctx.fillStyle = '#2C303A';
  for (let y = 0; y < size; y += 22) {
    ctx.fillRect(0, y, size, 10);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createAnimeFaceTexture(
  skinHex: string,
  eyeColorHex: string,
  sharp: boolean,
): THREE.Texture {
  const w = 256;
  const h = 256;
  const canvas = makeCanvas(w, h);
  if (!canvas) return fallbackDataTexture(245, 228, 216, 255);
  const ctx = canvas.getContext('2d');
  if (!ctx) return fallbackDataTexture(245, 228, 216, 255);

  // Fill entire UV sphere map with skin tone so seam is clean
  ctx.fillStyle = skinHex;
  ctx.fillRect(0, 0, w, h);

  // Center front of SphereGeometry corresponds to u = 0.5 (x=128) or u = 0.25 depending on rotation;
  // we paint at x = 128 and orient face mesh so +Z faces front.
  const cx = 128;
  const eyeY = 128;
  const eyeOffsetX = 28;

  // Soft blush
  for (const sign of [-1, 1]) {
    const bx = cx + sign * (eyeOffsetX + 8);
    const by = eyeY + 20;
    const bg = ctx.createRadialGradient(bx, by, 2, bx, by, 14);
    bg.addColorStop(0, 'rgba(238,142,148,0.42)');
    bg.addColorStop(1, 'rgba(238,142,148,0)');
    ctx.fillStyle = bg;
    ctx.beginPath();
    ctx.arc(bx, by, 14, 0, Math.PI * 2);
    ctx.fill();
  }

  // Stylized anime eyes
  for (const sign of [-1, 1]) {
    const ex = cx + sign * eyeOffsetX;
    ctx.save();
    ctx.translate(ex, eyeY);

    // Sclera
    ctx.fillStyle = '#FAFBFF';
    ctx.beginPath();
    ctx.ellipse(0, 0, 12, sharp ? 8.5 : 10.5, sign * (sharp ? 0.08 : -0.04), 0, Math.PI * 2);
    ctx.fill();

    // Iris
    ctx.fillStyle = eyeColorHex;
    ctx.beginPath();
    ctx.ellipse(0, 0.5, 7.2, sharp ? 7.2 : 8.5, 0, 0, Math.PI * 2);
    ctx.fill();

    // Deep pupil & upper iris shadow
    ctx.fillStyle = '#181420';
    ctx.beginPath();
    ctx.ellipse(0, 0.5, 3.2, 4.2, 0, 0, Math.PI * 2);
    ctx.fill();

    // Catchlight sparkle
    ctx.fillStyle = '#FFFFFF';
    ctx.beginPath();
    ctx.arc(-2.6 * sign, -3.2, 2.3, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(2.5 * sign, 3.0, 1.1, 0, Math.PI * 2);
    ctx.fill();

    // Eyelash arch
    ctx.strokeStyle = '#1B1622';
    ctx.lineWidth = sharp ? 3.8 : 3.2;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-13, sharp ? -4 : -2);
    ctx.quadraticCurveTo(0, sharp ? -11 : -12, 13, sharp ? -3 : -2);
    ctx.stroke();

    // Delicate brow
    ctx.strokeStyle = '#2B2230';
    ctx.lineWidth = 2.0;
    ctx.beginPath();
    ctx.moveTo(-11, -18 + (sharp ? 2 : 0));
    ctx.quadraticCurveTo(0, -21, 11, -18 - (sharp ? 2 : 0));
    ctx.stroke();

    ctx.restore();
  }

  // Serene small nose shadow & mouth
  ctx.fillStyle = 'rgba(180,126,112,0.45)';
  ctx.beginPath();
  ctx.arc(cx, eyeY + 18, 1.8, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = 'rgba(128,72,72,0.75)';
  ctx.lineWidth = 2.1;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(cx - 7, eyeY + 32);
  ctx.quadraticCurveTo(cx, eyeY + (sharp ? 35 : 34), cx + 7, eyeY + 32);
  ctx.stroke();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export function createTextureBank(): TextureBank {
  const toonGradient3 = createToonRamp([92, 182, 255]);
  const toonGradient4 = createToonRamp([72, 140, 204, 255]);
  const magicCircleZoltraak = createMagicCircleTexture('zoltraak');
  const magicCircleGrand = createMagicCircleTexture('grand');
  const hexGrid = createHexGridTexture();
  const glowSprite = createGlowSpriteTexture();
  const petal = createPetalTexture();
  const grassFloor = createGrassFloorTexture();
  const marbleFloor = createMarbleFloorTexture();
  const cobbleFloor = createCobbleFloorTexture();
  const stonePillar = createStonePillarTexture();
  const obsidianRune = createObsidianRuneTexture();
  const scorchDecal = createScorchDecalTexture();
  const blobShadow = createBlobShadowTexture();
  const stripeShirt = createStripeShirtTexture();

  const faceCache = new Map<string, THREE.Texture>();

  const getFaceTexture = (
    eyeColorHex: string,
    skinHex = '#F5E4D8',
    sharp = false,
  ): THREE.Texture => {
    const key = `${eyeColorHex}_${skinHex}_${sharp ? '1' : '0'}`;
    const existing = faceCache.get(key);
    if (existing) return existing;
    const tex = createAnimeFaceTexture(skinHex, eyeColorHex, sharp);
    faceCache.set(key, tex);
    return tex;
  };

  const all: THREE.Texture[] = [
    toonGradient3,
    toonGradient4,
    magicCircleZoltraak,
    magicCircleGrand,
    hexGrid,
    glowSprite,
    petal,
    grassFloor,
    marbleFloor,
    cobbleFloor,
    stonePillar,
    obsidianRune,
    scorchDecal,
    blobShadow,
    stripeShirt,
  ];

  return {
    toonGradient3,
    toonGradient4,
    magicCircleZoltraak,
    magicCircleGrand,
    hexGrid,
    glowSprite,
    petal,
    grassFloor,
    marbleFloor,
    cobbleFloor,
    stonePillar,
    obsidianRune,
    scorchDecal,
    blobShadow,
    stripeShirt,
    getFaceTexture,
    dispose() {
      for (const t of all) t.dispose();
      for (const t of faceCache.values()) t.dispose();
      faceCache.clear();
    },
  };
}
