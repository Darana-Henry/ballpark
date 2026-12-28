// Top scorers of one finished NBA game, for its card. Only the few rows the
// card can show are cached (a whole ESPN summary per game would fill
// localStorage), and requests are limited since the Watched tab mounts many
// cards at once.

const SUMMARY = 'https://site.api.espn.com/apis/site/v2/sports/basketball/nba/summary'
const CACHE_KEY = 'ballpark_nba_scorers_v1'
export const LAKERS_ID = '13'
const COUNT = 3
const LIMIT = 4

const readCache = () => { try { return JSON.parse(localStorage.getItem(CACHE_KEY) || '{}') } catch { return {} } }

let running = 0
const waiting = []
async function limited(task) {
  while (running >= LIMIT) await new Promise(resolve => waiting.push(resolve))
  running++
  try { return await task() } finally { running--; waiting.shift()?.() }
}

const byPoints = (a, b) => b.pts - a.pts

// Each team's own top scorers: enough for either rule in pickScorers.
export function parseScorers(summary) {
  return (summary?.boxscore?.players ?? []).flatMap(({ team, statistics }) => {
    const { names = [], athletes = [] } = statistics?.[0] ?? {}
    const ptsI = names.indexOf('PTS')
    return athletes
      .filter(a => !a.didNotPlay && a.athlete?.id && a.stats?.[ptsI] != null)
      .map(a => ({
        id: a.athlete.id,
        name: a.athlete.shortName || a.athlete.displayName,
        teamId: team.id,
        team: team.abbreviation,
        pts: Number(a.stats[ptsI]) || 0,
      }))
      .sort(byPoints)
      .slice(0, COUNT)
  })
}

// A Lakers game shows the Lakers' top three; any other (the playoffs) shows the
// top three of the two teams together, even if they're all on one side.
export function pickScorers(rows) {
  const lakers = rows.filter(r => r.teamId === LAKERS_ID)
  return [...(lakers.length ? lakers : rows)].sort(byPoints).slice(0, COUNT)
}

const inFlight = new Map()

export function cachedScorers(gameId) {
  return readCache()[gameId] ?? null
}

export function fetchScorers(gameId) {
  const cached = cachedScorers(gameId)
  if (cached) return Promise.resolve(cached)
  if (!inFlight.has(gameId)) {
    const request = limited(async () => {
      const res = await fetch(`${SUMMARY}?event=${gameId}`)
      if (!res.ok) throw new Error(`ESPN API error ${res.status}`)
      const rows = parseScorers(await res.json())
      if (rows.length) {
        // Re-read just before writing: other games may have saved meanwhile.
        try { localStorage.setItem(CACHE_KEY, JSON.stringify({ ...readCache(), [gameId]: rows })) } catch { /* storage full or off */ }
      }
      return rows
    }).finally(() => inFlight.delete(gameId))
    inFlight.set(gameId, request)
  }
  return inFlight.get(gameId)
}
