import * as THREE from 'three';

/**
 * Crystalline Fresnel hexagonal Defensive Magic barrier with impact UV ripple flashes.
 */
export function createHexBarrierMaterial(
  hexTexture: THREE.Texture,
  colorHex = '#8CE6FF',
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
        float fresnel = pow(clamp(1.0 - ndotv, 0.0, 1.0), 2.1);

        vec2 tiled = vUv * vec2(3.5, 2.5) + vec2(0.0, uTime * 0.04);
        vec4 hex = texture2D(uHexMap, tiled);

        // Edge pulse when integrity is low (warn player before shatter!)
        float warn = (1.0 - smoothstep(0.0, 0.35, uIntegrity));
        vec3 baseCol = mix(uColor, vec3(1.0, 0.42, 0.48), warn * (0.45 + 0.35 * sin(uTime * 18.0)));

        // Impact ripple ring
        float d = distance(vUv, uHitUv);
        float rippleRing = exp(-abs(d - (1.0 - uHitStrength) * 0.55) * 26.0) * uHitStrength;
        float hitFlash = rippleRing * 1.4 + uHitStrength * 0.25;

        // Soft circular disc vignette for curved shield panels
        float edgeMask = smoothstep(0.52, 0.36, length(vUv - 0.5));

        vec3 col = baseCol * (0.55 + hex.a * 1.15 + fresnel * 1.1) + vec3(1.0) * hitFlash;
        float alpha = (hex.a * 0.55 + fresnel * 0.45 + 0.12 + rippleRing * 0.7) * edgeMask * uOpacity;

        if (alpha < 0.015) discard;
        gl_FragColor = vec4(col, clamp(alpha, 0.0, 1.0));
      }
    `,
  });
}
