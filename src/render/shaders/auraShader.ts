import * as THREE from 'three';

/**
 * Towering Fresnel mana spire shader for Mana Unleash stance.
 */
export function createAuraSpireMaterial(colorHex: string): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    uniforms: {
      uColor: { value: new THREE.Color(colorHex) },
      uTime: { value: 0 },
      uOpacity: { value: 0.0 },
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
        float fresnel = pow(clamp(1.0 - ndotv, 0.0, 1.0), 1.65);

        float flameA = 0.5 + 0.5 * sin(vUv.x * 25.132 + uTime * 3.5);
        float flameB = 0.5 + 0.5 * sin(vUv.y * 12.0 - uTime * 10.0 + flameA * 2.2);
        float verticalFade = smoothstep(0.0, 0.14, vUv.y) * smoothstep(1.0, 0.18, vUv.y);

        vec3 col = mix(uColor, vec3(1.0), fresnel * 0.45 + flameB * 0.18);
        float a = (fresnel * 0.9 + 0.18) * (0.65 + 0.35 * flameB) * verticalFade * uOpacity;
        if (a < 0.01) discard;
        gl_FragColor = vec4(col * 1.25, clamp(a, 0.0, 1.0));
      }
    `,
  });
}

/**
 * Subtle stealth shimmer ring/shell for Mana Conceal stance.
 */
export function createConcealShimmerMaterial(colorHex: string): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.FrontSide,
    uniforms: {
      uColor: { value: new THREE.Color(colorHex) },
      uTime: { value: 0 },
      uOpacity: { value: 0.0 },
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
        float edge = pow(clamp(1.0 - ndotv, 0.0, 1.0), 3.0);
        float scan = 0.5 + 0.5 * sin(vUv.y * 18.0 - uTime * 4.0);
        float a = edge * (0.35 + 0.25 * scan) * uOpacity;
        if (a < 0.01) discard;
        gl_FragColor = vec4(uColor, clamp(a, 0.0, 0.45));
      }
    `,
  });
}
