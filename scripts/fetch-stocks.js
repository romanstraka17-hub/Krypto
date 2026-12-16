// Stahuje ceny akcií z Yahoo Finance (běží v GitHub Actions, prohlížeč to sám nesmí).
// Výsledek uloží do složky (výchozí _data): stocks.json se souhrnem všech akcií
// a s/<TICKER>.json se svíčkami pro grafy, signály a výhled.
// Složku pak workflow nahraje do větve „data“, odkud ji čte aplikace.
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const OUT = path.resolve(ROOT, process.argv[2] || '_data');
const HOSTS = (process.env.YAHOO_HOSTS || 'https://query1.finance.yahoo.com,https://query2.finance.yahoo.com').split(',');
const UA = 'Mozilla/5.0'; // s delší hlavičkou prohlížeče Yahoo odpovídá 429

// Řady svíček: klíč → rozsah a interval dotazu na Yahoo.
const SERIES = { d5: ['5d', '15m'], m1: ['1mo', '60m'], y1: ['1y', '1d'], w2: ['2y', '1wk'] };

const sleep = ms => new Promise(r => setTimeout(r, ms));
const readJson = (f, d) => { try { return JSON.parse(fs.readFileSync(path.join(ROOT, f), 'utf8')); } catch { return d; } };
const fileOf = s => s.replace(/[^A-Za-z0-9.-]/g, '_');

async function chart(sym, range, interval) {
  const q = `/v8/finance/chart/${encodeURIComponent(sym)}?range=${range}&interval=${interval}&includePrePost=false`;
  let last;
  for (let a = 0; a < 6; a++) {
    const host = HOSTS[a % HOSTS.length];
    try {
      const r = await fetch(host + q, { headers: { 'user-agent': UA, accept: 'application/json' } });
      if (r.status === 404) throw Object.assign(new Error('neznámý ticker'), { fatal: true });
      if (r.ok) {
        const j = await r.json(), res = j?.chart?.result?.[0];
        if (!res) throw Object.assign(new Error(j?.chart?.error?.description || 'prázdná odpověď'), { fatal: true });
        return res;
      }
      last = new Error(`HTTP ${r.status}`);
    } catch (e) { if (e.fatal) throw e; last = e; }
    await sleep(2000 * (a + 1));
  }
  throw last;
}

// Zaokrouhlení na rozumný počet číslic, ať jsou soubory malé.
const rnd = (v, dp) => v == null ? null : +v.toFixed(dp);

// Některé burzy kotují v setinách měny (Londýn v pencích GBp). Převedeme na celé jednotky.
const SUB = { GBp: ['GBP', 0.01], GBX: ['GBP', 0.01], ZAc: ['ZAR', 0.01], ILA: ['ILS', 0.01] };

function candles(res, dp, k = 1) {
  const t = res.timestamp || [], q = res.indicators?.quote?.[0] || {};
  const out = [];
  for (let i = 0; i < t.length; i++) {
    const o = q.open?.[i], h = q.high?.[i], l = q.low?.[i], c = q.close?.[i];
    if ([o, h, l, c].some(v => v == null || !isFinite(v))) continue;
    out.push([t[i], rnd(o * k, dp), rnd(h * k, dp), rnd(l * k, dp), rnd(c * k, dp), q.volume?.[i] ?? 0]);
  }
  return out;
}

const pctCh = (a, b) => a && b ? +((a / b - 1) * 100).toFixed(3) : null;

async function fetchStock(sym) {
  const res = {};
  for (const [k, [range, interval]] of Object.entries(SERIES)) {
    res[k] = await chart(sym, range, interval);
    await sleep(400);
  }
  const m = res.y1.meta, [cur, k] = SUB[m.currency] || [(m.currency || 'USD').toUpperCase(), 1];
  const dp = Math.max(2, Math.min(6, (m.priceHint ?? 2) + (k < 1 ? 3 : 1)));
  const S = Object.fromEntries(Object.keys(SERIES).map(n => [n, candles(res[n], dp, k)]));
  const sc = v => v == null ? null : v * k;
  const P = sc(m.regularMarketPrice) ?? S.d5.at(-1)?.[4];
  // Denní svíčky: poslední nahradíme aktuální cenou, ať sedí změna za den.
  const y = S.y1, lastDay = y.at(-1), tradeDay = m.regularMarketTime;
  const sameDay = lastDay && tradeDay && Math.abs(tradeDay - lastDay[0]) < 86400;
  const prev = sameDay ? y.at(-2)?.[4] : lastDay?.[4];
  const back = (arr, n) => arr.length > n ? arr[arr.length - 1 - n][4] : null;
  // 1 h = 4 patnáctiminutové svíčky zpět, týden = 5 obchodních dní zpět.
  const ch1h = pctCh(P, back(S.d5, 4));
  const ch7d = pctCh(P, sameDay ? back(y, 5) : back(y, 4));
  const day = S.d5.length ? S.d5.filter(x => x[0] >= S.d5.at(-1)[0] - 14 * 3600) : [];
  const h52 = Math.max(...y.map(x => x[2])), l52 = Math.min(...y.map(x => x[3]));
  const summary = {
    s: sym, n: m.longName || m.shortName || sym, cur,
    ex: m.fullExchangeName || m.exchangeName || '', type: m.instrumentType || '',
    p: rnd(P, dp), prev: rnd(prev, dp), c1h: ch1h, c24h: pctCh(P, prev), c7d: ch7d,
    hi: rnd(sc(m.regularMarketDayHigh) ?? (day.length ? Math.max(...day.map(x => x[2])) : null), dp),
    lo: rnd(sc(m.regularMarketDayLow) ?? (day.length ? Math.min(...day.map(x => x[3])) : null), dp),
    vol: m.regularMarketVolume ?? null,
    h52: rnd(Math.max(h52, sc(m.fiftyTwoWeekHigh) ?? 0), dp), l52: rnd(Math.min(l52, sc(m.fiftyTwoWeekLow) ?? Infinity), dp),
    t: tradeDay || null, tz: m.exchangeTimezoneName || '',
    sp: S.d5.filter((_, i, a) => (a.length - 1 - i) % 3 === 0).map(x => x[4])
  };
  return { summary, series: { s: sym, cur: summary.cur, dp, ...S } };
}

(async () => {
  const cfg = readJson('watchlist.json', {});
  const syms = [...new Set([...(cfg.stocks || []), ...(cfg.stockFavs || [])].map(s => String(s).trim().toUpperCase()).filter(Boolean))].slice(0, 150);
  if (!syms.length) { console.log('watchlist.json nemá žádné akcie (pole "stocks")'); return; }
  fs.mkdirSync(path.join(OUT, 's'), { recursive: true });

  const stocks = [], failed = [];
  for (const s of syms) {
    try {
      const { summary, series } = await fetchStock(s);
      fs.writeFileSync(path.join(OUT, 's', fileOf(s) + '.json'), JSON.stringify(series));
      stocks.push(summary);
      console.log(`${s}: ${summary.p} ${summary.cur} (${summary.c24h}% za den)`);
    } catch (e) { failed.push(s); console.error(`${s}: ${e.message}`); }
  }
  if (!stocks.length) throw new Error('Nepodařilo se stáhnout žádnou akcii');

  // Kurzy: kolik CZK stojí jednotka dané měny.
  const fx = { CZK: 1 };
  for (const c of new Set(['USD', 'EUR', ...stocks.map(x => x.cur)])) {
    if (fx[c]) continue;
    try { const r = await chart(`${c}CZK=X`, '5d', '1d'); fx[c] = r.meta.regularMarketPrice; }
    catch (e) {
      // Ne každá měna má přímý kurz ke koruně (např. HKD), pak se počítá přes USD.
      try { const r = await chart(`USD${c}=X`, '5d', '1d'); if (fx.USD && r.meta.regularMarketPrice) fx[c] = fx.USD / r.meta.regularMarketPrice; }
      catch (e2) { console.error(`kurz ${c}: ${e.message}; přes USD: ${e2.message}`); }
    }
    await sleep(400);
  }
  const ok = stocks.filter(x => fx[x.cur]);
  fs.writeFileSync(path.join(OUT, 'stocks.json'), JSON.stringify({ updated: new Date().toISOString(), fx, failed, stocks: ok }));
  console.log(`Hotovo: ${ok.length} akcií, kurzy ${JSON.stringify(fx)}${failed.length ? ', chybí ' + failed.join(', ') : ''}`);
})().catch(e => { console.error(e); process.exit(1); });
