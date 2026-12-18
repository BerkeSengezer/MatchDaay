# MatchDay

A 7v7 football match coordination, lineup management, and post-match player evaluation app built with Node.js 24, built-in `node:sqlite`, Express 5, and vanilla HTML/CSS/JavaScript.

GitHub repository: https://github.com/BerkeSengezer/MatchDaay

## Setup and Running

Requires **Node.js 24**. Run the following commands in the project directory:

```sh
npm ci
npm start
```

Open [http://localhost:3000](http://localhost:3000) in your browser.
The default local database file `matchday.sqlite` is ignored by Git.

## Sample Data (Seed)

To populate the database with 16 sample user accounts, 2 completed matches (`DEMO100001`, `DEMO200002`), and 1 active match (`DEMO6V7003`) for development and demos:

```sh
npm run seed
```

Running the seed script multiple times is safe and will not create duplicate records.

Sample login credentials: `volga@matchday.test` / `matchday123`

## Automated Tests

To verify post-match rating rules, anonymous aggregation, access control, and position-based statistics:

```sh
npm test
```

Tests run against a temporary SQLite database and do not modify your local `matchday.sqlite` file.

## Match Creation and Roster Management

After registering, you can create a match, copy the invite code, and join with another account. The first 14 players join the confirmed roster; additional players are placed on the waiting list. Organizers can select a replacement from the waiting list when removing a confirmed player. If a player leaves on their own, the first player on the waiting list is automatically promoted.

The `participants` array in the match detail response contains each player's `id`, `name`, `primaryPosition`, `secondaryPosition`, and `status`. Use `confirmed` players for pitch assignments.

## Pitch and Final Lineup

The organizer can assign confirmed players to open pitch slots (`GK`, `DEF`, `DEF`, `MID`, `MID`, `MID`, `FWD`). If a player leaves the roster, their assigned pitch slot is cleared. When the organizer completes the match, the played teams and positions are locked in the `final_lineup` table, and the pitch can no longer be edited.

## Post-Match Evaluations, Results, and Player History

Once a match is completed, players in the `final_lineup` can anonymously evaluate their teammates:

- **Teammate-only & privacy:** Each player can rate each teammate at most once per match. Self-rating and rating opponents are blocked. Individual votes and rater identities are never exposed in API responses or the UI.
- **Scores & tags:** Evaluations include 5 score categories on a 1–5 scale (`Effort`, `Attacking contribution`, `Defensive contribution`, `Passing`, `Shooting`) and 6 preset tags (`Playmaker`, `Shares the Ball`, `Competitive`, `Presses`, `Team Player`, `Holds the Ball Too Long`). At least one score or one tag is required to submit. Empty score categories are stored as `NULL` and do not affect averages.
- **Access control:** Only players in the `final_lineup` and the match organizer can view aggregate match results. A non-playing organizer can view results but cannot submit ratings.
- **Profile & position statistics:** The `Profilim` view displays completed match history and statistics grouped by the actual position played (`final_lineup.position`). Updating preferred positions on the profile does not alter historical statistics. Completed matches with no received ratings still count toward match appearances.

## API Endpoints

- `POST /api/matches/:id/ratings` — Submit a teammate evaluation for a completed match and return updated aggregate results.
- `GET /api/matches/:id/results` — Retrieve anonymous category averages, tag counts, and eligible teammates for a completed match.
- `GET /api/me/history` — Retrieve the signed-in user's completed match history and statistics grouped by played position.

## Database Tables

- `users`, `sessions`, `matches`, `participants`, `assignments`, `final_lineup`
- `evaluations` — Per-match 1–5 ratings protected by `UNIQUE`, `CHECK`, and `final_lineup` `FOREIGN KEY` constraints.
- `evaluation_tags` — Normalized tag records linked to evaluations.
