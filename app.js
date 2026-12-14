/* World Notes — interactive map of your notes on countries.
 * Notes are stored as JSON: { "Country name": { bullets: [..], sources: [{title, url}] } }
 * - Always cached in this browser (localStorage).
 * - Optionally saved to data/notes.json in your GitHub repo via the GitHub API.
 */
(() => {
  'use strict';

  const LS_NOTES = 'worldnotes.notes';
  const LS_DIRTY = 'worldnotes.dirty';
  const LS_CFG = 'worldnotes.github';
  const NOTES_PATH = 'data/notes.json';

  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const safeUrl = (u) => { try { const x = new URL(u); return /^https?:$/.test(x.protocol) ? x.href : null; } catch { return null; } };
  const lsGet = (k, d) => { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch { return d; } };
  const lsSet = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} };

  let notes = {};
  let cfg = lsGet(LS_CFG, {});
  let remoteSha = null;
  let current = null;      // selected country name
  let editing = false;
  const layersByName = {};

  /* ---------- status toast ---------- */
  let statusTimer;
  function status(msg, ms = 2500) {
    const el = $('status');
    el.textContent = msg; el.hidden = false;
    clearTimeout(statusTimer);
    if (ms) statusTimer = setTimeout(() => (el.hidden = true), ms);
  }

  /* ---------- data helpers ---------- */
  const hasNotes = (n) => { const e = notes[n]; return !!e && ((e.bullets && e.bullets.length) || (e.sources && e.sources.length)); };
  function clean(obj) {
    const out = {};
    for (const [k, v] of Object.entries(obj || {})) {
      const bullets = (v.bullets || []).map((b) => String(b).trim()).filter(Boolean);
      const sources = (v.sources || []).map((s) => typeof s === 'string' ? { title: '', url: s } : { title: String(s.title || '').trim(), url: String(s.url || '').trim() })
        .filter((s) => s.title || s.url);
      if (bullets.length || sources.length) out[k] = { bullets, sources };
    }
    return Object.fromEntries(Object.entries(out).sort(([a], [b]) => a.localeCompare(b)));
  }

  /* ---------- GitHub sync ---------- */
  const ghReady = () => cfg.owner && cfg.repo && cfg.token;
  const ghUrl = () => `https://api.github.com/repos/${encodeURIComponent(cfg.owner)}/${encodeURIComponent(cfg.repo)}/contents/${NOTES_PATH}`;
  const ghHeaders = () => ({ Authorization: `Bearer ${cfg.token}`, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' });
  const b64encode = (str) => { const bytes = new TextEncoder().encode(str); let bin = ''; bytes.forEach((b) => (bin += String.fromCharCode(b))); return btoa(bin); };
  const b64decode = (b64) => new TextDecoder().decode(Uint8Array.from(atob(b64.replace(/\s/g, '')), (c) => c.charCodeAt(0)));

  async function ghLoad() {
    const r = await fetch(`${ghUrl()}?ref=${encodeURIComponent(cfg.branch || 'main')}`, { headers: ghHeaders(), cache: 'no-store' });
    if (r.status === 404) { remoteSha = null; return {}; }
    if (!r.ok) throw new Error(`GitHub said ${r.status}`);
    const j = await r.json();
    remoteSha = j.sha;
    return JSON.parse(b64decode(j.content) || '{}');
  }

  async function ghSave() {
    const body = {
      message: current ? `Update notes: ${current}` : 'Update notes',
      content: b64encode(JSON.stringify(clean(notes), null, 2) + '\n'),
      branch: cfg.branch || 'main',
    };
    if (remoteSha) body.sha = remoteSha;
    let r = await fetch(ghUrl(), { method: 'PUT', headers: ghHeaders(), body: JSON.stringify(body) });
    if (r.status === 409 || r.status === 422) { // sha out of date — refresh it and retry once
      await ghLoad().catch(() => {});
      if (remoteSha) body.sha = remoteSha;
      r = await fetch(ghUrl(), { method: 'PUT', headers: ghHeaders(), body: JSON.stringify(body) });
    }
    if (!r.ok) throw new Error(`GitHub said ${r.status}`);
    remoteSha = (await r.json()).content.sha;
  }

  let saveTimer;
  function persist() {
    notes = clean(notes);
    lsSet(LS_NOTES, notes);
    lsSet(LS_DIRTY, true);
    restyle();
    if (!ghReady()) { status('Saved on this device'); return; }
    clearTimeout(saveTimer);
    status('Saving to GitHub…', 0);
    saveTimer = setTimeout(async () => {
      try { await ghSave(); lsSet(LS_DIRTY, false); status('Saved to GitHub ✓'); }
      catch (e) { status(`Couldn't save to GitHub (${e.message}) — kept on this device`, 5000); }
    }, 800);
  }

  async function loadNotes() {
    const local = lsGet(LS_NOTES, null);
    const dirty = lsGet(LS_DIRTY, false);
    if (ghReady()) {
      try {
        const remote = await ghLoad();
        if (dirty && local) { notes = clean(local); await ghSave(); lsSet(LS_DIRTY, false); status('Synced local edits to GitHub ✓'); }
        else { notes = clean(remote); lsSet(LS_NOTES, notes); }
        return;
      } catch (e) { status(`GitHub sync failed (${e.message}) — showing saved copy`, 5000); }
    }
    if (dirty && local) { notes = clean(local); return; }
    try {
      const r = await fetch(`${NOTES_PATH}?t=${Date.now()}`, { cache: 'no-store' });
      if (r.ok) { notes = clean(await r.json()); lsSet(LS_NOTES, notes); return; }
    } catch {}
    notes = clean(local || {});
  }

  /* ---------- map ---------- */
  const map = L.map('map', {
    preferCanvas: true,
    renderer: L.canvas({ padding: 0.5, tolerance: 4 }),
    minZoom: 1.5, maxZoom: 9, zoomSnap: 0.25, zoomDelta: 0.5,
    worldCopyJump: false,
    maxBounds: [[-75, -220], [88, 220]], maxBoundsViscosity: 0.8,
    attributionControl: false,
  }).setView([25, 10], window.innerWidth < 600 ? 1.5 : 2);

  const styleFor = (name) => ({
    color: name === current ? '#ffffff' : getVar('--land-line'),
    weight: name === current ? 2 : 0.6,
    fillColor: name === current ? getVar('--selected') : hasNotes(name) ? getVar('--noted') : getVar('--land'),
    fillOpacity: 1,
  });
  function getVar(v) { return getComputedStyle(document.documentElement).getPropertyValue(v).trim(); }
  function restyle() { for (const [n, l] of Object.entries(layersByName)) l.setStyle(styleFor(n)); }

  let mapClickedFeature = false;
  map.on('click', () => { if (!mapClickedFeature) closePanel(); mapClickedFeature = false; });

  // Rings that cross the 180° line draw as stripes across a flat map. Shift pieces
  // (Russia, Fiji) to one side, and close pole-circling rings (Antarctica) via the pole.
  function fixDateLine(f) {
    const g = f.geometry; if (!g) return;
    const polys = g.type === 'Polygon' ? [g.coordinates] : g.coordinates;
    for (const poly of polys) {
      poly.forEach((ring, ri) => {
        const jumps = [];
        for (let i = 1; i < ring.length; i++) if (Math.abs(ring[i][0] - ring[i - 1][0]) > 180) jumps.push(i);
        if (!jumps.length) return;
        if (jumps.length % 2 === 0) {
          for (const c of ring) if (c[0] < 0) c[0] += 360;
        } else {
          const i = jumps[0], a = ring[i - 1], b = ring[i];
          const pole = a[1] + b[1] < 0 ? -89.9 : 89.9;
          ring.splice(i, 0, [Math.sign(a[0]) * 180, pole], [Math.sign(b[0]) * 180, pole]);
        }
        poly[ri] = ring;
      });
    }
  }

  async function loadCountries() {
    const topo = await (await fetch('data/countries.json')).json();
    const geo = topojson.feature(topo, topo.objects.countries);
    geo.features.forEach(fixDateLine);
    L.geoJSON(geo, {
      style: (f) => styleFor(f.properties.name),
      onEachFeature: (f, layer) => {
        const name = f.properties.name;
        layersByName[name] = layer;
        layer.on('click', () => { mapClickedFeature = true; select(name); });
      },
    }).addTo(map);
  }

  function zoomTo(name) {
    const layer = layersByName[name];
    if (!layer) return;
    let b = layer.getBounds();
    if (b.getEast() - b.getWest() > 300) { // crosses the date line (e.g. Russia, Fiji) — center on the biggest piece
      let best = null, bestArea = -1;
      for (const poly of layer.getLatLngs()) {
        const ring = Array.isArray(poly[0]) ? poly[0] : poly;
        const pb = L.latLngBounds(ring);
        const area = (pb.getEast() - pb.getWest()) * (pb.getNorth() - pb.getSouth());
        if (area > bestArea) { bestArea = area; best = pb; }
      }
      if (best) b = best;
    }
    const sheetH = window.innerWidth >= 800 ? 0 : window.innerHeight * 0.45;
    const sideW = window.innerWidth >= 800 ? 420 : 0;
    map.flyToBounds(b, { paddingTopLeft: [20, 70], paddingBottomRight: [20 + sideW, sheetH + 20], maxZoom: 6, duration: 0.8 });
  }

  /* ---------- country panel ---------- */
  function select(name, fly = false) {
    current = name; editing = false;
    restyle();
    layersByName[name]?.bringToFront?.();
    $('drawer').hidden = true;
    renderPanel();
    if (fly) zoomTo(name);
  }
  function closePanel() {
    if (editing && !confirm('Discard unsaved changes?')) return;
    current = null; editing = false;
    $('panel').hidden = true;
    restyle();
  }

  function renderPanel() {
    const p = $('panel');
    p.hidden = false;
    $('countryName').textContent = current;
    $('editBtn').textContent = editing ? 'Done' : 'Edit';
    $('editBtn').classList.toggle('primary', editing);
    const e = notes[current] || { bullets: [], sources: [] };
    const body = $('panelBody');

    if (!editing) {
      if (!hasNotes(current)) {
        body.innerHTML = `<p class="muted">Nothing saved for ${esc(current)} yet.</p><button class="pill primary" id="startEdit">Add notes</button>`;
        $('startEdit').onclick = startEdit;
        return;
      }
      body.innerHTML =
        (e.bullets.length ? `<h3>Notes</h3><ul class="bullets">${e.bullets.map((b) => `<li>${esc(b)}</li>`).join('')}</ul>` : '') +
        (e.sources.length ? `<h3>Sources</h3><ol class="sources">${e.sources.map((s) => {
          const u = safeUrl(s.url);
          const label = esc(s.title || s.url);
          return `<li>${u ? `<a href="${esc(u)}" target="_blank" rel="noopener">${label}</a>` : label}</li>`;
        }).join('')}</ol>` : '');
      return;
    }

    // edit mode
    body.innerHTML = `
      <h3>Notes</h3><div id="eBullets"></div>
      <button class="pill add" id="addBullet">+ Add bullet point</button>
      <h3>Sources</h3><div id="eSources"></div>
      <button class="pill add" id="addSource">+ Add source</button>`;
    draft.bullets.forEach((b, i) => addBulletRow(b, i));
    draft.sources.forEach((s, i) => addSourceRow(s, i));
    $('addBullet').onclick = () => { draft.bullets.push(''); addBulletRow('', draft.bullets.length - 1, true); };
    $('addSource').onclick = () => { draft.sources.push({ title: '', url: '' }); addSourceRow({ title: '', url: '' }, draft.sources.length - 1, true); };
  }

  let draft = null;
  function startEdit() {
    const e = notes[current] || { bullets: [], sources: [] };
    draft = { bullets: [...e.bullets], sources: e.sources.map((s) => ({ ...s })) };
    if (!draft.bullets.length) draft.bullets.push('');
    editing = true;
    renderPanel();
  }
  function finishEdit() {
    notes[current] = { bullets: draft.bullets, sources: draft.sources };
    editing = false; draft = null;
    persist();
    renderPanel();
  }

  function addBulletRow(text, i, focus) {
    const row = document.createElement('div');
    row.className = 'edit-item';
    row.innerHTML = `<div class="fields"><textarea rows="2" placeholder="Something you know…"></textarea></div><button class="del" aria-label="Delete">✕</button>`;
    const ta = row.querySelector('textarea');
    ta.value = text;
    ta.oninput = () => (draft.bullets[i] = ta.value);
    row.querySelector('.del').onclick = () => { draft.bullets[i] = ''; row.remove(); };
    $('eBullets').appendChild(row);
    if (focus) ta.focus();
  }
  function addSourceRow(s, i, focus) {
    const row = document.createElement('div');
    row.className = 'edit-item';
    row.innerHTML = `<div class="fields"><input placeholder="Title (e.g. CIA World Factbook)"><input type="url" inputmode="url" autocapitalize="off" placeholder="https://…"></div><button class="del" aria-label="Delete">✕</button>`;
    const [t, u] = row.querySelectorAll('input');
    t.value = s.title; u.value = s.url;
    t.oninput = () => (draft.sources[i].title = t.value);
    u.oninput = () => (draft.sources[i].url = u.value);
    row.querySelector('.del').onclick = () => { draft.sources[i] = { title: '', url: '' }; row.remove(); };
    $('eSources').appendChild(row);
    if (focus) t.focus();
  }

  $('editBtn').onclick = () => (editing ? finishEdit() : startEdit());
  $('closePanel').onclick = closePanel;

  /* ---------- search ---------- */
  const searchEl = $('search'), resultsEl = $('results');
  let active = 0, matches = [];
  function renderResults() {
    const q = searchEl.value.trim().toLowerCase();
    if (!q) { resultsEl.hidden = true; return; }
    const names = Object.keys(layersByName);
    matches = names.filter((n) => n.toLowerCase().includes(q))
      .sort((a, b) => (b.toLowerCase().startsWith(q) - a.toLowerCase().startsWith(q)) || a.localeCompare(b)).slice(0, 8);
    active = 0;
    resultsEl.innerHTML = matches.length
      ? matches.map((n, i) => `<li data-i="${i}" class="${i === 0 ? 'active' : ''}"><span>${esc(n)}</span>${hasNotes(n) ? '<i class="dot"></i>' : ''}</li>`).join('')
      : '<li class="muted">No match</li>';
    resultsEl.hidden = false;
  }
  function pick(i) { const n = matches[i]; if (!n) return; searchEl.value = ''; resultsEl.hidden = true; searchEl.blur(); select(n, true); }
  searchEl.addEventListener('input', renderResults);
  searchEl.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') pick(active);
    if (e.key === 'Escape') { searchEl.value = ''; resultsEl.hidden = true; }
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      active = Math.max(0, Math.min(matches.length - 1, active + (e.key === 'ArrowDown' ? 1 : -1)));
      [...resultsEl.children].forEach((li, i) => li.classList.toggle('active', i === active));
    }
  });
  resultsEl.addEventListener('pointerdown', (e) => { const li = e.target.closest('li[data-i]'); if (li) { e.preventDefault(); pick(+li.dataset.i); } });
  searchEl.addEventListener('blur', () => setTimeout(() => (resultsEl.hidden = true), 150));

  /* ---------- drawer: list + settings ---------- */
  function renderList() {
    const names = Object.keys(notes).filter(hasNotes);
    $('listEmpty').hidden = names.length > 0;
    $('countryList').innerHTML = names.map((n) => {
      const e = notes[n];
      return `<li data-n="${esc(n)}">${esc(n)}<span>${e.bullets.length} note${e.bullets.length === 1 ? '' : 's'} · ${e.sources.length} source${e.sources.length === 1 ? '' : 's'}</span></li>`;
    }).join('');
  }
  $('countryList').onclick = (e) => { const li = e.target.closest('li[data-n]'); if (li) select(li.dataset.n, true); };

  function showTab(t) {
    document.querySelectorAll('.tab').forEach((b) => b.classList.toggle('active', b.dataset.tab === t));
    document.querySelectorAll('[data-pane]').forEach((p) => (p.hidden = p.dataset.pane !== t));
  }
  document.querySelectorAll('.tab').forEach((b) => (b.onclick = () => showTab(b.dataset.tab)));

  $('menuBtn').onclick = () => {
    if (editing && !confirm('Discard unsaved changes?')) return;
    editing = false; current = null; $('panel').hidden = true; restyle();
    renderList();
    $('cfgOwner').value = cfg.owner || guessOwner();
    $('cfgRepo').value = cfg.repo || guessRepo();
    $('cfgBranch').value = cfg.branch || 'main';
    $('cfgToken').value = cfg.token || '';
    $('cfgMsg').textContent = ghReady() ? `Connected to ${cfg.owner}/${cfg.repo}.` : 'Not connected — edits stay on this device.';
    $('drawer').hidden = false;
  };
  $('closeDrawer').onclick = () => ($('drawer').hidden = true);

  // On GitHub Pages the address is usually https://USERNAME.github.io/REPO/
  function guessOwner() { const m = location.hostname.match(/^([^.]+)\.github\.io$/i); return m ? m[1] : ''; }
  function guessRepo() { if (!guessOwner()) return ''; const seg = location.pathname.split('/').filter(Boolean)[0]; return seg && !seg.includes('.') ? seg : `${guessOwner()}.github.io`; }

  $('saveCfg').onclick = async () => {
    cfg = { owner: $('cfgOwner').value.trim(), repo: $('cfgRepo').value.trim(), branch: $('cfgBranch').value.trim() || 'main', token: $('cfgToken').value.trim() };
    lsSet(LS_CFG, cfg);
    if (!ghReady()) { $('cfgMsg').textContent = 'Saved. Fill in all fields to connect.'; return; }
    $('cfgMsg').textContent = 'Connecting…';
    try { await syncNow(); $('cfgMsg').textContent = `Connected to ${cfg.owner}/${cfg.repo} ✓`; }
    catch (e) { $('cfgMsg').textContent = `Couldn't connect: ${e.message}. Check the names and the token's permissions.`; }
  };
  async function syncNow() {
    const remote = await ghLoad();
    if (lsGet(LS_DIRTY, false)) {
      // merge: keep everything from both sides, local wins on conflicts
      notes = clean({ ...remote, ...notes });
      await ghSave(); lsSet(LS_DIRTY, false);
    } else notes = clean(remote);
    lsSet(LS_NOTES, notes);
    restyle(); renderList();
    status('Synced with GitHub ✓');
  }
  $('syncNow').onclick = async () => {
    if (!ghReady()) { $('cfgMsg').textContent = 'Connect to GitHub first.'; return; }
    try { await syncNow(); } catch (e) { status(`Sync failed (${e.message})`, 5000); }
  };

  $('exportBtn').onclick = () => {
    const blob = new Blob([JSON.stringify(clean(notes), null, 2) + '\n'], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = 'notes.json'; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };
  $('importFile').onchange = async (e) => {
    const f = e.target.files[0]; if (!f) return;
    try {
      const incoming = clean(JSON.parse(await f.text()));
      if (!confirm(`Import notes for ${Object.keys(incoming).length} countries? Matching countries will be replaced.`)) return;
      notes = { ...notes, ...incoming };
      persist(); renderList();
    } catch { alert("That file isn't valid notes JSON."); }
    e.target.value = '';
  };

  /* ---------- go ---------- */
  (async () => {
    try { await loadCountries(); } catch (e) { status('Could not load the map data', 0); return; }
    await loadNotes();
    restyle();
    const hash = decodeURIComponent(location.hash.slice(1));
    if (hash && layersByName[hash]) select(hash, true);
  })();
})();
