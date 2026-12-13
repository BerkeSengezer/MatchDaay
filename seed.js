const { randomBytes, scryptSync } = require("node:crypto");
const { resolve } = require("node:path");
const { openDatabase, transaction } = require("./database");

const positions = ["GK", "DEF", "DEF", "MID", "MID", "MID", "FWD"];
const demoPassword = "matchday123";

function hashPassword(password) {
  const salt = randomBytes(16).toString("hex");
  const hash = scryptSync(password, salt, 64);
  return `${salt}:${hash.toString("hex")}`;
}

const sampleUsers = [
  ["Volga Pektaş", "volga@matchday.test", "FWD", "MID"],
  ["Berke Şengezer", "berke@matchday.test", "GK", "DEF"],
  ["Tunahan Mutlu", "tunahan@matchday.test", "GK", "MID"],
  ["Can Yılmaz", "can@matchday.test", "DEF", "MID"],
  ["Emre Kaya", "emre@matchday.test", "MID", "DEF"],
  ["Mert Demir", "mert@matchday.test", "MID", "FWD"],
  ["Kaan Aydın", "kaan@matchday.test", "MID", null],
  ["Ali Özkan", "ali@matchday.test", "FWD", "MID"],
  ["Deniz Şahin", "deniz@matchday.test", "DEF", null],
  ["Arda Çelik", "arda@matchday.test", "DEF", "MID"],
  ["Ege Koç", "ege@matchday.test", "MID", "DEF"],
  ["Yusuf Aslan", "yusuf@matchday.test", "MID", "FWD"],
  ["Kerem Polat", "kerem@matchday.test", "MID", null],
  ["Burak Kurt", "burak@matchday.test", "FWD", null],
  ["Ada Güneş", "ada@matchday.test", "DEF", "MID"],
  ["Ece Yıldız", "ece@matchday.test", "MID", "FWD"],
];

function seed(db) {
  return transaction(db, () => {
    const insertUser = db.prepare(`
      INSERT INTO users(name, email, password_hash, primary_position, secondary_position)
      VALUES (?, ?, ?, ?, ?) ON CONFLICT(email) DO NOTHING
    `);
    const findUser = db.prepare("SELECT id FROM users WHERE email = ?");

    const userIds = new Map();
    for (const [name, email, primary, secondary] of sampleUsers) {
      insertUser.run(
        name,
        email,
        hashPassword(demoPassword),
        primary,
        secondary,
      );
      userIds.set(email, findUser.get(email).id);
    }

    const uid = (email) => userIds.get(email);
    const findMatch = db.prepare(
      "SELECT id FROM matches WHERE invite_code = ?",
    );
    const insertMatch = db.prepare(`
      INSERT INTO matches(organizer_id, invite_code, match_date, match_time, venue, fee_cents, completed_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `);
    const insertParticipant = db.prepare(
      "INSERT INTO participants(match_id, user_id, status) VALUES (?, ?, ?)",
    );
    const insertAssignment = db.prepare(
      "INSERT INTO assignments(match_id, user_id, team, slot) VALUES (?, ?, ?, ?)",
    );
    const insertFinal = db.prepare(
      "INSERT INTO final_lineup(match_id, user_id, team, slot, position) VALUES (?, ?, ?, ?, ?)",
    );
    const insertEval = db.prepare(`
      INSERT INTO evaluations(
        match_id, rater_id, rated_id, effort, attacking, defensive, passing, shooting, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    const insertTag = db.prepare(
      "INSERT INTO evaluation_tags(evaluation_id, tag) VALUES (?, ?)",
    );

    const created = [];

    // 1) Tamamlanmış 7v7 maç: Volga (FWD tercihli) DEF pozisyonunda oynadı ve kısmi puanlar aldı.
    if (!findMatch.get("DEMO100001")) {
      const matchId = insertMatch.run(
        uid("berke@matchday.test"),
        "DEMO100001",
        "2026-12-06",
        "20:00",
        "Kampüs Halı Saha",
        280000,
        "2026-12-06T21:15:00.000Z",
      ).lastInsertRowid;

      const lineup1 = [
        ["A", 0, "berke@matchday.test"],
        ["A", 1, "volga@matchday.test"],
        ["A", 2, "can@matchday.test"],
        ["A", 3, "emre@matchday.test"],
        ["A", 4, "mert@matchday.test"],
        ["A", 5, "kaan@matchday.test"],
        ["A", 6, "ali@matchday.test"],
        ["B", 0, "tunahan@matchday.test"],
        ["B", 1, "deniz@matchday.test"],
        ["B", 2, "arda@matchday.test"],
        ["B", 3, "ege@matchday.test"],
        ["B", 4, "yusuf@matchday.test"],
        ["B", 5, "kerem@matchday.test"],
        ["B", 6, "burak@matchday.test"],
      ];
      for (const [team, slot, email] of lineup1) {
        insertParticipant.run(matchId, uid(email), "confirmed");
        insertFinal.run(matchId, uid(email), team, slot, positions[slot]);
      }

      const evals1 = [
        [
          "can@matchday.test",
          "volga@matchday.test",
          [5, null, 5, 4, null],
          ["team_player", "presses"],
        ],
        [
          "emre@matchday.test",
          "volga@matchday.test",
          [4, null, 5, 5, null],
          ["playmaker", "presses"],
        ],
        [
          "volga@matchday.test",
          "mert@matchday.test",
          [5, 4, null, 5, 4],
          ["playmaker", "shares_ball"],
        ],
        [
          "ali@matchday.test",
          "can@matchday.test",
          [4, null, 5, null, null],
          ["competitive"],
        ],
        [
          "tunahan@matchday.test",
          "deniz@matchday.test",
          [5, null, 5, 4, null],
          ["team_player"],
        ],
      ];
      for (const [rater, rated, scores, tags] of evals1) {
        const evalId = insertEval.run(
          matchId,
          uid(rater),
          uid(rated),
          ...scores,
          "2026-12-06T22:00:00.000Z",
        ).lastInsertRowid;
        for (const tag of tags) insertTag.run(evalId, tag);
      }
      created.push("DEMO100001 (Tamamlanmış 7v7)");
    }

    // 2) Tamamlanmış 6v7 maç: Volga FWD oynadı ama hiç puan almadı (puansız maç sayımı testi).
    if (!findMatch.get("DEMO200002")) {
      const matchId = insertMatch.run(
        uid("volga@matchday.test"),
        "DEMO200002",
        "2026-12-10",
        "21:00",
        "Beşiktaş Spor Tesisleri",
        294000,
        "2026-12-10T22:15:00.000Z",
      ).lastInsertRowid;

      const lineup2 = [
        ["A", 0, "berke@matchday.test"],
        ["A", 1, "can@matchday.test"],
        ["A", 3, "emre@matchday.test"],
        ["A", 4, "mert@matchday.test"],
        ["A", 5, "kaan@matchday.test"],
        ["A", 6, "volga@matchday.test"],
        ["B", 0, "tunahan@matchday.test"],
        ["B", 1, "deniz@matchday.test"],
        ["B", 2, "arda@matchday.test"],
        ["B", 3, "ege@matchday.test"],
        ["B", 4, "yusuf@matchday.test"],
        ["B", 5, "kerem@matchday.test"],
        ["B", 6, "burak@matchday.test"],
      ];
      for (const [team, slot, email] of lineup2) {
        insertParticipant.run(matchId, uid(email), "confirmed");
        insertFinal.run(matchId, uid(email), team, slot, positions[slot]);
      }

      const evalId = insertEval.run(
        matchId,
        uid("arda@matchday.test"),
        uid("tunahan@matchday.test"),
        5,
        null,
        5,
        null,
        null,
        "2026-12-10T22:45:00.000Z",
      ).lastInsertRowid;
      insertTag.run(evalId, "team_player");
      created.push("DEMO200002 (Tamamlanmış 6v7)");
    }

    // 3) Sunum için hazır aktif maç: 14 onaylı + 2 yedek, Can çıkınca 6v7'ye düşüp bitirilebilir.
    if (!findMatch.get("DEMO6V7003")) {
      const matchId = insertMatch.run(
        uid("tunahan@matchday.test"),
        "DEMO6V7003",
        "2026-12-20",
        "19:00",
        "Biruni Kampüs Sahası",
        280000,
        null,
      ).lastInsertRowid;

      const activeLineup = [
        ["A", 0, "berke@matchday.test"],
        ["A", 1, "volga@matchday.test"],
        ["A", 2, "can@matchday.test"],
        ["A", 3, "emre@matchday.test"],
        ["A", 4, "mert@matchday.test"],
        ["A", 5, "kaan@matchday.test"],
        ["A", 6, "ali@matchday.test"],
        ["B", 0, "tunahan@matchday.test"],
        ["B", 1, "deniz@matchday.test"],
        ["B", 2, "arda@matchday.test"],
        ["B", 3, "ege@matchday.test"],
        ["B", 4, "yusuf@matchday.test"],
        ["B", 5, "kerem@matchday.test"],
        ["B", 6, "burak@matchday.test"],
      ];
      for (const [team, slot, email] of activeLineup) {
        insertParticipant.run(matchId, uid(email), "confirmed");
        insertAssignment.run(matchId, uid(email), team, slot);
      }
      insertParticipant.run(matchId, uid("ada@matchday.test"), "waiting");
      insertParticipant.run(matchId, uid("ece@matchday.test"), "waiting");
      created.push("DEMO6V7003 (Aktif Sunum Maçı)");
    }

    return created;
  });
}

if (require.main === module) {
  const db = openDatabase(
    process.env.MATCHDAY_DB || resolve(__dirname, "matchday.sqlite"),
  );
  try {
    const created = seed(db);
    if (created.length) {
      console.log("Örnek veriler eklendi:", created.join(", "));
    } else {
      console.log("Örnek veriler zaten veritabanında mevcut.");
    }
    console.log(`Giriş örneği -> volga@matchday.test / ${demoPassword}`);
  } finally {
    db.close();
  }
}

module.exports = { seed, demoPassword };
