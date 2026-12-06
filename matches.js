const { randomBytes } = require('node:crypto');
const { reject } = require('./accounts');
const { transaction } = require('./database');

const fullRosterSize = 14;

function matches(app, db, requireUser) {
  function getMatch(id) {
    if (!/^\d+$/.test(id)) reject(404, 'Maç bulunamadı.');
    const match = db.prepare('SELECT * FROM matches WHERE id = ?').get(id);
    if (!match) reject(404, 'Maç bulunamadı.');
    return match;
  }

  function detail(match, userId) {
    const participants = db.prepare(`
      SELECT u.id, u.name, u.primary_position AS primaryPosition,
             u.secondary_position AS secondaryPosition, p.status
      FROM participants p JOIN users u ON u.id = p.user_id
      WHERE p.match_id = ? ORDER BY p.id
    `).all(match.id);
    return {
      id: match.id,
      date: match.match_date,
      time: match.match_time,
      venue: match.venue,
      feeCents: match.fee_cents,
      shareCents: match.fee_cents === null ? null : Math.round(match.fee_cents / fullRosterSize),
      organizer: match.organizer_id === userId,
      inviteCode: match.organizer_id === userId ? match.invite_code : undefined,
      status: participants.find(player => player.id === userId)?.status || null,
      participants,
    };
  }

  app.use('/api/matches', requireUser);
  app.get('/api/matches', (req, res) => {
    res.json(db.prepare(`
      SELECT m.id, m.match_date AS date, m.match_time AS time, m.venue,
             p.status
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

  app.get('/api/matches/:id', (req, res) => {
    const match = getMatch(req.params.id);
    const data = detail(match, req.user.id);
    if (!data.organizer && !data.status) reject(403, 'Bu maça erişiminiz yok.');
    res.json(data);
  });
}

module.exports = { matches };
