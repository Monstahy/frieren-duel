import * as THREE from 'three';

/**
 * Towering blazing anime mana spire shader for Mana Unleash stance:
 * layered upward flame ribbons, white-hot inner edge, and energetic flicker.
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
        float fresnel = pow(clamp(1.0 - ndotv, 0.0, 1.0), 1.4);

        float flameA = 0.5 + 0.5 * sin(vUv.x * 31.4159 + uTime * 5.2);
        float flameB = 0.5 + 0.5 * sin(vUv.y * 16.0 - uTime * 15.0 + flameA * 2.8);
        float flameC = 0.5 + 0.5 * sin(vUv.x * 18.8495 - uTime * 7.0 + vUv.y * 10.0);
        float verticalFade = smoothstep(0.0, 0.10, vUv.y) * smoothstep(1.0, 0.14, vUv.y);

        float tongues = smoothstep(0.25, 0.92, flameB * 0.65 + flameC * 0.35);
        vec3 col = mix(uColor * 1.15, vec3(0.98, 0.99, 1.0), fresnel * 0.55 + tongues * 0.38);
        float a = (fresnel * 1.05 + 0.24) * (0.58 + 0.52 * tongues) * verticalFade * uOpacity;
        if (a < 0.01) discard;
        gl_FragColor = vec4(col * 1.55, clamp(a, 0.0, 1.0));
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
        float edge = pow(clamp(1.0 - ndotv, 0.0, 1.0), 2.8);
        float scan = 0.5 + 0.5 * sin(vUv.y * 22.0 - uTime * 5.2);
        float a = edge * (0.42 + 0.3 * scan) * uOpacity;
        if (a < 0.01) discard;
        gl_FragColor = vec4(uColor * 1.25, clamp(a, 0.0, 0.52));
      }
    `,
  });
}
