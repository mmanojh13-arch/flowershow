import * as THREE from 'three';

export const TOTAL_COUNT = 22000;

const PETAL_COUNT = 19300;
const CALYX_COUNT = 700;
const STEM_COUNT = 1000;
const LEAF_COUNT = 500; // per leaf (2 leaves = 1000)

// Deterministic PRNG so the flower composition is consistent and balanced
function createRng(seed = 20261217) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function clamp(x, min, max) {
  return Math.max(min, Math.min(max, x));
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function smoothstep(edge0, edge1, x) {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

function lerpColorHex(hexA, hexB, t, out) {
  const ca = new THREE.Color(hexA);
  const cb = new THREE.Color(hexB);
  out.r = lerp(ca.r, cb.r, t);
  out.g = lerp(ca.g, cb.g, t);
  out.b = lerp(ca.b, cb.b, t);
}

/**
 * Evaluates a single ruffled carnation/peony petal point + surface frame
 * in both closed-bud state and open-bloom state.
 */
function evalPetalPoint(tier, petalAngle, phase, u, v, isBloom) {
  // u in [-1, 1] across width; v in [0, 1] from base to outer ruffled edge
  const budFactor = isBloom ? 1.0 : 0.0;

  // Base attachment ring radius and vertical lift
  const rBase = lerp(tier.rBase * 0.45, tier.rBase, budFactor);
  const yBase = lerp(0.18 + tier.index * 0.015, 0.28 - tier.index * 0.025, budFactor);

  // Petal dimensions
  const len = lerp(tier.length * 0.78, tier.length, budFactor);
  const maxW = lerp(tier.width * 0.44, tier.width, budFactor);

  // Fan profile: narrow at base, broad rounded fan near outer edge
  const widthEnv = Math.pow(v, 0.56) * (1.0 - 0.1 * Math.pow(v, 5.0));

  // Ruffled carnation/peony wave modulation (stronger when bloomed, subtle when budded)
  const ruffleAmp = lerp(0.28, 1.0, budFactor);
  const macroFold = Math.sin(u * Math.PI * 2.4 + phase) * 0.14 * Math.pow(v, 1.2) * ruffleAmp;
  const midCrinkle = Math.sin(u * Math.PI * 7.2 + phase * 2.1) * 0.078 * Math.pow(v, 1.75) * ruffleAmp;
  const fineFringe = Math.sin(u * Math.PI * 19.0 + phase * 3.7) * 0.032 * smoothstep(0.62, 1.0, v) * ruffleAmp;

  // Scalloped radial outer margin
  const scallop = 0.042 * Math.sin(u * Math.PI * 13.0 + phase * 1.4) * smoothstep(0.5, 1.0, v) * ruffleAmp;
  const vEff = v + scallop;

  // Radial tilt from vertical axis:
  // In bud: upright & curving inward near top (goblet/tulip)
  // In bloom: flares outward by tier, with gentle organic cup + recurve at tips
  const budTilt = lerp(0.14, 0.42, tier.norm) * (1.0 - 0.48 * Math.pow(v, 1.7));
  const bloomBaseTilt = lerp(0.26, 1.28, tier.norm);
  const bloomTilt =
    bloomBaseTilt +
    0.22 * Math.pow(v, 1.35) -
    0.16 * smoothstep(0.0, 0.5, v) * (1.0 - tier.norm) +
    0.18 * (1.0 - u * u) * (1.0 - v);

  const tilt = lerp(budTilt, bloomTilt, budFactor);

  // Local petal coordinates before rotating around flower Y axis:
  // s = radial outward distance in petal plane, h = height along petal
  const arcLen = vEff * len;
  const cupCurve = -0.18 * Math.pow(u, 2) * Math.pow(v, 0.9) * lerp(0.65, 1.0, budFactor);

  const radialDist = rBase + arcLen * Math.sin(tilt) + (macroFold + midCrinkle + fineFringe) * 0.55 + cupCurve * 0.25;
  const localY = yBase + arcLen * Math.cos(tilt) + (macroFold - midCrinkle * 0.7) * 0.75;
  const lateral = u * maxW * widthEnv * 0.5;

  // Rotate (radialDist, lateral) by petalAngle around Y
  const cosA = Math.cos(petalAngle);
  const sinA = Math.sin(petalAngle);

  const x = radialDist * cosA - lateral * sinA;
  const z = radialDist * sinA + lateral * cosA;
  const y = localY;

  return new THREE.Vector3(x, y, z);
}

function computePetalFrame(tier, petalAngle, phase, u, v, isBloom) {
  const eps = 0.015;
  const p = evalPetalPoint(tier, petalAngle, phase, u, v, isBloom);
  const pu = evalPetalPoint(tier, petalAngle, phase, clamp(u + eps, -1, 1), v, isBloom);
  const puNeg = evalPetalPoint(tier, petalAngle, phase, clamp(u - eps, -1, 1), v, isBloom);
  const pv = evalPetalPoint(tier, petalAngle, phase, u, clamp(v + eps, 0, 1), isBloom);
  const pvNeg = evalPetalPoint(tier, petalAngle, phase, u, clamp(v - eps, 0, 1), isBloom);

  const dU = pu.sub(puNeg).normalize(); // lateral tangent across petal (text direction)
  const dV = pv.sub(pvNeg).normalize(); // radial direction base -> tip
  const normal = new THREE.Vector3().crossVectors(dU, dV).normalize();

  return { pos: p, normal, tangent: dU };
}

/**
 * Generates instanced attributes for all 22,000 text particles.
 */
export function buildFlowerParticles(atlasEntries) {
  const rng = createRng(20261217);
  const entryCount = atlasEntries.length;

  const scatterPos = new Float32Array(TOTAL_COUNT * 3);
  const budPos = new Float32Array(TOTAL_COUNT * 3);
  const budNormal = new Float32Array(TOTAL_COUNT * 3);
  const budTangent = new Float32Array(TOTAL_COUNT * 3);
  const bloomPos = new Float32Array(TOTAL_COUNT * 3);
  const bloomNormal = new Float32Array(TOTAL_COUNT * 3);
  const bloomTangent = new Float32Array(TOTAL_COUNT * 3);
  const colors = new Float32Array(TOTAL_COUNT * 3);
  const uvRects = new Float32Array(TOTAL_COUNT * 4);
  const scales = new Float32Array(TOTAL_COUNT);
  const aspects = new Float32Array(TOTAL_COUNT);
  const delays = new Float32Array(TOTAL_COUNT);
  const seeds = new Float32Array(TOTAL_COUNT);

  const tmpCol = new THREE.Color();

  // Flower head global tilt toward viewer (~14 deg) so the layered petals read lushly
  const headTiltMatrix = new THREE.Matrix4().makeRotationX(0.24);
  const headOffset = new THREE.Vector3(0, 0.22, 0);

  function transformHeadPoint(pos, normal, tangent) {
    pos.applyMatrix4(headTiltMatrix).add(headOffset);
    normal.applyMatrix4(headTiltMatrix).normalize();
    tangent.applyMatrix4(headTiltMatrix).normalize();
  }

  function writeParticle(idx, data) {
    const i3 = idx * 3;
    const i4 = idx * 4;

    // Scatter position: wide horizontal glitch/swirl ribbon field matching frames 00:01-00:02
    const bandY = (rng() - 0.5) * 6.2;
    const angle = rng() * Math.PI * 2;
    const ringRadius = 1.6 + Math.pow(rng(), 0.7) * 4.4;
    scatterPos[i3] = Math.cos(angle) * ringRadius * 1.25 + (rng() - 0.5) * 2.4;
    scatterPos[i3 + 1] = bandY + (rng() - 0.5) * 0.6;
    scatterPos[i3 + 2] = Math.sin(angle) * ringRadius * 0.75 - 0.5;

    budPos[i3] = data.budPos.x;
    budPos[i3 + 1] = data.budPos.y;
    budPos[i3 + 2] = data.budPos.z;

    budNormal[i3] = data.budNormal.x;
    budNormal[i3 + 1] = data.budNormal.y;
    budNormal[i3 + 2] = data.budNormal.z;

    budTangent[i3] = data.budTangent.x;
    budTangent[i3 + 1] = data.budTangent.y;
    budTangent[i3 + 2] = data.budTangent.z;

    bloomPos[i3] = data.bloomPos.x;
    bloomPos[i3 + 1] = data.bloomPos.y;
    bloomPos[i3 + 2] = data.bloomPos.z;

    bloomNormal[i3] = data.bloomNormal.x;
    bloomNormal[i3 + 1] = data.bloomNormal.y;
    bloomNormal[i3 + 2] = data.bloomNormal.z;

    bloomTangent[i3] = data.bloomTangent.x;
    bloomTangent[i3 + 1] = data.bloomTangent.y;
    bloomTangent[i3 + 2] = data.bloomTangent.z;

    colors[i3] = data.color.r;
    colors[i3 + 1] = data.color.g;
    colors[i3 + 2] = data.color.b;

    const entry = atlasEntries[(idx + Math.floor(rng() * 17)) % entryCount];
    uvRects[i4] = entry.uvRect[0];
    uvRects[i4 + 1] = entry.uvRect[1];
    uvRects[i4 + 2] = entry.uvRect[2];
    uvRects[i4 + 3] = entry.uvRect[3];

    scales[idx] = data.scale;
    aspects[idx] = entry.aspect;
    delays[idx] = data.delay;
    seeds[idx] = rng();
  }

  let cursor = 0;

  // ============================================================================
  // 1. PETALS (19,300 particles across 7 concentric ruffled tiers)
  // ============================================================================
  const tiers = [
    { index: 0, count: 5, rBase: 0.05, length: 0.72, width: 0.62, weight: 0.65 },
    { index: 1, count: 7, rBase: 0.09, length: 0.96, width: 0.90, weight: 0.85 },
    { index: 2, count: 8, rBase: 0.13, length: 1.22, width: 1.20, weight: 1.05 },
    { index: 3, count: 9, rBase: 0.17, length: 1.48, width: 1.46, weight: 1.20 },
    { index: 4, count: 10, rBase: 0.21, length: 1.70, width: 1.68, weight: 1.35 },
    { index: 5, count: 11, rBase: 0.23, length: 1.86, width: 1.84, weight: 1.45 },
    { index: 6, count: 10, rBase: 0.24, length: 1.94, width: 1.88, weight: 1.40 },
  ];

  const maxTierIdx = tiers.length - 1;
  tiers.forEach((t) => {
    t.norm = t.index / maxTierIdx;
  });

  // Build petal list and allocate particles proportionally
  const petals = [];
  let totalWeight = 0;
  for (const tier of tiers) {
    const tierOffset = tier.index * 0.43;
    for (let p = 0; p < tier.count; p++) {
      const angle = (p / tier.count) * Math.PI * 2 + tierOffset + (rng() - 0.5) * 0.08;
      const phase = rng() * Math.PI * 2;
      petals.push({ tier, angle, phase, weight: tier.weight });
      totalWeight += tier.weight;
    }
  }

  let assignedPetalParticles = 0;
  for (let pIdx = 0; pIdx < petals.length; pIdx++) {
    const petal = petals[pIdx];
    const pCount =
      pIdx === petals.length - 1
        ? PETAL_COUNT - assignedPetalParticles
        : Math.round((petal.weight / totalWeight) * PETAL_COUNT);
    assignedPetalParticles += pCount;

    for (let k = 0; k < pCount; k++) {
      // Sample 18% near the ruffled outer edge for a crisp scalloped silhouette
      const isEdge = rng() < 0.18;
      const v = isEdge ? 0.89 + rng() * 0.11 : Math.pow(rng(), 0.62);
      const u = (rng() * 2 - 1) * (0.98 - 0.04 * (1 - v));

      const bud = computePetalFrame(petal.tier, petal.angle, petal.phase, u, v, false);
      const bloom = computePetalFrame(petal.tier, petal.angle, petal.phase, u, v, true);
      transformHeadPoint(bud.pos, bud.normal, bud.tangent);
      transformHeadPoint(bloom.pos, bloom.normal, bloom.tangent);

      // Color gradient: deep wine/plum in inner crevices -> rich rose/magenta -> pale blush pink at ruffled rims
      const baseDepth = smoothstep(0.0, 0.72, v);
      const tierLift = petal.tier.norm * 0.22;
      const edgeHighlight = smoothstep(0.76, 1.0, v) * 0.55 + Math.abs(u) * 0.12;
      const shadeT = clamp(baseDepth * 0.72 + tierLift + edgeHighlight * 0.28 + (rng() - 0.5) * 0.08, 0, 1);

      if (shadeT < 0.45) {
        lerpColorHex('#3b0a25', '#ab3770', shadeT / 0.45, tmpCol);
      } else if (shadeT < 0.82) {
        lerpColorHex('#ab3770', '#df80ae', (shadeT - 0.45) / 0.37, tmpCol);
      } else {
        lerpColorHex('#df80ae', '#fae2ee', (shadeT - 0.82) / 0.18, tmpCol);
      }

      // Subtle scale variation so inner core feels delicate and outer petals lush
      const scale = lerp(0.036, 0.048, rng()) * lerp(0.84, 1.05, petal.tier.norm);
      const delay = petal.tier.norm * 0.18 + v * 0.14 + rng() * 0.12;

      writeParticle(cursor++, {
        budPos: bud.pos,
        budNormal: bud.normal,
        budTangent: bud.tangent,
        bloomPos: bloom.pos,
        bloomNormal: bloom.normal,
        bloomTangent: bloom.tangent,
        color: tmpCol,
        scale,
        delay,
      });
    }
  }

  // ============================================================================
  // 2. CALYX / RECEPTACLE (700 green particles cupping base of petals)
  // ============================================================================
  for (let k = 0; k < CALYX_COUNT; k++) {
    const t = Math.pow(rng(), 0.75); // 0 bottom -> 1 sepal tips
    const theta = rng() * Math.PI * 2;
    const sepalWave = Math.pow(Math.max(0, Math.cos(theta * 3.0)), 1.6);
    const height = lerp(-0.34, 0.22 + sepalWave * 0.24, t);
    const radius = lerp(0.085, 0.34 + sepalWave * 0.08, Math.pow(t, 0.75)) + (rng() - 0.5) * 0.025;

    const pBud = new THREE.Vector3(Math.cos(theta) * radius * 0.86, height - 0.08, Math.sin(theta) * radius * 0.86);
    const pBloom = new THREE.Vector3(Math.cos(theta) * radius, height, Math.sin(theta) * radius);

    const nBud = new THREE.Vector3(Math.cos(theta), 0.15, Math.sin(theta)).normalize();
    const nBloom = new THREE.Vector3(Math.cos(theta), 0.25, Math.sin(theta)).normalize();
    const tang = new THREE.Vector3(-Math.sin(theta), 0.08, Math.cos(theta)).normalize();

    const budT = tang.clone();
    const bloomT = tang.clone();
    transformHeadPoint(pBud, nBud, budT);
    transformHeadPoint(pBloom, nBloom, bloomT);

    lerpColorHex('#1e5731', '#5db36f', clamp(t * 0.8 + rng() * 0.2, 0, 1), tmpCol);

    writeParticle(cursor++, {
      budPos: pBud,
      budNormal: nBud,
      budTangent: budT,
      bloomPos: pBloom,
      bloomNormal: nBloom,
      bloomTangent: bloomT,
      color: tmpCol,
      scale: lerp(0.036, 0.044, rng()),
      delay: 0.08 + rng() * 0.12,
    });
  }

  // ============================================================================
  // 3. STEM (1,000 green particles descending from calyx)
  // ============================================================================
  function evalStemCenter(t) {
    // t = 0 at top under calyx -> t = 1 at bottom (-1.62)
    const y = lerp(-0.02, -1.62, t);
    const x = Math.sin(t * 2.1) * 0.06 - t * 0.03;
    const z = Math.cos(t * 1.6) * 0.03 - 0.03;
    return new THREE.Vector3(x, y, z);
  }

  for (let k = 0; k < STEM_COUNT; k++) {
    const t = rng();
    const theta = rng() * Math.PI * 2;
    const center = evalStemCenter(t);
    const r = lerp(0.082, 0.056, t) * (0.85 + rng() * 0.3);

    const pos = new THREE.Vector3(center.x + Math.cos(theta) * r, center.y, center.z + Math.sin(theta) * r);
    const normal = new THREE.Vector3(Math.cos(theta), 0, Math.sin(theta)).normalize();
    const tangent = new THREE.Vector3(-Math.sin(theta), 0.18, Math.cos(theta)).normalize();

    const lightBias = clamp(0.45 + 0.35 * Math.sin(theta) + (1 - t) * 0.25 + (rng() - 0.5) * 0.15, 0, 1);
    lerpColorHex('#1e5932', '#6ec47f', lightBias, tmpCol);

    writeParticle(cursor++, {
      budPos: pos,
      budNormal: normal,
      budTangent: tangent,
      bloomPos: pos,
      bloomNormal: normal,
      bloomTangent: tangent,
      color: tmpCol,
      scale: lerp(0.036, 0.046, rng()),
      delay: 0.05 + t * 0.16,
    });
  }

  // ============================================================================
  // 4. TWO LEAVES (500 particles each = 1,000 total)
  // ============================================================================
  function buildLeaf(stemT, sideSign, pitchLift, yawOffset, length, maxWidth) {
    const anchor = evalStemCenter(stemT);

    const evalLeafPt = (u, v, isBloom) => {
      // v in [0, 1] along leaf length, u in [-1, 1] across width
      const droop = isBloom ? 1.0 : 0.78;
      const reach = v * length * droop;
      const archY = Math.sin(v * Math.PI * 0.7) * 0.34 * pitchLift + v * 0.26 * pitchLift;
      const leafWidth = maxWidth * Math.sin(Math.pow(v, 0.65) * Math.PI) * 0.5;
      const vFold = Math.abs(u) * 0.06 * (1 - v * 0.4);

      const lx = sideSign * reach;
      const ly = archY + vFold;
      const lz = u * leafWidth + yawOffset * reach;

      return new THREE.Vector3(anchor.x + lx, anchor.y + ly, anchor.z + lz);
    };

    for (let k = 0; k < LEAF_COUNT; k++) {
      const v = Math.pow(rng(), 0.72);
      const u = rng() * 2 - 1;
      const eps = 0.02;

      const pBud = evalLeafPt(u, v, false);
      const pBudU = evalLeafPt(clamp(u + eps, -1, 1), v, false);
      const pBudV = evalLeafPt(u, clamp(v + eps, 0, 1), false);
      const nBud = new THREE.Vector3().crossVectors(pBudU.clone().sub(pBud), pBudV.clone().sub(pBud)).normalize();
      if (nBud.y < 0) nBud.negate();
      const tBud = pBudV.clone().sub(pBud).normalize();

      const pBloom = evalLeafPt(u, v, true);
      const pBloomU = evalLeafPt(clamp(u + eps, -1, 1), v, true);
      const pBloomV = evalLeafPt(u, clamp(v + eps, 0, 1), true);
      const nBloom = new THREE.Vector3().crossVectors(pBloomU.clone().sub(pBloom), pBloomV.clone().sub(pBloom)).normalize();
      if (nBloom.y < 0) nBloom.negate();
      const tBloom = pBloomV.clone().sub(pBloom).normalize();

      const leafShade = clamp(0.25 + v * 0.45 + Math.abs(u) * 0.35 + (rng() - 0.5) * 0.12, 0, 1);
      lerpColorHex('#1e5c33', '#79cf8a', leafShade, tmpCol);

      writeParticle(cursor++, {
        budPos: pBud,
        budNormal: nBud,
        budTangent: tBud,
        bloomPos: pBloom,
        bloomNormal: nBloom,
        bloomTangent: tBloom,
        color: tmpCol,
        scale: lerp(0.036, 0.046, rng()),
        delay: 0.12 + v * 0.14,
      });
    }
  }

  // Left and right graceful upward-sweeping leaves matching frames 00:03-00:05
  buildLeaf(0.54, -1, 0.95, 0.22, 0.96, 0.40);
  buildLeaf(0.42, 1, 1.05, -0.20, 0.98, 0.42);

  // Build InstancedBufferGeometry from a unit quad [-0.5, 0.5]
  const baseQuad = new THREE.PlaneGeometry(1, 1);
  const geo = new THREE.InstancedBufferGeometry();
  geo.index = baseQuad.index;
  geo.attributes.position = baseQuad.attributes.position;
  geo.attributes.uv = baseQuad.attributes.uv;
  geo.instanceCount = TOTAL_COUNT;

  geo.setAttribute('aScatterPos', new THREE.InstancedBufferAttribute(scatterPos, 3));
  geo.setAttribute('aBudPos', new THREE.InstancedBufferAttribute(budPos, 3));
  geo.setAttribute('aBudNormal', new THREE.InstancedBufferAttribute(budNormal, 3));
  geo.setAttribute('aBudTangent', new THREE.InstancedBufferAttribute(budTangent, 3));
  geo.setAttribute('aBloomPos', new THREE.InstancedBufferAttribute(bloomPos, 3));
  geo.setAttribute('aBloomNormal', new THREE.InstancedBufferAttribute(bloomNormal, 3));
  geo.setAttribute('aBloomTangent', new THREE.InstancedBufferAttribute(bloomTangent, 3));
  geo.setAttribute('aColor', new THREE.InstancedBufferAttribute(colors, 3));
  geo.setAttribute('aUvRect', new THREE.InstancedBufferAttribute(uvRects, 4));
  geo.setAttribute('aScale', new THREE.InstancedBufferAttribute(scales, 1));
  geo.setAttribute('aAspect', new THREE.InstancedBufferAttribute(aspects, 1));
  geo.setAttribute('aDelay', new THREE.InstancedBufferAttribute(delays, 1));
  geo.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seeds, 1));

  // Generous bounding sphere to avoid frustum culling during scatter phase
  geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0, 0), 12);

  return geo;
}
