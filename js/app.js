import { parseUrl, guessTitle, normDomain, BUILTIN_SPLIT } from './url.js';
import { CATEGORIES, CAT_BY_ID, classify } from './classify.js';
import { search } from './search.js';
import { parseBookmarks } from './bookmarks.js';

/* ================================================================
 * 상수와 상태
 * ================================================================ */
const LS_DATA = 'design-archive:data';
const LS_OWNER = 'design-archive:owner';
const LS_MODE = 'design-archive:mode';
const UNSORTED = 'unsorted';
const MAX_DEPTH = 2; // 최상위 폴더 + 하위 폴더 1단계

const S = {
  data: null,        // 지금 화면에 보이는 데이터
  published: null,   // 저장소의 data/data.json
  local: null,       // { data, dirty, changes, base } 이 브라우저에 저장된 편집본
  mode: 'view',      // 'view' | 'edit'
  owner: false,
  conflict: false,
  view: { folder: 'all', cat: null, q: '', scopeFolder: false, sort: 'new' },
  expanded: new Set(),
};

/* ================================================================
 * 작은 도구들
 * ================================================================ */
const $ = (sel, el = document) => el.querySelector(sel);
const $$ = (sel, el = document) => [...el.querySelectorAll(sel)];

function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'style') el.style.cssText = v;
    else if (k === 'dataset') Object.assign(el.dataset, v);
    else if (k === 'html') el.innerHTML = v; // 고정된 아이콘 마크업에만 사용
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of children.flat(Infinity)) {
    if (c == null || c === false) continue;
    el.append(c instanceof Node ? c : String(c));
  }
  return el;
}

const ICON = {
  more: '<svg viewBox="0 0 24 24"><circle cx="5" cy="12" r="1.3"/><circle cx="12" cy="12" r="1.3"/><circle cx="19" cy="12" r="1.3"/></svg>',
  caret: '<svg viewBox="0 0 24 24"><path d="m9 6 6 6-6 6"/></svg>',
  check: '<svg viewBox="0 0 24 24"><path d="m5 12 5 5 9-10"/></svg>',
  warn: '<svg viewBox="0 0 24 24"><path d="M12 4 2.5 20h19z"/><path d="M12 10v4M12 17v.5"/></svg>',
};

const uid = (p) => p + '_' + (crypto.randomUUID ? crypto.randomUUID().slice(0, 8) : Math.random().toString(36).slice(2, 10));
const now = () => new Date().toISOString();
const clone = (o) => JSON.parse(JSON.stringify(o));
const hueOf = (str) => { let x = 0; for (const ch of String(str)) x = (x * 31 + ch.codePointAt(0)) % 360; return x; };
const catHue = (id) => (CATEGORIES.findIndex((c) => c.id === id) * 47 + 210) % 360;
const isHttp = (s) => /^https?:\/\//i.test(String(s || '').trim());
const splitList = () => S.data.settings.splitSubdomains || [];
const keyOf = (url) => parseUrl(url, splitList())?.siteKey;
const fmtDate = (iso) => (iso ? new Date(iso).toLocaleDateString('ko-KR', { year: 'numeric', month: 'short', day: 'numeric' }) : '');

/* ================================================================
 * 데이터 정리 (불러온 데이터가 조금 틀려도 깨지지 않게)
 * ================================================================ */
function emptyData() {
  return { version: 1, updatedAt: null, settings: {}, folders: [], sites: [] };
}

function normalize(raw) {
  raw = raw && typeof raw === 'object' ? raw : emptyData();
  const settings = {
    title: 'Design Archive',
    intro: '',
    splitSubdomains: [],
    ...(raw.settings || {}),
  };
  settings.splitSubdomains = (Array.isArray(settings.splitSubdomains) ? settings.splitSubdomains : [])
    .map(normDomain).filter(Boolean);

  let folders = (Array.isArray(raw.folders) ? raw.folders : [])
    .filter((f) => f && f.id != null)
    .map((f, i) => ({ id: String(f.id), name: String(f.name || '이름 없는 폴더').slice(0, 40), parentId: f.parentId == null ? null : String(f.parentId), order: Number.isFinite(+f.order) ? +f.order : i }));
  // 같은 id 제거
  const seen = new Set();
  folders = folders.filter((f) => !seen.has(f.id) && seen.add(f.id));
  if (!folders.some((f) => f.id === UNSORTED)) folders.push({ id: UNSORTED, name: '미분류', parentId: null, order: 1e6 });
  const byId = new Map(folders.map((f) => [f.id, f]));
  // 부모가 없거나, 순환하거나, 너무 깊으면 최상위 폴더 바로 아래로 정리
  const fixedParent = new Map();
  for (const f of folders) {
    if (f.id === UNSORTED || !f.parentId) { fixedParent.set(f.id, null); continue; }
    const chain = [f.id];
    let cur = byId.get(f.parentId);
    let ok = true;
    while (cur) {
      if (chain.includes(cur.id)) { ok = false; break; }
      chain.push(cur.id);
      cur = cur.parentId ? byId.get(cur.parentId) : null;
      if (cur === undefined) break;
    }
    const top = chain[chain.length - 1];
    fixedParent.set(f.id, !ok || top === f.id || top === UNSORTED || !byId.get(top) || byId.get(top).parentId ? null : top);
  }
  for (const f of folders) f.parentId = fixedParent.get(f.id);

  const folderIds = new Set(folders.map((f) => f.id));
  const sites = [];
  const siteIds = new Set();
  for (const s of Array.isArray(raw.sites) ? raw.sites : []) {
    if (!s) continue;
    const p = parseUrl(s.url, settings.splitSubdomains);
    if (!p) continue;
    let id = s.id ? String(s.id) : uid('s');
    if (siteIds.has(id)) id = uid('s');
    siteIds.add(id);
    sites.push({
      id,
      url: p.href,
      siteKey: p.siteKey,
      title: String(s.title || guessTitle(p.host) || p.host).slice(0, 80),
      description: String(s.description || '').slice(0, 160),
      folderId: folderIds.has(String(s.folderId)) ? String(s.folderId) : UNSORTED,
      tags: (Array.isArray(s.tags) ? s.tags : []).map((t) => String(t).trim()).filter(Boolean).slice(0, 20),
      categories: (Array.isArray(s.categories) ? s.categories : []).filter((c) => CAT_BY_ID[c]),
      memo: String(s.memo || ''),
      thumbnail: isHttp(s.thumbnail) ? String(s.thumbnail) : '',
      createdAt: s.createdAt || now(),
    });
  }
  return { version: 1, updatedAt: raw.updatedAt || null, settings, folders, sites };
}

/** 내보낼 때는 계산으로 다시 만들 수 있는 값(siteKey)을 뺀다 */
function serialize(data) {
  return {
    version: 1,
    updatedAt: data.updatedAt,
    settings: data.settings,
    folders: data.folders.map(({ id, name, parentId, order }) => ({ id, name, parentId, order })),
    sites: data.sites.map(({ siteKey, ...rest }) => rest),
  };
}

/* ================================================================
 * 저장
 * ================================================================ */
function readLocal() {
  try {
    const v = JSON.parse(localStorage.getItem(LS_DATA));
    return v && v.data ? v : null;
  } catch { return null; }
}

function saveLocal() {
  try {
    localStorage.setItem(LS_DATA, JSON.stringify({ ...S.local, data: serialize(S.data) }));
  } catch (e) {
    toast('브라우저 저장 공간에 저장하지 못했어요. data.json으로 내보내 두세요.');
  }
}

/** 데이터를 바꾼 뒤 항상 호출 */
function commit() {
  if (S.mode !== 'edit') return;
  S.data.updatedAt = now();
  S.local.dirty = true;
  S.local.changes = (S.local.changes || 0) + 1;
  saveLocal();
  render();
}

let undoSnap = null;
function snapshot() { undoSnap = JSON.stringify(serialize(S.data)); }
function undo() {
  if (!undoSnap) return;
  S.data = normalize(JSON.parse(undoSnap));
  undoSnap = null;
  commit();
  toast('되돌렸어요');
}

/* ================================================================
 * 폴더 도우미
 * ================================================================ */
const folderById = (id) => S.data.folders.find((f) => f.id === id);
const childrenOf = (pid) => S.data.folders
  .filter((f) => f.parentId === pid)
  .sort((a, b) => (a.id === UNSORTED) - (b.id === UNSORTED) || a.order - b.order || a.name.localeCompare(b.name, 'ko'));
const descendantIds = (id) => childrenOf(id).flatMap((c) => [c.id, ...descendantIds(c.id)]);
const depthOf = (id) => { let d = 0; let f = folderById(id); while (f && f.parentId) { d++; f = folderById(f.parentId); } return d; };
const folderPath = (id) => { const out = []; let f = folderById(id); while (f) { out.unshift(f); f = f.parentId ? folderById(f.parentId) : null; } return out; };
const pathText = (id) => folderPath(id).map((f) => f.name).join(' › ');

function sitesIn(folderId, deep) {
  if (folderId === 'all') return S.data.sites;
  const ids = new Set([folderId, ...(deep ? descendantIds(folderId) : [])]);
  return S.data.sites.filter((s) => ids.has(s.folderId));
}

function siblingNameTaken(name, parentId, exceptId) {
  const n = name.trim().toLowerCase();
  return S.data.folders.some((f) => f.parentId === parentId && f.id !== exceptId && f.name.trim().toLowerCase() === n);
}

function nextOrder(parentId) {
  return Math.max(-1, ...childrenOf(parentId).filter((f) => f.id !== UNSORTED).map((f) => f.order)) + 1;
}

/** 이름 경로로 폴더를 찾고 없으면 만든다 (불러오기용) */
function ensureFolderPath(names) {
  const path = names.map((n) => String(n).trim()).filter(Boolean).slice(0, MAX_DEPTH);
  if (!path.length) return UNSORTED;
  let parentId = null;
  for (const name of path) {
    if (parentId === null && name === '미분류') { parentId = UNSORTED; break; }
    const found = S.data.folders.find((f) => f.parentId === parentId && f.name.trim().toLowerCase() === name.toLowerCase());
    if (found) { parentId = found.id; continue; }
    const f = { id: uid('f'), name: name.slice(0, 40), parentId, order: nextOrder(parentId) };
    S.data.folders.push(f);
    parentId = f.id;
  }
  return parentId;
}

function fillFolderSelect(sel, selected, { topOnly = false, exclude = null, includeTop = false } = {}) {
  sel.replaceChildren();
  if (includeTop) sel.append(h('option', { value: '' }, '최상위'));
  const add = (f, depth) => {
    if (f.id === exclude) return;
    if (topOnly && f.id === UNSORTED) return;
    sel.append(h('option', { value: f.id }, (depth ? '   └ ' : '') + f.name));
    if (!topOnly) childrenOf(f.id).forEach((c) => add(c, depth + 1));
  };
  childrenOf(null).forEach((f) => add(f, 0));
  sel.value = selected ?? '';
  if (sel.selectedIndex < 0) sel.selectedIndex = 0;
}

/* ================================================================
 * 중복
 * ================================================================ */
function findDuplicate(siteKey, exceptId) {
  return S.data.sites.find((s) => s.siteKey === siteKey && s.id !== exceptId) || null;
}

function findDupeGroups() {
  const m = new Map();
  for (const s of S.data.sites) {
    if (!m.has(s.siteKey)) m.set(s.siteKey, []);
    m.get(s.siteKey).push(s);
  }
  return [...m.entries()]
    .filter(([, g]) => g.length > 1)
    .map(([key, g]) => ({ key, sites: g.sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt))) }));
}

/** 그룹에서 하나만 남기고 나머지의 태그, 카테고리, 메모, 주소를 남긴 쪽에 합친다 */
function mergeInto(keep, others) {
  const memo = [keep.memo];
  for (const o of others) {
    keep.tags = [...new Set([...keep.tags, ...o.tags])];
    keep.categories = [...new Set([...keep.categories, ...o.categories])];
    const note = [o.url !== keep.url ? o.url : '', o.memo].filter(Boolean).join(' — ');
    if (note && !keep.memo.includes(note)) memo.push(note);
    if (!keep.description && o.description) keep.description = o.description;
    if (!keep.thumbnail && o.thumbnail) keep.thumbnail = o.thumbnail;
  }
  keep.memo = memo.filter(Boolean).join('\n');
  const ids = new Set(others.map((o) => o.id));
  S.data.sites = S.data.sites.filter((s) => !ids.has(s.id));
}

/* ================================================================
 * 화면 그리기
 * ================================================================ */
function render() {
  document.body.dataset.mode = S.mode;
  if (S.owner) document.body.dataset.owner = ''; else delete document.body.dataset.owner;
  const title = S.data.settings.title || 'Design Archive';
  $('#brandTitle').textContent = title;
  document.title = title;
  $('#modeBtn').textContent = S.mode === 'edit' ? '보기 모드' : '편집';
  // 지워진 폴더를 보고 있었다면 전체로
  if (S.view.folder !== 'all' && !folderById(S.view.folder)) S.view.folder = 'all';
  renderBanner();
  renderTree();
  renderCatList();
  renderMain();
}

function renderBanner() {
  const b = $('#banner');
  b.replaceChildren();
  let content = null;
  if (S.mode === 'edit' && S.conflict) {
    content = [
      h('span', {}, h('b', {}, '저장소의 data.json이 더 최근에 바뀌었어요. '), '다른 기기에서 편집했다면 게시본을 먼저 불러오세요.'),
      h('span', { class: 'grow' }),
      h('button', { class: 'btn small', onclick: () => { S.conflict = false; render(); } }, '지금 편집본 유지'),
      h('button', { class: 'btn small primary', onclick: resetToPublished }, '게시본 불러오기'),
    ];
  } else if (S.mode === 'edit' && S.local?.dirty) {
    content = [
      h('span', {}, h('b', {}, `게시 전 변경 ${S.local.changes || 1}건`), ' · 이 브라우저에만 저장돼 있어요. 내보낸 data.json을 저장소의 data/data.json에 덮어쓰고 커밋하면 사이트에 반영돼요.'),
      h('span', { class: 'grow' }),
      h('button', { class: 'btn small primary', onclick: exportJson }, 'data.json 내보내기'),
    ];
  } else if (S.mode === 'view' && S.owner && S.local?.dirty) {
    content = [
      h('span', {}, '편집 모드에 아직 게시하지 않은 변경사항이 있어요. 지금은 게시된 내용을 보고 있어요.'),
      h('span', { class: 'grow' }),
      h('button', { class: 'btn small', onclick: () => setMode('edit') }, '편집 모드로'),
    ];
  }
  b.hidden = !content;
  if (content) b.append(...content);
}

function folderIcon(f) {
  return h('span', { class: 'ficon' + (f?.id === UNSORTED ? ' system' : f === 'all' ? ' all' : ''), 'aria-hidden': 'true' });
}

function renderTree() {
  const tree = $('#tree');
  tree.replaceChildren();
  const cur = S.view.folder;
  if (cur !== 'all') { const p = folderById(cur)?.parentId; if (p) S.expanded.add(p); }

  tree.append(h('div', { class: 'tree-row all' + (cur === 'all' && !S.view.q ? ' active' : ''), role: 'treeitem' },
    h('span', { class: 'tree-caret blank' }),
    h('button', { class: 'tree-btn', onclick: () => go('all') },
      folderIcon('all'), h('span', { class: 'tree-name' }, '전체'), h('span', { class: 'tree-count' }, S.data.sites.length)),
  ));

  const row = (f, child) => {
    const kids = childrenOf(f.id);
    const open = S.expanded.has(f.id);
    const r = h('div', { class: 'tree-row' + (child ? ' child' : '') + (cur === f.id && !S.view.q ? ' active' : ''), role: 'treeitem', 'aria-expanded': kids.length ? String(open) : null, dataset: { folder: f.id } },
      kids.length
        ? h('button', { class: 'tree-caret', 'aria-label': open ? '접기' : '펼치기', 'aria-expanded': String(open), html: ICON.caret, onclick: () => { open ? S.expanded.delete(f.id) : S.expanded.add(f.id); renderTree(); } })
        : h('span', { class: 'tree-caret blank' }),
      h('button', { class: 'tree-btn', onclick: () => go(f.id) },
        folderIcon(f), h('span', { class: 'tree-name' }, f.name), h('span', { class: 'tree-count' }, sitesIn(f.id, true).length)),
      f.id !== UNSORTED && S.mode === 'edit'
        ? h('button', { class: 'icon-btn small row-more', 'aria-label': `${f.name} 폴더 메뉴`, 'aria-haspopup': 'menu', html: ICON.more, onclick: (e) => folderMenu(e.currentTarget, f) })
        : null,
    );
    makeDropTarget(r, f.id);
    tree.append(r);
    if (open) kids.forEach((k) => row(k, true));
  };
  childrenOf(null).forEach((f) => row(f, false));
}

function renderCatList() {
  const list = $('#catList');
  list.replaceChildren();
  const counts = new Map();
  for (const s of S.data.sites) for (const c of s.categories) counts.set(c, (counts.get(c) || 0) + 1);
  for (const c of CATEGORIES) {
    const n = counts.get(c.id) || 0;
    if (!n) continue;
    list.append(h('button', {
      class: 'cat-item' + (S.view.cat === c.id && S.view.folder === 'all' && !S.view.q ? ' active' : ''),
      style: `--h:${catHue(c.id)}`,
      onclick: () => { S.view.q = ''; $('#q').value = ''; S.view.folder = 'all'; S.view.cat = S.view.cat === c.id ? null : c.id; closeNav(); render(); },
    }, h('span', { class: 'dot' }), c.label, h('span', { class: 'tree-count' }, n)));
  }
  if (!list.children.length) list.append(h('p', { class: 'hint', style: 'padding:0 8px;margin:0' }, '사이트를 추가하면 생겨요'));
}

function sortSites(list) {
  const arr = [...list];
  const by = S.view.sort;
  if (by === 'name') arr.sort((a, b) => a.title.localeCompare(b.title, 'ko'));
  else if (by === 'old') arr.sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)));
  else arr.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
  return arr;
}

function renderMain() {
  const v = S.view;
  const inFolder = v.folder !== 'all';
  const searching = !!v.q.trim();
  const folder = inFolder ? folderById(v.folder) : null;

  // 첫 화면 소개
  const hero = $('#hero');
  hero.hidden = inFolder || searching || !!v.cat;
  if (!hero.hidden) {
    $('#heroTitle').textContent = S.data.settings.title || 'Design Archive';
    $('#heroIntro').textContent = S.data.settings.intro || '';
    const usedCats = new Set(S.data.sites.flatMap((s) => s.categories));
    $('#stats').replaceChildren(
      ...[['사이트', S.data.sites.length], ['폴더', S.data.folders.length - 1], ['카테고리', usedCats.size]]
        .map(([k, n]) => h('div', {}, h('dt', {}, k), h('dd', {}, n))),
    );
  }

  // 보여줄 사이트 고르기
  let base;
  let hints = [];
  let showFolders = false;
  if (searching) {
    const pool = inFolder && v.scopeFolder ? sitesIn(v.folder, true) : S.data.sites;
    const r = search(pool, v.q, (s) => pathText(s.folderId) + ' ' + s.categories.map((c) => CAT_BY_ID[c]?.label).join(' '));
    base = r.results;
    hints = r.hints;
  } else if (v.cat) {
    base = sortSites(sitesIn(v.folder, true));
  } else {
    showFolders = inFolder;
    base = sortSites(inFolder ? sitesIn(v.folder, false) : S.data.sites);
  }
  const shown = v.cat ? base.filter((s) => s.categories.includes(v.cat)) : base;

  // 위치 표시
  const crumbs = $('#crumbs');
  crumbs.replaceChildren();
  if (searching) {
    crumbs.append(h('span', {}, `‘${v.q.trim()}’ 검색 결과`));
  } else {
    crumbs.append(inFolder || v.cat ? h('button', { onclick: () => go('all') }, '전체') : h('span', {}, '전체'));
    if (folder) {
      folderPath(folder.id).forEach((f, i, arr) => {
        crumbs.append(h('span', { class: 'sep' }, '/'));
        crumbs.append(i < arr.length - 1 ? h('button', { onclick: () => go(f.id) }, f.name) : h('span', {}, f.name));
      });
    }
    if (v.cat) crumbs.append(h('span', { class: 'sep' }, '/'), h('span', {}, CAT_BY_ID[v.cat]?.label || ''));
  }
  crumbs.append(h('span', { class: 'count' }, `${shown.length}개`));

  $('#scopeWrap').hidden = !(searching && inFolder);
  $('#scopeChk').checked = v.scopeFolder;
  $('#sortSel').value = v.sort;
  $('#sortSel').disabled = searching;

  // 카테고리 칩
  const chips = $('#chipsRow');
  chips.replaceChildren();
  if (searching && hints.length) {
    chips.append(h('span', { class: 'chip hint' }, '카테고리 포함: ' + hints.map((id) => CAT_BY_ID[id].label).join(', ')));
  }
  const counts = new Map();
  for (const s of base) for (const c of s.categories) counts.set(c, (counts.get(c) || 0) + 1);
  if (counts.size > 1 || v.cat) {
    for (const c of CATEGORIES) {
      const n = counts.get(c.id);
      if (!n) continue;
      chips.append(h('button', {
        class: 'chip' + (v.cat === c.id ? ' active' : ''), 'aria-pressed': String(v.cat === c.id),
        onclick: () => { v.cat = v.cat === c.id ? null : c.id; render(); },
      }, c.label, h('span', { class: 'n' }, n)));
    }
  }

  // 하위 폴더
  const fg = $('#folderGrid');
  fg.replaceChildren();
  if (showFolders) {
    for (const c of childrenOf(folder.id)) {
      const tile = h('button', { class: 'folder-tile', onclick: () => go(c.id) },
        h('span', { class: 'name' }, c.name),
        h('span', { class: 'meta' }, `사이트 ${sitesIn(c.id, true).length}개`));
      makeDropTarget(tile, c.id);
      fg.append(tile);
    }
  } else if (!inFolder && !searching && !v.cat) {
    for (const c of childrenOf(null)) {
      if (c.id === UNSORTED && !sitesIn(UNSORTED, false).length) continue;
      const kids = childrenOf(c.id).length;
      const tile = h('button', { class: 'folder-tile', onclick: () => go(c.id) },
        h('span', { class: 'name' }, c.name),
        h('span', { class: 'meta' }, `사이트 ${sitesIn(c.id, true).length}개` + (kids ? ` · 폴더 ${kids}개` : '')));
      makeDropTarget(tile, c.id);
      fg.append(tile);
    }
  }

  // 사이트 카드
  const grid = $('#siteGrid');
  grid.replaceChildren(...shown.map((s) => card(s, { showPath: !showFolders || searching })));

  // 비었을 때
  const empty = $('#empty');
  empty.replaceChildren();
  const nothing = !shown.length && !fg.children.length;
  empty.hidden = !nothing && !(searching && !shown.length);
  if (!empty.hidden) {
    if (searching) {
      empty.append(h('b', {}, '검색 결과가 없어요'), '다른 단어나 카테고리 이름(예: 폰트, 컬러, 필터)으로 찾아보세요.');
    } else if (!S.data.sites.length) {
      empty.append(h('b', {}, '아직 저장한 사이트가 없어요'),
        S.mode === 'edit' ? '오른쪽 위 ‘사이트 추가’나 ⋯ 메뉴의 ‘북마크 가져오기’로 시작해 보세요.' : '');
      if (S.mode === 'edit') empty.append(h('div', {}, h('button', { class: 'btn primary', onclick: () => openSiteDialog() }, '사이트 추가')));
    } else {
      empty.append(h('b', {}, '이 폴더는 비어 있어요'),
        S.mode === 'edit' ? '카드를 이 폴더로 끌어다 놓거나 새로 추가하세요.' : '');
      if (S.mode === 'edit' && inFolder) empty.append(h('div', {}, h('button', { class: 'btn primary', onclick: () => openSiteDialog(null, v.folder) }, '이 폴더에 추가')));
    }
  }
}

function thumbFor(s) {
  const host = new URL(s.url).hostname;
  const letter = (s.title || host).trim().charAt(0).toUpperCase();
  const fav = h('span', { class: 'fav' });
  const img = h('img', { src: `https://www.google.com/s2/favicons?domain=${encodeURIComponent(host)}&sz=64`, alt: '', loading: 'lazy', referrerpolicy: 'no-referrer' });
  img.addEventListener('error', () => { fav.replaceChildren(letter); });
  // 구글 파비콘 서비스는 없는 파비콘에 기본 지구본을 주기 때문에 너무 작은 응답은 글자로 바꿈
  img.addEventListener('load', () => { if (img.naturalWidth && img.naturalWidth < 20) fav.replaceChildren(letter); });
  fav.append(img);
  const t = h('div', { class: 'thumb', style: `--h:${hueOf(s.siteKey)}` }, fav);
  if (s.thumbnail) {
    const cover = h('img', { class: 'cover', src: s.thumbnail, alt: '', loading: 'lazy', referrerpolicy: 'no-referrer' });
    cover.addEventListener('error', () => cover.remove());
    t.append(cover);
  }
  return t;
}

function card(s, { showPath }) {
  const host = new URL(s.url).hostname.replace(/^www\./, '');
  const el = h('article', { class: 'card', dataset: { id: s.id }, draggable: S.mode === 'edit' ? 'true' : null },
    h('a', { class: 'card-link', href: s.url, target: '_blank', rel: 'noopener noreferrer' },
      thumbFor(s),
      h('div', { class: 'card-body' },
        h('h3', {}, s.title),
        h('span', { class: 'card-host' }, host),
        s.description ? h('p', { class: 'card-desc' }, s.description) : null,
      ),
    ),
    s.categories.length || s.tags.length
      ? h('div', { class: 'card-chips' },
        s.categories.map((c) => h('span', { class: 'tag cat', style: `--h:${catHue(c)}` }, CAT_BY_ID[c].label)),
        s.tags.map((t) => h('span', { class: 'tag' }, '#' + t)))
      : null,
    h('div', { class: 'card-foot' },
      showPath
        ? h('button', { class: 'card-path', title: '이 폴더로 이동', onclick: () => go(s.folderId) }, folderIcon(folderById(s.folderId)), pathText(s.folderId))
        : h('span', { class: 'grow card-memo' }, s.memo ? '메모 있음' : ''),
      S.mode === 'edit'
        ? h('button', { class: 'icon-btn small', 'aria-label': `${s.title} 메뉴`, 'aria-haspopup': 'menu', html: ICON.more, onclick: (e) => siteMenu(e.currentTarget, s) })
        : null,
    ),
  );
  if (s.memo) el.title = s.memo;
  if (S.mode === 'edit') {
    el.addEventListener('dragstart', (e) => { e.dataTransfer.setData('text/x-site-id', s.id); e.dataTransfer.effectAllowed = 'move'; el.classList.add('dragging'); });
    el.addEventListener('dragend', () => el.classList.remove('dragging'));
  }
  return el;
}

function makeDropTarget(el, folderId) {
  if (S.mode !== 'edit') return;
  el.addEventListener('dragover', (e) => {
    if (![...e.dataTransfer.types].includes('text/x-site-id')) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    el.classList.add('drop');
  });
  el.addEventListener('dragleave', () => el.classList.remove('drop'));
  el.addEventListener('drop', (e) => {
    e.preventDefault();
    el.classList.remove('drop');
    const s = S.data.sites.find((x) => x.id === e.dataTransfer.getData('text/x-site-id'));
    if (s) moveSite(s, folderId);
  });
}

/* ================================================================
 * 이동과 강조
 * ================================================================ */
function go(folderId, { highlight } = {}) {
  S.view.folder = folderId;
  S.view.cat = null;
  S.view.q = '';
  $('#q').value = '';
  closeNav();
  render();
  if (highlight) {
    requestAnimationFrame(() => {
      const el = $(`.card[data-id="${CSS.escape(highlight)}"]`);
      if (!el) return;
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      el.classList.remove('flash');
      void el.offsetWidth;
      el.classList.add('flash');
    });
  } else {
    $('#main').scrollTo?.(0, 0);
    window.scrollTo({ top: 0 });
  }
}

const goToSite = (s) => go(s.folderId, { highlight: s.id });

function moveSite(s, folderId) {
  if (s.folderId === folderId) return;
  snapshot();
  s.folderId = folderId;
  commit();
  toast(`‘${s.title}’을(를) ${pathText(folderId)}(으)로 옮겼어요`, '되돌리기', undo);
}

/* ================================================================
 * 메뉴, 토스트, 확인창
 * ================================================================ */
let menuEl = null;
function closeMenu() {
  if (!menuEl) return;
  menuEl.anchor?.setAttribute('aria-expanded', 'false');
  menuEl.remove();
  menuEl = null;
}
function openMenu(anchor, items) {
  const wasSame = menuEl?.anchor === anchor;
  closeMenu();
  if (wasSame) return;
  const m = h('div', { class: 'menu', role: 'menu' },
    items.filter(Boolean).map((it) => (it === '-'
      ? h('hr')
      : h('button', { class: 'menu-item' + (it.danger ? ' danger' : ''), role: 'menuitem', onclick: () => { closeMenu(); it.action(); } }, it.label, it.hint ? h('small', {}, it.hint) : null))),
  );
  m.anchor = anchor;
  anchor.setAttribute('aria-expanded', 'true');
  document.body.append(m);
  const r = anchor.getBoundingClientRect();
  const mw = m.offsetWidth;
  const mh = m.offsetHeight;
  m.style.left = Math.max(8, Math.min(r.right - mw, window.innerWidth - mw - 8)) + 'px';
  m.style.top = (r.bottom + 4 + mh > window.innerHeight ? Math.max(8, r.top - mh - 4) : r.bottom + 4) + 'px';
  menuEl = m;
  m.querySelector('button')?.focus();
  m.addEventListener('keydown', (e) => {
    const btns = $$('.menu-item', m);
    const i = btns.indexOf(document.activeElement);
    if (e.key === 'ArrowDown') { e.preventDefault(); btns[(i + 1) % btns.length].focus(); }
    if (e.key === 'ArrowUp') { e.preventDefault(); btns[(i - 1 + btns.length) % btns.length].focus(); }
    if (e.key === 'Escape') { closeMenu(); anchor.focus(); }
  });
}
document.addEventListener('pointerdown', (e) => { if (menuEl && !menuEl.contains(e.target) && !menuEl.anchor.contains(e.target)) closeMenu(); });
window.addEventListener('resize', closeMenu);
window.addEventListener('scroll', closeMenu, true);

function toast(msg, actionLabel, action) {
  const t = h('div', { class: 'toast', role: 'status' }, h('span', {}, msg),
    actionLabel ? h('button', { onclick: () => { t.remove(); action(); } }, actionLabel) : null);
  $('#toasts').append(t);
  setTimeout(() => t.remove(), actionLabel ? 7000 : 3500);
}

function confirmBox({ title, body, ok = '확인', danger = false }) {
  const d = $('#confirmDialog');
  $('#cTitle').textContent = title;
  $('#cBody').textContent = body;
  const okBtn = $('#cOk');
  okBtn.textContent = ok;
  okBtn.className = 'btn ' + (danger ? 'danger' : 'primary');
  confirmResolve?.(false);
  d.showModal();
  okBtn.focus();
  return new Promise((resolve) => { confirmResolve = resolve; });
}
let confirmResolve = null;
function settleConfirm(v) {
  const r = confirmResolve;
  confirmResolve = null;
  r?.(v);
}

/* ================================================================
 * 사이트 추가 / 편집
 * ================================================================ */
const SD = { id: null, cats: new Set(), manual: false, suggested: [], lastGuess: '' };

function openSiteDialog(site = null, folderId = null) {
  if (S.mode !== 'edit') return;
  closeNav();
  SD.id = site?.id || null;
  SD.cats = new Set(site?.categories || []);
  SD.manual = !!site;
  SD.lastGuess = '';
  $('#siteDlgTitle').textContent = site ? '사이트 편집' : '사이트 추가';
  $('#sUrl').value = site?.url || '';
  $('#sTitle').value = site?.title || '';
  $('#sDesc').value = site?.description || '';
  $('#sTags').value = (site?.tags || []).join(', ');
  $('#sMemo').value = site?.memo || '';
  $('#sThumb').value = site?.thumbnail || '';
  $('.more', $('#siteDialog')).open = !!site?.thumbnail;
  const defaultFolder = folderId || site?.folderId || (S.view.folder !== 'all' ? S.view.folder : UNSORTED);
  fillFolderSelect($('#sFolder'), defaultFolder);
  $('#sDelete').hidden = !site;
  $('#sDupe').dataset.sig = '';
  updateSiteForm();
  $('#siteDialog').showModal();
  (site ? $('#sTitle') : $('#sUrl')).focus();
}

function currentDraft() {
  const p = parseUrl($('#sUrl').value, splitList());
  return { p, title: $('#sTitle').value.trim(), description: $('#sDesc').value.trim() };
}

function updateSiteForm() {
  const { p, title, description } = currentDraft();
  // 이름 자동 채우기 (직접 고친 이름은 건드리지 않음)
  if (p) {
    const g = guessTitle(p.host);
    if (!title || title === SD.lastGuess) { $('#sTitle').value = g; SD.lastGuess = g; }
  }
  // 카테고리 추천
  SD.suggested = p ? classify({ url: p.href, siteKey: p.siteKey, title: $('#sTitle').value, description }) : [];
  if (!SD.manual) SD.cats = new Set(SD.suggested);
  renderCatPicker();
  renderDupeBox(p);
}

function renderCatPicker() {
  const box = $('#sCats');
  box.replaceChildren(...CATEGORIES.map((c) => h('button', {
    type: 'button',
    class: 'cat-toggle' + (SD.suggested.includes(c.id) ? ' suggested' : ''),
    style: `--h:${catHue(c.id)}`,
    'aria-pressed': String(SD.cats.has(c.id)),
    title: SD.suggested.includes(c.id) ? '자동 추천' : null,
    onclick: () => { SD.manual = true; SD.cats.has(c.id) ? SD.cats.delete(c.id) : SD.cats.add(c.id); renderCatPicker(); },
  }, c.label)));
}

function renderDupeBox(p) {
  const box = $('#sDupe');
  const save = $('#sSave');
  // 내용이 같으면 다시 그리지 않음 (다시 그리면 누르던 버튼이 사라짐)
  const sig = [$('#sUrl').value.trim(), p?.siteKey, SD.id, S.data.sites.length].join('|');
  if (box.dataset.sig === sig) return;
  box.dataset.sig = sig;
  box.className = 'dupe-box';
  box.replaceChildren();
  const raw = $('#sUrl').value.trim();
  save.disabled = false;
  if (!raw) return;
  if (!p) {
    box.classList.add('bad');
    box.append(h('span', {}, 'URL 형식을 확인해 주세요. 예) https://example.com'));
    save.disabled = true;
    return;
  }
  const dup = findDuplicate(p.siteKey, SD.id);
  if (dup) {
    box.classList.add('bad');
    box.append(
      h('span', {}, h('b', {}, '이미 저장된 사이트예요. '), `‘${dup.title}’이(가) `, h('b', {}, pathText(dup.folderId)), ' 폴더에 있어요.'),
      h('span', { class: 'hint', style: 'margin:0' }, '비교 기준 ', h('code', {}, p.siteKey)),
      h('div', { class: 'row' },
        h('button', { type: 'button', class: 'btn small primary', onclick: () => { $('#siteDialog').close(); goToSite(dup); } }, '그 위치로 이동'),
        p.href !== dup.url
          ? h('button', { type: 'button', class: 'btn small', onclick: () => appendToMemo(dup, p.href) }, '기존 카드 메모에 이 주소 추가')
          : null,
      ),
    );
    save.disabled = true;
    return;
  }
  if (p.shortener) {
    box.classList.add('warn');
    box.append(h('span', {}, h('b', {}, '단축 URL이에요. '), '원래 주소를 알 수 없어서 중복 검사가 정확하지 않아요. 가능하면 원래 주소를 넣어 주세요.'));
    return;
  }
  box.classList.add('ok');
  box.append(h('span', {}, '중복 없음 · 비교 기준 '), h('code', {}, p.siteKey));
}

function appendToMemo(site, url) {
  if (!site.memo.includes(url)) site.memo = [site.memo, url].filter(Boolean).join('\n');
  $('#siteDialog').close();
  commit();
  toast(`‘${site.title}’ 메모에 주소를 추가했어요`);
  goToSite(site);
}

function saveSiteDialog() {
  const { p } = currentDraft();
  if (!p) { $('#sUrl').focus(); return false; }
  if (findDuplicate(p.siteKey, SD.id)) { renderDupeBox(p); return false; }
  const title = $('#sTitle').value.trim() || guessTitle(p.host) || p.host;
  const thumb = $('#sThumb').value.trim();
  const rec = {
    url: p.href,
    siteKey: p.siteKey,
    title: title.slice(0, 80),
    description: $('#sDesc').value.trim(),
    folderId: $('#sFolder').value || UNSORTED,
    tags: [...new Set($('#sTags').value.split(',').map((t) => t.trim().replace(/^#/, '')).filter(Boolean))],
    categories: CATEGORIES.map((c) => c.id).filter((id) => SD.cats.has(id)),
    memo: $('#sMemo').value.trim(),
    thumbnail: isHttp(thumb) ? thumb : '',
  };
  if (SD.id) {
    Object.assign(S.data.sites.find((s) => s.id === SD.id), rec);
    commit();
    toast('저장했어요');
  } else {
    const s = { id: uid('s'), createdAt: now(), ...rec };
    S.data.sites.push(s);
    commit();
    const visible = S.view.q || S.view.folder === 'all' || S.view.folder === s.folderId;
    if (visible) toast(`‘${s.title}’을(를) 추가했어요`);
    else toast(`‘${s.title}’을(를) ${pathText(s.folderId)}에 추가했어요`, '보러 가기', () => goToSite(s));
  }
  return true;
}

function deleteSite(s) {
  snapshot();
  S.data.sites = S.data.sites.filter((x) => x.id !== s.id);
  commit();
  toast(`‘${s.title}’을(를) 삭제했어요`, '되돌리기', undo);
}

function siteMenu(anchor, s) {
  openMenu(anchor, [
    { label: '편집', action: () => openSiteDialog(s) },
    { label: '다른 폴더로 이동', action: () => openMoveDialog(s) },
    { label: '주소 복사', action: () => navigator.clipboard?.writeText(s.url).then(() => toast('주소를 복사했어요')) },
    '-',
    { label: '삭제', danger: true, action: () => deleteSite(s) },
  ]);
}

let moveTarget = null;
function openMoveDialog(s) {
  moveTarget = s;
  $('#moveTitle').textContent = `‘${s.title}’ 이동`;
  fillFolderSelect($('#mFolder'), s.folderId);
  $('#moveDialog').showModal();
}

/* ================================================================
 * 폴더 만들기 / 이름 바꾸기 / 삭제
 * ================================================================ */
const FD = { id: null };

function openFolderDialog({ folder = null, parentId = null } = {}) {
  if (S.mode !== 'edit') return;
  closeNav();
  FD.id = folder?.id || null;
  $('#folderDlgTitle').textContent = folder ? '폴더 편집' : parentId ? '하위 폴더 만들기' : '새 폴더';
  $('#fName').value = folder?.name || '';
  $('#fMsg').textContent = '';
  const hasKids = folder && childrenOf(folder.id).length > 0;
  fillFolderSelect($('#fParent'), folder ? folder.parentId ?? '' : parentId ?? '', { topOnly: true, exclude: folder?.id, includeTop: true });
  $('#fParent').disabled = !!hasKids;
  $('#fParent').title = hasKids ? '하위 폴더가 있는 폴더는 다른 폴더 안으로 옮길 수 없어요 (최대 2단계)' : '';
  $('#folderDialog').showModal();
  $('#fName').select();
}

function saveFolderDialog() {
  const name = $('#fName').value.trim();
  const parentId = $('#fParent').value || null;
  const msg = $('#fMsg');
  if (!name) { msg.textContent = '이름을 입력해 주세요.'; return false; }
  if (siblingNameTaken(name, parentId, FD.id)) { msg.textContent = '같은 위치에 같은 이름의 폴더가 있어요.'; return false; }
  if (FD.id) {
    const f = folderById(FD.id);
    if (f.parentId !== parentId) f.order = nextOrder(parentId);
    f.name = name;
    f.parentId = parentId;
    commit();
    toast('폴더를 저장했어요');
  } else {
    const f = { id: uid('f'), name, parentId, order: nextOrder(parentId) };
    S.data.folders.push(f);
    if (parentId) S.expanded.add(parentId);
    commit();
    go(f.id);
    toast(`‘${name}’ 폴더를 만들었어요`);
  }
  return true;
}

async function deleteFolder(f) {
  const sub = descendantIds(f.id);
  const ids = new Set([f.id, ...sub]);
  const n = S.data.sites.filter((s) => ids.has(s.folderId)).length;
  const parts = [];
  if (sub.length) parts.push(`하위 폴더 ${sub.length}개도 함께 삭제돼요.`);
  parts.push(n ? `안에 있던 사이트 ${n}개는 ‘미분류’로 옮겨져요.` : '폴더 안에 사이트는 없어요.');
  const ok = await confirmBox({ title: `‘${f.name}’ 폴더를 삭제할까요?`, body: parts.join(' '), ok: '삭제', danger: true });
  if (!ok) return;
  snapshot();
  for (const s of S.data.sites) if (ids.has(s.folderId)) s.folderId = UNSORTED;
  S.data.folders = S.data.folders.filter((x) => !ids.has(x.id));
  if (ids.has(S.view.folder)) S.view.folder = n ? UNSORTED : 'all';
  commit();
  toast(`‘${f.name}’ 폴더를 삭제했어요`, '되돌리기', undo);
}

function moveFolderOrder(f, dir) {
  const sibs = childrenOf(f.parentId).filter((x) => x.id !== UNSORTED);
  const i = sibs.findIndex((x) => x.id === f.id);
  const j = i + dir;
  if (j < 0 || j >= sibs.length) return;
  [sibs[i], sibs[j]] = [sibs[j], sibs[i]];
  sibs.forEach((x, k) => { x.order = k; });
  commit();
}

function folderMenu(anchor, f) {
  const sibs = childrenOf(f.parentId).filter((x) => x.id !== UNSORTED);
  const i = sibs.findIndex((x) => x.id === f.id);
  openMenu(anchor, [
    { label: '이 폴더에 사이트 추가', action: () => openSiteDialog(null, f.id) },
    depthOf(f.id) < MAX_DEPTH - 1 ? { label: '하위 폴더 만들기', action: () => openFolderDialog({ parentId: f.id }) } : null,
    { label: '이름 바꾸기 / 위치 변경', action: () => openFolderDialog({ folder: f }) },
    i > 0 ? { label: '위로', action: () => moveFolderOrder(f, -1) } : null,
    i < sibs.length - 1 ? { label: '아래로', action: () => moveFolderOrder(f, 1) } : null,
    '-',
    { label: '폴더 삭제', danger: true, action: () => deleteFolder(f) },
  ]);
}

/* ================================================================
 * 중복 검사 화면
 * ================================================================ */
function openDupeDialog() {
  const body = $('#dupeBody');
  const groups = findDupeGroups();
  body.replaceChildren();
  $('#dupeAll').hidden = !groups.length;
  if (!groups.length) {
    body.append(h('div', { class: 'dupe-summary', html: ICON.check }));
    body.firstChild.append(`중복 없음 · 사이트 ${S.data.sites.length}개를 모두 확인했어요`);
  } else {
    const total = groups.reduce((a, g) => a + g.sites.length - 1, 0);
    body.append(h('div', { class: 'dupe-summary bad', html: ICON.warn }));
    body.firstChild.append(`중복 ${groups.length}묶음 · 정리하면 ${total}개가 합쳐져요`);
    body.append(h('p', { class: 'hint', style: 'margin:0' }, '남길 카드를 고르세요. 나머지 카드의 태그, 카테고리, 메모, 주소는 남기는 카드에 합쳐져요. (기본: 가장 먼저 추가한 카드)'));
    groups.forEach((g, gi) => {
      const name = `dg${gi}`;
      body.append(h('div', { class: 'dupe-group', dataset: { key: g.key } },
        h('div', { class: 'dupe-group-head' }, h('code', {}, g.key),
          h('button', { type: 'button', class: 'btn small', onclick: () => resolveGroup(g, $(`input[name="${name}"]:checked`, body).value) }, '이 묶음 정리')),
        g.sites.map((s, si) => h('label', { class: 'dupe-item' },
          h('input', { type: 'radio', name, value: s.id, checked: si === 0 }),
          h('div', {},
            h('div', { class: 't' }, s.title),
            h('div', { class: 's' }, `${pathText(s.folderId)} · ${fmtDate(s.createdAt)} 추가`),
            h('div', { class: 's' }, s.url)))),
      ));
    });
  }
  if (!$('#dupeDialog').open) $('#dupeDialog').showModal();
}

function resolveGroup(g, keepId, { quiet = false } = {}) {
  const sites = g.sites.map((s) => S.data.sites.find((x) => x.id === s.id)).filter(Boolean);
  const keep = sites.find((s) => s.id === keepId) || sites[0];
  if (!quiet) snapshot();
  mergeInto(keep, sites.filter((s) => s !== keep));
  if (!quiet) {
    commit();
    toast(`‘${keep.title}’ 하나로 합쳤어요`, '되돌리기', undo);
    openDupeDialog();
  }
}

function resolveAllGroups() {
  snapshot();
  const body = $('#dupeBody');
  const groups = findDupeGroups();
  groups.forEach((g, gi) => resolveGroup(g, $(`input[name="dg${gi}"]:checked`, body)?.value, { quiet: true }));
  commit();
  $('#dupeDialog').close();
  toast(`중복 ${groups.length}묶음을 정리했어요`, '되돌리기', undo);
}

/* ================================================================
 * 내보내기 / 불러오기 / 북마크
 * ================================================================ */
function download(name, text, type) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = h('a', { href: url, download: name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function exportJson() {
  S.data.updatedAt = now();
  download('data.json', JSON.stringify(serialize(S.data), null, 2) + '\n', 'application/json');
  if (S.mode === 'edit') {
    S.local.base = S.data.updatedAt;
    S.local.dirty = false;
    S.local.changes = 0;
    S.conflict = false;
    saveLocal();
  }
  render();
  toast('data.json을 내려받았어요. 저장소의 data/data.json에 덮어쓰고 커밋하세요.');
}

let pendingImport = null;
async function readJsonFile(file) {
  let raw;
  try { raw = JSON.parse(await file.text()); } catch { toast('JSON 파일을 읽지 못했어요.'); return; }
  const incoming = normalize(raw);
  pendingImport = { kind: 'json', data: incoming };
  $('#iTitle').textContent = 'JSON 불러오기';
  $('#iSummary').textContent = `${file.name} · 사이트 ${incoming.sites.length}개, 폴더 ${incoming.folders.length - 1}개`;
  $('#iModeSet').hidden = false;
  $$('input[name="imode"]')[0].checked = true;
  $('#importDialog').showModal();
}

async function readBookmarkFile(file) {
  const items = parseBookmarks(await file.text());
  if (!items.length) { toast('북마크를 찾지 못했어요. 브라우저에서 ‘북마크 내보내기’로 만든 HTML 파일인지 확인해 주세요.'); return; }
  pendingImport = { kind: 'bookmarks', items };
  const folders = new Set(items.map((i) => i.path.slice(0, MAX_DEPTH).join('/')).filter(Boolean));
  $('#iTitle').textContent = '북마크 가져오기';
  $('#iSummary').textContent = `${file.name} · 링크 ${items.length}개, 폴더 ${folders.size}개. 지금 데이터에 합치고, 이미 있는 사이트는 건너뛰어요. 폴더는 2단계까지만 만들고, 더 깊은 폴더의 링크는 2단계 폴더로 모아요.`;
  $('#iModeSet').hidden = true;
  $('#importDialog').showModal();
}

function applyImport(mode) {
  const job = pendingImport;
  pendingImport = null;
  if (!job) return;
  snapshot();
  let added = 0;
  let skipped = 0;
  const addOne = ({ url, title, description = '', tags = [], categories = [], memo = '', thumbnail = '', createdAt }, folderId) => {
    const p = parseUrl(url, splitList());
    if (!p) { skipped++; return; }
    if (findDuplicate(p.siteKey)) { skipped++; return; }
    const t = (title || guessTitle(p.host) || p.host).slice(0, 80);
    S.data.sites.push({
      id: uid('s'), url: p.href, siteKey: p.siteKey, title: t, description, folderId, tags, memo, thumbnail,
      categories: categories.length ? categories : classify({ url: p.href, siteKey: p.siteKey, title: t, description }),
      createdAt: createdAt || now(),
    });
    added++;
  };

  if (job.kind === 'json' && mode === 'replace') {
    S.data = job.data;
    S.data.sites.forEach((s) => { s.siteKey = keyOf(s.url); });
    commit();
    toast(`전부 바꿨어요 · 사이트 ${S.data.sites.length}개`, '되돌리기', undo);
  } else if (job.kind === 'json') {
    const src = job.data;
    const srcPath = (id) => {
      const out = [];
      let f = src.folders.find((x) => x.id === id);
      while (f) { out.unshift(f.name); f = f.parentId ? src.folders.find((x) => x.id === f.parentId) : null; }
      return out;
    };
    for (const s of src.sites) addOne(s, s.folderId === UNSORTED ? UNSORTED : ensureFolderPath(srcPath(s.folderId)));
    // 사이트가 없는 폴더도 가져온다
    for (const f of src.folders) if (f.id !== UNSORTED) ensureFolderPath(srcPath(f.id));
    commit();
    toast(`${added}개 추가 · 중복 ${skipped}개 건너뜀`, '되돌리기', undo);
  } else {
    for (const it of job.items) addOne({ url: it.url, title: it.title }, ensureFolderPath(it.path));
    commit();
    toast(`${added}개 추가 · 중복이거나 잘못된 주소 ${skipped}개 건너뜀`, '되돌리기', undo);
  }
  // 불러온 뒤 전체 중복 검사
  if (findDupeGroups().length) openDupeDialog();
}

/* ================================================================
 * 설정
 * ================================================================ */
function openSettings() {
  const st = S.data.settings;
  $('#setTitle').value = st.title || '';
  $('#setIntro').value = st.intro || '';
  $('#setSplit').value = (st.splitSubdomains || []).join('\n');
  $('#setSplitBuiltin').textContent = '기본 포함: ' + BUILTIN_SPLIT.join(', ') + '. 예를 들어 fonts.google.com과 design.google.com은 다른 사이트로 봐요.';
  $('#settingsDialog').showModal();
}

function saveSettings() {
  const st = S.data.settings;
  st.title = $('#setTitle').value.trim() || 'Design Archive';
  st.intro = $('#setIntro').value.trim();
  st.splitSubdomains = [...new Set($('#setSplit').value.split(/\n|,/).map(normDomain).filter(Boolean))];
  S.data.sites.forEach((s) => { s.siteKey = keyOf(s.url); });
  commit();
  const groups = findDupeGroups();
  if (groups.length) {
    toast(`바뀐 규칙으로 보면 중복이 ${groups.length}묶음 있어요`);
    openDupeDialog();
  } else toast('설정을 저장했어요');
}

async function resetToPublished() {
  const ok = await confirmBox({ title: '게시본으로 되돌릴까요?', body: '이 브라우저에만 저장된 변경사항이 모두 사라져요. 먼저 data.json으로 내보내 두면 나중에 다시 불러올 수 있어요.', ok: '되돌리기', danger: true });
  if (!ok) return;
  $('#settingsDialog').close();
  S.data = normalize(clone(S.published));
  S.local = { dirty: false, changes: 0, base: S.published.updatedAt || null };
  S.conflict = false;
  saveLocal();
  render();
  toast('게시본을 불러왔어요');
}

/* ================================================================
 * 모드
 * ================================================================ */
function setMode(mode) {
  S.mode = mode === 'edit' && S.owner ? 'edit' : 'view';
  localStorage.setItem(LS_MODE, S.mode);
  S.local = readLocal() || S.local;
  if (S.mode === 'edit') {
    const pubAt = S.published.updatedAt || null;
    if (!S.local) {
      S.data = normalize(clone(S.published));
      S.local = { dirty: false, changes: 0, base: pubAt };
      saveLocal();
    } else if (!S.local.dirty && S.local.base !== pubAt) {
      // 다른 곳에서 커밋한 최신본을 받아옴
      S.data = normalize(clone(S.published));
      S.local = { dirty: false, changes: 0, base: pubAt };
      saveLocal();
    } else {
      S.data = normalize(S.local.data);
      S.conflict = !!(S.local.dirty && pubAt && S.local.base && pubAt > S.local.base);
    }
  } else {
    S.data = normalize(clone(S.published));
  }
  closeMenu();
  render();
}

/* ================================================================
 * 모바일 사이드바
 * ================================================================ */
function closeNav() {
  document.body.classList.remove('nav-open');
  $('#navToggle').setAttribute('aria-expanded', 'false');
}

/* ================================================================
 * 이벤트 연결
 * ================================================================ */
function wire() {
  // 대화상자: 닫기/취소 버튼이 엔터 키의 기본 버튼이 되지 않게
  for (const d of $$('dialog')) {
    for (const b of $$('button[value="cancel"]', d)) {
      b.type = 'button';
      b.addEventListener('click', () => d.close('cancel'));
    }
  }

  $('#siteForm').addEventListener('submit', (e) => {
    e.preventDefault();
    if (saveSiteDialog()) $('#siteDialog').close('save');
  });
  let t;
  $('#sUrl').addEventListener('input', () => { clearTimeout(t); t = setTimeout(updateSiteForm, 150); });
  $('#sTitle').addEventListener('input', () => { clearTimeout(t); t = setTimeout(updateSiteForm, 250); });
  $('#sDesc').addEventListener('input', () => { clearTimeout(t); t = setTimeout(updateSiteForm, 250); });
  $('#sDelete').addEventListener('click', () => {
    const s = S.data.sites.find((x) => x.id === SD.id);
    $('#siteDialog').close();
    if (s) deleteSite(s);
  });

  $('#folderForm').addEventListener('submit', (e) => {
    e.preventDefault();
    if (saveFolderDialog()) $('#folderDialog').close('save');
  });
  $('#fName').addEventListener('input', () => { $('#fMsg').textContent = ''; });

  // 확인 버튼은 submit 순간에 바로 처리한다 (close 이벤트는 늦게 올 수 있음)
  const onSubmit = (dialogSel, fn) => $(`${dialogSel} form`).addEventListener('submit', (e) => {
    e.preventDefault();
    $(dialogSel).close('ok');
    fn();
  });
  onSubmit('#confirmDialog', () => settleConfirm(true));
  $('#confirmDialog').addEventListener('close', () => { if (!$('#confirmDialog').open) settleConfirm(false); });
  $('#confirmDialog button[value="cancel"]').addEventListener('click', () => settleConfirm(false));
  onSubmit('#moveDialog', () => { if (moveTarget) moveSite(moveTarget, $('#mFolder').value); moveTarget = null; });
  onSubmit('#importDialog', () => applyImport($('input[name="imode"]:checked').value));
  onSubmit('#settingsDialog', saveSettings);
  $('#resetBtn').addEventListener('click', resetToPublished);
  $('#dupeAll').addEventListener('click', resolveAllGroups);

  $('#addBtn').addEventListener('click', () => openSiteDialog());
  $('#newFolderBtn').addEventListener('click', () => {
    const cur = S.view.folder !== 'all' ? folderById(S.view.folder) : null;
    openFolderDialog({ parentId: cur && cur.id !== UNSORTED && depthOf(cur.id) < MAX_DEPTH - 1 ? cur.id : null });
  });
  $('#modeBtn').addEventListener('click', () => setMode(S.mode === 'edit' ? 'view' : 'edit'));
  $('#moreBtn').addEventListener('click', (e) => openMenu(e.currentTarget, [
    { label: '전체 중복 검사', action: openDupeDialog },
    '-',
    { label: 'data.json 내보내기', hint: '게시용', action: exportJson },
    { label: 'JSON 불러오기', action: () => $('#fileJson').click() },
    { label: '북마크 가져오기', hint: 'HTML', action: () => $('#fileBookmarks').click() },
    '-',
    { label: '새 폴더', action: () => openFolderDialog() },
    { label: '설정', action: openSettings },
  ]));
  $('#fileJson').addEventListener('change', (e) => { const f = e.target.files[0]; e.target.value = ''; if (f) readJsonFile(f); });
  $('#fileBookmarks').addEventListener('change', (e) => { const f = e.target.files[0]; e.target.value = ''; if (f) readBookmarkFile(f); });

  // 검색
  let st;
  $('#q').addEventListener('input', (e) => {
    clearTimeout(st);
    st = setTimeout(() => { S.view.q = e.target.value; S.view.cat = null; render(); }, 120);
  });
  $('#q').addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { e.target.value = ''; S.view.q = ''; render(); e.target.blur(); }
  });
  $('#scopeChk').addEventListener('change', (e) => { S.view.scopeFolder = e.target.checked; render(); });
  $('#sortSel').addEventListener('change', (e) => { S.view.sort = e.target.value; render(); });

  document.addEventListener('keydown', (e) => {
    if (e.key === '/' && !e.target.closest('input, textarea, select, [contenteditable]') && !$('dialog[open]')) {
      e.preventDefault();
      $('#q').focus();
    }
  });

  $('#brand').addEventListener('click', (e) => { e.preventDefault(); go('all'); });
  $('#navToggle').addEventListener('click', () => {
    const open = document.body.classList.toggle('nav-open');
    $('#navToggle').setAttribute('aria-expanded', String(open));
  });
  $('#scrim').addEventListener('click', closeNav);

  // 다른 탭에서 편집하면 맞춰줌
  window.addEventListener('storage', (e) => {
    if (e.key === LS_DATA && S.mode === 'edit') {
      S.local = readLocal();
      if (S.local) { S.data = normalize(S.local.data); render(); }
    }
  });
}

/* ================================================================
 * 시작
 * ================================================================ */
async function init() {
  const params = new URLSearchParams(location.search);
  if (params.has('edit')) {
    if (params.get('edit') === 'off') { localStorage.removeItem(LS_OWNER); localStorage.setItem(LS_MODE, 'view'); } else localStorage.setItem(LS_OWNER, '1');
    params.delete('edit');
    history.replaceState(null, '', location.pathname + (params.size ? '?' + params : '') + location.hash);
  }
  const localHost = ['localhost', '127.0.0.1', '[::1]', ''].includes(location.hostname);
  S.owner = localHost || localStorage.getItem(LS_OWNER) === '1';

  let pub = null;
  try {
    const res = await fetch('data/data.json', { cache: 'no-store' });
    if (res.ok) pub = await res.json();
  } catch { /* 파일로 직접 열었을 때 */ }
  S.published = pub || emptyData();
  S.local = readLocal();

  wire();
  setMode(S.owner ? localStorage.getItem(LS_MODE) || (localHost ? 'edit' : 'view') : 'view');
  if (!pub && location.protocol === 'file:') {
    toast('파일로 직접 열면 data.json을 읽지 못해요. README의 ‘내 컴퓨터에서 보기’를 참고하세요.');
  }
}

init();
