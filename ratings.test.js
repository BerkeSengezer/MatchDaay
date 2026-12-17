const { describe, test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { openDatabase } = require("./database");
const { seed, demoPassword } = require("./seed");

const dbFile = path.join(
  os.tmpdir(),
  `matchday-test-${process.pid}-${Date.now()}.sqlite`,
);
const port = 3099;
const base = `http://127.0.0.1:${port}`;
let server;
let outsiderEmail;

function removeDbFiles(file) {
  for (const ext of ["", "-wal", "-shm"]) {
    fs.rmSync(file + ext, { force: true });
  }
}

async function api(urlPath, { method = "GET", body, cookie } = {}) {
  const headers = {};
  if (cookie) headers.Cookie = cookie;
  if (body !== undefined) headers["Content-Type"] = "application/json";
  const res = await fetch(base + urlPath, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const data = await res.json();
  return { status: res.status, data, headers: res.headers };
}

async function login(email, password = demoPassword) {
  const res = await api("/api/login", {
    method: "POST",
    body: { email, password },
  });
  assert.equal(res.status, 200);
  return res.headers.get("set-cookie").split(";")[0];
}

function startServer() {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ["index.js"], {
      env: { ...process.env, MATCHDAY_DB: dbFile, PORT: String(port) },
      stdio: ["ignore", "pipe", "pipe"],
    });
    let stderr = "";
    const timer = setTimeout(() => {
      child.kill();
      reject(new Error(`Sunucu başlatılamadı: ${stderr}`));
    }, 5000);

    child.stdout.on("data", (chunk) => {
      if (chunk.toString().includes(`http://localhost:${port}`)) {
        clearTimeout(timer);
        resolve(child);
      }
    });
    child.stderr.on("data", (chunk) => {
      stderr += chunk.toString();
    });
    child.on("exit", (code) => {
      clearTimeout(timer);
      reject(new Error(`Sunucu erken kapandı (${code}): ${stderr}`));
    });
  });
}

describe("MatchDay post-match ratings, results and player history", () => {
  before(async () => {
    removeDbFiles(dbFile);
    const db = openDatabase(dbFile);
    try {
      const firstRun = seed(db);
      const secondRun = seed(db);
      assert.equal(firstRun.length, 3);
      assert.equal(secondRun.length, 0);

      const outsider = db
        .prepare(
          `
        SELECT email FROM users
        WHERE id NOT IN (SELECT user_id FROM final_lineup WHERE match_id = 1)
        LIMIT 1
      `,
        )
        .get();
      outsiderEmail = outsider.email;
    } finally {
      db.close();
    }
    server = await startServer();
  });

  after(() => {
    if (server) server.kill();
    removeDbFiles(dbFile);
  });

  test("enforces teammate rating rules, uniqueness and validation", async () => {
    const volgaCookie = await login("volga@matchday.test");
    const detail = await api("/api/matches/1", { cookie: volgaCookie });
    assert.equal(detail.status, 200);

    const volga = detail.data.lineup.find((p) => p.name === "Volga Pektaş");
    const can = detail.data.lineup.find((p) => p.name === "Can Yılmaz");
    const ali = detail.data.lineup.find((p) => p.name === "Ali Özkan");
    const tunahan = detail.data.lineup.find((p) => p.name === "Tunahan Mutlu");

    // Geçerli kısmi puan + etiket gönderimi
    const valid = await api("/api/matches/1/ratings", {
      method: "POST",
      cookie: volgaCookie,
      body: {
        ratedUserId: can.userId,
        scores: { passing: 5 },
        tags: ["playmaker"],
      },
    });
    assert.equal(valid.status, 201);
    const canResults = valid.data.players.find((p) => p.userId === can.userId);
    assert.equal(canResults.averages.passing, 5);
    assert.equal(canResults.averages.attacking, null);
    assert.equal(canResults.averages.shooting, null);
    assert.ok(
      canResults.tags.some((t) => t.tag === "playmaker" && t.count === 1),
    );

    // Aynı takım arkadaşına ikinci kez oy engeli
    const duplicate = await api("/api/matches/1/ratings", {
      method: "POST",
      cookie: volgaCookie,
      body: { ratedUserId: can.userId, scores: { effort: 4 } },
    });
    assert.equal(duplicate.status, 409);

    // Kendine oy verme engeli
    const selfRate = await api("/api/matches/1/ratings", {
      method: "POST",
      cookie: volgaCookie,
      body: { ratedUserId: volga.userId, scores: { effort: 5 } },
    });
    assert.equal(selfRate.status, 400);

    // Rakip takımdaki oyuncuya oy verme engeli
    const opponentRate = await api("/api/matches/1/ratings", {
      method: "POST",
      cookie: volgaCookie,
      body: { ratedUserId: tunahan.userId, scores: { effort: 5 } },
    });
    assert.equal(opponentRate.status, 403);

    // Ne puan ne etiket seçilmeden gönderme engeli
    const emptyRate = await api("/api/matches/1/ratings", {
      method: "POST",
      cookie: volgaCookie,
      body: { ratedUserId: ali.userId, scores: {}, tags: [] },
    });
    assert.equal(emptyRate.status, 400);

    // 1-5 dışı puan ve geçersiz etiket engeli
    const badScore = await api("/api/matches/1/ratings", {
      method: "POST",
      cookie: volgaCookie,
      body: { ratedUserId: ali.userId, scores: { effort: 6 } },
    });
    assert.equal(badScore.status, 400);

    const badTag = await api("/api/matches/1/ratings", {
      method: "POST",
      cookie: volgaCookie,
      body: { ratedUserId: ali.userId, tags: ["unknown_tag"] },
    });
    assert.equal(badTag.status, 400);
  });

  test("hides rater identities and restricts results access properly", async () => {
    const volgaCookie = await login("volga@matchday.test");
    const outsiderCookie = await login(outsiderEmail);

    const results = await api("/api/matches/1/results", {
      cookie: volgaCookie,
    });
    assert.equal(results.status, 200);
    assert.equal(results.data.canRate, true);
    assert.equal(JSON.stringify(results.data).includes("rater"), false);

    const volgaStats = results.data.players.find(
      (p) => p.name === "Volga Pektaş",
    );
    assert.deepEqual(volgaStats.averages, {
      effort: 4.5,
      attacking: null,
      defensive: 5,
      passing: 4.5,
      shooting: null,
    });

    // Son kadroda olmayan kişi sonuçlara ve oylamaya erişemez
    const outsiderResults = await api("/api/matches/1/results", {
      cookie: outsiderCookie,
    });
    assert.equal(outsiderResults.status, 403);

    const outsiderRate = await api("/api/matches/1/ratings", {
      method: "POST",
      cookie: outsiderCookie,
      body: { ratedUserId: volgaStats.userId, scores: { effort: 5 } },
    });
    assert.equal(outsiderRate.status, 403);

    // Henüz tamamlanmamış maçta sonuç ve oylama kapalıdır
    const activeResults = await api("/api/matches/3/results", {
      cookie: volgaCookie,
    });
    assert.equal(activeResults.status, 409);

    const activeRate = await api("/api/matches/3/ratings", {
      method: "POST",
      cookie: volgaCookie,
      body: { ratedUserId: volgaStats.userId + 1, scores: { effort: 5 } },
    });
    assert.equal(activeRate.status, 409);
  });

  test("allows non-playing organizer to view results without rating access", async () => {
    const organizerCookie = await login("berke@matchday.test");
    const playerACookie = await login("volga@matchday.test");
    const playerBCookie = await login("tunahan@matchday.test");

    const created = await api("/api/matches", {
      method: "POST",
      cookie: organizerCookie,
      body: {
        date: "2026-12-25",
        time: "20:00",
        venue: "Test Sahası",
        feeCents: null,
        play: false,
      },
    });
    assert.equal(created.status, 201);
    const matchId = created.data.id;
    const code = created.data.inviteCode;

    const joinA = await api("/api/matches/join", {
      method: "POST",
      cookie: playerACookie,
      body: { code },
    });
    const joinB = await api("/api/matches/join", {
      method: "POST",
      cookie: playerBCookie,
      body: { code },
    });
    const playerAId = joinA.data.participants.find(
      (p) => p.name === "Volga Pektaş",
    ).id;
    const playerBId = joinB.data.participants.find(
      (p) => p.name === "Tunahan Mutlu",
    ).id;

    await api(`/api/matches/${matchId}/slots/A/0`, {
      method: "PUT",
      cookie: organizerCookie,
      body: { userId: playerAId },
    });
    const assigned = await api(`/api/matches/${matchId}/slots/B/0`, {
      method: "PUT",
      cookie: organizerCookie,
      body: { userId: playerBId },
    });
    const completed = await api(`/api/matches/${matchId}/complete`, {
      method: "POST",
      cookie: organizerCookie,
      body: { version: assigned.data.version },
    });
    assert.equal(completed.status, 200);

    const orgResults = await api(`/api/matches/${matchId}/results`, {
      cookie: organizerCookie,
    });
    assert.equal(orgResults.status, 200);
    assert.equal(orgResults.data.canRate, false);

    const orgRate = await api(`/api/matches/${matchId}/ratings`, {
      method: "POST",
      cookie: organizerCookie,
      body: { ratedUserId: playerAId, scores: { effort: 5 } },
    });
    assert.equal(orgRate.status, 403);
  });

  test("groups history by played position and preserves stats after preference updates", async () => {
    const volgaCookie = await login("volga@matchday.test");
    const before = await api("/api/me/history", { cookie: volgaCookie });
    assert.equal(before.status, 200);

    // Sadece tamamlanmış maçlar geçmişte görünür (aktif 3. maç gelmez)
    assert.ok(before.data.matches.every((m) => Boolean(m.completedAt)));

    const defStat = before.data.positionStats.find((s) => s.position === "DEF");
    const fwdStat = before.data.positionStats.find((s) => s.position === "FWD");
    assert.equal(defStat.appearances, 1);
    assert.equal(defStat.averages.effort, 4.5);
    assert.equal(defStat.averages.attacking, null);

    // Puan alınmayan maç yine de maç sayısına eklenir
    assert.equal(fwdStat.appearances, 1);
    assert.deepEqual(fwdStat.averages, {
      effort: null,
      attacking: null,
      defensive: null,
      passing: null,
      shooting: null,
    });

    // Tercih GK yapıldığında geçmiş pozisyon istatistikleri bozulmaz
    const updated = await api("/api/me/positions", {
      method: "PATCH",
      cookie: volgaCookie,
      body: { primaryPosition: "GK", secondaryPosition: "MID" },
    });
    assert.equal(updated.status, 200);

    const after = await api("/api/me/history", { cookie: volgaCookie });
    assert.deepEqual(after.data.positionStats, before.data.positionStats);
  });
});
