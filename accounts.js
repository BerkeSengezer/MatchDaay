const { createHash, randomBytes, scrypt, timingSafeEqual } = require('node:crypto');
const { promisify } = require('node:util');

const deriveKey = promisify(scrypt);
const positions = ['GK', 'DEF', 'MID', 'FWD'];
const sessionSeconds = 60 * 60 * 24 * 7;

function reject(status, publicMessage) {
  throw Object.assign(new Error(publicMessage), { status, publicMessage });
}

function preferences(body) {
  const { primaryPosition, secondaryPosition } = body;
  const secondary = secondaryPosition === '' || secondaryPosition == null ? null : secondaryPosition;
  if (!positions.includes(primaryPosition) ||
      (secondary !== null && (!positions.includes(secondary) || secondary === primaryPosition))) {
    reject(400, 'Geçerli ve birbirinden farklı pozisyonlar seçin.');
  }
  return [primaryPosition, secondary];
}

function tokenHash(token) {
  return createHash('sha256').update(token).digest('hex');
}

function accounts(app, db) {
  const findSession = db.prepare(`
    SELECT u.id, u.name, u.email, u.primary_position AS primaryPosition,
           u.secondary_position AS secondaryPosition
    FROM sessions s JOIN users u ON u.id = s.user_id
    WHERE s.token_hash = ? AND s.expires_at > ?
  `);

  function readToken(req) {
    return /(?:^|;\s*)matchday_session=([a-f0-9]{64})(?:;|$)/.exec(req.headers.cookie || '')?.[1];
  }

  function startSession(req, res, userId) {
    const previous = readToken(req);
    if (previous) db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(tokenHash(previous));
    db.prepare('DELETE FROM sessions WHERE expires_at <= ?').run(Date.now());
    const token = randomBytes(32).toString('hex');
    db.prepare('INSERT INTO sessions VALUES (?, ?, ?)')
      .run(tokenHash(token), userId, Date.now() + sessionSeconds * 1000);
    res.cookie('matchday_session', token, {
      httpOnly: true,
      sameSite: 'lax',
      secure: req.secure,
      maxAge: sessionSeconds * 1000,
    });
  }

  function requireUser(req, res, next) {
    const token = readToken(req);
    req.user = token && findSession.get(tokenHash(token), Date.now());
    if (!req.user) reject(401, 'Önce giriş yapın.');
    next();
  }

  app.post('/api/register', async (req, res) => {
    const { name, email, password } = req.body;
    if (typeof name !== 'string' || !name.trim() || name.trim().length > 80 ||
        typeof email !== 'string' || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()) ||
        typeof password !== 'string' || password.length < 8 || password.length > 128) {
      reject(400, 'Ad, geçerli e-posta ve 8–128 karakterlik parola girin.');
    }
    const [primary, secondary] = preferences(req.body);
    const salt = randomBytes(16).toString('hex');
    const hash = await deriveKey(password, salt, 64);
    const result = db.prepare(`
      INSERT INTO users(name, email, password_hash, primary_position, secondary_position)
      VALUES (?, ?, ?, ?, ?) ON CONFLICT(email) DO NOTHING
    `).run(name.trim(), email.trim().toLowerCase(), `${salt}:${hash.toString('hex')}`, primary, secondary);
    if (!result.changes) reject(409, 'Bu e-posta zaten kayıtlı.');
    startSession(req, res, result.lastInsertRowid);
    res.status(201).json({ ok: true });
  });

  app.post('/api/login', async (req, res) => {
    const { email, password } = req.body;
    if (typeof email !== 'string' || email.length > 254 ||
        typeof password !== 'string' || password.length > 128) {
      reject(400, 'E-posta ve parola girin.');
    }
    const user = db.prepare('SELECT id, password_hash FROM users WHERE email = ?')
      .get(email.trim().toLowerCase());
    const [salt, stored] = user ? user.password_hash.split(':') : ['0'.repeat(32), '0'.repeat(128)];
    const hash = await deriveKey(password, salt, 64);
    if (!timingSafeEqual(hash, Buffer.from(stored, 'hex')) || !user) {
      reject(401, 'E-posta veya parola hatalı.');
    }
    startSession(req, res, user.id);
    res.json({ ok: true });
  });

  app.post('/api/logout', (req, res) => {
    const token = readToken(req);
    if (token) db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(tokenHash(token));
    res.clearCookie('matchday_session', { httpOnly: true, sameSite: 'lax', secure: req.secure });
    res.json({ ok: true });
  });
  app.get('/api/me', requireUser, (req, res) => res.json(req.user));
  app.patch('/api/me/positions', requireUser, (req, res) => {
    const [primary, secondary] = preferences(req.body);
    db.prepare('UPDATE users SET primary_position = ?, secondary_position = ? WHERE id = ?')
      .run(primary, secondary, req.user.id);
    res.json({ ...req.user, primaryPosition: primary, secondaryPosition: secondary });
  });
  return requireUser;
}

module.exports = { accounts, reject };
