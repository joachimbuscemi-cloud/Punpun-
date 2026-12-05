// punpun data updater.
// Reads public TFT meta sources, merges them and writes JSON files into site/data/.
// Priority: TFT Academy > MetaTFT > tactics.tools. A source that fails keeps its previous data.
// Run: node scraper/update.mjs   (Node 18+; no dependencies)

import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = join(ROOT, 'site', 'data');
const UA = 'punpun-personal/1.0 (personal TFT meta viewer, refreshes every 2h)';
let SET = Number(process.env.TFT_SET || 19); // auto-detected from TFT Academy's patch below

const log = (...a) => console.log('[punpun]', ...a);

async function get(url, { json = true, tries = 3 } = {}) {
  let lastErr;
  for (let i = 0; i < tries; i++) {
    try {
      const r = await fetch(url, { headers: { 'User-Agent': UA, Accept: json ? 'application/json' : 'text/html' } });
      if (!r.ok) throw new Error(`HTTP ${r.status} for ${url}`);
      return json ? await r.json() : await r.text();
    } catch (e) {
      lastErr = e;
      await new Promise(res => setTimeout(res, 1500 * (i + 1)));
    }
  }
  throw lastErr;
}

async function readJSON(file, fallback) {
  try { return JSON.parse(await readFile(join(OUT, file), 'utf8')); } catch { return fallback; }
}
async function writeJSON(file, data) {
  await mkdir(OUT, { recursive: true });
  await writeFile(join(OUT, file), JSON.stringify(data));
}

const nextData = html => {
  const m = html.match(/<script id="__NEXT_DATA__" type="application\/json">([\s\S]*?)<\/script>/);
  if (!m) throw new Error('no __NEXT_DATA__ block');
  return JSON.parse(m[1]).props.pageProps;
};

const jaccard = (a, b) => {
  const A = new Set(a), B = new Set(b);
  let inter = 0;
  for (const x of A) if (B.has(x)) inter++;
  return inter / (A.size + B.size - inter || 1);
};
const round = (x, d = 2) => (x == null || Number.isNaN(x) ? null : Math.round(x * 10 ** d) / 10 ** d);
const isFlex = a => !a || a.startsWith('TFT_Flex');

// Tier from average placement (comps).
function tierFromAvg(avg) {
  if (avg == null) return 'C';
  if (avg <= 4.1) return 'S';
  if (avg <= 4.3) return 'A';
  if (avg <= 4.55) return 'B';
  return 'C';
}
// Comps found only by stats sites never rank above A: TFT Academy keeps priority for S.
const capTier = t => (t === 'S' ? 'A' : t);

// Tier by rank inside a group (quantiles): best 15% S, next 25% A, 30% B, 20% C, rest D.
function tierByRank(list, key = 'avg') {
  const sorted = [...list].sort((a, b) => a[key] - b[key]);
  const n = sorted.length;
  const out = {};
  sorted.forEach((x, i) => {
    const q = (i + 0.5) / n;
    out[x.id] = q <= 0.15 ? 'S' : q <= 0.4 ? 'A' : q <= 0.7 ? 'B' : q <= 0.9 ? 'C' : 'D';
  });
  return out;
}

// ---------------------------------------------------------------- TFT Academy
const TA_API = 'https://api.tftacademy.com/api/collections';
const taList = async (col, filter = `(set=${SET})`) => {
  const u = `${TA_API}/${col}/records?perPage=500&filter=${encodeURIComponent(filter)}`;
  const first = await get(u);
  let items = first.items;
  for (let p = 2; p <= (first.totalPages || 1); p++) items = items.concat((await get(`${u}&page=${p}`)).items);
  return items;
};

async function fetchAcademy() {
  const [comps, champs, items, traits, augs, itemTiers, augTiers, patch] = await Promise.all([
    get(`https://tftacademy.com/api/tierlist/comps?set=${SET}`),
    taList('better_champions'),
    taList('better_items'),
    taList('better_traits'),
    taList('better_augments'),
    taList('items_tierlist'),
    taList('augments_tierlist'),
    taList('patch', ''),
  ]);
  return { comps: comps.guides, champs, items, traits, augs, itemTiers, augTiers, patch: patch[0]?.patch };
}

// ---------------------------------------------------------------- MetaTFT
async function fetchMetaTFT() {
  const d = await get('https://api-hc.metatft.com/tft-comps-api/comps_data?queue=1100');
  const r = d.results;
  return { clusterId: r.data.cluster_id, set: r.data.tft_set, clusters: Object.values(r.data.cluster_details) };
}

// ---------------------------------------------------------------- tactics.tools
async function fetchTactics() {
  const [compsHtml, itemsHtml] = await Promise.all([
    get('https://tactics.tools/team-compositions', { json: false }),
    get('https://tactics.tools/items', { json: false }),
  ]);
  const comps = nextData(compsHtml).initialData;
  const stats = nextData(itemsHtml).statsData;
  return { comps, stats };
}

// ---------------------------------------------------------------- Mobalytics (often blocks bots)
async function fetchMobalytics() {
  const html = await get('https://mobalytics.gg/tft/team-comps', { json: false, tries: 1 });
  return { size: html.length };
}

async function safe(name, fn) {
  const t = Date.now();
  try {
    const data = await fn();
    log(`${name}: ok (${Date.now() - t} ms)`);
    return { ok: true, data };
  } catch (e) {
    log(`${name}: FAILED – ${e.message}`);
    return { ok: false, error: String(e.message || e).slice(0, 200) };
  }
}

// ---------------------------------------------------------------- build static data
function buildStatic(ta) {
  const traitById = {};
  const traits = {};
  for (const t of ta.traits) {
    traitById[t.id] = t.apiName;
    traits[t.apiName] = {
      n: t.name, type: t.type, bp: t.breakpoints || [], colors: t.colors || [],
      desc: t.description || '', fx: (t.effects || []).filter(Boolean),
    };
  }
  const champions = {};
  for (const c of ta.champs) {
    const tr = c.traitContributions ? Object.keys(c.traitContributions) : (c.traits || []).map(id => traitById[id]).filter(Boolean);
    champions[c.apiName] = {
      n: c.name, c: Number(c.cost) || 0, t: tr, tc: c.traitContributions || null,
      role: c.role || '', an: c.abilityName || '', ab: c.ability || '',
      st: c.stats || null, rec: c.recommendedItems || [],
    };
  }
  const items = {};
  for (const i of ta.items) {
    items[i.apiName] = { n: i.name, type: i.type, comp: i.composition || [], desc: i.description || '', unique: !!i.unique, trait: i.trait || '' };
  }
  const augments = {};
  for (const a of ta.augs) {
    augments[a.apiName] = { n: a.name, tier: a.tier, desc: a.description || '', st: a.stages || [] };
  }
  return { champions, traits, items, augments };
}

// Most recently updated record per key.
function latestBy(records, keyFn) {
  const m = new Map();
  for (const r of records) {
    const k = keyFn(r);
    const prev = m.get(k);
    const nonEmpty = Object.values(r.tier || {}).some(l => l.length);
    if (!nonEmpty) continue;
    if (!prev || r.updated > prev.updated) m.set(k, r);
  }
  return m;
}

// Auto placement for boards that come without positions (MetaTFT / tactics.tools comps).
function autoPlace(units, st) {
  const front = [], back = [];
  for (const u of units) {
    const role = (st.champions[u.a]?.role || '').toLowerCase();
    (/(tank|fighter)/.test(role) ? front : back).push(u);
  }
  const frontSlots = [3, 2, 4, 1, 5, 0, 6, 10, 11, 9, 12];
  const backSlots = [27, 21, 26, 22, 25, 23, 24, 20, 14, 19, 15];
  front.forEach((u, i) => (u.h = frontSlots[i] ?? 7 + i));
  back.forEach((u, i) => (u.h = backSlots[i] ?? 14 + i));
  return [...front, ...back];
}

function niceName(parts, st) {
  const words = [];
  for (const p of parts) {
    const api = typeof p === 'string' ? p : p.name;
    if (api.endsWith('_HeroAugment')) {
      const ch = api.replace('_HeroAugment', '');
      words.push(`${st.champions[ch]?.n || ch} (Hero)`);
    } else words.push(st.traits[api]?.n || st.champions[api]?.n || api.replace(/^DA_|19$/g, ''));
  }
  return words.join(' ');
}

function buildComps(ta, mt, tt, st) {
  const comps = [];
  // 1) TFT Academy guides (reference).
  if (ta) {
    for (const g of ta.comps) {
      if (!g.isPublic) continue;
      const unit = u => ({ a: u.apiName, s: u.stars || 1, i: u.items || [], h: u.boardIndex ?? null });
      comps.push({
        id: g.compSlug || g.id,
        name: g.title,
        tier: g.tier,
        tierSrc: 'academy',
        style: g.style || '',
        difficulty: g.difficulty || '',
        main: g.mainChampion?.apiName || null,
        final: (g.finalComp || []).filter(u => !isFlex(u.apiName)).map(unit),
        early: (g.earlyComp || []).filter(u => !isFlex(u.apiName)).map(unit),
        maxCap: (g.maxCap || []).map(u => ({ ...unit(u), r: (u.predecessors || []).filter(p => !isFlex(p)) })),
        levelUp: (g.levelUpUnits || []).map(u => ({ ...unit(u), r: (u.predecessors || []).map(p => p.replace('TFT_Flex_Lv', 'Lvl ')) })),
        carousel: (g.carousel || []).map(x => x.apiName),
        augments: (g.augments || []).filter(a => !a.disabled).map(a => a.apiName),
        augTypes: g.augmentTypes || [],
        augTip: g.augmentsTip || '',
        tips: (g.tips || []).map(t => ({ stage: t.stage, tip: t.tip })),
        sources: { academy: { tier: g.tier, updated: g.updated } },
        positioned: true,
      });
    }
  }
  // 2) MetaTFT clusters -> attach stats to the closest Academy comp, else add as a new comp.
  if (mt) {
    for (const c of mt.clusters) {
      const units = (c.units_string || '').split(',').map(s => s.trim()).filter(Boolean);
      const stats = {
        avg: round(c.overall?.avg, 3), count: c.overall?.count || 0, tier: tierFromAvg(c.overall?.avg),
        levelling: c.levelling || '',
        trend: (c.trends || []).map(t => ({ d: t.day.slice(0, 10), avg: round(t.avg, 3), pick: round(t.pick * 100, 2) })),
        builds: (c.builds || []).map(b => ({ unit: b.unit, items: b.buildName, avg: round(b.avg, 2), count: b.count })),
        topItems: (c.top_itemNames || []).map(x => x.itemNames),
      };
      let best = null, bestScore = 0;
      for (const comp of comps) {
        const s = jaccard(units, comp.final.map(u => u.a));
        if (s > bestScore) { bestScore = s; best = comp; }
      }
      if (best && bestScore >= 0.45) {
        const prev = best.sources.metatft;
        if (!prev || prev._score < bestScore) best.sources.metatft = { ...stats, _score: bestScore };
        continue;
      }
      if (stats.count < 1500) continue;
      const builds = Object.fromEntries(stats.builds.map(b => [b.unit, b.items]));
      const final = autoPlace(units.map(a => ({ a, s: 2, i: builds[a] || [], h: null })), st);
      const carry = [...stats.builds].sort((a, b) => b.count - a.count)[0]?.unit;
      comps.push({
        id: `mt-${c.Cluster}`,
        name: niceName(c.name || [], st) || 'MetaTFT comp',
        tier: capTier(stats.tier), tierSrc: 'metatft',
        style: c.levelling || '', difficulty: '',
        main: carry || units[0],
        final, early: [], maxCap: [], levelUp: [], carousel: [], augments: [], augTypes: [], augTip: '', tips: [],
        sources: { metatft: { ...stats, _score: 1 } },
        positioned: false,
      });
    }
  }
  // 3) tactics.tools groups.
  if (tt) {
    for (const g of tt.comps.groups || []) {
      const f = g.full;
      const units = f.comps?.[0]?.units || [];
      const stats = {
        avg: round(f.place, 3), count: f.count, top4: round((f.top4 / f.count) * 100, 1), win: round((f.win / f.count) * 100, 1),
        tier: tierFromAvg(f.place),
      };
      let best = null, bestScore = 0;
      for (const comp of comps) {
        const s = jaccard(units, comp.final.map(u => u.a));
        if (s > bestScore) { bestScore = s; best = comp; }
      }
      if (best && bestScore >= 0.45) { best.sources.tactics = stats; continue; }
      const itemsBy = {};
      for (const ui of f.unitItems || []) (itemsBy[ui.unitId] ||= []).length < 3 && itemsBy[ui.unitId].push(ui.itemId);
      const carries = (f.carryUnits || []).map(x => x[0]);
      const final = autoPlace(units.map(a => ({ a, s: 2, i: carries.slice(0, 3).includes(a) ? itemsBy[a] || [] : [], h: null })), st);
      comps.push({
        id: `tt-${(f.code || units.join('')).slice(0, 24)}`,
        name: carries.slice(0, 2).map(a => st.champions[a]?.n || a).join(' ') || 'tactics.tools comp',
        tier: capTier(stats.tier), tierSrc: 'tactics', style: '', difficulty: '',
        main: carries[0] || units[0],
        final, early: [], maxCap: [], levelUp: [], carousel: [], augments: [], augTypes: [], augTip: '', tips: [],
        sources: { tactics: stats }, positioned: false,
      });
    }
  }
  for (const c of comps) if (c.sources.metatft) delete c.sources.metatft._score;
  const order = { S: 0, A: 1, B: 2, C: 3, X: 4 };
  comps.sort((a, b) => (order[a.tier] ?? 9) - (order[b.tier] ?? 9)
    || (a.tierSrc === 'academy' ? 0 : 1) - (b.tierSrc === 'academy' ? 0 : 1)
    || (a.sources.metatft?.avg ?? 9) - (b.sources.metatft?.avg ?? 9));
  return comps;
}

function buildItems(ta, tt, st) {
  const byType = { craftables: 'Craftables', ornns: 'Artifacts', radiants: 'Radiants', emblems: 'Emblems', supports: 'Support' };
  const tiers = {};
  if (ta) {
    for (const [type, rec] of latestBy(ta.itemTiers, r => r.type)) {
      if (byType[type]) tiers[type] = rec.tier;
    }
  }
  const stats = {};
  if (tt) for (const i of tt.stats.items || []) stats[i.itemId] = { avg: i.place, top4: i.top4, win: i.won, count: i.count };
  // Fill missing types from stats.
  for (const type of Object.keys(byType)) {
    const have = tiers[type] && Object.values(tiers[type]).some(l => l.length);
    if (have) continue;
    const list = Object.entries(st.items).filter(([api, it]) => it.type === type && stats[api]?.count > 200).map(([id]) => ({ id, avg: stats[id].avg }));
    if (!list.length) continue;
    const t = tierByRank(list);
    tiers[type] = { S: [], A: [], B: [], C: [], D: [] };
    for (const x of list.sort((a, b) => a.avg - b.avg)) tiers[type][t[x.id]].push(x.id);
    tiers[type]._src = 'tactics';
  }
  return { labels: byType, tiers, stats };
}

function buildAugments(ta) {
  const tiers = {};
  if (ta) for (const [k, rec] of latestBy(ta.augTiers, r => `${r.augmenttier}|${r.stage}`)) {
    const [t, stage] = k.split('|');
    (tiers[t] ||= {})[stage] = rec.tier;
  }
  return { tiers };
}

function buildChampions(tt, st) {
  const stats = {};
  if (tt) for (const [api, s] of Object.entries(tt.stats.units || {})) {
    stats[api] = { avg: s.place, top4: s.top4, win: s.won, count: s.count, items: s.topItems || [], star3: s.starCount ? { count: s.starCount, avg: s.starPlace } : null };
  }
  const byCost = {};
  for (const [api, ch] of Object.entries(st.champions)) {
    if (!stats[api] || stats[api].count < 300) continue;
    (byCost[ch.c] ||= []).push({ id: api, avg: stats[api].avg });
  }
  const tiers = {};
  for (const [cost, list] of Object.entries(byCost)) {
    const t = tierByRank(list);
    tiers[cost] = { S: [], A: [], B: [], C: [], D: [] };
    for (const x of list.sort((a, b) => a.avg - b.avg)) tiers[cost][t[x.id]].push(x.id);
  }
  return { tiers, stats };
}

// ---------------------------------------------------------------- main
async function main() {
  const prevMeta = await readJSON('meta.json', { sources: {} });
  if (!process.env.TFT_SET) {
    try {
      const p = (await get(`${TA_API}/patch/records`)).items?.[0]?.patch; // e.g. "19.1b"
      const n = parseInt(p, 10);
      if (n >= 10 && n < 100) SET = n;
    } catch { if (prevMeta.set) SET = prevMeta.set; }
  }
  log(`set ${SET}`);
  const prevComps = await readJSON('comps.json', []);

  const [taR, mtR, ttR, mobR] = await Promise.all([
    safe('TFT Academy', fetchAcademy),
    safe('MetaTFT', fetchMetaTFT),
    safe('tactics.tools', fetchTactics),
    safe('Mobalytics', fetchMobalytics),
  ]);

  if (!taR.ok && !mtR.ok && !ttR.ok) {
    log('All sources failed, keeping previous data.');
    await writeJSON('meta.json', { ...prevMeta, lastAttempt: new Date().toISOString(), lastError: 'all sources failed' });
    return;
  }

  // Static data needs TFT Academy; fall back to the previous file.
  let st = taR.ok ? buildStatic(taR.data) : await readJSON('static.json', null);
  if (!st) throw new Error('No static data available (TFT Academy down on first run).');

  const ta = taR.ok ? taR.data : null, mt = mtR.ok ? mtR.data : null, tt = ttR.ok ? ttR.data : null;
  let comps = buildComps(ta, mt, tt, st);

  // If TFT Academy failed, keep its previous comps so the reference tier list does not vanish.
  if (!ta && prevComps.length) {
    const prevAcademy = prevComps.filter(c => c.tierSrc === 'academy');
    const ids = new Set(comps.map(c => c.id));
    comps = [...prevAcademy.filter(c => !ids.has(c.id)), ...comps];
  }

  // Changes since last update (shown as ↑ ↓ NEW in the app).
  const prevById = Object.fromEntries(prevComps.map(c => [c.id, c]));
  const rank = { S: 0, A: 1, B: 2, C: 3, X: 4 };
  const changes = [];
  for (const c of comps) {
    const p = prevById[c.id];
    if (!p) { c.change = prevComps.length ? { new: true } : null; if (prevComps.length) changes.push({ id: c.id, name: c.name, type: 'new', tier: c.tier }); continue; }
    if (p.tier !== c.tier) {
      c.change = { from: p.tier, dir: (rank[c.tier] ?? 9) < (rank[p.tier] ?? 9) ? 'up' : 'down' };
      changes.push({ id: c.id, name: c.name, type: c.change.dir, from: p.tier, tier: c.tier });
    } else if (p.change && Date.now() - new Date(prevMeta.updatedAt || 0) < 22 * 3600e3) {
      c.change = p.change; // keep the badge for ~a day
      c.changeAt = p.changeAt;
    }
    if (c.change && !c.changeAt) c.changeAt = new Date().toISOString();
  }
  for (const id of Object.keys(prevById)) if (!comps.find(c => c.id === id)) changes.push({ id, name: prevById[id].name, type: 'removed', from: prevById[id].tier });

  const items = buildItems(ta, tt, st);
  const augments = buildAugments(ta);
  const champions = buildChampions(tt, st);
  if (!ta) { // keep previous Academy tier lists
    const pi = await readJSON('items.json', null); if (pi) items.tiers = { ...pi.tiers, ...items.tiers };
    const pa = await readJSON('augments.json', null); if (pa) augments.tiers = pa.tiers;
  }

  const now = new Date().toISOString();
  const srcMeta = (r, extra = {}) => r.ok ? { ok: true, at: now, ...extra } : { ...(prevMeta.sources?.[extra.key] || {}), ok: false, error: r.error, failedAt: now };
  const changed = changes.length > 0;
  const prevLog = await readJSON('changelog.json', []);
  const changelog = changed ? [{ at: now, changes }, ...prevLog].slice(0, 60) : prevLog;

  const meta = {
    updatedAt: now,
    lastChangeAt: changed ? now : prevMeta.lastChangeAt || now,
    set: SET,
    patch: ta?.patch || prevMeta.patch || null,
    counts: { comps: comps.length },
    sources: {
      academy: srcMeta(taR, { key: 'academy', comps: ta?.comps.filter(c => c.isPublic).length }),
      metatft: srcMeta(mtR, { key: 'metatft', comps: mt?.clusters.length, games: mt?.clusters.reduce((s, c) => s + (c.overall?.count || 0), 0) }),
      tactics: srcMeta(ttR, { key: 'tactics', games: tt?.stats.totalEntries }),
      mobalytics: srcMeta(mobR, { key: 'mobalytics' }),
    },
  };
  for (const s of Object.values(meta.sources)) delete s.key;

  await writeJSON('static.json', st);
  await writeJSON('comps.json', comps);
  await writeJSON('items.json', items);
  await writeJSON('augments.json', augments);
  await writeJSON('champions.json', champions);
  await writeJSON('changelog.json', changelog);
  await writeJSON('meta.json', meta);
  log(`done: ${comps.length} comps (${comps.filter(c => c.tierSrc === 'academy').length} Academy), ${changes.length} change(s).`);
}

main().catch(e => { console.error(e); process.exit(1); });
