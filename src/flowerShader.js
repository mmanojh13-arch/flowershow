import * as THREE from 'three';

export function createFlowerMaterial(atlasTexture) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uAtlas: { value: atlasTexture },
      uGather: { value: 0.0 },
      uBloom: { value: 0.0 },
      uTime: { value: 0.0 },
    },
    vertexShader: /* glsl */ `
      attribute vec3 aScatterPos;
      attribute vec3 aBudPos;
      attribute vec3 aBudNormal;
      attribute vec3 aBudTangent;
      attribute vec3 aBloomPos;
      attribute vec3 aBloomNormal;
      attribute vec3 aBloomTangent;
      attribute vec3 aColor;
      attribute vec4 aUvRect;
      attribute float aScale;
      attribute float aAspect;
      attribute float aDelay;
      attribute float aSeed;

      uniform float uGather;
      uniform float uBloom;
      uniform float uTime;

      varying vec2 vUv;
      varying vec3 vColor;
      varying float vAlpha;

      float easeOutCubic(float t) {
        float f = 1.0 - t;
        return 1.0 - f * f * f;
      }

      void main() {
        // Staggered assembly & bloom progress per particle
        float gRaw = clamp(uGather * 1.38 - aDelay * 0.38, 0.0, 1.0);
        float g = easeOutCubic(gRaw);

        float bRaw = clamp(uBloom * 1.24 - aDelay * 0.24, 0.0, 1.0);
        float b = smoothstep(0.0, 1.0, bRaw);

        // Interpolate flower geometry between closed bud and open bloom
        vec3 flowerPos = mix(aBudPos, aBloomPos, b);
        vec3 flowerN = normalize(mix(aBudNormal, aBloomNormal, b) + vec3(1e-5));
        vec3 flowerT = normalize(mix(aBudTangent, aBloomTangent, b) + vec3(1e-5));

        // Swirling vortex motion during initial gather
        float swirlAngle = (1.0 - g) * (2.2 + aSeed * 1.6);
        float cs = cos(swirlAngle);
        float sn = sin(swirlAngle);
        vec3 scatter = aScatterPos;
        scatter.xz = mat2(cs, -sn, sn, cs) * scatter.xz;
        scatter.x += sin(uTime * 3.5 + scatter.y * 4.0 + aSeed * 6.2831) * (1.0 - g) * 0.35;

        vec3 localCenter = mix(scatter, flowerPos, g);

        // Gentle organic sway when assembled
        float heightFactor = clamp((localCenter.y + 2.2) / 3.6, 0.0, 1.0);
        float sway = g * (0.012 + 0.024 * heightFactor);
        localCenter.x += sin(uTime * 1.05 + localCenter.y * 0.85 + aSeed * 3.14) * sway;
        localCenter.z += cos(uTime * 0.88 + localCenter.x * 0.75 + aSeed * 2.1) * sway * 0.7;

        vec4 worldCenter4 = modelMatrix * vec4(localCenter, 1.0);
        vec3 worldCenter = worldCenter4.xyz;
        vec3 viewDir = normalize(cameraPosition - worldCenter);

        // Transform surface frame to world space
        mat3 nMat = mat3(modelMatrix);
        vec3 wN = normalize(nMat * flowerN);
        vec3 wT = normalize(nMat * flowerT);

        // Keep text front-facing (never mirrored) while preserving 3D petal contour
        float rawFacing = dot(wN, viewDir);
        if (rawFacing < 0.0) {
          wN = -wN;
        }
        // Softly tilt surface normal slightly toward camera so edge-on petals remain rich
        vec3 surfN = normalize(mix(wN, viewDir, 0.24));

        // Camera-aligned frame for the scattered streak phase
        vec3 camRight = normalize(vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]));
        vec3 camUp = normalize(vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]));

        // Construct surface-aligned right/up basis ensuring right aligns with wT
        vec3 surfRight = normalize(wT - surfN * dot(wT, surfN) + camRight * 0.001);
        // Ensure surfRight points roughly in positive screen-right hemisphere so text reads left-to-right
        if (dot(surfRight, camRight) < 0.0) {
          surfRight = -surfRight;
        }
        vec3 surfUp = normalize(cross(surfN, surfRight));

        // Blend from camera-facing glitch streaks -> surface-hugging petal calligraphy
        vec3 quadRight = normalize(mix(camRight, surfRight, smoothstep(0.25, 0.9, g)));
        vec3 quadUp = normalize(mix(camUp, surfUp, smoothstep(0.25, 0.9, g)));

        // Horizontal streak elongation during scatter-to-bud fly-in (matching frames 00:01-00:02)
        float streakX = mix(3.4 + aSeed * 1.8, 1.0, smoothstep(0.05, 0.78, g));
        float scaleY = aScale * mix(1.15, 1.0, g);
        float scaleX = scaleY * aAspect * streakX;

        vec3 worldPos = worldCenter + quadRight * (position.x * scaleX) + quadUp * (position.y * scaleY);
        gl_Position = projectionMatrix * viewMatrix * vec4(worldPos, 1.0);

        // Map quad UV [0, 1] into phrase's tight atlas sub-rectangle
        vUv = aUvRect.xy + uv * aUvRect.zw;

        // Soft 3D shading + subtle rim illumination
        vec3 lightDir = normalize(vec3(0.35, 0.85, 0.65));
        float diffuse = 0.84 + 0.36 * max(dot(wN, lightDir), 0.0);
        float backDim = mix(0.76, 1.0, smoothstep(-0.35, 0.35, rawFacing));
        float scatterBoost = mix(1.25, 1.0, g);
        vColor = aColor * diffuse * backDim * scatterBoost;

        // Alpha fades in during initial scatter bursts -> crisp solid once assembled
        vAlpha = mix(0.55 + 0.35 * aSeed, 0.96, g);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D uAtlas;

      varying vec2 vUv;
      varying vec3 vColor;
      varying float vAlpha;

      void main() {
        float mask = texture2D(uAtlas, vUv).a;
        if (mask < 0.05) discard;
        gl_FragColor = vec4(vColor, mask * vAlpha);
      }
    `,
    transparent: true,
    depthWrite: true,
    depthTest: true,
    side: THREE.DoubleSide,
  });
}
