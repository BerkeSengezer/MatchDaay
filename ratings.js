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

    const evaluationId = transaction(db, () => {
      const match = getCompletedMatch(req.params.id);
      const rater = db
        .prepare(
          "SELECT team FROM final_lineup WHERE match_id = ? AND user_id = ?",
        )
        .get(match.id, req.user.id);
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
        .get(match.id, ratedUserId);
      if (!rated || rated.team !== rater.team) {
        reject(403, "Sadece kendi takım arkadaşlarını değerlendirebilirsin.");
      }

      const existing = db
        .prepare(
          "SELECT 1 FROM evaluations WHERE match_id = ? AND rater_id = ? AND rated_id = ?",
        )
        .get(match.id, req.user.id, ratedUserId);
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
          match.id,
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

      return Number(inserted.lastInsertRowid);
    });

    res.status(201).json({ ok: true, id: evaluationId });
  });
}

module.exports = { ratings };
