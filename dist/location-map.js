const radians = Math.PI / 180;
const turn = Math.PI * 2;
const steps = [
  [0, 'earth'],
  [.23, 'country'],
  [.45, 'region'],
  [.68, 'city'],
  [.87, 'point']
];

const cameras = [
  { at: .13, center: [-590, -28], span: [1760, 1100], yaw: -.38, pitch: .78 },
  { at: .34, center: [-560, -26], span: [1510, 870], yaw: -.21, pitch: .61 },
  { at: .56, center: [-78, -.5], span: [258, 145], yaw: -.10, pitch: .46 },
  { at: .78, center: [-1.25, .48], span: [6.9, 5.6], yaw: .10, pitch: .36 },
  { at: 1, center: [0, 0], span: [2.85, 2.2], yaw: .24, pitch: .26 }
];

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const mix = (start, end, amount) => start + (end - start) * amount;
const smooth = (start, end, value) => {
  const x = clamp((value - start) / (end - start), 0, 1);
  return x * x * (3 - 2 * x);
};
const zoomBetween = (start, end, amount) => start * (end / start) ** amount;

function drawEarth(context, width, height, data, progress) {
  const alpha = 1 - smooth(.15, .31, progress);
  if (!alpha) return;

  const flight = smooth(0, .28, progress);
  const longitude = mix(17, 72.1053180268278, flight) * radians;
  const latitude = mix(20, 41.12327697519523, flight) * radians;
  const radius = Math.min(width * .405, height * .42) * mix(1, 1.65, flight);
  const centerX = width * .50;
  const centerY = height * .53;
  const sinLongitude = Math.sin(longitude);
  const cosLongitude = Math.cos(longitude);
  const sinLatitude = Math.sin(latitude);
  const cosLatitude = Math.cos(latitude);

  function project([x, y, z]) {
    const towardsLongitude = x * cosLongitude + z * sinLongitude;
    return [
      centerX + radius * (z * cosLongitude - x * sinLongitude),
      centerY - radius * (y * cosLatitude - towardsLongitude * sinLatitude),
      towardsLongitude * cosLatitude + y * sinLatitude
    ];
  }

  context.save();
  context.globalAlpha = alpha;
  context.beginPath();
  context.arc(centerX, centerY, radius, 0, turn);
  const ocean = context.createRadialGradient(
    centerX - .28 * radius, centerY - .33 * radius, radius * .03,
    centerX, centerY, radius
  );
  ocean.addColorStop(0, '#142920');
  ocean.addColorStop(1, '#0b1510');
  context.fillStyle = ocean;
  context.fill();
  context.clip();

  const dot = clamp(radius / 142, 1.05, 2.4);
  for (const point of data.earthLand) {
    const [x, y, depth] = project(point);
    if (depth <= 0) continue;
    const lit = clamp(depth * .58 + (centerY - y) / radius * .3, -.08, .68);
    context.globalAlpha = alpha * (.22 + lit);
    context.fillStyle = '#6df09b';
    context.fillRect(x - dot / 2, y - dot / 2, dot, dot);
  }

  context.globalAlpha = .57 * alpha;
  context.strokeStyle = '#73c797';
  context.lineWidth = .85;
  context.beginPath();
  for (const coast of data.earthCoast) {
    let previous;
    for (const point of coast) {
      const next = project(point);
      if (next[2] >= 0) {
        if (previous?.[2] >= 0) context.lineTo(next[0], next[1]);
        else if (previous) {
          const t = -previous[2] / (next[2] - previous[2]);
          context.moveTo(mix(previous[0], next[0], t), mix(previous[1], next[1], t));
          context.lineTo(next[0], next[1]);
        } else context.moveTo(next[0], next[1]);
      } else if (previous?.[2] >= 0) {
        const t = previous[2] / (previous[2] - next[2]);
        context.lineTo(mix(previous[0], next[0], t), mix(previous[1], next[1], t));
      }
      previous = next;
    }
  }
  context.stroke();

  const spotLatitude = 41.12327697519523 * radians;
  const spotLongitude = 72.1053180268278 * radians;
  const [x, y, depth] = project([
    Math.cos(spotLatitude) * Math.cos(spotLongitude),
    Math.sin(spotLatitude),
    Math.cos(spotLatitude) * Math.sin(spotLongitude)
  ]);
  if (depth > 0) {
    context.globalAlpha = alpha * (1 - smooth(.16, .245, progress));
    drawPin(context, x, y, 4.5, 0, 1);
  }
  context.restore();

  context.globalAlpha = alpha * .57;
  context.strokeStyle = '#83cea3';
  context.lineWidth = 1;
  context.beginPath();
  context.arc(centerX, centerY, radius, 0, turn);
  context.stroke();
  context.globalAlpha = 1;
}

function drawPin(context, x, y, radius, lineHeight, compression) {
  context.strokeStyle = '#55ff88ae';
  context.lineWidth = 1;
  for (const ring of [radius * 1.22, radius * 2.1]) {
    context.beginPath();
    context.ellipse(x, y, ring, ring * compression, 0, 0, turn);
    context.stroke();
  }
  context.fillStyle = '#55ff88';
  if (lineHeight) {
    context.beginPath();
    context.moveTo(x, y);
    context.lineTo(x, y - lineHeight);
    context.strokeStyle = '#55ff88';
    context.stroke();
  }
  context.fillRect(x - radius * .57, y - lineHeight - radius * .57, radius * 1.14, radius * 1.14);
}

function cameraAt(progress) {
  const current = cameras.findIndex(camera => progress <= camera.at);
  if (current < 1) return cameras[current < 0 ? cameras.length - 1 : 0];
  const previous = cameras[current - 1];
  const next = cameras[current];
  const t = smooth(previous.at, next.at, progress);
  // Weight framing by the current zoom so the destination stays on screen as scale changes.
  const pan = zoomBetween(previous.span[0], next.span[0], t) / previous.span[0];
  return {
    center: next.center.map((coordinate, index) => coordinate + (previous.center[index] - coordinate) * (1 - t) * pan),
    span: next.span.map((span, index) => zoomBetween(previous.span[index], span, t)),
    yaw: mix(previous.yaw, next.yaw, t),
    pitch: mix(previous.pitch, next.pitch, t)
  };
}

function drawAtlas(context, width, height, data, progress) {
  const atlas = smooth(.13, .32, progress);
  if (!atlas) return;

  const { center, span, yaw, pitch } = cameraAt(progress);
  const scale = Math.min(width * .91 / span[0], height * .87 / span[1]);
  const centerX = width * .50;
  const centerY = height * .50;
  const cosYaw = Math.cos(yaw);
  const sinYaw = Math.sin(yaw);
  const cosPitch = Math.cos(pitch);
  const sinPitch = Math.sin(pitch);
  const horizon = Math.max(width, height) * 2.1;

  function project(x, y, elevation) {
    const east = (x - center[0]) * scale;
    const south = (y - center[1]) * scale;
    const horizontal = east * cosYaw - south * sinYaw;
    const heading = east * sinYaw + south * cosYaw;
    const vertical = heading * cosPitch - elevation * sinPitch;
    const depth = heading * sinPitch + elevation * cosPitch;
    const perspective = horizon / Math.max(horizon - depth, horizon * .38);
    return [centerX + horizontal * perspective, centerY + vertical * perspective];
  }

  function trace(lines, elevation = 0, close = false) {
    context.beginPath();
    for (const line of lines) {
      const [x, y] = project(line[0][0], line[0][1], elevation);
      context.moveTo(x, y);
      for (let index = 1; index < line.length; index++) {
        const [px, py] = project(line[index][0], line[index][1], elevation);
        context.lineTo(px, py);
      }
      if (close) context.closePath();
    }
  }

  function drawArea(lines, opacity, depth, fill, edge) {
    if (!opacity) return;
    context.globalAlpha = opacity;
    for (let layer = 3; layer >= 0; layer--) {
      const top = layer === 0;
      trace(lines, -depth * layer / 3, true);
      context.fillStyle = top ? fill : '#10251b';
      context.strokeStyle = top ? edge : '#2c5941';
      context.lineWidth = top ? 1.1 : .85;
      context.fill('evenodd');
      context.stroke();
    }
  }

  const country = atlas * (1 - smooth(.42, .58, progress));
  const region = smooth(.32, .51, progress) * (1 - smooth(.65, .77, progress));
  const city = smooth(.58, .77, progress);
  const address = smooth(.84, .99, progress);

  drawArea(data.outline, country, 24, '#193d2b', '#68c48d');
  const boundaries = country * smooth(.25, .36, progress);
  if (boundaries) {
    trace(data.provinceBorders);
    context.lineWidth = .8;
    context.strokeStyle = '#7ebe95';
    context.globalAlpha = boundaries * .46;
    context.stroke();
  }
  drawArea(data.namangan, region, 19, '#23553b', '#8afaaf');

  if (city > 0) {
    context.globalAlpha = city * .6;
    trace(data.park, 0, true);
    context.fillStyle = '#204f36';
    context.fill('evenodd');

    for (const [layer, color, size, opacity] of [
      ['street', '#82b796', 1.0, .62], ['road', '#a8ddae', 1.65, .91], ['water', '#60c3a1', 2.55, .91]
    ]) {
      trace(data[layer]);
      context.globalAlpha = city * opacity;
      context.strokeStyle = color;
      context.lineWidth = size;
      context.stroke();
    }
  }

  const [x, y] = project(0, 0, 3);
  context.globalAlpha = atlas * mix(.35, 1, address);
  drawPin(context, x, y, mix(4.5, 8, address), mix(0, 37, address), cosPitch);
  context.globalAlpha = 1;
}

export function drawLocation(context, width, height, data, progress) {
  context.clearRect(0, 0, width, height);
  context.lineJoin = 'round';
  context.lineCap = 'round';
  drawEarth(context, width, height, data, progress);
  drawAtlas(context, width, height, data, progress);
}
export async function mountLocationMap(section) {
  const canvas = section.querySelector('.location-canvas');
  const context = canvas.getContext('2d');
  if (!context) return;
  const response = await fetch(new URL('./assets/location-map.json', import.meta.url));
  if (!response.ok) return;
  const data = await response.json();
  const track = section.querySelector('.location-track');
  const panel = section.querySelector('.location-frame');
  const root = document.documentElement;
  let visible = false;
  let frame = 0;

  function draw() {
    frame = 0;
    if (!section.dataset.mapReady) section.dataset.mapReady = 'true';
    const { width, height } = panel.getBoundingClientRect();
    if (!width || !height) return;
    const ratio = Math.min(devicePixelRatio || 1, 1.5);
    const deviceWidth = Math.round(width * ratio);
    const deviceHeight = Math.round(height * ratio);
    if (canvas.width !== deviceWidth || canvas.height !== deviceHeight) {
      canvas.width = deviceWidth;
      canvas.height = deviceHeight;
    }
    const bounds = track.getBoundingClientRect();
    const stickyTop = Number.parseFloat(getComputedStyle(panel).top) || 0;
    const available = Math.max(1, bounds.height - height);
    const progress = root.dataset.motion === 'full' ? clamp((stickyTop - bounds.top) / available, 0, 1) : 1;
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    drawLocation(context, width, height, data, progress);
    const step = steps.findLast(([threshold]) => progress >= threshold)[1];
    if (panel.dataset.mapStep !== step) panel.dataset.mapStep = step;
  }

  function schedule() {
    if (!frame && visible) frame = requestAnimationFrame(draw);
  }

  addEventListener('scroll', schedule, { passive: true });
  new ResizeObserver(schedule).observe(panel);
  new MutationObserver(schedule).observe(root, { attributes: true, attributeFilter: ['data-motion'] });
  if ('IntersectionObserver' in window) {
    new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      schedule();
    }, { rootMargin: '120px' }).observe(track);
  } else {
    visible = true;
    schedule();
  }
}
