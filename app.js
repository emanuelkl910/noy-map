// מפת הנוי · נאות סמדר
// Leaflet על תצלום אוויר חי, נתונים משותפים ב-Firestore (או במכשיר בלבד במצב ניסיון)
// הערה: Firestore לא שומר מערך בתוך מערך, לכן פינות אזור נשמרות כ-{lat,lng}
const CFG = window.NOY_CONFIG || {};
const FB_VER = '10.14.1';

const WORKS = ['עישוב', 'קומפוסט', 'גזם', 'השקיה', 'שתילה'];
const TYPES = {
  areas: { name: 'אזורי נוי', one: 'אזור עבודה', kind: 'poly', color: 'var(--c-areas)',
    fields: [{ k: 'name', l: 'שם האזור', t: 'text', ph: 'למשל: הגינה מול חדר האוכל' }, { k: 'date', l: 'תאריך העבודה', t: 'date' }, { k: 'work', l: 'מה עשינו', t: 'chips', o: WORKS }, { k: 'notes', l: 'הערות', t: 'area' }] },
  wood: { name: 'עץ להסקה', one: 'ערימת עץ', kind: 'pt', color: 'var(--c-wood)',
    fields: [{ k: 'name', l: 'מה יש בערימה', t: 'text', ph: 'למשל: גזעי אקליפטוס' }, { k: 'size', l: 'גודל', t: 'select', o: ['קטנה', 'בינונית', 'גדולה'] }, { k: 'date', l: 'מתאריך', t: 'date' }, { k: 'notes', l: 'הערות', t: 'area' }] },
  req: { name: 'בקשות פרטיות', one: 'בקשה', kind: 'pt', color: 'var(--c-req)',
    fields: [{ k: 'name', l: 'שם הדייר/ת', t: 'text' }, { k: 'work', l: 'העבודה הנדרשת', t: 'area' }, { k: 'status', l: 'מצב', t: 'select', o: ['פתוח', 'בטיפול', 'בוצע'] }, { k: 'date', l: 'תאריך הבקשה', t: 'date' }] },
  prune: { name: 'ערימות גזם', one: 'ערימת גזם', kind: 'pt', color: 'var(--c-prune)',
    fields: [{ k: 'notes', l: 'הערה', t: 'text', ph: 'למשל: גזם דקלים, צריך טנדר' }, { k: 'date', l: 'מתאריך', t: 'date' }] },
  palms: { name: 'תמרים להורדת תפרחות', one: 'עץ תמר', kind: 'pt', color: 'var(--c-palms)',
    fields: [{ k: 'group', l: 'קבוצה / מקום', t: 'text', ph: 'למשל: שדרת הכניסה', list: true }, { k: 'notes', l: 'הערות', t: 'text' }, { k: 'done', l: 'טופל העונה', t: 'check' }] }
};

const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const today = () => { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
const parseD = s => { const [y, m, d] = String(s || '').split('-').map(Number); return y ? new Date(y, m - 1, d) : null; };
const fmtD = s => { const d = parseD(s); return d ? d.toLocaleDateString('he-IL', { day: 'numeric', month: 'long', year: 'numeric' }) : ''; };
const daysAgo = s => { const d = parseD(s); return d ? Math.floor((Date.now() - d) / 864e5) : 9999; };
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

/* ---------- state ---------- */
const items = new Map(), layers = new Map();
const visible = { areas: true, wood: true, req: true, prune: true, palms: true };
let selType = 'palms', areaRange = 'all', mode = null, hlId = null, lastDeleted = null;
let store = null; // {put(it), del(id), label}
const LS = 'noymap.app.v1';

/* ---------- map ---------- */
const map = L.map('map', { zoomControl: true, maxZoom: 21 }).setView(CFG.center || [30.0475, 35.0236], CFG.zoom || 17);
/* ---------- basemaps (מודולרי: אפשר להוסיף בעתיד שכבת DWG) ---------- */
const esriAttr = 'Esri, Maxar, Earthstar Geographics';
const BASEMAPS = {
  esri: {
    name: 'Esri',
    make: async () => CFG.arcgisKey
      ? L.tileLayer('https://static-map-tiles-api.arcgis.com/arcgis/rest/services/static-basemap-tiles-service/v1/arcgis/imagery/static/tile/{z}/{y}/{x}?token=' + encodeURIComponent(CFG.arcgisKey), { maxZoom: 21, maxNativeZoom: 18, attribution: 'Powered by Esri | ' + esriAttr })
      : L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', { maxZoom: 21, maxNativeZoom: 18, attribution: 'Powered by Esri | ' + esriAttr })
  }
};
if (CFG.googleKey) BASEMAPS.google = { name: 'Google', make: googleLayer };

// Google Map Tiles API: מבקשים "סשן" פעם בכמה ימים, ושומרים אותו במכשיר
async function googleSession() {
  const K = 'noymap.gsession';
  try { const c = JSON.parse(localStorage.getItem(K) || 'null'); if (c && c.key === CFG.googleKey && c.expiry * 1000 > Date.now() + 864e5) return c.session; } catch (e) {}
  const r = await fetch('https://tile.googleapis.com/v1/createSession?key=' + encodeURIComponent(CFG.googleKey), {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ mapType: 'satellite', language: 'he-IL', region: 'IL' })
  });
  if (!r.ok) throw new Error('google ' + r.status);
  const j = await r.json();
  try { localStorage.setItem(K, JSON.stringify({ key: CFG.googleKey, session: j.session, expiry: +j.expiry })); } catch (e) {}
  return j.session;
}
async function googleLayer() {
  const session = await googleSession();
  const q = 'session=' + encodeURIComponent(session) + '&key=' + encodeURIComponent(CFG.googleKey);
  const layer = L.tileLayer('https://tile.googleapis.com/v1/2dtiles/{z}/{x}/{y}?' + q, { maxZoom: 21, maxNativeZoom: 20, attribution: GLOGO + ' Google' });
  // זכויות יוצרים ורמת הזום המפורטת ביותר באזור, לפי מה שגוגל מחזירה לתצוגה הנוכחית
  let t;
  const info = async () => {
    const b = map.getBounds();
    try {
      const r = await fetch('https://tile.googleapis.com/tile/v1/viewport?' + q + '&zoom=' + Math.min(Math.round(map.getZoom()), 22) + '&north=' + b.getNorth() + '&south=' + b.getSouth() + '&east=' + b.getEast() + '&west=' + b.getWest());
      if (!r.ok) return;
      const j = await r.json();
      const c = map.getCenter();
      const mz = (j.maxZoomRects || []).filter(z => c.lat <= z.north && c.lat >= z.south && c.lng <= z.east && c.lng >= z.west).reduce((m, z) => Math.max(m, z.maxZoom), 0);
      if (mz && mz !== layer.options.maxNativeZoom) { layer.options.maxNativeZoom = mz; layer.redraw(); }
      const a = GLOGO + ' ' + esc(j.copyright || 'Google');
      if (a !== layer.options.attribution) { map.attributionControl.removeAttribution(layer.options.attribution); layer.options.attribution = a; map.attributionControl.addAttribution(a); }
    } catch (e) {}
  };
  const onMove = () => { clearTimeout(t); t = setTimeout(info, 400); };
  layer.on('add', () => { map.on('moveend', onMove); info(); });
  layer.on('remove', () => map.off('moveend', onMove));
  return layer;
}
const GLOGO = '<img src="https://maps.gstatic.com/mapfiles/api-3/images/google_white5_hdpi.png" alt="Google" style="height:12px;vertical-align:-2px">';

// תצ"א (תצלום אוויר) הוא רשות: ברירת המחדל היא מפה בלי תצלום, רק שכבות המבנים והדרכים
const BASE_ORDER = ['none', 'esri', ...(CFG.googleKey ? ['google'] : [])];
let baseLayer = null, baseKey = null;
async function setBasemap(key) {
  if (key !== 'none' && !BASEMAPS[key]) key = 'none';
  try {
    const l = key === 'none' ? null : await BASEMAPS[key].make();
    if (baseLayer) map.removeLayer(baseLayer);
    baseLayer = l ? l.addTo(map) : null; if (baseLayer) baseLayer.bringToBack(); baseKey = key;
    map.getContainer().classList.toggle('nophoto', key === 'none');
    try { localStorage.setItem('noymap.base', key); } catch (e) {}
  } catch (e) {
    console.error(e); toast('לא הצלחתי לטעון את התצלום של ' + BASEMAPS[key].name + '. בדקו את המפתח ב-config.js');
  }
  const b = $('#btnBase'); if (b) b.textContent = 'תצ"א: ' + (baseKey === 'none' ? 'כבוי' : BASEMAPS[baseKey].name);
}
let savedBase = 'none'; try { savedBase = localStorage.getItem('noymap.base') || 'none'; } catch (e) {}

/* ---------- שכבות מהתכניות (DWG שהומרו ל-GeoJSON) ---------- */
map.createPane('plan'); map.getPane('plan').style.zIndex = 350;
map.createPane('planLabels'); map.getPane('planLabels').style.zIndex = 360; map.getPane('planLabels').style.pointerEvents = 'none';
const planRenderer = L.canvas({ pane: 'plan', padding: .3 });
const ROAD_STYLE = { asphalt: ['#5b5b5b', 1.6], curb: ['#8a8070', 1.1], paved: ['#a8826a', 1.1], dirt: ['#c4a27a', 1.2, '5 4'], axis: ['#bdb5a6', .8, '2 5'], fence: ['#4f7a3c', 1, '6 3'], solar: ['#4a6fa8', 1], other: ['#9c9488', .8] };
const PLAN = {
  buildings: { name: 'מבנים', file: 'layers/buildings.geojson', on: true,
    style: f => f.properties.c === 'temp' ? { color: '#d9822b', weight: 1.3, fillColor: '#f0b56a', fillOpacity: .35 } : { color: '#9e2b25', weight: 1.3, fillColor: '#d8665d', fillOpacity: .35 } },
  roads: { name: 'דרכים', file: 'layers/roads.geojson', on: true,
    style: f => { const r = ROAD_STYLE[f.properties.c] || ROAD_STYLE.other; return { color: r[0], weight: r[1], dashArray: r[2] || null, fill: false }; } },
  labels: { name: 'שמות ומספרי מבנים', file: 'layers/building-labels.geojson', on: true, labels: true },
  planned: { name: 'מתוכנן בתכנית 2019', file: 'layers/planned.geojson', on: true, mixed: true },
  trees: { name: 'עצים מהתכנית', file: 'layers/plan-trees.geojson', on: false, points: true }
};
const planLayers = {};
let planVis = {}; try { planVis = JSON.parse(localStorage.getItem('noymap.plan') || '{}'); } catch (e) {}
async function loadPlan(k) {
  const P = PLAN[k];
  if (planLayers[k]) return planLayers[k];
  const r = await fetch(P.file); if (!r.ok) throw new Error(P.file);
  const gj = await r.json();
  let l;
  if (P.labels) l = L.layerGroup(gj.features.map(f => L.marker([f.geometry.coordinates[1], f.geometry.coordinates[0]], { pane: 'planLabels', interactive: false, keyboard: false,
    icon: L.divIcon({ className: 'plan-label', html: '<span>' + esc(f.properties.t) + '</span>', iconSize: null }) })));
  else if (P.mixed) l = L.geoJSON(gj, {
    style: { color: '#7d7468', weight: 1.2, dashArray: '4 3', fillColor: '#b9b0a2', fillOpacity: .2 }, renderer: planRenderer, interactive: false,
    pointToLayer: (f, ll) => L.marker(ll, { pane: 'planLabels', interactive: false, keyboard: false, icon: L.divIcon({ className: 'plan-label planned', html: '<span>' + esc(f.properties.t || '') + '</span>', iconSize: null }) }) });
  else if (P.points) l = L.geoJSON(gj, { pointToLayer: (f, ll) => L.circleMarker(ll, { renderer: planRenderer, radius: 2.5, weight: 1, color: '#3e7a2e', fillColor: '#7fbf5a', fillOpacity: .8, interactive: false }) });
  else l = L.geoJSON(gj, { style: P.style, renderer: planRenderer, interactive: false });
  planLayers[k] = l; return l;
}
const planOn = k => planVis[k] ?? PLAN[k].on;
async function syncPlan() {
  for (const k in PLAN) {
    const on = planOn(k) && !(PLAN[k].labels && map.getZoom() < 17.5);
    if (on) { try { (await loadPlan(k)).addTo(map); } catch (e) { console.error(e); } }
    else if (planLayers[k]) planLayers[k].remove();
  }
}
map.on('zoomend', syncPlan);
function renderPlanUI() {
  $('#planLayers').innerHTML = Object.entries(PLAN).map(([k, P]) => '<label class="plyr"><input type="checkbox" data-plan="' + k + '"' + (planOn(k) ? ' checked' : '') + '>' + esc(P.name) + '</label>').join('');
}
$('#planLayers').addEventListener('change', e => {
  const k = e.target.dataset.plan; if (!k) return;
  planVis[k] = e.target.checked; try { localStorage.setItem('noymap.plan', JSON.stringify(planVis)); } catch (er) {}
  syncPlan();
});

map.attributionControl.setPrefix('<a href="https://leafletjs.com">Leaflet</a>');
const groups = {}; for (const t in TYPES) groups[t] = L.layerGroup().addTo(map);
const hover = L.layerGroup().addTo(map), tmp = L.layerGroup().addTo(map);
let me = null;

/* ---------- storage backends ---------- */
function status(t) { $('#status').textContent = t; }
function localStore() {
  try { (JSON.parse(localStorage.getItem(LS) || '[]')).forEach(i => items.set(i.id, i)); } catch (e) {}
  const save = () => { try { localStorage.setItem(LS, JSON.stringify([...items.values()])); } catch (e) { toast('המכשיר לא הצליח לשמור'); } };
  status('מצב ניסיון: נשמר במכשיר הזה בלבד');
  const PK = id => 'noymap.photo.' + id;
  return { put: async () => save(), del: async id => { save(); try { localStorage.removeItem(PK(id)); } catch (e) {} },
    putPhoto: async (id, data) => { try { localStorage.setItem(PK(id), data); } catch (e) { toast('אין מספיק מקום במכשיר לתמונה המלאה. נשמרה רק תמונה מוקטנת.'); } },
    getPhoto: async id => { try { return localStorage.getItem(PK(id)); } catch (e) { return null; } },
    delPhoto: async id => { try { localStorage.removeItem(PK(id)); } catch (e) {} },
    label: 'מצב ניסיון. הנתונים נשמרים רק במכשיר הזה. כדי לשתף עם הצוות, ממלאים את config.js לפי המדריך.' };
}
async function firebaseStore() {
  const base = 'https://www.gstatic.com/firebasejs/' + FB_VER + '/';
  const [{ initializeApp }, auth, fs] = await Promise.all([
    import(base + 'firebase-app.js'), import(base + 'firebase-auth.js'), import(base + 'firebase-firestore.js')]);
  const app = initializeApp(CFG.firebase);
  const db = fs.initializeFirestore(app, { localCache: fs.persistentLocalCache({ tabManager: fs.persistentMultipleTabManager() }) });
  const a = auth.getAuth(app);
  const provider = new auth.GoogleAuthProvider();
  $('#btnLogin').onclick = async () => {
    try { await auth.signInWithPopup(a, provider); }
    catch (e) { if (e.code === 'auth/popup-blocked' || e.code === 'auth/operation-not-supported-in-this-environment') auth.signInWithRedirect(a, provider); else toast('הכניסה לא הצליחה: ' + (e.code || '')); }
  };
  $('#btnLogout').onclick = async () => { $('#dlgSet').close(); await auth.signOut(a); };
  let unsub = null;
  auth.onAuthStateChanged(a, user => {
    if (unsub) { unsub(); unsub = null; }
    items.clear(); for (const id of [...layers.keys()]) undraw(id); renderSide();
    if (!user) { $('#login').style.display = 'grid'; $('#loginMsg').textContent = 'כדי לראות ולערוך את המפה המשותפת, נכנסים עם חשבון גוגל שאושר לצוות.'; $('#user').textContent = ''; status('לא מחובר'); return; }
    $('#user').textContent = user.displayName || user.email;
    status('מתחבר…');
    unsub = fs.onSnapshot(fs.collection(db, 'items'), { includeMetadataChanges: true }, snap => {
      $('#login').style.display = 'none';
      let pc = false;
      for (const ch of snap.docChanges()) {
        const id = ch.doc.id, d = ch.doc.data();
        if (d?.type === 'palms') pc = true;
        if (ch.type === 'removed') { items.delete(id); undraw(id); }
        else { const it = { ...d, id }; items.set(id, it); draw(it); }
      }
      if (pc) refreshPalms();
      status(snap.metadata.fromCache ? 'לא מקוון: השינויים יישמרו כשיחזור קליטה' : 'מעודכן ומשותף לצוות');
      renderSide();
    }, e => {
      if (e.code === 'permission-denied') {
        $('#login').style.display = 'grid';
        $('#loginMsg').textContent = 'החשבון ' + (user.email || '') + ' עוד לא אושר לצוות. בקשו מהאחראי להוסיף אותו, ואז היכנסו שוב.';
        $('#btnLogin').textContent = 'כניסה עם חשבון אחר';
        status('אין הרשאה');
      } else status('אין חיבור לנתונים');
    });
  });
  const ref = id => fs.doc(db, 'items', id);
  return {
    put: async it => { const { id, ...body } = it; await fs.setDoc(ref(id), JSON.parse(JSON.stringify(body))); },
    del: async id => { await fs.deleteDoc(ref(id)); fs.deleteDoc(fs.doc(db, 'photos', id)).catch(() => {}); },
    putPhoto: async (id, data) => fs.setDoc(fs.doc(db, 'photos', id), { data, updated: Date.now() }),
    getPhoto: async id => { const d = await fs.getDoc(fs.doc(db, 'photos', id)); return d.exists() ? d.data().data : null; },
    delPhoto: async id => fs.deleteDoc(fs.doc(db, 'photos', id)),
    label: 'הנתונים משותפים לכל הצוות ונשמרים גם בלי קליטה, ומתעדכנים כשהקליטה חוזרת.'
  };
}
async function put(it) {
  it.updated = Date.now(); items.set(it.id, it);
  if (it.type === 'palms') refreshPalms(); else draw(it);
  renderSide();
  try { await store.put(it); } catch (e) { toast(e.code === 'permission-denied' ? 'אין לך הרשאת עריכה' : 'השמירה נכשלה, נסו שוב'); }
}
async function del(id) {
  const it = items.get(id); if (!it) return;
  items.delete(id); undraw(id); if (it.type === 'palms') refreshPalms(); renderSide();
  lastDeleted = it; toast('נמחק: ' + label(it), 'ביטול', () => { const r = lastDeleted; lastDeleted = null; if (r) put(r); });
  try { await store.del(id); } catch (e) { toast('המחיקה נכשלה'); }
}

/* ---------- drawing ---------- */
function label(it) { const p = it.props || {}; return p.name || p.group || p.notes || TYPES[it.type].one; }
function areaStyle(it) {
  const a = daysAgo(it.props?.date);
  const c = a <= 14 ? '#2e8b2e' : a <= 60 ? '#7cbf4a' : a <= 180 ? '#d9c24a' : '#c79a6b';
  return { color: c, weight: 2.5, fillColor: c, fillOpacity: a <= 14 ? .4 : .28, dashArray: a > 180 ? '6 5' : null };
}
const inRange = it => it.type !== 'areas' || areaRange === 'all' || daysAgo(it.props?.date) <= +areaRange;
const palmOrder = () => [...items.values()].filter(i => i.type === 'palms').sort((a, b) => (a.props?.group || '').localeCompare(b.props?.group || '', 'he') || (a.created || 0) - (b.created || 0));
const palmNum = id => palmOrder().findIndex(i => i.id === id) + 1;
function pinIcon(it) {
  const p = it.props || {};
  let cls = { wood: 'wood', prune: 'prune', req: 'req', palms: 'palm' }[it.type], txt = '', sz = 22;
  if (it.type === 'palms') { txt = palmNum(it.id); sz = 24; if (p.done) cls += ' done'; }
  if (it.type === 'req') { txt = '⌂'; sz = 26; if (p.status === 'בוצע') cls += ' done'; }
  if (it.type === 'wood') sz = 20;
  return L.divIcon({ className: '', html: '<div class="pin ' + cls + '" style="width:' + sz + 'px;height:' + sz + 'px">' + esc(txt) + '</div>', iconSize: [sz, sz], iconAnchor: [sz / 2, sz / 2] });
}
function tipHtml(it) {
  const p = it.props || {};
  if (it.type === 'areas') return '<b>' + esc(p.name || 'אזור ללא שם') + '</b>' + (p.date ? esc(fmtD(p.date)) + '<br>' : '') + esc((p.work || []).join(' · ') || 'לא צוין סוג עבודה');
  if (it.type === 'req') return '<b>' + esc(p.name || 'בקשה') + '</b>' + esc(p.work || '') + (p.status ? '<br><i>' + esc(p.status) + '</i>' : '');
  if (it.type === 'palms') return '<b>תמר מס׳ ' + palmNum(it.id) + '</b>' + esc(p.group || '') + (p.done ? '<br>טופל העונה' : '');
  if (it.type === 'wood') return '<b>' + esc(p.name || 'עץ להסקה') + '</b>' + esc([p.size, fmtD(p.date)].filter(Boolean).join(' · '));
  return '<b>ערימת גזם</b>' + esc([p.notes, fmtD(p.date)].filter(Boolean).join(' · '));
}
function undraw(id) { const l = layers.get(id); if (l) { l.remove(); layers.delete(id); } }
function draw(it) {
  undraw(it.id);
  if (!TYPES[it.type] || !it.geom) return;
  const g = it.geom; let l;
  if (g.kind === 'poly') {
    if (!inRange(it)) return;
    l = L.polygon(g.pts.map(q => Array.isArray(q) ? q : [q.lat, q.lng]), areaStyle(it));
    l.bindTooltip(tipHtml(it), { sticky: true, className: 'tt', direction: 'top' });
    l.on('mouseover', () => l.setStyle({ weight: 4, fillOpacity: .5 }));
    l.on('mouseout', () => l.setStyle(areaStyle(it)));
  } else {
    l = L.marker([g.lat, g.lng], { icon: pinIcon(it), riseOnHover: true });
    l.bindTooltip(tipHtml(it), { className: 'tt', direction: 'top', offset: [0, -12] });
    if (it.type === 'palms') { l.on('mouseover', () => palmHover(it.id)); l.on('mouseout', () => { if (hlId !== it.id) hover.clearLayers(); }); }
  }
  l.on('click', e => { if (mode) { L.DomEvent.stop(e); mapClick(e); return; } openPop(it.id, e.latlng); });
  l.addTo(groups[it.type]); layers.set(it.id, l);
}
const redrawAll = () => { for (const it of items.values()) draw(it); };
const refreshPalms = () => { for (const it of items.values()) if (it.type === 'palms') draw(it); };

/* palm hover: a light ring around the tree, and a light outline around its group */
function hull(pts) {
  pts = pts.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cr = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lo = [], up = [];
  for (const p of pts) { while (lo.length >= 2 && cr(lo[lo.length - 2], lo[lo.length - 1], p) <= 0) lo.pop(); lo.push(p); }
  for (const p of pts.reverse()) { while (up.length >= 2 && cr(up[up.length - 2], up[up.length - 1], p) <= 0) up.pop(); up.push(p); }
  return lo.slice(0, -1).concat(up.slice(0, -1));
}
function palmHover(id) {
  hover.clearLayers();
  const it = items.get(id); if (!it) return;
  const ring = { color: '#fff8d6', weight: 3, fill: false, interactive: false };
  const grp = it.props?.group;
  const mates = grp ? [...items.values()].filter(i => i.type === 'palms' && i.props?.group === grp) : [it];
  if (mates.length > 1) {
    const Z = 19, r = 18, pts = [];
    for (const m of mates) { const c = map.project([m.geom.lat, m.geom.lng], Z); for (let k = 0; k < 16; k++) { const a = k * Math.PI / 8; pts.push([c.x + r * Math.cos(a), c.y + r * Math.sin(a)]); } }
    L.polygon(hull(pts).map(p => map.unproject(L.point(p[0], p[1]), Z)), { ...ring, dashArray: '7 6', weight: 2.5, fill: true, fillColor: '#fff8d6', fillOpacity: .12 }).addTo(hover);
  }
  L.circleMarker([it.geom.lat, it.geom.lng], { ...ring, radius: 19 }).addTo(hover);
}

/* ---------- popup ---------- */
function openPop(id, ll) {
  const it = items.get(id); if (!it) return;
  const T = TYPES[it.type], p = it.props || {};
  if (it.type === 'palms') { selType = 'palms'; hlId = id; renderSide(); scrollHl(); palmHover(id); }
  const el = document.createElement('div'); el.className = 'pop';
  const h = document.createElement('h4'); h.textContent = it.type === 'palms' ? 'תמר מס׳ ' + palmNum(id) : label(it); el.append(h);
  if (it.thumb) { const im = document.createElement('img'); im.className = 'popimg'; im.src = it.thumb; im.alt = 'תמונה'; im.onclick = () => showPhoto(id); el.append(im); }
  for (const f of T.fields) {
    let v = p[f.k]; if (f.t === 'date') v = fmtD(v); if (f.t === 'chips') v = (v || []).join(' · '); if (f.t === 'check') v = v ? 'כן' : '';
    if (!v || (it.type !== 'palms' && f.k === 'name')) continue;
    const r = document.createElement('p'), k = document.createElement('span'); k.className = 'k'; k.textContent = f.l + ': '; r.append(k, document.createTextNode(v)); el.append(r);
  }
  const a = document.createElement('div'); a.className = 'acts';
  const b = (t, c, fn) => { const x = document.createElement('button'); x.type = 'button'; x.textContent = t; if (c) x.className = c; x.onclick = fn; a.append(x); };
  b('עריכה', 'pri', () => { map.closePopup(); openForm(it); });
  if (it.geom.kind === 'pt') b('הזזה', '', () => { map.closePopup(); startMove(it); });
  if (it.type === 'prune' || it.type === 'wood') b('נאסף ✓', '', () => { map.closePopup(); del(id); });
  else b('מחיקה', 'danger', () => { map.closePopup(); del(id); });
  el.append(a);
  L.popup({ maxWidth: 280, offset: [0, -6] }).setLatLng(ll).setContent(el).openOn(map);
}
map.on('popupclose', () => { if (hlId) { hlId = null; hover.clearLayers(); renderSide(); } });

/* ---------- photos ---------- */
// מקטינים בטלפון לפני השמירה: תמונה ממוזערת לרשימה (כמה KB), ותמונה גדולה שנטענת רק בלחיצה
async function shrink(file, max, q) {
  const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' }).catch(async () => {
    const img = new Image(); img.src = URL.createObjectURL(file); await img.decode(); return img; });
  const w = bmp.width, h = bmp.height, k = Math.min(1, max / Math.max(w, h));
  const c = document.createElement('canvas'); c.width = Math.round(w * k); c.height = Math.round(h * k);
  c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', q);
}
async function showPhoto(id) {
  const it = items.get(id); if (!it?.thumb) return;
  const d = $('#dlgPhoto'), img = $('#bigPhoto');
  img.src = it.thumb; $('#photoCap').textContent = it.type === 'palms' ? 'תמר מס׳ ' + palmNum(id) + (it.props?.group ? ' · ' + it.props.group : '') : label(it);
  d.showModal();
  try { const full = await store.getPhoto(id); if (full && d.open) img.src = full; } catch (e) {}
}
$('#dlgPhoto').addEventListener('click', e => { if (e.target.id !== 'photoCap') $('#dlgPhoto').close(); });

/* ---------- forms ---------- */
function openForm(it) {
  const T = TYPES[it.type], p = it.props || {}, frm = $('#frm');
  const groupsList = [...new Set([...items.values()].filter(i => i.type === 'palms' && i.props?.group).map(i => i.props.group))];
  let h = '<h3>' + (items.has(it.id) ? 'עריכת ' : 'הוספת ') + esc(T.one) + '</h3>';
  for (const f of T.fields) {
    const v = p[f.k] ?? (f.t === 'date' ? today() : f.t === 'select' ? f.o[0] : '');
    if (f.t === 'chips') h += '<div class="f"><span class="hint">' + esc(f.l) + '</span><div class="chips">' + f.o.map(o => '<label><input type="checkbox" name="' + f.k + '" value="' + esc(o) + '"' + ((p[f.k] || []).includes(o) ? ' checked' : '') + '>' + esc(o) + '</label>').join('') + '</div></div>';
    else if (f.t === 'check') h += '<div class="chips"><label><input type="checkbox" name="' + f.k + '"' + (v ? ' checked' : '') + '>' + esc(f.l) + '</label></div>';
    else if (f.t === 'select') h += '<label class="f">' + esc(f.l) + '<select name="' + f.k + '">' + f.o.map(o => '<option' + (o === v ? ' selected' : '') + '>' + esc(o) + '</option>').join('') + '</select></label>';
    else if (f.t === 'area') h += '<label class="f">' + esc(f.l) + '<textarea name="' + f.k + '">' + esc(v) + '</textarea></label>';
    else h += '<label class="f">' + esc(f.l) + '<input name="' + f.k + '" type="' + (f.t === 'date' ? 'date' : 'text') + '" value="' + esc(v) + '" placeholder="' + esc(f.ph || '') + '"' + (f.list ? ' list="dl-' + f.k + '"' : '') + '></label>' + (f.list ? '<datalist id="dl-' + f.k + '">' + groupsList.map(g => '<option value="' + esc(g) + '">').join('') + '</datalist>' : '');
  }
  h += '<div class="f"><span class="hint">תמונה</span><div class="row">' + (it.thumb ? '<img class="thumb" src="' + esc(it.thumb) + '" alt="">' : '') +
    '<label class="filebtn"><input type="file" name="photo" accept="image/*" hidden>' + (it.thumb ? 'החלפת תמונה' : 'צילום או בחירת תמונה') + '</label>' +
    (it.thumb ? '<label class="chips"><label><input type="checkbox" name="nophoto">הסרת התמונה</label></label>' : '') + '<span class="hint" id="photoName"></span></div></div>';
  h += '<div class="acts"><button class="pri" value="ok">שמירה</button><button value="x" formnovalidate>ביטול</button></div>';
  frm.innerHTML = h;
  const fileIn = frm.querySelector('input[name=photo]');
  fileIn.onchange = () => { $('#photoName').textContent = fileIn.files[0] ? 'נבחרה תמונה ✓' : ''; };
  const dlg = $('#dlg');
  dlg.onclose = async () => {
    if (dlg.returnValue !== 'ok') return;
    const fd = new FormData(frm), np = {};
    for (const f of T.fields) {
      if (f.t === 'chips') np[f.k] = fd.getAll(f.k);
      else if (f.t === 'check') np[f.k] = fd.has(f.k);
      else np[f.k] = String(fd.get(f.k) || '').trim();
    }
    const out = { ...it, props: np, created: it.created || Date.now() };
    const file = fileIn.files[0];
    if (fd.has('nophoto') && !file) { delete out.thumb; store.delPhoto(it.id).catch(() => {}); }
    if (file) {
      try {
        status('מכין תמונה…');
        out.thumb = await shrink(file, 180, .6);
        const full = await shrink(file, 1280, .72);
        await put(out);
        await store.putPhoto(it.id, full);
        status(store.label.startsWith('מצב ניסיון') ? 'מצב ניסיון: נשמר במכשיר הזה בלבד' : 'מעודכן ומשותף לצוות');
        return;
      } catch (e) { console.error(e); toast('לא הצלחתי לשמור את התמונה'); }
    }
    put(out);
  };
  dlg.returnValue = ''; dlg.showModal();
}

/* ---------- add / move ---------- */
function bar(text, poly, here) {
  $('#modeText').textContent = text;
  $('#modeUndo').hidden = $('#modeDone').hidden = !poly;
  $('#modeHere').hidden = !here;
  $('#modebar').classList.add('on'); map.doubleClickZoom.disable(); map.getContainer().style.cursor = 'crosshair';
  document.body.classList.add('drawing'); map.closePopup(); setTimeout(() => map.invalidateSize(), 60);
}
function startAdd(type) {
  visible[type] = true; syncVis(); selType = type;
  const T = TYPES[type];
  mode = { type, kind: T.kind, pts: [] };
  bar(T.kind === 'poly' ? 'סמנו את פינות האזור' : 'לחצו במקום של ה' + T.one, T.kind === 'poly', T.kind === 'pt');
}
function startMove(it) { mode = { move: it }; bar('לחצו על המיקום החדש', false, true); }
function endMode() {
  mode = null; tmp.clearLayers(); $('#modebar').classList.remove('on'); map.doubleClickZoom.enable(); map.getContainer().style.cursor = '';
  document.body.classList.remove('drawing'); setTimeout(() => map.invalidateSize(), 60);
}
function drawTmp() {
  tmp.clearLayers();
  if (mode.pts.length > 1) L.polygon(mode.pts, { color: '#fff', weight: 2, dashArray: '5 5', fillColor: '#4f9a3c', fillOpacity: .25, interactive: false }).addTo(tmp);
  mode.pts.forEach(p => L.circleMarker(p, { radius: 5, color: '#fff', fillColor: '#2e8b2e', fillOpacity: 1, weight: 2, interactive: false }).addTo(tmp));
}
function finishPoly() {
  if (!mode || mode.kind !== 'poly') return;
  mode.pts = mode.pts.filter((p, i, a) => !i || map.distance(p, a[i - 1]) > .5);
  if (mode.pts.length < 3) { toast('צריך לפחות 3 נקודות'); return; }
  const it = { id: uid(), type: mode.type, geom: { kind: 'poly', pts: mode.pts.map(q => ({ lat: q[0], lng: q[1] })) }, props: {} };
  endMode(); openForm(it);
}
function placeAt(ll) {
  const g = { kind: 'pt', lat: +ll.lat.toFixed(7), lng: +ll.lng.toFixed(7) };
  if (mode.move) { const it = { ...mode.move, geom: g }; endMode(); put(it); return; }
  if (mode.kind === 'pt') { const it = { id: uid(), type: mode.type, geom: g, props: {} }; endMode(); openForm(it); return; }
  mode.pts.push([g.lat, g.lng]); drawTmp();
  // אחרי הלחיצה הראשונה ההסבר מתקצר, כדי לא להסתיר את המפה
  $('#modeText').textContent = mode.pts.length + ' נקודות';
}
function mapClick(e) { if (mode) placeAt(e.latlng); }
map.on('click', mapClick);
map.on('dblclick', () => { if (mode && mode.kind === 'poly') finishPoly(); });
$('#modeDone').onclick = finishPoly;
$('#modeUndo').onclick = () => { if (mode?.pts) { mode.pts.pop(); drawTmp(); } };
$('#modeCancel').onclick = endMode;
$('#modeHere').onclick = () => { if (me) placeAt(me.getLatLng()); else { locate(); toast('מחפש את המיקום שלך… לחצו שוב בעוד רגע'); } };
document.addEventListener('keydown', e => { if (e.key === 'Escape' && mode) endMode(); });

/* ---------- location ---------- */
function locate() { map.locate({ setView: false, enableHighAccuracy: true, watch: true }); }
map.on('locationfound', e => {
  if (!me) { me = L.circleMarker(e.latlng, { radius: 8, color: '#fff', weight: 3, fillColor: '#1a73e8', fillOpacity: 1 }).addTo(map); map.setView(e.latlng, Math.max(map.getZoom(), 18)); }
  else me.setLatLng(e.latlng);
});
map.on('locationerror', () => toast('לא הצלחתי למצוא את המיקום. בדקו שהרשאת המיקום פתוחה.'));
$('#btnLocate').onclick = () => { if (me) map.setView(me.getLatLng(), Math.max(map.getZoom(), 18)); else locate(); };

/* ---------- sidebar ---------- */
function syncVis() { for (const t in TYPES) { if (visible[t]) groups[t].addTo(map); else groups[t].remove(); } renderSide(); }
function renderSide() {
  const counts = {}; for (const t in TYPES) counts[t] = 0; for (const i of items.values()) if (counts[i.type] != null) counts[i.type]++;
  $('#layers').innerHTML = Object.entries(TYPES).map(([k, T]) => '<div class="lyr' + (k === selType ? ' sel' : '') + '" data-t="' + k + '"><input type="checkbox" aria-label="הצגת ' + esc(T.name) + '"' + (visible[k] ? ' checked' : '') + '><span class="nm"><i style="background:' + T.color + '"></i>' + esc(T.name) + ' <span class="ct">' + counts[k] + '</span></span><button type="button" data-add="' + k + '">+ הוספה</button></div>').join('');
  const T = TYPES[selType]; let h = '';
  if (selType === 'palms') {
    const ps = palmOrder(), done = ps.filter(i => i.props?.done).length;
    h += '<h2>תמרים להורדת תפרחות</h2><p class="hint">' + (ps.length ? done + ' מתוך ' + ps.length + ' טופלו העונה' : 'עוד לא סומנו עצים. לחצו "+ הוספה" ואז על העץ במפה.') + '</p>';
    if (ps.length) h += '<div class="bar" style="margin:6px 0 10px"><i style="width:' + (done / ps.length * 100) + '%"></i></div>';
    let g = null; h += '<ul class="list">';
    ps.forEach((i, n) => {
      const gr = i.props?.group || '';
      if (gr !== g) { g = gr; h += '<li style="cursor:default;padding:6px 4px 0"><b style="font-size:14px;color:var(--mute)">' + esc(gr || 'ללא קבוצה') + '</b></li>'; }
      h += '<li data-id="' + esc(i.id) + '" class="' + (i.id === hlId ? 'hl ' : '') + (i.props?.done ? 'done' : '') + '"><span class="n">' + (n + 1) + '</span>' + (i.thumb ? '<img class="thumb" data-photo="' + esc(i.id) + '" src="' + esc(i.thumb) + '" alt="תמונה של תמר ' + (n + 1) + '">' : '') + '<span class="t"><b>תמר ' + (n + 1) + (gr ? ' · ' + esc(gr) : '') + '</b>' + (i.props?.notes ? '<span>' + esc(i.props.notes) + '</span>' : '') + '</span><input type="checkbox" data-done="' + esc(i.id) + '" aria-label="טופל"' + (i.props?.done ? ' checked' : '') + '></li>';
    });
    h += '</ul>';
    if (done) h += '<div class="row" style="margin-top:10px"><button type="button" class="ghost" id="resetSeason">עונה חדשה: לסמן את כולם כלא טופלו</button></div>';
  } else {
    let list = [...items.values()].filter(i => i.type === selType);
    if (selType === 'areas') list = list.filter(inRange).sort((a, b) => (b.props?.date || '').localeCompare(a.props?.date || ''));
    else if (selType === 'req') { const o = { 'פתוח': 0, 'בטיפול': 1, 'בוצע': 2 }; list.sort((a, b) => (o[a.props?.status] ?? 0) - (o[b.props?.status] ?? 0)); }
    else list.sort((a, b) => (b.created || 0) - (a.created || 0));
    h += '<h2>' + esc(T.name) + '</h2>';
    if (selType === 'areas') h += '<div class="row" style="margin-bottom:6px"><select class="sm" id="range" aria-label="טווח זמן"><option value="all">כל התקופות</option><option value="14">שבועיים אחרונים</option><option value="60">חודשיים אחרונים</option><option value="180">חצי שנה</option></select></div><div class="legend" style="margin-bottom:8px"><span style="--c:#2e8b2e">עד שבועיים</span><span style="--c:#7cbf4a">עד חודשיים</span><span style="--c:#d9c24a">עד חצי שנה</span><span style="--c:#c79a6b">ישן יותר</span></div>';
    if (!list.length) h += '<p class="hint">' + (T.kind === 'poly' ? 'אין עדיין אזורים. לחצו "+ הוספה" וסמנו את פינות האזור על המפה.' : 'אין עדיין סימונים. לחצו "+ הוספה" ואז על המקום במפה.') + '</p>';
    h += '<ul class="list">' + list.map(i => {
      const p = i.props || {};
      const sub = selType === 'areas' ? [fmtD(p.date), (p.work || []).join(' · ')] : selType === 'req' ? [p.work, p.status] : selType === 'prune' ? [p.notes, fmtD(p.date)] : [p.size, fmtD(p.date)];
      return '<li data-id="' + esc(i.id) + '"><span class="t"><b>' + esc(selType === 'prune' ? 'ערימת גזם' : label(i)) + '</b><span>' + esc(sub.filter(Boolean).join(' · ')) + '</span></span></li>';
    }).join('') + '</ul>';
  }
  $('#listBox').innerHTML = h;
  const r = $('#range'); if (r) { r.value = areaRange; r.onchange = () => { areaRange = r.value; redrawAll(); renderSide(); }; }
  const rs = $('#resetSeason'); if (rs) rs.onclick = async () => { for (const i of palmOrder()) if (i.props?.done) await put({ ...i, props: { ...i.props, done: false } }); };
}
$('#layers').addEventListener('click', e => {
  const add = e.target.closest('[data-add]'); if (add) { startAdd(add.dataset.add); return; }
  const row = e.target.closest('.lyr'); if (!row) return; const t = row.dataset.t;
  if (e.target.matches('input')) { visible[t] = e.target.checked; syncVis(); return; }
  selType = t; hlId = null; renderSide();
});
$('#listBox').addEventListener('click', e => {
  const ph = e.target.closest('[data-photo]'); if (ph) { showPhoto(ph.dataset.photo); return; }
  const d = e.target.closest('[data-done]');
  if (d) { const it = items.get(d.dataset.done); if (it) put({ ...it, props: { ...it.props, done: d.checked } }); return; }
  const li = e.target.closest('li[data-id]'); if (!li) return;
  const it = items.get(li.dataset.id); if (!it) return;
  visible[it.type] = true; syncVis();
  const ll = it.geom.kind === 'pt' ? L.latLng(it.geom.lat, it.geom.lng) : layers.get(it.id)?.getBounds().getCenter();
  if (!ll) return;
  map.flyTo(ll, Math.max(map.getZoom(), 18), { duration: .5 });
  setTimeout(() => openPop(it.id, ll), 550);
});
function scrollHl() { const el = document.querySelector('#listBox li.hl'); if (el) el.scrollIntoView({ block: 'nearest' }); }

/* ---------- toast ---------- */
let tt;
function toast(t, btn, fn) {
  $('#toastText').textContent = t; const b = $('#toastBtn'); b.hidden = !btn;
  if (btn) { b.textContent = btn; b.onclick = () => { fn(); $('#toast').classList.remove('on'); }; }
  $('#toast').classList.add('on'); clearTimeout(tt); tt = setTimeout(() => $('#toast').classList.remove('on'), btn ? 7000 : 4500);
}

/* ---------- settings ---------- */
$('#btnSettings').onclick = () => {
  $('#setInfo').textContent = store?.label || '';
  $('#btnLogout').hidden = !(CFG.firebase && CFG.firebase.apiKey);
  $('#backup').value = JSON.stringify({ items: [...items.values()] }); $('#restore').value = ''; $('#dlgSet').showModal();
};
$('#btnCopy').onclick = async () => { try { await navigator.clipboard.writeText($('#backup').value); toast('הגיבוי הועתק'); } catch (e) { $('#backup').select(); toast('סמנו והעתיקו ידנית'); } };
$('#btnImport').onclick = async () => {
  let d; try { d = JSON.parse($('#restore').value); } catch (e) { toast('הטקסט אינו גיבוי תקין'); return; }
  let n = 0;
  for (const i of (d?.items || [])) if (i?.id && TYPES[i.type] && i.geom) { await put({ id: String(i.id), type: i.type, geom: i.geom, props: i.props || {}, created: i.created || Date.now(), ...(typeof i.thumb === 'string' && i.thumb.startsWith('data:image/') ? { thumb: i.thumb } : {}) }); n++; }
  $('#dlgSet').close(); toast('יובאו ' + n + ' סימונים');
};

/* ---------- start ---------- */
renderSide();
setBasemap(savedBase);
$('#btnBase').onclick = () => setBasemap(BASE_ORDER[(BASE_ORDER.indexOf(baseKey) + 1) % BASE_ORDER.length]);
renderPlanUI(); syncPlan();
(async () => {
  if (CFG.firebase && CFG.firebase.apiKey) {
    try { store = await firebaseStore(); }
    catch (e) { console.error(e); store = localStore(); toast('לא הצלחתי להתחבר ל-Firebase. עובד במצב ניסיון.'); }
  } else store = localStore();
  redrawAll(); renderSide();
})();
if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
