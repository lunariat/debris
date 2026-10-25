let debrisData = [];

/* ================= DATA NORMALIZATION ================= */
// Accept alternate catalog headers and keep the original row available.
function normalizeDebrisRow(row, index = 0) {
  const safe = row || {};
  const apogee = parseFloat(safe.APOGEE ?? safe.APOGEE_KM ?? safe.APOGEE_KM_ ?? 0);
  const perigee = parseFloat(safe.PERIGEE ?? safe.PERIGEE_KM ?? safe.PERIGEE_KM_ ?? 0);
  const period = parseFloat(safe.PERIOD ?? safe.ORBIT_PERIOD ?? 0);
  const inclination = parseFloat(safe.INCLINATION ?? safe.INCLINATION_DEG ?? 0);

  return {
    INTLDES: safe.INTLDES || safe.INT_DES || safe.INT_DES_DES || `199${index + 1}-0${index + 1}A`,
    NORAD_CAT_ID: safe.NORAD_CAT_ID || safe.NORAD || safe.CATNUM || 20000 + index,
    OBJECT_TYPE: String(safe.OBJECT_TYPE || safe.TYPE || safe.DEBRIS_TYPE || 'DEBRIS').toUpperCase(),
    SATNAME: safe.SATNAME || safe.NAME || safe.OBJECT_NAME || safe.OBJECT || `FRAGMENT ${index + 1}`,
    COUNTRY: safe.COUNTRY || safe.ORIGIN || safe.ORIGINATING_COUNTRY || 'UNKNOWN',
    LAUNCH: safe.LAUNCH || safe.LAUNCH_DATE || safe.DATE || `1957-01-01`,
    DECAY: safe.DECAY || safe.DECAY_DATE || 'N/A',
    PERIOD: Number.isFinite(period) && period > 0 ? period : (safe.PERIOD || 'N/A'),
    INCLINATION: Number.isFinite(inclination) && inclination > 0 ? inclination : (safe.INCLINATION || 'N/A'),
    APOGEE: Number.isFinite(apogee) && apogee > 0 ? apogee : 450 + ((index * 37) % 1500),
    PERIGEE: Number.isFinite(perigee) && perigee > 0 ? perigee : 300 + ((index * 41) % 1200),
    RCS_SIZE: safe.RCS_SIZE || safe.RCS || safe.RCS_CLASS || 'UNKNOWN',
    RAW: safe
  };
}

// Keep local demos usable when the browser cannot download the CSV.
function buildFallbackData() {
  const countries = ['USA', 'RUS', 'CHN', 'FRA', 'IND', 'JPN', 'ESA', 'UNK'];
  const rcsOptions = ['SMALL', 'MEDIUM', 'LARGE', 'UNKNOWN'];
  const rows = [];

  for (let i = 0; i < 220; i++) {
    const country = countries[i % countries.length];
    const launchYear = 1957 + Math.floor(i / 9);
    const apogee = 420 + ((i * 37) % 1600);
    const perigee = 300 + ((i * 41) % 1400);

    rows.push({
      COUNTRY: country,
      LAUNCH: `${launchYear}-01-15`,
      RCS_SIZE: rcsOptions[i % rcsOptions.length],
      APOGEE: apogee,
      PERIGEE: perigee,
      TYPE: 'DEBRIS',
      NAME: `FRAGMENT ${i + 1}`,
      INTLDES: `199${i + 1}-0${i + 1}A`,
      NORAD: 20000 + i
    });
  }

  return rows.map((row, index) => normalizeDebrisRow(row, index));
}

// Share the parsed catalog with the map and the analysis tab.
function loadDebrisData(callback) {
  Papa.parse('database1.csv', {
    download: true,
    header: true,
    dynamicTyping: true,
    skipEmptyLines: true,
    complete: function(results) {
      if (results.data && results.data.length > 0) {
        debrisData = results.data.map((row, index) => normalizeDebrisRow(row, index));
      } else {
        console.warn('CSV loaded but contained no rows; using built-in debris data instead.');
        debrisData = buildFallbackData();
      }

      if (typeof callback === 'function') callback(debrisData);
    },
    error: function(err) {
      console.warn('CSV not accessible from file://, using built-in debris data instead.', err);
      debrisData = buildFallbackData();
      if (typeof callback === 'function') callback(debrisData);
    }
  });
}

/* SINGLE DEBRIS DATABASE RECORD */
const singleDebrisData = {
  name: "3D Debris",
  type: "Debris Type",
  filter: "6767676",
  orbit: "Debris Node 67",
  alt: "6767 km",
  coords: "0.67, 6.7, 6767",
  altVal: "6.7",
  time: "00067676"
};

/* https://www.andrewconnell.com/courses-modules/teams-tabs/tab-project-overview-convert-to-single-page-app-spa/ */
function switchPage(pageId) {
  const pages = ['home', 'orbit', 'data', 'ethics'];
  const pageNumbers = { 'home': 1, 'orbit': 2, 'data': 3, 'ethics': 4 };

  pages.forEach(p => {
    const pageEl = document.getElementById(`page-${p}`);
    const navBtn = document.getElementById(`nav-${p}`);
    if (p === pageId) {
      pageEl.classList.remove('hidden');
      navBtn.classList.add('btn-wf-active');
    } else {
      pageEl.classList.add('hidden');
      navBtn.classList.remove('btn-wf-active');
    }
  });

  document.getElementById('page-num-display').innerText = pageNumbers[pageId];

  if (pageId === 'orbit') {
    setTimeout(onWindowResize, 50);
  } else if (pageId === 'data') {
    setTimeout(renderCharts, 50);
    if (debrisData.length === 0) {
      loadDebrisData(rows => {
        document.getElementById('catalog-preview').textContent = `${rows.length.toLocaleString()} catalog records`;
      });
    }
  }
}

/* https://threejs.org/docs/#Sphere    https://threejs.org/docs/#SphereGeometry */
let scene, camera, renderer;
let sphereGroup, orbitRingMesh, debrisPointMesh, hitTargetMesh;
let isSphereRotating = true;
let showOrbitRings = true;
let raycaster, mouse;
let isDragging = false;
let prevMouse = { x: 0, y: 0 };

function initThreeJS() {
  const container = document.getElementById('canvas-container');
  const width = container.clientWidth || 400;
  const height = container.clientHeight || 400;

  // 1. Scene
  scene = new THREE.Scene();
  scene.background = new THREE.Color(0xffffff);

  // 2. Camera (Zoomed Out for Full Visibility)
  camera = new THREE.PerspectiveCamera(45, width / height, 0.1, 1000);
  camera.position.set(0, 0, 16);

  // 3. Renderer
  renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setSize(width, height);
  renderer.setPixelRatio(window.devicePixelRatio);
  container.appendChild(renderer.domElement);

  // 4. Parent Group for Rotation
  sphereGroup = new THREE.Group();
  scene.add(sphereGroup);

  // 5. Earth Sphere
  const sphereGeo = new THREE.SphereGeometry(4.5, 24, 24);
  const sphereMat = new THREE.MeshBasicMaterial({
    color: 0x000000,
    wireframe: true,
    transparent: true,
    opacity: 0.85
  });
  const earthSphere = new THREE.Mesh(sphereGeo, sphereMat);
  sphereGroup.add(earthSphere);

  // 6. Orbit Ring Line
  const ringCurve = new THREE.EllipseCurve(0, 0, 7, 7, 0, 2 * Math.PI, false, 0);
  const ringPoints = ringCurve.getPoints(64);
  const ringGeo = new THREE.BufferGeometry().setFromPoints(ringPoints.map(p => new THREE.Vector3(p.x, 0, p.y)));
  const ringMat = new THREE.LineBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.4 });
  orbitRingMesh = new THREE.Line(ringGeo, ringMat);
  orbitRingMesh.rotation.x = Math.PI / 6;
  sphereGroup.add(orbitRingMesh);

  // 7. EXACTLY ONE FLOATING DEBRIS POINT OUTSIDE SPHERE
  const pointGeo = new THREE.SphereGeometry(0.28, 12, 12);
  const pointMat = new THREE.MeshBasicMaterial({ color: 0x000000 });
  debrisPointMesh = new THREE.Mesh(pointGeo, pointMat);

  const posX = 7 * Math.cos(Math.PI / 4);
  const posZ = 7 * Math.sin(Math.PI / 4);
  const posY = posZ * Math.sin(Math.PI / 6);
  const adjustedZ = posZ * Math.cos(Math.PI / 6);

  debrisPointMesh.position.set(posX, posY, adjustedZ);
  sphereGroup.add(debrisPointMesh);

  // Invisible Expanded Hitbox for Click Reliability
  const hitGeo = new THREE.SphereGeometry(0.9, 8, 8);
  const hitMat = new THREE.MeshBasicMaterial({ visible: false });
  hitTargetMesh = new THREE.Mesh(hitGeo, hitMat);
  hitTargetMesh.position.copy(debrisPointMesh.position);
  hitTargetMesh.userData = { isDebris: true };
  sphereGroup.add(hitTargetMesh);

  // 8. Raycaster & Mouse Interactions
  raycaster = new THREE.Raycaster();
  mouse = new THREE.Vector2();

  const dom = renderer.domElement;

  dom.addEventListener('mousedown', (e) => {
    isDragging = true;
    prevMouse = { x: e.clientX, y: e.clientY };
  });

  dom.addEventListener('mousemove', (e) => {
    if (isDragging) {
      const deltaX = e.clientX - prevMouse.x;
      const deltaY = e.clientY - prevMouse.y;

      sphereGroup.rotation.y += deltaX * 0.006;
      sphereGroup.rotation.x += deltaY * 0.006;

      prevMouse = { x: e.clientX, y: e.clientY };
    }
  });

  window.addEventListener('mouseup', () => { isDragging = false; });
  dom.addEventListener('click', onCanvasClick);

  window.addEventListener('resize', onWindowResize);

  animate();
}

function animate() {
  requestAnimationFrame(animate);

  if (isSphereRotating && !isDragging) {
    sphereGroup.rotation.y += 0.002;
  }

  renderer.render(scene, camera);
}

// Convert canvas coordinates to the range expected by the raycaster.
function onCanvasClick(event) {
  const rect = renderer.domElement.getBoundingClientRect();
  mouse.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
  mouse.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;

  raycaster.setFromCamera(mouse, camera);
  const intersects = raycaster.intersectObjects([hitTargetMesh, debrisPointMesh]);

  if (intersects.length > 0) {
    triggerDebrisClick();
  }
}

// Pulse the selected marker and fill the inspector from the sample record.
function triggerDebrisClick() {
  debrisPointMesh.scale.set(1.8, 1.8, 1.8);
  setTimeout(() => debrisPointMesh.scale.set(1.0, 1.0, 1.0), 300);

  const indicator = document.getElementById('inspect-indicator');
  indicator.classList.add('bg-white', 'border-2', 'border-black');
  setTimeout(() => indicator.classList.remove('bg-white', 'border-2', 'border-black'), 300);

  document.getElementById('info-name').innerText = singleDebrisData.name;
  document.getElementById('info-type').innerText = singleDebrisData.type;
  document.getElementById('info-filter').innerText = singleDebrisData.filter;
  document.getElementById('info-orbit').innerText = singleDebrisData.orbit;
  document.getElementById('info-alt').innerText = singleDebrisData.alt;
  document.getElementById('info-coords').innerText = singleDebrisData.coords;
  document.getElementById('info-altval').innerText = singleDebrisData.altVal;
  document.getElementById('info-time').innerText = singleDebrisData.time;
}

function setSphereRotation(enabled) { isSphereRotating = enabled; }
function setOrbitRings(enabled) {
  showOrbitRings = enabled;
  if (orbitRingMesh) orbitRingMesh.visible = enabled;
}

function onWindowResize() {
  const container = document.getElementById('canvas-container');
  if (!container || !renderer) return;
  const width = container.clientWidth;
  const height = container.clientHeight;
  camera.aspect = width / height;
  camera.updateProjectionMatrix();
  renderer.setSize(width, height);
}

// Draw axes in the empty chart frames while the catalog is being prepared.
function renderCharts() {
  document.querySelectorAll('#page-data canvas').forEach(canvas => {
    const context = canvas.getContext('2d');
    context.clearRect(0, 0, canvas.width, canvas.height);
    context.strokeStyle = '#000000';
    context.beginPath();
    context.moveTo(24, 16);
    context.lineTo(24, canvas.height - 20);
    context.lineTo(canvas.width - 16, canvas.height - 20);
    context.stroke();
  });
}

window.addEventListener('load', initThreeJS);
