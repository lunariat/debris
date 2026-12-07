/* ================= PAGE NAVIGATION ================= */
let debrisData = [];
let catalogRequest;
let dataLoaded = false;

// Use fragments so tabs can be linked and reloaded on a static file server.
function switchPage(pageId, updateHistory = true) {
  const pages = ['home', 'orbit', 'data', 'about'];
  if (!pages.includes(pageId)) pageId = 'home';

  pages.forEach(page => {
    document.getElementById(`page-${page}`).classList.toggle('hidden', page !== pageId);
    document.getElementById(`nav-${page}`).classList.toggle('btn-wf-active', page === pageId);
  });

  const hash = pageId === 'home' ? '' : `#${pageId}`;
  if (updateHistory && window.location.hash !== hash) {
    history.pushState(null, '', window.location.pathname + window.location.search + hash);
  }

  if (pageId === 'orbit') {
    loadDebrisData(rows => {
      if (document.getElementById('page-orbit').classList.contains('hidden')) return;
      if (!renderer) initThreeJS(rows);
      onWindowResize();
    });
  }

  if (pageId === 'data') {
    loadDebrisData(rows => {
      if (dataLoaded || document.getElementById('page-data').classList.contains('hidden')) return;
      processDataAndDrawCharts(rows);
      dataLoaded = true;
    });
  }
}

function routeFromLocation() {
  switchPage(window.location.hash.slice(1) || 'home', false);
}

window.addEventListener('DOMContentLoaded', routeFromLocation);
window.addEventListener('popstate', routeFromLocation);
window.addEventListener('hashchange', routeFromLocation);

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
    APOGEE: Number.isFinite(apogee) && apogee > 0 ? apogee : null,
    PERIGEE: Number.isFinite(perigee) && perigee > 0 ? perigee : null,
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

// Cache the download and normalization so both tabs use the same catalog.
function loadDebrisData(callback) {
  if (!catalogRequest) {
    catalogRequest = new Promise(resolve => {
      const useFallback = () => {
        console.warn('Catalog unavailable; using demo records.');
        resolve(buildFallbackData());
      };

      Papa.parse('database1.csv', {
        download: true,
        header: true,
        dynamicTyping: true,
        skipEmptyLines: true,
        complete(results) {
          if (results.data?.length) {
            resolve(results.data.map(normalizeDebrisRow));
          } else {
            useFallback();
          }
        },
        error: useFallback
      });
    });
  }

  catalogRequest.then(rows => {
    debrisData = rows;
    callback(rows);
  });
}

/* ================= 3D GLOBE ENGINE ================= */
let scene, camera, renderer, sphereGroup, raycaster, mouse;
let debrisPoints = [];
let isDragging = false;
let dragStartX = 0;
let dragStartY = 0;

// Display the selected catalog record, formatting altitude values in kilometers.
function setInfoPanel(info) {
  const safeVal = (value) => value === undefined || value === null || value === '' ? 'N/A' : value;

  document.getElementById('info-intldes').innerText = safeVal(info.intldes);
  document.getElementById('info-norad').innerText = safeVal(info.norad);
  document.getElementById('info-type').innerText = safeVal(info.type);
  document.getElementById('info-name').innerText = safeVal(info.name);
  document.getElementById('info-country').innerText = safeVal(info.country);
  document.getElementById('info-launch').innerText = safeVal(info.launch);
  document.getElementById('info-decay').innerText = safeVal(info.decay);
  document.getElementById('info-period').innerText = safeVal(info.period);
  document.getElementById('info-inclination').innerText = safeVal(info.inclination);
  document.getElementById('info-apogee').innerText = safeVal(info.apogee) !== 'N/A' ? `${info.apogee} km` : 'N/A';
  document.getElementById('info-perigee').innerText = safeVal(info.perigee) !== 'N/A' ? `${info.perigee} km` : 'N/A';
  document.getElementById('info-rcs').innerText = safeVal(info.rcs);
}

// Build the globe once and retain its meshes for filtering and picking.
function initThreeJS(rows = debrisData) {
  const container = document.getElementById('canvas-container');
  if (!container || renderer) return;

  const data = Array.isArray(rows) && rows.length ? rows : buildFallbackData();

  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(90, container.clientWidth / container.clientHeight, 0.1, 1000);
  camera.position.z = 13.5;

  renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setSize(container.clientWidth, container.clientHeight);
  container.appendChild(renderer.domElement);

  sphereGroup = new THREE.Group();
  scene.add(sphereGroup);

  const sphereGeo = new THREE.SphereGeometry(4.5, 24, 24);
  const sphereMat = new THREE.MeshBasicMaterial({ color: 0x38BDF8, wireframe: true, transparent: true, opacity: 0.4 });
  sphereGroup.add(new THREE.Mesh(sphereGeo, sphereMat));

  const pointGeo = new THREE.SphereGeometry(0.055, 6, 6);
  const hitGeo = new THREE.SphereGeometry(0.18, 6, 6);
  const pointMat = new THREE.MeshBasicMaterial({ color: 0xF59E0B });

  debrisPoints = [];

  const renderedRows = data.slice(0, 35936);
  renderedRows.forEach((row, index) => {
    const apogee = row.APOGEE ?? 500;
    const perigee = row.PERIGEE ?? 300;

    // Map real orbital altitudes onto a stable visualization range.
    // Using the mean altitude keeps each debris point near Earth and prevents
    // random radii or an index-dependent offset from pushing objects outward.
    const meanAltitudeKm = (Math.max(100, apogee) + Math.max(100, perigee)) / 2;
    const minAltitude = 100;
    const maxAltitude = 2000;
    const normalizedAltitude = Math.max(0, Math.min(1,
      (meanAltitudeKm - minAltitude) / (maxAltitude - minAltitude)
    ));
    const radius = 5.15 + normalizedAltitude * 3.2;

    // Stable seed-based random sampling distributes both the full dataset and
    // every filtered subset across the entire middle sphere.
    const noradSeed = Number(row.NORAD_CAT_ID || row.NORAD || index);
    const seed = Number.isFinite(noradSeed) ? noradSeed : index;

    const hashValue = (value) => {
      let hash = (Number(value) || 0) | 0;
      hash = Math.imul(hash ^ (hash >>> 16), 0x45d9f3b);
      hash = Math.imul(hash ^ (hash >>> 16), 0x45d9f3b);
      return (hash ^ (hash >>> 16)) >>> 0;
    };

    const random1 = hashValue(seed * 2 + 17) / 4294967295;
    const random2 = hashValue(seed * 3 + 29) / 4294967295;

    const theta = random1 * Math.PI * 2;
    const phi = Math.acos(2 * random2 - 1);

    // Keep each point on or near its altitude shell while adding a tiny
    // deterministic variation so identical NORAD objects do not stack.
    const radiusVariation = (hashValue(seed * 7 + 61) / 4294967295 - 0.5) * 0.16;
    const evenlyDistributedRadius = radius + radiusVariation;

    const mesh = new THREE.Mesh(pointGeo, pointMat);
    mesh.position.set(
      evenlyDistributedRadius * Math.sin(phi) * Math.cos(theta),
      evenlyDistributedRadius * Math.cos(phi),
      evenlyDistributedRadius * Math.sin(phi) * Math.sin(theta)
    );

    const fullData = {
      intldes: row.INTLDES || `199${index + 1}-0${index + 1}A`,
      norad: row.NORAD_CAT_ID || row.NORAD || 20000 + index,
      type: row.OBJECT_TYPE || row.TYPE || 'DEBRIS',
      name: row.SATNAME || row.NAME || `FRAGMENT ${index + 1}`,
      country: row.COUNTRY || 'UNKNOWN',
      launch: row.LAUNCH || 'N/A',
      decay: row.DECAY || 'N/A',
      period: row.PERIOD || 'N/A',
      inclination: row.INCLINATION || 'N/A',
      rcs: row.RCS_SIZE || 'UNKNOWN',
      apogee: row.APOGEE,
      perigee: row.PERIGEE,
      raw: row
    };

    mesh.userData = fullData;

    // Give each small marker a larger invisible target for pointer selection.
    const hit = new THREE.Mesh(hitGeo, new THREE.MeshBasicMaterial({ visible: false }));
    hit.position.copy(mesh.position);
    hit.userData = fullData;

    sphereGroup.add(mesh);
    sphereGroup.add(hit);
    debrisPoints.push({ mesh, hit, data: fullData });
  });

  raycaster = new THREE.Raycaster();
  mouse = new THREE.Vector2();

  // Pointer capture keeps dragging active if the pointer leaves the canvas.
  renderer.domElement.addEventListener('pointerdown', (e) => {
    isDragging = true;
    dragStartX = e.clientX;
    dragStartY = e.clientY;
    renderer.domElement.setPointerCapture(e.pointerId);
  });

  renderer.domElement.addEventListener('pointermove', (e) => {
    if (!isDragging || !sphereGroup) return;
    const deltaX = e.clientX - dragStartX;
    const deltaY = e.clientY - dragStartY;
    dragStartX = e.clientX;
    dragStartY = e.clientY;

    sphereGroup.rotation.y += deltaX * 0.01;
    sphereGroup.rotation.x += deltaY * 0.01;
    sphereGroup.rotation.x = Math.max(-1.2, Math.min(1.2, sphereGroup.rotation.x));
  });

  renderer.domElement.addEventListener('pointerup', () => { isDragging = false; });
  renderer.domElement.addEventListener('pointerleave', () => { isDragging = false; });
  renderer.domElement.addEventListener('click', (e) => {
    const rect = renderer.domElement.getBoundingClientRect();
    mouse.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    mouse.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
    raycaster.setFromCamera(mouse, camera);
    // Three.js raycasts invisible meshes too, so restrict picking to visible points.
    const targets = debrisPoints.filter(point => point.mesh.visible).map(point => point.hit);
    const [intersection] = raycaster.intersectObjects(targets, false);
    if (intersection) setInfoPanel(intersection.object.userData);
  });

  window.addEventListener('resize', onWindowResize);
  setupDebrisFilters(data);
  animate();
}

function animate() {
  requestAnimationFrame(animate);
  if (document.getElementById('page-orbit').classList.contains('hidden')) return;
  if (!isDragging) sphereGroup.rotation.y += 0.002;
  renderer.render(scene, camera);
}

function onWindowResize() {
  const container = document.getElementById('canvas-container');
  if (!container || !renderer || !container.clientWidth || !container.clientHeight) return;
  camera.aspect = container.clientWidth / container.clientHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(container.clientWidth, container.clientHeight);
}

/* ================= LIVE DATA CHARTS ================= */
function setChartDescriptions() {
  const descriptions = {
    chart1: 'Each slice shows a country or entity’s share of the catalog. The six largest shares are shown individually, and all remaining records are grouped under Other.',
    chart2: 'This line adds up debris records by launch year, including debris that has since decayed.',
    chart3: 'This breakdown highlights the size of debris objects. Smaller fragments are usually far more numerous, while larger objects are less common but more dangerous in a collision.',
    chart4: 'This altitude scatter plot shows where debris tends to cluster in low Earth orbit, helping visualize the density of objects at different orbital heights.'
  };

  Object.entries(descriptions).forEach(([chartId, text]) => {
    const el = document.getElementById(`${chartId}-desc`);
    if (el) el.textContent = text;
  });
}

// Count launch records by year, then accumulate those counts in chronological order.
function buildCumulativeDebrisSeries(data) {
  const yearCounts = {};
  data.forEach(row => {
    if (row.LAUNCH) {
      const year = String(row.LAUNCH).substring(0, 4);
      if (year.length === 4 && !Number.isNaN(Number(year))) yearCounts[year] = (yearCounts[year] || 0) + 1;
    }
  });

  const sortedYears = Object.entries(yearCounts).sort((a, b) => a[0].localeCompare(b[0]));
  let cumulativeTotal = 0;
  return sortedYears.map(([year, count]) => {
    cumulativeTotal += count;
    return { year: Number(year), total: cumulativeTotal };
  });
}

// Group the smaller contributors into one slice so the percentages cover the full catalog.
function drawOriginShareChart(data) {
  const countryCounts = new Map();
  data.forEach(row => {
    const country = String(row.COUNTRY ?? '').trim() || 'Unknown';
    countryCounts.set(country, (countryCounts.get(country) ?? 0) + 1);
  });

  const sortedCountries = [...countryCounts].sort((a, b) => b[1] - a[1]);
  const slices = sortedCountries.slice(0, 6);
  const otherCount = sortedCountries.slice(6).reduce((sum, [, count]) => sum + count, 0);
  if (otherCount) slices.push(['Other', otherCount]);

  const formatShare = new Intl.NumberFormat(undefined, {
    style: 'percent',
    minimumFractionDigits: 1,
    maximumFractionDigits: 1
  });
  new Chart(document.getElementById('chart1'), {
    type: 'pie',
    data: {
      labels: slices.map(([country, count]) => `${country} ${formatShare.format(count / data.length)}`),
      datasets: [{
        label: 'Catalog records',
        data: slices.map(([, count]) => count),
        backgroundColor: ['#38BDF8', '#F59E0B', '#A78BFA', '#34D399', '#FB7185', '#FDE68A', '#CBD5E1'],
        borderColor: '#101F5D',
        borderWidth: 1
      }]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        title: { display: true, text: 'Share of Debris Records by Origin', color: '#F8FAFC' },
        // Keep the pie proportional to the full catalog when readers use the key.
        legend: {
          position: 'bottom',
          onClick: null,
          labels: { boxWidth: 12, boxHeight: 12 }
        },
        tooltip: {
          callbacks: {
            label: ({ label, formattedValue }) => `${label} (${formattedValue} records)`
          }
        }
      }
    }
  });
}

function processDataAndDrawCharts(data) {
  Chart.defaults.color = '#F8FAFC';
  Chart.defaults.font.family = "'Inter', sans-serif";

  const optionsBase = {
    responsive: true,
    maintainAspectRatio: false,
    scales: { x: { grid: { color: 'rgba(56, 189, 248, 0.1)' } }, y: { grid: { color: 'rgba(56, 189, 248, 0.1)' } } }
  };

  try {
    drawOriginShareChart(data);

    const cumulativeSeries = buildCumulativeDebrisSeries(data);
    new Chart(document.getElementById('chart2'), {
      type: 'line',
      data: {
        labels: cumulativeSeries.map(item => item.year),
        datasets: [{
          label: 'Cumulative catalog records',
          data: cumulativeSeries.map(item => item.total),
          borderColor: '#F59E0B',
          backgroundColor: 'rgba(245, 158, 11, 0.2)',
          fill: true,
          tension: 0.2
        }]
      },
      options: {
        ...optionsBase,
        scales: {
          ...optionsBase.scales,
          y: {
            ...optionsBase.scales.y,
            beginAtZero: false,
            suggestedMin: 0,
            suggestedMax: Math.max(...cumulativeSeries.map(item => item.total)) * 1.1,
            ticks: {
              callback: (value) => Number(value).toLocaleString()
            }
          }
        },
        plugins: { title: { display: true, text: 'Total Debris by Launch Year (Cumulative)', color: '#F8FAFC' } }
      }
    });

    // Use the same size categories as the orbit filters, including unreported sizes.
    const rcsCounts = { MEDIUM: 0, SMALL: 0, LARGE: 0, UNKNOWN: 0 };
    data.forEach(row => {
      rcsCounts[getRcsSize(row)]++;
    });
    new Chart(document.getElementById('chart3'), {
      type: 'bar',
      data: {
        labels: ['Medium', 'Small', 'Large', 'Size unreported'],
        datasets: [{
          label: 'Catalog records',
          data: Object.values(rcsCounts),
          backgroundColor: ['#38BDF8', '#F59E0B', '#F8FAFC', '#9DA9DF']
        }]
      },
      options: { ...optionsBase, plugins: { title: { display: true, text: 'RCS Size Breakdown', color: '#F8FAFC' } } }
    });

    const scatterData = [];
    data.forEach(row => {
      const ap = parseFloat(row.APOGEE); const pe = parseFloat(row.PERIGEE);
      if (!isNaN(ap) && !isNaN(pe) && ap <= 2000 && pe <= 2000) scatterData.push({ x: pe, y: ap });
    });
    // Sample the scatter plot so dense clusters remain readable.
    const step = Math.max(1, Math.floor(scatterData.length / 500));
    new Chart(document.getElementById('chart4'), {
      type: 'scatter',
      data: {
        datasets: [{
          label: 'Sampled debris records',
          data: scatterData.filter((_, i) => i % step === 0),
          backgroundColor: '#38BDF8',
          pointRadius: 2
        }]
      },
      options: { ...optionsBase, plugins: { title: { display: true, text: 'LEO Altitudes', color: '#F8FAFC' } } }
    });
    setChartDescriptions();
  } catch (e) {
    console.error("Error rendering charts: ", e);
  }
}

/* ================= DEBRIS FILTERS ================= */
let debrisFilter = {
  country: 'ALL',
  yearMin: null,
  yearMax: null,
  rcs: new Set(['SMALL', 'MEDIUM', 'LARGE', 'UNKNOWN'])
};
let filterBounds = { minYear: null, maxYear: null };

function getLaunchYear(row) {
  const value = row.LAUNCH ?? row.launch;
  if (value === undefined || value === null || value === '') return null;
  const match = String(value).match(/(19|20)\d{2}/);
  return match ? Number(match[0]) : null;
}

function getRcsSize(row) {
  const value = row.RCS_SIZE ?? row.rcs;
  if (value === undefined || value === null || String(value).trim() === '') return 'UNKNOWN';
  const normalized = String(value).trim().toUpperCase();
  return ['SMALL', 'MEDIUM', 'LARGE'].includes(normalized) ? normalized : 'UNKNOWN';
}

// Derive filter options and year bounds from the loaded catalog.
function setupDebrisFilters(rows) {
  const countrySelect = document.getElementById('country-filter');
  if (!countrySelect) return;

  const countries = [...new Set(rows
    .map(row => String(row.COUNTRY ?? row.country ?? '').trim())
    .filter(Boolean)
  )].sort((a, b) => a.localeCompare(b));

  countrySelect.innerHTML = '<option value="ALL">All Countries</option>';
  countries.forEach(country => {
    const option = document.createElement('option');
    option.value = country;
    option.textContent = country;
    countrySelect.appendChild(option);
  });

  const years = rows.map(getLaunchYear).filter(year => Number.isFinite(year));
  if (years.length) {
    filterBounds.minYear = Math.min(...years);
    filterBounds.maxYear = Math.max(...years);
  } else {
    filterBounds.minYear = null;
    filterBounds.maxYear = null;
  }

  const minInput = document.getElementById('year-min');
  const maxInput = document.getElementById('year-max');
  if (filterBounds.minYear !== null) {
    [minInput, maxInput].forEach(input => {
      input.min = filterBounds.minYear;
      input.max = filterBounds.maxYear;
    });
    minInput.value = filterBounds.minYear;
    maxInput.value = filterBounds.maxYear;
  }
  debrisFilter.yearMin = filterBounds.minYear;
  debrisFilter.yearMax = filterBounds.maxYear;

  if (!countrySelect.dataset.bound) {
    countrySelect.addEventListener('change', () => {
      debrisFilter.country = countrySelect.value;
      applyDebrisFilters();
    });

    // Keep edits inside the catalog bounds and move the opposite endpoint if needed.
    const readYear = (input, fallback) => {
      if (!/^\d{4}$/.test(input.value.trim())) return fallback;
      return Math.max(filterBounds.minYear, Math.min(filterBounds.maxYear, Number(input.value)));
    };

    minInput.addEventListener('change', () => {
      debrisFilter.yearMin = readYear(minInput, filterBounds.minYear);
      debrisFilter.yearMax = Math.max(debrisFilter.yearMin, debrisFilter.yearMax);
      minInput.value = debrisFilter.yearMin;
      maxInput.value = debrisFilter.yearMax;
      applyDebrisFilters();
    });

    maxInput.addEventListener('change', () => {
      debrisFilter.yearMax = readYear(maxInput, filterBounds.maxYear);
      debrisFilter.yearMin = Math.min(debrisFilter.yearMin, debrisFilter.yearMax);
      minInput.value = debrisFilter.yearMin;
      maxInput.value = debrisFilter.yearMax;
      applyDebrisFilters();
    });

    document.querySelectorAll('input[name="rcs-filter"]').forEach(input => {
      input.addEventListener('change', () => {
        if (input.checked) debrisFilter.rcs.add(input.value);
        else debrisFilter.rcs.delete(input.value);
        applyDebrisFilters();
      });
    });

    document.getElementById('reset-filters').addEventListener('click', resetDebrisFilters);
    countrySelect.dataset.bound = 'true';
  }

  applyDebrisFilters();
}

function resetDebrisFilters() {
  debrisFilter.country = 'ALL';
  debrisFilter.yearMin = filterBounds.minYear;
  debrisFilter.yearMax = filterBounds.maxYear;
  debrisFilter.rcs = new Set(['SMALL', 'MEDIUM', 'LARGE', 'UNKNOWN']);

  document.getElementById('country-filter').value = 'ALL';
  document.getElementById('year-min').value = filterBounds.minYear ?? '';
  document.getElementById('year-max').value = filterBounds.maxYear ?? '';
  document.querySelectorAll('input[name="rcs-filter"]').forEach(input => { input.checked = true; });
  applyDebrisFilters();
}

function matchesDebrisFilters(row) {
  if (!row) return false;

  const country = String(row.COUNTRY ?? row.country ?? '').trim();
  if (debrisFilter.country !== 'ALL' && country !== debrisFilter.country) return false;

  const year = getLaunchYear(row);
  if (year !== null && debrisFilter.yearMin !== null && year < debrisFilter.yearMin) return false;
  if (year !== null && debrisFilter.yearMax !== null && year > debrisFilter.yearMax) return false;
  if (year === null && debrisFilter.yearMin !== null) return false;

  return debrisFilter.rcs.has(getRcsSize(row));
}

// Change mesh visibility in place so filtering preserves the view and object positions.
function applyDebrisFilters() {
  let sphereVisible = 0;

  debrisPoints.forEach(point => {
    const visible = matchesDebrisFilters(point.data.raw);
    point.mesh.visible = visible;
    point.hit.visible = visible;
    if (visible) sphereVisible++;
  });

  const count = document.getElementById('filter-count');
  if (count) {
    count.textContent = `Showing ${sphereVisible.toLocaleString()} / ${debrisData.length.toLocaleString()} objects`;
  }
}
