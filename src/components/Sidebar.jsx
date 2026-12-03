import { useState, useEffect, useMemo } from 'react'
import { LEAGUES } from '../constants/leagues'
import { useWatched } from '../contexts/WatchedContext'
import SeasonBattery from './SeasonBattery'
import { loadAllLeagueGames } from '../api/seasonSchedules'
import { EUROPE_COMPETITIONS } from '../api/europe'
import { useMatchdayProgress } from '../hooks/useMatchdayProgress'
import { useEuropeCoverage } from '../hooks/useEuropeCoverage'
import { FANTASY_LEAGUE_MAP } from '../constants/fantasyLeagues'
import FantasyLeagueIcon from './FantasyLeagueIcon'

function LeagueIcon({ league }) {
  const [err, setErr] = useState(false)
  if (!league.logoUrl || err) {
    return (
      <div className={`w-7 h-7 rounded-full flex items-center justify-center text-sm shrink-0 ${league.iconBg}`}>
        {league.emoji}
      </div>
    )
  }
  return (
    <img
      src={league.logoUrl}
      alt={league.name}
      width={28}
      height={28}
      className={`w-7 h-7 rounded-full object-contain p-1 shrink-0 ${league.iconBg}`}
      onError={() => setErr(true)}
    />
  )
}

function NavItem({ league, active, onClick, coverage }) {

  return (
    <button
      onClick={onClick}
      className={[
        'flex items-center gap-3 w-full px-3 py-1 rounded-xl text-left transition-all duration-150',
        active
          ? 'bg-slate-800/80 text-slate-100'
          : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/40',
      ].join(' ')}
    >
      <LeagueIcon league={league} />
      <span className={`flex-1 text-sm font-semibold leading-tight ${active ? 'text-slate-100' : 'text-slate-300'}`}>
        {league.name}
      </span>
      <SeasonBattery
        watched={coverage?.watched ?? 0}
        total={coverage?.total ?? 0}
        accentColor={league.accentColor}
      />
    </button>
  )
}

function HomeIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
      <polyline points="9 22 9 12 15 12 15 22" />
    </svg>
  )
}

function BarChartIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <line x1="18" y1="20" x2="18" y2="10" />
      <line x1="12" y1="20" x2="12" y2="4" />
      <line x1="6" y1="20" x2="6" y2="14" />
    </svg>
  )
}

function AlarmClockIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="12" cy="13" r="8" />
      <path d="M12 9v4l2.5 2.5" />
      <path d="M5 3 2 6" />
      <path d="M22 6 19 3" />
    </svg>
  )
}

// Season coverage per league: how many of this season's games have been
// watched, out of every game the season holds. Schedules come from the shared
// session cache, so this reuses whatever Home already fetched.
function useSeasonCoverage() {
  const { watchedGames } = useWatched()
  const [schedules, setSchedules] = useState(null)

  useEffect(() => {
    let cancelled = false
    loadAllLeagueGames()
      .then(s => { if (!cancelled) setSchedules(s) })
      .catch(() => {})
    return () => { cancelled = true }
  }, [])

  return useMemo(() => {
    const coverage = {}
    for (const [league, games] of Object.entries(schedules ?? {})) {
      if (!games.length) continue
      // Membership of the season's own fixture list, not a date comparison —
      // dates misfire at a season boundary.
      const ids = new Set(games.map(g => String(g.id)))
      const watched = Object.values(watchedGames).filter(
        g => g.league === league && g.watched && ids.has(String(g.gameId))
      ).length
      coverage[league] = { watched, total: games.length }
    }
    return coverage
  }, [schedules, watchedGames])
}

export default function Sidebar({ activeLeague, onLeagueChange }) {
  const coverage = useSeasonCoverage()
  const { watchedThrough } = useMatchdayProgress()
  const europe = useEuropeCoverage(watchedThrough).combined

  return (
    <aside className="hidden md:flex flex-col w-60 shrink-0 h-screen sticky top-0" style={{ background: 'rgba(6,8,22,0.75)', backdropFilter: 'blur(24px)', WebkitBackdropFilter: 'blur(24px)', borderRight: '1px solid rgba(255,255,255,0.07)' }}>
      {/* Logo */}
      <div className="px-4 pt-4 pb-3">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-full bg-slate-800 border border-slate-700/50 flex items-center justify-center shrink-0">
            <span className="text-lg leading-none">⚾</span>
          </div>
          <div>
            <h1 className="text-base font-bold text-slate-100 leading-tight tracking-tight">Ballpark</h1>
            <p className="text-[11px] text-slate-500">Sports tracker</p>
          </div>
        </div>
      </div>

      {/* Compact enough to fit a laptop screen; scrolls only in a shorter window */}
      <div className="flex-1 min-h-0 overflow-y-auto pb-4 [scrollbar-width:thin] [scrollbar-color:rgba(255,255,255,0.15)_transparent]">
      {/* Home */}
      <div className="px-3 mb-2">
        <button
          onClick={() => onLeagueChange('home')}
          className={[
            'flex items-center gap-3 w-full px-3 py-1 rounded-xl text-left transition-all duration-150',
            activeLeague === 'home'
              ? 'bg-slate-800/80 text-slate-100'
              : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/40',
          ].join(' ')}
        >
          <div className={`w-7 h-7 rounded-full flex items-center justify-center shrink-0 ${activeLeague === 'home' ? 'bg-slate-700' : 'bg-slate-800/60'}`}>
            <HomeIcon />
          </div>
          <span className={`text-sm font-semibold ${activeLeague === 'home' ? 'text-slate-100' : 'text-slate-300'}`}>
            Home
          </span>
        </button>
      </div>

      {/* Leagues section */}
      <div className="px-4 mb-1">
        <p className="text-[10px] font-semibold text-slate-600 uppercase tracking-widest">Leagues</p>
      </div>
      <nav className="px-3 flex flex-col gap-0.5">
        {LEAGUES.map(league => (
          <NavItem
            key={league.id}
            league={league}
            active={activeLeague === league.id}
            onClick={() => onLeagueChange(league.id)}
            coverage={coverage[league.id]}
          />
        ))}
      </nav>

      {/* Previews section */}
      <div className="px-4 mt-2 mb-0.5">
        <p className="text-[10px] font-semibold text-slate-600 uppercase tracking-widest">Previews</p>
      </div>
      <div className="px-3">
        <button
          onClick={() => onLeagueChange('europe')}
          className={[
            'flex items-center gap-3 w-full px-3 py-1 rounded-xl text-left transition-all duration-150',
            activeLeague === 'europe'
              ? 'bg-slate-800/80 text-slate-100'
              : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/40',
          ].join(' ')}
        >
          <img
            src="https://upload.wikimedia.org/wikipedia/en/f/f5/UEFA_Champions_League.svg"
            alt="UEFA Champions League"
            width={28}
            height={28}
            className="w-7 h-7 rounded-full object-contain p-1 shrink-0 bg-white"
          />
          <span className={`flex-1 text-sm font-semibold ${activeLeague === 'europe' ? 'text-slate-100' : 'text-slate-300'}`}>
            Europe
          </span>
          <SeasonBattery
            watched={europe.watched}
            total={europe.total}
            accentColor={EUROPE_COMPETITIONS[0].accentColor}
            title={europe.total ? `${europe.watched} of ${europe.total} league-phase games watched across all three competitions` : undefined}
          />
        </button>
      </div>

      {/* Fantasy section */}
      <div className="px-4 mt-2 mb-0.5">
        <p className="text-[10px] font-semibold text-slate-600 uppercase tracking-widest">Fantasy</p>
      </div>
      <div className="px-3">
        <button
          onClick={() => onLeagueChange('deadlines')}
          className={[
            'flex items-center gap-3 w-full px-3 py-1 rounded-xl text-left transition-all duration-150',
            activeLeague === 'deadlines'
              ? 'bg-slate-800/80 text-slate-100'
              : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/40',
          ].join(' ')}
        >
          <div className={`w-7 h-7 rounded-full flex items-center justify-center shrink-0 ${activeLeague === 'deadlines' ? 'bg-slate-700' : 'bg-slate-800/60'}`}>
            <AlarmClockIcon />
          </div>
          <span className={`text-sm font-semibold ${activeLeague === 'deadlines' ? 'text-slate-100' : 'text-slate-300'}`}>
            Deadlines
          </span>
        </button>
        {/* [view id, fantasy league, label] */}
        {/* Alphabetical */}
        {[['allsvenskan', 'allsvenskan', 'Allsvenskan'], ['bundesligaFantasy', 'bundesliga', 'Bundesliga'], ['uclFantasy', 'championsLeague', 'Champions League'], ['eliteserien', 'eliteserien', 'Eliteserien'], ['fpl', 'premierLeague', 'Premier League'], ['serieAFantasy', 'serieA', 'Serie A']].map(([id, leagueId, name]) => (
          <button
            key={id}
            onClick={() => onLeagueChange(id)}
            className={[
              'flex items-center gap-3 w-full px-3 py-1 rounded-xl text-left transition-all duration-150',
              activeLeague === id
                ? 'bg-slate-800/80 text-slate-100'
                : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/40',
            ].join(' ')}
          >
            <FantasyLeagueIcon league={FANTASY_LEAGUE_MAP[leagueId]} size={28} />
            <span className={`text-sm font-semibold ${activeLeague === id ? 'text-slate-100' : 'text-slate-300'}`}>
              {name}
            </span>
          </button>
        ))}
      </div>

      {/* Analytics section */}
      <div className="px-4 mt-2 mb-0.5">
        <p className="text-[10px] font-semibold text-slate-600 uppercase tracking-widest">Analytics</p>
      </div>
      <div className="px-3">
        <button
          onClick={() => onLeagueChange('stats')}
          className={[
            'flex items-center gap-3 w-full px-3 py-1 rounded-xl text-left transition-all duration-150',
            activeLeague === 'stats'
              ? 'bg-slate-800/80 text-slate-100'
              : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/40',
          ].join(' ')}
        >
          <div className={`w-7 h-7 rounded-full flex items-center justify-center shrink-0 ${activeLeague === 'stats' ? 'bg-slate-700' : 'bg-slate-800/60'}`}>
            <BarChartIcon />
          </div>
          <span className={`text-sm font-semibold ${activeLeague === 'stats' ? 'text-slate-100' : 'text-slate-300'}`}>
            Stats
          </span>
        </button>
      </div>

      </div>

      {/* Footer */}
      <div className="px-4 py-2" style={{ borderTop: '1px solid rgba(255,255,255,0.06)' }}>
        <p className="text-[11px] text-slate-700">Ballpark © {new Date().getFullYear()}</p>
      </div>
    </aside>
  )
}
