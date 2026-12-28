import { useState, useEffect } from 'react'
import { LAKERS_ID, cachedScorers, fetchScorers, pickScorers } from '../api/nbaScorers'

// Points scored are a spoiler: only mount this for a watched, finished game.
export default function NbaTopScorers({ gameId }) {
  const [rows, setRows] = useState(() => cachedScorers(gameId))

  useEffect(() => {
    let cancelled = false
    fetchScorers(gameId)
      .then(r => { if (!cancelled) setRows(r) })
      .catch(e => console.warn('NBA scorers failed:', e.message))
    return () => { cancelled = true }
  }, [gameId])

  if (!rows?.length) return null
  const scorers = pickScorers(rows)
  // Team tags only where the list is drawn from both sides.
  const bothTeams = scorers.some(s => s.teamId !== LAKERS_ID)

  return (
    <div className="border-t border-slate-800/60 py-2 mb-1">
      <p className="text-[10px] font-bold uppercase tracking-widest text-slate-600 mb-1">Top scorers</p>
      {scorers.map(s => (
        <p key={s.id} className="flex items-center justify-between gap-2 text-xs">
          <span className="text-slate-400 truncate">
            {s.name}
            {bothTeams && <span className="text-slate-600"> · {s.team}</span>}
          </span>
          <span className="font-bold tabular-nums text-slate-200 shrink-0">{s.pts} pts</span>
        </p>
      ))}
    </div>
  )
}
