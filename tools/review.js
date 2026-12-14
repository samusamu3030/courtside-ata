// After-action reviews: a look back at each finished week for every team.
// Run in a browser tab at https://lm-api-reads.fantasy.espn.com/... (signed in to ESPN), then:
//   await REVIEW({ weeks: [1,2,3,4,5,6,7,8] });  SENDREVIEW();
// It reads each day's real lineups and box scores (view=mBoxscore), every transaction, and game logs
// for dropped and traded players, then writes league/reviews, league/recap and league/tradebook.
window.REVIEW = async function (opts = {}) {
  const LEAGUE = 1945215376, SEASON = 2027;
  const B = `/apis/v3/games/fba/seasons/${SEASON}/segments/0/leagues/${LEAGUE}`;
  const F = (u, h) => fetch(u, { credentials: 'include', headers: h || {} }).then((r) => { if (r.status !== 200) throw new Error('HTTP ' + r.status + ' ' + u); return r.json(); });
  const CAT = ['PTS', 'REB', 'AST', 'STL', 'BLK', '3PM', 'TO', 'FG%', 'FT%'];
  const ESPNID = { PTS: 0, REB: 6, AST: 3, STL: 2, BLK: 1, '3PM': 17, TO: 11, 'FG%': 19, 'FT%': 20 };
  const K = [0, 6, 3, 2, 1, 17, 11, 13, 14, 15, 16];
  const W = { PTS: (a) => (a[0] - 12) / 6, REB: (a) => (a[6] - 4.5) / 2.8, AST: (a) => (a[3] - 2.7) / 2, STL: (a) => (a[2] - 0.9) / 0.45, BLK: (a) => ((a[1] || 0) - 0.5) / 0.55, '3PM': (a) => ((a[17] || 0) - 1.5), TO: (a) => -((a[11] || 0) - 1.5) / 1.2, 'FG%': (a) => ((a[13] || 0) - 0.47 * (a[14] || 0)) / 1.3, 'FT%': (a) => ((a[15] || 0) - 0.78 * (a[16] || 0)) / 0.9 };
  const SWING = { PTS: 20, REB: 8, AST: 5, STL: 2, BLK: 2, '3PM': 3, TO: 3, 'FG%': 0.01, 'FT%': 0.015 };
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  const f3 = (v) => v == null || isNaN(v) ? '—' : v.toFixed(3).replace(/^0/, '');
  const pool = async (items, n, fn) => { const out = []; let i = 0; await Promise.all(Array.from({ length: n }, async () => { while (i < items.length) { const k = i++; out[k] = await fn(items[k]); } })); return out; };
  const say = (s) => { window.REVSTATE = s; };

  // ---- league, schedule, settings
  say('settings');
  const set = (await F(B + '?view=mSettings')).settings;
  const ADDS = Math.round((set.acquisitionSettings?.matchupAcquisitionLimit || 0) * 7) || 4;
  const SLOTS = set.rosterSettings.lineupSlotCounts; const STARTS = Object.entries(SLOTS).filter(([k]) => +k !== 12 && +k !== 13).reduce((s, [, v]) => s + v, 0);
  const CUR = (await F(B + '?view=mStatus')).scoringPeriodId;
  const sch = await F(`/apis/v3/games/fba/seasons/${SEASON}?view=proTeamSchedules_wl`);
  const g = {}, abbr = {}, FIRST = {};
  for (const t of sch.settings.proTeams) { abbr[t.id] = t.abbrev; g[t.id] = {}; for (const [sp, arr] of Object.entries(t.proGamesByScoringPeriod || {})) { g[t.id][sp] = arr.length; for (const gm of arr) if (gm.date && (!FIRST[sp] || gm.date < FIRST[sp])) FIRST[sp] = gm.date; } }
  const d = await F(B + '?view=mTeam&view=mMatchup&view=mMatchupScore&view=mLiveScoring&view=mRoster&scoringPeriodId=' + CUR);
  const names = Object.fromEntries(d.teams.map((t) => [t.id, t.name.replace(/\s+/g, ' ').trim()]));
  const all = await F(`/apis/v3/games/fba/seasons/${SEASON}/players?view=players_wl`, { 'x-fantasy-filter': JSON.stringify({ filterActive: { value: true } }) });
  const pname = Object.fromEntries(all.map((p) => [p.id, p.fullName])), ppro = Object.fromEntries(all.map((p) => [p.id, p.proTeamId]));
  const picks = ((await F(B + '?view=mDraftDetail').catch(() => ({}))).draftDetail?.picks || []).filter((k) => k.playerId > 0);
  const DRAFTED = new Set(picks.map((k) => k.teamId + ':' + k.playerId)); const PICK = Object.fromEntries(picks.map((k) => [k.playerId, k]));
  const SPS = (w) => { const a = Math.max(1, 7 * w - 7), b = 7 * w - 1; const out = []; for (let s = a; s <= b; s++) out.push(s); return out; };
  const weekOf = (sp) => Math.floor((sp + 7) / 7) || 1;
  const usDate = (sp) => FIRST[sp] ? new Date(FIRST[sp]).toLocaleDateString('en-US', { timeZone: 'America/New_York', month: 'short', day: 'numeric' }) : '';
  const DN = (sp) => FIRST[sp] ? new Date(FIRST[sp]).toLocaleDateString('en-US', { timeZone: 'America/New_York', weekday: 'short' }) : 'Day ' + sp;
  const wkLabel = (w) => { const s = SPS(w); const a = usDate(s[0]), b = usDate(s.at(-1)); return `Week ${w} · ${a}–${a.split(' ')[0] === b.split(' ')[0] ? b.split(' ')[1] : b}`; };
  const WEEKS = (opts.weeks || []).length ? opts.weeks : Array.from({ length: weekOf(CUR) }, (_, i) => i + 1);
  const mOf = (w, id) => d.schedule.find((m) => m.matchupPeriodId == w && (m.home.teamId == id || m.away?.teamId == id));
  const oppOf = (w, id) => { const m = mOf(w, id); return m ? (m.home.teamId == id ? m.away?.teamId : m.home.teamId) : null; };
  const sideOf = (w, id) => { const m = mOf(w, id); return m && (m.home.teamId == id ? m.home : m.away); };

  // Category ranks (and punts) from matchup totals through week w
  const ranksThrough = (w) => {
    const tot = {}; for (const m of d.schedule.filter((m) => m.matchupPeriodId <= w)) for (const s of [m.home, m.away]) { const sb = s?.cumulativeScore?.scoreByStat; if (!sb) continue; const t = tot[s.teamId] ??= {}; for (const k of K) t[k] = (t[k] || 0) + (sb[k]?.score || 0); }
    const rows = d.teams.map((t) => { const x = tot[t.id] || {}; return { id: t.id, PTS: x[0] || 0, REB: x[6] || 0, AST: x[3] || 0, STL: x[2] || 0, BLK: x[1] || 0, '3PM': x[17] || 0, TO: x[11] || 0, 'FG%': x[14] ? x[13] / x[14] : 0, 'FT%': x[16] ? x[15] / x[16] : 0 }; });
    const R = {}; for (const r of rows) R[r.id] = {};
    for (const c of CAT) [...rows].sort((a, b) => c === 'TO' ? a[c] - b[c] : b[c] - a[c]).forEach((r, j) => { R[r.id][c] = j + 1; });
    return R;
  };
  const puntsOf = (R, id) => CAT.filter((c) => R[id][c] >= 10).sort((a, b) => R[id][b] - R[id][a]).slice(0, 2);
  const recordBefore = (w, id) => { let W_ = 0, L_ = 0, T_ = 0; for (let k = 1; k < w; k++) { const s = sideOf(k, id), o = sideOf(k, oppOf(k, id)); const m = mOf(k, id); if (!m || !s?.cumulativeScore) continue; if (m.winner === 'UNDECIDED') continue; const a = s.cumulativeScore.wins, b = s.cumulativeScore.losses; if (a > b) W_++; else if (a < b) L_++; else T_++; } return { W: W_, L: L_, T: T_, pct: (W_ + T_ / 2) / ((W_ + L_ + T_) || 1) }; };

  // ---- daily lineups and box scores
  const spList = [...new Set(WEEKS.flatMap(SPS))].filter((sp) => sp <= CUR);
  let done = 0;
  const BOX = Object.fromEntries((await pool(spList, 6, async (sp) => { const r = await F(B + '?view=mBoxscore&view=mMatchupScore&scoringPeriodId=' + sp).catch(() => null); say('box ' + (++done) + '/' + spList.length); return [sp, r]; })));
  const dayStat = (p, sp) => (p.stats || []).find((s) => s.scoringPeriodId == sp && s.statSplitTypeId == 5 && s.statSourceId == 0)?.stats;
  const played = (s) => s && ((s[42] || 0) > 0 || (s[40] || 0) > 0);
  const zOf = (a, punts) => CAT.filter((c) => !punts.includes(c)).reduce((s, c) => s + W[c](a), 0);

  // ---- transactions (whole season)
  say('transactions');
  const txs = []; const seen = new Set();
  await pool(Array.from({ length: CUR }, (_, i) => i + 1), 6, async (sp) => { const t = await F(B + '?view=mTransactions2&scoringPeriodId=' + sp).catch(() => ({})); for (const x of t.transactions || []) if (!seen.has(x.id) && x.status === 'EXECUTED') { seen.add(x.id); txs.push(x); } });
  const when = (x) => x.processDate || x.proposedDate;
  // The first day a move can count: the first scoring period whose first tip is after the move
  const effSp = (ms) => { for (let s = 1; s <= CUR + 30; s++) if (FIRST[s] && FIRST[s] > ms) return s; return CUR + 1; };
  const moves = txs.filter((x) => ['FREEAGENT', 'WAIVER'].includes(x.type)).map((x) => ({ team: x.teamId, at: when(x), sp: effSp(when(x)), add: x.items.find((i) => i.type === 'ADD')?.playerId, drop: x.items.find((i) => i.type === 'DROP')?.playerId })).filter((m) => m.add || m.drop);
  const lone = txs.filter((x) => x.type === 'ROSTER' && x.items.some((i) => i.type === 'DROP')).map((x) => ({ team: x.teamId, at: when(x), sp: effSp(when(x)), add: null, drop: x.items.find((i) => i.type === 'DROP').playerId }));
  // Trades: ESPN hides accepted-trade details here, so find players who changed teams overnight without a pickup
  const owner = {}; for (const sp of spList) { const o = owner[sp] = {}; for (const mm of BOX[sp]?.schedule || []) for (const s of [mm.home, mm.away]) for (const e of s?.rosterForCurrentScoringPeriod?.entries || []) o[e.playerId] = s.teamId; }
  const tradeMap = {}; let prevSp = null;
  for (const sp of spList) { if (!Object.keys(owner[sp]).length) continue; if (prevSp != null) for (const [pid, to] of Object.entries(owner[sp])) { const from = owner[prevSp][pid];
      if (from == null || from === to || moves.some((m) => m.team === to && m.add == pid && m.sp > prevSp - 1 && m.sp <= sp)) continue;
      const key = sp + ':' + [from, to].sort().join('-'); (tradeMap[key] ??= { at: FIRST[sp], sp, items: [] }).items.push({ playerId: +pid, fromTeamId: from, toTeamId: to }); }
    prevSp = sp; }
  const trades = Object.values(tradeMap);

  // ---- game logs for dropped and traded players
  say('game logs');
  const need = [...new Set([...moves, ...lone].map((m) => m.drop).concat(trades.flatMap((t) => t.items.map((i) => i.playerId))).filter(Boolean))];
  const LOG = {};
  for (let i = 0; i < need.length; i += 50) {
    const f = { players: { filterIds: { value: need.slice(i, i + 50) }, filterStatsForSplitTypeIds: { value: [5] }, filterStatsForSourceIds: { value: [0] }, filterStatsForTopScoringPeriodIds: { value: 120, additionalValue: ['00' + SEASON] } } };
    const k = await F(B + '?view=kona_playercard', { 'x-fantasy-filter': JSON.stringify(f) });
    for (const p of k.players || []) { LOG[p.id] = {}; for (const s of p.player.stats || []) if (s.statSplitTypeId == 5 && s.scoringPeriodId && played(s.stats)) LOG[p.id][s.scoringPeriodId] = s.stats; }
  }
  const logSum = (pid, a, b, punts) => { let gms = 0, G = 0; for (let s = a; s <= b; s++) { const x = LOG[pid]?.[s]; if (x) { gms++; G += zOf(x, punts) + 3; } } return { gms, G }; };

  // ---- one review per team per week
  const reviews = [], recap = [];
  for (const w of WEEKS) {
    const sps = SPS(w).filter((sp) => sp <= CUR && BOX[sp]);
    if (!sps.length) continue;
    const RK = ranksThrough(w), RKnext = RK;
    const wk = [];
    for (const t of d.teams) {
      const id = t.id, oid = oppOf(w, id); if (oid == null) continue;
      const m = mOf(w, id), me = sideOf(w, id), them = sideOf(w, oid);
      const punts = puntsOf(RK, id);
      const P = {}; const tot = { me: {}, op: {} }; for (const k of K) { tot.me[k] = 0; tot.op[k] = 0; }
      const track = []; let leaked = 0; const leakList = [], ghosts = {}; let started = 0;
      for (const sp of sps) {
        const mm = BOX[sp].schedule?.find((x) => x.matchupPeriodId == w && (x.home.teamId == id || x.away?.teamId == id)); if (!mm) continue;
        const s1 = mm.home.teamId == id ? mm.home : mm.away, s2 = mm.home.teamId == id ? mm.away : mm.home;
        const ents = s1.rosterForCurrentScoringPeriod?.entries || [];
        let sPlayed = 0; const benchPlayed = [];
        for (const e of ents) {
          const pl = e.playerPoolEntry.player, s = dayStat(pl, sp), slot = e.lineupSlotId;
          const x = P[e.playerId] ??= { pid: e.playerId, n: pl.fullName, pro: pl.proTeamId, gms: 0, z: 0, G: 0, line: Object.fromEntries(K.map((k) => [k, 0])), catz: Object.fromEntries(CAT.map((c) => [c, 0])), bench: 0 };
          if (slot === 13) continue;
          if (played(s)) {
            if (slot === 12) { benchPlayed.push(x.n); x.bench++; }
            else { sPlayed++; started++; x.gms++; const z = zOf(s, punts); x.z += z; x.G += z + 3; for (const k of K) { x.line[k] += s[k] || 0; tot.me[k] += s[k] || 0; } for (const c of CAT) x.catz[c] += W[c](s); }
          } else if (g[pl.proTeamId]?.[sp]) { ghosts[x.n] = (ghosts[x.n] || 0) + 1; }
        }
        for (const e of s2?.rosterForCurrentScoringPeriod?.entries || []) { const s = dayStat(e.playerPoolEntry.player, sp); if (e.lineupSlotId < 12 && played(s)) for (const k of K) tot.op[k] += s[k] || 0; }
        const lk = Math.min(Math.max(0, STARTS - sPlayed), benchPlayed.length);
        if (lk) { leaked += lk; leakList.push(DN(sp) + ': ' + benchPlayed.slice(0, lk).join(', ')); }
        const cmp = (a, b, c) => { const v = (o) => c === 'FG%' ? (o[14] ? o[13] / o[14] : 0) : c === 'FT%' ? (o[16] ? o[15] / o[16] : 0) : o[ESPNID[c]]; const x = v(a), y = v(b); return x === y ? 0 : (c === 'TO' ? (x < y ? 1 : -1) : (x > y ? 1 : -1)); };
        let a = 0, b = 0, c0 = 0; for (const c of CAT) { const r = cmp(tot.me, tot.op, c); if (r > 0) a++; else if (r < 0) b++; else c0++; }
        if (FIRST[sp]) track.push({ day: DN(sp), w: a, l: b, t: c0 });
      }
      // Category score: ESPN's numbers (live ones while the week is still going), else our box-score totals
      const final = m.winner !== 'UNDECIDED';
      const cs = (s) => final ? s?.cumulativeScore : (s?.cumulativeScoreLive || s?.cumulativeScore);
      const sb = cs(me)?.scoreByStat || {}, ob = cs(them)?.scoreByStat || {};
      const own = (o, c) => c === 'FG%' ? (o[14] ? o[13] / o[14] : 0) : c === 'FT%' ? (o[16] ? o[15] / o[16] : 0) : o[ESPNID[c]];
      const cats = CAT.map((c) => { const k = ESPNID[c]; const x = +(sb[k]?.score ?? own(tot.me, c)), y = +(ob[k]?.score ?? own(tot.op, c)); const mg = c === 'TO' ? y - x : x - y;
        const r0 = sb[k]?.result; const res = r0 === 'WIN' ? 'W' : r0 === 'LOSS' ? 'L' : r0 === 'TIE' ? 'T' : Math.abs(mg) < 1e-9 ? 'T' : mg > 0 ? 'W' : 'L';
        return { c, me: c.endsWith('%') ? +x.toFixed(3) : x, them: c.endsWith('%') ? +y.toFixed(3) : y, res, margin: c.endsWith('%') ? +mg.toFixed(3) : mg, swing: Math.abs(mg) <= SWING[c] && res !== 'T', punt: punts.includes(c) }; });
      const wins = cats.filter((c) => c.res === 'W').length, losses = cats.filter((c) => c.res === 'L').length, ties = cats.filter((c) => c.res === 'T').length;
      // People
      const plist = Object.values(P).filter((x) => x.gms > 0);
      const lineTxt = (x) => { const l = x.line; return `${l[0]} pts, ${l[6]} reb, ${l[3]} ast, ${l[2]} stl, ${l[17]} three${l[17] === 1 ? "" : "s"} in ${x.gms} game${x.gms === 1 ? '' : 's'}${l[14] ? `, ${f3(l[13] / l[14])} FG` : ''}${l[16] ? `, ${f3(l[15] / l[16])} FT` : ''}`; };
      const best = (x) => CAT.filter((c) => !punts.includes(c)).sort((a, b) => x.catz[b] - x.catz[a]).slice(0, 2);
      const worst = (x) => CAT.filter((c) => !punts.includes(c)).sort((a, b) => x.catz[a] - x.catz[b])[0];
      const won = new Set(cats.filter((c) => c.res === 'W').map((c) => c.c));
      const mvpS = (x) => x.G + 0.5 * CAT.filter((c) => won.has(c) && !punts.includes(c)).reduce((s, c) => s + Math.max(0, x.catz[c]), 0);
      const byM = [...plist].sort((a, b) => mvpS(b) - mvpS(a));
      const mvp = byM[0] ? { n: byM[0].n, pid: byM[0].pid, line: lineTxt(byM[0]), note: `Led the team in ${best(byM[0]).join(' and ')}.` } : null;
      const lv = plist.filter((x) => x.gms >= 2 && (!mvp || x.n !== mvp.n)).sort((a, b) => a.z / a.gms - b.z / b.gms)[0];
      const lvp = lv && lv.z < 0 ? { n: lv.n, pid: lv.pid, line: lineTxt(lv), note: `Hurt most in ${worst(lv)}.` } : null;
      const un = plist.filter((x) => !DRAFTED.has(id + ':' + x.pid) && (!mvp || x.n !== mvp.n) && x.z > 0).sort((a, b) => b.G - a.G)[0];
      const unsung = un ? { n: un.n, pid: un.pid, line: lineTxt(un), note: 'Not one of your draft picks: a pickup or trade that paid off.' } : null;
      // Moves this week, graded
      const wkMoves = [...moves, ...lone].filter((x) => x.team == id && weekOf(x.sp) === w).sort((a, b) => a.at - b.at);
      const graded = wkMoves.map((mv) => {
        const end = SPS(w).at(-1); const pr = mv.add ? (ppro[mv.add] ?? P[mv.add]?.pro) : null;
        const got = mv.add && P[mv.add] ? P[mv.add] : null;
        const gotG = got ? got.G : 0, gotN = got ? got.gms : 0;
        const lost = mv.drop ? logSum(mv.drop, mv.sp, end, punts) : { gms: 0, G: 0 };
        const prev = mv.sp - 1; const late = mv.add && pr != null && g[pr]?.[prev] && FIRST[prev] && mv.at > FIRST[prev] && mv.at < FIRST[prev] + 14 * 3600e3 && weekOf(prev) === w ? 1 : 0;
        const grade = mv.add ? clamp(Math.round(50 + 3.5 * (gotG - lost.G) - 6 * late), 0, 100) : null;
        const verdict = grade == null ? 'Drop only' : grade >= 70 ? 'Strong move' : grade >= 55 ? 'Good move' : grade >= 45 ? 'About even' : grade >= 30 ? 'Weak move' : 'Backfired';
        const notes = [];
        if (mv.add) notes.push(`${pname[mv.add] || mv.add} played ${gotN} game${gotN === 1 ? '' : 's'} for you after the move.`);
        if (mv.drop) notes.push(`${pname[mv.drop] || mv.drop} played ${lost.gms} game${lost.gms === 1 ? '' : 's'} over the same days${mv.add ? '' : ' after you let him go'}.`);
        if (late) notes.push(`Added after ${DN(prev)}'s first tip, so his ${DN(prev)} game didn't count for you.`);
        return { at: new Date(mv.at).toLocaleString('en-GB', { timeZone: 'Asia/Kuala_Lumpur', weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) + ' MYT', add: mv.add ? pname[mv.add] || String(mv.add) : null, add_pid: mv.add || null, drop: mv.drop ? pname[mv.drop] || String(mv.drop) : null, grade, verdict, late, note: notes.join(' '), gain: +(gotG - lost.G).toFixed(1), dropG: lost.G, dropGms: lost.gms };
      });
      const usedAdds = Math.max(t.transactionCounter?.matchupAcquisitionTotals?.[w] || 0, graded.filter((x) => x.add).length);
      const unused = Math.max(0, ADDS - usedAdds), lateN = graded.reduce((s, x) => s + x.late, 0);
      const ghostArr = Object.entries(ghosts).map(([n, k]) => ({ n, days: k })).sort((a, b) => b.days - a.days);
      const ghostDays = ghostArr.reduce((s, x) => s + x.days, 0);
      // Manager score, 0–100
      const sResult = 50 * (wins + ties / 2) / 9;
      const sLineup = 20 * (started + leaked ? started / (started + leaked) : 1);
      const qual = graded.filter((x) => x.grade != null); const avgQ = qual.length ? qual.reduce((s, x) => s + x.grade, 0) / qual.length : 50;
      const sMoves = 20 * (0.5 * Math.min(1, usedAdds / ADDS) + 0.5 * avgQ / 100);
      const sHealth = 10 * Math.max(0, 1 - ghostDays / 12);
      const score = Math.round(sResult + sLineup + sMoves + sHealth);
      // Lessons
      const L = [];
      if (leaked >= 2) L.push({ k: 'Lineup', t: `Set your lineup every day: ${leaked} games were played on your bench while a starting spot sat empty.` });
      if (lateN) L.push({ k: 'Timing', t: `Make moves before the day's first tip: ${lateN} game${lateN === 1 ? ' was' : 's were'} lost to late adds.` });
      if (unused >= 2) L.push({ k: 'Adds', t: `Use your adds: ${unused} of ${ADDS} went unused, roughly ${unused * 3} player-games left on the table.` });
      const g0 = ghostArr[0]; if (g0 && g0.days >= 3) L.push({ k: 'Injuries', t: `${g0.n} sat in an active roster spot for ${g0.days} days without playing. Use IR or stream that spot.` });
      const sw = cats.filter((c) => c.swing && c.res === 'L' && !c.punt); if (sw.length) L.push({ k: 'Swing', t: `Lost ${sw.map((c) => `${c.c} by ${c.c.endsWith('%') ? f3(Math.abs(c.margin)) : Math.abs(c.margin)}`).join(' and ')}. One more stream aimed at ${sw.length > 1 ? 'those' : 'that category'} flips the week's math.` });
      const bad = graded.filter((x) => x.grade != null && x.grade < 35)[0]; if (bad) L.push({ k: 'Moves', t: `${bad.add} for ${bad.drop || 'an open spot'} cost you: the player you let go out-produced him. Compare games left and minutes before dropping.` });
      const nx = oppOf(w + 1, id);
      if (nx != null) { const top = CAT.filter((c) => RKnext[nx][c] <= 3 && !punts.includes(c)), soft = CAT.filter((c) => RKnext[nx][c] >= 9 && !punts.includes(c));
        L.push({ k: 'Next up', t: `Week ${w + 1} vs ${names[nx]}.` + (top.length ? ` They're top-3 in ${top.join(', ')}, so don't chase ${top.length > 1 ? 'those' : 'it'}.` : '') + (soft.length ? ` Aim at ${soft.join(', ')}, where they rank 9th or worse.` : '') }); }
      const lessons = [...L.filter((x) => x.k !== 'Next up').slice(0, 3), ...L.filter((x) => x.k === 'Next up')];
      // One roast line (light)
      const result = wins > losses ? 'W' : wins < losses ? 'L' : 'T';
      const roast = !final ? 'Week still in progress. Grades are provisional.'
        : leaked >= 3 ? `${leaked} games watched from the bench. Great seats, no stats.`
        : lateN >= 2 ? `Late moves cost ${lateN} games. The first tip waits for no one.`
        : unused >= 3 ? `${unused} adds left unused. They don't roll over.`
        : g0 && g0.days >= 5 ? `${g0.n} held an active spot for ${g0.days} days without a game. The IR slot was right there.`
        : wins === 9 ? 'A clean sweep. Nothing to roast. Annoying.'
        : result === 'W' && sw.length === 0 ? 'Job done. Don’t get comfortable.'
        : result === 'W' ? 'A win is a win, even an ugly one.'
        : wins <= 2 ? 'Rough week. The group chat will be kind. It won’t.'
        : 'Close, but close doesn’t count in this league.';
      const rb = recordBefore(w, id), rbo = recordBefore(w, oid);
      const tag = !final ? 'In progress' : result === 'W' ? (rb.pct + 0.25 < rbo.pct ? 'Upset win' : wins - losses >= 5 ? 'Statement win' : wins - losses <= 1 ? 'Squeaked by' : 'Solid win') : result === 'L' ? (rb.pct > rbo.pct + 0.25 ? 'Upset loss' : losses - wins >= 5 ? 'Blown out' : losses - wins <= 1 ? 'Narrow loss' : 'Clear loss') : 'Tie';
      const leadLost = result === 'L' && track.some((x) => x.w >= 5);
      wk.push({ week: w, label: wkLabel(w), final, team: names[id], slug: slug(names[id]), opp: names[oid], opp_slug: slug(names[oid]), result, score_line: `${wins}–${losses}–${ties}`, wins, losses, ties, tag: leadLost ? 'Lead slipped away' : tag, roast,
        score, parts: [{ k: 'Result', v: +sResult.toFixed(1), max: 50 }, { k: 'Lineup', v: +sLineup.toFixed(1), max: 20 }, { k: 'Moves', v: +sMoves.toFixed(1), max: 20 }, { k: 'Health', v: +sHealth.toFixed(1), max: 10 }],
        punts, cats, track, mvp, lvp, unsung, moves: graded, adds_used: usedAdds, adds_max: ADDS, unused, leaked, leak_list: leakList, started, ghosts: ghostArr.slice(0, 4), lessons,
        _mvpG: byM[0] ? byM[0].G : 0, _rb: rb, _rbo: rbo });
    }
    // League recap for the week
    const fin = wk.filter((x) => x.final);
    if (wk.length) {
      const awards = [];
      const top = [...wk].sort((a, b) => b.score - a.score)[0];
      awards.push({ icon: '🧠', title: 'Manager of the Week', team: top.team, slug: top.slug, text: `Scored ${top.score}/100: ${top.result === 'W' ? 'won' : top.result === 'L' ? 'lost' : 'tied'} ${top.score_line} vs ${top.opp}.` });
      const mv = wk.filter((x) => x.mvp).sort((a, b) => b._mvpG - a._mvpG)[0];
      if (mv) awards.push({ icon: '⭐', title: 'Player of the Week', team: mv.team, slug: mv.slug, pid: mv.mvp.pid, text: `${mv.mvp.n}: ${mv.mvp.line}.` });
      const pk = wk.flatMap((x) => x.moves.filter((m) => m.grade != null && m.add).map((m) => ({ ...m, team: x.team, slug: x.slug }))).sort((a, b) => b.gain - a.gain)[0];
      if (pk && pk.gain > 0) awards.push({ icon: '🎯', title: 'Pickup of the Week', team: pk.team, slug: pk.slug, pid: pk.add_pid, text: `${pk.add}${pk.drop ? ' for ' + pk.drop : ''}, graded ${pk.grade}/100.` });
      const dr = wk.flatMap((x) => x.moves.filter((m) => m.drop && m.dropGms).map((m) => ({ ...m, team: x.team, slug: x.slug }))).sort((a, b) => b.dropG - a.dropG)[0];
      if (dr && dr.dropG > 6) awards.push({ icon: '🪦', title: 'Worst Drop', team: dr.team, slug: dr.slug, text: `Let ${dr.drop} go; he played ${dr.dropGms} games the rest of the week.` });
      const up = fin.filter((x) => x.result === 'W' && x._rb.pct + 0.25 < x._rbo.pct).sort((a, b) => (b._rbo.pct - b._rb.pct) - (a._rbo.pct - a._rb.pct))[0];
      if (up) awards.push({ icon: '⚡', title: 'Biggest Upset', team: up.team, slug: up.slug, text: `${up._rb.W}-${up._rb.L}-${up._rb.T} going in, beat ${up.opp} (${up._rbo.W}-${up._rbo.L}-${up._rbo.T}) ${up.score_line}.` });
      const bs = [...wk].sort((a, b) => b.leaked - a.leaked)[0];
      if (bs && bs.leaked >= 2) awards.push({ icon: '🪑', title: 'Bench of Shame', team: bs.team, slug: bs.slug, text: `${bs.leaked} games played on the bench while a starting spot was empty.` });
      const cl = [...fin].filter((x) => x.result !== 'L').sort((a, b) => Math.abs(a.wins - a.losses) - Math.abs(b.wins - b.losses) || b.cats.filter((c) => c.swing).length - a.cats.filter((c) => c.swing).length)[0];
      if (cl) awards.push({ icon: '🔥', title: 'Closest Matchup', team: cl.team, slug: cl.slug, text: `${cl.team} vs ${cl.opp}, ${cl.score_line}, ${(() => { const n = cl.cats.filter((c) => c.swing).length; return n ? `with ${n} categor${n === 1 ? "y" : "ies"} decided by a hair` : "the tightest result of the week"; })()}.` });
      recap.push({ order: 0, week: w, label: wkLabel(w), final: fin.length === wk.length, awards });
    }
    for (const x of wk) { delete x._mvpG; delete x._rb; delete x._rbo; reviews.push(x); }
  }
  // ---- trade tracker (season)
  const RKnow = ranksThrough(weekOf(CUR));
  const tradebook = trades.sort((a, b) => b.at - a.at).map((t, i) => {
    const teams = [...new Set(t.items.map((x) => x.toTeamId))];
    const sides = teams.map((tid) => { const punts = puntsOf(RKnow, tid); const got = t.items.filter((x) => x.toTeamId === tid).map((x) => x.playerId); const gave = t.items.filter((x) => x.fromTeamId === tid).map((x) => x.playerId);
      const sum = (ids) => ids.reduce((s, p) => { const r = logSum(p, t.sp, CUR, punts); return { gms: s.gms + r.gms, G: s.G + r.G }; }, { gms: 0, G: 0 });
      const a = sum(got), b = sum(gave); return { team: names[tid], slug: slug(names[tid]), got: got.map((p) => pname[p] || p), gave: gave.map((p) => pname[p] || p), got_gms: a.gms, gave_gms: b.gms, net: +(a.G - b.G).toFixed(1), grade: clamp(Math.round(50 + 2.5 * (a.G - b.G)), 0, 100) }; });
    const lead = [...sides].sort((a, b) => b.net - a.net)[0];
    return { order: i + 1, date: new Date(t.at || FIRST[t.sp] || FIRST[t.sp + 1] || Date.now()).toLocaleDateString('en-GB', { timeZone: 'Asia/Kuala_Lumpur', day: 'numeric', month: 'short' }), week: weekOf(t.sp), sides, verdict: Math.abs(lead.net) < 4 ? 'Too close to call' : lead.team + ' winning so far' };
  });
  recap.sort((a, b) => b.week - a.week).forEach((r, i) => { r.order = i + 1; });
  reviews.sort((a, b) => b.week - a.week || a.team.localeCompare(b.team)).forEach((r, i) => { r.order = i + 1; });
  window.REVFILES = { 'league/reviews': reviews, 'league/recap': recap, 'league/tradebook': tradebook };
  say('done');
  return { reviews: reviews.length, weeks: recap.map((r) => r.week), trades: tradebook.length };
};
window.SENDREVIEW = () => { location.href = 'http://localhost:8765/receive.html#' + encodeURIComponent(JSON.stringify({ files: window.REVFILES })); };
