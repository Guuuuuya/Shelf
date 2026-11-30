/* Shelf — albums kept in albums.json, saved through the GitHub Contents API. */
(() => {
  'use strict';

  const KEY = {
    token: 'shelf.token',
    cache: 'shelf.cache',
    cfg: 'shelf.config',
    dirty: 'shelf.dirty'
  };
  const API_ROOT = 'https://api.github.com';

  const $ = (id) => document.getElementById(id);
  const el = (tag, cls, text) => {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  };
  const uid = () => (crypto.randomUUID
    ? crypto.randomUUID()
    : 'a' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8));

  /* ---------------- config ---------------- */

  function detectConfig() {
    try {
      const saved = JSON.parse(localStorage.getItem(KEY.cfg) || 'null');
      if (saved && saved.owner && saved.repo) {
        return { owner: saved.owner, repo: saved.repo, branch: saved.branch || 'main' };
      }
    } catch { /* ignore */ }
    const host = location.hostname;
    const parts = location.pathname.split('/').filter(Boolean);
    if (/\.github\.io$/i.test(host)) {
      const owner = host.split('.')[0];
      return { owner, repo: parts[0] || owner + '.github.io', branch: 'main' };
    }
    return { owner: 'Guuuuuya', repo: 'Shelf', branch: 'main' };
  }

  let cfg = detectConfig();
  const apiUrl = () => `${API_ROOT}/repos/${cfg.owner}/${cfg.repo}/contents/albums.json`;

  /* ---------------- state ---------------- */

  let albums = [];
  let sha = null;
  let token = localStorage.getItem(KEY.token) || '';
  let activeGenre = '';
  let rating = 0;
  let editing = null;
  let viewing = null;
  let toastTimer = 0;

  const shelf = $('shelf'), emptyBox = $('empty'), countEl = $('count');
  const banner = $('banner'), bannerText = $('bannerText'), bannerAction = $('bannerAction');
  const filterInput = $('filter'), sortSelect = $('sort'), genresBox = $('genres');
  const editDialog = $('editDialog'), viewDialog = $('viewDialog'), settingsDialog = $('settingsDialog');
  const editForm = $('editForm'), searchBlock = $('searchBlock');
  const results = $('results'), searchInput = $('searchInput');
  const coverPreview = $('coverPreview');
  const viewCover = $('viewCover');
  const statusLine = $('statusLine');

  /* ---------------- helpers ---------------- */

  function toast(msg) {
    const t = $('toast');
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove('show'), 2600);
  }

  function showBanner(text, actionLabel, action) {
    bannerText.textContent = text;
    banner.hidden = false;
    if (actionLabel && action) {
      bannerAction.hidden = false;
      bannerAction.textContent = actionLabel;
      bannerAction.onclick = action;
    } else {
      bannerAction.hidden = true;
      bannerAction.onclick = null;
    }
  }

  function hideBanner() {
    banner.hidden = true;
    bannerAction.onclick = null;
  }

  function ghHeaders(extra) {
    return Object.assign(
      {
        Accept: 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28'
      },
      token ? { Authorization: 'Bearer ' + token } : {},
      extra || {}
    );
  }

  function b64encode(str) {
    const bytes = new TextEncoder().encode(str);
    let bin = '';
    const chunk = 0x8000;
    for (let i = 0; i < bytes.length; i += chunk) {
      bin += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
    }
    return btoa(bin);
  }

  function b64decode(b64) {
    const bin = atob(String(b64).replace(/\s/g, ''));
    const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
    return new TextDecoder().decode(bytes);
  }

  function readCache() {
    try {
      const data = JSON.parse(localStorage.getItem(KEY.cache) || 'null');
      return data && Array.isArray(data.albums) ? normalize(data.albums) : [];
    } catch {
      return [];
    }
  }

  function writeCache() {
    try {
      localStorage.setItem(KEY.cache, JSON.stringify({ albums }));
    } catch { /* quota — ignore */ }
  }

  function normalize(list) {
    return (list || [])
      .filter((a) => a && typeof a === 'object')
      .map((a) => ({
        id: a.id || uid(),
        coverUrl: a.coverUrl || '',
        artist: a.artist || '',
        album: a.album || '',
        year: String(a.year || '').slice(0, 4),
        genre: a.genre || '',
        rating: Math.max(0, Math.min(5, parseInt(a.rating, 10) || 0)),
        favoriteTracks: Array.isArray(a.favoriteTracks)
          ? a.favoriteTracks.filter(Boolean).map(String)
          : [],
        review: a.review || '',
        addedAt: a.addedAt || new Date().toISOString(),
        updatedAt: a.updatedAt || a.addedAt || new Date().toISOString()
      }));
  }

  function placeholder(a) {
    const letter = ((a && (a.album || a.artist)) || '?').trim().charAt(0).toUpperCase() || '?';
    const svg =
      `<svg xmlns="http://www.w3.org/2000/svg" width="600" height="600" viewBox="0 0 600 600">` +
      `<defs><radialGradient id="g" cx="32%" cy="22%" r="92%">` +
      `<stop offset="0" stop-color="#382e24"/><stop offset="1" stop-color="#13100d"/>` +
      `</radialGradient></defs>` +
      `<rect width="600" height="600" fill="url(#g)"/>` +
      `<circle cx="300" cy="300" r="152" fill="none" stroke="#4c402f" stroke-width="2"/>` +
      `<circle cx="300" cy="300" r="96" fill="none" stroke="#413627" stroke-width="2"/>` +
      `<text x="300" y="352" font-family="Georgia,serif" font-size="150" fill="#7d6a4f" text-anchor="middle">${letter}</text>` +
      `</svg>`;
    return 'data:image/svg+xml,' + encodeURIComponent(svg);
  }

  function starsNode(n, cls) {
    const wrap = el('span', cls || 'stars');
    wrap.setAttribute('role', 'img');
    wrap.setAttribute('aria-label', n + ' out of 5 stars');
    wrap.append(el('span', 'on', '★'.repeat(n)), el('span', 'off', '☆'.repeat(5 - n)));
    return wrap;
  }

  function fmtDate(iso) {
    const d = new Date(iso);
    return isNaN(d.getTime())
      ? ''
      : d.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
  }

  function dateLine(a) {
    const added = a.addedAt ? fmtDate(a.addedAt) : '';
    const reviewed = a.updatedAt && a.updatedAt !== a.addedAt ? fmtDate(a.updatedAt) : '';
    return [added && 'Added ' + added, reviewed && 'Reviewed ' + reviewed].filter(Boolean).join(' · ');
  }

  function splitTracks(raw) {
    const text = String(raw || '').trim();
    if (!text) return [];
    const parts = /\n/.test(text) ? text.split(/\n/) : text.split(/[;,]/);
    const seen = new Set();
    return parts
      .map((s) => s.trim())
      .filter((s) => {
        if (!s || seen.has(s.toLowerCase())) return false;
        seen.add(s.toLowerCase());
        return true;
      })
      .slice(0, 40);
  }

  /* ---------------- rendering ---------------- */

  function visibleAlbums() {
    const q = filterInput.value.trim().toLowerCase();
    const list = albums.filter((a) => {
      if (activeGenre && a.genre !== activeGenre) return false;
      if (!q) return true;
      const hay = [a.artist, a.album, a.genre, a.year, a.review, a.favoriteTracks.join(' ')]
        .join(' ')
        .toLowerCase();
      return hay.includes(q);
    });
    const sorts = {
      recent: (a, b) => String(b.addedAt).localeCompare(String(a.addedAt)),
      'released-desc': (a, b) => (Number(b.year) || 0) - (Number(a.year) || 0),
      'released-asc': (a, b) => (Number(a.year) || 9999) - (Number(b.year) || 9999),
      reviewed: (a, b) => String(b.updatedAt || b.addedAt).localeCompare(String(a.updatedAt || a.addedAt)),
      artist: (a, b) => a.artist.localeCompare(b.artist) || a.album.localeCompare(b.album),
      album: (a, b) => a.album.localeCompare(b.album),
      rating: (a, b) => b.rating - a.rating || a.artist.localeCompare(b.artist)
    };
    return list.sort(sorts[sortSelect.value] || sorts.recent);
  }

  function card(a) {
    const article = el('article', 'card');

    const btn = el('button', 'cover');
    btn.type = 'button';
    btn.setAttribute('aria-label', `${a.album} by ${a.artist} — open`);

    btn.append(el('span', 'disc'));

    const art = el('span', 'art');
    const img = el('img');
    img.loading = 'lazy';
    img.decoding = 'async';
    img.alt = '';
    img.src = a.coverUrl || placeholder(a);
    img.onerror = () => {
      img.onerror = null;
      img.src = placeholder(a);
    };
    art.append(img);
    btn.append(art, el('span', 'sheen'));
    btn.addEventListener('click', () => openView(a.id));

    const meta = el('div', 'meta');
    meta.append(el('h3', 'album-title', a.album || 'Untitled'));

    const byline = el('p', 'byline');
    byline.append(el('span', 'artist-name', a.artist || 'Unknown artist'));
    if (a.year) byline.append(el('span', 'dot', '·'), el('span', 'year', a.year));
    meta.append(byline);

    if (a.rating) meta.append(starsNode(a.rating));

    const excerpt = (a.review || '').replace(/\s+/g, ' ').trim();
    if (excerpt) {
      meta.append(el('p', 'excerpt', excerpt.length > 120 ? excerpt.slice(0, 120).trimEnd() + '…' : excerpt));
    }

    article.append(btn, meta);
    return article;
  }

  function renderChips() {
    const genres = [...new Set(albums.map((a) => a.genre).filter(Boolean))].sort((x, y) => x.localeCompare(y));
    if (activeGenre && !genres.includes(activeGenre)) activeGenre = '';
    genresBox.replaceChildren();

    const make = (label, value) => {
      const b = el('button', 'chip', label);
      b.type = 'button';
      b.setAttribute('aria-pressed', String(activeGenre === value));
      b.addEventListener('click', () => {
        activeGenre = activeGenre === value ? '' : value;
        render();
      });
      return b;
    };

    genresBox.append(make('All', ''));
    for (const g of genres) genresBox.append(make(g, g));
  }

  function renderGenreOptions() {
    const datalist = $('genreList');
    const genres = [...new Set(albums.map((a) => a.genre).filter(Boolean))].sort((x, y) => x.localeCompare(y));
    datalist.replaceChildren(...genres.map((g) => {
      const o = el('option');
      o.value = g;
      return o;
    }));
  }

  function render() {
    const list = visibleAlbums();
    shelf.replaceChildren(...list.map(card));

    emptyBox.hidden = albums.length > 0;
    if (albums.length && !list.length) {
      shelf.append(el('p', 'nomatch', 'Nothing on the shelf matches that filter.'));
    }

    countEl.textContent = albums.length === 1 ? '1 album' : albums.length + ' albums';
    renderChips();
    renderGenreOptions();
    updateStatus();
  }

  function updateStatus(msg) {
    if (!statusLine) return;
    if (msg) { statusLine.textContent = msg; return; }
    if (!token) { statusLine.textContent = 'No token — read-only'; return; }
    statusLine.textContent = 'Token saved (…' + token.slice(-4) + ')';
  }

  /* ---------------- loading ---------------- */

  async function loadAlbums() {
    const cached = readCache();
    if (cached.length) {
      albums = cached;
      render();
    }

    if (localStorage.getItem(KEY.dirty) === '1' && cached.length) {
      showBanner('Some changes were not saved to GitHub last time.', 'Retry save', () => commit('Update albums'));
      return;
    }

    try {
      if (token) {
        const res = await fetch(apiUrl(), { headers: ghHeaders(), cache: 'no-store' });
        if (res.status === 401 || res.status === 403) {
          showBanner('GitHub rejected the token. The shelf is read-only until it is fixed.', 'Settings', openSettings);
        } else if (res.ok) {
          const data = await res.json();
          sha = data.sha;
          let text = '';
          if (data.content) {
            text = b64decode(data.content);
          } else if (data.download_url) {
            text = await (await fetch(data.download_url, { cache: 'no-store' })).text();
          }
          const parsed = text ? JSON.parse(text) : { albums: [] };
          albums = normalize(Array.isArray(parsed.albums) ? parsed.albums : []);
          writeCache();
          render();
          return;
        } else if (res.status !== 404) {
          showBanner('GitHub API error ' + res.status + ' — trying the published file.');
        }
      }

      const res = await fetch('albums.json?t=' + Date.now(), { cache: 'no-store' });
      if (!res.ok) {
        if (!albums.length) showBanner('Could not load albums.json (HTTP ' + res.status + ').');
        return;
      }
      const data = await res.json();
      albums = normalize(Array.isArray(data.albums) ? data.albums : []);
      writeCache();
      render();
    } catch (err) {
      if (!albums.length) {
        showBanner('Could not load albums — ' + err.message + '. Add a token in Settings, or check your connection.');
      }
    }
  }

  /* ---------------- saving ---------------- */

  async function fetchSha() {
    const res = await fetch(apiUrl(), { headers: ghHeaders(), cache: 'no-store' });
    if (res.ok) {
      const data = await res.json();
      sha = data.sha;
      return;
    }
    if (res.status === 404) { sha = null; return; }
    if (res.status === 401 || res.status === 403) {
      throw new Error('GitHub rejected the token — check Settings');
    }
    throw new Error('Could not read albums.json (' + res.status + ')');
  }

  async function putFile(message, attempt) {
    if (!sha) await fetchSha();
    const body = {
      message,
      content: b64encode(JSON.stringify({ albums }, null, 2)),
      branch: cfg.branch
    };
    if (sha) body.sha = sha;

    const res = await fetch(apiUrl(), {
      method: 'PUT',
      headers: ghHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify(body)
    });

    if (res.status === 409 && attempt < 1) {
      await fetchSha();
      return putFile(message, attempt + 1);
    }
    if (!res.ok) {
      let msg = res.status + ' ' + res.statusText;
      try {
        const j = await res.json();
        if (j.message) msg = j.message;
      } catch { /* ignore */ }
      if (res.status === 401) showBanner('GitHub rejected the token.', 'Settings', openSettings);
      throw new Error(msg);
    }
    return res.json();
  }

  async function commit(message) {
    if (!token) {
      showBanner('Read-only — add a GitHub token in Settings to save albums.', 'Settings', openSettings);
      return false;
    }
    try {
      const data = await putFile(message, 0);
      if (data && data.content && data.content.sha) sha = data.content.sha;
      localStorage.removeItem(KEY.dirty);
      hideBanner();
      updateStatus();
      toast('Saved to GitHub');
      return true;
    } catch (err) {
      localStorage.setItem(KEY.dirty, '1');
      showBanner('Not saved — ' + err.message, 'Retry', () => commit(message));
      updateStatus('Unsaved changes');
      return false;
    }
  }

  /* ---------------- viewer ---------------- */

  function openView(id) {
    const a = albums.find((x) => x.id === id);
    if (!a) return;
    viewing = id;

    $('viewTitle').textContent = a.album || 'Untitled';
    $('viewArtist').textContent = a.artist || 'Unknown artist';

    const sub = [a.year, a.genre].filter(Boolean).join(' · ');
    $('viewSub').textContent = sub;

    viewCover.src = a.coverUrl || placeholder(a);
    viewCover.alt = a.album ? 'Cover of ' + a.album : '';
    viewCover.onerror = () => {
      viewCover.onerror = null;
      viewCover.src = placeholder(a);
    };

    const stars = $('viewStars');
    stars.replaceChildren(...(a.rating ? [starsNode(a.rating)] : []));

    const tracks = $('viewTracks');
    tracks.replaceChildren(...a.favoriteTracks.map((t) => el('span', '', t)));

    const review = $('viewReview');
    review.textContent = a.review || '';
    review.hidden = !a.review;

    $('viewAdded').textContent = dateLine(a);

    $('viewEdit').hidden = !token;
    $('viewDelete').hidden = !token;

    viewDialog.showModal();
  }

  /* ---------------- editor ---------------- */

  function setRating(n) {
    rating = n;
    const box = $('rating');
    box.replaceChildren(...[1, 2, 3, 4, 5].map((v) => {
      const b = el('button', v <= n ? 'on' : '', '★');
      b.type = 'button';
      b.dataset.v = String(v);
      b.setAttribute('role', 'radio');
      b.setAttribute('aria-checked', String(v === n));
      b.setAttribute('aria-label', v + (v === 1 ? ' star' : ' stars'));
      b.tabIndex = v === (n || 1) ? 0 : -1;
      b.addEventListener('click', () => setRating(v === rating ? 0 : v));
      b.addEventListener('keydown', (e) => {
        if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
          e.preventDefault();
          setRating(e.key === 'ArrowRight' ? Math.min(5, rating + 1) : Math.max(0, rating - 1));
          const next = box.querySelector(`[data-v="${rating || 1}"]`);
          if (next) next.focus();
        }
      });
      return b;
    }));
  }

  function updateCoverPreview() {
    const url = $('f-cover').value.trim();
    coverPreview.src = url || placeholder({ album: $('f-album').value, artist: $('f-artist').value });
  }

  function openEditor(album) {
    editing = album ? album.id : null;
    results.replaceChildren();
    searchInput.value = '';
    searchBlock.hidden = !!album;

    $('f-artist').value = album ? album.artist : '';
    $('f-album').value = album ? album.album : '';
    $('f-year').value = album ? album.year : '';
    $('f-genre').value = album ? album.genre : '';
    $('f-cover').value = album ? album.coverUrl : '';
    $('f-tracks').value = album ? album.favoriteTracks.join(', ') : '';
    $('f-review').value = album ? album.review : '';
    setRating(album ? album.rating : 0);
    updateCoverPreview();

    $('editTitle').textContent = album ? 'Edit album' : 'Add album';
    $('saveBtn').textContent = album ? 'Save changes' : 'Add to shelf';
    $('deleteBtn').hidden = !album;

    editDialog.showModal();
    (album ? $('f-review') : searchInput).focus();
  }

  function onSave(ev) {
    ev.preventDefault();
    const artist = $('f-artist').value.trim();
    const name = $('f-album').value.trim();
    if (!artist || !name) {
      toast('Artist and album are required');
      (!name ? $('f-album') : $('f-artist')).focus();
      return;
    }

    const existing = editing ? albums.find((a) => a.id === editing) : null;
    const record = {
      id: existing ? existing.id : uid(),
      coverUrl: $('f-cover').value.trim(),
      artist,
      album: name,
      year: $('f-year').value.replace(/\D/g, '').slice(0, 4),
      genre: $('f-genre').value.trim(),
      rating,
      favoriteTracks: splitTracks($('f-tracks').value),
      review: $('f-review').value.trim(),
      addedAt: existing ? existing.addedAt : new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };

    albums = existing
      ? albums.map((a) => (a.id === record.id ? record : a))
      : [record, ...albums];

    editDialog.close();
    writeCache();
    render();
    commit((existing ? 'Update "' : 'Add "') + record.album + '"');
  }

  function deleteAlbum(id) {
    const a = albums.find((x) => x.id === id);
    if (!a) return;
    if (!confirm('Delete "' + a.album + '" by ' + a.artist + '?')) return;
    albums = albums.filter((x) => x.id !== id);
    if (viewing === id) { viewDialog.close(); viewing = null; }
    if (editing === id) { editDialog.close(); editing = null; }
    writeCache();
    render();
    commit('Delete "' + a.album + '"');
  }

  /* ---------------- iTunes search (JSONP, no CORS) ---------------- */

  function itunes(term) {
    return new Promise((resolve, reject) => {
      const cb = '__shelfCb' + Math.random().toString(36).slice(2);
      const script = document.createElement('script');
      const timer = setTimeout(() => finish(new Error('timed out')), 15000);

      function finish(err, data) {
        clearTimeout(timer);
        try { delete window[cb]; } catch { /* ignore */ }
        script.remove();
        if (err) reject(err); else resolve(data);
      }

      window[cb] = (data) => finish(null, data);
      script.onerror = () => finish(new Error('network'));
      script.src =
        'https://itunes.apple.com/search?term=' + encodeURIComponent(term) +
        '&entity=album&limit=18&callback=' + cb;
      document.head.append(script);
    });
  }

  function bigCover(url) {
    if (!url) return '';
    return url.replace(/\/\d+x\d+bb\./, '/600x600bb.');
  }

  async function runSearch() {
    const term = searchInput.value.trim();
    if (!term) return;
    results.replaceChildren(el('p', 'hint', 'Searching…'));
    try {
      const data = await itunes(term);
      const items = (data.results || []).filter((r) => r.collectionName && r.artistName);
      if (!items.length) {
        results.replaceChildren(el('p', 'hint', 'No matches — fill the fields in by hand.'));
        return;
      }
      results.replaceChildren(...items.map(resultButton));
    } catch (err) {
      results.replaceChildren(el('p', 'hint', 'Search failed (' + err.message + ') — fill the fields in by hand.'));
    }
  }

  function resultButton(r) {
    const b = el('button', 'result');
    b.type = 'button';

    const img = el('img');
    img.loading = 'lazy';
    img.alt = '';
    img.src = bigCover(r.artworkUrl100);
    img.onerror = () => { img.onerror = null; img.src = placeholder({ album: r.collectionName }); };

    b.append(
      img,
      el('span', 'r-title', r.collectionName),
      el('span', 'r-sub', [r.artistName, (r.releaseDate || '').slice(0, 4)].filter(Boolean).join(' · '))
    );

    b.addEventListener('click', () => {
      $('f-artist').value = r.artistName || '';
      $('f-album').value = r.collectionName || '';
      $('f-year').value = (r.releaseDate || '').slice(0, 4);
      $('f-genre').value = r.primaryGenreName || '';
      $('f-cover').value = bigCover(r.artworkUrl100);
      updateCoverPreview();
      results.replaceChildren(el('p', 'hint', 'Picked “' + r.collectionName + '”. Add a rating and review, then save.'));
      $('f-review').focus();
    });

    return b;
  }

  /* ---------------- settings ---------------- */

  function openSettings() {
    $('s-token').value = token;
    $('s-owner').value = cfg.owner;
    $('s-repo').value = cfg.repo;
    $('s-branch').value = cfg.branch;
    updateStatus();
    hideBanner();
    settingsDialog.showModal();
  }

  function exportJson() {
    const blob = new Blob([JSON.stringify({ albums }, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'shelf-' + new Date().toISOString().slice(0, 10) + '.json';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  }

  /* ---------------- wiring ---------------- */

  function wire() {
    $('addBtn').addEventListener('click', () => openEditor(null));
    $('emptyAdd').addEventListener('click', () => openEditor(null));
    $('settingsBtn').addEventListener('click', openSettings);

    filterInput.addEventListener('input', render);
    sortSelect.addEventListener('change', render);

    editForm.addEventListener('submit', onSave);
    $('deleteBtn').addEventListener('click', () => editing && deleteAlbum(editing));

    searchInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); runSearch(); }
    });
    $('searchBtn').addEventListener('click', runSearch);

    $('f-cover').addEventListener('input', updateCoverPreview);
    $('f-album').addEventListener('input', () => {
      if (!$('f-cover').value.trim()) updateCoverPreview();
    });
    $('f-artist').addEventListener('input', () => {
      if (!$('f-cover').value.trim()) updateCoverPreview();
    });

    $('viewEdit').addEventListener('click', () => {
      const a = albums.find((x) => x.id === viewing);
      viewDialog.close();
      if (a) openEditor(a);
    });
    $('viewDelete').addEventListener('click', () => viewing && deleteAlbum(viewing));

    document.querySelectorAll('[data-close]').forEach((b) => {
      b.addEventListener('click', () => b.closest('dialog').close());
    });
    [editDialog, viewDialog, settingsDialog].forEach((d) => {
      d.addEventListener('click', (e) => { if (e.target === d) d.close(); });
    });

    $('saveToken').addEventListener('click', () => {
      const value = $('s-token').value.trim();
      if (!value) { toast('Paste a token first'); return; }
      localStorage.setItem(KEY.token, value);
      toast('Token saved — reloading');
      setTimeout(() => location.reload(), 500);
    });
    $('clearToken').addEventListener('click', () => {
      localStorage.removeItem(KEY.token);
      toast('Token removed — reloading');
      setTimeout(() => location.reload(), 500);
    });
    $('saveRepo').addEventListener('click', () => {
      const owner = $('s-owner').value.trim();
      const repo = $('s-repo').value.trim();
      const branch = $('s-branch').value.trim() || 'main';
      if (!owner || !repo) { toast('Owner and repo are required'); return; }
      localStorage.setItem(KEY.cfg, JSON.stringify({ owner, repo, branch }));
      toast('Repo details saved — reloading');
      setTimeout(() => location.reload(), 500);
    });
    $('exportBtn').addEventListener('click', exportJson);

    const repoLink = $('repoLink');
    if (repoLink) repoLink.href = `https://github.com/${cfg.owner}/${cfg.repo}`;
  }

  /* ---------------- start ---------------- */

  async function init() {
    token = localStorage.getItem(KEY.token) || '';
    document.body.classList.toggle('readonly', !token);

    wire();

    if (!token) {
      showBanner('Read-only — add a GitHub token in Settings to add or edit albums.', 'Settings', openSettings);
    } else {
      updateStatus();
    }

    render();
    await loadAlbums();
  }

  init();
})();
