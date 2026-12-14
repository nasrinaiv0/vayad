import {BufferGeometry, CubicBezierCurve3, CurvePath, DoubleSide, Float32BufferAttribute, Group,
  Mesh, MeshBasicMaterial, OrthographicCamera, Scene, Vector3} from 'three';
import {SVGRenderer} from 'three/addons/renderers/SVGRenderer.js';

// Project a tiny 3D mesh as vector faces. Even a WebView without WebGL can show
// the same folds and bank angles, without a second rendering context.
function foldedPlane() {
  const plane = new Group();
  const nose = [16, 0, 1], keel = [-9, 0, -5];
  const materials: MeshBasicMaterial[] = [];
  const geometries: BufferGeometry[] = [];
  function face(color: number, ...vertices: number[][]) {
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new Float32BufferAttribute(vertices.flat(), 3));
    const material = new MeshBasicMaterial({color, side: DoubleSide});
    materials.push(material);
    geometries.push(geometry);
    plane.add(new Mesh(geometry, material));
  }
  // A recessed gold fold and the projecting yellow underside of the two wings.
  for (const side of [-1, 1]) {
    const ridge = [-5, side * 1.45, 0];
    const tip = [-13, side * 11, 2];
    face(0xc49c1d, nose, keel, ridge);
    face(0xe5c83b, [17, -1, -1], [-11, side * 11 - 2, -1], [-4, side * 1.5 - 2, -1]);
    face(side < 0 ? 0xe0e4ee : 0xffffff, nose, tip, ridge);
  }
  return {plane, dispose: () => {
    geometries.forEach(g => g.dispose());
    materials.forEach(m => m.dispose());
  }};
}

const durations = [2050, 2600, 2050, 3450];
const cycle = durations.reduce((a,b) => a+b, 0);

function itinerary(width: number, height: number) {
  const x = (i: number) => width * (2 * i + 1) / 8;
  const y = height - 20;
  const gap = width / 4;
  const point = (u: number, v: number, z = 0) => new Vector3(u, v, z);
  const routes: CurvePath<Vector3>[] = [];
  for (let i = 0; i < 4; i++) {
    const path = new CurvePath<Vector3>();
    let start = point(x(i), y);
    function bend(a: Vector3, b: Vector3, end: Vector3) {
      path.add(new CubicBezierCurve3(start, a, b, end));
      start = end;
    }
    if (i === 3) {
      // Fly around the outside and rejoin the first stop without a jump.
      const edge = Math.min(27, gap * .32);
      bend(point(x(3) + edge, y), point(x(3) + edge, 41), point(x(3) - 3, 31, 3));
      bend(point(width * .68, 11, 5), point(width * .32, 11, 5), point(x(0) + 3, 31, 3));
      bend(point(x(0) - edge, 41), point(x(0) - edge, y), point(x(0), y));
    } else if (i === 1) {
      const mid = width / 2;
      bend(point(x(i) + gap * .26, y), point(mid - 16, 69), point(mid, 59));
      bend(point(mid + 51, 25, 8), point(mid - 51, 25, 10), point(mid, 59, 3));
      bend(point(mid + 16, 69), point(x(i+1) - gap * .26, y), point(x(i+1), y));
    } else {
      bend(point(x(i) + gap * .24, y), point(x(i) + gap * .24, 51), point(x(i) + gap / 2, 51, 4));
      bend(point(x(i) + gap * .76, 51), point(x(i) + gap * .76, y), point(x(i+1), y));
    }
    routes.push(path);
  }
  return routes;
}

export function createFlight(host: HTMLElement, onStop: (index: number) => void) {
  const scene = new Scene();
  const camera = new OrthographicCamera(-1, 1, 1, -1, 1, 300);
  camera.position.z = 120;
  const renderer = new SVGRenderer();
  renderer.setPrecision(2);
  renderer.overdraw = .18;
  const {plane, dispose} = foldedPlane();
  scene.add(plane);
  const path = host.querySelector('path')!;
  const trail = host.querySelectorAll('path')[1]!;
  const thread = path.ownerSVGElement!;
  const paper = renderer.domElement;
  paper.setAttribute('class','flight-paper');
  host.append(paper);

  let routes: CurvePath<Vector3>[] = [];
  let width = 0, height = 0, elapsed = 0, last = 0, frame = 0, stop = -1;
  let playing = false, visible = true;
  let distances: number[] = [];

  function draw() {
    if (!routes.length) return;
    let leg = 0, time = elapsed % cycle;
    while (time >= durations[leg]!) time -= durations[leg++]!;
    const phase = time / durations[leg]!;
    // Slow down near each icon. Keep enough lift to fly straight through the turn.
    const u = phase - .82 * Math.sin(2 * Math.PI * phase) / (2 * Math.PI);
    const route = routes[leg]!;
    const p = route.getPoint(u), heading = route.getTangent(u);
    const at = u < .74 ? leg : (leg + 1) % routes.length;
    if (stop !== at) { stop = at; onStop(at); }
    plane.position.set(p.x - width / 2, height / 2 - p.y, p.z);
    plane.rotation.set(.38 * Math.sin(phase * Math.PI * 2) - .15, -.12,
      -Math.atan2(heading.y,heading.x), 'ZXY');
    plane.scale.setScalar(Math.min(1, width / 270) * (1 + p.z * .018));
    renderer.render(scene,camera);
    const traveled = distances[leg]! + route.getLength() * u;
    trail.setAttribute('stroke-dashoffset',String(36 - traveled));
  }

  function resize() {
    width = host.clientWidth;
    height = host.clientHeight;
    if (!width || !height) return;
    camera.left = -width/2; camera.right = width/2;
    camera.top = height/2; camera.bottom = -height/2;
    camera.updateProjectionMatrix();
    renderer.setSize(width,height);
    routes = itinerary(width,height);
    let length = 0;
    distances = routes.map(route => { const start = length; length += route.getLength(); return start; });
    const d = routes.flatMap(r=>r.getPoints(36)).map((p,i)=>
      (i ? 'L' : 'M') + p.x.toFixed(2) + ' ' + p.y.toFixed(2)).join('') + 'Z';
    thread.setAttribute('viewBox','0 0 ' + width + ' ' + height);
    for (const line of [path,trail]) line.setAttribute('d',d);
    trail.setAttribute('stroke-dasharray','36 ' + (length - 36));
    draw();
  }
  function tick(now: number) {
    if (last) elapsed = (elapsed + Math.min(now - last, 100)) % cycle;
    last = now;
    draw();
    frame = requestAnimationFrame(tick);
  }
  function sync() {
    cancelAnimationFrame(frame);
    last = 0;
    if (playing && visible && !document.hidden) frame = requestAnimationFrame(tick);
  }
  const resizeObserver = new ResizeObserver(resize);
  const visibility = new IntersectionObserver(entries => {
    visible = !!entries[0]?.isIntersecting;
    sync();
  });
  resizeObserver.observe(host);
  visibility.observe(host);
  document.addEventListener('visibilitychange',sync);
  resize();
  return {
    setPlaying(value: boolean) { playing = value; sync(); },
    destroy() {
      cancelAnimationFrame(frame);
      resizeObserver.disconnect();
      visibility.disconnect();
      document.removeEventListener('visibilitychange',sync);
      paper.remove();
      dispose();
    },
  };
}
