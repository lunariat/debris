// Update the selected tab before resizing the globe or drawing charts.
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
  }
}


/* https://threejs.org/docs/#Sphere    https://threejs.org/docs/#SphereGeometry */
let scene, camera, renderer;
let sphereGroup, orbitRingMesh;
let isSphereRotating = true;
let showOrbitRings = true;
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

  // 8. Raycaster & Mouse Interactions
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
