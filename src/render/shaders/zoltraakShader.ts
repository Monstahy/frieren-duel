import * as THREE from 'three';

export interface BeamShaderUniforms {
  uTime: { value: number };
  uColor: { value: THREE.Color };
  uAccent: { value: THREE.Color };
  uOpacity: { value: number };
  uPulse: { value: number };
}

/**
 * High-contrast anime GLSL plasma sheath shader inspired by Frieren's Zoltraak:
 * blinding white-hot central core wrapped in spiraling sapphire-cyan energy helices,
 * sharp chromatic corona, and high-frequency energy crackle along the beam axis.
 */
export function createZoltraakBeamMaterial(
  colorHex = '#7CE8FF',
  accentHex = '#FFFFFF',
): THREE.ShaderMaterial {
  const uniforms: BeamShaderUniforms = {
    uTime: { value: 0 },
    uColor: { value: new THREE.Color(colorHex) },
    uAccent: { value: new THREE.Color(accentHex) },
    uOpacity: { value: 1.0 },
    uPulse: { value: 1.0 },
  };

  return new THREE.ShaderMaterial({
    uniforms: uniforms as unknown as Record<string, THREE.IUniform>,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vNormalView;
      varying vec3 vViewDir;

      void main() {
        vUv = uv;
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vNormalView = normalize(normalMatrix * normal);
        vViewDir = normalize(-mvPos.xyz);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uColor;
      uniform vec3 uAccent;
      uniform float uOpacity;
      uniform float uPulse;

      varying vec2 vUv;
      varying vec3 vNormalView;
      varying vec3 vViewDir;

      void main() {
        float ndotv = abs(dot(normalize(vNormalView), normalize(vViewDir)));
        float core = pow(clamp(ndotv, 0.0, 1.0), 1.25);
        float hotCore = pow(clamp(ndotv, 0.0, 1.0), 3.6);
        float rim = pow(clamp(1.0 - ndotv, 0.0, 1.0), 1.85);

        // Dual counter-scrolling plasma helices + high-speed streaks
        float helixA = 0.5 + 0.5 * sin(vUv.y * 32.0 - uTime * 34.0 + vUv.x * 18.8495);
        float helixB = 0.5 + 0.5 * sin(vUv.y * 18.0 - uTime * 24.0 - vUv.x * 12.566);
        float surge = 0.5 + 0.5 * sin(vUv.y * 9.0 - uTime * 42.0);
        float streaks = mix(0.72, 1.55, helixA * 0.55 + helixB * 0.3 + surge * 0.15);

        // Subtle electric arc ripple along the beam edges
        float arcEdge = smoothstep(0.62, 0.96, helixA * helixB) * rim * 1.45;

        // Crisp fade at extreme tip & origin
        float endFade = smoothstep(0.0, 0.045, vUv.y) * smoothstep(1.0, 0.90, vUv.y);

        vec3 col = mix(uColor, uAccent, smoothstep(0.28, 0.88, core));
        col += vec3(0.95, 0.98, 1.0) * hotCore * 1.15;
        col += mix(uColor, vec3(1.0), 0.55) * arcEdge;
        col *= streaks * (0.94 + 0.18 * sin(uTime * 38.0)) * uPulse;

        float alpha = (core * 0.92 + rim * 0.65 + arcEdge * 0.5) * endFade * uOpacity;
        gl_FragColor = vec4(col, clamp(alpha, 0.0, 1.0));
      }
    `,
  });
}

/**
 * Radiant anime magic-circle shader matching Frieren's sapphire-white Zoltraak arrays:
 * crisp etched rune lines, pulsing concentric waves, and bright inner bloom flash.
 */
export function createMagicCircleMaterial(
  texture: THREE.Texture,
  colorHex = '#7CE8FF',
  opacity = 0.98,
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uMap: { value: texture },
      uColor: { value: new THREE.Color(colorHex) },
      uTime: { value: 0 },
      uOpacity: { value: opacity },
    },
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D uMap;
      uniform vec3 uColor;
      uniform float uTime;
      uniform float uOpacity;
      varying vec2 vUv;

      void main() {
        vec4 tex = texture2D(uMap, vUv);
        float dist = length(vUv - 0.5) * 2.0;
        float shimmer = 0.88 + 0.28 * sin(dist * 18.0 - uTime * 9.5);
        float coreHalo = exp(-dist * dist * 5.2) * 0.55;
        vec3 base = mix(uColor * 1.15, vec3(0.96, 0.99, 1.0), tex.r * 0.72 + coreHalo * 0.6);
        vec3 col = base * shimmer * 1.45;
        float a = clamp(tex.a * 1.2 + coreHalo * 0.4, 0.0, 1.0) * uOpacity;
        if (a < 0.02) discard;
        gl_FragColor = vec4(col, a);
      }
    `,
  });
}
