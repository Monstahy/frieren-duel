import * as THREE from 'three';
import type { TextureBank } from './textures';

export interface ToonMaterialOptions {
  color: string | number;
  gradientMap?: THREE.Texture;
  map?: THREE.Texture;
  emissive?: string | number;
  emissiveIntensity?: number;
  side?: THREE.Side;
  transparent?: boolean;
  opacity?: number;
}

export function createToonMaterial(opts: ToonMaterialOptions): THREE.MeshToonMaterial {
  return new THREE.MeshToonMaterial({
    color: new THREE.Color(opts.color),
    gradientMap: opts.gradientMap,
    map: opts.map,
    emissive: opts.emissive !== undefined ? new THREE.Color(opts.emissive) : new THREE.Color(0x000000),
    emissiveIntensity: opts.emissiveIntensity ?? 0,
    side: opts.side ?? THREE.FrontSide,
    transparent: opts.transparent ?? false,
    opacity: opts.opacity ?? 1,
  });
}

export function createGlowBasicMaterial(
  color: string | number,
  opacity = 1,
  map?: THREE.Texture,
  depthWrite = false,
): THREE.MeshBasicMaterial {
  return new THREE.MeshBasicMaterial({
    color: new THREE.Color(color),
    transparent: true,
    opacity,
    map,
    blending: THREE.AdditiveBlending,
    depthWrite,
    side: THREE.DoubleSide,
  });
}

/**
 * Expands a cloned BufferGeometry along averaged vertex normals for clean inverted-hull outlines.
 */
export function buildOutlineGeometry(
  source: THREE.BufferGeometry,
  thickness: number,
): THREE.BufferGeometry {
  const geo = source.clone();
  const posAttr = geo.getAttribute('position');
  let normAttr = geo.getAttribute('normal');
  if (!normAttr) {
    geo.computeVertexNormals();
    normAttr = geo.getAttribute('normal');
  }
  if (!posAttr || !normAttr) return geo;

  // Average normals for vertices sharing identical positions so boxes/cylinders stay watertight
  const avg = new Map<string, [number, number, number]>();
  for (let i = 0; i < posAttr.count; i++) {
    const key = `${posAttr.getX(i).toFixed(4)},${posAttr.getY(i).toFixed(4)},${posAttr.getZ(i).toFixed(4)}`;
    const prev = avg.get(key);
    const nx = normAttr.getX(i);
    const ny = normAttr.getY(i);
    const nz = normAttr.getZ(i);
    if (prev) {
      prev[0] += nx;
      prev[1] += ny;
      prev[2] += nz;
    } else {
      avg.set(key, [nx, ny, nz]);
    }
  }

  for (let i = 0; i < posAttr.count; i++) {
    const x = posAttr.getX(i);
    const y = posAttr.getY(i);
    const z = posAttr.getZ(i);
    const key = `${x.toFixed(4)},${y.toFixed(4)},${z.toFixed(4)}`;
    const n = avg.get(key);
    if (n) {
      const len = Math.hypot(n[0], n[1], n[2]) || 1;
      posAttr.setXYZ(
        i,
        x + (n[0] / len) * thickness,
        y + (n[1] / len) * thickness,
        z + (n[2] / len) * thickness,
      );
    }
  }
  posAttr.needsUpdate = true;
  return geo;
}

export function createOutlineMaterial(colorHex: string): THREE.MeshBasicMaterial {
  return new THREE.MeshBasicMaterial({
    color: new THREE.Color(colorHex),
    side: THREE.BackSide,
  });
}

export function attachOutline(
  mesh: THREE.Mesh,
  outlineMaterial: THREE.MeshBasicMaterial,
  thickness = 0.014,
): THREE.Mesh {
  const geo = buildOutlineGeometry(mesh.geometry, thickness);
  const outline = new THREE.Mesh(geo, outlineMaterial);
  outline.userData.isOutline = true;
  outline.castShadow = false;
  outline.receiveShadow = false;
  mesh.add(outline);
  return outline;
}

export function setOutlinesVisible(root: THREE.Object3D, visible: boolean): void {
  root.traverse((obj) => {
    if (obj.userData.isOutline === true) {
      obj.visible = visible;
    }
  });
}

/**
 * Subtle Spiegel/echo tint for P2 in mirror matches so both fighters read unmistakably.
 */
export function tintForMirror(hex: string, amount = 0.28): string {
  const c = new THREE.Color(hex);
  const echo = new THREE.Color('#9CA7E8');
  c.lerp(echo, amount);
  return `#${c.getHexString()}`;
}

/**
 * Helper to create a clean 3-step toon material bound to the shared TextureBank ramp.
 */
export function makeCelMat(
  textures: TextureBank,
  color: string | number,
  extra?: Omit<ToonMaterialOptions, 'color' | 'gradientMap'>,
): THREE.MeshToonMaterial {
  return createToonMaterial({
    color,
    gradientMap: textures.toonGradient3,
    ...extra,
  });
}

export function disposeObjectTree(root: THREE.Object3D): void {
  const disposedGeos = new Set<THREE.BufferGeometry>();
  const disposedMats = new Set<THREE.Material>();

  root.traverse((obj) => {
    if (obj instanceof THREE.Mesh || obj instanceof THREE.Line || obj instanceof THREE.Points) {
      if (obj.geometry && !disposedGeos.has(obj.geometry)) {
        disposedGeos.add(obj.geometry);
        obj.geometry.dispose();
      }
      const mat = obj.material;
      if (Array.isArray(mat)) {
        for (const m of mat) {
          if (!disposedMats.has(m)) {
            disposedMats.add(m);
            m.dispose();
          }
        }
      } else if (mat && !disposedMats.has(mat)) {
        disposedMats.add(mat);
        mat.dispose();
      }
    }
  });
}
