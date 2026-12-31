import * as THREE from 'three';

/**
 * Atmospheric sky dome gradient shader with subtle horizon sun glow and dimming during ultimates.
 */
export function createSkyGradientMaterial(
  topHex: string,
  horizonHex: string,
  sunHex: string,
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: {
      uTopColor: { value: new THREE.Color(topHex) },
      uHorizonColor: { value: new THREE.Color(horizonHex) },
      uBottomColor: { value: new THREE.Color(horizonHex).multiplyScalar(0.55) },
      uSunColor: { value: new THREE.Color(sunHex) },
      uSunDir: { value: new THREE.Vector3(0.45, 0.32, -0.82).normalize() },
      uDim: { value: 1.0 },
    },
    vertexShader: /* glsl */ `
      varying vec3 vWorldDir;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldDir = normalize(position);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uTopColor;
      uniform vec3 uHorizonColor;
      uniform vec3 uBottomColor;
      uniform vec3 uSunColor;
      uniform vec3 uSunDir;
      uniform float uDim;

      varying vec3 vWorldDir;

      void main() {
        vec3 dir = normalize(vWorldDir);
        float h = clamp(dir.y, -1.0, 1.0);
        vec3 col = h >= 0.0
          ? mix(uHorizonColor, uTopColor, pow(h, 0.62))
          : mix(uHorizonColor, uBottomColor, clamp(-h * 3.0, 0.0, 1.0));

        float sunDot = max(dot(dir, normalize(uSunDir)), 0.0);
        col += uSunColor * (pow(sunDot, 12.0) * 0.25 + pow(sunDot, 140.0) * 0.85);

        gl_FragColor = vec4(col * uDim, 1.0);
      }
    `,
  });
}

/**
 * Fiery molten hellfire vortex/cone shader (Vollzanbel & Grimoire Tempest).
 */
export function createVollzanbelMaterial(
  colorHex = '#FF7B29',
  accentHex = '#C62828',
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    uniforms: {
      uTime: { value: 0 },
      uColor: { value: new THREE.Color(colorHex) },
      uAccent: { value: new THREE.Color(accentHex) },
      uOpacity: { value: 0.9 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vNormalView;
      varying vec3 vViewDir;
      void main() {
        vUv = uv;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vNormalView = normalize(normalMatrix * normal);
        vViewDir = normalize(-mv.xyz);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uColor;
      uniform vec3 uAccent;
      uniform float uOpacity;
      varying vec2 vUv;
      varying vec3 vNormalView;
      varying vec3 vViewDir;

      void main() {
        float ndotv = abs(dot(normalize(vNormalView), normalize(vViewDir)));
        float swirl = sin(vUv.x * 24.0 + vUv.y * 10.0 - uTime * 16.0);
        float tongue = sin(vUv.y * 18.0 - uTime * 22.0 + swirl * 1.4);
        float heat = clamp(0.45 + 0.55 * tongue, 0.0, 1.0);

        float edgeFade = smoothstep(0.0, 0.14, vUv.y) * smoothstep(1.0, 0.72, vUv.y);
        vec3 col = mix(uAccent, uColor, heat);
        col = mix(col, vec3(1.0, 0.96, 0.75), pow(heat * ndotv, 2.5));

        float a = (0.45 + 0.55 * heat) * edgeFade * uOpacity;
        gl_FragColor = vec4(col * 1.15, clamp(a, 0.0, 1.0));
      }
    `,
  });
}

/**
 * Emerald-white razor crescent slash shader (Reelseiden / Spectral Executioner / Spear-Staff Rend).
 */
export function createSlashWaveMaterial(
  colorHex = '#52FFB8',
  accentHex = '#E8FFF5',
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    uniforms: {
      uTime: { value: 0 },
      uColor: { value: new THREE.Color(colorHex) },
      uAccent: { value: new THREE.Color(accentHex) },
      uOpacity: { value: 0.95 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uColor;
      uniform vec3 uAccent;
      uniform float uOpacity;
      varying vec2 vUv;

      void main() {
        // Sharp leading crescent edge near vUv.y = 0.85, tapering to ends along vUv.x
        float arc = sin(vUv.x * 3.14159265);
        float edge = smoothstep(0.15, 0.92, vUv.y) * smoothstep(1.0, 0.86, vUv.y);
        float trail = smoothstep(0.0, 0.85, vUv.y) * 0.45;
        float flick = 0.9 + 0.14 * sin(vUv.x * 36.0 - uTime * 30.0);

        vec3 col = mix(uColor, uAccent, smoothstep(0.55, 0.95, edge));
        float a = (edge * 1.05 + trail) * pow(max(arc, 0.0), 0.7) * flick * uOpacity;
        if (a < 0.02) discard;
        gl_FragColor = vec4(col * 1.25, clamp(a, 0.0, 1.0));
      }
    `,
  });
}

/**
 * Subtle translucent outer arena rune boundary wall with impact bounce ripple.
 */
export function createArenaBoundaryMaterial(colorHex: string): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.BackSide,
    uniforms: {
      uColor: { value: new THREE.Color(colorHex) },
      uTime: { value: 0 },
      uPulse: { value: 0 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      uniform float uTime;
      uniform float uPulse;
      varying vec2 vUv;

      void main() {
        float lowBand = smoothstep(0.28, 0.0, vUv.y);
        float topLine = smoothstep(0.95, 1.0, vUv.y) * 0.4;
        float grid = abs(sin(vUv.x * 96.0 + uTime * 0.4)) > 0.97 ? 0.45 : 0.0;
        float hLine = abs(sin(vUv.y * 18.0 - uTime * 0.5)) > 0.975 ? 0.35 : 0.0;
        float a = (lowBand * 0.22 + (grid + hLine) * (0.25 + lowBand * 0.75) + topLine) * (0.55 + uPulse * 1.1);
        gl_FragColor = vec4(uColor, clamp(a, 0.0, 0.45));
      }
    `,
  });
}

/**
 * Shimmering golden mirror dome/ring shader (Serie's Mistilziela).
 */
export function createMistilzielaMaterial(
  colorHex = '#FFD966',
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    uniforms: {
      uColor: { value: new THREE.Color(colorHex) },
      uTime: { value: 0 },
      uOpacity: { value: 0.9 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vNormalView;
      varying vec3 vViewDir;
      void main() {
        vUv = uv;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vNormalView = normalize(normalMatrix * normal);
        vViewDir = normalize(-mv.xyz);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      uniform float uTime;
      uniform float uOpacity;
      varying vec2 vUv;
      varying vec3 vNormalView;
      varying vec3 vViewDir;

      void main() {
        float ndotv = abs(dot(normalize(vNormalView), normalize(vViewDir)));
        float fresnel = pow(clamp(1.0 - ndotv, 0.0, 1.0), 1.8);
        float sheen = 0.5 + 0.5 * sin(vUv.y * 12.0 - uTime * 10.0 + vUv.x * 8.0);
        vec3 col = mix(uColor, vec3(1.0, 0.98, 0.92), fresnel * 0.65 + sheen * 0.25);
        float a = (fresnel * 0.85 + 0.14 * sheen) * uOpacity;
        gl_FragColor = vec4(col * 1.25, clamp(a, 0.0, 1.0));
      }
    `,
  });
}
