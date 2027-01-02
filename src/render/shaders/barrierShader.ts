import * as THREE from 'three';

/**
 * Crystalline prismatic hexagonal Defensive Magic barrier matching Frieren's anime lattice:
 * razor-sharp glowing grid junctions, iridescent cyan-white Fresnel sheen,
 * radial impact shock-ripples, and urgent crimson shatter warning pulse.
 */
export function createHexBarrierMaterial(
  hexTexture: THREE.Texture,
  colorHex = '#7CE8FF',
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uHexMap: { value: hexTexture },
      uColor: { value: new THREE.Color(colorHex) },
      uTime: { value: 0 },
      uOpacity: { value: 0.0 },
      uIntegrity: { value: 1.0 },
      uHitStrength: { value: 0.0 },
      uHitUv: { value: new THREE.Vector2(0.5, 0.5) },
    },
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
      uniform sampler2D uHexMap;
      uniform vec3 uColor;
      uniform float uTime;
      uniform float uOpacity;
      uniform float uIntegrity;
      uniform float uHitStrength;
      uniform vec2 uHitUv;

      varying vec2 vUv;
      varying vec3 vNormalView;
      varying vec3 vViewDir;

      void main() {
        float ndotv = abs(dot(normalize(vNormalView), normalize(vViewDir)));
        float fresnel = pow(clamp(1.0 - ndotv, 0.0, 1.0), 1.75);

        vec2 tiled = vUv * vec2(4.0, 3.0) + vec2(0.0, uTime * 0.06);
        vec4 hex = texture2D(uHexMap, tiled);

        // Subtle prismatic iridescent shift across shield face
        vec3 prism = vec3(
          0.5 + 0.5 * sin(vUv.x * 10.0 + uTime * 2.0),
          0.5 + 0.5 * sin(vUv.x * 10.0 + uTime * 2.0 + 2.094),
          0.5 + 0.5 * sin(vUv.x * 10.0 + uTime * 2.0 + 4.188)
        );

        // Edge pulse when integrity is low (warn player before shatter!)
        float warn = (1.0 - smoothstep(0.0, 0.35, uIntegrity));
        vec3 baseCol = mix(uColor, vec3(1.0, 0.36, 0.44), warn * (0.55 + 0.4 * sin(uTime * 20.0)));
        baseCol = mix(baseCol, prism, 0.16 * fresnel);

        // Sharp concentric impact ripple rings
        float d = distance(vUv, uHitUv);
        float rippleRing = exp(-abs(d - (1.0 - uHitStrength) * 0.58) * 32.0) * uHitStrength;
        float innerRing = exp(-abs(d - (1.0 - uHitStrength) * 0.32) * 36.0) * uHitStrength;
        float hitFlash = (rippleRing + innerRing * 0.7) * 1.85 + uHitStrength * 0.35;

        // Clean octagonal/disc vignette
        float edgeMask = smoothstep(0.52, 0.34, length(vUv - 0.5));
        float latticeBoost = pow(clamp(hex.a, 0.0, 1.0), 0.75);

        vec3 col = baseCol * (0.65 + latticeBoost * 1.55 + fresnel * 1.35) + vec3(0.96, 0.99, 1.0) * hitFlash;
        float alpha = (latticeBoost * 0.72 + fresnel * 0.55 + 0.14 + rippleRing * 0.85) * edgeMask * uOpacity;

        if (alpha < 0.015) discard;
        gl_FragColor = vec4(col, clamp(alpha, 0.0, 1.0));
      }
    `,
  });
}
