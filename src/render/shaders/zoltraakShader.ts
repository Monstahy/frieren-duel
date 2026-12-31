import * as THREE from 'three';

export interface BeamShaderUniforms {
  uTime: { value: number };
  uColor: { value: THREE.Color };
  uAccent: { value: THREE.Color };
  uOpacity: { value: number };
  uPulse: { value: number };
}

/**
 * Lean O(1) GLSL plasma sheath shader for Zoltraak beams & bolts.
 * Renders a blazing white core wrapped in scrolling cyan/violet/gold energy bands.
 */
export function createZoltraakBeamMaterial(
  colorHex = '#B8F2FF',
  accentHex = '#FFFFFF',
): THREE.ShaderMaterial {
  const uniforms: BeamShaderUniforms = {
    uTime: { value: 0 },
    uColor: { value: new THREE.Color(colorHex) },
    uAccent: { value: new THREE.Color(accentHex) },
    uOpacity: { value: 0.95 },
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
        float core = pow(clamp(ndotv, 0.0, 1.0), 1.45);
        float rim = pow(clamp(1.0 - ndotv, 0.0, 1.0), 2.2);

        // Scrolling spiral energy bands along beam axis (vUv.y)
        float bandA = 0.5 + 0.5 * sin(vUv.y * 26.0 - uTime * 28.0 + vUv.x * 12.566);
        float bandB = 0.5 + 0.5 * sin(vUv.y * 14.0 - uTime * 19.0 - vUv.x * 6.283);
        float streaks = mix(0.68, 1.25, bandA * 0.65 + bandB * 0.35);

        // Smooth fade at extreme ends of cylinder
        float endFade = smoothstep(0.0, 0.06, vUv.y) * smoothstep(1.0, 0.92, vUv.y);

        vec3 col = mix(uColor, uAccent, smoothstep(0.35, 0.95, core));
        col += vec3(0.45) * pow(core, 3.0);
        col *= streaks * (0.95 + 0.15 * sin(uTime * 32.0)) * uPulse;

        float alpha = (core * 0.85 + rim * 0.55) * endFade * uOpacity;
        gl_FragColor = vec4(col, clamp(alpha, 0.0, 1.0));
      }
    `,
  });
}

export function createMagicCircleMaterial(
  texture: THREE.Texture,
  colorHex = '#B8F2FF',
  opacity = 0.92,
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
        float shimmer = 0.88 + 0.22 * sin(dist * 14.0 - uTime * 7.0);
        vec3 col = mix(uColor, vec3(1.0), tex.r * 0.45) * shimmer * 1.2;
        float a = tex.a * uOpacity;
        if (a < 0.02) discard;
        gl_FragColor = vec4(col, a);
      }
    `,
  });
}
