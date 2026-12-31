import * as THREE from 'three';
import type { QualityPreference, QualityTier } from '../contracts';

export interface QualityConfig {
  tier: QualityTier;
  dprCap: number;
  useComposer: boolean;
  useBloom: boolean;
  shadowMapSize: number;
  shadowMapType: THREE.ShadowMapType | null;
  useOutlines: boolean;
  particleScale: number;
  ambientParticleCount: number;
  enableDynamicPointLights: boolean;
  antialias: boolean;
}

export interface WebGLProbeResult {
  ok: true;
  gl: WebGLRenderingContext | WebGL2RenderingContext;
  isWebGL2: boolean;
  rendererInfo: string;
  isSoftware: boolean;
}

export interface WebGLProbeFailure {
  ok: false;
  reason: string;
}

const SOFTWARE_RENDERER_RE =
  /swiftshader|llvmpipe|software|mesa offscreen|lavapipe|subzero|virtualbox|vmware/i;

export function detectSoftwareRenderer(rendererInfo: string): boolean {
  return SOFTWARE_RENDERER_RE.test(rendererInfo);
}

export function resolveQualityTier(
  preference: QualityPreference,
  isSoftware: boolean,
): QualityTier {
  if (preference === 'low' || preference === 'medium' || preference === 'high') {
    return preference;
  }
  return isSoftware ? 'low' : 'high';
}

export function getQualityConfig(
  tier: QualityTier,
  bloomEnabled: boolean,
): QualityConfig {
  switch (tier) {
    case 'low':
      return {
        tier: 'low',
        dprCap: 1.0,
        useComposer: false,
        useBloom: false,
        shadowMapSize: 0,
        shadowMapType: null,
        useOutlines: false,
        particleScale: 0.45,
        ambientParticleCount: 48,
        enableDynamicPointLights: false,
        antialias: false,
      };
    case 'medium':
      return {
        tier: 'medium',
        dprCap: 1.5,
        useComposer: bloomEnabled,
        useBloom: bloomEnabled,
        shadowMapSize: 512,
        shadowMapType: THREE.PCFShadowMap,
        useOutlines: true,
        particleScale: 0.7,
        ambientParticleCount: 90,
        enableDynamicPointLights: true,
        antialias: true,
      };
    case 'high':
      return {
        tier: 'high',
        dprCap: 2.0,
        useComposer: bloomEnabled,
        useBloom: bloomEnabled,
        shadowMapSize: 1024,
        shadowMapType: THREE.PCFSoftShadowMap,
        useOutlines: true,
        particleScale: 1.0,
        ambientParticleCount: 150,
        enableDynamicPointLights: true,
        antialias: true,
      };
  }
}

export function probeWebGL(
  canvas: HTMLCanvasElement,
): WebGLProbeResult | WebGLProbeFailure {
  let gl: WebGL2RenderingContext | WebGLRenderingContext | null = null;
  let isWebGL2 = false;

  const attrs: WebGLContextAttributes = {
    alpha: false,
    antialias: true,
    depth: true,
    stencil: false,
    powerPreference: 'high-performance',
    preserveDrawingBuffer: false,
  };

  try {
    const ctx2 = canvas.getContext('webgl2', attrs);
    if (ctx2) {
      gl = ctx2;
      isWebGL2 = true;
    }
  } catch {
    gl = null;
  }

  if (!gl) {
    try {
      const ctx1 =
        canvas.getContext('webgl', attrs) ||
        (canvas.getContext('experimental-webgl', attrs) as WebGLRenderingContext | null);
      if (ctx1) {
        gl = ctx1;
        isWebGL2 = false;
      }
    } catch {
      gl = null;
    }
  }

  if (!gl) {
    return {
      ok: false,
      reason:
        'WebGL is unavailable or disabled in this browser. Enable hardware or software WebGL acceleration to enter the 3D duel arena.',
    };
  }

  let rendererInfo = isWebGL2 ? 'WebGL2 Renderer' : 'WebGL1 Renderer';
  try {
    const debugExt = gl.getExtension('WEBGL_debug_renderer_info');
    if (debugExt) {
      const unmasked = gl.getParameter(debugExt.UNMASKED_RENDERER_WEBGL);
      if (typeof unmasked === 'string' && unmasked.trim().length > 0) {
        rendererInfo = unmasked.trim();
      }
    } else {
      const fallback = gl.getParameter(gl.RENDERER);
      if (typeof fallback === 'string' && fallback.trim().length > 0) {
        rendererInfo = fallback.trim();
      }
    }
  } catch {
    // Some browsers block debug renderer queries; safe to ignore.
  }

  const isSoftware = detectSoftwareRenderer(rendererInfo);
  return {
    ok: true,
    gl,
    isWebGL2,
    rendererInfo,
    isSoftware,
  };
}
