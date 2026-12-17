const { reject } = require("./accounts");
const { transaction } = require("./database");

const scoreFields = ["effort", "attacking", "defensive", "passing", "shooting"];
const allowedTags = new Set([
  "playmaker",
  "shares_ball",
  "competitive",
  "presses",
  "team_player",
  "holds_ball",
]);
const positionOrder = ["GK", "DEF", "MID", "FWD"];

function roundAverage(value) {
  return value == null ? null : Math.round(value * 10) / 10;
}

function ratings(app, db, requireUser) {
  function getCompletedMatch(id) {
    if (!/^\d+$/.test(id) || !Number.isSafeInteger(Number(id))) {
      reject(404, "Maç bulunamadı.");
    }
    const match = db
      .prepare("SELECT * FROM matches WHERE id = ?")
      .get(Number(id));
    if (!match) reject(404, "Maç bulunamadı.");
    if (!match.completed_at) reject(409, "Bu maç henüz tamamlanmamış.");
    return match;
  }

  function buildMatchResults(match, userId) {
    const lineup = db
      .prepare(
        `
      SELECT f.user_id AS userId, u.name, f.team, f.slot, f.position
      FROM final_lineup f JOIN users u ON u.id = f.user_id
      WHERE f.match_id = ?
      ORDER BY f.team, f.slot
    `,
      )
      .all(match.id);

    const viewer = lineup.find((player) => player.userId === userId);
    if (!viewer && match.organizer_id !== userId) {
      reject(
        403,
        "Maç sonuçlarını yalnızca son kadrodaki oyuncular ve organizatör görebilir.",
      );
    }

    const scoreRows = db
      .prepare(
        `
      SELECT rated_id AS userId,
             COUNT(*) AS evaluationCount,
             AVG(effort) AS effort,
             AVG(attacking) AS attacking,
             AVG(defensive) AS defensive,
             AVG(passing) AS passing,
             AVG(shooting) AS shooting
      FROM evaluations
      WHERE match_id = ?
      GROUP BY rated_id
    `,
      )
      .all(match.id);
    const scoresByPlayer = new Map(scoreRows.map((row) => [row.userId, row]));

    const tagRows = db
      .prepare(
        `
      SELECT e.rated_id AS userId, t.tag, COUNT(*) AS count
      FROM evaluations e
      JOIN evaluation_tags t ON t.evaluation_id = e.id
      WHERE e.match_id = ?
      GROUP BY e.rated_id, t.tag
      ORDER BY count DESC, t.tag ASC
    `,
      )
      .all(match.id);
    const tagsByPlayer = new Map();
    for (const row of tagRows) {
      if (!tagsByPlayer.has(row.userId)) tagsByPlayer.set(row.userId, []);
      tagsByPlayer.get(row.userId).push({ tag: row.tag, count: row.count });
    }

    let eligibleTeammates = [];
    if (viewer) {
      const ratedRows = db
        .prepare(
          `
        SELECT rated_id AS userId FROM evaluations
        WHERE match_id = ? AND rater_id = ?
      `,
        )
        .all(match.id, userId);
      const alreadyRated = new Set(ratedRows.map((row) => row.userId));
      eligibleTeammates = lineup
        .filter(
          (player) => player.team === viewer.team && player.userId !== userId,
        )
        .map((player) => ({
          userId: player.userId,
          name: player.name,
          position: player.position,
          alreadyRated: alreadyRated.has(player.userId),
        }));
    }

    const players = lineup.map((player) => {
      const stats = scoresByPlayer.get(player.userId);
      return {
        userId: player.userId,
        name: player.name,
        team: player.team,
        slot: player.slot,
        position: player.position,
        evaluationCount: stats?.evaluationCount || 0,
        averages: {
          effort: roundAverage(stats?.effort),
          attacking: roundAverage(stats?.attacking),
          defensive: roundAverage(stats?.defensive),
          passing: roundAverage(stats?.passing),
          shooting: roundAverage(stats?.shooting),
        },
        tags: tagsByPlayer.get(player.userId) || [],
      };
    });

    return {
      matchId: match.id,
      canRate: Boolean(viewer),
      myTeam: viewer?.team || null,
      eligibleTeammates,
      players,
    };
  }

  app.get("/api/matches/:id/results", requireUser, (req, res) => {
    const match = getCompletedMatch(req.params.id);
    res.json(buildMatchResults(match, req.user.id));
  });

  app.post("/api/matches/:id/ratings", requireUser, (req, res) => {
    const { ratedUserId, scores = {}, tags = [] } = req.body;
    if (!Number.isSafeInteger(ratedUserId) || ratedUserId < 1) {
      reject(400, "Geçerli bir takım arkadaşı seçin.");
    }
    if (ratedUserId === req.user.id) {
      reject(400, "Kendine değerlendirme yapamazsın.");
    }
    if (!scores || typeof scores !== "object" || Array.isArray(scores)) {
      reject(400, "Puan bilgileri geçersiz.");
    }
    if (!Array.isArray(tags)) {
      reject(400, "Etiket listesi geçersiz.");
    }

    const cleanScores = {};
    let hasScore = false;
    for (const field of scoreFields) {
      const raw = scores[field];
      if (raw === undefined || raw === null || raw === "") {
        cleanScores[field] = null;
      } else if (Number.isSafeInteger(raw) && raw >= 1 && raw <= 5) {
        cleanScores[field] = raw;
        hasScore = true;
      } else {
        reject(400, "Puanlar 1 ile 5 arasında tam sayı olmalıdır.");
      }
    }

    const cleanTags = [];
    const seenTags = new Set();
    for (const tag of tags) {
      if (typeof tag !== "string" || !allowedTags.has(tag)) {
        reject(400, "Geçersiz etiket seçildi.");
      }
      if (!seenTags.has(tag)) {
        seenTags.add(tag);
        cleanTags.push(tag);
      }
    }

    if (!hasScore && cleanTags.length === 0) {
      reject(400, "Göndermek için en az bir puan veya bir etiket seçmelisin.");
    }

    const match = transaction(db, () => {
      const currentMatch = getCompletedMatch(req.params.id);
      const rater = db
        .prepare(
          "SELECT team FROM final_lineup WHERE match_id = ? AND user_id = ?",
        )
        .get(currentMatch.id, req.user.id);
      if (!rater) {
        reject(
          403,
          "Sadece son kadroda yer alan oyuncular değerlendirme yapabilir.",
        );
      }

      const rated = db
        .prepare(
          "SELECT team FROM final_lineup WHERE match_id = ? AND user_id = ?",
        )
        .get(currentMatch.id, ratedUserId);
      if (!rated || rated.team !== rater.team) {
        reject(403, "Sadece kendi takım arkadaşlarını değerlendirebilirsin.");
      }

      const existing = db
        .prepare(
          "SELECT 1 FROM evaluations WHERE match_id = ? AND rater_id = ? AND rated_id = ?",
        )
        .get(currentMatch.id, req.user.id, ratedUserId);
      if (existing) {
        reject(409, "Bu takım arkadaşını bu maçta zaten değerlendirdin.");
      }

      const inserted = db
        .prepare(
          `
        INSERT INTO evaluations(
          match_id, rater_id, rated_id, effort, attacking, defensive, passing, shooting, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      `,
        )
        .run(
          currentMatch.id,
          req.user.id,
          ratedUserId,
          cleanScores.effort,
          cleanScores.attacking,
          cleanScores.defensive,
          cleanScores.passing,
          cleanScores.shooting,
          new Date().toISOString(),
        );

      if (cleanTags.length) {
        const insertTag = db.prepare(
          "INSERT INTO evaluation_tags(evaluation_id, tag) VALUES (?, ?)",
        );
        for (const tag of cleanTags) {
          insertTag.run(inserted.lastInsertRowid, tag);
        }
      }

      return currentMatch;
    });

    res.status(201).json(buildMatchResults(match, req.user.id));
  });

  app.get("/api/me/history", requireUser, (req, res) => {
    const statRows = db
      .prepare(
        `
      SELECT f.position,
             COUNT(DISTINCT f.match_id) AS appearances,
             AVG(e.effort) AS effort,
             AVG(e.attacking) AS attacking,
             AVG(e.defensive) AS defensive,
             AVG(e.passing) AS passing,
             AVG(e.shooting) AS shooting
      FROM final_lineup f
      JOIN matches m ON m.id = f.match_id
      LEFT JOIN evaluations e ON e.match_id = f.match_id AND e.rated_id = f.user_id
      WHERE f.user_id = ? AND m.completed_at IS NOT NULL
      GROUP BY f.position
    `,
      )
      .all(req.user.id);

    const tagRows = db
      .prepare(
        `
      SELECT f.position, t.tag, COUNT(*) AS count
      FROM final_lineup f
      JOIN matches m ON m.id = f.match_id
      JOIN evaluations e ON e.match_id = f.match_id AND e.rated_id = f.user_id
      JOIN evaluation_tags t ON t.evaluation_id = e.id
      WHERE f.user_id = ? AND m.completed_at IS NOT NULL
      GROUP BY f.position, t.tag
      ORDER BY count DESC, t.tag ASC
    `,
      )
      .all(req.user.id);

    const tagsByPosition = new Map();
    for (const row of tagRows) {
      if (!tagsByPosition.has(row.position))
        tagsByPosition.set(row.position, []);
      tagsByPosition.get(row.position).push({ tag: row.tag, count: row.count });
    }

    const positionStats = statRows
      .sort(
        (a, b) =>
          positionOrder.indexOf(a.position) - positionOrder.indexOf(b.position),
      )
      .map((row) => ({
        position: row.position,
        appearances: row.appearances,
        averages: {
          effort: roundAverage(row.effort),
          attacking: roundAverage(row.attacking),
          defensive: roundAverage(row.defensive),
          passing: roundAverage(row.passing),
          shooting: roundAverage(row.shooting),
        },
        tags: tagsByPosition.get(row.position) || [],
      }));

    const completedMatches = db
      .prepare(
        `
      SELECT m.id, m.match_date AS date, m.match_time AS time, m.venue,
             m.completed_at AS completedAt, f.team, f.position,
             (m.organizer_id = ?) AS isOrganizer
      FROM matches m
      LEFT JOIN final_lineup f ON f.match_id = m.id AND f.user_id = ?
      WHERE m.completed_at IS NOT NULL AND (f.user_id IS NOT NULL OR m.organizer_id = ?)
      ORDER BY m.match_date DESC, m.match_time DESC, m.id DESC
    `,
      )
      .all(req.user.id, req.user.id, req.user.id)
      .map((row) => ({
        ...row,
        isOrganizer: Boolean(row.isOrganizer),
      }));

    res.json({ positionStats, matches: completedMatches });
  });
}

module.exports = { ratings };
