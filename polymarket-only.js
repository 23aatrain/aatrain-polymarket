/* AAtrain Sports, Polymarket edition (Dec 7 2026, Aidan: "Can you do one for polymarket?", after the Fanatics and bet365 copies).
   Loaded first on every page (built by tools/build_book.py from book.json). It changes what the page's own code receives, so the
   pages stay copies of prop-card (re-synced every 3 hours by .github/workflows/sync.yml):
   - Data files (.json / .csv) load live from the main site (/prop-card/).
   - Your bet sheets: only rows whose book is Polymarket are kept.
   - Game lines: Action Network's sportsbook odds are replaced by Polymarket's (public gamma API, no sign-in) for NFL, college
     football, college basketball, NBA and NHL: moneyline, spreads, totals and team totals, full game and first half. A side's
     price is its ask (the other side's price is 1 minus the best bid) plus Polymarket's taker fee from the market's own fee
     schedule, turned into American odds. So every "best line", edge and model gap is worked out at Polymarket's price.
   - Sportsbook player-prop odds are removed; Novig and Kalshi are removed.
   - NFL pre-game board: each prop is priced at Polymarket's player-prop markets only (with fee), at -150 or better and within 5%
     of the expert's line, model win chance from the board's p_lines; props Polymarket doesn't offer are dropped. */
(function () {
  'use strict';
  var NAME = 'Polymarket';
  var BASE = location.pathname.replace(/[^/]*$/, '');
  var MAIN = '/prop-card/';
  var realFetch = window.fetch.bind(window);
  var jsonRes = function (obj) { return new Response(JSON.stringify(obj), { status: 200, headers: { 'content-type': 'application/json' } }); };

  // ---------- CSV: Polymarket bets only ----------
  function csvParse(t) {
    var rows = [], r = [], f = '', q = false;
    for (var i = 0; i < t.length; i++) {
      var c = t[i];
      if (q) { if (c === '"') { if (t[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += c; }
      else if (c === '"') q = true;
      else if (c === ',') { r.push(f); f = ''; }
      else if (c === '\n' || c === '\r') { if (c === '\r' && t[i + 1] === '\n') i++; r.push(f); rows.push(r); r = []; f = ''; }
      else f += c;
    }
    if (f !== '' || r.length) { r.push(f); rows.push(r); }
    return rows;
  }
  var csvCell = function (v) { v = String(v == null ? '' : v); return /[",\n\r]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; };
  var BOOKS_RE = /^\s*(novig|fanduel|betmgm|caesars|fanatics|kalshi|draftkings|thescore|bet\s*365|betrivers|hard rock|polymarket)\b/i;
  var isBook = function (s) { return /polymarket/i.test(String(s || '')); };
  function bookRowsOnly(text) {
    var rows = csvParse(text); if (!rows.length) return text;
    var hi = -1, bi = -1;
    for (var k = 0; k < Math.min(rows.length, 5) && bi < 0; k++) {
      rows[k].forEach(function (h, j) { if (bi < 0 && /^\s*(book|sportsbook)\s*$/i.test(h)) { bi = j; hi = k; } });
    }
    var notes = false;
    if (bi < 0) {
      rows[0].forEach(function (h, j) { if (bi < 0 && /^\s*notes?\s*$/i.test(h)) { bi = j; hi = 0; notes = true; } });
      if (bi < 0 || !rows.slice(1).some(function (r) { return BOOKS_RE.test(r[bi] || ''); })) return text;
    }
    var ok = function (r) { return notes ? /^\s*polymarket\b/i.test(r[bi] || '') : isBook(r[bi]); };
    var head = rows[hi], data = rows.slice(hi + 1), kept = data.filter(ok);
    if (data.length && !ok(data[0]) && head.some(function (h) { return /^\s*(updated|rec_w)\s*$/i.test(h); })) {
      var stub = data[0].map(function (v, j) { return /^\s*(player|bet|fight|matchup|game|team|side|line|stat|odds|book|sportsbook|expert|stake|result|key)\s*$/i.test(head[j]) ? '' : v; });
      kept.unshift(stub);
    }
    return rows.slice(0, hi + 1).concat(kept).map(function (r) { return r.map(csvCell).join(','); }).join('\n') + '\n';
  }

  // ---------- Polymarket (public gamma API) ----------
  var GAMMA = 'https://gamma-api.polymarket.com/events';
  var PM_TAG = { nfl: 'nfl', ncaaf: 'cfb', ncaab: 'ncaa-basketball', nba: 'nba', nhl: 'nhl' };
  var pmCache = {};
  function pmEvents(lg) {
    var c = pmCache[lg]; if (c && Date.now() - c.at < 120e3) return c.p;
    var mn = new Date(Date.now() - 12 * 3600e3).toISOString(), mx = new Date(Date.now() + 9 * 864e5).toISOString(), out = [];
    var page = function (off) {
      return realFetch(GAMMA + '?tag_slug=' + PM_TAG[lg] + '&closed=false&limit=100&offset=' + off + '&end_date_min=' + mn + '&end_date_max=' + mx)
        .then(function (r) { return r.ok ? r.json() : []; }).then(function (j) { out = out.concat(j || []); return (j || []).length === 100 && off < 900 ? page(off + 100) : out; });
    };
    var p = page(0).catch(function () { return out; });
    pmCache[lg] = { at: Date.now(), p: p }; return p;
  }
  var norm = function (s) { return String(s || '').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/&/g, ' and ').replace(/[.'’`]/g, '').replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim(); };
  var ABBR = { jac: 'jax', lar: 'la', wsh: 'was', lvr: 'lv' };
  var ab = function (s) { s = norm(s).replace(/ /g, ''); return ABBR[s] || s; };
  // how well a Polymarket name (team name, alias, outcome label) fits an Action Network team (0 = not at all)
  function fit(anT, pmName, pmAbbr, pro) {
    if (pro && pmAbbr && ab(anT.abbr) === ab(pmAbbr)) return 100;
    var n = norm(pmName); if (!n) return 0;
    var names = [anT.full_name, anT.display_name, anT.location, anT.short_name, anT.nickname].filter(Boolean).map(norm), best = 0;
    names.forEach(function (x) {
      if (x === n) best = Math.max(best, 90);
      else if (n.indexOf(x + ' ') === 0 || x.indexOf(n + ' ') === 0 || (pro && (n.slice(-x.length - 1) === ' ' + x || x.slice(-n.length - 1) === ' ' + n))) best = Math.max(best, 10 + Math.min(x.length, n.length));
    });
    return best;
  }
  function pmGame(list, g, lg) {
    var pro = /^(nfl|nba|nhl)$/.test(lg), t0 = Date.parse(g.start_time);
    var home = (g.teams || []).find(function (t) { return t.id === g.home_team_id; }), away = (g.teams || []).find(function (t) { return t.id === g.away_team_id; });
    if (!home || !away) return null;
    var best = null, bs = 0;
    list.forEach(function (e) {
      if (!e.teams || e.teams.length !== 2 || / - /.test(e.title || '')) return;
      if (Math.abs(Date.parse(e.startTime || e.startDate) - t0) > 6 * 3600e3) return;
      var a = 0, b = 0;
      e.teams.forEach(function (t) { a = Math.max(a, Math.max(fit(away, t.name, t.abbreviation, pro), fit(away, t.alias, null, pro))); b = Math.max(b, Math.max(fit(home, t.name, t.abbreviation, pro), fit(home, t.alias, null, pro))); });
      var sc = a && b ? a + b : 0; if (sc > bs) { best = e; bs = sc; }
    });
    return best;
  }
  var am = function (p) { return Math.round(p >= 0.5 ? -100 * p / (1 - p) : 100 * (1 - p) / p); };
  // price to buy outcome i (0 or 1) including Polymarket's taker fee; null when there is no usable ask
  function askOf(m, i) {
    var a = i === 0 ? parseFloat(m.bestAsk) : (m.bestBid != null && m.bestBid !== '' ? 1 - parseFloat(m.bestBid) : NaN);
    if (!(a >= 0.03 && a <= 0.97) || m.closed || m.acceptingOrders === false) return null;
    var fs = m.feesEnabled && m.feeSchedule ? m.feeSchedule : null;
    if (fs && fs.rate) a += a * fs.rate * Math.pow(a * (1 - a), fs.exponent == null ? 1 : fs.exponent);
    return Math.min(a, 0.99);
  }
  function outs(m) { try { return JSON.parse(m.outcomes || '[]'); } catch (e) { return []; } }
  // One game's Polymarket prices in Action Network's shape: {event:{spread,total,moneyline,core_bet_type_6_team_score}, firsthalf:{...}}
  function toAN(e, g, lg, live) {
    var pro = /^(nfl|nba|nhl)$/.test(lg);
    var home = g.teams.find(function (t) { return t.id === g.home_team_id; }), away = g.teams.find(function (t) { return t.id === g.away_team_id; });
    var teamOf = function (label) { var h = fit(home, label, null, pro), a = fit(away, label, null, pro); return h > a ? home : a > h ? away : null; };
    var per = {};
    [['event', ''], ['firsthalf', 'first_half_']].forEach(function (pp) {
      var sp = [], tot = [], ml = [], tt = [];
      (e.markets || []).forEach(function (m) {
        var ty = m.sportsMarketType || '', o = outs(m), ln = m.line == null ? null : parseFloat(m.line);
        if (o.length !== 2) return;
        var px = [askOf(m, 0), askOf(m, 1)];
        var add = function (arr, i, extra) { if (px[i] == null) return; arr.push(Object.assign({ odds: am(px[i]), is_live: live, book_id: 0 }, extra)); };
        if (ty === pp[1] + 'moneyline') {
          o.forEach(function (lab, i) { var t = teamOf(lab); if (t) add(ml, i, { team_id: t.id, side: t === home ? 'home' : 'away' }); });
        } else if (ty === pp[1] + 'spreads' && ln != null) {
          var t0 = teamOf((/:\s*(.*?)\s*\(/.exec(m.question || '') || [])[1] || o[0]); if (!t0) return;
          o.forEach(function (lab, i) { var t = teamOf(lab) || (i ? (t0 === home ? away : home) : t0); add(sp, i, { team_id: t.id, side: t === home ? 'home' : 'away', value: t === t0 ? ln : -ln }); });
        } else if (ty === pp[1] + 'totals' && ln != null) {
          o.forEach(function (lab, i) { var s = /^over/i.test(lab) ? 'over' : /^under/i.test(lab) ? 'under' : null; if (s) add(tot, i, { side: s, value: ln }); });
        } else if (ty === pp[1] + 'team_totals' && ln != null) {
          var tm = teamOf((/^(.*?)\s+team total/i.exec(m.question || '') || [])[1] || (/^(.*?)\s+o\/u/i.exec(m.groupItemTitle || '') || [])[1] || ''); if (!tm) return;
          o.forEach(function (lab, i) { var s = /^over/i.test(lab) ? 'over' : /^under/i.test(lab) ? 'under' : null; if (s) add(tt, i, { team_id: tm.id, side: s, value: ln }); });
        }
      });
      // main line first (the pair priced closest to even), then the alternates
      var mainFirst = function (arr, key) {
        var by = {}; arr.forEach(function (x) { var k = key(x); (by[k] = by[k] || []).push(x); });
        var pr = function (x) { return x.odds < 0 ? -x.odds / (100 - x.odds) : 100 / (x.odds + 100); };
        var score = function (k) { var xs = by[k]; return xs.length >= 2 ? Math.abs(pr(xs[0]) - 0.5) + Math.abs(pr(xs[1]) - 0.5) : 9; };
        return Object.keys(by).sort(function (a, b) { return score(a) - score(b); }).reduce(function (out, k) { return out.concat(by[k]); }, []);
      };
      sp = mainFirst(sp, function (x) { return x.side === 'home' ? x.value : -x.value; });
      tot = mainFirst(tot, function (x) { return x.value; });
      tt = mainFirst(tt, function (x) { return x.team_id + '|' + x.value; });
      if (sp.length || tot.length || ml.length || tt.length) per[pp[0]] = { spread: sp, total: tot, moneyline: ml, core_bet_type_6_team_score: tt };
    });
    return per;
  }
  function pmScoreboard(lg, ids, j) {
    var games = (j && j.games) || []; if (!games.length || !PM_TAG[lg]) { games.forEach(function (g) { g.markets = {}; delete g.odds; }); return Promise.resolve(j); }
    return pmEvents(lg).then(function (list) {
      games.forEach(function (g) {
        g.markets = {}; delete g.odds;
        if (!g.teams || /^(complete|closed|cancelled|postponed)$/.test(g.status || g.real_status || '')) return;
        var e = pmGame(list, g, lg); if (!e) return;
        var live = /^(inprogress|in_progress|halftime)$/.test(g.status || g.real_status || '');
        ids.forEach(function (b) { g.markets[b] = toAN(e, g, lg, live); });
      });
      return j;
    });
  }

  // ---------- NFL pre-game board: Polymarket prop prices only ----------
  var be = function (o) { return o > 0 ? 100 / (o + 100) : -o / (-o + 100); };
  var pnorm = function (s) { return norm(s).replace(/\b(jr|sr|ii|iii|iv|v)\b/g, '').replace(/\s+/g, ' ').trim(); };
  var PM_STAT = { passing_yards: 'passing yards', rushing_yards: 'rushing yards', receiving_yards: 'receiving yards', receptions: 'receptions' };
  var BACKTESTED = { 'rushing yards|Under': 1, 'receiving yards|Under': 1, 'pass completions|Under': 1, 'tackles + assists|Under': 1, 'rush attempts|Under': 1 };
  var ORDER = ['bet', 'profitable', 'no edge', 'model disagrees', 'negative', 'no model', 'no price'];
  var LIMIT = -150, WIN = 50, PCT = 0.05;
  function pregamePM(d) {
    return pmEvents('nfl').then(function (list) {
      (d.games || []).forEach(function (g) {
        var t0 = Date.parse(g.start), want = [ab(g.away), ab(g.home)].sort().join('|');
        var games = list.filter(function (e) {
          return e.teams && e.teams.length === 2 && Math.abs(Date.parse(e.startTime || e.startDate) - t0) < 6 * 3600e3 &&
            e.teams.map(function (t) { return ab(t.abbreviation); }).sort().join('|') === want;
        });
        var slugs = games.map(function (e) { return e.slug + '-'; });   // the props live in a sibling event: <game slug>-player-props
        var evs = games.concat(list.filter(function (e) { return slugs.some(function (s) { return String(e.slug || '').indexOf(s) === 0; }); }));
        var offers = {};   // 'player|stat|side' -> [{line, odds}]
        evs.forEach(function (e) {
          (e.markets || []).forEach(function (m) {
            var st = PM_STAT[m.sportsMarketType]; if (!st || m.line == null) return;
            var who = pnorm((/^(.*?):/.exec(m.question || '') || [])[1]); if (!who) return;
            outs(m).forEach(function (lab, i) {
              var s = /^(over|yes)$/i.test(lab) ? 'Over' : /^(under|no)$/i.test(lab) ? 'Under' : null, a = askOf(m, i); if (!s || a == null) return;
              var k = who + '|' + st + '|' + s; (offers[k] = offers[k] || []).push({ line: parseFloat(m.line), odds: am(a) });
            });
          });
        });
        g.props = (g.props || []).map(function (p) {
          var el = +p.expert_line, under = p.side === 'Under';
          var pl = {}; (p.p_lines || []).forEach(function (x) { pl[x[0]] = x[1]; });
          ['novig', 'kalshi', 'book'].forEach(function (v) { var o = (p.venues || {})[v]; if (o && o.p != null && pl[o.line] == null) pl[o.line] = o.p; });
          var L = (offers[pnorm(p.player) + '|' + p.stat + '|' + p.side] || []).filter(function (o) { return o.odds >= LIMIT && Math.abs(o.line - el) <= PCT * Math.abs(el) + 1e-9; }).map(function (o) {
            var pp = pl[o.line]; return { book: NAME, line: o.line, odds: o.odds, p: pp == null ? null : pp, edge: pp == null ? null : +(pp - be(o.odds)).toFixed(3),
              stake: +(o.odds < 0 ? WIN * -o.odds / 100 : WIN * 100 / o.odds).toFixed(2) };
          });
          if (!L.length) return null;
          var rated = L.filter(function (o) { return o.edge != null; });
          var top = rated.length ? rated.sort(function (a, b) { return (b.edge - a.edge) || (b.odds - a.odds); })[0]
                                 : L.sort(function (a, b) { return ((under ? b.line - a.line : a.line - b.line)) || (b.odds - a.odds); })[0];
          p.best = top; p.venues = { book: top, novig: null, kalshi: null }; p.price_ok = true;
          var bt = BACKTESTED[p.stat + '|' + p.side];
          if (top.edge == null) p.status = 'no model';
          else if (top.edge > 0) p.status = !bt ? 'no edge' : p.status === 'bet' ? 'bet' : 'profitable';
          else if (p.status !== 'model disagrees') p.status = 'negative';
          return p;
        }).filter(Boolean).sort(function (a, b) { return (ORDER.indexOf(a.status) - ORDER.indexOf(b.status)) || (((b.best || {}).edge || -9) - ((a.best || {}).edge || -9)); });
        g.other_props = [];   // analysts' TD / milestone picks: Polymarket prices for those aren't read, so left off
      });
      d.venues_note = 'Polymarket edition: every prop is priced at Polymarket only (its ask plus taker fee, at -150 or better, within 5% of the expert\'s line). Polymarket lists yardage props in wide steps, so many props have no line close enough and are left off.';
      return d;
    }).catch(function () { return d; });
  }

  // ---------- the fetch wrapper ----------
  window.fetch = function (input, init) {
    var raw = typeof input === 'string' ? input : (input && input.url) || String(input);
    var u; try { u = new URL(raw, location.href); } catch (e) { return realFetch(input, init); }
    var h = u.hostname, path = u.pathname;
    if (u.origin === location.origin && path.indexOf(BASE) === 0 && /\.(json|csv)$/i.test(path) && BASE !== MAIN) {
      u.pathname = MAIN + path.slice(BASE.length);
      if (/\/nfl-data\/pregame\.json$/i.test(u.pathname)) return realFetch(u.toString(), init).then(function (r) { return r.ok ? r.json().then(pregamePM).then(jsonRes) : r; });
      if (/\.csv$/i.test(u.pathname)) return realFetch(u.toString(), init).then(function (r) { return r.ok ? r.text().then(function (t) { return new Response(bookRowsOnly(t), { status: 200, headers: { 'content-type': 'text/csv' } }); }) : r; });
      return realFetch(u.toString(), init);
    }
    // no Kalshi or Novig
    if (h === 'raw.githubusercontent.com' && /kalshi/i.test(path)) return Promise.resolve(jsonRes({ updated: null, games: [], props: [], markets: [] }));
    if (/(^|\.)novig\.us$/.test(h)) return Promise.resolve(jsonRes(/league-list/.test(path) ? { events: [] } : /state$/.test(path) ? { outcomes: { available: [] } } : { markets: [], competitors: {}, events: [] }));
    if (h === 'docs.google.com' && /\/spreadsheets\//.test(path)) return realFetch(input, init).then(function (r) { return r.ok ? r.text().then(function (t) { return new Response(bookRowsOnly(t), { status: 200, headers: { 'content-type': 'text/csv' } }); }) : r; });
    if (h === 'api.actionnetwork.com' && u.searchParams.get('bookIds')) {
      if (/\/scoreboard\/[a-z]+\/markets$/.test(path)) return Promise.resolve(jsonRes({ markets: {}, players: [] }));   // sportsbook player props: none
      var m = /\/scoreboard\/([a-z]+)$/.exec(path);
      if (m) {
        var ids = u.searchParams.get('bookIds').split(',').filter(Boolean);
        return realFetch(input, init).then(function (r) { return r.ok ? r.json().then(function (j) { return pmScoreboard(m[1], ids, j); }).then(jsonRes) : r; });
      }
    }
    return realFetch(input, init);
  };

  document.addEventListener('error', function (e) {
    var el = e.target; if (!el || el.tagName !== 'IMG' || el.dataset.bkRetry) return;
    var u; try { u = new URL(el.getAttribute('src'), location.href); } catch (x) { return; }
    if (u.origin !== location.origin || u.pathname.indexOf(BASE) !== 0 || BASE === MAIN) return;
    el.dataset.bkRetry = '1'; u.pathname = MAIN + u.pathname.slice(BASE.length); el.src = u.toString();
  }, true);

  try { if (window.self !== window.top) return; } catch (e) { return; }
  var add = function () {
    if (document.getElementById('bkBar')) return;
    var b = document.createElement('div'); b.id = 'bkBar';
    b.setAttribute('style', 'background:#0a1a3a;color:#cfe0ff;border-bottom:1px solid #1d4ed8;font:600 13px/1.35 "Barlow",system-ui,sans-serif;padding:6px 12px;text-align:center');
    b.textContent = 'Polymarket edition: every price, edge and bet on this site is Polymarket only (prices include its taker fee). Notes that mention other books come from the main site.';
    var nav = document.querySelector('.sn'); if (nav && nav.parentNode) nav.parentNode.insertBefore(b, nav.nextSibling); else document.body.insertBefore(b, document.body.firstChild);
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', add); else add();
})();

// Dec 7 2026 (Aidan: "For Bet365 and Polymarket, only include those sites"; he chose removing leftover text that names other books):
// every sentence on the page that names another sportsbook or exchange is taken out as the page draws it (notes, "How this works",
// status lines, tooltips). Code, inputs and this site's own book are left alone.
(function () {
  var BK = window.BOOK_ONLY || {}; if (!BK.scrub) return;
  var OTHER = /\b(FanDuel|BetMGM|Caesars(?! Superdome| Palace| Forum)|Fanatics|DraftKings|theScore(?: Bet)?|Novig|Kalshi|BetRivers|Hard Rock(?! Stadium| Cafe| Hotel)(?: Bet)?|Polymarket|bet ?365|ESPN ?Bet|BestFightOdds)\b/i;
  var OWN = new RegExp('^' + String(BK.name || '').replace(/(\d+)/, ' ?$1') + '$', 'i');
  var names = function (s) { var re = new RegExp(OTHER.source, 'gi'), m, out = []; while ((m = re.exec(s))) out.push(m[0]); return out; };
  var bad = function (s) { return names(s).some(function (n) { return !OWN.test(n); }); };
  function clean(s) {
    if (!bad(s)) return s;
    // split into sentences (keeping their spacing) and drop the ones that name another book
    var t = s.split(/((?<=[.!?;])\s+|\n)/), out = '';
    for (var i = 0; i < t.length; i += 2) if (!bad(t[i])) out += t[i] + (t[i + 1] || '');
    return out;
  }
  var SKIP = /^(SCRIPT|STYLE|TEXTAREA|INPUT|SELECT|OPTION|CODE|PRE|NOSCRIPT)$/;
  function fixText(n) {
    var p = n.parentNode; if (!p || SKIP.test(p.nodeName) || p.isContentEditable) return;
    var v = n.nodeValue; if (!v || !OTHER.test(v)) return;
    var c = clean(v); if (c === v) return;
    n.nodeValue = c;
    // an element left with no text at all (e.g. a one-line note) is hidden
    var el = p; if (!c.trim() && el.nodeType === 1 && !el.textContent.trim() && !el.querySelector('img,svg,canvas,input,button')) el.style.display = 'none';
  }
  function fixAttrs(el) {
    ['title', 'aria-label', 'data-tip'].forEach(function (a) { var v = el.getAttribute && el.getAttribute(a); if (v && OTHER.test(v)) { var c = clean(v); if (c !== v) el.setAttribute(a, c); } });
  }
  function scan(root) {
    if (!root) return;
    if (root.nodeType === 3) return fixText(root);
    if (root.nodeType !== 1 || SKIP.test(root.nodeName)) return;
    fixAttrs(root);
    var w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT), n;
    while ((n = w.nextNode())) { if (n.nodeType === 3) fixText(n); else fixAttrs(n); }
  }
  var start = function () {
    scan(document.body);
    new MutationObserver(function (ms) {
      ms.forEach(function (m) {
        if (m.type === 'characterData') fixText(m.target);
        else if (m.type === 'attributes') fixAttrs(m.target);
        else m.addedNodes.forEach(scan);
      });
    }).observe(document.body, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['title', 'aria-label', 'data-tip'] });
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
