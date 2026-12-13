import {
  BufferAttribute, BufferGeometry, Group, OrthographicCamera, Points, Scene,
  Quaternion, ShaderMaterial, Vector3, WebGLRenderer
} from './vendor/three-r187.js';

const turn = Math.PI * 2;

function makeSignalGeometry(rings, strands) {
  const count = rings * strands;
  const positions = new Float32Array(count * 3);
  const normals = new Float32Array(count * 3);
  const seeds = new Float32Array(count);

  // A (2, 3) torus knot with a fluted cross section. Each ring sits in
  // a local frame perpendicular to the centreline.
  for (let ring = 0; ring < rings; ring++) {
    const t = turn * ring / rings;
    const c = Math.cos(2 * t);
    const s = Math.sin(2 * t);
    const radius = 1.41 + .49 * Math.cos(3 * t);
    const slope = -1.47 * Math.sin(3 * t);
    const tx = slope * c - 2 * radius * s;
    const ty = slope * s + 2 * radius * c;
    const tz = 1.95 * Math.cos(3 * t);
    const length = Math.hypot(tx, ty, tz);
    const bx = -tz * s / length;
    const by = tz * c / length;
    const bz = (tx * s - ty * c) / length;
    const nx = (by * tz - bz * ty) / length;
    const ny = (bz * tx - bx * tz) / length;
    const nz = (bx * ty - by * tx) / length;
    const z = .65 * Math.sin(3 * t);

    for (let strand = 0; strand < strands; strand++) {
      const index = ring * strands + strand;
      const offset = index * 3;
      const angle = turn * (strand + (ring % 2) * .5) / strands;
      const localX = Math.cos(angle);
      const localY = Math.sin(angle);
      const thickness = .35 + .078 * Math.cos(6 * angle + 4 * t) + .054 * Math.sin(3 * t + angle);
      normals[offset] = nx * localX + bx * localY;
      normals[offset + 1] = ny * localX + by * localY;
      normals[offset + 2] = nz * localX + bz * localY;
      positions[offset] = radius * c + thickness * normals[offset];
      positions[offset + 1] = radius * s + thickness * normals[offset + 1];
      positions[offset + 2] = z + thickness * normals[offset + 2];
      seeds[index] = ((Math.imul(index + 1, 0x9e3779b1) >>> 8) & 65535) / 65535;
    }
  }

  return new BufferGeometry()
    .setAttribute('position', new BufferAttribute(positions, 3))
    .setAttribute('surfaceNormal', new BufferAttribute(normals, 3))
    .setAttribute('seed', new BufferAttribute(seeds, 1));
}

const vertexShader = `
  attribute vec3 surfaceNormal;
  attribute float seed;
  uniform float elapsed;
  uniform float dotSize;
  uniform float scrollProgress;
  varying float signal;
  varying float sparkle;
  varying float edge;

  void main() {
    vec3 n = normalize(normalMatrix * surfaceNormal);
    vec3 p = position;
    float wave = sin(position.y * 6.0 + position.x * 2.4 - elapsed * 1.75);
    p += surfaceNormal * wave * (.018 + .065 * scrollProgress);

    vec4 view = modelViewMatrix * vec4(p, 1.0);
    float scanY = 2.8 - mod(elapsed * .62 + 1.2, 5.6);
    float scan = 1.0 - smoothstep(.025, .24, abs(view.y - scanY));
    float sweep = smoothstep(.89, .99, sin(elapsed * 1.4));
    float slice = step(.985, sin(view.y * 39.0 + elapsed * 2.0));
    view.x += sweep * slice * .045;

    float facing = max(n.z, 0.0);
    float key = max(dot(n, normalize(vec3(-.72, .9, .9))), 0.0);
    edge = (1.0 - facing) * step(0.0, n.z);
    signal = (.14 + key * .64 + facing * .15 + scan * .27) * mix(.35, 1.0, step(0.0, n.z));
    sparkle = step(.982, seed) * (.55 + .45 * wave);
    gl_PointSize = dotSize * (1.1 + key * .62 + sparkle * 1.25);
    gl_Position = projectionMatrix * view;
  }
`;

const fragmentShader = `
  varying float signal;
  varying float sparkle;
  varying float edge;
  void main() {
    vec2 pixel = abs(gl_PointCoord - .5);
    float shape = 1.0 - smoothstep(.28, .5, max(pixel.x, pixel.y));
    vec3 green = vec3(.24, .93, .46);
    vec3 mint = vec3(.85, .96, .89);
    float fringe = edge * smoothstep(.06, .48, gl_PointCoord.x - .5);
    vec3 ink = mix(green, mint, clamp((signal - .54) * .92 + sparkle * .56, 0.0, .85));
    ink += vec3(-.12, .0, .16) * fringe;
    gl_FragColor = vec4(ink, shape * clamp(signal + sparkle * .22, 0.0, 1.0));
  }
`;

export function mountSignalScene(hero) {
  const root = document.documentElement;
  const canvas = hero.querySelector('.signal-canvas');
  const stage = hero.querySelector('.hero-stage');
  const coarsePointer = matchMedia('(pointer: coarse)');
  const context = canvas.getContext('webgl2', { alpha: true, antialias: false, powerPreference: 'low-power' });
  if (!context) return;

  const renderer = new WebGLRenderer({ canvas, context });
  const scene = new Scene();
  const camera = new OrthographicCamera(-1, 1, 1, -1, .1, 20);
  camera.position.z = 8;
  const pivot = new Group();
  scene.add(pivot);

  const geometry = coarsePointer.matches ? makeSignalGeometry(316, 44) : makeSignalGeometry(456, 56);
  const uniforms = {
    elapsed: { value: 0 },
    dotSize: { value: 1.6 },
    scrollProgress: { value: 0 }
  };
  const material = new ShaderMaterial({
    uniforms, vertexShader, fragmentShader, transparent: true, depthWrite: false
  });
  const signal = new Points(geometry, material);
  pivot.add(signal);
  signal.rotation.set(-.35, -.30, -.26);
  const restingOrientation = signal.quaternion.clone();
  const rotationStep = new Quaternion();
  const orbitAxis = new Vector3();
  const releaseAxis = new Vector3();
  const dragStart = new Vector3();
  const dragNext = new Vector3();

  let width = 0;
  let height = 0;
  let stageWidth = 0;
  let isVisible = true;
  let contextLost = false;
  let frame = 0;
  let lastTime = 0;
  let elapsed = 0;
  let drag;
  let dragSpeed = 0;
  let lastDragTime = 0;
  let targetX = 0;
  let targetY = 0;
  let angleX = 0;
  let angleY = 0;
  let scroll = 0;
  let targetScroll = 0;

  function resize() {
    const bounds = hero.getBoundingClientRect();
    const art = stage.getBoundingClientRect();
    width = Math.round(bounds.width);
    height = Math.round(bounds.height);
    stageWidth = art.width;
    if (!width || !height || !stageWidth) return;

    const pixelRatio = Math.min(window.devicePixelRatio || 1, coarsePointer.matches ? 1.25 : 1.5);
    renderer.setPixelRatio(pixelRatio);
    renderer.setSize(width, height, false);
    const span = 5.4 / stageWidth;
    camera.left = -width * span / 2;
    camera.right = width * span / 2;
    camera.top = height * span / 2;
    camera.bottom = -height * span / 2;
    camera.updateProjectionMatrix();
    pivot.position.set(
      (art.left - bounds.left + art.width / 2 - width / 2) * span,
      (height / 2 - art.top + bounds.top - art.height / 2) * span,
      0
    );
    uniforms.dotSize.value = Math.max(1.05, stageWidth / 405) * pixelRatio;
    sync();
  }

  function draw(now) {
    frame = 0;
    const delta = lastTime ? Math.min((now - lastTime) / 1000, .1) : 0;
    lastTime = now;
    elapsed += delta;
    const ease = 1 - Math.exp(-5 * delta);
    angleX += (targetX - angleX) * ease;
    angleY += (targetY - angleY) * ease;
    scroll += (targetScroll - scroll) * ease;
    if (!drag) {
      // The spin axis precesses so the object turns over as well as revolving.
      orbitAxis.set(
        .59 + .64 * Math.sin(elapsed * .67),
        .61 + .58 * Math.cos(elapsed * .49),
        .34 + .55 * Math.sin(elapsed * .81)
      ).normalize();
      signal.quaternion.premultiply(rotationStep.setFromAxisAngle(orbitAxis, .86 * delta));

      if (dragSpeed > .02) {
        signal.quaternion.premultiply(rotationStep.setFromAxisAngle(releaseAxis, dragSpeed * delta));
        dragSpeed *= Math.exp(-5.4 * delta);
      }
      signal.quaternion.normalize();
    }
    pivot.rotation.set(angleY + scroll * .46, angleX + scroll * 1.15, -scroll * .28);
    signal.scale.setScalar(1 - scroll * .32);
    uniforms.elapsed.value = elapsed;
    uniforms.scrollProgress.value = scroll;
    renderer.render(scene, camera);
    if (!hero.dataset.scene) hero.dataset.scene = 'live';
    frame = requestAnimationFrame(draw);
  }

  function sync() {
    const enabled = root.dataset.motion === 'full';
    if (!enabled) {
      delete hero.dataset.scene;
      delete hero.dataset.grabbable;
    }
    if (enabled && !document.hidden && isVisible && !contextLost && width && height && stageWidth) {
      if (!frame) frame = requestAnimationFrame(draw);
      return;
    }
    cancelAnimationFrame(frame);
    frame = 0;
    lastTime = 0;
    targetX = 0;
    targetY = 0;
    if (drag) finishDrag(drag);
    if (!enabled) {
      elapsed = 0;
      signal.quaternion.copy(restingOrientation);
      dragSpeed = 0;
      angleX = 0;
      angleY = 0;
      scroll = targetScroll;
    }
  }

  function pointerOnSphere(event, vector) {
    const bounds = stage.getBoundingClientRect();
    const radius = bounds.width * .43;
    const x = (event.clientX - bounds.left - bounds.width / 2) / radius;
    const y = (bounds.top + bounds.height / 2 - event.clientY) / radius;
    const squared = x * x + y * y;
    vector.set(x, y, Math.sqrt(Math.max(0, 1 - squared))).normalize();
  }

  function overStage(event) {
    const bounds = stage.getBoundingClientRect();
    return event.clientX >= bounds.left && event.clientX <= bounds.right &&
      event.clientY >= bounds.top && event.clientY <= bounds.bottom;
  }

  function aim(event) {
    if (!frame) return;
    if (event.pointerId === drag) {
      pointerOnSphere(event, dragNext);
      const delta = Math.max(8, event.timeStamp - lastDragTime) / 1000;
      const angle = Math.acos(Math.max(-1, Math.min(1, dragStart.dot(dragNext))));
      signal.quaternion.premultiply(rotationStep.setFromUnitVectors(dragStart, dragNext)).normalize();
      releaseAxis.crossVectors(dragStart, dragNext).normalize();
      dragSpeed = Math.min(4, angle / delta);
      dragStart.copy(dragNext);
      lastDragTime = event.timeStamp;
      return;
    }

    if (event.pointerType === 'touch') return;
    const bounds = hero.getBoundingClientRect();
    hero.toggleAttribute('data-grabbable', overStage(event) && !event.target.closest('a, button, h1, p, .hero-toolbar'));
    targetX = ((event.clientX - bounds.left) / bounds.width - .5) * 1.2;
    targetY = ((event.clientY - bounds.top) / bounds.height - .5) * .86;
  }

  function finishDrag(pointerId) {
    if (pointerId !== drag) return;
    drag = undefined;
    if (performance.now() - lastDragTime > 140) dragSpeed = 0;
    delete hero.dataset.dragging;
    if (hero.hasPointerCapture(pointerId)) hero.releasePointerCapture(pointerId);
  }

  function updateScroll() {
    if (!isVisible || !height) return;
    targetScroll = Math.min(1, Math.max(0, -hero.getBoundingClientRect().top / height));
  }

  hero.addEventListener('pointermove', aim, { passive: true });
  hero.addEventListener('pointerleave', () => {
    targetX = 0;
    targetY = 0;
    delete hero.dataset.grabbable;
  });
  hero.addEventListener('pointerdown', event => {
    if (!frame || !event.isPrimary || event.button !== 0 ||
        event.target.closest('a, button, h1, p, .hero-toolbar') || !overStage(event)) return;

    drag = event.pointerId;
    pointerOnSphere(event, dragStart);
    lastDragTime = event.timeStamp;
    dragSpeed = 0;
    hero.dataset.dragging = '';
    hero.setPointerCapture(drag);
  }, { passive: true });
  for (const event of ['pointerup', 'pointercancel', 'lostpointercapture']) {
    hero.addEventListener(event, ({ pointerId }) => finishDrag(pointerId));
  }
  addEventListener('scroll', updateScroll, { passive: true });
  document.addEventListener('visibilitychange', sync);
  canvas.addEventListener('webglcontextlost', event => {
    event.preventDefault();
    contextLost = true;
    delete hero.dataset.scene;
    sync();
  });
  canvas.addEventListener('webglcontextrestored', () => {
    contextLost = false;
    sync();
  });
  new MutationObserver(sync).observe(root, { attributes: true, attributeFilter: ['data-motion'] });
  const resizeObserver = new ResizeObserver(resize);
  resizeObserver.observe(hero);
  resizeObserver.observe(stage);
  if ('IntersectionObserver' in window) {
    new IntersectionObserver(([entry]) => {
      isVisible = entry.isIntersecting;
      updateScroll();
      sync();
    }).observe(hero);
  }
  resize();
}
