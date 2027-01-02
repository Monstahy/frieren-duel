import * as THREE from 'three';

/**
 * Atmospheric anime sky dome gradient shader with stylized drifting cloud ribbons,
 * horizon scattering, warm sun halo, and dramatic dimming during ultimates.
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
      uBottomColor: { value: new THREE.Color(horizonHex).multiplyScalar(0.5) },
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
          ? mix(uHorizonColor, uTopColor, pow(h, 0.58))
          : mix(uHorizonColor, uBottomColor, clamp(-h * 3.0, 0.0, 1.0));

        // Soft stylized anime cloud bands painted across the mid-sky
        if (h > 0.02) {
          float angle = atan(dir.z, dir.x);
          float bandA = sin(angle * 4.0 + dir.y * 8.0) * 0.5 + 0.5;
          float bandB = sin(angle * 9.0 - dir.y * 14.0) * 0.5 + 0.5;
          float clouds = smoothstep(0.56, 0.88, bandA * 0.65 + bandB * 0.35);
          float cloudMask = smoothstep(0.02, 0.16, h) * smoothstep(0.68, 0.22, h);
          col = mix(col, mix(uHorizonColor, uSunColor, 0.45), clouds * cloudMask * 0.26);
        }

        // Crisp sun glow + soft corona scattering
        float sunDot = max(dot(dir, normalize(uSunDir)), 0.0);
        col += uSunColor * (pow(sunDot, 8.0) * 0.22 + pow(sunDot, 48.0) * 0.32 + pow(sunDot, 220.0) * 1.15);

        gl_FragColor = vec4(col * uDim, 1.0);
      }
    `,
  });
}

/**
 * Incandescent molten hellfire cone/vortex shader (Vollzanbel & Daosdorg):
 * white-gold core -> vivid solar orange -> deep crimson ember tongues.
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
      uOpacity: { value: 0.96 },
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
        float swirl = sin(vUv.x * 28.0 + vUv.y * 12.0 - uTime * 20.0);
        float tongueA = sin(vUv.y * 20.0 - uTime * 26.0 + swirl * 1.6);
        float tongueB = cos(vUv.x * 16.0 - uTime * 18.0 + vUv.y * 8.0);
        float heat = clamp(0.42 + 0.58 * (tongueA * 0.7 + tongueB * 0.3), 0.0, 1.0);

        float edgeFade = smoothstep(0.0, 0.12, vUv.y) * smoothstep(1.0, 0.68, vUv.y);
        vec3 col = mix(uAccent, uColor, smoothstep(0.18, 0.78, heat));
        col = mix(col, vec3(1.0, 0.97, 0.78), pow(heat * ndotv, 1.85));

        float a = (0.5 + 0.5 * heat) * edgeFade * uOpacity;
        gl_FragColor = vec4(col * 1.48, clamp(a, 0.0, 1.0));
      }
    `,
  });
}

/**
 * Razor-sharp spectral slash crescent shader (Reelseiden / Spectral Executioner / Spear-Staff Rend):
 * blinding white-hot leading blade arc with vibrant emerald-cyan trailing ribbon.
 */
export function createSlashWaveMaterial(
  colorHex = '#52FFB8',
  accentHex = '#FFFFFF',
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
      uOpacity: { value: 0.98 },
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
        float arc = sin(vUv.x * 3.14159265);
        float edge = smoothstep(0.22, 0.94, vUv.y) * smoothstep(1.0, 0.87, vUv.y);
        float razor = smoothstep(0.76, 0.93, vUv.y) * smoothstep(0.99, 0.92, vUv.y);
        float trail = smoothstep(0.0, 0.82, vUv.y) * 0.52;
        float flick = 0.9 + 0.18 * sin(vUv.x * 42.0 - uTime * 34.0);

        vec3 col = mix(uColor, uAccent, smoothstep(0.35, 0.9, edge + razor * 0.7));
        float a = (edge * 1.15 + razor * 0.9 + trail) * pow(max(arc, 0.0), 0.62) * flick * uOpacity;
        if (a < 0.02) discard;
        gl_FragColor = vec4(col * 1.55, clamp(a, 0.0, 1.0));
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
        float lowBand = smoothstep(0.30, 0.0, vUv.y);
        float topLine = smoothstep(0.95, 1.0, vUv.y) * 0.45;
        float grid = abs(sin(vUv.x * 96.0 + uTime * 0.45)) > 0.968 ? 0.52 : 0.0;
        float hLine = abs(sin(vUv.y * 18.0 - uTime * 0.55)) > 0.972 ? 0.42 : 0.0;
        float a = (lowBand * 0.26 + (grid + hLine) * (0.28 + lowBand * 0.72) + topLine) * (0.58 + uPulse * 1.25);
        gl_FragColor = vec4(uColor * 1.15, clamp(a, 0.0, 0.52));
      }
    `,
  });
}

/**
 * Faceted prismatic golden mirror dome/ring shader (Serie's Mistilziela).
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
      uOpacity: { value: 0.95 },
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
        float fresnel = pow(clamp(1.0 - ndotv, 0.0, 1.0), 1.5);
        float sheen = 0.5 + 0.5 * sin(vUv.y * 16.0 - uTime * 12.0 + vUv.x * 10.0);
        float facet = abs(sin(vUv.x * 24.0) * sin(vUv.y * 12.0));
        vec3 col = mix(uColor, vec3(1.0, 0.98, 0.90), fresnel * 0.7 + sheen * 0.25 + facet * 0.15);
        float a = (fresnel * 0.92 + 0.18 * sheen + 0.12 * facet) * uOpacity;
        gl_FragColor = vec4(col * 1.5, clamp(a, 0.0, 1.0));
      }
    `,
  });
}
