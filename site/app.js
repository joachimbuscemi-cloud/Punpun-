// punpun – personal TFT meta app. Preact + htm, no build step.
import { html, render, useState, useEffect, useMemo, useRef, createContext, useContext } from './vendor/preact-htm.js';

// ------------------------------------------------------------------ helpers
const ASSETS = 'https://assets.tftacademy.com';
const img = {
  champ: a => `${ASSETS}/champions/champion_icons/${a}.webp`,
  item: a => `${ASSETS}/items/${a}.webp`,
  aug: a => `${ASSETS}/augments/${a}.webp`,
  trait: a => `${ASSETS}/traits/${a}.webp`,
};
const TIERS = ['S', 'A', 'B', 'C', 'D', 'X'];
const TIER_LABEL = { X: 'Situational' };
const COST_LABEL = { 1: '1 cost', 2: '2 cost', 3: '3 cost', 4: '4 cost', 5: '5 cost', 7: 'Unlockable' };
const SRC_LABEL = { academy: 'TFT Academy', metatft: 'MetaTFT', tactics: 'tactics.tools', mobalytics: 'Mobalytics' };

const clean = s => String(s || '')
  .replace(/<br\s*\/?>/gi, '\n')
  .replace(/%i:scale(\w+)%/g, (_, k) => ({ AP: 'AP', AD: 'AD', Health: 'HP', Armor: 'Armor', MR: 'MR', AS: 'AS', Mana: 'Mana', Crit: 'Crit' }[k] || k))
  .replace(/<[^>]+>/g, '')
  .replace(/&nbsp;/g, ' ')
  .replace(/@[^@]+@/g, '?')
  .replace(/\(\s*\)/g, '')
  .trim();

function timeAgo(iso) {
  if (!iso) return '–';
  const s = (Date.now() - new Date(iso).getTime()) / 1000;
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  return `${Math.round(s / 86400)} d ago`;
}
const fmt = (x, d = 2) => (x == null ? '–' : Number(x).toFixed(d));
const fmtK = n => (n == null ? '–' : n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${(n / 1e3).toFixed(n >= 1e4 ? 0 : 1)}k` : String(n));
const stars = n => '★'.repeat(n || 1);
const store = {
  get: (k, d) => { try { return JSON.parse(localStorage.getItem('punpun.' + k)) ?? d; } catch { return d; } },
  set: (k, v) => localStorage.setItem('punpun.' + k, JSON.stringify(v)),
};

// ------------------------------------------------------------------ data
async function loadData() {
  const meta = await (await fetch(`data/meta.json?t=${Date.now()}`, { cache: 'no-store' })).json();
  const v = encodeURIComponent(meta.updatedAt);
  const get = f => fetch(`data/${f}.json?v=${v}`).then(r => r.json());
  const [st, comps, items, augments, champions, changelog] = await Promise.all(
    ['static', 'comps', 'items', 'augments', 'champions', 'changelog'].map(get));
  return { meta, st, comps, items, augments, champions, changelog };
}

const Ctx = createContext(null);
const useApp = () => useContext(Ctx);

// ------------------------------------------------------------------ router
function useRoute() {
  const parse = () => {
    const h = location.hash.replace(/^#\/?/, '');
    const [path, q] = h.split('?');
    const parts = path.split('/').filter(Boolean);
    return { parts, query: Object.fromEntries(new URLSearchParams(q || '')) };
  };
  const [r, setR] = useState(parse);
  useEffect(() => {
    const on = () => { setR(parse()); window.scrollTo(0, 0); };
    addEventListener('hashchange', on);
    return () => removeEventListener('hashchange', on);
  }, []);
  return r;
}
const go = p => { location.hash = p; };

// ------------------------------------------------------------------ traits
function computeTraits(units, st) {
  const counts = {};
  const seen = new Set();
  for (const u of units) {
    const ch = st.champions[u.a];
    if (!ch) continue;
    if (!seen.has(u.a)) {
      seen.add(u.a);
      if (ch.tc) for (const [t, n] of Object.entries(ch.tc)) counts[t] = (counts[t] || 0) + n;
      else for (const t of ch.t) counts[t] = (counts[t] || 0) + 1;
    }
    for (const it of u.i || []) {
      const tr = st.items[it]?.trait;
      if (tr && !(ch.t || []).includes(tr)) counts[tr] = (counts[tr] || 0) + 1;
    }
  }
  const out = [];
  for (const [api, count] of Object.entries(counts)) {
    const t = st.traits[api];
    if (!t) continue;
    let lvl = -1;
    (t.bp || []).forEach((b, i) => { if (count >= b) lvl = i; });
    const color = lvl >= 0 ? (t.colors?.[lvl] ?? 1) : 0;
    const next = (t.bp || []).find(b => b > count);
    out.push({ api, n: t.n, count, color, active: lvl >= 0, bp: t.bp, next, unique: t.type === 'unique' });
  }
  return out.sort((a, b) => b.active - a.active || b.color - a.color || b.count - a.count);
}

// ------------------------------------------------------------------ small components
function Img({ src, alt, cls = '', style = '' }) {
  const [bad, setBad] = useState(false);
  useEffect(() => setBad(false), [src]);
  if (bad) return html`<div class="fb ifb ${cls}" style=${style}>${(alt || '?').slice(0, 3)}</div>`;
  return html`<img class=${cls} style=${style} src=${src} alt=${alt} loading="lazy" onError=${() => setBad(true)} />`;
}

function Champ({ a, s, items = [], size = 42, name = false, onClick }) {
  const { data, open } = useApp();
  const ch = data.st.champions[a];
  const click = onClick || (() => open({ type: 'champ', id: a }));
  return html`<button class="ch cost${ch?.c ?? 1}" style="--sz:${size}px" onClick=${e => { e.preventDefault(); e.stopPropagation(); click(); }}>
    ${s > 1 && html`<div class="ch-stars ${s === 3 ? 's3' : ''}">${stars(s)}</div>`}
    <div class="ch-img"><${Img} src=${img.champ(a)} alt=${ch?.n || a} /></div>
    ${items.length > 0 && html`<div class="ch-items">${items.slice(0, 3).map(i => html`<${Img} src=${img.item(i)} alt=${data.st.items[i]?.n || i} />`)}</div>`}
    ${name && html`<div class="ch-name">${ch?.n || a}</div>`}
  </button>`;
}

function ItemIcon({ a, size = 34, onClick }) {
  const { data, open } = useApp();
  return html`<button onClick=${e => { e.stopPropagation(); (onClick || (() => open({ type: 'item', id: a })))(); }}>
    <${Img} cls="ico" style="--sz:${size}px" src=${img.item(a)} alt=${data.st.items[a]?.n || a} />
  </button>`;
}

const TierBadge = ({ t, sm }) => html`<div class="tier-badge tier-${t} ${sm ? 'sm' : ''}">${t}</div>`;

function Change({ c }) {
  if (!c) return null;
  if (c.new) return html`<span class="chg new">NEW</span>`;
  if (c.dir === 'up') return html`<span class="chg up">▲ ${c.from}</span>`;
  if (c.dir === 'down') return html`<span class="chg down">▼ ${c.from}</span>`;
  return null;
}

function TraitChips({ units, max = 99 }) {
  const { data, open } = useApp();
  const traits = computeTraits(units, data.st).filter(t => t.active || units.length > 2).slice(0, max);
  return html`<div class="trait-list">${traits.map(t => html`
    <button class="trait l${t.color} ${t.active ? 'on' : ''}" onClick=${() => open({ type: 'trait', id: t.api })}>
      <span class="tb"><${Img} src=${img.trait(t.api)} alt="" /></span>${t.count} ${t.n}
      ${!t.unique && t.bp?.some(b => b > 1) && html`<span class="tn">${t.bp.join('/')}</span>`}
    </button>`)}</div>`;
}

function Board({ units, sel, onHex, small }) {
  const { data } = useApp();
  const byHex = {};
  units.forEach((u, idx) => { if (u.h != null) byHex[u.h] = { ...u, idx }; });
  const rows = [0, 1, 2, 3];
  return html`<div class="board">
    ${rows.map(r => html`<div class="hrow ${r % 2 ? 'odd' : ''}">
      ${[0, 1, 2, 3, 4, 5, 6].map(c => {
        const h = r * 7 + c;
        const u = byHex[h];
        const ch = u && data.st.champions[u.a];
        return html`<div class="hex-wrap" onClick=${() => onHex && onHex(h, u)}>
          ${u && u.s > 1 && html`<div class="hex-stars">${stars(u.s)}</div>`}
          <div class="hex ${u ? 'filled cost' + (ch?.c ?? 1) : ''} ${sel === h ? 'sel' : ''} ${sel != null && sel !== h && !u ? 'target' : ''}">
            <div class="in">${u && html`<${Img} src=${img.champ(u.a)} alt=${ch?.n || u.a} />`}</div>
          </div>
          ${u && u.i?.length > 0 && html`<div class="hex-meta">${u.i.slice(0, 3).map(i => html`<${Img} src=${img.item(i)} alt="" />`)}</div>`}
        </div>`;
      })}
    </div>`)}
  </div>`;
}

function Spark({ trend }) {
  if (!trend || trend.length < 2) return html`<div class="note">Not enough days of data yet.</div>`;
  const W = 300, H = 54, p = 4;
  const avgs = trend.map(t => t.avg), picks = trend.map(t => t.pick);
  const scale = (arr, inv) => {
    const mn = Math.min(...arr), mx = Math.max(...arr), r = mx - mn || 1;
    return arr.map((v, i) => [p + (i * (W - 2 * p)) / (arr.length - 1), inv ? p + ((v - mn) / r) * (H - 2 * p) : H - p - ((v - mn) / r) * (H - 2 * p)]);
  };
  const line = pts => pts.map(q => q.join(',')).join(' ');
  return html`<div>
    <svg class="spark" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none">
      <polyline points=${line(scale(picks))} fill="none" stroke="#7c5cff" stroke-width="2" opacity="0.6" />
      <polyline points=${line(scale(avgs, true))} fill="none" stroke="#22d3ee" stroke-width="2.5" />
    </svg>
    <div class="row" style="justify-content:space-between">
      <span class="note"><span style="color:#22d3ee">━</span> avg place (higher = better) · <span style="color:#7c5cff">━</span> play rate</span>
      <span class="note">${trend[0].d.slice(5)} → ${trend[trend.length - 1].d.slice(5)}</span>
    </div>
  </div>`;
}

// ------------------------------------------------------------------ sheet (bottom drawer)
function Sheet({ sheet, close }) {
  const { data } = useApp();
  if (!sheet) return null;
  const { st } = data;
  let body = null;
  if (sheet.type === 'champ') {
    const ch = st.champions[sheet.id] || { n: sheet.id, t: [] };
    const s = data.champions.stats[sheet.id];
    const usedIn = data.comps.filter(c => c.final.some(u => u.a === sheet.id)).slice(0, 8);
    const items = s?.items?.length ? s.items : ch.rec || [];
    body = html`
      <div class="row"><${Champ} a=${sheet.id} size=${56} onClick=${() => {}} />
        <div><h3>${ch.n}</h3><div class="note">${COST_LABEL[ch.c] || ch.c + ' cost'} · ${ch.role || ''}</div></div></div>
      <div style="margin-top:10px"><${TraitChips} units=${[{ a: sheet.id, i: [] }]} /></div>
      ${s && html`<div class="kv">
        <div><b>${fmt(s.avg)}</b>avg place</div><div><b>${fmt(s.top4, 0)}%</b>top 4</div>
        <div><b>${fmt(s.win, 0)}%</b>win</div><div><b>${fmtK(s.count)}</b>games</div></div>`}
      ${ch.an && html`<p><b>${ch.an}</b>\n${clean(ch.ab)}</p>`}
      ${items.length > 0 && html`<div class="section"><h2>Best items <small>${s?.items?.length ? 'tactics.tools' : 'TFT Academy'}</small></h2>
        <div class="row wrap">${items.map(i => html`<div class="cell"><${ItemIcon} a=${i} /><div class="lbl">${st.items[i]?.n || i}</div></div>`)}</div></div>`}
      ${usedIn.length > 0 && html`<div class="section"><h2>Comps</h2>${usedIn.map(c => html`
        <button class="build" style="width:100%" onClick=${() => { close(); go('/comp/' + c.id); }}>
          <${TierBadge} t=${c.tier} sm /><span class="bn">${c.name}</span><span class="bs">›</span></button>`)}</div>`}`;
  } else if (sheet.type === 'item') {
    const it = st.items[sheet.id] || { n: sheet.id, comp: [] };
    const s = data.items.stats[sheet.id];
    body = html`
      <div class="row"><${Img} cls="ico" style="--sz:52px" src=${img.item(sheet.id)} alt=${it.n} />
        <div><h3>${it.n}</h3><div class="note">${data.items.labels[it.type] || it.type || ''}${it.unique ? ' · Unique' : ''}</div></div></div>
      ${it.comp?.length > 0 && html`<div class="row" style="margin-top:12px">${it.comp.map((c, i) => html`
        ${i > 0 && html`<span class="note">+</span>`}<div class="row"><${Img} cls="ico" style="--sz:30px" src=${img.item(c)} alt="" /><span class="note">${st.items[c]?.n || c}</span></div>`)}</div>`}
      ${it.desc && html`<p>${clean(it.desc)}</p>`}
      ${s && html`<div class="kv">
        <div><b>${fmt(s.avg)}</b>avg place</div><div><b>${fmt(s.top4, 0)}%</b>top 4</div>
        <div><b>${fmt(s.win, 0)}%</b>win</div><div><b>${fmtK(s.count)}</b>games</div></div>`}`;
  } else if (sheet.type === 'aug') {
    const a = st.augments[sheet.id] || { n: sheet.id };
    body = html`
      <div class="row"><${Img} cls="ico" style="--sz:52px" src=${img.aug(sheet.id)} alt=${a.n} />
        <div><h3>${a.n}</h3><div class="note">${['', 'Silver', 'Gold', 'Prismatic'][a.tier] || ''}${a.st?.length ? ' · ' + a.st.join(', ') : ''}</div></div></div>
      <p>${clean(a.desc) || 'No description.'}</p>`;
  } else if (sheet.type === 'trait') {
    const t = st.traits[sheet.id] || { n: sheet.id, fx: [] };
    const champs = Object.entries(st.champions).filter(([, c]) => c.t.includes(sheet.id) && c.c > 0).sort((x, y) => x[1].c - y[1].c);
    body = html`
      <div class="row"><span class="trait l3 on" style="padding:6px"><span class="tb" style="width:34px;height:34px"><${Img} src=${img.trait(sheet.id)} alt="" /></span></span>
        <div><h3>${t.n}</h3><div class="note">${t.type || ''}</div></div></div>
      <p>${clean(t.desc)}</p>
      ${t.fx?.length > 0 && html`<div class="section">${t.fx.map(f => html`<div class="tip"><span>${clean(f)}</span></div>`)}</div>`}
      <div class="row wrap">${champs.map(([a]) => html`<${Champ} a=${a} size=${40} name />`)}</div>`;
  }
  return html`<div class="scrim" onClick=${close}></div>
    <div class="sheet" role="dialog"><div class="grab"></div>${body}</div>`;
}

// ------------------------------------------------------------------ top bar & tabs
function Top({ title, back, right }) {
  const { data, reload, loading } = useApp();
  const m = data.meta;
  const fresh = Date.now() - new Date(m.updatedAt).getTime() < 3 * 3600e3;
  return html`<header class="top"><div class="top-row">
    ${back ? html`<button class="back" onClick=${() => (history.length > 1 ? history.back() : go('/'))}>‹</button>` : html`<span class="logo">punpun</span>`}
    ${title ? html`<div class="title">${title}</div>` : html`<div class="spacer"></div>`}
    ${right}
    <button class="pill ${fresh ? 'live' : 'warn'}" onClick=${() => go('/about')}>${loading ? 'updating…' : `${m.patch || 'Set ' + m.set} · ${timeAgo(m.updatedAt)}`}</button>
    <button class="icon-btn" onClick=${reload} aria-label="Refresh">↻</button>
  </div></header>`;
}

function Tabs({ cur }) {
  const t = [['', 'Comps', '🏆'], ['items', 'Items', '⚔️'], ['augments', 'Augments', '✨'], ['champions', 'Champions', '👤'], ['builder', 'Builder', '🧩']];
  return html`<nav class="tabs">${t.map(([p, l, i]) => html`
    <button class="tab ${cur === p ? 'on' : ''}" onClick=${() => go('/' + p)}><span class="ti">${i}</span>${l}</button>`)}</nav>`;
}

// ------------------------------------------------------------------ COMPS
function CompCard({ c }) {
  const { data } = useApp();
  const units = [...c.final].sort((a, b) => (data.st.champions[a.a]?.c ?? 9) - (data.st.champions[b.a]?.c ?? 9));
  const mt = c.sources.metatft, tt = c.sources.tactics;
  return html`<button class="comp" style="--tc:var(--${c.tier})" onClick=${() => go('/comp/' + c.id)}>
    <div class="comp-top">
      <${TierBadge} t=${c.tier} sm />
      <div class="comp-name">${c.name}</div>
      <${Change} c=${c.change} />
    </div>
    <div class="units">${units.map(u => html`<${Champ} a=${u.a} s=${u.s} items=${u.i} size=${33} />`)}</div>
    <div class="comp-sub">
      ${c.style && html`<span class="tag">${c.style}</span>`}
      ${c.sources.academy && html`<span class="tag src-academy">Academy ${c.sources.academy.tier}</span>`}
      ${mt && html`<span class="tag src-metatft">MetaTFT ${fmt(mt.avg)}</span>`}
      ${tt && html`<span class="tag src-tactics">tactics ${fmt(tt.avg)} · ${fmt(tt.top4, 0)}% top4</span>`}
    </div>
  </button>`;
}

function CompsView() {
  const { data } = useApp();
  const [q, setQ] = useState('');
  const [tier, setTier] = useState('all');
  const [src, setSrc] = useState(store.get('srcFilter', 'all'));
  useEffect(() => store.set('srcFilter', src), [src]);
  const list = useMemo(() => {
    const s = q.trim().toLowerCase();
    return data.comps.filter(c => {
      if (tier !== 'all' && c.tier !== tier) return false;
      if (src === 'academy' && !c.sources.academy) return false;
      if (src === 'stats' && c.sources.academy) return false;
      if (!s) return true;
      if (c.name.toLowerCase().includes(s) || (c.style || '').toLowerCase().includes(s)) return true;
      return c.final.some(u => (data.st.champions[u.a]?.n || '').toLowerCase().includes(s))
        || computeTraits(c.final, data.st).some(t => t.active && t.n.toLowerCase().includes(s));
    });
  }, [q, tier, src, data]);
  const groups = TIERS.map(t => [t, list.filter(c => c.tier === t)]).filter(([, l]) => l.length);
  const recent = data.changelog?.[0];
  return html`<${Top} />
    <main class="main">
      <input class="search" placeholder="Search comp, champion or trait…" value=${q} onInput=${e => setQ(e.target.value)} />
      <div class="chips">
        ${['all', 'S', 'A', 'B', 'C', 'X'].filter(t => t === 'all' || data.comps.some(c => c.tier === t)).map(t => html`
          <button class="chip ${tier === t ? 'on' : ''}" onClick=${() => setTier(t)}>${t === 'all' ? 'All tiers' : t === 'X' ? 'Situational' : t + ' tier'}</button>`)}
        <span style="width:6px;flex:none"></span>
        ${[['all', 'All sources'], ['academy', 'TFT Academy'], ['stats', 'Stats-only']].map(([k, l]) => html`
          <button class="chip ${src === k ? 'on' : ''}" onClick=${() => setSrc(k)}>${l}</button>`)}
      </div>
      ${recent && Date.now() - new Date(recent.at) < 24 * 3600e3 && html`
        <button class="section" style="width:100%;text-align:left" onClick=${() => go('/about')}>
          <h2>Meta changes <small>${timeAgo(recent.at)} ›</small></h2>
          <div class="note">${recent.changes.slice(0, 4).map(ch => `${ch.name}: ${ch.type === 'new' ? 'new (' + ch.tier + ')' : ch.type === 'removed' ? 'removed' : ch.from + ' → ' + ch.tier}`).join(' · ')}${recent.changes.length > 4 ? ` · +${recent.changes.length - 4}` : ''}</div>
        </button>`}
      ${groups.length === 0 && html`<div class="empty">No comp matches.</div>`}
      ${groups.map(([t, l]) => html`<section class="tier-block">
        <div class="tier-head"><${TierBadge} t=${t} /><b>${TIER_LABEL[t] || t + ' tier'}</b><span class="count">${l.length} comps</span></div>
        <div class="comp-list">${l.map(c => html`<${CompCard} c=${c} key=${c.id} />`)}</div>
      </section>`)}
    </main>`;
}

function CompView({ id }) {
  const { data, open } = useApp();
  const c = data.comps.find(x => x.id === id);
  if (!c) return html`<${Top} back title="Comp" /><main class="main"><div class="empty">This comp is no longer in the meta list.</div></main>`;
  const { st } = data;
  const mt = c.sources.metatft, tt = c.sources.tactics;
  const lastPick = mt?.trend?.length ? mt.trend[mt.trend.length - 1].pick : null;
  const carries = c.final.filter(u => u.i?.length);
  const earlyUnits = c.early.map((u, i) => ({ ...u, h: u.h ?? [3, 2, 4, 24, 23, 25, 22][i] }));
  return html`<${Top} back title=${c.name} />
    <main class="main">
      <section class="hero">
        <div class="row"><${TierBadge} t=${c.tier} /><h1 style="margin:0;flex:1">${c.name}</h1><${Change} c=${c.change} /></div>
        <div class="comp-sub">
          ${c.style && html`<span class="tag">${c.style}</span>`}
          ${c.difficulty && html`<span class="tag">${c.difficulty.toLowerCase()}</span>`}
          ${mt?.levelling && mt.levelling !== c.style && html`<span class="tag">${mt.levelling}</span>`}
          ${c.sources.academy && html`<span class="tag src-academy">TFT Academy: ${c.sources.academy.tier}</span>`}
          ${mt && html`<span class="tag src-metatft">MetaTFT: ${mt.tier}</span>`}
          ${tt && html`<span class="tag src-tactics">tactics.tools: ${tt.tier}</span>`}
        </div>
        ${(mt || tt) && html`<div class="stats">
          ${mt && html`<div class="stat"><b>${fmt(mt.avg)}</b><span>avg place</span></div>`}
          ${tt && html`<div class="stat"><b>${fmt(tt.top4, 0)}%</b><span>top 4</span></div>`}
          ${tt && html`<div class="stat"><b>${fmt(tt.win, 0)}%</b><span>win</span></div>`}
          ${lastPick != null && html`<div class="stat"><b>${fmt(lastPick, 1)}%</b><span>play rate</span></div>`}
          ${mt && html`<div class="stat"><b>${fmtK(mt.count)}</b><span>games</span></div>`}
        </div>`}
      </section>

      <section class="section">
        <h2>Final board <small>${c.positioned ? 'positioning by TFT Academy' : 'auto-placed (no positioning from source)'}</small></h2>
        <div class="board-label">Front row</div>
        <${Board} units=${c.final} onHex=${(h, u) => u && open({ type: 'champ', id: u.a })} />
        <div class="board-label" style="text-align:right">Back row</div>
        <div style="margin-top:10px"><${TraitChips} units=${c.final} /></div>
        <div class="btns" style="margin-top:12px"><button class="btn ghost" onClick=${() => go('/builder?from=' + encodeURIComponent(c.id))}>🧩 Open in builder</button></div>
      </section>

      ${carries.length > 0 && html`<section class="section"><h2>Items <small>${c.sources.academy ? 'TFT Academy' : 'stats'}</small></h2>
        ${carries.map(u => html`<div class="build">
          <${Champ} a=${u.a} s=${u.s} size=${40} />
          <span class="bn">${st.champions[u.a]?.n || u.a}</span>
          <div class="row">${u.i.map(i => html`<${ItemIcon} a=${i} size=${30} />`)}</div>
        </div>`)}</section>`}

      ${mt?.builds?.length > 0 && html`<section class="section"><h2>Best builds <small>MetaTFT</small></h2>
        ${mt.builds.map(b => html`<div class="build">
          <${Champ} a=${b.unit} size=${36} />
          <div class="row" style="flex:1">${b.items.map(i => html`<${ItemIcon} a=${i} size=${28} />`)}</div>
          <div class="bs"><b style="color:var(--text)">${fmt(b.avg)}</b><br />${fmtK(b.count)} games</div>
        </div>`)}</section>`}

      ${earlyUnits.length > 0 && html`<section class="section"><h2>Early board <small>stage 2–3</small></h2>
        <div class="units">${earlyUnits.map(u => html`<${Champ} a=${u.a} s=${u.s} items=${u.i} size=${44} name />`)}</div>
        <div style="margin-top:10px"><${TraitChips} units=${earlyUnits} /></div>
      </section>`}

      ${(c.levelUp.length > 0 || c.maxCap.length > 0) && html`<section class="section"><h2>Late game upgrades</h2>
        ${c.levelUp.length > 0 && html`<div class="note" style="margin-bottom:6px">Add when you level up</div>
          <div class="units" style="margin-bottom:10px">${c.levelUp.map(u => html`<div><${Champ} a=${u.a} s=${u.s} size=${40} name /><div class="note" style="text-align:center;font-size:10px">${u.r.join(', ')}</div></div>`)}</div>`}
        ${c.maxCap.length > 0 && html`<div class="note" style="margin-bottom:6px">Max cap: replace</div>
          ${c.maxCap.map(u => html`<div class="build">
            <div class="row">${u.r.map(p => html`<${Champ} a=${p} size=${34} />`)}</div><span class="note">→</span>
            <${Champ} a=${u.a} s=${u.s} size=${34} /><span class="bn">${st.champions[u.a]?.n || u.a}</span></div>`)}`}
      </section>`}

      ${c.carousel.length > 0 && html`<section class="section"><h2>Item priority <small>carousel / slam first</small></h2>
        <div class="row wrap">${c.carousel.map((i, n) => html`<div class="cell"><${ItemIcon} a=${i} /><div class="lbl">${n + 1}. ${st.items[i]?.n || i}</div></div>`)}</div></section>`}

      ${c.augments.length > 0 && html`<section class="section"><h2>Augments ${c.augTypes.length > 0 && html`<small>${c.augTypes.map(t => t.toLowerCase()).join(' · ')}</small>`}</h2>
        <div class="row wrap">${c.augments.map(a => html`<button class="aug-chip" onClick=${() => open({ type: 'aug', id: a })}>
          <${Img} cls="ico" style="--sz:26px" src=${img.aug(a)} alt="" />${st.augments[a]?.n || a.replace(/^DA_/, '')}</button>`)}</div>
        ${c.augTip && html`<p class="note" style="margin:10px 0 0">💡 ${c.augTip}</p>`}</section>`}

      ${c.tips.length > 0 && html`<section class="section"><h2>Game plan</h2>
        ${c.tips.map(t => html`<div class="tip"><span class="st">${t.stage}</span><span>${t.tip}</span></div>`)}</section>`}

      ${mt?.trend?.length > 0 && html`<section class="section"><h2>Trend <small>MetaTFT, per day</small></h2><${Spark} trend=${mt.trend} /></section>`}
    </main>`;
}

// ------------------------------------------------------------------ ITEMS
function ItemsView() {
  const { data, open } = useApp();
  const types = Object.keys(data.items.labels).filter(t => data.items.tiers[t]);
  const [type, setType] = useState(store.get('itemType', types[0]));
  useEffect(() => store.set('itemType', type), [type]);
  const tiers = data.items.tiers[type] || {};
  return html`<${Top} title="Items" />
    <main class="main">
      <div class="seg">${types.map(t => html`<button class=${t === type ? 'on' : ''} onClick=${() => setType(t)}>${data.items.labels[t]}</button>`)}</div>
      <div class="note" style="margin:0 2px 10px">Tiers: ${tiers._src === 'tactics' ? 'tactics.tools stats' : 'TFT Academy'} · numbers: avg place (tactics.tools)</div>
      ${TIERS.filter(t => tiers[t]?.length).map(t => html`<div class="tier-row"><${TierBadge} t=${t} />
        <div class="grid">${tiers[t].map(i => html`<button class="cell" onClick=${() => open({ type: 'item', id: i })}>
          <${Img} cls="ico" style="--sz:40px" src=${img.item(i)} alt=${data.st.items[i]?.n || i} />
          <div class="lbl">${data.st.items[i]?.n || i.replace(/^DA_/, '')}</div>
          ${data.items.stats[i] && html`<div class="sub">${fmt(data.items.stats[i].avg)}</div>`}
        </button>`)}</div></div>`)}
    </main>`;
}

// ------------------------------------------------------------------ AUGMENTS
function AugmentsView() {
  const { data, open } = useApp();
  const [tier, setTier] = useState(store.get('augTier', '2'));
  const [stage, setStage] = useState('All');
  const [q, setQ] = useState('');
  useEffect(() => store.set('augTier', tier), [tier]);
  const byStage = data.augments.tiers[tier] || {};
  const tiers = byStage[stage] || byStage.All || {};
  const s = q.trim().toLowerCase();
  const match = a => !s || (data.st.augments[a]?.n || a).toLowerCase().includes(s) || clean(data.st.augments[a]?.desc).toLowerCase().includes(s);
  return html`<${Top} title="Augments" />
    <main class="main">
      <div class="seg">${[['1', 'Silver'], ['2', 'Gold'], ['3', 'Prismatic']].map(([k, l]) => html`<button class=${k === tier ? 'on' : ''} onClick=${() => setTier(k)}>${l}</button>`)}</div>
      <div class="chips">${['All', '2-1', '3-2', '4-2'].filter(x => byStage[x]).map(x => html`<button class="chip ${x === stage ? 'on' : ''}" onClick=${() => setStage(x)}>${x === 'All' ? 'All stages' : 'Stage ' + x}</button>`)}</div>
      <input class="search" placeholder="Search augment…" value=${q} onInput=${e => setQ(e.target.value)} />
      <div class="note" style="margin:0 2px 10px">Tier list by TFT Academy</div>
      ${TIERS.filter(t => tiers[t]?.filter(match).length).map(t => html`<div class="tier-row"><${TierBadge} t=${t} />
        <div class="grid">${tiers[t].filter(match).map(a => html`<button class="cell" onClick=${() => open({ type: 'aug', id: a })}>
          <${Img} cls="ico" style="--sz:40px" src=${img.aug(a)} alt=${data.st.augments[a]?.n || a} />
          <div class="lbl">${data.st.augments[a]?.n || a.replace(/^DA_/, '')}</div></button>`)}</div></div>`)}
    </main>`;
}

// ------------------------------------------------------------------ CHAMPIONS
function ChampionsView() {
  const { data } = useApp();
  const costs = Object.keys(data.champions.tiers).sort((a, b) => a - b);
  const [cost, setCost] = useState(store.get('champCost', costs[0]));
  useEffect(() => store.set('champCost', cost), [cost]);
  const tiers = data.champions.tiers[cost] || {};
  return html`<${Top} title="Champions" />
    <main class="main">
      <div class="seg">${costs.map(k => html`<button class=${k === cost ? 'on' : ''} onClick=${() => setCost(k)}>${k === '7' ? '★' : k + '💰'}</button>`)}</div>
      <div class="note" style="margin:0 2px 10px">${COST_LABEL[cost] || cost + ' cost'} · ranked by avg place (tactics.tools)</div>
      ${TIERS.filter(t => tiers[t]?.length).map(t => html`<div class="tier-row"><${TierBadge} t=${t} />
        <div class="grid">${tiers[t].map(a => html`<div class="cell">
          <${Champ} a=${a} size=${46} />
          <div class="lbl">${data.st.champions[a]?.n || a}</div>
          <div class="sub">${fmt(data.champions.stats[a]?.avg)}</div></div>`)}</div></div>`)}
    </main>`;
}

// ------------------------------------------------------------------ BUILDER
const emptyBoard = () => ({ name: '', units: [] });
const FRONT = [3, 2, 4, 1, 5, 0, 6, 10, 9, 11, 8, 12, 7, 13];
const BACK = [24, 23, 25, 22, 26, 21, 27, 17, 16, 18, 15, 19, 14, 20];

function BuilderView({ query }) {
  const { data, toast } = useApp();
  const { st } = data;
  const [board, setBoard] = useState(() => store.get('draft', emptyBoard()));
  const [sel, setSel] = useState(null);
  const [picker, setPicker] = useState('champ'); // champ | item | saved
  const [cost, setCost] = useState('all');
  const [q, setQ] = useState('');
  const [saved, setSaved] = useState(() => store.get('boards', []));
  useEffect(() => store.set('draft', board), [board]);
  useEffect(() => store.set('boards', saved), [saved]);
  useEffect(() => {
    if (query.from) {
      const c = data.comps.find(x => x.id === query.from);
      if (c) { setBoard({ name: c.name, units: c.final.map(u => ({ a: u.a, s: u.s, i: [...(u.i || [])], h: u.h })) }); setSel(null); toast('Comp loaded in builder'); }
      history.replaceState(null, '', '#/builder');
    }
  }, [query.from]);

  const units = board.units;
  const selUnit = units.find(u => u.h === sel);
  const setUnits = fn => setBoard(b => ({ ...b, units: fn(b.units) }));

  const addChamp = a => {
    if (units.length >= 14) return toast('Board is full');
    const role = (st.champions[a]?.role || '').toLowerCase();
    const order = /(tank|fighter)/.test(role) ? FRONT : BACK;
    const taken = new Set(units.map(u => u.h));
    const h = sel != null && !taken.has(sel) ? sel : order.find(x => !taken.has(x)) ?? [...Array(28).keys()].find(x => !taken.has(x));
    setUnits(us => [...us, { a, s: 1, i: [], h }]);
    setSel(h);
  };
  const onHex = (h, u) => {
    if (sel == null) { setSel(h); return; }
    if (sel === h) { setSel(null); return; }
    const from = units.find(x => x.h === sel);
    if (from) { // move or swap
      setUnits(us => us.map(x => (x.h === sel ? { ...x, h } : x.h === h ? { ...x, h: sel } : x)));
      setSel(h);
    } else setSel(h);
  };
  const updateSel = patch => setUnits(us => us.map(x => (x.h === sel ? { ...x, ...patch } : x)));
  const addItem = i => {
    if (!selUnit) return toast('Select a champion on the board first');
    if (selUnit.i.length >= 3) return toast('3 items max');
    updateSel({ i: [...selUnit.i, i] });
  };

  const champList = useMemo(() => Object.entries(st.champions)
    .filter(([, c]) => c.c >= 1 && c.c !== 0 && (cost === 'all' || String(c.c) === cost))
    .filter(([a, c]) => !q || c.n.toLowerCase().includes(q.toLowerCase()) || c.t.some(t => (st.traits[t]?.n || '').toLowerCase().includes(q.toLowerCase())))
    .sort((x, y) => x[1].c - y[1].c || x[1].n.localeCompare(y[1].n)), [cost, q]);
  const itemList = useMemo(() => Object.entries(st.items)
    .filter(([, it]) => ['craftables', 'emblems', 'ornns', 'radiants', 'supports'].includes(it.type))
    .filter(([, it]) => !q || it.n.toLowerCase().includes(q.toLowerCase()))
    .sort((x, y) => ['craftables', 'emblems', 'ornns', 'supports', 'radiants'].indexOf(x[1].type) - ['craftables', 'emblems', 'ornns', 'supports', 'radiants'].indexOf(y[1].type)), [q]);

  const save = () => {
    const name = prompt('Name this board', board.name || 'My comp');
    if (!name) return;
    const entry = { ...board, name, at: new Date().toISOString() };
    setBoard(entry);
    setSaved(s => [entry, ...s.filter(x => x.name !== name)]);
    toast('Saved on this device');
  };

  return html`<${Top} title=${board.name || 'Board builder'} />
    <main class="main">
      <section class="section">
        <h2>${units.length} / 14 units <small>tap a hex to select · tap another to move</small></h2>
        <div class="board-label">Front row</div>
        <${Board} units=${units} sel=${sel} onHex=${onHex} />
        <div class="board-label" style="text-align:right">Back row</div>
        <div style="margin-top:10px">${units.length ? html`<${TraitChips} units=${units} />` : html`<div class="note">Pick champions below to start.</div>`}</div>
      </section>

      ${selUnit && html`<section class="section">
        <div class="row"><${Champ} a=${selUnit.a} s=${selUnit.s} items=${selUnit.i} size=${46} />
          <div style="flex:1"><b>${st.champions[selUnit.a]?.n}</b>
            <div class="row" style="margin-top:6px">${[1, 2, 3].map(n => html`<button class="chip ${selUnit.s === n ? 'on' : ''}" onClick=${() => updateSel({ s: n })}>${stars(n)}</button>`)}</div></div>
          <button class="btn danger" onClick=${() => { setUnits(us => us.filter(x => x.h !== sel)); setSel(null); }}>Remove</button>
        </div>
        ${selUnit.i.length > 0 && html`<div class="row" style="margin-top:10px">${selUnit.i.map((i, n) => html`
          <button class="aug-chip" onClick=${() => updateSel({ i: selUnit.i.filter((_, k) => k !== n) })}><${Img} cls="ico" style="--sz:22px" src=${img.item(i)} alt="" />✕</button>`)}</div>`}
      </section>`}

      <div class="btns" style="margin-bottom:12px">
        <button class="btn" onClick=${save}>💾 Save</button>
        <button class="btn ghost" onClick=${() => { if (confirm('Clear the board?')) { setBoard(emptyBoard()); setSel(null); } }}>Clear</button>
      </div>

      <div class="seg">${[['champ', 'Champions'], ['item', 'Items'], ['saved', `Saved (${saved.length})`]].map(([k, l]) => html`
        <button class=${picker === k ? 'on' : ''} onClick=${() => { setPicker(k); setQ(''); }}>${l}</button>`)}</div>

      ${picker !== 'saved' && html`<input class="search" placeholder=${picker === 'champ' ? 'Search champion or trait…' : 'Search item…'} value=${q} onInput=${e => setQ(e.target.value)} />`}
      ${picker === 'champ' && html`<div class="chips">${['all', '1', '2', '3', '4', '5', '7'].map(k => html`<button class="chip ${cost === k ? 'on' : ''}" onClick=${() => setCost(k)}>${k === 'all' ? 'All' : k === '7' ? 'Unlockable' : k + ' cost'}</button>`)}</div>
        <div class="picker">${champList.map(([a]) => html`<${Champ} a=${a} size=${46} name onClick=${() => addChamp(a)} />`)}</div>`}
      ${picker === 'item' && html`${!selUnit && html`<div class="note" style="margin-bottom:8px">Select a champion on the board, then tap items to give them.</div>`}
        <div class="picker">${itemList.map(([i, it]) => html`<button onClick=${() => addItem(i)}><${Img} cls="ico" style="--sz:40px" src=${img.item(i)} alt=${it.n} /><div class="ch-name" style="--sz:50px">${it.n}</div></button>`)}</div>`}
      ${picker === 'saved' && html`<section class="section">${saved.length === 0 ? html`<div class="note">No saved boards yet.</div>` : saved.map((b, n) => html`
        <div class="saved"><span class="sn">${b.name}</span><span class="note">${b.units.length} units</span>
          <button class="btn ghost" onClick=${() => { setBoard(b); setSel(null); toast('Loaded'); }}>Load</button>
          <button class="btn danger" onClick=${() => confirm('Delete ' + b.name + '?') && setSaved(s => s.filter((_, k) => k !== n))}>✕</button></div>`)}
        <div class="note" style="margin-top:8px">Boards are stored on this device only.</div></section>`}
    </main>`;
}

// ------------------------------------------------------------------ ABOUT / STATUS
function AboutView() {
  const { data } = useApp();
  const m = data.meta;
  return html`<${Top} back title="Data & updates" />
    <main class="main">
      <section class="section"><h2>Last update <small>${new Date(m.updatedAt).toLocaleString()}</small></h2>
        <div class="note">punpun reads the meta sites every 2 hours and rebuilds its tier lists. Patch ${m.patch || '?'} · Set ${m.set} · ${m.counts?.comps} comps.</div></section>
      <section class="section"><h2>Sources</h2><div class="status">
        ${Object.entries(m.sources || {}).map(([k, s]) => html`<div class="s">
          <span><b>${SRC_LABEL[k] || k}</b> ${k === 'academy' ? '· priority 1' : k === 'metatft' ? '· priority 2' : ''}</span>
          <span class=${s.ok ? 'ok' : 'ko'}>${s.ok ? `ok${s.comps ? ' · ' + s.comps + ' comps' : ''}${s.games ? ' · ' + fmtK(s.games) + ' games' : ''}` : s.at ? `down, using data from ${timeAgo(s.at)}` : 'unavailable (blocks bots)'}</span>
        </div>`)}</div></section>
      <section class="section changelog"><h2>Meta changes</h2>
        ${(data.changelog || []).length === 0 ? html`<div class="note">No tier change detected yet. Changes show up here after the next updates.</div>` :
          data.changelog.slice(0, 20).map(e => html`<div style="margin-bottom:8px"><div class="note">${new Date(e.at).toLocaleString()}</div>
            ${e.changes.map(ch => html`<div class="ce">${ch.type === 'up' ? '🟢' : ch.type === 'down' ? '🔴' : ch.type === 'new' ? '🆕' : '⚪'}
              <span style="flex:1">${ch.name}</span><span class="note">${ch.type === 'new' ? ch.tier : ch.type === 'removed' ? 'removed' : ch.from + ' → ' + ch.tier}</span></div>`)}</div>`)}
      </section>
      <section class="section"><h2>Install on iPhone</h2>
        <div class="note">Open this page in Safari → Share button → “Add to Home Screen”. punpun then opens full screen like an app.</div></section>
      <p class="note" style="padding:0 4px">punpun is a personal, non-commercial viewer. Data: TFT Academy, MetaTFT, tactics.tools. Images: TFT Academy. punpun isn’t endorsed by Riot Games and doesn’t reflect the views or opinions of Riot Games or anyone officially involved in producing or managing Riot Games properties. Riot Games and all associated properties are trademarks or registered trademarks of Riot Games, Inc.</p>
    </main>`;
}

// ------------------------------------------------------------------ app root
function App() {
  const [data, setData] = useState(null);
  const [err, setErr] = useState(null);
  const [loading, setLoading] = useState(false);
  const [sheet, setSheet] = useState(null);
  const [toastMsg, setToast] = useState(null);
  const route = useRoute();
  const lastLoad = useRef(0);

  const reload = async () => {
    setLoading(true);
    try { const d = await loadData(); setData(d); setErr(null); lastLoad.current = Date.now(); }
    catch (e) { setErr(String(e)); }
    setLoading(false);
  };
  useEffect(() => { reload(); }, []);
  // Coming back to the app: check for fresh data (at most every 5 minutes).
  useEffect(() => {
    const on = () => { if (document.visibilityState === 'visible' && Date.now() - lastLoad.current > 5 * 60e3) reload(); };
    document.addEventListener('visibilitychange', on);
    return () => document.removeEventListener('visibilitychange', on);
  }, []);
  useEffect(() => { setSheet(null); }, [route.parts.join('/')]);
  const toast = m => { setToast(m); clearTimeout(toast.t); toast.t = setTimeout(() => setToast(null), 1800); };

  if (!data) return html`<div class="boot">${err ? html`<div style="text-align:center;font-size:14px;color:#ff8f9a;padding:20px">Could not load data.<br />${err}<br /><br /><button class="btn" onClick=${reload}>Retry</button></div>` : 'punpun'}</div>`;

  const [p0, p1] = route.parts;
  let view, tab = p0 || '';
  if (p0 === 'comp') view = html`<${CompView} id=${decodeURIComponent(p1 || '')} />`, tab = '';
  else if (p0 === 'items') view = html`<${ItemsView} />`;
  else if (p0 === 'augments') view = html`<${AugmentsView} />`;
  else if (p0 === 'champions') view = html`<${ChampionsView} />`;
  else if (p0 === 'builder') view = html`<${BuilderView} query=${route.query} />`;
  else if (p0 === 'about') view = html`<${AboutView} />`;
  else view = html`<${CompsView} />`, tab = '';

  return html`<${Ctx.Provider} value=${{ data, reload, loading, open: setSheet, toast }}>
    <div class="app">${view}</div>
    <${Tabs} cur=${tab} />
    <${Sheet} sheet=${sheet} close=${() => setSheet(null)} />
    ${toastMsg && html`<div class="toast">${toastMsg}</div>`}
  <//>`;
}

render(html`<${App} />`, document.getElementById('app'));
