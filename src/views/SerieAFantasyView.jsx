import data from '../data/serieAPlayers.json'
import history from '../data/serieAHistory.json'
import { FANTASY_LEAGUE_MAP } from '../constants/fantasyLeagues'
import FantasyLeagueView from './FantasyLeagueView'

// Lazy-loaded from App.jsx, so the league's data stays out of the main bundle.
// The data comes from the user's Kickest exports (npm run seriea:import), not
// a feed: the game is behind a login this app never uses.
export default function SerieAFantasyView() {
  return <FantasyLeagueView league={FANTASY_LEAGUE_MAP.serieA} data={data} history={history} />
}
