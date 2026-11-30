// Site generator. Run in a browser tab at https://lm-api-reads.fantasy.espn.com/... (signed in to ESPN).
// It pulls the league from ESPN, builds data for every team and the league tables, then opens
// http://localhost:8765/receive.html#<data> so the local preview server saves the files into .\data.
// Usage (in the tab's console or via the browser tool): paste this file, then await window.GEN({updated:'...'}).
window.GEN = async function (opts = {}) {
  const LEAGUE = 1945215376, SEASON = 2027;
  const B = `/apis/v3/games/fba/seasons/${SEASON}/segments/0/leagues/${LEAGUE}`;
  const F = (u, h) => fetch(u, { credentials: 'include', headers: h || {} }).then((r) => { if (r.status !== 200) throw new Error('HTTP ' + r.status + ' ' + u); return r.json(); });
  const WEEK = opts.week || 4;                       // current matchup week shown on the site
  const WEEKS = opts.weeks || { 4: [21, 27], 5: [28, 34], 6: [35, 41], 7: [42, 48], 8: [49, 55] };
  const DATES = opts.dates || { 4: 'Nov 9–15', 5: 'Nov 16–22', 6: 'Nov 23–29', 7: 'Nov 30–Dec 6', 8: 'Dec 7–13' };
  const DAYS = opts.days || ['Mon Nov 9', 'Tue Nov 10', 'Wed Nov 11', 'Thu Nov 12', 'Fri Nov 13', 'Sat Nov 14', 'Sun Nov 15'];
  const DN = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
  const LOCK = ['Tue ~8 AM', 'Wed ~8 AM', 'Thu ~8 AM', 'Fri ~8 AM', 'Sat ~8 AM', 'Sun, first tip', 'Mon, first tip'];
  const CAT = ['PTS', 'REB', 'AST', 'STL', 'BLK', '3PM', 'TO', 'FG%', 'FT%'];
  const SID = { PTS: 0, REB: 6, AST: 3, STL: 2, BLK: 1, '3PM': 17, TO: 11 };

  // ---- data
  const sch = await F(`/apis/v3/games/fba/seasons/${SEASON}?view=proTeamSchedules_wl`);
  const g = {}, abbr = {};
  for (const t of sch.settings.proTeams) { abbr[t.id] = t.abbrev; g[t.id] = {}; for (const [sp, arr] of Object.entries(t.proGamesByScoringPeriod || {})) g[t.id][sp] = arr.length; }
  // Real lock times: each day's first tip-off, shown in Malaysia time
  const FIRST = {}; for (const t of sch.settings.proTeams) for (const [sp, arr] of Object.entries(t.proGamesByScoringPeriod || {})) for (const gm of arr) if (gm.date && (!FIRST[sp] || gm.date < FIRST[sp])) FIRST[sp] = gm.date;
  const myt = (ms, o) => new Date(ms).toLocaleString('en-GB', { timeZone: 'Asia/Kuala_Lumpur', hour: 'numeric', minute: '2-digit', hour12: true, ...o }).replace(' am', ' AM').replace(' pm', ' PM');
  const lockTxt = (sp) => FIRST[sp] ? myt(FIRST[sp], { weekday: 'short' }) : '—';
  const nextLockSp = () => Object.keys(FIRST).map(Number).filter((sp) => FIRST[sp] > Date.now()).sort((a, b) => a - b)[0];
  const CUR = (await F(B + '?view=mStatus')).scoringPeriodId;           // today's scoring period (US date)
  const FROM = Math.max(opts.fromSp || CUR, WEEKS[WEEK][0]);              // first day still to be played
  const d = await F(B + `?view=mRoster&view=mTeam&view=mMatchup&view=mMatchupScore&scoringPeriodId=${Math.max(CUR, WEEKS[WEEK][0])}`);
  const fa = (await F(B + '?view=kona_player_info', { 'x-fantasy-filter': JSON.stringify({ players: { filterStatus: { value: ['FREEAGENT', 'WAIVERS'] }, limit: 400, sortPercOwned: { sortPriority: 1, sortAsc: false } } }) })).players;
  // Draft position for each player (shown on trade cards), e.g. "Drafted R3 · #30 of 168"
  const PICKS = ((await F(B + '?view=mDraftDetail').catch(() => ({}))).draftDetail?.picks || []).filter((k) => k.playerId > 0);
  const DRAFT = Object.fromEntries(PICKS.map((k) => [k.playerId, k]));
  const draftNote = (pid) => { const k = DRAFT[pid]; return k ? `Drafted R${k.roundId} · #${k.overallPickNumber} of ${PICKS.length}` : (PICKS.length ? 'Undrafted' : ''); };
  const all = await F(`/apis/v3/games/fba/seasons/${SEASON}/players?view=players_wl`, { 'x-fantasy-filter': JSON.stringify({ filterActive: { value: true } }) });
  const pname = Object.fromEntries(all.map((p) => [p.id, p.fullName]));
  const names = Object.fromEntries(d.teams.map((t) => [t.id, t.name.replace(/\s+/g, ' ').trim()]));
  const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  const rec = (id) => { const r = d.teams.find((t) => t.id == id).record.overall; return r.wins + '-' + r.losses + '-' + r.ties; };

  // ---- league tables from matchup totals so far
  const tot = {}, catRec = {};
  for (const m of d.schedule.filter((m) => m.matchupPeriodId <= WEEK - 1)) for (const s of [m.home, m.away]) {
    if (!s || !s.cumulativeScore) continue;
    const c = catRec[s.teamId] ??= { w: 0, l: 0, t: 0 }; c.w += s.cumulativeScore.wins || 0; c.l += s.cumulativeScore.losses || 0; c.t += s.cumulativeScore.ties || 0;
    const sb = s.cumulativeScore.scoreByStat; if (!sb) continue;
    const t = tot[s.teamId] ??= {}; for (const k of [0, 6, 3, 2, 1, 17, 11, 13, 14, 15, 16]) t[k] = (t[k] || 0) + (sb[k]?.score || 0);
  }
  const statRows = d.teams.map((t) => { const x = tot[t.id] || {}; return { id: t.id, team: names[t.id], PTS: x[0] || 0, REB: x[6] || 0, AST: x[3] || 0, STL: x[2] || 0, BLK: x[1] || 0, '3PM': x[17] || 0, TO: x[11] || 0, 'FG%': x[14] ? x[13] / x[14] : 0, 'FT%': x[16] ? x[15] / x[16] : 0 }; });
  const RANKS = {};
  for (const r of statRows) RANKS[r.team] = [];
  CAT.forEach((c, i) => { const s = [...statRows].sort((a, b) => c === 'TO' ? a[c] - b[c] : b[c] - a[c]); s.forEach((r, j) => { RANKS[r.team][i] = j + 1; }); });
  const avgRank = (t) => RANKS[t].reduce((a, b) => a + b, 0);
  const byRank = [...statRows].sort((a, b) => avgRank(a.team) - avgRank(b.team));
  const ranks = byRank.map((r, i) => { const o = { team: r.team, order: i + 1 }; CAT.forEach((c, j) => { o[c] = RANKS[r.team][j]; }); return o; });
  const teamstats = byRank.map((r, i) => { const o = { team: r.team, order: i + 1 }; CAT.forEach((c) => { o[c] = c.endsWith('%') ? +r[c].toFixed(3) : r[c]; }); return o; });
  const standings = d.teams.map((t) => { const c = catRec[t.id] || { w: 0, l: 0, t: 0 }; const o = t.record.overall; return { team: names[t.id], W: o.wins, T: o.ties, record: rec(t.id), cats: `${c.w}-${c.l}-${c.t}`, cw: c.w, cl: c.l, cat_pct: Math.round(100 * c.w / ((c.w + c.l) || 1)), adds: Object.values(t.transactionCounter?.matchupAcquisitionTotals || {}).reduce((a, b) => a + b, 0), trades: t.transactionCounter?.trades || 0 }; })
    .sort((a, b) => (b.W + b.T / 2) - (a.W + a.T / 2) || (b.cw - b.cl) - (a.cw - a.cl)).map((r, i) => ({ order: i + 1, team: r.team, record: r.record, cats: r.cats, cat_pct: r.cat_pct, adds: r.adds, trades: r.trades }));
  const txs = []; const seenTx = new Set();
  for (let sp = WEEKS[WEEK][0] - 4; sp <= WEEKS[WEEK][0]; sp++) {
    const t = await F(B + '?view=mTransactions2&scoringPeriodId=' + sp);
    for (const x of t.transactions || []) if (!seenTx.has(x.id) && x.status === 'EXECUTED' && ['FREEAGENT', 'WAIVER', 'TRADE_ACCEPT', 'ROSTER'].includes(x.type) && x.items.some((i) => ['ADD', 'DROP', 'TRADE'].includes(i.type))) { seenTx.add(x.id); txs.push(x); }
  }
  const pn = (i) => pname[i.playerId] || String(i.playerId);
  const txns = txs.sort((a, b) => b.proposedDate - a.proposedDate).slice(0, 25).map((x, i) => ({ order: i + 1, when: new Date(x.proposedDate + 8 * 3600e3).toISOString().slice(5, 16).replace('T', ' ').replace(/^(\d\d)-(\d\d)/, '$2/$1'), team: names[x.teamId], type: x.type === 'WAIVER' ? 'Waiver claim' : x.type === 'FREEAGENT' ? 'Free agent' : x.type === 'ROSTER' ? 'Drop' : 'Trade', added: x.items.filter((i) => i.type === 'ADD' || (i.type === 'TRADE' && i.toTeamId === x.teamId)).map(pn).join(', '), dropped: x.items.filter((i) => i.type === 'DROP' || (i.type === 'TRADE' && i.fromTeamId === x.teamId)).map(pn).join(', ') }));

  // ---- per-36-minute team rates from each team's current roster (season totals / minutes)
  const perminute = d.teams.map((t) => {
    const s = { min: 0 }; for (const k of [0, 6, 3, 2, 1, 17, 11, 13, 14, 15, 16]) s[k] = 0;
    for (const e of t.roster.entries) {
      const st = (e.playerPoolEntry.player.stats || []).find((x) => x.id === '00' + SEASON);
      const gp = st?.stats?.[42] || 0; const a = st?.averageStats; if (!gp || !a) continue;
      s.min += (a[40] || 0) * gp; for (const k of [0, 6, 3, 2, 1, 17, 11, 13, 14, 15, 16]) s[k] += (a[k] || 0) * gp;
    }
    const r = (k) => s.min ? +(36 * s[k] / s.min).toFixed(2) : 0;
    return { team: names[t.id], minutes: Math.round(s.min), PTS: r(0), REB: r(6), AST: r(3), STL: r(2), BLK: r(1), '3PM': r(17), TO: r(11), 'FG%': s[14] ? +(s[13] / s[14]).toFixed(3) : 0, 'FT%': s[16] ? +(s[15] / s[16]).toFixed(3) : 0 };
  });
  const pmRank = {}; for (const r of perminute) pmRank[r.team] = [];
  CAT.forEach((c, i) => { [...perminute].sort((a, b) => c === 'TO' ? a[c] - b[c] : b[c] - a[c]).forEach((r, j) => { pmRank[r.team][i] = j + 1; }); });
  perminute.forEach((r) => { CAT.forEach((c, i) => { r['r_' + c] = pmRank[r.team][i]; }); r.order = 0; });
  perminute.sort((a, b) => pmRank[a.team].reduce((x, y) => x + y, 0) - pmRank[b.team].reduce((x, y) => x + y, 0)).forEach((r, i) => { r.order = i + 1; });

  // ---- player math
  const W = { PTS: (a) => (a[0] - 12) / 6, REB: (a) => (a[6] - 4.5) / 2.8, AST: (a) => (a[3] - 2.7) / 2, STL: (a) => (a[2] - 0.9) / 0.45, BLK: (a) => ((a[1] || 0) - 0.5) / 0.55, '3PM': (a) => ((a[17] || 0) - 1.5), TO: (a) => -((a[11] || 0) - 1.5) / 1.2, 'FG%': (a) => ((a[13] || 0) - 0.47 * (a[14] || 0)) / 1.3, 'FT%': (a) => ((a[15] || 0) - 0.78 * (a[16] || 0)) / 0.9 };
  const val = (a, punts) => CAT.filter((c) => !punts.includes(c)).reduce((s, c) => s + W[c](a), 0);
  const puntsOf = (team) => CAT.map((c, i) => [c, RANKS[team][i]]).filter((x) => x[1] >= 10).sort((a, b) => b[1] - a[1]).slice(0, 2).map((x) => x[0]);
  const K = [0, 6, 3, 2, 1, 17, 11, 13, 14, 15, 16, 40];
  const split = (p, id) => { const s = (p.stats || []).find((s) => s.id == id); return s ? { a: s.averageStats || {}, gp: s.stats?.[42] || 0 } : null; };
  const line0 = (p) => { const se = split(p, '00' + SEASON); const pr = (p.stats || []).find((s) => s.statSourceId == 1 && s.seasonId == SEASON && s.statSplitTypeId == 0); const gp = se?.gp || 0; const w = gp / (gp + 8); const o = {}; for (const k of K) { const a = se?.a?.[k] ?? 0, b = pr?.averageStats?.[k] ?? a; o[k] = gp ? w * a + (1 - w) * b : b; } return o; };
  // ---- Depth chart / injury minutes model.
  // Expected minutes = 60% last 7 days + 40% season (recent role changes already show up in the last 7 days).
  // When a rotation player is newly out (he still played in the last 7 days), his recent minutes are handed to healthy
  // teammates at the same positions, in proportion to their minutes (max +8 each, cap 38). Day-to-day frees 25%.
  // Per-minute production is kept, so counting stats and shot attempts scale with the minutes.
  const MINF = {}, MINNOTE = {}, EXPMIN = {};
  { const pool = new Map(); for (const t of d.teams) for (const e of t.roster.entries) pool.set(e.playerPoolEntry.player.id, e.playerPoolEntry.player); for (const e of fa) pool.set(e.player.id, e.player);
    const byTeam = {}; for (const p of pool.values()) { const s = split(p, '00' + SEASON); if (!s || s.gp < 2 || !p.proTeamId) continue; const l7 = split(p, '01' + SEASON);
      const bm = s.a[40] || 0, rm = l7 && l7.gp >= 2 ? l7.a[40] : null; const em = rm != null ? 0.6 * rm + 0.4 * bm : bm;
      (byTeam[p.proTeamId] = byTeam[p.proTeamId] || []).push({ p, bm, rm, em, l7gp: l7?.gp || 0, pos: (p.eligibleSlots || []).filter((k) => k <= 4), add: 0, from: [] }); }
    for (const list of Object.values(byTeam)) { const maxGp = Math.max(1, ...list.map((x) => x.l7gp));
      const outs = list.filter((x) => !['ACTIVE', 'DAY_TO_DAY'].includes(x.p.injuryStatus) || x.p.injuryStatus === 'DAY_TO_DAY');
      for (const o of outs) { const dtd = o.p.injuryStatus === 'DAY_TO_DAY'; const share = dtd ? 0.12 : 1; const tag = o.p.fullName + (dtd ? ' day-to-day' : ' out'); const recent = o.l7gp / maxGp; const freed = (o.rm ?? o.bm) * recent * share; if (freed < 4) continue;
        const mates = list.filter((x) => x !== o && x.p.injuryStatus === 'ACTIVE' && x.em >= 8 && x.pos.some((k) => o.pos.includes(k)));
        const tot = mates.reduce((s, x) => s + x.em, 0); if (!tot) continue;
        for (const x of mates) { const give = Math.min(8, freed * x.em / tot, Math.max(0, 38 - x.em - x.add)); if (give >= 0.5) { x.add += give; x.from.push(tag); } } }
      for (const x of list) { const out = !['ACTIVE', 'DAY_TO_DAY'].includes(x.p.injuryStatus); const em = out ? x.em : x.em + x.add; EXPMIN[x.p.id] = em;
        const base = line0(x.p)[40] || 0; if (base >= 5 && !out) MINF[x.p.id] = Math.max(0.5, Math.min(1.6, em / base));
        if (x.add >= 2) MINNOTE[x.p.id] = `${Math.round(em)} min expected (+${Math.round(x.add)}: ${x.from.slice(0, 2).join(', ')})`;
        else if (x.rm != null && x.rm - x.bm >= 3) MINNOTE[x.p.id] = `role growing: ${Math.round(x.rm)} min lately vs ${Math.round(x.bm)} for the season`;
        else if (x.rm != null && x.bm - x.rm >= 3) MINNOTE[x.p.id] = `role shrinking: ${Math.round(x.rm)} min lately vs ${Math.round(x.bm)} for the season`; } } }
  const line = (p) => { const o = line0(p); const f = MINF[p.id]; if (f && Math.abs(f - 1) > 0.02) for (const k of K) o[k] *= f; return o; };
  const play = { OUT: 0, DAY_TO_DAY: 0.75, ACTIVE: 1 };
  const f1 = (v) => v == null || isNaN(v) ? null : +(+v).toFixed(1);
  const pct = (m, a) => a ? +(m / a).toFixed(3) : null;
  const pos = (p) => { const e = p.eligibleSlots || []; const m = { 0: 'PG', 1: 'SG', 2: 'SF', 3: 'PF', 4: 'C' }; return Object.keys(m).filter((k) => e.includes(+k)).map((k) => m[k]).join('/'); };
  const wkG = (pt, w) => { if (!WEEKS[w]) return 0; let n = 0; for (let sp = WEEKS[w][0]; sp <= WEEKS[w][1]; sp++) n += g[pt]?.[sp] || 0; return n; };
  const short = (n) => { const p = n.split(' '); return /^(Jr\.|Sr\.|II|III|IV)$/.test(p.at(-1)) ? p.slice(-2).join(' ') : p.at(-1); };
  const SP = (w) => { const [a, b] = WEEKS[w]; return Array.from({ length: b - a + 1 }, (_, i) => a + i); };
  const randn = () => { let u = 0, v = 0; while (!u) u = Math.random(); while (!v) v = Math.random(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); };
  const C = [0, 6, 3, 2, 1, 17, 11, 13, 14, 15, 16];
  const sim = (A, Bt, sps, N = 3000, baseA, baseB) => { let wins = 0; const cw = new Array(9).fill(0);
    for (let i = 0; i < N; i++) { const T = [[A, baseA], [Bt, baseB]].map(([R, base]) => { const t = {}; C.forEach((k) => { t[k] = base ? (base[k] || 0) : 0; });
      for (const sp of sps) { const av = R.filter((x) => g[x.pt]?.[sp] && Math.random() < x.p).sort((a, b) => b.v - a.v).slice(0, 10);
        for (const x of av) { const f = Math.max(0, 1 + 0.3 * randn()); for (const k of C) t[k] += Math.max(0, x.s[k] * f * (1 + 0.35 * randn())); } } return t; });
      const [a, b] = T; const res = [a[0] > b[0], a[6] > b[6], a[3] > b[3], a[2] > b[2], a[1] > b[1], a[17] > b[17], a[11] < b[11], a[13] / a[14] > b[13] / b[14], a[15] / a[16] > b[15] / b[16]];
      res.forEach((r, j) => { cw[j] += r; }); if (res.filter(Boolean).length >= 5) wins++; }
    return { win: Math.round(100 * wins / N), cats: cw.map((c) => Math.round(100 * c / N)) }; };
  const fmt9 = (t) => [t[0], t[6], t[3], t[2], t[1], t[17], t[11], t[14] ? t[13] / t[14] : 0, t[16] ? t[15] / t[16] : 0].map((v) => v < 2 ? +v.toFixed(3) : Math.round(v));
  const weekScore = (id) => { const m = d.schedule.find((m) => m.matchupPeriodId == WEEK && (m.home.teamId == id || m.away?.teamId == id)); const s = m && (m.home.teamId == id ? m.home : m.away); const o = {}; C.forEach((k) => { o[k] = s?.cumulativeScore?.scoreByStat?.[k]?.score || 0; }); o.w = s?.cumulativeScore?.wins || 0; o.l = s?.cumulativeScore?.losses || 0; o.t = s?.cumulativeScore?.ties || 0; return o; };
  const proj = (R, sps, base) => { const t = {}; C.forEach((k) => { t[k] = base ? (base[k] || 0) : 0; }); for (const sp of sps) { const av = R.filter((x) => g[x.pt]?.[sp]).sort((a, b) => b.v - a.v).slice(0, 10); for (const x of av) for (const k of C) t[k] += x.s[k] * x.p; }
    return [t[0], t[6], t[3], t[2], t[1], t[17], t[11], t[13] / t[14], t[15] / t[16]].map((v) => v < 2 ? +v.toFixed(3) : Math.round(v)); };
  const plan = (w, punt) => punt ? 'Punt' : w >= 65 ? 'Likely' : w <= 35 ? 'Unlikely' : 'Toss-up';
  const PUN = {}, R = {};
  for (const t of d.teams) { PUN[t.id] = puntsOf(names[t.id]); R[t.id] = t.roster.entries.map((e) => { const p = e.playerPoolEntry.player; const s = line(p); return { n: p.fullName, pt: p.proTeamId, inj: p.injuryStatus, slot: e.lineupSlotId, s, v: val(s, PUN[t.id]), p: e.lineupSlotId === 13 ? 0 : (play[p.injuryStatus] ?? 0.5), raw: p }; }); } // players in an IR slot score nothing until activated
  const oppOf = (id, w) => { const m = d.schedule.find((m) => m.matchupPeriodId == w && (m.home.teamId == id || m.away?.teamId == id)); return m.home.teamId == id ? m.away.teamId : m.home.teamId; };

  // ---- trade search: production = best 10 per day over the next two weeks in each team's own build;
  // acceptance = reputation (65% draft position, 35% current rank), second player in a package counted at 40%
  const ADP = {}, NEUT = {}, L7MIN = {};
  for (const t of d.teams) for (const e of t.roster.entries) { const p = e.playerPoolEntry.player; ADP[p.fullName] = p.ownership?.averageDraftPosition || 170; const s = split(p, '00' + SEASON), l7 = split(p, '01' + SEASON); NEUT[p.fullName] = s && s.gp ? val(s.a, []) : -9; L7MIN[p.fullName] = l7 && l7.gp ? l7.a[40] : null; }
  const CR = {}; Object.keys(NEUT).sort((a, b) => NEUT[b] - NEUT[a]).forEach((n, i) => { CR[n] = i + 1; });
  const pv = (n) => 1000 / (Math.exp(0.65 * Math.log(Math.max(1, ADP[n])) + 0.35 * Math.log(CR[n] || 250)) + 20);
  const pkg = (ns) => { const v = ns.map(pv).sort((a, b) => b - a); return v[0] + (v[1] || 0) * 0.4; };
  const TS = [WEEK + 1, WEEK + 2].filter((w) => WEEKS[w]).flatMap(SP);
  // A started player is worth (value + 3); an empty slot is worth 0, so below-average players still beat nobody
  const prod = (Rr) => { let t = 0; for (const sp of TS) { const v = []; for (const x of Rr) if (x.p > 0 && g[x.pt]?.[sp]) v.push(Math.max(0, (x.v + 3) * x.p)); v.sort((a, b) => b - a); for (let i = 0; i < 10 && i < v.length; i++) t += v[i]; } return t; };
  // Best free agent (21+ min) for each team's build, used to fill a roster spot a 2-for-1 opens up
  const FAPOOL = fa.map((e) => { const p = e.player; const s = split(p, '00' + SEASON); if (!s || s.gp < 3 || (s.a[40] || 0) < 21 || p.injuryStatus === 'OUT' || e.status !== 'FREEAGENT') return null; return { n: p.fullName, pt: p.proTeamId, inj: p.injuryStatus, slot: 0, s: line(p), p: play[p.injuryStatus] ?? 0.5, raw: p }; }).filter(Boolean);
  const FILL = {}; for (const t of d.teams) { const best = FAPOOL.map((x) => ({ ...x, v: val(x.s, PUN[t.id]) })).sort((a, b) => b.v - a.v)[0]; FILL[t.id] = best || null; }
  const after = (Rr, out, inn, tid) => { let r = [...Rr.filter((x) => !out.includes(x.n)), ...inn.map((x) => ({ ...x, slot: 0, v: val(x.s, PUN[tid]) }))]; const cut = [], add = [];
    while (r.length > Rr.length) { const c = r.filter((x) => x.slot !== 13 && !inn.some((y) => y.n === x.n)).sort((a, b) => a.v - b.v)[0]; cut.push(c.n); r = r.filter((x) => x !== c); }
    if (r.length < Rr.length && FILL[tid]) { r.push(FILL[tid]); add.push(FILL[tid].n); } return { r, cut, add }; };
  const AVOID = new Set(opts.avoid || []);        // injury-prone players never suggested as targets
  const NOTRADE = new Set(opts.noTrade || []);   // e.g. streamers a manager doesn't want in trade ideas
  const okT = (x) => x.slot !== 13 && x.inj !== 'OUT' && (x.s[40] || 0) >= 20 && !NOTRADE.has(x.n);
  const sgn1 = (v) => (v >= 0 ? '+' : '−') + Math.abs(v).toFixed(1);
  const tradeSearch = (A) => {
    const mine = R[A], base = prod(mine), give = mine.filter(okT), best = [];
    for (const t of d.teams) { const Bid = t.id; if (Bid === A) continue; const th = R[Bid], tb = prod(th), get = th.filter((x) => okT(x) && !AVOID.has(x.n)); const tops = [];
      const shapes = []; for (const a of give) for (const b of get) shapes.push([[a], [b]]);
      for (let i = 0; i < give.length; i++) for (let j = i + 1; j < give.length; j++) for (const b of get) shapes.push([[give[i], give[j]], [b]]);
      for (const a of give) for (let i = 0; i < get.length; i++) for (let j = i + 1; j < get.length; j++) shapes.push([[a], [get[i], get[j]]]);
      for (const [gv, gt] of shapes) {
        const perceived = pkg(gv.map((x) => x.n)) / pkg(gt.map((x) => x.n)) - 1; if (perceived < 0.02 || perceived > 0.8) continue;
        const ma = after(mine, gv.map((x) => x.n), gt, A); const ours = prod(ma.r) - base; if (ours < 0.01 * Math.abs(base) + 1) continue;
        const ta = after(th, gt.map((x) => x.n), gv, Bid); const theirs = prod(ta.r) - tb; if (theirs < -0.015 * Math.abs(tb)) continue;
        const score = ours / Math.abs(base) + 0.5 * Math.max(0, theirs / Math.abs(tb)) + 0.1 * Math.min(perceived, 0.3);
        tops.push({ Bid, gv, gt, ours, theirs, perceived, score, cutMe: ma.cut, cutThem: ta.cut, addMe: ma.add, addThem: ta.add, mineAfter: ma.r, theirsAfter: ta.r, base, tb });
      }
      // keep the two best ideas per team, and never two that ask for the same player
      tops.sort((a, b) => b.score - a.score); const seenGet = new Set();
      for (const tp of tops) { const k = tp.gt.map((x) => x.n).join('+'); if (tp.gt.some((x) => seenGet.has(x.n))) continue; tp.gt.forEach((x) => seenGet.add(x.n)); best.push(tp); if (best.filter((b) => b.Bid === Bid).length >= 2) break; }
    }
    // Confirm with a simulated week vs the whole league (two random opponents' weeks would be noisy; use next week's games vs every other team)
    // Up to 5 ideas: confirmed ones (2+ points better vs the league) first, then the best of the rest that still don't hurt
    const sNext0 = WEEKS[WEEK + 1] ? SP(WEEK + 1) : null; const knownNext = sNext0 && sNext0.reduce((s, sp) => s + Object.values(g).reduce((a, t) => a + (t[sp] || 0), 0), 0) > 60;
    const sNext = knownNext ? sNext0 : SP(WEEK).filter((sp) => sp >= FROM).length >= 3 ? SP(WEEK).filter((sp) => sp >= FROM) : null;
    if (!sNext) return best.sort((a, b) => b.score - a.score).slice(0, 5);
    const lg = (Rr, swapId, swapR) => { let s = 0, n = 0; for (const t of d.teams) { if (t.id === A) continue; s += sim(Rr, t.id === swapId ? swapR : R[t.id], sNext, 120).win; n++; } return s / n; };
    const baseLg = lg(mine);
    const scored = best.sort((a, b) => b.score - a.score).slice(0, 12).map((t) => ({ ...t, lgWhen: knownNext ? 'next week' : 'the rest of this week', lgBefore: Math.round(baseLg), lgAfter: Math.round(lg(t.mineAfter, t.Bid, t.theirsAfter)) }));
    const gainOf = (t) => t.lgAfter - t.lgBefore;
    const strong = scored.filter((t) => gainOf(t) >= 2).sort((a, b) => gainOf(b) - gainOf(a));
    const rest = scored.filter((t) => gainOf(t) < 2).sort((a, b) => (gainOf(b) >= 0) - (gainOf(a) >= 0) || b.score - a.score).map((t) => ({ ...t, weak: true }));
    return [...strong, ...rest].slice(0, 5);
  };
  const descP = (x) => { const s = x.s; const l7 = L7MIN[x.n]; return `${x.n} (${abbr[x.pt]}, ${f1(s[40])} min${l7 != null && Math.abs(l7 - s[40]) >= 3 ? `, ${f1(l7)} lately` : ''}: ${f1(s[0])} pts, ${f1(s[6])} reb, ${f1(s[3])} ast, ${f1(s[2])} stl, ${f1(s[17])} 3pm, ${pct(s[13], s[14])?.toFixed(3).replace(/^0/, '') ?? '—'} FG, ${pct(s[15], s[16])?.toFixed(3).replace(/^0/, '') ?? '—'} FT${x.inj !== 'ACTIVE' ? ', ' + x.inj.replace(/_/g, ' ').toLowerCase() : ''})`; };
  const catDelta = (out, inn, punts) => { const sum = (L, k) => L.reduce((s, x) => s + (x.s[k] || 0), 0); const parts = [];
    for (const [c, k] of [['PTS', 0], ['REB', 6], ['AST', 3], ['STL', 2], ['3PM', 17], ['BLK', 1], ['TO', 11]]) { if (punts.includes(c)) continue; const dlt = sum(inn, k) - sum(out, k); if (Math.abs(dlt) >= (c === 'STL' || c === 'BLK' ? 0.2 : 0.4)) parts.push(`${c} ${sgn1(dlt)}`); }
    for (const c of ['FG%', 'FT%']) { if (punts.includes(c)) continue; const dlt = inn.reduce((s, x) => s + W[c](x.s), 0) - out.reduce((s, x) => s + W[c](x.s), 0); if (Math.abs(dlt) >= 0.3) parts.push(`${c} ${dlt > 0 ? 'better' : 'worse'}`); }
    return parts.join(', ') || 'about the same in every category'; };

  const NEWS = opts.news || [];
  const GEN = Array.isArray(opts.generalNews) ? opts.generalNews : opts.generalNews ? [opts.generalNews] : [];
  const checked = opts.checked || 'this update';

  const team = (id) => {
    const tn = names[id], punts = PUN[id], me = R[id], rk = RANKS[tn];
    const opp = oppOf(id, WEEK), on = names[opp], om = R[opp];
    const s4 = SP(WEEK); const rest = s4.filter((sp) => sp >= FROM);
    const bMe = weekScore(id), bOpp = weekScore(opp);
    const w4 = sim(me, om, rest, 3000, bMe, bOpp); const pm = proj(me, rest, bMe), po = proj(om, rest, bOpp);
    const nowMe = fmt9(bMe), nowOpp = fmt9(bOpp);
    const matchup = CAT.map((c, i) => ({ category: c, order: i + 1, plan: plan(w4.cats[i], punts.includes(c)), you_now: nowMe[i], opp_now: nowOpp[i], you_proj: pm[i], opp_proj: po[i], win_pct: w4.cats[i] }));
    // Predicted stats for the rest of the week, per player: expected starts (best 10 each day, weighted by availability) × per-game line
    const predRows = (Rr) => { const tot = {}; for (const x of Rr) tot[x.n] = { g: 0, s: {} };
      for (const sp of rest) { const on = Rr.filter((x) => g[x.pt]?.[sp] && x.p > 0).sort((a, b) => b.v - a.v).slice(0, 10); for (const x of on) { const t = tot[x.n]; t.g += x.p; for (const k of [0, 6, 3, 2, 1, 17, 11, 13, 14, 15, 16, 40]) t.s[k] = (t.s[k] || 0) + (x.s[k] || 0) * x.p; } }
      return Rr.filter((x) => tot[x.n].g > 0).map((x) => { const t = tot[x.n]; return { player: x.n, pid: x.raw.id, nba: abbr[x.pt], games: +t.g.toFixed(1), min: Math.round(t.s[40] || 0), mpg: f1(x.s[40]), mnote: MINNOTE[x.raw.id] || '', pts: Math.round(t.s[0]), reb: Math.round(t.s[6]), ast: Math.round(t.s[3]), stl: +t.s[2].toFixed(1), blk: +t.s[1].toFixed(1), tpm: Math.round(t.s[17]), to: Math.round(t.s[11]), fg: t.s[14] ? +(t.s[13] / t.s[14]).toFixed(3) : null, ft: t.s[16] ? +(t.s[15] / t.s[16]).toFixed(3) : null }; })
        .sort((a, b) => b.pts - a.pts).map((r, i) => ({ ...r, order: i + 1 })); };
    const predicted = { you: predRows(me), opp: predRows(om), days_left: rest.length };
    const scoreTxt = (bMe.w + bMe.l + bMe.t) && (bMe[0] || bMe[6] || bMe[3]) ?` Score so far: ${bMe.w}–${bMe.l}–${bMe.t}.` : '';
    const cnt = s4.map((sp) => me.filter((x) => g[x.pt]?.[sp] && x.p > 0).length), ocnt = s4.map((sp) => om.filter((x) => g[x.pt]?.[sp] && x.p > 0).length);
    const daygrid = s4.map((sp, i) => ({ order: i + 1, day: DAYS[i], lock_myt: sp < FROM ? "Played" : lockTxt(sp), you_games: cnt[i], you_open: Math.max(0, 10 - cnt[i]), opp_games: ocnt[i], opp_open: Math.max(0, 10 - ocnt[i]), edge: Math.min(10, cnt[i]) - Math.min(10, ocnt[i]) }));
    const lineup = s4.map((sp, i) => { const pl = me.filter((x) => g[x.pt]?.[sp] && x.p > 0).sort((a, b) => b.v - a.v); const st = pl.slice(0, 10), bn = pl.slice(10); return { day: DAYS[i], order: i + 1, lock_myt: sp < FROM ? "Played" : lockTxt(sp), open_slots: Math.max(0, 10 - pl.length), lineup: st.map((x) => short(x.n)).join(', ') || 'Nobody plays', sit: bn.length ? 'Bench ' + bn.map((x) => short(x.n)).join(', ') : (pl.length === 10 ? 'Exactly 10' : '') }; });
    const row = (x, extra) => { const p = x.raw; const s = split(p, '00' + SEASON), l7 = split(p, '01' + SEASON), l15 = split(p, '02' + SEASON); const a = s?.a || {}; const v = s && s.gp ? val(a, punts) : null, v15 = l15 && l15.gp ? val(l15.a, punts) : null;
      return { player: x.n, nba: abbr[x.pt], pos: pos(p), inj: x.inj === 'ACTIVE' ? '' : x.inj.replace(/_/g, ' ').toLowerCase(), gp: s?.gp || 0, min: f1(a[40]), min_l7: l7 && l7.gp ? f1(l7.a[40]) : null, pts: f1(a[0]), reb: f1(a[6]), ast: f1(a[3]), stl: f1(a[2]), blk: f1(a[1]), tpm: f1(a[17]), to: f1(a[11]), fg: pct(a[13], a[14]), ft: pct(a[15], a[16]), value: f1(v), value_l15: f1(v15), trend: v15 == null || v == null ? '' : (v15 - v >= 1 ? 'up' : v15 - v <= -1 ? 'down' : ''), ...extra }; };
    const roster = me.map((x) => row(x, { pid: x.raw.id, min_exp: f1(EXPMIN[x.raw.id]), mnote: MINNOTE[x.raw.id] || '', g_wk4: wkG(x.pt, WEEK), g_wk5: wkG(x.pt, WEEK + 1), g_wk6: wkG(x.pt, WEEK + 2), note: x.slot === 13 ? 'IR' : (x.inj === 'OUT' ? 'Out' : '') })).sort((a, b) => (b.value ?? -99) - (a.value ?? -99)).map((r, i) => ({ ...r, order: i + 1 }));
    // pickups ranked by counted minutes in open slots, weighted by value
    const wv = fa.filter((p) => { const s = split(p.player, '00' + SEASON); const l7 = split(p.player, '01' + SEASON); const m = l7 && l7.gp ? l7.a[40] : s?.a?.[40]; return s && s.gp >= 3 && m >= 21 && ['ACTIVE', 'DAY_TO_DAY'].includes(p.player.injuryStatus); }).map((p) => {
      const x = { n: p.player.fullName, pt: p.player.proTeamId, inj: p.player.injuryStatus, raw: p.player }; const days = []; let open = 0; s4.forEach((sp, i) => { if (sp >= FROM && g[x.pt]?.[sp]) { days.push(DN[i]); if (cnt[i] < 10) open++; } });
      const r = row(x, { pid: p.player.id, status: p.status === 'FREEAGENT' ? 'Free agent' : 'Waivers', days: days.join(' '), open_games: open }); if (r.value != null) r.value = f1(val(line(p.player), punts)); r.cmin = Math.round(open * (EXPMIN[p.player.id] ?? r.min_l7 ?? r.min)); return r; })
      .filter((r) => r.value != null).sort((a, b) => (b.value + 3) * b.open_games - (a.value + 3) * a.open_games).slice(0, 12)
      .map((r, i) => ({ order: i + 1, player: r.player, pid: r.pid, nba: r.nba, pos: r.pos, min: r.min, min_l7: r.min_l7, min_exp: f1(EXPMIN[r.pid]), mnote: MINNOTE[r.pid] || '', pts: r.pts, reb: r.reb, ast: r.ast, stl: r.stl, tpm: r.tpm, fg: r.fg, ft: r.ft, value: r.value, status: r.status, days: r.days, open_games: r.open_games, note: (r.status === 'Waivers' ? 'Needs a claim. ' : '') + `${r.cmin} counted minutes${MINNOTE[r.pid] ? '; ' + MINNOTE[r.pid] : ''}` }));
    const tobj = d.teams.find((t) => t.id === id); const used = tobj.transactionCounter?.matchupAcquisitionTotals?.[String(WEEK)] || 0; const left = Math.max(0, 4 - used);
    const irBackN = me.filter((x) => x.slot === 13 && x.inj !== 'OUT').length; // those returns will cost the lowest players their spots first
    const healthy = roster.filter((r) => !r.inj && r.note !== 'IR' && r.value != null); const worst = healthy.slice().sort((a, b) => a.value - b.value)[irBackN];
    const bestFA = wv.find((w) => w.status === 'Free agent');
    const moves = []; let doNow = 'No add needed right now; keep the adds for injuries and light days.';
    if (worst && bestFA && bestFA.value - worst.value >= 0.8 && left > 0) { doNow = `Drop ${worst.player}, add ${bestFA.player} (${bestFA.nba}): plays ${bestFA.days}.`; moves.push({ kind: 'Swap', move: `Now: drop ${worst.player}, add ${bestFA.player}`, why: `${worst.player} is the lowest-value healthy player in this build (${worst.value > 0 ? '+' : ''}${worst.value}). ${bestFA.player} (${bestFA.nba}, ${bestFA.min_l7 ?? bestFA.min} minutes lately, ${bestFA.pts} points, ${bestFA.reb} rebounds, ${bestFA.ast} assists) rates ${bestFA.value > 0 ? '+' : ''}${bestFA.value} and plays ${bestFA.days}, ${bestFA.open_games} of those on days with open slots. Do it before the next first tip.` }); }
    const light = (daygrid.filter((x) => s4[x.order - 1] >= FROM).length ? daygrid.filter((x) => s4[x.order - 1] >= FROM) : daygrid).slice().sort((a, b) => b.you_open - a.you_open)[0];
    if (light.you_open >= 5 && left > 0) { const dIdx = light.order - 1; const st = wv.filter((w) => w.status === 'Free agent' && w.days.includes(DN[dIdx])).slice(0, 3).map((w) => w.player); moves.push({ kind: 'Swap', move: `${DN[dIdx]}: stream into ${light.you_open} open slots`, why: `Only ${light.you_games} players play on ${light.day}. The day before, drop the weakest bench player and add one who plays that day${st.length ? ': ' + st.join(', ') : ''}. Lock is ${light.lock_myt} MYT.` }); }
    lineup.filter((l) => l.sit.startsWith('Bench')).forEach((l) => moves.push({ kind: 'Lineup', move: `${l.day.slice(0, 3)}: ${l.sit.toLowerCase()}`, why: `More than 10 players play on ${l.day}. Start the 10 with the most value in this build; ${l.sit.replace('Bench ', '')} add the least.` }));
    // IR: only suggest a move into IR when a slot is free; if IR is full, suggest swapping out a player who is healthy again, else just bench
    const IR_SLOTS = 2; const onIR = me.filter((x) => x.slot === 13); let irFree = Math.max(0, IR_SLOTS - onIR.length);
    const backFromIR = onIR.filter((x) => x.inj !== 'OUT');
    me.filter((x) => x.inj === 'OUT' && x.slot !== 13).forEach((x) => {
      if (irFree > 0) { irFree--; moves.push({ kind: 'Lineup', move: `Move ${x.n} to IR`, why: `${x.n} is listed out. Moving him to the open IR slot frees a roster spot for a pickup.` }); return; }
      const back = backFromIR.shift();
      if (back) moves.push({ kind: 'Lineup', move: `Swap IR: activate ${back.n}, move ${x.n} to IR`, why: `${back.n} is no longer listed out, so he can come off IR and ${x.n} (out) can take his IR slot.` });
      else moves.push({ kind: 'Lineup', move: `Bench ${x.n} while he's out`, why: `${x.n} is listed out, but both IR slots are taken (${onIR.map((y) => y.n).join(', ')}). Keep him on the bench on game days until he's back.` });
    });
    // A player sitting in IR who is no longer listed out must come back (ESPN can block other moves until he does)
    backFromIR.filter((x) => !moves.some((m) => m.move.includes('activate ' + x.n))).forEach((x) => {
      const cut = me.filter((y) => y.slot !== 13 && y.inj !== 'OUT').sort((a, b) => a.v - b.v)[0];
      moves.push({ kind: 'Lineup', move: `Activate ${x.n} from IR${cut ? ', drop ' + cut.n : ''}`, why: `${x.n} is ${x.inj === 'ACTIVE' ? 'healthy' : x.inj.replace(/_/g, ' ').toLowerCase()} now, so he no longer qualifies for IR and none of his games count while he sits there. ESPN can also block other adds until he's moved.${cut ? ` ${cut.n} is the lowest-value healthy player in this build (${cut.v > 0 ? '+' : ''}${f1(cut.v)}).` : ''}` });
    });
    const irFull = onIR.length >= IR_SLOTS;
    const deals = tradeSearch(id); const oNext = oppOf(id, WEEK + 1); const sNext0 = WEEKS[WEEK + 1] ? SP(WEEK + 1) : null;
    const sNext = sNext0 && sNext0.reduce((s, sp) => s + Object.values(g).reduce((a, t) => a + (t[sp] || 0), 0), 0) > 60 ? sNext0 : null; // skip until the NBA schedule is set
    const nextBase = sNext ? sim(me, R[oNext], sNext, 800).win : null;
    // Side-by-side stats for the trade cards: season and last 7 days, per player
    const pack = (a, gp) => a ? { gp, min: f1(a[40]), pts: f1(a[0]), reb: f1(a[6]), ast: f1(a[3]), stl: f1(a[2]), blk: f1(a[1]), tpm: f1(a[17]), to: f1(a[11]), fgm: f1(a[13]), fga: f1(a[14]), ftm: f1(a[15]), fta: f1(a[16]), value: f1(val(a, punts)) } : null;
    const statPack = (x, role) => { const p = x.raw; const s = split(p, '00' + SEASON), l7 = split(p, '01' + SEASON);
      return { player: x.n, pid: p.id, nba: abbr[x.pt], pos: pos(p), role, inj: x.inj === 'ACTIVE' ? '' : (x.inj || '').replace(/_/g, ' ').toLowerCase(), mnote: MINNOTE[p.id] || '', min_exp: f1(EXPMIN[p.id]), draft: draftNote(p.id), season: pack(s && s.gp ? s.a : null, s?.gp || 0), l7: pack(l7 && l7.gp ? l7.a : null, l7?.gp || 0) }; };
    const byName = (n) => Object.values(R).flat().find((x) => x.n === n) || FAPOOL.find((x) => x.n === n);
    deals.forEach((t) => {
      const other = names[t.Bid], gvN = t.gv.map((x) => x.n), gtN = t.gt.map((x) => x.n);
      const theirAfterForSim = oNext === t.Bid ? t.theirsAfter : R[oNext];
      const nextAfter = sNext ? sim(t.mineAfter, theirAfterForSim, sNext, 800).win : null;
      const ourPct = Math.round(100 * t.ours / Math.abs(t.base)), theirPct = Math.round(100 * t.theirs / Math.abs(t.tb));
      const watch = [...t.gt].filter((x) => x.inj !== 'ACTIVE' || (L7MIN[x.n] != null && L7MIN[x.n] < x.s[40] - 3)).map((x) => x.inj !== 'ACTIVE' ? `${x.n} is ${x.inj.replace(/_/g, ' ').toLowerCase()}` : `${x.n}'s minutes are down lately (${f1(L7MIN[x.n])})`);
      const lines = [
        `You give: ${t.gv.map(descP).join(' and ')}.`,
        `You get: ${t.gt.map(descP).join(' and ')}.`,
        `Per game for you${t.addMe?.length ? ' (including the free-agent pickup)' : ''}: ${catDelta(t.gv, [...t.gt, ...(t.addMe?.length ? [FILL[id]] : [])], punts)}. Only your best 10 play each day, so bench players who rarely start count for little.`,
        (t.lgBefore != null ? `Simulated ${t.lgWhen || 'next week'} against every other team: you'd win ${t.lgBefore}% → ${t.lgAfter}% of matchups.` : '') + (nextBase != null ? ` Vs your actual next opponent, ${names[oNext]}: ${nextBase}% → ${nextAfter}%.` : ''),
        `Production over the next two weeks (best 10 players each day, in this team's build): ${ourPct >= 0 ? '+' : ''}${ourPct}% for you.`,
        `Why ${other} might say yes: ` + (theirPct >= 0 ? `it helps them too (${theirPct >= 0 ? '+' : ''}${theirPct}% production in their build${PUN[t.Bid].length ? ', which punts ' + PUN[t.Bid].join(' and ') : ''})` : `their production barely changes (${theirPct}%)`) + `, and by draft position and current rank they get the bigger names (about +${Math.round(100 * t.perceived)}% in value). Per game they'd get ${catDelta([...t.gt, ...(t.cutThem.length ? [] : [])], [...t.gv, ...(t.addThem?.length ? [FILL[t.Bid]] : [])], PUN[t.Bid])}.`,
        ...(t.cutMe.length ? [`Roster: you'd drop ${t.cutMe.join(', ')} to make room.`] : []),
        ...(t.addMe?.length ? [`Roster: the open spot goes to the best free agent, ${t.addMe.join(', ')} (counted in the numbers above).`] : []),
        ...(t.cutThem.length ? [`They'd need to drop ${t.cutThem.join(', ')}.`] : []),
        ...(watch.length ? [`Watch: ${watch.join('; ')}.`] : []),
      ];
      const cmp = { give: [...t.gv.map((x) => statPack(x, 'trade')), ...t.cutMe.map((n) => byName(n)).filter(Boolean).map((x) => statPack(x, 'drop'))],
        get: [...t.gt.map((x) => statPack(x, 'trade')), ...(t.addMe || []).map((n) => byName(n)).filter(Boolean).map((x) => statPack(x, 'add'))] };
      moves.push({ kind: 'Trade', move: `${gvN.join(' + ')} for ${gtN.join(' + ')} (${other})`, why: lines.join(' '), detail: lines, team_with: other, gain_pct: ourPct, their_pct: theirPct, next_before: nextBase, next_after: nextAfter, lg_before: t.lgBefore ?? null, lg_after: t.lgAfter ?? null, lg_when: t.lgWhen || null, weak: !!t.weak, cmp });
    });
    if (!deals.length && punts.length) { const pp = me.filter((x) => x.slot !== 13).map((x) => ({ x, w: punts.reduce((s, c) => s + W[c](x.s), 0) })).sort((a, b) => b.w - a.w)[0];
      if (pp && pp.w >= 1) moves.push({ kind: 'Trade', move: `Sell ${pp.x.n}'s ${punts.join(' and ')}`, why: `About ${pp.w.toFixed(1)} of his value per game comes from ${punts.join(' and ')}, which this build punts. A team that needs ${punts.join('/')} should value him more; ask for help in ${CAT.filter((c) => !punts.includes(c) && rk[CAT.indexOf(c)] >= 7).join(', ') || 'the weakest contested category'}.` }); }
    const st2 = roster.find((r) => r.trend === 'up' && r.value >= 2); if (st2 && !deals.length) moves.push({ kind: 'Trade', move: `Watch ${st2.player} as a sell-high piece`, why: `He's at ${st2.value_l15 > 0 ? '+' : ''}${st2.value_l15} over the last 15 days vs ${st2.value > 0 ? '+' : ''}${st2.value} for the season. If the run continues, his ESPN rank will rise and he becomes a strong trade chip.` });
    moves.forEach((m, i) => { m.order = i + 1; m.id = 'm' + (i + 1); });
    const injured = me.filter((x) => x.inj !== 'ACTIVE');
    const injuries = [...injured.map((x, i) => ({ order: i + 1, player: x.n, status: x.inj === 'OUT' ? 'Out' : x.inj === 'DAY_TO_DAY' ? 'Day-to-day' : x.inj.replace(/_/g, ' ').toLowerCase(), note: x.slot === 13 ? 'On IR.' : (x.inj === 'OUT' ? (irFull ? 'Out; IR is full, so bench him on game days.' : 'Out, not on IR.') : 'Check before the lock.') })), { order: 99, player: 'Everyone else', status: 'Active', note: `No other players on ESPN's injury report (checked ${checked}).` }];
    const likely = matchup.filter((m) => m.plan === 'Likely').map((m) => m.category), toss = matchup.filter((m) => m.plan === 'Toss-up').map((m) => m.category), unl = matchup.filter((m) => m.plan === 'Unlikely').map((m) => m.category);
    const need = Math.max(0, 5 - likely.length);
    const dtd = injured.filter((x) => x.inj === 'DAY_TO_DAY');
    const nl = nextLockSp(); const nlDay = nl != null && SP(WEEK).includes(nl) ? DAYS[SP(WEEK).indexOf(nl)] : null;
    const today = [{ order: 1, label: 'Next lock', text: (nl != null ? `${myt(FIRST[nl], { weekday: 'short', day: 'numeric', month: 'short' })} MYT, the first tip of ${nlDay ? { Mon: 'Monday', Tue: 'Tuesday', Wed: 'Wednesday', Thu: 'Thursday', Fri: 'Friday', Sat: 'Saturday', Sun: 'Sunday' }[nlDay.slice(0, 3)] : 'the next day'}'s US games. Adds, drops and lineups for that day must be set before then.` : 'The next day\'s first tip.') + (dtd.length ? ' Check ' + dtd.map((x) => x.n).join(', ') + ' before it.' : '') },
      { order: 2, label: 'This week', text: `Week ${WEEK} vs ${on}: about ${w4.win}%.${scoreTxt} Likely wins: ${likely.join(', ') || 'none'}.${toss.length ? ' Coin flips: ' + toss.join(', ') + '.' : ''}` },
      { order: 3, label: 'Adds', text: `${used} of 4 used this week. ${left} left.` },
      { order: 4, label: 'Do now', text: doNow },
      { order: 5, label: light.day.slice(0, 3), text: `Lightest day: ${light.you_games} players, ${light.you_open} open slots. Best day for a streamer.` },
      { order: 6, label: 'Every day', text: 'Check injuries and depth charts before the first tip.' }];
    const closest = matchup.filter((m) => m.plan === 'Toss-up').sort((a, b) => Math.abs(50 - a.win_pct) - Math.abs(50 - b.win_pct));
    const matchnotes = [{ order: 1, label: 'Matchup', text: `Week ${WEEK} (${DATES[WEEK]}) vs ${on} (${rec(opp)}).${scoreTxt}` }, { order: 2, label: 'Win chance', text: `About ${w4.win}% with the current roster.` }, { order: 3, label: 'Games', text: `${tn}: ${cnt.join(', ')} players Mon–Sun. ${on}: ${ocnt.join(', ')}.` }, { order: 4, label: 'Closest', text: closest.length ? closest.map((m) => `${m.category} (${m.win_pct}%)`).join(', ') + `. Need ${need} of these on top of the likely wins.` : 'No coin-flip categories this week.' }];
    const ork = RANKS[on]; const oStrong = CAT.filter((c, i) => ork[i] <= 3), oWeak = CAT.filter((c, i) => ork[i] >= 10);
    const oOpen = daygrid.filter((x) => x.opp_open >= 5).map((x) => x.day.slice(0, 3)); const big = daygrid.filter((x) => x.edge <= -3).map((x) => x.day.slice(0, 3));
    const oInj = om.filter((x) => x.inj !== 'ACTIVE').map((x) => x.n + ' (' + (x.inj === 'OUT' ? 'out' : 'day-to-day') + ')');
    const opponent = [{ kind: 'Expect', label: `${on}'s schedule`, text: oOpen.length ? `They have 5+ open slots on ${oOpen.join(', ')}, so expect streamers there.` : 'They have few open slots, so expect few streamers.' },
      { kind: 'Expect', label: 'Their strengths', text: `Season ranks: strong in ${oStrong.join(', ') || 'nothing in the top 3'}; weak in ${oWeak.join(', ') || 'nothing in the bottom 3'}.${oInj.length ? ' Injured: ' + oInj.join(', ') + '.' : ''}` },
      ...(big.length ? [{ kind: 'Expect', label: 'Their big days', text: `${on} has 3+ more counted games than ${tn} on ${big.join(', ')}.` }] : []),
      { kind: 'Defend', label: 'Swing categories', text: closest.length ? `Focus on ${closest.slice(0, 3).map((m) => m.category).join(', ')}; pick streamers who help those.` : 'The likely wins should hold; protect them with full lineups.' },
      { kind: 'Defend', label: 'Light days', text: `Fill open slots on ${daygrid.filter((x) => x.you_open >= 4).map((x) => x.day.slice(0, 3)).join(', ') || 'any light day'} to match their games.` },
      { kind: 'Defend', label: 'Ignore', text: punts.length ? `Don't chase ${punts.join(' or ')}; this build punts ${punts.length > 1 ? 'them' : 'it'}.` : 'No punted categories; contest all nine.' }].map((x, i) => ({ ...x, order: i + 1 }));
    const top = roster.filter((r) => r.value != null).slice(0, 3).map((r) => short(r.player));
    const strong = CAT.filter((c, i) => rk[i] <= 3 && !punts.includes(c));
    const strategy = [{ order: 1, label: 'Build', text: punts.length ? `Claude's read of the roster: punt ${punts.join(' and ')} (season ranks ${punts.map((c) => rk[CAT.indexOf(c)]).join(' and ')} of 12). Core: ${top.join(', ')}.` : `Balanced: no category ranks 10th or worse. Core: ${top.join(', ')}.` },
      { order: 2, label: 'Strengths', text: `Top-3 categories so far: ${strong.join(', ') || 'none'}.` },
      { order: 3, label: 'Path to 5', text: `This week: ${likely.join(', ') || 'none'} likely${toss.length ? ', plus ' + need + ' of ' + toss.join(', ') : ''}.` },
      { order: 4, label: 'Concede', text: punts.length ? punts.join(' and ') + (unl.filter((c) => !punts.includes(c)).length ? '; also ' + unl.filter((c) => !punts.includes(c)).join(', ') + ' this week' : '') + '.' : (unl.join(', ') || 'Nothing') + '.' },
      { order: 5, label: 'Adds', text: `${left} left this week. Pick up by counted minutes in open slots, and swap mid-week when a player's games run out.` },
      { order: 6, label: 'Lineup', text: lineup.some((l) => l.sit.startsWith('Bench')) ? 'Some days have more than 10 players; see the lineup plan for who sits.' : 'No day has more than 10 players; start everyone who plays.' }];
    const outlook = [WEEK, WEEK + 1, WEEK + 2, WEEK + 3, WEEK + 4].map((w, i) => { const o = oppOf(id, w); const base = { order: i + 1, week: w, dates: DATES[w] || '', opponent: names[o], record: rec(o) };
      const sps = WEEKS[w] ? SP(w) : null; const known = sps && sps.reduce((s, sp) => s + Object.values(g).reduce((a, t) => a + (t[sp] || 0), 0), 0) > 60;
      if (!known) { const or = RANKS[names[o]]; return { ...base, your_games: null, opp_games: null, win_pct: null, you_win: CAT.filter((c, j) => !punts.includes(c) && rk[j] + 3 <= or[j]).join(', ') || '—', they_win: CAT.filter((c, j) => or[j] + 3 <= rk[j]).join(', ') || '—', note: 'NBA schedule not final yet; forecast later.' }; }
      const r = w === WEEK ? w4 : sim(me, R[o], sps, 2000); const gm = (Rr) => sps.reduce((s, sp) => s + Math.min(10, Rr.filter((x) => g[x.pt]?.[sp] && x.p > 0).length), 0);
      return { ...base, your_games: gm(me), opp_games: gm(R[o]), win_pct: r.win, you_win: CAT.filter((c, j) => r.cats[j] >= 65).join(', ') || '—', they_win: CAT.filter((c, j) => r.cats[j] <= 35).join(', ') || '—', note: w === WEEK ? 'This week.' : r.win >= 65 ? 'Favored.' : r.win <= 35 ? 'Underdog.' : 'Toss-up.', _cats: w === WEEK + 1 ? r.cats : undefined }; });
    const o5 = oppOf(id, WEEK + 1); const s5 = SP(WEEK + 1); const c5 = outlook[1]._cats || new Array(9).fill(50); const pm5 = proj(me, s5), po5 = proj(R[o5], s5); delete outlook[1]._cats;
    const nextweek = CAT.map((c, i) => ({ category: c, order: i + 1, plan: plan(c5[i], punts.includes(c)), you_proj: pm5[i], opp_proj: po5[i], win_pct: c5[i] }));
    const nw = outlook[1];
    const profiles = d.teams.filter((t) => t.id !== id).map((t) => { const n2 = names[t.id]; const r2 = RANKS[n2]; const theyNeed = CAT.filter((c, i) => rk[i] <= 4 && r2[i] >= 8); const theySpare = CAT.filter((c, i) => !punts.includes(c) && rk[i] >= 7 && r2[i] <= 4);
      return { team: n2, record: rec(t.id), strong: CAT.filter((c, i) => r2[i] <= 3).join(', ') || '—', weak: CAT.filter((c, i) => r2[i] >= 10).join(', ') || '—', they_need: theyNeed.join(', ') || '—', they_spare: theySpare.join(', ') || '—', fit: theyNeed.length && theySpare.length ? 'Good' : theyNeed.length || theySpare.length ? 'Some' : 'Low' }; })
      .sort((a, b) => ({ Good: 0, Some: 1, Low: 2 }[a.fit] - { Good: 0, Some: 1, Low: 2 }[b.fit])).map((r, i) => ({ order: i + 1, ...r }));
    // News: this team's players first, then league-wide items, 5 to 10 in all
    const onTeam = new Set(me.map((x) => x.n)); const mineN = NEWS.filter((n) => (n.p || []).some((p) => onTeam.has(p)));
    const pool = [...mineN, ...NEWS.filter((n) => !mineN.includes(n)), ...GEN];
    const news = pool.slice(0, Math.max(5, Math.min(10, mineN.length + 6))).map((n, i) => ({ order: i + 1, source: n.source, headline: n.headline, verdict: n.verdict, take: n.take, detail: n.detail || '', yours: mineN.includes(n) }));
    // Plain-language reasons for the win chances
    const list = (a) => a.length > 1 ? a.slice(0, -1).join(', ') + ' and ' + a.at(-1) : a[0] || '';
    const restIdx = s4.map((sp, i) => sp >= FROM ? i : -1).filter((i) => i >= 0);
    const gLeft = restIdx.reduce((s, i) => s + Math.min(10, cnt[i]), 0), oLeft = restIdx.reduce((s, i) => s + Math.min(10, ocnt[i]), 0);
    const unlC = unl.filter((c) => !punts.includes(c));
    const outKey = (Rr) => Rr.filter((x) => x.inj === 'OUT').sort((a, b) => b.v - a.v).slice(0, 2).map((x) => x.n);
    const myOut = outKey(me), oppOut = outKey(om);
    const why_now = [scoreTxt ? `${bMe.w > bMe.l ? 'Leading' : bMe.w < bMe.l ? 'Trailing' : 'Tied'} ${bMe.w}–${bMe.l}${bMe.t ? '–' + bMe.t : ''}.` : '',
      likely.length ? `Likely wins: ${list(likely)}.` : 'No safe categories yet.',
      unlC.length ? `Likely losses: ${list(unlC)}.` : '',
      toss.length ? `Coin flips: ${list(toss)}.` : '',
      restIdx.length ? `${gLeft} player-games left vs their ${oLeft}.` : '',
      myOut.length ? `Out: ${list(myOut)}.` : ''].filter(Boolean).join(' ');
    const nxC = (p) => CAT.filter((c, i) => !punts.includes(c) && p(c5[i]));
    const o5R = R[o5]; const o5Out = outKey(o5R);
    const why_next = [nxC((w) => w >= 65).length ? `Should win ${list(nxC((w) => w >= 65))}.` : 'No clear category edges.',
      nxC((w) => w <= 35).length ? `Should lose ${list(nxC((w) => w <= 35))}.` : '',
      nw.your_games != null ? `${nw.your_games} player-games vs their ${nw.opp_games}.` : '',
      o5Out.length ? `${names[o5]} is missing ${list(o5Out)}.` : ''].filter(Boolean).join(' ');
    // ---- Scouting report: strengths, weaknesses, who carries, who doesn't, and how to improve
    const ordN = (n) => n + (n % 10 === 1 && n !== 11 ? 'st' : n % 10 === 2 && n !== 12 ? 'nd' : n % 10 === 3 && n !== 13 ? 'rd' : 'th');
    const ri = (c) => rk[CAT.indexOf(c)];
    const rkTxt = (c) => `${c} (${ordN(ri(c))})`;
    const catTxt = (c, a) => ({ PTS: f1(a[0]) + ' pts', REB: f1(a[6]) + ' reb', AST: f1(a[3]) + ' ast', STL: f1(a[2]) + ' stl', BLK: f1(a[1]) + ' blk', '3PM': f1(a[17]) + ' 3PM', TO: f1(a[11]) + ' TO', 'FG%': (a[14] ? (a[13] / a[14]).toFixed(3).replace(/^0/, '') : '—') + ' FG% on ' + f1(a[14]) + ' shots', 'FT%': (a[16] ? (a[15] / a[16]).toFixed(3).replace(/^0/, '') : '—') + ' FT% on ' + f1(a[16]) + ' attempts' }[c]);
    const contested = CAT.filter((c) => !punts.includes(c));
    const sStrong = contested.filter((c) => ri(c) <= 4).sort((a, b) => ri(a) - ri(b));
    const sWeak = contested.filter((c) => ri(c) >= 8).sort((a, b) => ri(b) - ri(a));
    const sMid = contested.filter((c) => ri(c) >= 5 && ri(c) <= 7);
    const healthyNow = me.filter((x) => x.slot !== 13 && x.inj !== 'OUT' && (x.s[40] || 0) >= 12);
    const contrib = (x) => contested.map((c) => [c, W[c](x.s)]).sort((a, b) => b[1] - a[1]);
    const totPos = me.filter((x) => x.slot !== 13).reduce((s, x) => s + Math.max(0, x.v), 0) || 1;
    const carryRow = (x) => { const top3 = contrib(x).filter((p) => p[1] > 0.3).slice(0, 3).map((p) => p[0]); const sh = Math.round(100 * Math.max(0, x.v) / totPos);
      return { player: x.n, pid: x.raw.id, nba: abbr[x.pt], value: f1(x.v), share: sh, line: top3.map((c) => catTxt(c, x.s)).join(' · '), why: `${f1(x.s[40])} minutes a night. Gives this team the most in ${list(top3) || 'volume'}, about ${sh}% of the roster's positive value in this build${x.slot === 13 ? ' (on IR right now, so the team is playing without him)' : x.inj !== 'ACTIVE' ? ' (currently ' + x.inj.replace(/_/g, ' ').toLowerCase() + ')' : ''}.` }; };
    const carry = me.slice().sort((a, b) => b.v - a.v).slice(0, 2).map(carryRow);
    const dragX = healthyNow.filter((x) => (split(x.raw, '00' + SEASON)?.gp || 0) >= 3).sort((a, b) => a.v - b.v)[0];
    const restSp = rest, nextSp = WEEKS[WEEK + 1] ? SP(WEEK + 1) : [];
    const gl = (pt, sps) => sps.filter((sp) => g[pt]?.[sp]).length;
    const faPool = fa.filter((e) => e.status === 'FREEAGENT' && ['ACTIVE', 'DAY_TO_DAY'].includes(e.player.injuryStatus) && !AVOID.has(e.player.fullName)).map((e) => { const p = e.player; const s = split(p, '00' + SEASON), l7 = split(p, '01' + SEASON); if (!s || s.gp < 3) return null; const m0 = l7 && l7.gp ? l7.a[40] : s.a[40]; const m = EXPMIN[p.id] ?? m0; if (!(m >= 21)) return null; const ln = line(p);
      return { n: p.fullName, pt: p.proTeamId, inj: p.injuryStatus, slot: 0, s: ln, v: val(ln, punts), p: play[p.injuryStatus] ?? 0.5, raw: p, m, gl: gl(p.proTeamId, restSp), gn: gl(p.proTeamId, nextSp) }; }).filter(Boolean);
    const faTxt = (f, extra) => `${f.n} (${abbr[f.pt]}, ${Math.round(f.m)} min${extra ? ', ' + extra : ''}, ${f.gl} game${f.gl === 1 ? '' : 's'} left)`;
    const vTxt = (v) => { const r = Math.round(v * 10) / 10; return 'value ' + (r > 0 ? '+' : r < 0 ? '−' : '') + Math.abs(r).toFixed(1); };
    const drag = dragX ? (() => { const bad = contrib(dragX).filter((p) => p[1] < -0.2).reverse().slice(0, 2).map((p) => p[0]); const rep = faPool.filter((f) => f.v > dragX.v + 0.5).sort((a, b) => b.v - a.v)[0];
      return { player: dragX.n, pid: dragX.raw.id, nba: abbr[dragX.pt], value: f1(dragX.v), line: (bad.length ? bad : contrib(dragX).slice(-2).map((p) => p[0])).map((c) => catTxt(c, dragX.s)).join(' · '), why: `${f1(dragX.s[40])} minutes a night but the lowest value of the healthy regulars in this build (${dragX.v > 0 ? '+' : ''}${f1(dragX.v)})${bad.length ? `; he hurts ${list(bad)}` : ''}.${rep ? ` ${rep.n} (${abbr[rep.pt]}) is a free agent rated ${rep.v > 0 ? '+' : ''}${f1(rep.v)}.` : ' No free agent is clearly better, so he can stay as a bench body.'}` }; })() : null;
    const tips = [];
    // 1) Schedule streams: NBA teams with the most games left this week (and next week)
    const teamGames = (sps) => Object.keys(abbr).map((pt) => ({ pt: +pt, n: gl(+pt, sps) })).filter((t) => t.pt > 0);
    if (restSp.length) { const tg = teamGames(restSp); const mx = Math.max(...tg.map((t) => t.n)), mn = Math.min(...tg.map((t) => t.n));
      const busy = tg.filter((t) => t.n === mx).map((t) => abbr[t.pt]); const quiet = tg.filter((t) => t.n === mn).map((t) => abbr[t.pt]);
      const picks = faPool.filter((f) => f.gl === mx).sort((a, b) => b.v - a.v).slice(0, 3);
      const mineQuiet = me.filter((x) => x.slot !== 13 && x.inj !== 'OUT' && gl(x.pt, restSp) <= Math.max(1, mn) && x.v < 2).map((x) => x.n);
      if (mx > mn) tips.push({ label: 'Stream by schedule', hot: true, text: `Most games left this week: ${list(busy.slice(0, 8))} (${mx} each)${quiet.length <= 8 ? `; fewest: ${list(quiet)} (${mn})` : ''}. More games means more counted minutes, so stream from the busy teams.${picks.length ? ' Free agents on those teams who fit this build: ' + picks.map((f) => faTxt(f, vTxt(f.v))).join('; ') + '.' : ''}${mineQuiet.length ? ` Your players with few games left: ${list(mineQuiet)}. Swap one of them first.` : ''}` }); }
    if (nextSp.length) { const tg = teamGames(nextSp); const known = tg.reduce((s, t) => s + t.n, 0) > 60; if (known) { const mx = Math.max(...tg.map((t) => t.n)); const busy = tg.filter((t) => t.n === mx).map((t) => abbr[t.pt]);
      const picks = faPool.filter((f) => f.gn === mx).sort((a, b) => b.v - a.v).slice(0, 2);
      tips.push({ label: `Plan for week ${WEEK + 1}`, hot: true, text: `Teams with ${mx} games next week: ${list(busy.slice(0, 10))}. Line up a pickup from them for Monday${picks.length ? ', e.g. ' + picks.map((f) => `${f.n} (${abbr[f.pt]}, ${Math.round(f.m)} min)`).join(' or ') : ''}.` }); } }
    // 1b) Depth chart: free agents (and your own players) picking up minutes because a teammate is out
    { const fillIns = faPool.filter((f) => (MINNOTE[f.raw.id] || '').includes('min expected')).sort((a, b) => (b.v + 3) * Math.max(1, b.gl) - (a.v + 3) * Math.max(1, a.gl)).slice(0, 3);
      const mineUp = me.filter((x) => x.slot !== 13 && (MINNOTE[x.raw.id] || '').includes('min expected')).map((x) => `${x.n} (${MINNOTE[x.raw.id]})`);
      const mineDown = me.filter((x) => x.slot !== 13 && (MINNOTE[x.raw.id] || '').startsWith('role shrinking')).map((x) => `${x.n} (${MINNOTE[x.raw.id].replace('role shrinking: ', '')})`);
      if (fillIns.length || mineUp.length || mineDown.length) tips.push({ label: 'Depth chart', hot: fillIns.length > 0, text: [
        fillIns.length ? `Free agents getting extra minutes because a teammate is out: ${fillIns.map((f) => `${f.n} (${abbr[f.pt]}, ${MINNOTE[f.raw.id]}, ${vTxt(f.v)}, ${f.gl} game${f.gl === 1 ? '' : 's'} left)`).join('; ')}. Their projections already include the extra minutes; drop them when the starter returns.` : '',
        mineUp.length ? `Your players gaining from injuries: ${list(mineUp)}. Start them while it lasts.` : '',
        mineDown.length ? `Minutes falling: ${list(mineDown)}.` : ''].filter(Boolean).join(' ') }); }
    // 2) Category streams: help the weak or swing categories that aren't punted
    const KEY = { PTS: 0, REB: 6, AST: 3, STL: 2, BLK: 1, '3PM': 17 };
    const toss2 = matchup.filter((m) => m.plan === 'Toss-up').map((m) => m.category);
    const target = [...new Set([...toss2, ...sWeak, ...sMid])].filter((c) => c !== 'TO').slice(0, 3);
    const catPick = (c) => faPool.filter((f) => f.gl > 0 || !restSp.length).map((f) => ({ f, k: KEY[c] != null ? f.s[KEY[c]] : W[c](f.s) })).sort((a, b) => b.k - a.k).slice(0, 2).map((x) => x.f);
    target.forEach((c) => { const ps = catPick(c); if (!ps.length) return;
      const why = toss2.includes(c) ? `a coin flip this week (${matchup.find((m) => m.category === c).win_pct}%)` : `ranked ${ordN(ri(c))} of 12 so far`;
      tips.push({ label: `Stream for ${c}`, hot: true, text: `${c} is ${why}. Best free agents for it: ${ps.map((f) => faTxt(f, catTxt(c, f.s))).join('; ')}.` }); });
    // 3) Roster, punts and trades
    if (drag && dragX) { const rep = faPool.filter((f) => f.v > dragX.v + 0.5).sort((a, b) => (b.v + 3) * Math.max(1, b.gl) - (a.v + 3) * Math.max(1, a.gl))[0];
      if (rep) tips.push({ label: 'Upgrade the bench', text: `Swap ${dragX.n} (${vTxt(dragX.v)}) for ${faTxt(rep, vTxt(rep.v))}.` }); }
    tips.push({ label: 'Punts', text: punts.length ? `Punting ${list(punts.map(rkTxt))}. Don't spend adds on them.${punts.some((c) => ri(c) <= 8) ? ` ${punts.filter((c) => ri(c) <= 8).join(' and ')} is still mid-pack, so it can be won in a light week without trying.` : ''}` : `No punt: nothing ranks 10th or worse. ${sWeak.length ? `If one category keeps losing, ${sWeak[0]} is the natural punt.` : 'Keep contesting all nine.'}` });
    const firstDeal = moves.find((m) => m.kind === 'Trade' && m.gain_pct != null);
    if (firstDeal) tips.push({ label: 'Trade idea', text: `${firstDeal.move}: about +${firstDeal.gain_pct}% production over the next two weeks. Details on the Trades tab.` });
    const place = [...standings].sort((a, b) => (b.W + b.T / 2) - (a.W + a.T / 2) || b.cat_pct - a.cat_pct).findIndex((s) => s.team === tn) + 1;
    const scout = {
      summary: [`${tn} is ${rec(id)} (${ordN(place)} of 12).`,
        sStrong.length ? `Built on ${list(sStrong.map(rkTxt))}.` : 'No category in the top 4 yet.',
        sWeak.length ? `Weak spots: ${list(sWeak.map(rkTxt))}.` : '',
        sMid.length ? `Middle of the pack: ${list(sMid.map(rkTxt))}.` : '',
        punts.length ? `Punting ${list(punts)}.` : 'Playing all nine categories.',
        carry[0] ? `${carry[0].player} carries the load.` : ''].filter(Boolean).join(' '),
      strengths: sStrong.map((c) => ({ cat: c, rank: ri(c) })), weaknesses: sWeak.map((c) => ({ cat: c, rank: ri(c) })), middle: sMid.map((c) => ({ cat: c, rank: ri(c) })), punts: punts.map((c) => ({ cat: c, rank: ri(c) })),
      carry, drag, tips: tips.map((t, i) => ({ order: i + 1, ...t })) };
    // ---- Predicted stats "with suggested adds": greedy, up to 2 pickups that each raise this week's win chance by 2+ points
    const ACTIVE_MAX = 14; let cur = me.filter((x) => x.slot !== 13); const addLog = []; const winBefore = restSp.length ? sim(cur, om, restSp, 1200, bMe, bOpp).win : null; let winNow = winBefore;
    const left4 = (x) => (x.v + 3) * x.p * gl(x.pt, restSp);
    // First, bring back anyone sitting in IR who is no longer listed out (no add needed, just a drop)
    for (const x of me.filter((y) => y.slot === 13 && y.inj !== 'OUT')) {
      const back = { ...x, slot: 0, p: play[x.inj] ?? 0.5 }; const dropC = cur.length >= ACTIVE_MAX ? cur.filter((y) => y.inj !== 'OUT').sort((a, b) => a.v - b.v)[0] : null;
      if (cur.length >= ACTIVE_MAX && !dropC) continue; cur = [...cur.filter((y) => y !== dropC), back];
      winNow = restSp.length ? sim(cur, om, restSp, 1200, bMe, bOpp).win : null; addLog.push({ add: x.n, nba: abbr[x.pt], drop: dropC ? dropC.n : null, games: gl(x.pt, restSp), win: winNow, ir: true }); }
    if (restSp.length) for (let k = 0; k < Math.min(2, left); k++) {
      const cands = faPool.filter((f) => f.gl > 0 && !cur.some((x) => x.n === f.n)).sort((a, b) => (b.v + 3) * b.gl - (a.v + 3) * a.gl).slice(0, 5);
      // only fringe players (season value under +0.5 in this build) are dropped for a streamer
      const dropC = cur.length >= ACTIVE_MAX ? cur.filter((x) => !addLog.some((a) => a.add === x.n) && x.v < 0.5 && x.slot !== 13 && (ADP[x.n] ?? 170) >= 120 && (CR[x.n] ?? 250) > 120).sort((a, b) => left4(a) - left4(b))[0] : null;
      if (cur.length >= ACTIVE_MAX && !dropC) break;
      let best = null; for (const f of cands) { const r2 = [...cur.filter((x) => x !== dropC), f]; const w = sim(r2, om, restSp, 1200, bMe, bOpp).win; if (!best || w > best.w) best = { f, w, r2 }; }
      if (!best || best.w < winNow + 1) break;
      addLog.push({ add: best.f.n, nba: abbr[best.f.pt], drop: dropC ? dropC.n : null, games: best.f.gl, win: best.w }); cur = best.r2; winNow = best.w; }
    predicted.with_adds = { moves: addLog, win_before: winBefore, win_after: winNow, adds_left: left, you: predRows(cur) };
    const sumMin = (rows) => rows.reduce((s, r) => s + (r.min || 0), 0);
    predicted.min_you = sumMin(predicted.you); predicted.min_opp = sumMin(predicted.opp); predicted.min_adds = sumMin(predicted.with_adds.you);
    const logo = d.teams.find((t) => t.id === id).logo || '';
    return { team: tn, slug: slug(tn), logo, why_now, why_next, record: rec(id), punts, nextweek_title: `Forecast: week ${WEEK + 1} vs ${names[o5]} (${DATES[WEEK + 1] || ''}): about ${nw.win_pct ?? '—'}%`, nextweek_note: `Early forecast with the current roster. Likely wins: ${nextweek.filter((x) => x.plan === 'Likely').map((x) => x.category).join(', ') || 'none'}; likely losses: ${nextweek.filter((x) => x.plan === 'Unlikely').map((x) => x.category).join(', ') || 'none'}. Rosters will change; this refreshes each update.`,
      today, moves, injuries, matchnotes, matchup, predicted, scout, daygrid, lineup, opponent, strategy, outlook, nextweek, roster, waivers: wv, profiles, news };
  };

  const files = { 'league/ranks': ranks, 'league/teamstats': teamstats, 'league/standings': standings, 'league/txns': txns, 'league/perminute': perminute };
  if (opts.quote) files['league/quote'] = [opts.quote];
  // Home-page news (NBA and fantasy), passed straight through
  if (opts.homeNews) files['league/homenews'] = [...(opts.homeNews.nba || []).map((n, i) => ({ ...n, group: 'nba', order: i + 1 })), ...(opts.homeNews.fantasy || []).map((n, i) => ({ ...n, group: 'fantasy', order: 100 + i + 1 }))];
  // Team logos: custom uploads on ESPN need a signed-in viewer, so embed a small copy; public files keep their URL
  const logoOf = async (u) => {
    if (!u || /\.svg(\?|$)/i.test(u)) return u || '';
    try { const r = await fetch(u, { credentials: u.includes('fantasy.espn.com') ? 'include' : 'omit' }); if (!r.ok) return u;
      const bm = await createImageBitmap(await r.blob()); const S = 96, c = new OffscreenCanvas(S, S), x = c.getContext('2d'); const k = Math.max(S / bm.width, S / bm.height);
      x.drawImage(bm, (S - bm.width * k) / 2, (S - bm.height * k) / 2, bm.width * k, bm.height * k);
      const b = await c.convertToBlob({ type: 'image/png' }); return await new Promise((res) => { const fr = new FileReader(); fr.onload = () => res(fr.result); fr.readAsDataURL(b); });
    } catch (e) { return u; } };
  const LOGO = {}; for (const t of d.teams) LOGO[t.id] = await logoOf(t.logo);
  // League info for the front page
  const st = (await F(B + '?view=mSettings')).settings;
  const SLOTN = { 0: 'PG', 1: 'SG', 2: 'SF', 3: 'PF', 4: 'C', 5: 'G', 6: 'F', 11: 'UTIL', 12: 'Bench', 13: 'IR' };
  const slots = Object.entries(st.rosterSettings?.lineupSlotCounts || {}).filter(([k, n]) => n > 0 && SLOTN[k]).map(([k, n]) => (n > 1 ? n + '× ' : '') + SLOTN[k]);
  const STATN = { 0: 'PTS', 6: 'REB', 3: 'AST', 2: 'STL', 1: 'BLK', 17: '3PM', 11: 'TO', 19: 'FG%', 20: 'FT%' };
  files['league/info'] = [{ order: 1, name: st.name, size: st.size, scoring: st.scoringSettings?.scoringType === 'H2H_MOST_CATEGORIES' ? 'Head-to-head, most categories' : st.scoringSettings?.scoringType,
    cats: CAT.filter((c) => (st.scoringSettings?.scoringItems || []).some((i) => STATN[i.statId] === c)), weeks: st.scheduleSettings?.matchupPeriodCount, playoff_teams: st.scheduleSettings?.playoffTeamCount,
    draft: st.draftSettings?.type === 'SNAKE' ? 'Snake draft' : st.draftSettings?.type, draft_date: st.draftSettings?.date ? new Date(st.draftSettings.date + 8 * 3600e3).toISOString().slice(0, 10) : null,
    slots: slots.join(', '), lock: st.rosterSettings?.lineupLocktimeType === 'INDIVIDUAL_GAME' ? 'Each player locks at his own game’s tip-off' : 'Daily', adds: opts.addsPerWeek || 4,
    current_week: WEEK, teams: standings.map((s) => { const t = d.teams.find((x) => names[x.id] === s.team); return { team: s.team, slug: slug(s.team), logo: (t && LOGO[t.id]) || '', record: s.record, rank: s.order }; }) }];
  for (const t of d.teams) files['teams/' + slug(names[t.id])] = team(t.id);
  window.SITEFILES = files;
  return { teams: d.teams.length, punts: Object.fromEntries(d.teams.map((t) => [names[t.id], PUN[t.id].join('+') || 'none'])), bytes: JSON.stringify(files).length };
};
window.SENDSITE = () => { location.href = 'http://localhost:8765/receive.html#' + encodeURIComponent(JSON.stringify({ files: window.SITEFILES })); };
