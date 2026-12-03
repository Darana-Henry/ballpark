// Imports the user's Serie A fantasy exports (Kickest, the game run by
// Dunkest) into the shape the other fantasy leagues use
// (scripts/fetch-fantasy-players.mjs), so the shared fantasy tab shows them:
// src/data/serieAPlayers.json and the season archive src/data/serieAHistory.json.
//
// A separate tool (the user's falcon-fighting-fantasy repo, package seriea2)
// logs into the game and writes files; no login or credential passes through
// here. This reads:
//   snapshot.json                       every player's stats row per round (the
//                                       game's own ids), minutes, % selected by
//   output/seriea2_my_rounds.tsv        the user's points and round rank
//   output/seriea2_my_team.tsv          the user's squad (last and current round)
//   output/seriea2_top_managers.tsv     the top 10 managers' squads
// The points/minutes/underlying TSVs repeat the snapshot, so they aren't read.
//
// Fixtures and results come from ESPN ('ita.1'), and the same extras as the
// other leagues from scripts/lib/fantasyEnrich.mjs: penalties from ESPN,
// absences and ban risk from Transfermarkt.
//
// The game has a coach slot (16 in a squad): a coach costs budget, counts toward
// the club limit and must be picked like anyone else. Coaches stay out of
// `players` (the tables and filters are about players) and sit in `coaches`
// in player shape; the planner adds them as position 5 (`rules.coach`) and
// the user's coach is in `mySquad.picks`.
//
// Usage: npm run seriea:import [-- <seriea2 data folder>]
import { readFileSync, writeFileSync, existsSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { getJson, norm, fetchEspnEvents, fetchPenalties, matchPlayer, fetchTransfermarkt } from './lib/fantasyEnrich.mjs'

const DEFAULT_DIR = '/home/henry/IdeaProjects/falcon-fighting-fantasy/falcon-fighting-fantasy/data/seriea2'
const DIR = process.argv[2] ?? process.env.SERIEA_EXPORTS ?? DEFAULT_DIR
const data = name => fileURLToPath(new URL(`../src/data/${name}.json`, import.meta.url))
const OUT = data('serieAPlayers')
const HISTORY_OUT = data('serieAHistory')
const ESPN_SLUG = 'ita.1'
const TRANSFERMARKT_PATH = 'serie-a/{page}/wettbewerb/IT1'
// August to May, named like the game's "2026/27".
const SEASON = { start: 8, months: 10 }
const LOG = 'serie a import:'

// The stats table's club abbreviations → name and ESPN's abbreviation. A
// season's clubs are fixed once it starts (seriea2/events/TeamNames.java lists
// Verona where the 2026/27 table has Venezia), so a new abbreviation fails
// loudly instead of being guessed.
const CLUBS = {
  ATA: ['Atalanta', 'ATA'], BOL: ['Bologna', 'BOL'], CAG: ['Cagliari', 'CAG'], COM: ['Como', 'COMO'], FIO: ['Fiorentina', 'FIO'],
  FRO: ['Frosinone', 'FRO'], GEN: ['Genoa', 'GEN'], INT: ['Inter', 'INT'], JUV: ['Juventus', 'JUV'], LAZ: ['Lazio', 'LAZ'],
  LEC: ['Lecce', 'LEC'], MIL: ['Milan', 'MIL'], MON: ['Monza', 'MON'], NAP: ['Napoli', 'NAP'], PAR: ['Parma', 'PAR'],
  ROM: ['Roma', 'ROMA'], SAS: ['Sassuolo', 'SAS'], TOR: ['Torino', 'TOR'], UDI: ['Udinese', 'UDI'], VEN: ['Venezia', 'VEN'],
}
const POSITION = { Goalkeeper: 1, Defender: 2, Midfielder: 3, Attacker: 4 }

// ── Files ────────────────────────────────────────────────────────────────
function readTsv(file) {
  const path = join(DIR, 'output', file)
  if (!existsSync(path)) throw new Error(`missing ${path}`)
  const [header, ...rows] = readFileSync(path, 'utf8').split(/\r?\n/).filter(Boolean).map(l => l.split('\t'))
  return rows.map(r => Object.fromEntries(header.map((h, i) => [h.replace(/^﻿/, ''), r[i] ?? ''])))
}
// "-" is a stat the game doesn't count for that position; either way, no count.
const stat = v => (v === '-' || v === '' || v == null ? 0 : Number(v))
const round2 = v => Math.round(v * 100) / 100

// ── Scoring ──────────────────────────────────────────────────────────────
// What each stats column scores, from the rules file, checked against the
// snapshot: every column reproduces a player's round score to the decimal for
// almost every row. Where the rules file and the scores disagree, the scores
// win: a clean sheet is worth 10 to a goalkeeper, 5 to a defender and nothing
// to a midfielder, and a goalkeeper's failed passes cost nothing. What the
// columns can't explain (e.g. penalty goals paying 10) shows as "Breakdown gap".
//   [column, label, category, group, points per count by position (GK DEF MID FWD)]
const ACTIONS = [
  ['goal_scored', 'Goal', 'Goals & Assists', 'returns', [50, 18, 16, 14]],
  ['assist', 'Assist', 'Goals & Assists', 'returns', 5],
  ['clean_sheet', 'Clean sheet', 'Team', 'returns', [10, 5, 0, 0]],
  ['yellow_card', 'Yellow card', 'Discipline', 'returns', -2],
  ['red_card', 'Red card', 'Discipline', 'returns', -5],
  ['own_goal', 'Own goal', 'Discipline', 'returns', -5],
  ['own_goal_caused', 'Own goal forced', 'Penalties & own goals', 'returns', 5],
  ['penalty_won', 'Penalty won', 'Penalties & own goals', 'returns', 5],
  ['penalty_caused', 'Penalty conceded', 'Penalties & own goals', 'returns', -5],
  ['missed_penalty', 'Penalty missed', 'Penalties & own goals', 'returns', -10],
  ['penalty_save', 'Penalty save', 'Goalkeeping', 'returns', 15],
  ['accurate_pass', 'Accurate pass', 'Passing', 'underlying', 0.1],
  ['missed_pass', 'Failed pass', 'Passing', 'underlying', [0, -0.2, -0.2, -0.1]],
  ['ball_recovery', 'Ball recovery', 'Defending', 'underlying', 1],
  ['ball_loss', 'Possession lost', 'Passing', 'underlying', -0.3],
  ['shot_on_target', 'Shot on target', 'Attacking', 'underlying', 2],
  ['duel_won', 'Duel won', 'Duels', 'underlying', 0.4],
  ['duel_lost', 'Duel lost', 'Duels', 'underlying', -0.2],
  ['dribble_made', 'Successful dribble', 'Attacking', 'underlying', 1],
  ['error_leading_to_goal', 'Error leading to goal', 'Defending', 'underlying', -7],
  ['shot_blocked', 'Blocked shot', 'Defending', 'underlying', 0.5],
  ['big_chance_missed', 'Big chance missed', 'Attacking', 'underlying', -2],
  ['big_chance_created', 'Big chance created', 'Attacking', 'underlying', 2.5],
  ['touches_in_opp_box', 'Touch in opposition box', 'Attacking', 'underlying', 0.3],
  ['last_man_tackle', 'Last-man tackle', 'Defending', 'underlying', 3],
  ['saves', 'Save', 'Goalkeeping', 'underlying', [1.5, 0, 0, 0]],
]
const perPosition = (points, position) => (Array.isArray(points) ? points[position - 1] : points)

// The row's scoring actions as [label, count, points], and the label's group.
function rowActions(row, ix, position) {
  const col = c => stat(row[ix[c]])
  const list = []
  const played = col('game_played')
  if (played) list.push(['Appearance', 1, col('starter') ? 6 : 4, 'Playing time', 'minutes'])
  for (const [c, label, category, group, points] of ACTIONS) {
    const count = col(c)
    const each = perPosition(points, position)
    if (count && each) list.push([label, count, round2(count * each), category, group])
  }
  // Goals conceded: a goalkeeper -2 inside the box and -3 outside it, a
  // defender -1 each (his table only has the inside/outside split); nobody
  // else is charged.
  const inside = col('goal_conceded_inside_box')
  const outside = col('goal_conceded_outside_box')
  const conceded = position === 1 ? -2 * inside - 3 * outside : position === 2 ? -(inside + outside) : 0
  if (conceded) list.push(['Goals conceded', inside + outside, conceded, 'Team', 'returns'])
  return list
}

// ── Fixtures ─────────────────────────────────────────────────────────────
// ESPN has no matchday number. Each fixture takes the earliest round neither
// club has played yet (as groupByTeamRounds does for the Europe tab), and for
// a finished one the earliest of those where the snapshot has both clubs'
// players on the pitch, so a postponed match keeps its own round.
function buildFixtures(events, clubByEspnId, playedIn, lastRound) {
  const fixtures = events.map(e => {
    const cs = e.competitions?.[0]?.competitors ?? []
    const home = cs.find(c => c.homeAway === 'home')
    const away = cs.find(c => c.homeAway === 'away')
    const done = e.status?.type?.completed
    return {
      id: Number(e.id),
      kickoff: new Date(e.date).toISOString(),
      home: Number(home?.team?.id),
      away: Number(away?.team?.id),
      homeScore: done ? Number(home.score) : null,
      awayScore: done ? Number(away.score) : null,
    }
  }).filter(f => clubByEspnId.has(f.home) && clubByEspnId.has(f.away))
    .sort((a, b) => a.kickoff.localeCompare(b.kickoff))
  const used = new Map()
  const usedBy = id => used.get(id) ?? used.set(id, new Set()).get(id)
  let unplaced = 0
  for (const f of fixtures) {
    const free = round => !usedBy(f.home).has(round) && !usedBy(f.away).has(round)
    let round = 1
    if (f.homeScore != null) {
      let r = 1
      while (r <= lastRound && !(free(r) && playedIn.get(r)?.has(f.home) && playedIn.get(r)?.has(f.away))) r++
      if (r <= lastRound) round = r
      else { unplaced++; while (!free(round)) round++ }
    } else while (!free(round)) round++
    f.round = round
    usedBy(f.home).add(round)
    usedBy(f.away).add(round)
  }
  return { fixtures: fixtures.map(({ id, round, kickoff, home, away, homeScore, awayScore }) => ({ id, round, kickoff, home, away, homeScore, awayScore })), unplaced }
}

// ── Names ────────────────────────────────────────────────────────────────
// The stats table abbreviates ("D. Malen"), while ESPN and Transfermarkt use
// full names. Same initial + a surname word, within the club when two share it.
function matchByInitial(name, elements, teamNames, clubName) {
  const words = norm(name).split(' ')
  const surname = words.at(-1)
  const initial = words[0][0]
  const found = elements.filter(e => e.first_name && norm(e.first_name)[0] === initial && norm(e.second_name).split(/[ -]/).includes(surname))
  if (found.length === 1) return found[0]
  if (found.length > 1 && clubName) {
    const club = norm(clubName)
    const same = found.filter(e => club.includes(norm(teamNames[e.team])))
    if (same.length === 1) return same[0]
  }
  return found.length ? null : matchPlayer(name, elements, teamNames, clubName)
}

// ── History archive (as the other leagues keep it) ───────────────────────
function writeHistory(season, myRounds) {
  let archive
  try {
    archive = JSON.parse(readFileSync(HISTORY_OUT, 'utf8'))
  } catch {
    archive = { note: 'The user\'s Serie A Fantasy (Kickest) seasons, imported from the exports by scripts/import-seriea-fantasy.mjs; rounds are kept once imported. hits and bench are null: the exports show neither (transfers made are in `transfers`).', seasons: [], rounds: {} }
  }
  const kept = new Map((archive.rounds[season] ?? []).map(r => [r.round, r]))
  const rows = myRounds.map(r => {
    const old = kept.get(Number(r['Round'])) ?? {}
    return {
      round: Number(r['Round']),
      points: Number(r['Round Points']),
      total: round2(Number(r['Total Points After Round'])),
      rank: Number(r['Rank In Round']) || null,
      overallRank: old.overallRank ?? null,
      hits: null,
      bench: null,
      transfers: Number(r['Transfers Made']),
    }
  })
  for (const [round, row] of kept) if (!rows.some(r => r.round === round)) rows.push(row)
  rows.sort((a, b) => a.round - b.round)
  archive.generatedAt = new Date().toISOString()
  archive.seasons = [...archive.seasons.filter(s => s.season !== season), { season, points: rows.at(-1).total, rank: null, live: true }]
    .sort((a, b) => a.season.localeCompare(b.season))
  archive.rounds[season] = rows
  const lines = list => list.map(r => `      ${JSON.stringify(r)}`).join(',\n')
  const roundsJson = Object.entries(archive.rounds).sort(([a], [b]) => a.localeCompare(b))
    .map(([key, list]) => `    ${JSON.stringify(key)}: [\n${lines(list)}\n    ]`).join(',\n')
  writeFileSync(HISTORY_OUT, `{
  "generatedAt": ${JSON.stringify(archive.generatedAt)},
  "note": ${JSON.stringify(archive.note)},
  "seasons": [\n${archive.seasons.map(r => `    ${JSON.stringify(r)}`).join(',\n')}\n  ],
  "rounds": {\n${roundsJson}\n  }
}\n`)
  return rows.length
}

try {
  const snapshotPath = join(DIR, 'snapshot.json')
  const snapshot = JSON.parse(readFileSync(snapshotPath, 'utf8'))
  const { columns } = Object.values(snapshot.rounds)[0]
  const ix = Object.fromEntries(columns.map((c, i) => [c, i]))
  const lastRound = Number(snapshot.fetchedThrough)
  const roundList = Array.from({ length: lastRound }, (_, i) => i + 1)
  const myRounds = readTsv('seriea2_my_rounds.tsv')
  const myTeamRows = readTsv('seriea2_my_team.tsv')
  const managerRows = readTsv('seriea2_top_managers.tsv')
  const now = new Date()
  const seasonYear = now.getMonth() + 1 >= SEASON.start ? now.getFullYear() : now.getFullYear() - 1
  const season = `${seasonYear}/${String((seasonYear + 1) % 100).padStart(2, '0')}`

  // Clubs, as ESPN's teams.
  const espnTeams = (await getJson(`https://site.api.espn.com/apis/site/v2/sports/soccer/${ESPN_SLUG}/teams`)).sports[0].leagues[0].teams.map(t => t.team)
  const abbrs = [...new Set(Object.values(snapshot.rounds).flatMap(r => Object.values(r.rows).map(row => row[ix.team])))]
  const clubs = new Map(abbrs.map(abbr => {
    const [name, espnAbbr] = CLUBS[abbr] ?? []
    const team = espnTeams.find(t => t.abbreviation === espnAbbr)
    if (!team) throw new Error(`can't match club "${abbr}" to an ESPN team`)
    return [abbr, { name, team }]
  }))
  const teamId = abbr => Number(clubs.get(abbr).team.id)
  const clubByEspnId = new Map([...clubs].map(([abbr, c]) => [Number(c.team.id), abbr]))

  // Everyone the snapshot has, with their newest row; coaches are kept apart.
  const newest = new Map()
  const rowsOf = new Map()
  for (const r of roundList) {
    for (const [id, row] of Object.entries(snapshot.rounds[r]?.rows ?? {})) {
      newest.set(id, row)
      if (!rowsOf.has(id)) rowsOf.set(id, new Map())
      rowsOf.get(id).set(r, row)
    }
  }
  const minutesOf = (id, r) => snapshot.minutes[id]?.[r] ?? 0

  // Clubs that played each round: any player of theirs with minutes.
  const playedIn = new Map(roundList.map(r => [r, new Set()]))
  for (const [id, byRound] of rowsOf) {
    for (const [r, row] of byRound) if (minutesOf(id, r) > 0) playedIn.get(r).add(teamId(row[ix.team]))
  }
  const events = await fetchEspnEvents(ESPN_SLUG, seasonYear, SEASON)
  const { fixtures, unplaced } = buildFixtures(events, clubByEspnId, playedIn, lastRound)

  // The user's squad now ("Current round"), and every squad's players by full name.
  const myCurrent = myTeamRows.filter(r => r['Round'] === 'Current round')
  if (!myCurrent.length) throw new Error('seriea2_my_team.tsv has no "Current round" squad')
  const fullNames = new Map()
  const currentPrice = new Map()
  for (const r of [...myTeamRows, ...managerRows]) fullNames.set(r['Player ID'], r['Player'])
  for (const r of myCurrent) currentPrice.set(r['Player ID'], Number(r['Price']))

  const gaps = []
  const shortOf = name => name.replace(/^(?:[\p{L}]\.)+\s*/u, '') || name
  const popularity = snapshot.popularity ?? {}
  const players = []
  const coaches = []
  for (const [id, row] of newest) {
    const position = row[ix.position]
    const perRound = field => roundList.map(r => field(rowsOf.get(id).get(r), r))
    if (position === 'Coach') {
      // A coach is a squad member like a player (position 5 in the planner): it
      // costs budget, counts toward the club limit and scores every round his
      // club plays (the row's presence says so; minutes stand in as 90).
      const gameName = row[ix.name]
      const full = fullNames.get(id)
      coaches.push({
        id: Number(id), name: full ?? gameName, fullName: full ?? gameName, shortName: shortOf(gameName),
        team: teamId(row[ix.team]), position: 5,
        price: currentPrice.get(id) ?? Number(row[ix.quotation]),
        ownership: popularity[id] ?? null,
        status: 'a', chance: null, news: null, penalties: null, absence: null, yellowCards: null, goals: 0, assists: 0, totalPoints: null, avgPoints: null,
        points: perRound(x => (x ? round2(Number(x[ix.fpt])) : 0)),
        minutes: perRound(x => (x ? 90 : 0)),
      })
      continue
    }
    players.push({ id: Number(id), row, position: POSITION[position] })
  }
  const elements = players.map(({ id, row }) => {
    const [first, ...rest] = row[ix.name].split(' ')
    return { id, first_name: rest.length ? first : '', second_name: rest.length ? rest.join(' ') : first, web_name: row[ix.name], team: teamId(row[ix.team]) }
  })
  const teamNames = Object.fromEntries([...clubs].map(([, c]) => [Number(c.team.id), c.team.displayName]))

  let penaltiesById = new Map()
  let penaltyNote
  try {
    const { matches, penalties } = await fetchPenalties(ESPN_SLUG, events)
    const unmatched = new Set()
    for (const pen of penalties) {
      const player = matchByInitial(pen.name, elements, teamNames)
      if (!player) { unmatched.add(pen.name); continue }
      const p = penaltiesById.get(player.id) ?? { taken: 0, scored: 0, last: null }
      p.taken++
      if (pen.scored) p.scored++
      if (pen.date && (!p.last || pen.date > p.last)) p.last = pen.date
      penaltiesById.set(player.id, p)
    }
    penaltyNote = `${penalties.length} penalties in ${matches} matches${unmatched.size ? ` (no fantasy player for ${[...unmatched].join(', ')})` : ''}`
  } catch (err) {
    penaltyNote = `ESPN penalties failed (${err.message})`
  }

  let absenceById = new Map()
  let yellowsById = new Map()
  let transfermarktNote
  try {
    const { absences, yellows } = await fetchTransfermarkt(TRANSFERMARKT_PATH)
    const unmatched = []
    const byId = (rows, value) => new Map(rows.flatMap(row => {
      const player = matchByInitial(row.name, elements, teamNames, row.club)
      if (!player) { unmatched.push(row.name); return [] }
      return [[player.id, value(row)]]
    }))
    absenceById = byId(absences, ({ type, reason, until }) => ({ type, reason, until }))
    yellowsById = byId(yellows, row => row.cards)
    transfermarktNote = `${absenceById.size} of ${absences.length} absences and ${yellowsById.size} of ${yellows.length} ban risks matched${unmatched.length ? ` (no fantasy player for ${[...unmatched].slice(0, 6).join(', ')}${unmatched.length > 6 ? '…' : ''})` : ''}`
  } catch (err) {
    transfermarktNote = `Transfermarkt failed (${err.message})`
  }

  // Every scoring action, each in a group as in the Bundesliga's tab: playing
  // time, returns (goals, assists, clean sheets, goals conceded, cards and
  // penalties: rare, or the team's doing) and underlying (the repeatable rest:
  // passes, duels, recoveries, shots, saves…), the split the game's own
  // UnderlyingScorer makes.
  const actionTypes = []
  const actionIndex = new Map()
  const typeOf = (name, category, group) => {
    if (!actionIndex.has(name)) {
      actionIndex.set(name, actionTypes.length)
      actionTypes.push({ name, category, group })
    }
    return actionIndex.get(name)
  }
  const playerRows = players.map(({ id, row, position }) => {
    const gameName = row[ix.name]
    const full = fullNames.get(String(id))
    return {
      id,
      name: full ?? gameName,
      fullName: full ?? gameName,
      shortName: shortOf(gameName),
      team: teamId(row[ix.team]),
      position,
      price: currentPrice.get(String(id)) ?? Number(row[ix.quotation]),
      ownership: popularity[id] ?? null,
      // The stats table has no injury flag: Transfermarkt's absences fill it in.
      status: 'a',
      chance: null,
      news: null,
      penalties: penaltiesById.get(id) ?? null,
      absence: absenceById.get(id) ?? null,
      yellowCards: yellowsById.get(id) ?? null,
      goals: roundList.reduce((s, r) => s + stat(rowsOf.get(String(id)).get(r)?.[ix.goal_scored]), 0),
      assists: roundList.reduce((s, r) => s + stat(rowsOf.get(String(id)).get(r)?.[ix.assist]), 0),
      totalPoints: null,
      avgPoints: null,
      points: roundList.map(r => { const x = rowsOf.get(String(id)).get(r); return x ? round2(Number(x[ix.fpt])) : 0 }),
      minutes: roundList.map(r => minutesOf(String(id), r)),
      // Per round, [actionType, count, points] for each scoring action (they
      // add up to the round's points); [] for a round not played.
      actions: roundList.map(r => {
        const x = rowsOf.get(String(id)).get(r)
        if (!x || !stat(x[ix.game_played])) return []
        const list = rowActions(x, ix, position).map(([label, count, points, category, group]) => [typeOf(label, category, group), count, points])
        const gap = round2(Number(x[ix.fpt]) - list.reduce((s, a) => s + a[2], 0))
        if (Math.abs(gap) > 0.05) {
          gaps.push(`${gameName} ${r}: ${gap > 0 ? '+' : ''}${gap}`)
          list.push([typeOf('Breakdown gap', 'Export', 'underlying'), 1, gap])
        }
        return list
      }),
    }
  })

  // How this game's points compare with the Premier League platform's (a
  // regular there averages about 3 a round): the planner's explanations judge
  // form gaps in these units.
  const averages = playerRows.map(p => {
    const played = p.minutes.filter(m => m > 0).length
    return played ? p.points.reduce((a, b) => a + b, 0) / played : 0
  }).filter(v => v > 0).sort((a, b) => a - b)
  const pointsScale = averages.length ? Math.max(1, Math.round(averages[Math.floor(averages.length / 2)] / 3)) : 1

  // Rules, from kickest-fantasy-rules.md (the exports don't carry them).
  const rules = {
    squadTeamLimit: 4,
    budget: 200,
    sellOnFee: 0,
    maxFreeTransfers: 0,
    // Every transfer costs 5 points on the next round; the breaks below are free.
    transferCost: 5,
    chips: [],
    // The squad has a 16th place, a coach, who is planned like a player (position 5).
    coach: true,
    captaincy: 'captain',
    captainMultiplier: 1.5,
    // 3–5 defenders, 3–5 midfielders and 1–3 forwards make exactly the legal
    // formations: 3-4-3, 3-5-2, 4-3-3, 4-4-2, 4-5-1, 5-3-2, 5-4-1.
    formationLimits: { 1: [1, 1], 2: [3, 5], 3: [3, 5], 4: [1, 3] },
    unlimitedTransfersAfter: [11, 20, 29],
    pointsScale,
  }

  // The user's squad: the 15 players as picks and the coach apart. The planner's
  // budget is the 15 players' value: the game has no bank, a squad's value is
  // what it can spend, and the coach stays where he is.
  const known = new Set(players.map(p => String(p.id)))
  const squadPlayers = myCurrent.filter(r => r['Slot'] !== 'Coach')
  for (const r of squadPlayers) if (!known.has(r['Player ID'])) throw new Error(`squad player ${r['Player']} (${r['Player ID']}) isn't in the snapshot`)
  const coachRow = myCurrent.find(r => r['Slot'] === 'Coach')
  if (!coachRow || !coaches.some(c => String(c.id) === coachRow['Player ID'])) throw new Error('the squad has no coach, or one the snapshot doesn\'t know')
  const benchOrder = squadPlayers.filter(r => r['Slot'] === 'Bench')
  const lastTotal = myRounds.at(-1)
  const mySquad = {
    entryId: null,
    // The exports don't name the team.
    name: 'My team',
    round: lastRound,
    rank: null,
    total: round2(Number(lastTotal['Total Points After Round'])),
    bank: 0,
    freeTransfers: 0,
    transferCost: rules.transferCost,
    unlimitedTransfers: rules.unlimitedTransfersAfter.includes(lastRound),
    teamValue: round2(myCurrent.reduce((s, r) => s + Number(r['Price']), 0)),
    formation: myCurrent[0]['Formation'],
    chipsUsed: [],
    points: Object.fromEntries(myRounds.map(r => [r['Round'], Number(r['Round Points'])])),
    picks: [...squadPlayers, ...(coachRow ? [coachRow] : [])].map(r => ({
      id: Number(r['Player ID']),
      captain: r['Captain'] === 'Yes',
      vice: false,
      star: false,
      bench: r['Slot'] === 'Bench',
      benchOrder: r['Slot'] === 'Bench' ? benchOrder.indexOf(r) + 1 : null,
      // Buy and sell prices are the same in this game.
      purchasePrice: null,
    })),
  }

  // The top 10 managers: the file has no manager ids, so the rank is the key.
  // "Squad For Round" is the upcoming round's when the game shows it, else the
  // last finished round's (other managers' squads are hidden until the deadline).
  const byManager = new Map()
  for (const r of managerRows) {
    if (!byManager.has(r['Manager Rank'])) byManager.set(r['Manager Rank'], [])
    byManager.get(r['Manager Rank']).push(r)
  }
  const entries = [...byManager].map(([rank, rows]) => ({
    id: Number(rank), name: rows[0]['Manager Team'], rank: Number(rank), total: round2(Number(rows[0]['Manager Total Points'])), chip: null,
    captain: Number(rows.find(r => r['Captain'] === 'Yes')?.['Player ID']) || null,
    picks: rows.filter(r => r['Slot'] !== 'Coach').map(r => Number(r['Player ID'])).filter(id => known.has(String(id))),
    round: Number(rows[0]['Squad For Round']),
  })).sort((a, b) => a.rank - b.rank)
  const topRound = Math.max(...entries.map(e => e.round))
  const topManagers = entries.length ? { round: topRound, entries: entries.map(({ round, ...e }) => e) } : null

  const historyRounds = writeHistory(season, myRounds)
  const teamRows = [...clubs].map(([abbr, c]) => ({ id: Number(c.team.id), name: c.name, fullName: c.team.displayName, short: c.team.abbreviation }))
    .sort((a, b) => a.name.localeCompare(b.name))

  const warnings = [
    gaps.length ? `The game's scoring table doesn't explain ${gaps.length} player-rounds exactly (e.g. penalty goals pay 10): a "Breakdown gap" line makes up the difference` : null,
    topManagers && entries.some(e => e.round <= lastRound) ? `The top managers' squads are for matchday ${topRound}: the game hides other squads until the deadline` : null,
  ].filter(Boolean)

  const lines = rows => rows.map(r => `    ${JSON.stringify(r)}`).join(',\n')
  const json = `{
  "generatedAt": ${JSON.stringify(new Date().toISOString())},
  "source": ${JSON.stringify({ exportedAt: statSync(snapshotPath).mtime.toISOString(), folders: [DIR.split('/').filter(Boolean).at(-1)], warnings: warnings.length ? warnings.join(' | ') : null, breakdownGaps: gaps.length ? gaps : null, unread: 0 })},
  "rounds": ${JSON.stringify(roundList)},
  "rules": ${JSON.stringify(rules)},
  "actionTypes": [\n${lines(actionTypes)}\n  ],
  "mySquad": ${JSON.stringify(mySquad)},
  "topManagers": ${JSON.stringify(topManagers)},
  "coaches": [\n${lines(coaches)}\n  ],
  "teams": [\n${lines(teamRows)}\n  ],
  "fixtures": [\n${lines(fixtures)}\n  ],
  "players": [\n${lines(playerRows)}\n  ]
}`
  writeFileSync(OUT, json + '\n')
  console.log(`${LOG} ${playerRows.length} players and ${coaches.length} coaches, ${teamRows.length} clubs, through matchday ${lastRound}; ${fixtures.length} fixtures${unplaced ? ` (${unplaced} finished ones couldn't be placed in a round the snapshot agrees with)` : ''}; ${penaltyNote}; ${transfermarktNote}; history: ${historyRounds} matchdays of ${season}${gaps.length ? `; ${gaps.length} breakdown gap(s): ${gaps.slice(0, 8).join(', ')}${gaps.length > 8 ? '…' : ''}` : ''}`)
} catch (err) {
  console.log(`${LOG} failed (${err.message}); keeping the existing ${OUT}`)
  process.exitCode = 1
}
