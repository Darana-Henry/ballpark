import { useEffect, useMemo, useRef, useState } from 'react'
import { useFantasyData, useLabels, perLeague } from '../contexts/fantasyData'
import { withForm, availability, withCoaches } from '../utils/fantasyPlayers'
import { upcomingFixtures } from '../utils/fantasyFixtures'
import { projectPoints, pickLineup } from '../utils/fantasyLineup'
import { derivePlan } from '../utils/fantasyPlan'
import { replacementsFor, sellPrice, scoringFor } from '../utils/fantasyPlanner'
import { SquadPitch, WithSidePanel } from './FantasySquadPitch'
import { SwapLine } from './FantasyPlanRows'
import { panelStyle, useGames, scrollIntoViewOnPhone } from './fantasyPlanShared'

const derive = perLeague(data => ({
  PICKS: data.mySquad?.picks ?? [],
  // Suggestions are for the round after the squad's: the next deadline.
  ROUND: (data.mySquad?.round ?? 0) + 1,
  LAST: Math.max(...data.fixtures.map(f => f.round ?? 0)),
}))

const CHANGE_BADGE = {
  in: { text: '↑', className: 'bg-emerald-500 text-white', title: 'Start (benched last round)' },
  out: { text: '↓', className: 'bg-red-500 text-white', title: 'Bench (started last round)' },
}

// Tapping a player on the pitch: the best players to swap them for, in
// budget and within the club limit, by gain over the next 3 rounds. Where
// the squad shape allows (the Bundesliga's), that includes other outfield
// positions.
function Replacements({ player, onClose }) {
  const { data } = useFantasyData()
  const { plan, RULES, SQUAD_INFO, ROUND, HORIZON } = derivePlan(data)
  const games = useGames()
  const { R, C, U, K } = useLabels()
  const owned = plan.squad.find(p => p.id === player.id)
  const options = owned ? replacementsFor(owned, { ...plan.common, horizon: HORIZON }, 5) : []
  const sale = sellPrice(owned ?? player, RULES.sellOnFee)
  const rounds = HORIZON > 1 ? `${R}${ROUND}–${ROUND + HORIZON - 1}` : `${R}${ROUND}`
  // On a phone the list opens below the bench, out of sight of a forward's card.
  const ref = useRef(null)
  useEffect(() => scrollIntoViewOnPhone(ref.current), [])
  return (
    <section ref={ref} className="rounded-2xl p-3 scroll-mb-24" style={panelStyle}>
      <header className="flex items-baseline gap-2 mb-1">
        <h3 className="text-sm font-bold text-slate-100">Replace {player.name}</h3>
        <button onClick={onClose} className="ml-auto text-[11px] text-slate-500 hover:text-slate-300">Close</button>
      </header>
      <p className="text-[11px] text-slate-500 mb-2">
        Sells for {C}{sale.toFixed(1)}{U} · up to {C}{(sale + SQUAD_INFO.bank).toFixed(1)}{U} to spend · gain in projected pts over {rounds} (your best XI + {K})
      </p>
      {options.length ? (
        <div className="flex flex-col gap-1">
          {options.map(o => <SwapLine key={o.in.id} swap={o} games={games(o.in)} showOut={false} />)}
        </div>
      ) : (
        <p className="text-xs text-slate-500 py-2">No one in budget at this position: they'd need {C}{(sale + SQUAD_INFO.bank).toFixed(1)}{U} or less and a club you have fewer than {RULES.squadTeamLimit} players from.</p>
      )}
      {options.length > 0 && options[0].gain < 0.05 && (
        <p className="text-[11px] text-slate-500 mt-2">No replacement beats keeping this player over {rounds}.</p>
      )}
    </section>
  )
}

export default function FantasyMyTeam() {
  const { data } = useFantasyData()
  const { PICKS, ROUND } = derive(data)
  const [selected, setSelected] = useState(null)
  const { R, K } = useLabels()
  const lineup = useMemo(() => {
    const { PICKS, ROUND, LAST } = derive(data)
    if (!PICKS.length || ROUND > LAST) return null
    const { byTeam } = upcomingFixtures(data.fixtures, data.teams, ROUND, 1)
    const squad = PICKS.flatMap(pick => {
      const p = withCoaches(data).find(x => x.id === pick.id)
      if (!p) return []
      const player = { ...withForm(p), availability: availability(p), pick }
      const games = byTeam.get(p.team)?.[0] ?? []
      return [{ ...player, games, projection: projectPoints(player, games) }]
    })
    return { squad, ...pickLineup(squad, scoringFor(data.rules)) }
  }, [data])

  if (!lineup) {
    return <p className="text-sm text-slate-500 text-center py-10">{PICKS.length ? 'The season is over.' : 'Your squad couldn\'t be fetched yet.'}</p>
  }

  const { starters, captain, vice, stars, formation } = lineup
  const startingIds = new Set(starters.map(p => p.id))
  // Against the lineup the user actually fielded last round.
  const changeOf = p => (p.position === 5 ? null : startingIds.has(p.id) ? (p.pick.bench ? 'in' : null) : (p.pick.bench ? null : 'out'))
  // A captain counts twice (1.5× where the game says so, Serie A's); star players (the Bundesliga's) half again each.
  const captainTimes = data.rules?.captainMultiplier ?? 2
  const bonus = stars.length ? 0.5 * stars.reduce((sum, p) => sum + p.projection.points, 0) : (captainTimes - 1) * (captain?.projection.points ?? 0)
  const total = starters.reduce((sum, p) => sum + p.projection.points, 0) + bonus + (lineup.coach?.projection.points ?? 0)
  const moves = starters.filter(p => p.pick.bench).length
  const lastCaptain = lineup.squad.find(p => p.pick.captain)
  const lastStars = new Set(lineup.squad.filter(p => p.pick.star).map(p => p.id))
  const newStars = stars.filter(p => !lastStars.has(p.id))
  const short = list => list.map(p => p.shortName).join(', ')
  const { plan: squadPlan, RULES: squadRules } = derivePlan(data)
  const canReplace = Boolean(squadPlan)
  // What one of these players would sell for, when the sell-on fee makes it
  // less than the price (shown in brackets, as in Ideal team).
  const sellsFor = p => {
    const owned = squadPlan?.squad.find(x => x.id === p.id)
    return owned ? sellPrice(owned, squadRules.sellOnFee) : null
  }

  return (
    <div className="max-w-3xl lg:max-w-none">
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 mb-4">
        {[
          [R === 'GW' ? 'Gameweek' : 'Matchday', `${R}${ROUND}`, `from your ${R}${data.mySquad.round} squad`],
          ['Formation', formation, data.mySquad.formation ? `best projected XI · you played ${data.mySquad.formation}` : 'best projected XI'],
          ['Projected', `${total.toFixed(1)} pts`, stars.length ? 'star players at 1.5×' : captainTimes === 2 ? 'captain counted twice' : `captain counted ${captainTimes}×`],
          stars.length
            ? ['Star players', short(stars), 'best DEF, MID and FWD']
            : ['Captain', captain?.shortName ?? '–', `vice ${vice?.shortName ?? '–'}`],
        ].map(([label, value, note]) => (
          <div key={label} className="rounded-xl px-3 py-2" style={panelStyle}>
            <p className="text-[10px] uppercase tracking-wider text-slate-500">{label}</p>
            <p className="text-base font-bold text-slate-100 truncate">{value}</p>
            <p className="text-[11px] text-slate-500 truncate">{note}</p>
          </div>
        ))}
      </div>

      <p className="text-xs text-slate-400 mb-3">
        {moves ? `${moves} change${moves > 1 ? 's' : ''} from your ${R}${data.mySquad.round} lineup (↑ start, ↓ bench)` : `Same XI as your ${R}${data.mySquad.round} lineup`}
        {lastCaptain && captain && lastCaptain.id !== captain.id ? ` · captain moves from ${lastCaptain.shortName} to ${captain.shortName}` : ''}
        {stars.length && lastStars.size && newStars.length ? ` · new star player${newStars.length > 1 ? 's' : ''}: ${short(newStars)} (★)` : ''}.
        {canReplace && <span className="text-slate-500"> Tap a player for their best replacements.</span>}
      </p>

      <WithSidePanel
        side={selected && <Replacements key={selected.id} player={selected} onClose={() => setSelected(null)} />}
        hint={canReplace ? 'Tap a player on the pitch to see their best replacements here.' : null}
      >
        <SquadPitch
          lineup={lineup}
          cardProps={p => ({
            // "season points | price", as on the Ideal team pitch.
            price: { now: p.price, sells: sellsFor(p) },
            badge: CHANGE_BADGE[changeOf(p)],
            selected: selected?.id === p.id,
            onClick: canReplace ? () => setSelected(s => (s?.id === p.id ? null : p)) : undefined,
          })}
        />
      </WithSidePanel>

      <p className="text-[11px] text-slate-600 mt-3 leading-relaxed">
        Under each name are the player's season points so far and their current price{squadRules?.sellOnFee ? ' (in brackets, what he\'d sell for when that\'s less)' : ''}. The white number is projected points: form (points per round, mostly the last 4) × fixture (easier opponents score more, double rounds count twice) × chance of playing.
        Hover a player for the breakdown. {data.source
          ? `Built from your last app export (${R}${data.mySquad.round}), so changes since then show after the next import.`
          : `Built from the squad the game shows publicly, so transfers you've made since ${R}${data.mySquad.round} won't appear until that round's deadline passes.`}
        {stars.length > 0 && ` ★ marks the suggested ${K}: the best starting defender, midfielder and forward, who score 1.5×.`}
      </p>
    </div>
  )
}
