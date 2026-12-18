# MatchDay

MatchDay is a web application for organizing 7v7 football matches. It covers the process from creating a match and inviting players to building two lineups on a pitch, recording the final teams, and reviewing teammate feedback after the match. Every account can create a match, join someone else's match, or do both; organizer permissions apply to the match that account created.

GitHub repository: https://github.com/BerkeSengezer/MatchDaay

## Team Members

| Member | Student number | Main contribution |
| --- | --- | --- |
| Berke Şengezer | 230408005 | Accounts, match creation, participation, and integration. |
| Tunahan Mutlu | 230408002 | Visual pitch, team assignments, and final lineup. |
| Volga Pektaş | 230408044 | Post-match ratings, results, player history, demo data, and tests. |

The linked GitHub repository contains the commit history for all three members.

## What the Application Does

| Stage | User-facing behavior |
| --- | --- |
| Account | Register or sign in, choose a primary position and an optional secondary position, and update those preferences later. |
| Match planning | Create a match with a venue, date, time, optional venue fee, and a choice to join as a player. The organizer receives a copyable invite code. |
| Joining | Enter an invite code. The first 14 players are confirmed; later players enter an ordered waiting list. |
| Roster and pitch | The organizer manages the roster and assigns confirmed players to Team A and Team B on a seven-slot pitch for each team. |
| Match outcome | The organizer can complete the match after reviewing the assigned teams, or cancel it by typing a confirmation word. |
| After the match | Players in the saved final lineup can rate teammates. Eligible users can view aggregate results and players can review their match history and position statistics. |

The app runs locally with Node.js 24, Express 5, the built-in `node:sqlite` module, and plain HTML, CSS, and JavaScript. It does not need a separate database server or frontend build tool.

## Setup and Running

Requires **Node.js 24** (which includes npm). After extracting the ZIP or cloning the repository, open a terminal in the `MatchDaay` folder, where `package.json` is located. For a ready-to-use demo, run:

```sh
npm ci
npm run seed
npm start
```

Open [http://localhost:3000](http://localhost:3000) in your browser.
The database tables and the local `matchday.sqlite` file are created automatically on first run. To start with an empty database instead, skip `npm run seed` and register a new account on the first screen. Express serves the frontend from `public/`; no separate frontend installation or build step is needed. Stop the server with `Ctrl+C`.

`node_modules/` and the generated SQLite database are ignored by Git. The ZIP contains the source code and `package-lock.json`, so `npm ci` installs the exact recorded dependency versions.

## Sample Data (Seed)

The setup commands above include this optional demo-data step:

```sh
npm run seed
```

The command creates 16 sample accounts, two completed matches (`DEMO100001` and `DEMO200002`), and one active match (`DEMO6V7003`). It can be run again without duplicating those records. If the server is already running, use a second terminal for the seed command and refresh the browser.

| Demo account | Password | Useful for |
| --- | --- | --- |
| `tunahan@matchday.test` | `matchday123` | Organizer view of the active match, pitch, roster, and waiting list. |
| `volga@matchday.test` | `matchday123` | Player view, completed match results, and profile statistics. |

To explore the seeded data, sign in as Tunahan and open the active match at Biruni Kampüs Sahası. Sign in as Volga to view completed matches and the difference between preferred positions and positions actually played. These accounts are sample data for the local demo.

## Automated Tests

Run the automated test suite with:

```sh
npm test
```

The four tests check teammate-only ratings, duplicate and invalid submissions, access to aggregate results, non-playing organizer permissions, and position-based match history. The suite uses a temporary SQLite database and does not modify the local `matchday.sqlite` file. The tests start a local server on port `3099`, so that port must be available.

## Project Structure

| Path | Purpose |
| --- | --- |
| `public/index.html`, `public/styles.css`, `public/app.js` | Frontend page, styling, and browser interactions. |
| `index.js` | Starts Express, connects the routes, and serves the frontend. |
| `accounts.js`, `matches.js`, `ratings.js` | Account, match, and post-match rating APIs. |
| `database.js` | SQLite schema and database setup. |
| `seed.js`, `ratings.test.js` | Demo data and automated tests. |

The browser code in `public/app.js` calls the JSON API provided by the Express route modules. `database.js` creates the SQLite tables when the app starts. There is one application directory: the frontend is served directly by Express, and there is no separate frontend package.

## Match Creation and Roster Management

Any signed-in user can organize a match. The form accepts a venue, date, time, and optional fee. The organizer chooses whether to join the match as a player; organizing and playing are not separate account types. If a fee is supplied, the match page shows an estimated per-player share based on 14 places. The app displays this estimate and does not collect payments.

The organizer can copy the generated invite code. Another signed-in user enters that code to join. A match has up to **14 confirmed players**. Additional players are added to the waiting list in joining order. Each user's match list shows matches they organized or joined, including their roster status.

- A confirmed or waiting player can leave an active match. When a confirmed player leaves voluntarily, the first waiting player is promoted automatically.
- The organizer can remove a player. If the removed player was confirmed and a waiting list exists, the organizer **chooses** the replacement; the app does not choose one for this action. Waiting players can also be removed.
- A player removed from the roster is also removed from any pitch slot they occupied.
- Joining, leaving, removal, and lineup changes stop after the match is completed or cancelled.

## Pitch and Final Lineup

Each side has seven pitch slots: one goalkeeper (`GK`), two defenders (`DEF`), three midfielders (`MID`), and one forward (`FWD`). The organizer assigns only confirmed players to open slots on Team A or Team B and can clear an assignment. A player cannot occupy two slots, and an occupied slot cannot take a second player. The picker lists players with a primary or secondary preference for that position first; it does **not** assign them automatically.

The organizer reviews both teams in a confirmation dialog before completing a match. At least one player must be assigned to **each** team; a full 7v7 lineup is not required, so a 6v7 match can be recorded. If the lineup changed since the dialog opened, completion is rejected and the current lineup must be reviewed again. Completion copies the assigned teams and played positions into `final_lineup` and locks further roster and pitch edits.

Instead of completing a match, the organizer can cancel an active match by typing `İPTAL` into a confirmation dialog. Cancelled matches cannot accept new participants or lineup changes.

## Post-Match Evaluations, Results, and Player History

Once a match is completed, players recorded in `final_lineup` can evaluate players on **their own team**. Preferred positions can be changed later, but a completed match keeps the position actually played.

- **Scores:** Five optional categories use whole numbers from 1 to 5: effort, attacking contribution, defensive contribution, passing, and shooting. Unfilled categories are stored as `NULL` and are excluded from that category's average.
- **Tags:** Six preset descriptions can be selected: Playmaker, Shares the Ball, Competitive, Presses, Team Player, and Holds the Ball Too Long. A submission needs at least one score or one tag.
- **Rules:** A player cannot evaluate themselves or an opponent, and can evaluate each teammate only once per match. An organizer who did not play can view results but cannot submit a rating.
- **Results:** The match page displays per-player category averages, evaluation counts, and tag counts. The API does not return individual rating records or rater IDs. An average based on a single evaluation can still reveal that score; the app does not claim absolute anonymity.
- **Profile:** The profile shows completed matches, the saved team and played position, match appearances grouped by position, received score averages, and tag counts. A completed match counts as an appearance even if the player received no ratings.

## API Endpoints

The frontend uses these JSON endpoints. Match, profile, result, and rating endpoints require a signed-in user. Requests that change data send a JSON object.

| Method and path | Purpose |
| --- | --- |
| `POST /api/register`, `POST /api/login`, `POST /api/logout` | Create an account, start a session, or end it. |
| `GET /api/me`, `PATCH /api/me/positions` | Read the signed-in profile or change preferred positions. |
| `GET /api/me/history` | Get completed matches and statistics grouped by played position. |
| `GET /api/matches`, `POST /api/matches` | List the user's matches or create a match. |
| `POST /api/matches/join` | Join an active match with its invite code. |
| `GET /api/matches/:id` | Read one match's roster, waiting list, and pitch. |
| `POST /api/matches/:id/leave` | Leave an active match. |
| `DELETE /api/matches/:id/participants/:userId` | Organizer removes a player and, where applicable, selects a waiting replacement. |
| `PUT /api/matches/:id/slots/:team/:slot` | Organizer assigns or clears a pitch slot. |
| `POST /api/matches/:id/cancel` | Organizer cancels a match after typed confirmation. |
| `POST /api/matches/:id/complete` | Organizer saves the final lineup and completes the match. |
| `GET /api/matches/:id/results`, `POST /api/matches/:id/ratings` | View aggregate results or submit a teammate evaluation. |

The match detail response includes a `participants` list with each player's name, position preferences, and `confirmed` or `waiting` status. Pitch assignments use confirmed players. For completed matches, the response uses the saved final lineup.

## Database Tables

| Table | Stored data |
| --- | --- |
| `users` | Account name, email, password hash, and position preferences. |
| `sessions` | Hashed session tokens and expiry times. |
| `matches` | Organizer, invite code, date, venue, optional fee, lineup version, and completed/cancelled status. |
| `participants` | Players and their confirmed or waiting status in each match. |
| `assignments` | Editable Team A and Team B pitch slots for active matches. |
| `final_lineup` | Locked teams, slots, and played positions after completion. |
| `evaluations` | Scores from one final-lineup teammate to another. |
| `evaluation_tags` | Preset tags attached to evaluations. |

Passwords are stored as salted `scrypt` hashes. The session cookie is `HttpOnly`, and only its SHA-256 hash is stored in SQLite. The database enables foreign keys and uses constraints for unique participation, pitch slots, valid teams and scores, and duplicate ratings. Roster and rating changes run in SQLite transactions.
