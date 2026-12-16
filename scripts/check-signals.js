// Hlídač signálů: běží v GitHub Actions, počítá signály oblíbených mincí
// a při změně pošle upozornění přes ntfy. Stav ukládá do state.json.
const fs = require('fs');
const path = require('path');
const KS = require('../signals.js');

const ROOT = path.join(__dirname, '..');
const API = 'https://api.coingecko.com/api/v3';
const TOPIC = (process.env.NTFY_TOPIC || '').trim();
const NTFY = process.env.NTFY_SERVER || 'https://ntfy.sh';
const [owner, repo] = (process.env.GITHUB_REPOSITORY || '/').split('/');
const APP_URL = owner ? `https://${owner.toLowerCase()}.github.io/${repo}/` : '';
const TF = { 1: '1 den (30 min)', 7: '7 dní (4 h)', 30: '30 dní (4 h)', 90: '90 dní (4 dny)', 365: '1 rok (4 dny)' };
// Akcie: svíčky připravil scripts/fetch-stocks.js do složky STOCK_DATA (výchozí _data).
const STOCK_DATA = path.resolve(ROOT, process.env.STOCK_DATA || '_data');
const STF = { 5: ['d5', 0, '5 dní (15 min)'], 30: ['m1', 0, '1 měsíc (1 h)'], 90: ['y1', 63, '3 měsíce (1 den)'],
  365: ['y1', 0, '1 rok (1 den)'], 730: ['w2', 0, '2 roky (1 týden)'] };
const fileOf = s => String(s).replace(/[^A-Za-z0-9.-]/g, '_');

const sleep = ms => new Promise(r => setTimeout(r, ms));
const readJson = (f, d) => { try { return JSON.parse(fs.readFileSync(path.join(ROOT, f), 'utf8')); } catch { return d; } };

async function get(url) {
  for (let i = 0; i < 4; i++) {
    const r = await fetch(url, { headers: { accept: 'application/json' } });
    if (r.status === 429) { await sleep(30000); continue; }
    if (!r.ok) throw new Error(`HTTP ${r.status} ${url}`);
    return r.json();
  }
  throw new Error('CoinGecko: příliš mnoho požadavků');
}

async function notify(title, message, tags, priority = 4) {
  if (!TOPIC) { console.log(`[bez NTFY_TOPIC] ${title} | ${message}`); return; }
  const body = { topic: TOPIC, title, message, tags, priority };
  if (APP_URL) body.click = APP_URL;
  const r = await fetch(NTFY, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  if (!r.ok) console.error('ntfy chyba', r.status, await r.text());
}

const num = (v, cur) => new Intl.NumberFormat('cs-CZ', { style: 'currency', currency: cur.toUpperCase(),
  maximumFractionDigits: v >= 100 ? 0 : v >= 1 ? 2 : 6 }).format(v);

(async () => {
  if (!TOPIC) { console.log('Chybí tajný údaj NTFY_TOPIC – hlídač čeká, nic neukládám.'); return; }
  if (process.env.NTFY_TEST === 'true') {
    await notify('Test: Krypto sledovač', 'Upozornění fungují. Takhle vám přijde zpráva, když se signál oblíbené mince změní.', ['white_check_mark'], 4);
    console.log('Testovací upozornění odesláno.');
    return;
  }
  const cfg = readJson('watchlist.json', {});
  const cur = String(cfg.currency || 'czk').toLowerCase();
  const days = TF[cfg.days] ? cfg.days : 30;
  const coins = [...new Set((cfg.coins || []).map(String))].slice(0, 25);
  const state = readJson('state.json', {});
  const firstRun = Object.keys(state).length === 0;
  const stockFavs = [...new Set((cfg.stockFavs || []).map(s => String(s).toUpperCase()))].slice(0, 150);
  const sDays = STF[cfg.stockDays] ? cfg.stockDays : 90;
  if (!coins.length && !stockFavs.length) { console.log('watchlist.json nemá žádné mince ani akcie'); return; }

  const market = !coins.length ? [] : await get(`${API}/coins/markets?vs_currency=${cur}&ids=${coins.map(encodeURIComponent).join(',')}`);
  const info = Object.fromEntries(market.map(m => [m.id, m]));
  const changes = [];

  for (const id of coins) {
    try {
      const raw = await get(`${API}/coins/${encodeURIComponent(id)}/ohlc?vs_currency=${cur}&days=${days}`);
      const cs = (raw || []).map(([t, o, h, l, c]) => ({ t, o, h, l, c }));
      if (cs.length < 10) { console.log(`${id}: málo dat`); continue; }
      const A = KS.analyze(cs), now = A.verdict[0], key = `${id}|${cur}|${days}`;
      const prev = state[key]?.verdict;
      const top = A.why.slice().sort((a, b) => Math.abs(b[0]) - Math.abs(a[0]))[0];
      console.log(`${id}: ${prev || '–'} -> ${now} (skóre ${A.score.toFixed(1)})`);
      if (prev && prev !== now) changes.push({ id, prev, now, A, top });
      if (prev !== now) state[key] = { verdict: now, since: new Date().toISOString() };
    } catch (e) { console.error(`${id}: ${e.message}`); }
    await sleep(3000);
  }

  // Signály oblíbených akcií (měna nehraje roli, signál nezávisí na měřítku ceny).
  const sInfo = {};
  for (const sym of stockFavs) {
    try {
      const d = JSON.parse(fs.readFileSync(path.join(STOCK_DATA, 's', fileOf(sym) + '.json'), 'utf8'));
      const [k, n] = STF[sDays];
      let cs = (d[k] || []).map(([t, o, h, l, c]) => ({ t: t * 1000, o, h, l, c }));
      if (n) cs = cs.slice(-n);
      const last = d.d5?.at(-1) || d.y1?.at(-1);
      sInfo[sym] = { name: sym, price: last ? last[4] : null, cur: d.cur };
      if (cs.length < 10) { console.log(`${sym}: málo dat`); continue; }
      const A = KS.analyze(cs), now = A.verdict[0], key = `${sym}|stock|${sDays}`;
      const prev = state[key]?.verdict;
      const top = A.why.slice().sort((a, b) => Math.abs(b[0]) - Math.abs(a[0]))[0];
      console.log(`${sym}: ${prev || '–'} -> ${now} (skóre ${A.score.toFixed(1)})`);
      if (prev && prev !== now) changes.push({ id: sym, prev, now, A, top, stock: true });
      if (prev !== now) state[key] = { verdict: now, since: new Date().toISOString() };
    } catch (e) { console.error(`${sym}: ${e.code === 'ENOENT' ? 'chybí data akcie' : e.message}`); }
  }
  try {
    const sum = JSON.parse(fs.readFileSync(path.join(STOCK_DATA, 'stocks.json'), 'utf8'));
    for (const x of sum.stocks || []) if (sInfo[x.s]) Object.assign(sInfo[x.s], { name: x.n, price: x.p, cur: x.cur });
  } catch {}

  for (const { id, prev, now, A, top, stock } of changes) {
    const m = stock ? null : info[id], si = stock ? sInfo[id] : null, name = si?.name || m?.name || id;
    const price = m ? ` · cena ${num(m.current_price, cur)}` : si?.price ? ` · cena ${num(si.price, si.cur)}` : '';
    const sc = `${A.score >= 0 ? '+' : ''}${A.score.toFixed(1).replace('.', ',')}`;
    await notify(`${name}: ${prev} → ${now}`,
      `Skóre ${sc}${price}\n${top ? top[1] + ' · ' + top[2] : ''}\nSvíčky ${stock ? STF[sDays][2] : TF[days]}. Není to investiční doporučení.`,
      [now === 'KOUPIT' ? 'green_circle' : now === 'PRODAT' ? 'red_circle' : 'white_circle'], now === 'DRŽET' ? 3 : 4);
  }
  if (firstRun) await notify('Hlídání signálů spuštěno',
    `Sleduji: ${[...coins.map(id => info[id]?.name || id), ...stockFavs.map(s => sInfo[s]?.name || s)].join(', ')}. Ozvu se, když se signál změní.`, ['bell'], 3);

  fs.writeFileSync(path.join(ROOT, 'state.json'), JSON.stringify(state, null, 2) + '\n');
})().catch(e => { console.error(e); process.exit(1); });
