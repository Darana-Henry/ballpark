# Ballpark — Sports Tracker

Personal sports tracker web app. React + Tailwind + Firebase Firestore, deployed to GitHub Pages.

## Stack
- **React 19** + **Vite 8** — `npm run dev` to start, `npm run deploy` to push to GitHub Pages
- **Tailwind CSS v4** — CSS-first config via `@import "tailwindcss"` in `src/index.css`; plugin added in `vite.config.js`
- **Firebase Firestore** — credentials in `src/firebase.js` (user fills in their own)
- **gh-pages** — `npm run deploy` builds and pushes to the `gh-pages` branch

## Leagues Tracked

| League | Scope | Data Source | Team IDs |
|--------|-------|-------------|----------|
| MLB ⚾ | LA Dodgers (ID 119) + all playoffs | `https://statsapi.mlb.com/api/v1` | Dodgers: 119 |
| NBA 🏀 | LA Lakers + all playoffs | ESPN: `https://site.api.espn.com/apis/site/v2/sports/basketball/nba` | Lakers ESPN ID: 13 |
| NFL 🏈 | All games + all playoffs | ESPN: `https://site.api.espn.com/apis/site/v2/sports/football/nfl` | All teams |
| BBL 🏏 | All games + playoffs | CricAPI (free key, user provides) | — |
| MLS ⚽ | Inter Miami (all competitions) + every MLS Cup Playoffs game | ESPN `soccer/usa.1` (+ cups) | Inter Miami ESPN ID: 20232 |

## File Structure

```
src/
  App.jsx                     Main layout — sidebar + routing + Firebase banner
  firebase.js                 Firebase init (user fills credentials here)
  main.jsx                    Entry point
  index.css                   Tailwind + dark theme base styles
  constants/
    leagues.js                League config: id, name, emoji, colors, Tailwind classes
  contexts/
    WatchedContext.jsx         React context wrapping useWatchedGames hook
  hooks/
    useWatchedGames.js         Firestore real-time onSnapshot + toggleWatched
  api/
    mlb.js                    MLB Stats API — fetchMLBGames() → normalized Game[]
    espn.js                   ESPN API — fetchNBAGames(), fetchNFLGames()
  components/
    Sidebar.jsx                Desktop left sidebar navigation
    MobileNav.jsx              Mobile bottom tab bar
    GameCard.jsx               Game card: teams, score, status, highlight link, watched toggle
    LoadingSpinner.jsx
    EmptyState.jsx
  views/
    MLBView.jsx                MLB tab — filters: Recent/All/Playoffs
    NBAView.jsx                NBA tab
    NFLView.jsx                NFL tab — fetches all 18 regular + 5 playoff weeks in parallel
    BBLView.jsx                BBL placeholder — prompts for CricAPI key, stores in localStorage
    StatsView.jsx              Stats dashboard — per-league watched counts + W/L records
```

## NBA Top Scorers

A watched, finished NBA card lists three scorers with their points (`NbaTopScorers.jsx`, `src/api/nbaScorers.js`, ESPN `summary`): the Lakers' top three in a Lakers game, else the top three of both teams together. Nothing is fetched or shown before the game is marked watched.

## BBL Season

The CricAPI series id is stored with the schedule in Firestore `bblCache/current`. Once the stored games are from an earlier season, `src/api/bbl.js` searches for the newest men's Big Bash series and moves to it, both on load and on Update.

## MLS Playoffs

MLS playoff games are found by `season.slug` (`eastern-conference-playoffs---round-one`, …; `playoffRound` in `src/api/mls.js`), not season type 3, which ESPN no longer uses. The Playoffs tab groups them by that round and hides each score until the game is marked watched.

## Normalized Game Object

All API modules normalize to this shape:
```js
{
  id: string,
  league: 'mlb' | 'nba' | 'nfl' | 'bbl',
  homeTeam: { id, name, abbreviation, logo },
  awayTeam: { id, name, abbreviation, logo },
  homeScore: number | null,          // null if not started
  awayScore: number | null,
  status: 'scheduled' | 'live' | 'final',
  statusDetail: string,              // "Final", "Top 5th", "7:05 PM ET"
  gameDate: Date,
  gameType: string,                  // "Regular Season", "Wild Card", etc.
  highlightUrl: string | null,       // MLB recap or ESPN game page
  venue: string | null,
}
```

## Firestore Structure

Collection: `watchedGames`
Document ID: `{league}_{gameId}` (e.g. `mlb_778556`)
Fields: `{ watched, league, gameId, homeTeam, awayTeam, homeTeamId, awayTeamId, homeScore, awayScore, statusDetail, gameDate, status, gameType, updatedAt }`

Collection: `matchdayProgress` (Europe tab)
Document ID: `{competition}_{season}` (e.g. `ucl_2026`)
Fields: `{ competition, season, watchedThrough, updatedAt }` — last league-phase matchday marked watched; later matchdays are spoiler-locked

Firestore rules should allow read/write (personal use, no auth):
```
match /{document=**} { allow read, write: if true; }
```

## GitHub Pages Deployment

1. Set `homepage` in `package.json` to `https://YOUR_USERNAME.github.io/ballpark`
2. `vite.config.js` already sets `base: '/ballpark/'`
3. Run `npm run deploy` — builds and pushes to `gh-pages` branch

## Design

- **Dark theme** — primary bg `#0d0d14`, sidebar `#111118`, cards `#161622`
- **League accent colors**: MLB=blue-500, NBA=purple-500, NFL=emerald-500, BBL=amber-500
- **Watched card style**: green border glow + dark green tint (`.watched-card` CSS class)
- **Mobile**: bottom tab bar; **Desktop**: 240px left sidebar
- All logos loaded directly from MLB static CDN (`https://www.mlbstatic.com/team-logos/{id}.svg`) and ESPN API responses

## Adding BBL Support

When the user provides their CricAPI key:
1. Add `src/api/bbl.js` using `https://api.cricapi.com/v1/cricScore?apikey={key}`
2. Normalize to the same Game shape above
3. Update `BBLView.jsx` to call the API once the key is in localStorage
4. Match BBL on team names (no numeric IDs in CricAPI)

## NFL Catch-Up Pace

The NFL queue's Season Record card (`SeasonStatsPanel`'s `catchUp` prop, from `src/hooks/useCatchUpPlan.js`) shows `NFLCatchUpPace.jsx` in place of the big watched count (maths in `src/utils/catchUp.js`): games a day to be caught up when the playoffs start, so they can be watched live without a spoiler-prone backlog. It counts every regular-season game not watched or skipped (played already or still to come) over the days left, counting today, until the start of the first playoff day. ESPN lists the playoff games with teams TBD; failing that, it's the Saturday after the last regular-season game. Recent pace is NFL games marked watched (`updatedAt`) in the last 14 days. Once the playoffs start the card goes back to the watched count.

Cricket's Matches queue uses the same card and maths (`paceToDeadline` in `catchUp.js`, `src/hooks/useCricketCatchUp.js`) with 31 December as the deadline: a T20I, ODI or BBL game is one event, a Test five (its day-rows), counting this year's international matches and this BBL season's games before the new year that aren't watched, skipped or not played (`isNotPlayed`).

## Boundary Tracker Panel

Under the over grid, `TrackerMatchPanel.jsx` marks the match watched or skipped (the same `toggleWatched`/`toggleDismissed` as the card; buttons drop focus since Space is the boundary key) and shows the series so far from `src/utils/cricketSeriesStatus.js`: a bilateral series' score in that format counting only the other matches the user has seen, or each side's record in a tri-series, tournament or the BBL season. Under the series score, `MatchInfo` shows the captains, date, ground and ground size, all read on demand when the tracker opens and cached for the session. Captains come from ESPN's public cricket API first (`src/api/espnCricket.js`: `site.api.espn.com/.../cricket/8676/summary?event=<Cricinfo match id>`, the playing XI's `captain` flag, so stand-ins show; the league segment isn't checked, and it 5xxs now and then, so one retry), else the tour article's Wikipedia "Squads" table (`fetchCaptains` / `parseSquadCaptains` in `wikiCricket.js`, `(c)` per team and format). Cricinfo's own API and the ICC's (pulselive) refuse non-browser and cross-origin requests. Ground size is the playing area from the ground's Wikipedia article (`fetchGroundDimensions`: infobox `dimensions` or a "playing dimensions" line; a search hit only counts if its title names the ground), about 1 ground in 5 has it, mostly Australian; it's the field, not the match's rope, which no free source publishes. BBL (CricAPI ids) gets no captains. The same ESPN summary gives the toss (its `toss` note) and both XIs (role, `captain`, wicketkeeper, `debuts`), shown in a "Playing XIs" popover (Esc closes it before the tracker); nothing else in that response is read, since its notes and linescores carry scores. ESPN answers 403 to a `HeadlessChrome` user agent, so screenshot tests need a normal one. Each side's form is its last 5 games before this one in the same format and venue role (`recentForm` in `cricketSeriesStatus.js`): the home side's at home, the away side's away (neutral counts as away), the host taken from the series name (`seriesHost`: "X tour of Y" → Y, "(in Z)" → Z, else a team named in it; unknown hosts, e.g. ICC events, are left out). Unwatched games show as "?" without a result; BBL shows each side's last 5. The "This match" box also says how many days after the match it's being watched. The tracker never scrolls: grid rows share the grid card's height (20–36px each). Behind the boundary-gap line, each over has a column of blocks, one per boundary in the hitting side's colour, rising from the gap line's zero, on its own scale (6 blocks fill the room above zero, at least 40% of the plot). The two sides overlap in one column (height = the larger count): the side marked first counts as batting first, and the other side's blocks paint over its bottom ones.

In the Series tab and Results Log, a match marked Not interested (a Test: every played day-row) is a red `dismissed` block (`isMatchDismissed` in `cricketDayRows.js`) and counts as done like a watched one: a series of watched / not-interested / not-played matches is hidden by "Hide watched" and shows its result.

## Transfers Tabs

`scripts/fetch-transfers.mjs` (`npm run transfers`, in the deploy workflow; `node scripts/fetch-transfers.mjs nfl mlb` for some) writes `src/data/transfers/<league>.json`, lazily imported by `src/components/TransfersTab.jsx` (a Transfers tab in the MLB, NBA, NFL, EPL, MLS and BBL views). Teams: Dodgers (MLB's `statsapi` transactions + season stats), Lakers and Packers (ESPN's team transactions, plain sentences parsed for position + name, players found by name with ESPN's search for age, stats and the latest RotoWire note, shown only when it's about a move), Man United and Inter Miami (Transfermarkt `.co.in` arrivals/departures with market value and fee in rupees, converted with the ECB rate from Frankfurter; manager history; Wikipedia intros), BBL league-wide (the season's "List of … Big Bash League personnel signings" page plus the season page's coaching changes). The NFL file also has `leagueMoves`: trades around the league. US head-coach changes compare ESPN's head coach this season with last.

Two windows per league, `current` (since that league's off-season began, `BOUNDARY` in the script) and `previous` (the year before); the tab opens on the previous one while the current one is empty. Moves are `in` / `out` / `extension` / `coach` / `depth` (practice squad, two-way, minor-league and similar, hidden by default), `trade: true` for trades, split into both directions at "in exchange for" / "for". Each arrival is paired with the departure nearest in date at the same position group and judged on one number (OPS or ERA, points per game, market value; none for the NFL): within ±13% is "Sideways". The tab's blurb is built only from fetched fields. Player details carry over between runs (only `checked: true` ones, so failed lookups retry), at most 300 new lookups per league per run, ESPN searches spaced 250 ms apart since a fast run gets refused. The workflow doesn't commit the files back, so refresh the committed copies now and then.

## Fantasy Deadlines

`scripts/fetch-fantasy-deadlines.mjs` (`npm run fantasy:deadlines`) runs in the deploy workflow every 6 hours and writes:
- `src/data/fantasyDeadlines.json`: every round's deadline, imported by the Deadlines tab and Home strip (committed as the fallback when a source is down)
- `public/fantasy-deadlines.ics`: subscribable calendar, gitignored; each event runs from 1 hour before a deadline to the deadline

Sources: Premier League, Eliteserien and Allsvenskan fantasy expose official deadlines at `/api/bootstrap-static/` on their fantasy domains. Bundesliga, Serie A and Champions League fantasy lock 5 minutes before the matchday's first kickoff, computed from ESPN fixtures (UEFA's own feed has official deadlines too and answers Node's fetch, though not curl; see the Champions League fantasy tab, but this script doesn't use it yet). None allow browser CORS, so nothing here is fetched client-side.

## Europe Tab: Premier League Gameweeks

ESPN has no gameweek field, so `scripts/fetch-pl-gameweeks.mjs` (`npm run pl:gameweeks`, in the deploy workflow) maps every ESPN Premier League match id to its official FPL gameweek in `src/data/plGameweeks.json` (committed as the fallback). Teams are paired across the two sources by their sets of kickoff times, not by name. Serie A and the Bundesliga have no official round feed, so `groupByTeamRounds` in `src/utils/leaguePhase.js` puts each fixture in the earliest round neither team has played (a postponed match keeps its original round). Per-competition differences (zones, tag thresholds, tiebreakers, round wording) live in rules objects in `src/utils/leaguePhase.js`.

## Fantasy League Tabs (Premier League, Eliteserien, Allsvenskan, Champions League, Bundesliga)

All three games run on the Premier League's fantasy platform, so one script and one set of panels serve them all. `scripts/fetch-fantasy-players.mjs <league>` (`npm run fpl:players`, `npm run eliteserien:players`, `npm run allsvenskan:players`, all in the deploy workflow) writes `src/data/<league>Players.json` (league keys `premierLeague`, `eliteserien`, `allsvenskan`; committed as the fallback). Per-league settings (API, ESPN slug, Transfermarkt path, the user's entry id, the overall league id, the season's months, whether to write the Europe round map) are in its `LEAGUES` table. Seasons are named as the games name past seasons: `2026` for the Nordic leagues (March–December), `2026/27` for the Premier League (August–May). The file holds every player's points and minutes per finished fantasy round (event ids 1–30, not league round numbers), plus:
- `penalties` `{ taken, scored, last }` from ESPN (`eng.1`, `nor.1`, `swe.1`) match `keyEvents` (`penalty---saved` names the goalkeeper, so it's skipped)
- `absence` (injury/suspension) and `yellowCards` (one booking from a ban) from Transfermarkt's `.co.in` mirror (`.com` doesn't answer scripted requests; Sofascore returns 403). Its tables are found by heading ("injured players", "Suspensions", "Risk of suspension"), not position: an empty list has no table at all
- `mySquad`: the user's picks for the latest round past its deadline. `entryId` is the number in `<game site>/entry/<id>/history` and is new every season, so update it in `LEAGUES` (or set `PREMIERLEAGUE_ENTRY_ID` / `ELITESERIEN_ENTRY_ID` / `ALLSVENSKAN_ENTRY_ID`) when a season starts. Also `bank`, `chipsUsed`, points per round and an estimated `freeTransfers` (replayed from the history: +1 a round up to the cap, none used or gained in transfer-chip rounds, a rule checked against 200 top FPL managers' hits as well as the user's; the script logs any round where the replay disagrees with the hit actually paid). Each pick's `purchasePrice` is the cost of its latest transfer in, skipping one-round chips (every `chip_type: transfer` chip but the wildcard: `freehit`, `rich`, Allsvenskan's `uteam`), else the start price
- `rules`: squad limit, sell-on fee, free-transfer cap and the game's chip windows with their `chip_type`
- `fixtures`: every fixture from the game's `/fixtures/` feed (round, kickoff, scores once finished); `teams` is filtered to clubs with fixtures, since the games also list clubs outside the league
- `topManagers`: the overall league's (FPL "Overall" 314, Eliteserien "Totalt" 329, Allsvenskan "Placering" 315) top 50 squads and captains for the same round as `mySquad`

Names are matched across sources by normalized given name + surname word, with club as tiebreaker. If one source fails, its part is carried over from the existing JSON. Status = official fantasy `status`, with Transfermarkt filling absences the game hasn't flagged.

`src/views/FantasyLeagueView.jsx` is the shared tab; `PremierLeagueFantasyView.jsx` (view id `fpl`; `epl` is the Man United tab), `EliteserienFantasyView.jsx` and `AllsvenskanFantasyView.jsx` only import their league's two data files and are lazy-loaded in `App.jsx`, so no league's data is in the main bundle. The league's data reaches every panel through `src/contexts/fantasyData.js` (`useFantasyData`; `perLeague` caches each panel's derived tables per data file). Panels, all in `src/components/Fantasy*.jsx`: Players (filter chips include "Played in last 7 / 4", hiding anyone with no minutes in those rounds unless all of them are unknown; form windows from `src/utils/fantasyPlayers.js`, team position, next 3 fixtures with the team's projected goals and clean-sheet chance under each, and sortable Avg (difficulty) / Proj G / CS % over the next 1, 2 or 3 rounds from a "Next [1|2|3]" segmented control, fixture columns past it dimmed), My team (pitch view of the suggested XI, bench order and captain for the round after `mySquad.round`, from `src/utils/fantasyLineup.js`: form × fixture × the game's `chance` of playing; tap a player for their top 5 replacements, in a side panel beside the pitch on wide screens via `WithSidePanel`), Ideal team (the best 15 on the user's budget, bank plus sell prices, for the next round or next 3: keep / bring in / drop; tap a player for why, from `src/utils/fantasyExplain.js`, which pairs ins with outs by position and price), Transfers (a greedy 1–5 transfer plan over the next 3 rounds scored as best XI + captain, within budget, sell-on fee and the 3-per-club limit; dead weight), Chips (a calendar of the next 5 rounds, one chip a round, and per chip who: the squad a wildcard / free hit / unlimited-budget chip would field, or the players a boost chip scores through and transfers that raise it), Best by club (the user's Eliteserien sheet's "The Best Lads": each club's top two scorers per position over the season or last 7/4 rounds, in green when above the average best player, price in yellow when that player is also cheaper than the average best player there), Fixtures, Top managers (the top 50 teams with links to `<league.site>/entry/<id>/event/<round>`, tap one to filter the table to its squad; per player the share owning, captain count and which top-10 ranks own them) and Performance (this season against the previous one round by round, and every season's final rank). The engine is `src/utils/fantasyPlanner.js` (scoring, swap search, `bestSquad`: single swaps then paired swaps, a downgrade funding an upgrade; chip labels, effects and `kind` in its `CHIPS` table, effects per fan guides since the feeds don't describe them, `uteam`'s unconfirmed); `src/utils/fantasyPlan.js` builds the shared per-league plan (`derivePlan`), caches rebuilt squads (`rebuiltSquad`) and the chip plan (`chipPlan`). The squad pitch is `FantasySquadPitch.jsx`.

### Champions League fantasy tab

UEFA's game isn't on that platform, so `scripts/fetch-ucl-fantasy.mjs` (`npm run ucl:players`, in the deploy workflow) writes `src/data/championsLeaguePlayers.json` in the same shape from UEFA's public feeds under `gaming.uefa.com/en/uclfantasy/services/feeds/` (paths and the season's `tourId` come from the game's own `config/web.json`, so a new season needs no change): `fixtures/fixtures_{tour}_en.json` (kickoffs in Paris time, converted to UTC), `players/players_{tour}_en_{md}.json` (one per finished matchday; `curGDPts` is that matchday's points) and `constraints/constraints_{tour}.json` (budget, per-club limit). Minutes per matchday only exist per player (`popupstats/popupstats_{tour}_{id}.json`), so a single new matchday's minutes come from the change in season minutes and the per-player feed is only read when several matchdays are new (the first run). Players also carry `goals`, `assists`, `cleanSheets`, `saves`, `ballsRecovered` and `playerOfMatch`, shown as G/A/CS columns. Status `I`/`D`/`S`/`NIS` map to the platform's `i`/`d`/`s`/`u`; doubtful or "unlikely to start" is a 50% chance; `yellowCards` is set at 2, 4, 6 (UEFA bans on the 3rd, 5th, 7th). curl's requests to this host hang, Node's fetch is answered. The user's team, leaderboards and history need a UEFA login, which this project never uses, so `mySquad`/`topManagers` are null, there's no history file, and `FantasyLeagueView`'s `needs` hides My team, Transfers, Chips, Top managers and Performance. Ideal team stays: with no `mySquad`, `derivePlan` still builds the plan (empty squad, `rules.budget` as the bank, starting at `nextRound`) and `rebuiltSquad` starts from the cheapest legal 15 (`cheapestSquad`), so the panel shows the best 15 from scratch, tapping a player for `whyPick` in `fantasyExplain.js`; the tab is view id `uclFantasy`. The league's `roundShort` ('MD') and `currency` ('€') in `fantasyLeagues.js` label the shared panels via `useLabels()`.

### Bundesliga fantasy tab (imported from app exports)

The Bundesliga Fantasy Manager is app-only with no public feed (`fantasy.bundesliga.com` forwards to the app's page), so its data comes from the user's own exports: a separate tool in their `falcon-fighting-fantasy` repo reads the app on their phone and writes CSVs per run to `exports/bundesliga/YYYY-MM-DD/` (plus `rules.csv` one level up). No login passes through this project. `npm run bundesliga:import [-- <exports/bundesliga folder>]` (`scripts/import-bundesliga-fantasy.mjs`; default folder `/home/henry/IdeaProjects/falcon-fighting-fantasy/exports/bundesliga`, or `BUNDESLIGA_EXPORTS`) is run by hand, not in the deploy workflow, and writes `src/data/bundesligaPlayers.json` and the append-only `bundesligaHistory.json` in the same shape as the other leagues. Only folders named exactly `YYYY-MM-DD` (run dates, not matchday dates) are read, oldest first: the round files (`player_rounds`, `player_actions`, `my_rounds`, `my_team_rounds`) merge, a newer folder winning per player and matchday (weekly runs, `mode=latest`, only export the latest matchday; points can be corrected until noon the next day), while `players.csv`, `my_team.csv` and `my_team_info.csv` come from the newest folder (a player it no longer lists is dropped; a matchday with no row is 0). `player_rounds.csv` is the true matchday score: where the app's action breakdown doesn't add up to it, the importer adds a "Breakdown gap" action (group `underlying`) for the difference and lists them in `source.breakdownGaps`; the run's warnings show in a collapsible notice. `players.csv`'s `total_points` can include a matchday still being played (`points_in_progress_round` is ignored), so it isn't checked against the matchdays. `player_key` (`name|club` slug) is the player id. A `players.csv` row with `details_read=false` (a run still in progress) only has totals: those players get null matchdays plus `totalPoints`/`avgPoints`; `withForm` uses the season total and estimates last 7 / last 4 as the total spread over every matchday so far (not the app's average, which is per game played and flatters part-timers), shown with `~` in Best by club, and the tab shows a notice with `source.unread` and the export's `warnings`. Fixtures come from ESPN `ger.1` (clubs matched to ESPN teams by distinctive name words, ESPN team ids as team ids; team `name` is ESPN's short name, e.g. "Bayern", "Köln", with the app's club name as `fullName`, shown on hover in the Players table); ESPN has no matchday, so played fixtures take theirs from the export's match text and the rest the earliest round neither club has played. Penalties and Transfermarkt absences come through `scripts/lib/fantasyEnrich.mjs`, shared with `fetch-fantasy-players.mjs`. Overall rank is only known for each run's latest matchday, so Performance's rank line fills in over time. Each player also carries `actions`: per matchday, `[actionType, count, points]` per scoring action from `player_actions.csv` (they add up to the matchday's points; `[]` not played, null not broken down yet), typed by the top-level `actionTypes` (`{ name, category, group }`). Groups: `minutes` (playing time), `returns` (the "Goals & Assists" category, the team's goals, clean sheets and goals conceded, penalty saves: rare or not the player's own doing) and `underlying` (everything else: duels, passes, recoveries, shots, saves, less fouls, cards and misplaced passes). The Underlying sub-tab (`FantasyUnderlying.jsx`, `needs: 'actionTypes'`, so Bundesliga only; maths in `src/utils/fantasyActions.js`) shows each position's average regular game split into the three, and per player points per game played split the same way, "repeatable" (minutes + underlying) per game, its share of the points and per €m, over the season or last 4, filtered by position, price cap and regulars (half the window's matchdays played); repeatable in green above the position's average regular, price in yellow when also cheaper than them; tap a player for their matchdays and every action per game. The Steady Ideal sub-tab (`FantasySteadyIdeal.jsx`, also `needs: 'actionTypes'`) is the Ideal team panel run unchanged inside a second `FantasyDataContext.Provider` on `steadyData(data)` (`fantasyActions.js`, cached per data file so its plan is too): each broken-down matchday's points become minutes + underlying + `OWN_RETURNS` (0.25) of the player's own returns + the rest of their position's average returns per game; matchdays not broken down keep their points, and `seasonPoints` keeps the real total for the pitch cards (`PlayerCard` shows `seasonPoints ?? total`). 0.25 came from a backtest on the 2026/27 exports (matchdays 1–4 → 5–8, 1–5 → 6–8, 3–6 → 7–8): MAE about 37 pts a game against 46 for total-points form, as good or better in every split; rerun it as more matchdays arrive. Above the pitch it lists who differs from the ordinary Ideal team over the next 3 matchdays.

Game rules that differ, carried in `rules` and honoured by the shared planner (other leagues unchanged): `captaincy: 'stars'` (3 star players, the best starting DEF, MID and FWD, score 1.5×, instead of a captain: `scoringFor` → `squadScore`/`pickLineup`, ★ on the pitch, `useLabels().K` wording); `squadShape` (2 GK, 4–6 DEF, 4–6 MID, 2–4 FWD, so outfield transfers can change position: `positionFits` in the swap search; `pairMoves` pairs leftovers across positions); no sell-on fee and no `purchasePrice` (sells at market value); 5 transfers a window with no points hits (`transferCost: 0`, plans capped at the allowance) and `unlimitedTransfersAfter` breaks (`mySquad.unlimitedTransfers` before the next matchday); no chips (Chips hidden, `needs: 'chips'`); `pointsScale` (median average points / 3) so explanation thresholds suit 100–400-point matchdays. View id `bundesligaFantasy`, labels MD and €.

### Serie A fantasy tab (imported from falcon-fighting-fantasy exports)

Serie A's game is Kickest (Dunkest), behind a login this project never uses. The user's `falcon-fighting-fantasy` repo (package `seriea2`) logs in and writes `data/seriea2/` (default folder; override with argv[2] or `SERIEA_EXPORTS`). `npm run seriea:import` (`scripts/import-seriea-fantasy.mjs`, run by hand, not in the deploy workflow) writes `src/data/serieAPlayers.json` and the append-only `serieAHistory.json` in the shared shape. View id `serieAFantasy`, league id `serieA` (`roundShort` MD, `priceUnit` ' CR': prices are credits, so `useLabels().U` follows a price instead of a hardcoded "m").

Read: `snapshot.json` (the truth: the game's player ids, each round's raw stats row per player, `minutes`, `popularity`), `output/seriea2_my_rounds.tsv`, `seriea2_my_team.tsv` ("Current round" rows are the picks), `seriea2_top_managers.tsv` (top 10; no manager ids, so rank is the id; "Squad For Round" is the last finished round until the deadline passes). The points, minutes and underlying TSVs repeat the snapshot and aren't read. Run `DELTA`/`FULL` in the other repo first; the importer only reads.

What differs and how it's handled:
- **Coach** (16 in a squad, 2 GK / 5 DEF / 5 MID / 3 FWD / 1 coach): he costs budget, counts toward the 4-per-club limit and must be picked, so he's planned like a player. Coaches stay out of `data.players` (tables and filters are about players) and sit in `data.coaches` in player shape (`position: 5`, minutes 90 for each round his club played); `rules.coach: true` switches the slot on. `withCoaches(data)` (`fantasyPlayers.js`) merges them for the planner and My team, `quotaFor(rules)` adds the coach place to the squad quota, `pickLineup` returns him as `lineup.coach` (outside the XI and bench) and `squadScore` always adds his projection (outside the captain bonus). He's swapped for another coach only (`positionFits`), the pitch shows a Coach box under the bench, and `positionLabel` names position 5 'COACH'. The user's coach is in `mySquad.picks`; the budget is the whole squad's value (`bank: 0`).
- **Transfers**: no free ones, 5 pts each (`maxFreeTransfers: 0`, `transferCost: 5`), free in the breaks after MD11, 20, 29 (`unlimitedTransfersAfter`). Transfers and Ideal team show "−5 pts each" and net after hits.
- **Captain 1.5×** (`rules.captainMultiplier`, default 2), **4 per club**, and `rules.formationLimits` (DEF 3–5, MID 3–5, FWD 1–3 are exactly the seven legal formations; the default limits allow 2 midfielders). `scoringFor` carries `captain` and `limits` into `pickLineup` and `squadScore`. No chips (`chips: []`, tab hidden).
- **Decimal points**: `sumLast` in `fantasyPlayers.js` rounds to 2 decimals.
- **Names**: the stats table abbreviates ("D. Malen"); full names exist only for players in the user's or the top managers' squads (those get `fullName`). ESPN and Transfermarkt names are matched by initial + surname word (`matchByInitial`); expect a few unmatched, which the run logs. No injury flag in the exports, so status comes from Transfermarkt absences alone.
- **Prices**: `quotation` is the price at that round; only the user's squad has current (post-round) prices, so others lag one price update.
- **Fixtures**: ESPN `ita.1`; clubs are the hardcoded `CLUBS` table (game abbreviation → ESPN abbreviation; the Java `TeamNames` lists Verona where the 2026/27 table has Venezia, and an unknown abbreviation fails the run). Each fixture takes the earliest round neither club has played that the snapshot agrees with (both clubs had players with minutes).
- **Underlying / Steady Ideal** (`actionTypes`): the stats columns scored with the game's table (`ACTIONS`). The scores disagree with the rules file in three places, and the scores win: a clean sheet pays GK 10, DEF 5, MID 0 (the file says 10/10/5); a goalkeeper's failed pass costs nothing; defenders and midfielders only have the inside/outside-box goals-conceded columns (DEF −1 each, MID none). Penalty goals pay 10 but no column separates them, so they show as a "Breakdown gap" line (about 77 of ~3,000 player-rounds, listed in `source.breakdownGaps`); a few +1 gaps are unexplained. `returns` = goals, assists, clean sheets, goals conceded, cards, penalties; `underlying` = the rest, as the Java `UnderlyingScorer` splits it.
- **History**: `overallRank`, `hits` and `bench` are null (the exports show none); `transfers` is stored. The user's team name and overall rank aren't in the files (`mySquad.name` is "My team", `rank` null), and Performance copes with a season without a final rank.

Fantasy leagues are listed alphabetically in the sidebar and phone nav. Every pitch card in My team, Ideal team and chip squads shows "season points | price" (e.g. `1,686 pts | € 10.2`; stacked on phones), and for an owned player the sell value in brackets when the sell-on fee makes it less; the white number stays the projection.

The games publish no difficulty ratings, so `src/utils/fantasyFixtures.js` rates each fixture 1–5 from the opponent's points per game (half season, half at that venue) on fixed cut-offs, gives each fixture projected goals for/against and a clean-sheet chance from a Poisson model of this season's results (attack × opponent defence × the league's venue average, shrunk toward average by 4 phantom games; team-level, not per player), In the Players table and the Fixtures sub-tab each fixture cell (`FixtureCell`) reads `OPP(H) · 7` (opponent's league position) and is split in two shades: left the team's projected goals, right its clean-sheet chance, each rated 1–5 against the league's own next 7 rounds of fixtures cut into fifths (`shadeBands` in `FantasyFixtures.jsx`, key in `ShadeLegend`); the difficulty rating stays in the tooltip, the Avg columns and the pitch cards. It and builds the league table with `buildTable` and the shared `NORDIC_LEAGUE` rules from `leaguePhase.js`.

`src/data/<league>History.json` is the user's season archive and the only data that is **not** regenerated from scratch: past seasons' totals/final ranks come from the game's `history.past`, but round-by-round data only exists for the current entry id, so each season's finished rounds are appended under its year and never dropped (Eliteserien 2025 rounds 1–27 were imported from the user's sheet; Allsvenskan has rounds from 2026 on). The script refuses to write it when the entry's past seasons don't match the archive (an id left over from last season belongs to someone else), and only rewrites it when a round finishes. The deploy workflow's last step commits the archives back to `main` (hence `contents: write`).

For the Nordic leagues the script also writes `src/data/<league>Rounds.json` (ESPN match id → fantasy round, teams paired by kickoff times via `scripts/lib/matchTeamsByKickoff.mjs`, shared with the PL script) for the Europe tab's Eliteserien and Allsvenskan views (the Premier League's comes from `scripts/fetch-pl-gameweeks.mjs`). Like every Europe competition they're watched round by round: tables and scores lock until the previous round is marked watched, and they have a season battery (`spoilerFree: true` on a competition would turn that off).

## Key Commands

```bash
npm run dev          # Local dev server at http://localhost:5173/ballpark/
npm run build        # Production build to dist/
npm run deploy       # Build + push to GitHub Pages
```
