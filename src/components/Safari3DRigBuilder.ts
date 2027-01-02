import * as THREE from 'three';
import { SafariSpeciesAnimationSpec } from '../data/vybeSafariAnimations';

export interface SafariRigBuildContext {
  trackGeo: <T extends THREE.BufferGeometry>(g: T) => T;
  trackMat: <T extends THREE.Material>(m: T) => T;
  trackTex: <T extends THREE.Texture>(t: T) => T;
}

export interface BuiltSafariRig {
  group: THREE.Group;
  update: (elapsedSec: number, progress: number, reducedMotion?: boolean) => void;
}

function createPatternTexture(
  spec: SafariSpeciesAnimationSpec
): THREE.CanvasTexture | null {
  if (spec.pattern === 'solid' || typeof document === 'undefined') return null;
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  ctx.fillStyle = spec.primaryHex;
  ctx.fillRect(0, 0, size, size);

  if (spec.pattern === 'stripes') {
    ctx.fillStyle = spec.secondaryHex;
    for (let x = -size; x < size * 2; x += 28) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x + 12, 0);
      ctx.lineTo(x + 26, size);
      ctx.lineTo(x + 14, size);
      ctx.closePath();
      ctx.fill();
    }
  } else if (spec.pattern === 'banded') {
    ctx.fillStyle = spec.secondaryHex;
    for (let y = 0; y < size; y += 36) {
      ctx.globalAlpha = 0.55;
      ctx.fillRect(0, y, size, 16);
    }
    ctx.globalAlpha = 1;
  } else if (spec.pattern === 'spots' || spec.pattern === 'rosette') {
    // Deterministic seeded PRNG per species ID so spots stay stable across renders
    let seed = parseInt(spec.safariId, 10) * 2654435761;
    const rand = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    const count = spec.pattern === 'rosette' ? 28 : 42;
    for (let i = 0; i < count; i++) {
      const cx = rand() * size;
      const cy = rand() * size;
      const r = 7 + rand() * 11;
      if (spec.pattern === 'rosette') {
        ctx.strokeStyle = spec.secondaryHex;
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.arc(cx, cy, r, 0, Math.PI * 2);
        ctx.stroke();
        ctx.fillStyle = spec.accentHex;
        ctx.globalAlpha = 0.35;
        ctx.beginPath();
        ctx.arc(cx, cy, r * 0.55, 0, Math.PI * 2);
        ctx.fill();
        ctx.globalAlpha = 1;
      } else {
        ctx.fillStyle = spec.secondaryHex;
        ctx.globalAlpha = 0.85;
        ctx.beginPath();
        ctx.ellipse(cx, cy, r, r * 0.8, rand() * Math.PI, 0, Math.PI * 2);
        ctx.fill();
        ctx.globalAlpha = 1;
      }
    }
  } else if (spec.pattern === 'bicolor') {
    const grad = ctx.createLinearGradient(0, 0, 0, size);
    grad.addColorStop(0, spec.primaryHex);
    grad.addColorStop(0.58, spec.primaryHex);
    grad.addColorStop(0.68, spec.secondaryHex);
    grad.addColorStop(1, spec.secondaryHex);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
  } else if (spec.pattern === 'iridescent') {
    const grad = ctx.createLinearGradient(0, 0, size, size);
    grad.addColorStop(0, spec.primaryHex);
    grad.addColorStop(0.5, spec.secondaryHex);
    grad.addColorStop(1, spec.accentHex);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.needsUpdate = true;
  return tex;
}

export function buildSafariSpeciesRig(
  spec: SafariSpeciesAnimationSpec,
  ctx: SafariRigBuildContext
): BuiltSafariRig {
  const { trackGeo, trackMat, trackTex } = ctx;
  const root = new THREE.Group();
  const bodyPivot = new THREE.Group();
  root.add(bodyPivot);

  const tex = createPatternTexture(spec);
  if (tex) trackTex(tex);

  const bodyMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: tex ? 0xffffff : spec.primaryHex,
      map: tex || undefined,
      roughness: spec.pattern === 'iridescent' ? 0.28 : 0.62,
      metalness: spec.pattern === 'iridescent' ? 0.48 : 0.08,
    })
  );
  const secondaryMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: spec.secondaryHex,
      roughness: 0.68,
      metalness: 0.06,
    })
  );
  const accentMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: spec.accentHex,
      roughness: 0.35,
      metalness: 0.16,
    })
  );
  const eyeMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x0b0e13, roughness: 0.1, metalness: 0.2 })
  );
  const ivoryMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0xf6f1e6, roughness: 0.3, metalness: 0.05 })
  );

  const addEyes = (parent: THREE.Object3D, x: number, y: number, z: number, r = 0.045) => {
    const eyeGeo = trackGeo(new THREE.SphereGeometry(r, 10, 8));
    const l = new THREE.Mesh(eyeGeo, eyeMat);
    const rEye = new THREE.Mesh(eyeGeo, eyeMat);
    l.position.set(x, y, z);
    rEye.position.set(x, y, -z);
    parent.add(l, rEye);
    return [l, rEye] as const;
  };

  const parts: {
    head?: THREE.Object3D;
    neck?: THREE.Object3D;
    jaw?: THREE.Object3D;
    trunk?: THREE.Object3D;
    tail?: THREE.Object3D;
    legs: THREE.Object3D[];
    wings: THREE.Object3D[];
    ears: THREE.Object3D[];
    fins: THREE.Object3D[];
    tentacles: THREE.Object3D[];
    segments: THREE.Object3D[];
    eyes: THREE.Object3D[];
    hood?: THREE.Object3D;
  } = {
    legs: [],
    wings: [],
    ears: [],
    fins: [],
    tentacles: [],
    segments: [],
    eyes: [],
  };

  // --- SPECIES RIG BUILDERS BY ANATOMICAL CLASS ---
  const rig = spec.rig;

  if (
    rig === 'snake'
  ) {
    const segCount = 12;
    for (let i = 0; i < segCount; i++) {
      const r = i === 0 ? 0.18 : 0.16 * (1 - (i / segCount) * 0.68);
      const seg = new THREE.Mesh(
        trackGeo(new THREE.SphereGeometry(r, 14, 10)),
        i % 2 === 0 ? bodyMat : secondaryMat
      );
      seg.scale.set(1.25, 0.88, 1);
      seg.position.set(0.95 - i * 0.19, 0, 0);
      bodyPivot.add(seg);
      parts.segments.push(seg);
    }
    const head = parts.segments[0];
    parts.head = head;
    parts.eyes.push(...addEyes(head, 0.08, 0.06, 0.11, 0.036));
    if (spec.hasHood) {
      const hood = new THREE.Mesh(
        trackGeo(new THREE.CylinderGeometry(0.28, 0.16, 0.1, 18)),
        accentMat
      );
      hood.rotation.z = Math.PI / 2;
      hood.scale.set(1.15, 0.35, 1.4);
      hood.position.set(-0.14, 0, 0);
      head.add(hood);
      parts.hood = hood;
    }
  } else if (
    rig === 'bird_raptor' ||
    rig === 'bird_wader' ||
    rig === 'bird_exotic' ||
    rig === 'bird_penguin' ||
    rig === 'bat' ||
    rig === 'butterfly'
  ) {
    const isPenguin = rig === 'bird_penguin';
    const isButterfly = rig === 'butterfly';
    const isWader = rig === 'bird_wader';

    const torso = new THREE.Mesh(
      trackGeo(new THREE.SphereGeometry(isButterfly ? 0.16 : isPenguin ? 0.36 : 0.32, 18, 14)),
      bodyMat
    );
    torso.scale.set(isPenguin ? 0.92 : isButterfly ? 1.8 : 1.38, isPenguin ? 1.48 : isButterfly ? 0.55 : 0.82, isPenguin ? 0.85 : 0.78);
    bodyPivot.add(torso);

    if (isPenguin) {
      const belly = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.3, 14, 12)), ivoryMat);
      belly.scale.set(0.6, 1.25, 0.72);
      belly.position.set(0.14, -0.04, 0);
      bodyPivot.add(belly);
    }

    const neckGroup = new THREE.Group();
    neckGroup.position.set(isPenguin ? 0.04 : 0.34, isPenguin ? 0.42 : 0.18, 0);
    bodyPivot.add(neckGroup);
    parts.neck = neckGroup;

    if (spec.longNeck && !isButterfly) {
      const neckMesh = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.08, 0.11, 0.62, 12)), bodyMat);
      neckMesh.position.set(0.08, 0.28, 0);
      neckMesh.rotation.z = -0.25;
      neckGroup.add(neckMesh);
    }

    const head = new THREE.Group();
    head.position.set(spec.longNeck ? 0.18 : isButterfly ? 0.08 : 0.12, spec.longNeck ? 0.56 : 0.08, 0);
    neckGroup.add(head);
    parts.head = head;

    const headMesh = new THREE.Mesh(
      trackGeo(new THREE.SphereGeometry(isButterfly ? 0.11 : 0.19, 14, 12)),
      bodyMat
    );
    head.add(headMesh);
    parts.eyes.push(...addEyes(head, 0.08, 0.04, 0.13, 0.032));

    if (!isButterfly) {
      const beakLen = spec.hasBill ? 0.42 : 0.22;
      const beak = new THREE.Mesh(
        trackGeo(new THREE.ConeGeometry(0.07, beakLen, 10)),
        accentMat
      );
      beak.rotation.z = -Math.PI / 2;
      beak.position.set(0.16 + beakLen * 0.4, -0.02, 0);
      head.add(beak);
    }

    if (spec.hasCrest) {
      for (let i = 0; i < 4; i++) {
        const feather = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(0.03, 0.24, 6)), accentMat);
        feather.position.set(-0.04 - i * 0.03, 0.2, (i - 1.5) * 0.05);
        feather.rotation.z = 0.4;
        head.add(feather);
      }
    }

    // Articulated Wings
    const wingSpan = isPenguin ? 0.48 : isButterfly ? 0.92 : rig === 'bird_raptor' ? 1.15 : 0.95;
    const wingGeo = trackGeo(new THREE.BoxGeometry(isButterfly ? 0.56 : 0.5, 0.05, wingSpan));
    wingGeo.translate(0, 0, wingSpan * 0.46);
    for (const side of [-1, 1]) {
      const wingPivot = new THREE.Group();
      wingPivot.position.set(0, isPenguin ? 0.14 : 0.1, side * 0.18);
      if (side === -1) wingPivot.rotation.y = Math.PI;
      const wingMesh = new THREE.Mesh(wingGeo, isButterfly ? accentMat : secondaryMat);
      wingPivot.add(wingMesh);
      bodyPivot.add(wingPivot);
      parts.wings.push(wingPivot);
    }

    // Tail fan (peacock / macaw / raptor)
    if (!isPenguin && !isButterfly) {
      const tail = new THREE.Mesh(
        trackGeo(new THREE.CylinderGeometry(spec.bigTail ? 0.58 : 0.26, 0.1, 0.06, 16)),
        spec.bigTail ? accentMat : secondaryMat
      );
      tail.position.set(-0.56, 0.04, 0);
      tail.rotation.z = Math.PI / 2;
      tail.scale.set(1, 0.35, spec.bigTail ? 1.25 : 0.85);
      bodyPivot.add(tail);
      parts.tail = tail;
    }

    if (isWader || isPenguin) {
      const legLen = isWader ? 0.68 : 0.2;
      for (const side of [-1, 1]) {
        const leg = new THREE.Mesh(
          trackGeo(new THREE.CylinderGeometry(0.032, 0.028, legLen, 8)),
          accentMat
        );
        leg.position.set(-0.04, -0.35 - legLen * 0.38, side * 0.14);
        bodyPivot.add(leg);
        parts.legs.push(leg);
      }
    }
  } else if (
    rig === 'whale' ||
    rig === 'shark' ||
    rig === 'dolphin' ||
    rig === 'fish' ||
    rig === 'pinniped' ||
    rig === 'ray' ||
    rig === 'seahorse'
  ) {
    const isRay = rig === 'ray';
    const isSeahorse = rig === 'seahorse';
    const torso = new THREE.Mesh(
      trackGeo(new THREE.SphereGeometry(isSeahorse ? 0.22 : 0.44, 18, 14)),
      bodyMat
    );
    torso.scale.set(isRay ? 1.2 : isSeahorse ? 0.72 : 1.95, isRay ? 0.26 : isSeahorse ? 1.55 : 0.72, isRay ? 1.65 : 0.75);
    bodyPivot.add(torso);

    const head = new THREE.Group();
    head.position.set(isSeahorse ? 0.14 : 0.74, isSeahorse ? 0.36 : 0.02, 0);
    bodyPivot.add(head);
    parts.head = head;
    parts.eyes.push(...addEyes(head, 0.02, 0.08, isRay ? 0.32 : 0.18, 0.04));

    if (spec.hasBill) {
      const bill = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(0.05, 0.62, 8)), accentMat);
      bill.rotation.z = -Math.PI / 2;
      bill.position.set(0.32, 0, 0);
      head.add(bill);
    }
    if (spec.hasTusks && rig === 'whale') {
      // Narwhal spiral ivory tusk
      const tusk = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(0.045, 0.92, 10)), ivoryMat);
      tusk.rotation.z = -Math.PI / 2.08;
      tusk.position.set(0.48, 0.05, 0);
      head.add(tusk);
    }
    if (rig === 'shark' && spec.name.includes('Hammerhead')) {
      const hammer = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.18, 0.09, 0.68)), bodyMat);
      hammer.position.set(0.14, 0.04, 0);
      head.add(hammer);
    }
    if (rig === 'shark' || rig === 'dolphin' || rig === 'fish') {
      const dorsal = new THREE.Mesh(
        trackGeo(new THREE.ConeGeometry(spec.hasFinSail ? 0.32 : 0.18, spec.hasFinSail ? 0.68 : 0.36, 8)),
        spec.hasFinSail ? accentMat : secondaryMat
      );
      dorsal.scale.set(1.2, 1, 0.25);
      dorsal.position.set(-0.04, spec.hasFinSail ? 0.44 : 0.34, 0);
      dorsal.rotation.z = 0.22;
      bodyPivot.add(dorsal);
      parts.fins.push(dorsal);
    }

    // Articulated tail fluke / caudal fin
    const tailPivot = new THREE.Group();
    tailPivot.position.set(isRay ? -0.62 : isSeahorse ? -0.02 : -0.82, isSeahorse ? -0.45 : 0, 0);
    const fluke = new THREE.Mesh(
      trackGeo(isRay ? new THREE.CylinderGeometry(0.02, 0.05, 0.9, 8) : new THREE.ConeGeometry(0.32, 0.56, 8)),
      secondaryMat
    );
    fluke.rotation.z = isRay ? Math.PI / 2 : -Math.PI / 2;
    fluke.scale.set(1, 0.9, rig === 'whale' || rig === 'dolphin' ? 1.5 : 0.22);
    fluke.position.set(-0.26, 0, 0);
    tailPivot.add(fluke);
    bodyPivot.add(tailPivot);
    parts.tail = tailPivot;

    // Pectoral fins
    for (const side of [-1, 1]) {
      const fin = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(isRay ? 0.72 : 0.38, 0.04, isRay ? 0.85 : 0.42)),
        bodyMat
      );
      fin.position.set(0.18, -0.1, side * (isRay ? 0.58 : 0.34));
      fin.rotation.y = side * -0.35;
      bodyPivot.add(fin);
      parts.fins.push(fin);
    }
  } else if (
    rig === 'octopus' ||
    rig === 'squid' ||
    rig === 'jellyfish' ||
    rig === 'nautilus'
  ) {
    const isJelly = rig === 'jellyfish';
    const isNautilus = rig === 'nautilus';
    const mantle = new THREE.Mesh(
      trackGeo(
        isNautilus
          ? new THREE.TorusGeometry(0.32, 0.16, 14, 28)
          : new THREE.SphereGeometry(0.38, 18, 14)
      ),
      bodyMat
    );
    mantle.scale.set(isJelly ? 1.25 : 1, isJelly ? 0.72 : rig === 'squid' ? 1.45 : 1, 1);
    mantle.position.y = 0.26;
    bodyPivot.add(mantle);
    if (!isJelly) parts.eyes.push(...addEyes(bodyPivot, 0.24, 0.12, 0.2, 0.05));

    const tentCount = isNautilus ? 6 : 8;
    for (let i = 0; i < tentCount; i++) {
      const angle = (i / tentCount) * Math.PI * 2;
      const tPivot = new THREE.Group();
      tPivot.position.set(Math.cos(angle) * 0.2, 0.02, Math.sin(angle) * 0.2);
      const tGeo = trackGeo(new THREE.CylinderGeometry(0.055, 0.015, isJelly ? 0.92 : 0.78, 8));
      tGeo.translate(0, isJelly ? -0.44 : -0.36, 0);
      const tMesh = new THREE.Mesh(tGeo, i % 2 === 0 ? bodyMat : accentMat);
      tPivot.add(tMesh);
      bodyPivot.add(tPivot);
      parts.tentacles.push(tPivot);
    }
  } else if (rig === 'crustacean' || rig === 'turtle' || rig === 'tortoise') {
    const hasShell = rig === 'turtle' || rig === 'tortoise' || spec.hasShell;
    const shell = new THREE.Mesh(
      trackGeo(new THREE.SphereGeometry(0.46, 18, 14)),
      hasShell ? bodyMat : accentMat
    );
    shell.scale.set(1.22, hasShell ? 0.68 : 0.42, 0.96);
    bodyPivot.add(shell);

    const head = new THREE.Group();
    head.position.set(0.56, 0.02, 0);
    bodyPivot.add(head);
    parts.head = head;
    const hMesh = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.18, 12, 10)), secondaryMat);
    head.add(hMesh);
    parts.eyes.push(...addEyes(head, 0.09, 0.06, 0.11, 0.036));

    const legCount = rig === 'crustacean' ? 6 : 4;
    for (let i = 0; i < legCount; i++) {
      const side = i % 2 === 0 ? 1 : -1;
      const row = Math.floor(i / 2);
      const leg = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(rig === 'turtle' ? 0.42 : 0.14, 0.18, rig === 'turtle' ? 0.18 : 0.12)),
        secondaryMat
      );
      leg.position.set(0.28 - row * 0.28, -0.22, side * 0.42);
      bodyPivot.add(leg);
      parts.legs.push(leg);
    }
  } else if (rig === 'frog' || rig === 'axolotl') {
    const isAxo = rig === 'axolotl';
    const body = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.32, 16, 12)), bodyMat);
    body.scale.set(isAxo ? 1.75 : 1.15, isAxo ? 0.65 : 0.78, 0.95);
    bodyPivot.add(body);
    const head = new THREE.Group();
    head.position.set(isAxo ? 0.48 : 0.28, isAxo ? 0.06 : 0.12, 0);
    bodyPivot.add(head);
    parts.head = head;
    parts.eyes.push(...addEyes(head, 0.06, 0.14, 0.16, 0.055));
    if (isAxo) {
      // Feathery external gills
      for (const side of [-1, 1]) {
        for (let g = 0; g < 3; g++) {
          const gill = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(0.03, 0.24, 6)), accentMat);
          gill.position.set(-0.08, 0.04 + g * 0.05, side * 0.22);
          gill.rotation.x = side * (0.9 + g * 0.18);
          head.add(gill);
          parts.fins.push(gill);
        }
      }
    }
    for (const side of [-1, 1]) {
      const hind = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.09, 0.05, 0.42, 10)), secondaryMat);
      hind.position.set(-0.24, -0.2, side * 0.28);
      hind.rotation.z = 0.65;
      bodyPivot.add(hind);
      parts.legs.push(hind);
    }
  } else {
    // --- QUADRUPEDS: feline, elephant, giraffe, hoofed, heavy_quad, canine, primate, bear, rodent, chameleon, lizard, crocodile ---
    const isGiraffe = rig === 'giraffe';
    const isElephant = rig === 'elephant';
    const isCroc = rig === 'crocodile';
    const isLizard = rig === 'lizard' || rig === 'chameleon';
    const isPrimate = rig === 'primate';

    const bodyLen = isCroc ? 1.85 : isLizard ? 1.35 : isElephant ? 1.48 : isPrimate ? 0.92 : 1.24;
    const bodyHeight = isElephant ? 0.72 : isPrimate ? 0.85 : isCroc || isLizard ? 0.34 : 0.56;
    const legLen = isGiraffe ? 1.05 : isElephant ? 0.72 : isCroc || isLizard ? 0.24 : rig === 'rodent' ? 0.28 : 0.58;

    const torso = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.42, 18, 14)), bodyMat);
    torso.scale.set(bodyLen, bodyHeight / 0.56 * 0.88, isElephant ? 1.05 : 0.82);
    torso.position.y = isPrimate ? 0.24 : 0;
    bodyPivot.add(torso);

    // Neck pivot (giraffe / camel / normal)
    const neckPivot = new THREE.Group();
    neckPivot.position.set(isPrimate ? 0.08 : 0.44, isPrimate ? 0.58 : 0.16, 0);
    bodyPivot.add(neckPivot);
    parts.neck = neckPivot;

    if (isGiraffe || spec.longNeck) {
      const neckGeo = trackGeo(new THREE.CylinderGeometry(0.11, 0.16, 1.15, 12));
      neckGeo.translate(0, 0.56, 0);
      const neckMesh = new THREE.Mesh(neckGeo, bodyMat);
      neckMesh.rotation.z = -0.22;
      neckPivot.add(neckMesh);
    }

    const head = new THREE.Group();
    head.position.set(
      isGiraffe ? 0.28 : isElephant ? 0.26 : isCroc ? 0.46 : 0.18,
      isGiraffe ? 1.12 : isPrimate ? 0.18 : 0.12,
      0
    );
    neckPivot.add(head);
    parts.head = head;

    const headMesh = new THREE.Mesh(
      trackGeo(new THREE.SphereGeometry(isElephant ? 0.36 : isCroc ? 0.24 : 0.24, 16, 12)),
      bodyMat
    );
    headMesh.scale.set(isCroc ? 1.95 : 1.15, isCroc ? 0.62 : 0.92, isElephant ? 0.92 : 0.88);
    head.add(headMesh);

    const eyeRadius = rig === 'chameleon' ? 0.075 : 0.038;
    parts.eyes.push(...addEyes(head, isCroc ? 0.12 : 0.14, 0.07, isElephant ? 0.24 : 0.14, eyeRadius));

    // Snout / Roaring Jaw
    const jaw = new THREE.Group();
    jaw.position.set(isCroc ? 0.26 : 0.16, -0.06, 0);
    const snout = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(isCroc ? 0.42 : 0.22, 0.09, isCroc ? 0.22 : 0.16)),
      secondaryMat
    );
    snout.position.set(isCroc ? 0.16 : 0.06, 0, 0);
    jaw.add(snout);
    head.add(jaw);
    parts.jaw = jaw;

    // Lion/Bison/Wildebeest mane
    if (spec.hasMane) {
      const mane = new THREE.Mesh(
        trackGeo(new THREE.TorusGeometry(0.28, 0.13, 12, 24)),
        secondaryMat
      );
      mane.rotation.y = Math.PI / 2;
      mane.position.set(-0.08, 0.02, 0);
      head.add(mane);
    }

    // Elephant trunk & wide flapping ears
    if (isElephant) {
      const trunkPivot = new THREE.Group();
      trunkPivot.position.set(0.32, -0.08, 0);
      const trunkSeg = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.09, 0.055, 0.78, 12)), bodyMat);
      trunkSeg.position.set(0.06, -0.34, 0);
      trunkSeg.rotation.z = 0.22;
      trunkPivot.add(trunkSeg);
      head.add(trunkPivot);
      parts.trunk = trunkPivot;

      for (const side of [-1, 1]) {
        const ear = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.34, 14, 10)), bodyMat);
        ear.scale.set(0.22, 1.05, 0.92);
        ear.position.set(-0.08, 0.06, side * 0.34);
        head.add(ear);
        parts.ears.push(ear);
      }
    } else if (!isCroc && !isLizard) {
      const earScale = spec.longEars ? 1.9 : 0.8;
      for (const side of [-1, 1]) {
        const ear = new THREE.Mesh(
          trackGeo(new THREE.ConeGeometry(0.075, 0.18 * earScale, 8)),
          spec.hasEarTufts ? accentMat : secondaryMat
        );
        ear.position.set(-0.06, 0.22, side * 0.14);
        ear.rotation.x = side * 0.25;
        head.add(ear);
        parts.ears.push(ear);
      }
    }

    // Horns & Tusks
    if (spec.hasHorns && spec.hasHorns !== 'none') {
      if (spec.hasHorns === 'rhino') {
        const h1 = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(0.07, 0.34, 10)), ivoryMat);
        h1.position.set(0.28, 0.14, 0);
        h1.rotation.z = -0.35;
        head.add(h1);
      } else {
        for (const side of [-1, 1]) {
          const horn = new THREE.Mesh(
            trackGeo(new THREE.ConeGeometry(0.042, spec.hasHorns === 'antler' ? 0.48 : 0.36, 8)),
            ivoryMat
          );
          horn.position.set(-0.02, 0.28, side * 0.1);
          horn.rotation.z = spec.hasHorns === 'curved' ? 0.55 : -0.18;
          horn.rotation.x = side * (spec.hasHorns === 'antler' ? 0.55 : 0.25);
          head.add(horn);
        }
      }
    }
    if (spec.hasTusks) {
      for (const side of [-1, 1]) {
        const tusk = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(0.042, 0.44, 8)), ivoryMat);
        tusk.rotation.z = -Math.PI / 2.2;
        tusk.position.set(0.24, -0.12, side * 0.14);
        head.add(tusk);
      }
    }

    // Legs (front/back left/right)
    const xOffsets = isPrimate ? [0.16, -0.16] : [0.36, -0.36];
    for (const xOff of xOffsets) {
      for (const side of [-1, 1]) {
        const legPivot = new THREE.Group();
        legPivot.position.set(xOff, -0.2, side * (isElephant ? 0.28 : 0.22));
        const legGeo = trackGeo(new THREE.CylinderGeometry(isElephant ? 0.12 : 0.068, isElephant ? 0.11 : 0.055, legLen, 10));
        legGeo.translate(0, -legLen * 0.48, 0);
        const legMesh = new THREE.Mesh(legGeo, isCroc || isLizard ? secondaryMat : bodyMat);
        legPivot.add(legMesh);
        bodyPivot.add(legPivot);
        parts.legs.push(legPivot);
      }
    }

    // Tail
    const tailPivot = new THREE.Group();
    tailPivot.position.set(-bodyLen * 0.36, 0.04, 0);
    const tailLen = isCroc ? 0.95 : spec.bigTail ? 0.72 : rig === 'chameleon' ? 0.62 : 0.45;
    const tailMesh = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.05, isCroc ? 0.015 : 0.03, tailLen, 8)),
      secondaryMat
    );
    tailMesh.rotation.z = rig === 'chameleon' ? Math.PI / 1.4 : Math.PI / 2.4;
    tailMesh.position.set(-tailLen * 0.44, rig === 'chameleon' ? -0.14 : 0.06, 0);
    tailPivot.add(tailMesh);
    bodyPivot.add(tailPivot);
    parts.tail = tailPivot;
  }

  // Fit species scale cleanly to viewport
  const s = spec.scale * 0.92;
  root.scale.setScalar(s);
  root.position.set(0, -0.05, 0);

  return {
    group: root,
    update(elapsedSec: number, _progress: number, reducedMotion = false) {
      if (reducedMotion) {
        bodyPivot.position.set(0, Math.sin(elapsedSec * 1.2) * 0.03, 0);
        bodyPivot.rotation.set(0, 0.45, 0);
        return;
      }

      const t = elapsedSec * spec.speed;
      // Subtle stage drift left -> pause/center -> right exit loop feel
      const cycle = Math.sin(elapsedSec * 0.85 * spec.speed);

      // Default gentle breathing & head gaze
      bodyPivot.position.set(cycle * 0.28, Math.abs(Math.sin(t * 2.2)) * 0.06, 0);
      bodyPivot.rotation.set(0, 0.28 + Math.sin(elapsedSec * 0.7) * 0.22, 0);

      // Limb gait
      if (parts.legs.length >= 4) {
        const stride = spec.motion === 'sprint_run' ? 0.75 : spec.motion === 'slow_head_bob' ? 0.2 : 0.46;
        parts.legs.forEach((leg, idx) => {
          const phase = idx === 0 || idx === 3 ? 0 : Math.PI;
          leg.rotation.z = Math.sin(t * 3.8 + phase) * stride;
        });
      } else if (parts.legs.length === 2) {
        parts.legs[0].rotation.z = Math.sin(t * 3.4) * 0.42;
        parts.legs[1].rotation.z = -Math.sin(t * 3.4) * 0.42;
      }

      // Species-specific motion scripts
      switch (spec.motion) {
        case 'walk_pause_roar': {
          const roarPhase = Math.max(0, Math.sin(elapsedSec * 1.8));
          bodyPivot.rotation.y = 0.2 + roarPhase * 0.55;
          if (parts.jaw) parts.jaw.rotation.z = -roarPhase * 0.45;
          if (parts.head) parts.head.rotation.z = roarPhase * 0.14;
          break;
        }
        case 'crawl_eye_swivel': {
          bodyPivot.position.x = cycle * 0.35;
          parts.eyes.forEach((eye, i) => {
            eye.rotation.y = Math.sin(t * (2.6 + i * 0.9)) * 0.7;
            eye.rotation.x = Math.cos(t * (1.8 + i * 1.1)) * 0.4;
          });
          if (parts.tail) parts.tail.rotation.z = Math.sin(t * 2.2) * 0.25;
          break;
        }
        case 'trunk_raise_walk': {
          if (parts.trunk) parts.trunk.rotation.z = Math.sin(t * 1.6) * 0.48 + 0.52;
          parts.ears.forEach((ear, i) => {
            ear.rotation.y = (i === 0 ? -1 : 1) * (0.18 + Math.sin(t * 2.8) * 0.24);
          });
          break;
        }
        case 'graceful_neck_stride': {
          if (parts.neck) parts.neck.rotation.z = Math.sin(t * 1.4) * 0.18;
          if (parts.head) parts.head.rotation.y = Math.sin(t * 1.2) * 0.32;
          break;
        }
        case 'sprint_run': {
          bodyPivot.position.y = Math.abs(Math.sin(t * 5.2)) * 0.22;
          bodyPivot.rotation.z = Math.sin(t * 5.2) * 0.08;
          break;
        }
        case 'chest_display': {
          const rise = Math.max(0, Math.sin(t * 1.8));
          bodyPivot.rotation.z = rise * 0.24;
          bodyPivot.position.y = rise * 0.18;
          if (parts.legs.length >= 2) {
            parts.legs[0].rotation.x = -rise * 0.6;
            parts.legs[1].rotation.x = rise * 0.6;
          }
          break;
        }
        case 'soar_glide':
        case 'flap_fly': {
          const flapFreq = spec.motion === 'soar_glide' ? 2.4 : 6.2;
          const flapAmp = spec.motion === 'soar_glide' ? 0.38 : 0.72;
          bodyPivot.position.y = Math.sin(t * 2.1) * 0.28 + 0.16;
          bodyPivot.rotation.x = Math.sin(t * 1.5) * 0.12;
          parts.wings.forEach((w, i) => {
            const side = i === 0 ? -1 : 1;
            w.rotation.x = side * Math.sin(t * flapFreq) * flapAmp;
          });
          break;
        }
        case 'head_turn_wingspan': {
          if (parts.head) parts.head.rotation.y = Math.sin(t * 1.7) * 0.85;
          parts.wings.forEach((w, i) => {
            w.rotation.x = (i === 0 ? -1 : 1) * (0.35 + Math.sin(t * 2.8) * 0.28);
          });
          break;
        }
        case 'wing_fan_display': {
          if (parts.tail) {
            const fan = 0.8 + Math.max(0, Math.sin(t * 1.5)) * 0.65;
            parts.tail.scale.set(1, fan, fan);
          }
          parts.wings.forEach((w, i) => {
            w.rotation.x = (i === 0 ? -1 : 1) * Math.sin(t * 2.2) * 0.32;
          });
          break;
        }
        case 'swim_leap': {
          const leap = Math.sin(t * 2.1);
          bodyPivot.position.y = leap * 0.42;
          bodyPivot.rotation.z = Math.cos(t * 2.1) * 0.38;
          if (parts.tail) parts.tail.rotation.z = Math.sin(t * 5.2) * 0.42;
          break;
        }
        case 'undulating_glide':
        case 'shark_cruise': {
          bodyPivot.position.y = Math.sin(t * 1.6) * 0.12;
          bodyPivot.rotation.y = 0.25 + Math.sin(t * 1.1) * 0.28;
          if (parts.tail) parts.tail.rotation.y = Math.sin(t * 4.4) * 0.42;
          parts.fins.forEach((f, idx) => {
            f.rotation.x = Math.sin(t * 2.8 + idx) * 0.22;
          });
          break;
        }
        case 'tentacle_wave': {
          bodyPivot.position.y = Math.sin(t * 1.8) * 0.22;
          parts.tentacles.forEach((tn, idx) => {
            tn.rotation.x = Math.sin(t * 3.1 + idx * 0.78) * 0.45;
            tn.rotation.z = Math.cos(t * 2.5 + idx * 0.62) * 0.38;
          });
          break;
        }
        case 'serpentine_slither':
        case 'cobra_hood_rise': {
          parts.segments.forEach((seg, idx) => {
            seg.position.z = Math.sin(t * 4.1 - idx * 0.65) * 0.24;
            if (spec.motion === 'cobra_hood_rise' && idx < 4) {
              seg.position.y = (4 - idx) * 0.14;
            }
          });
          if (parts.hood) {
            const flare = 1.0 + Math.max(0, Math.sin(t * 2.0)) * 0.45;
            parts.hood.scale.set(1.15, 0.35, 1.35 * flare);
          }
          break;
        }
        case 'waddle_slide': {
          const slide = Math.sin(t * 1.2) > 0.25;
          if (slide) {
            bodyPivot.rotation.z = -1.2;
            bodyPivot.position.y = -0.22;
          } else {
            bodyPivot.rotation.z = Math.sin(t * 5.6) * 0.18;
            bodyPivot.position.y = 0.05;
          }
          break;
        }
        case 'leap_hop': {
          const hop = Math.abs(Math.sin(t * 3.2));
          bodyPivot.position.y = hop * 0.48;
          bodyPivot.rotation.z = Math.cos(t * 3.2) * 0.22;
          break;
        }
        case 'sentry_pop': {
          const pop = Math.max(0, Math.sin(t * 1.8));
          bodyPivot.position.y = pop * 0.26;
          if (parts.head) parts.head.rotation.y = Math.sin(t * 3.6) * 0.55;
          break;
        }
        case 'scuttle_sideways': {
          bodyPivot.position.x = Math.sin(t * 3.4) * 0.38;
          bodyPivot.rotation.y = Math.PI / 2;
          parts.legs.forEach((leg, i) => {
            leg.rotation.x = Math.sin(t * 7.2 + i) * 0.35;
          });
          break;
        }
        case 'hover_pulse':
        case 'float_drift': {
          const pulse = 1 + Math.sin(t * 2.8) * 0.08;
          bodyPivot.scale.setScalar(pulse);
          bodyPivot.position.y = Math.sin(t * 1.6) * 0.22;
          parts.tentacles.forEach((tn, idx) => {
            tn.rotation.x = Math.sin(t * 2.6 + idx * 0.8) * 0.26;
          });
          break;
        }
        default: {
          if (parts.head) parts.head.rotation.y = Math.sin(t * 1.5) * 0.3;
          break;
        }
      }
    },
  };
}
