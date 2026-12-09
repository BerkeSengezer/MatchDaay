const { randomBytes } = require('node:crypto');
const { reject } = require('./accounts');
const { transaction } = require('./database');

const positions = ['GK', 'DEF', 'DEF', 'MID', 'MID', 'MID', 'FWD'];
const capacity = 14;

function matches(app, db, requireUser) {
  function getMatch(id) {
    if (!/^\d+$/.test(id)) reject(404, 'Maç bulunamadı.');
    const match = db.prepare('SELECT * FROM matches WHERE id = ?').get(id);
    if (!match) reject(404, 'Maç bulunamadı.');
    return match;
  }

  function requireOrganizer(match, userId) {
    if (match.organizer_id !== userId) reject(403, 'Bu işlem organizatöre ait.');
  }

  function requireActive(match) {
    if (match.cancelled_at) reject(409, 'Maç iptal edilmiş.');
    if (match.completed_at) reject(409, 'Maç tamamlanmış.');
  }

  function bumpVersion(id) {
    db.prepare('UPDATE matches SET lineup_version = lineup_version + 1 WHERE id = ?').run(id);
  }

  function confirmedCount(id) {
    return db.prepare("SELECT count(*) AS count FROM participants WHERE match_id = ? AND status = 'confirmed'")
      .get(id).count;
  }

  function removeParticipant(matchId, userId) {
    const departing = db.prepare('DELETE FROM participants WHERE match_id = ? AND user_id = ? RETURNING status')
      .get(matchId, userId);
    if (departing?.status === 'confirmed') bumpVersion(matchId);
    return departing?.status;
  }

  function firstWaiting(matchId) {
    return db.prepare("SELECT user_id FROM participants WHERE match_id = ? AND status = 'waiting' ORDER BY id LIMIT 1")
      .get(matchId);
  }

  function promoteWaiting(matchId, userId) {
    return db.prepare("UPDATE participants SET status = 'confirmed' WHERE match_id = ? AND user_id = ? AND status = 'waiting'")
      .run(matchId, userId).changes;
  }

  function detail(match, userId) {
    const participants = db.prepare(`
      SELECT u.id, u.name, u.primary_position AS primaryPosition,
             u.secondary_position AS secondaryPosition, p.status
      FROM participants p JOIN users u ON u.id = p.user_id
      WHERE p.match_id = ? ORDER BY p.id
    `).all(match.id);
    const lineup = match.completed_at
      ? db.prepare(`
          SELECT f.team, f.slot, f.position, f.user_id AS userId, u.name
          FROM final_lineup f JOIN users u ON u.id = f.user_id
          WHERE f.match_id = ? ORDER BY f.team, f.slot
        `).all(match.id)
      : db.prepare(`
          SELECT a.team, a.slot, a.user_id AS userId, u.name
          FROM assignments a JOIN users u ON u.id = a.user_id
          WHERE a.match_id = ? ORDER BY a.team, a.slot
        `).all(match.id);
    return {
      id: match.id,
      date: match.match_date,
      time: match.match_time,
      venue: match.venue,
      feeCents: match.fee_cents,
      shareCents: match.fee_cents === null ? null : Math.round(match.fee_cents / capacity),
      organizer: match.organizer_id === userId,
      inviteCode: match.organizer_id === userId ? match.invite_code : undefined,
      status: participants.find(player => player.id === userId)?.status || null,
      completedAt: match.completed_at,
      cancelledAt: match.cancelled_at,
      version: match.lineup_version,
      participants,
      lineup,
    };
  }

  app.use('/api/matches', requireUser);
  app.get('/api/matches', (req, res) => {
    res.json(db.prepare(`
      SELECT m.id, m.match_date AS date, m.match_time AS time, m.venue,
             m.completed_at AS completedAt, m.cancelled_at AS cancelledAt, p.status
      FROM matches m LEFT JOIN participants p ON p.match_id = m.id AND p.user_id = ?
      WHERE m.organizer_id = ? OR p.id IS NOT NULL
      ORDER BY m.match_date, m.match_time, m.id
    `).all(req.user.id, req.user.id));
  });

  app.post('/api/matches', (req, res) => {
    const { date, time, venue, feeCents, play } = req.body;
    const parsedDate = typeof date === 'string' ? new Date(date) : new Date(NaN);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(parsedDate.getTime()) ||
        parsedDate.toISOString().slice(0, 10) !== date ||
        typeof time !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(time) ||
        typeof venue !== 'string' || !venue.trim() || venue.trim().length > 120 ||
        (feeCents != null && (!Number.isSafeInteger(feeCents) || feeCents < 0)) ||
        (play !== undefined && typeof play !== 'boolean')) {
      reject(400, 'Tarih, saat, saha veya ücret geçersiz.');
    }
    const id = transaction(db, () => {
      const insert = db.prepare(`
        INSERT INTO matches(organizer_id, invite_code, match_date, match_time, venue, fee_cents)
        VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(invite_code) DO NOTHING
      `);
      let result;
      do {
        result = insert.run(req.user.id, randomBytes(5).toString('hex').toUpperCase(),
          date, time, venue.trim(), feeCents ?? null);
      } while (!result.changes);
      if (play) {
        db.prepare("INSERT INTO participants(match_id, user_id, status) VALUES (?, ?, 'confirmed')")
          .run(result.lastInsertRowid, req.user.id);
      }
      return result.lastInsertRowid;
    });
    res.status(201).json(detail(getMatch(String(id)), req.user.id));
  });

  app.post('/api/matches/join', (req, res) => {
    const code = typeof req.body.code === 'string' ? req.body.code.trim().toUpperCase() : '';
    const match = transaction(db, () => {
      const match = db.prepare('SELECT * FROM matches WHERE invite_code = ?').get(code);
      if (!match) reject(404, 'Davet kodu bulunamadı.');
      requireActive(match);
      const existing = db.prepare('SELECT 1 FROM participants WHERE match_id = ? AND user_id = ?')
        .get(match.id, req.user.id);
      if (!existing) {
        const status = confirmedCount(match.id) < capacity ? 'confirmed' : 'waiting';
        db.prepare('INSERT INTO participants(match_id, user_id, status) VALUES (?, ?, ?)')
          .run(match.id, req.user.id, status);
      }
      return match;
    });
    res.json(detail(match, req.user.id));
  });

  app.get('/api/matches/:id', (req, res) => {
    const match = getMatch(req.params.id);
    const data = detail(match, req.user.id);
    if (!data.organizer && !data.status) reject(403, 'Bu maça erişiminiz yok.');
    res.json(data);
  });

  app.post('/api/matches/:id/leave', (req, res) => {
    transaction(db, () => {
      const match = getMatch(req.params.id);
      requireActive(match);
      if (removeParticipant(match.id, req.user.id) === 'confirmed') {
        const next = firstWaiting(match.id);
        if (next) promoteWaiting(match.id, next.user_id);
      }
    });
    res.json({ ok: true });
  });

  app.delete('/api/matches/:id/participants/:userId', (req, res) => {
    const userId = Number(req.params.userId);
    const { replacementId } = req.body;
    if (!/^\d+$/.test(req.params.userId) || !Number.isSafeInteger(userId) || userId < 1) {
      reject(400, 'Oyuncu geçersiz.');
    }
    if (replacementId != null && (!Number.isSafeInteger(replacementId) || replacementId < 1)) {
      reject(400, 'Yedek oyuncu geçersiz.');
    }
    transaction(db, () => {
      const match = getMatch(req.params.id);
      requireOrganizer(match, req.user.id);
      requireActive(match);
      if (userId === req.user.id) reject(400, 'Kendi kaydınız için maçtan ayrıl düğmesini kullanın.');
      const removedStatus = removeParticipant(match.id, userId);
      if (!removedStatus) reject(409, 'Oyuncu artık listede değil. Kadroyu yenileyin.');
      if (removedStatus !== 'confirmed') {
        if (replacementId != null) reject(409, 'Oyuncu artık onaylı kadroda değil. Kadroyu yenileyin.');
        return;
      }
      if (replacementId == null) {
        if (firstWaiting(match.id)) reject(409, 'Bekleme listesinden bir yedek seçin.');
      } else if (!promoteWaiting(match.id, replacementId)) {
        reject(409, 'Seçilen oyuncu artık bekleme listesinde değil. Kadroyu yenileyin.');
      }
    });
    res.json(detail(getMatch(req.params.id), req.user.id));
  });

  app.put('/api/matches/:id/slots/:team/:slot', (req, res) => {
    const { team, slot } = req.params;
    const { userId } = req.body;
    if (!['A', 'B'].includes(team) || !/^[0-6]$/.test(slot) ||
        (userId !== null && (!Number.isSafeInteger(userId) || userId < 1))) {
      reject(400, 'Pozisyon veya oyuncu geçersiz.');
    }
    transaction(db, () => {
      const match = getMatch(req.params.id);
      requireOrganizer(match, req.user.id);
      requireActive(match);
      if (userId === null) {
        const result = db.prepare('DELETE FROM assignments WHERE match_id = ? AND team = ? AND slot = ?')
          .run(match.id, team, Number(slot));
        if (result.changes) bumpVersion(match.id);
        return;
      }
      const confirmed = db.prepare("SELECT 1 FROM participants WHERE match_id = ? AND user_id = ? AND status = 'confirmed'")
        .get(match.id, userId);
      if (!confirmed) reject(409, 'Oyuncu onaylı kadroda değil.');
      const occupied = db.prepare(`
        SELECT team, slot, user_id FROM assignments
        WHERE match_id = ? AND (user_id = ? OR (team = ? AND slot = ?))
      `).all(match.id, userId, team, Number(slot));
      if (occupied.some(row => row.team === team && row.slot === Number(slot) && row.user_id === userId)) return;
      if (occupied.length) reject(409, 'Oyuncu atanmış veya pozisyon dolu.');
      db.prepare('INSERT INTO assignments(match_id, team, slot, user_id) VALUES (?, ?, ?, ?)')
        .run(match.id, team, Number(slot), userId);
      bumpVersion(match.id);
    });
    res.json(detail(getMatch(req.params.id), req.user.id));
  });

  app.post('/api/matches/:id/cancel', (req, res) => {
    transaction(db, () => {
      const match = getMatch(req.params.id);
      requireOrganizer(match, req.user.id);
      requireActive(match);
      if (typeof req.body.confirmation !== 'string' || !/^[iİı]ptal$/i.test(req.body.confirmation.trim())) {
        reject(400, 'Onaylamak için İPTAL yazın.');
      }
      db.prepare('UPDATE matches SET cancelled_at = ? WHERE id = ?')
        .run(new Date().toISOString(), match.id);
    });
    res.json(detail(getMatch(req.params.id), req.user.id));
  });

  app.post('/api/matches/:id/complete', (req, res) => {
    if (!Number.isSafeInteger(req.body.version)) reject(400, 'Kadro sürümü gerekli.');
    const id = transaction(db, () => {
      const match = getMatch(req.params.id);
      requireOrganizer(match, req.user.id);
      requireActive(match);
      if (req.body.version !== match.lineup_version) {
        reject(409, 'Kadro değişti. Güncel kadroyu tekrar onaylayın.');
      }
      const assignments = db.prepare('SELECT team, slot, user_id FROM assignments WHERE match_id = ?')
        .all(match.id);
      if (new Set(assignments.map(row => row.team)).size !== 2) {
        reject(409, 'Her takımda en az bir atanmış oyuncu olmalı.');
      }
      const save = db.prepare('INSERT INTO final_lineup(match_id, user_id, team, slot, position) VALUES (?, ?, ?, ?, ?)');
      for (const { team, slot, user_id: userId } of assignments) {
        save.run(match.id, userId, team, slot, positions[slot]);
      }
      db.prepare('UPDATE matches SET completed_at = ? WHERE id = ?')
        .run(new Date().toISOString(), match.id);
      return match.id;
    });
    res.json(detail(getMatch(String(id)), req.user.id));
  });
}

module.exports = { matches };
