const env = require('../config/env');
const { parseJsonSafe, sanitizeUser, runInTransaction } = require('../db/database');
const { hashPassword, verifyPassword, createToken, verifyToken } = require('../services/auth');
const {
  awardCredits,
  spendCredits,
  placeEscrowHold,
  releaseEscrowToMentor,
  refundEscrowToLearner
} = require('../services/credits');
const {
  getWorkflowAlerts,
  analyzeLibrarySubmission,
  askWorkflowBot,
  logBotAction
} = require('../services/workflowBot');
const { computeAllRankings, getUserRankSummary } = require('../services/rankings');

function sendJson(res, statusCode, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body)
  });
  res.end(body);
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', (chunk) => {
      raw += chunk;
      if (raw.length > 1024 * 1024) {
        reject(Object.assign(new Error('Request body too large'), { statusCode: 413 }));
        req.destroy();
      }
    });
    req.on('end', () => {
      if (!raw.trim()) return resolve({});
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(Object.assign(new Error('Invalid JSON payload'), { statusCode: 400 }));
      }
    });
    req.on('error', reject);
  });
}

function getAuthUser(req, db) {
  const authHeader = req.headers.authorization || '';
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : null;
  if (!token) return null;
  const decoded = verifyToken(token);
  if (!decoded || !decoded.userId) return null;
  const row = db.prepare('SELECT * FROM users WHERE id = ?').get(decoded.userId);
  return row || null;
}

function requireAuth(req, db) {
  const user = getAuthUser(req, db);
  if (!user) {
    const err = new Error('Authentication required');
    err.statusCode = 401;
    throw err;
  }
  return user;
}

function pickAvatarColor(branch) {
  const map = {
    CSE: '#4F46E5',
    ECE: '#0EA5E9',
    Mechanical: '#F59E0B',
    Design: '#EC4899',
    Commerce: '#10B981',
    Civil: '#6366F1',
    Biotech: '#14B8A6'
  };
  return map[branch] || '#6366F1';
}

async function handleApiRequest(req, res, db, urlObj) {
  const method = req.method.toUpperCase();
  const pathname = urlObj.pathname;

  try {
    // Health
    if (method === 'GET' && pathname === '/api/health') {
      return sendJson(res, 200, {
        ok: true,
        app: 'SkillSwap',
        externalApiConfigured: Boolean(env.externalApiKey)
      });
    }

    // Demo accounts list for quick testing
    if (method === 'GET' && pathname === '/api/auth/demo-accounts') {
      const rows = db.prepare(`
        SELECT id, name, email, academic_year, branch, credits, held_credits, avatar_color, skills_offered, skills_wanted
        FROM users ORDER BY id ASC LIMIT 8
      `).all();
      return sendJson(res, 200, {
        accounts: rows.map((r) => ({
          ...r,
          skills_offered: parseJsonSafe(r.skills_offered, []),
          skills_wanted: parseJsonSafe(r.skills_wanted, [])
        }))
      });
    }

    // Auth: Signup
    if (method === 'POST' && pathname === '/api/auth/signup') {
      const body = await readJsonBody(req);
      const name = String(body.name || '').trim();
      const email = String(body.email || '').trim().toLowerCase();
      const password = String(body.password || '');
      const academicYear = String(body.academic_year || 'Year 1').trim();
      const branch = String(body.branch || 'CSE').trim();
      const bio = String(body.bio || '').trim();
      const skillsOffered = Array.isArray(body.skills_offered) ? body.skills_offered : [];
      const skillsWanted = Array.isArray(body.skills_wanted) ? body.skills_wanted : [];

      if (!name || !email || password.length < 6) {
        return sendJson(res, 400, { error: 'Name, valid email, and password (min 6 chars) are required.' });
      }

      const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(email);
      if (existing) {
        return sendJson(res, 409, { error: 'An account with this email already exists.' });
      }

      const starterCredits = 30;
      const passwordHash = hashPassword(password);
      const avatarColor = pickAvatarColor(branch);

      const userId = runInTransaction(db, () => {
        const info = db.prepare(`
          INSERT INTO users (name, email, password_hash, academic_year, branch, bio, credits, held_credits, total_earned, total_spent, skills_offered, skills_wanted, avatar_color)
          VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, 0, ?, ?, ?)
        `).run(
          name, email, passwordHash, academicYear, branch, bio,
          starterCredits, starterCredits,
          JSON.stringify(skillsOffered), JSON.stringify(skillsWanted), avatarColor
        );
        const newId = Number(info.lastInsertRowid);
        db.prepare(`
          INSERT INTO credit_transactions (user_id, tx_type, amount, balance_after, category, description)
          VALUES (?, 'EARN', ?, ?, 'Welcome Grant', 'Starter student credit allocation on signup')
        `).run(newId, starterCredits, starterCredits);
        return newId;
      });

      const user = db.prepare('SELECT * FROM users WHERE id = ?').get(userId);
      const token = createToken({ userId: user.id, email: user.email });
      return sendJson(res, 201, { token, user: sanitizeUser(user) });
    }

    // Auth: Login
    if (method === 'POST' && pathname === '/api/auth/login') {
      const body = await readJsonBody(req);
      const email = String(body.email || '').trim().toLowerCase();
      const password = String(body.password || '');

      const user = db.prepare('SELECT * FROM users WHERE email = ?').get(email);
      if (!user || !verifyPassword(password, user.password_hash)) {
        return sendJson(res, 401, { error: 'Invalid email or password.' });
      }

      const token = createToken({ userId: user.id, email: user.email });
      return sendJson(res, 200, { token, user: sanitizeUser(user) });
    }

    // Auth: Me
    if (method === 'GET' && pathname === '/api/auth/me') {
      const user = requireAuth(req, db);
      const rankSummary = getUserRankSummary(db, user.id);
      return sendJson(res, 200, { user: rankSummary.current || sanitizeUser(user) });
    }

    // Update Profile
    if (method === 'PUT' && pathname === '/api/users/profile') {
      const user = requireAuth(req, db);
      const body = await readJsonBody(req);
      const name = String(body.name || user.name).trim();
      const academicYear = String(body.academic_year || user.academic_year).trim();
      const branch = String(body.branch || user.branch).trim();
      const bio = body.bio !== undefined ? String(body.bio).trim() : user.bio;
      const skillsOffered = Array.isArray(body.skills_offered)
        ? body.skills_offered.map((s) => String(s).trim()).filter(Boolean)
        : parseJsonSafe(user.skills_offered, []);
      const skillsWanted = Array.isArray(body.skills_wanted)
        ? body.skills_wanted.map((s) => String(s).trim()).filter(Boolean)
        : parseJsonSafe(user.skills_wanted, []);

      db.prepare(`
        UPDATE users
        SET name = ?, academic_year = ?, branch = ?, bio = ?, skills_offered = ?, skills_wanted = ?, avatar_color = ?
        WHERE id = ?
      `).run(name, academicYear, branch, bio, JSON.stringify(skillsOffered), JSON.stringify(skillsWanted), pickAvatarColor(branch), user.id);

      const updated = db.prepare('SELECT * FROM users WHERE id = ?').get(user.id);
      return sendJson(res, 200, { user: sanitizeUser(updated) });
    }

    // Peers Directory (with rank & badges)
    if (method === 'GET' && pathname === '/api/users/peers') {
      requireAuth(req, db);
      const branch = urlObj.searchParams.get('branch');
      const year = urlObj.searchParams.get('year');
      const { leaderboard } = computeAllRankings(db);
      const peers = leaderboard.filter((p) => {
        if (branch && branch !== 'All' && p.branch !== branch) return false;
        if (year && year !== 'All' && p.academic_year !== year) return false;
        return true;
      });
      return sendJson(res, 200, { peers });
    }

    // Rankings & Campus Leaderboard
    if (method === 'GET' && pathname === '/api/rankings') {
      const user = requireAuth(req, db);
      const branch = urlObj.searchParams.get('branch');
      const year = urlObj.searchParams.get('year');
      const { current, leaderboard, branchStandings, tiers } = getUserRankSummary(db, user.id);

      const filtered = leaderboard.filter((s) => {
        if (branch && branch !== 'All' && s.branch !== branch) return false;
        if (year && year !== 'All' && s.academic_year !== year) return false;
        return true;
      });

      return sendJson(res, 200, {
        currentUser: current,
        leaderboard: filtered,
        topThree: leaderboard.slice(0, 3),
        branchStandings,
        tiers
      });
    }

    // Communities List
    if (method === 'GET' && pathname === '/api/communities') {
      requireAuth(req, db);
      const rows = db.prepare(`
        SELECT c.*,
               (SELECT COUNT(*) FROM community_posts p WHERE p.community_id = c.id) AS post_count
        FROM communities c
        ORDER BY c.id ASC
      `).all();
      return sendJson(res, 200, { communities: rows });
    }

    // Create Community
    if (method === 'POST' && pathname === '/api/communities') {
      requireAuth(req, db);
      const body = await readJsonBody(req);
      const name = String(body.name || '').trim();
      const scope = String(body.scope || 'skill_hub');
      const branch = String(body.branch || 'All').trim();
      const academicYear = String(body.academic_year || 'All').trim();
      const description = String(body.description || '').trim();
      if (!name || !description) {
        return sendJson(res, 400, { error: 'Community name and description are required.' });
      }
      const slug = `${name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${Date.now().toString(36)}`;
      const info = db.prepare(`
        INSERT INTO communities (slug, name, scope, branch, academic_year, description, member_count)
        VALUES (?, ?, ?, ?, ?, ?, 1)
      `).run(slug, name, scope, branch, academicYear, description);
      const created = db.prepare('SELECT * FROM communities WHERE id = ?').get(Number(info.lastInsertRowid));
      return sendJson(res, 201, { community: created });
    }

    // Community Posts
    if (method === 'GET' && pathname === '/api/communities/posts') {
      requireAuth(req, db);
      const communityId = urlObj.searchParams.get('communityId');
      const postType = urlObj.searchParams.get('postType');
      const search = (urlObj.searchParams.get('search') || '').trim().toLowerCase();

      let sql = `
        SELECT p.*, u.name AS author_name, u.academic_year AS author_year, u.branch AS author_branch,
               u.avatar_color AS author_color, c.name AS community_name, c.branch AS community_branch,
               c.academic_year AS community_year
        FROM community_posts p
        JOIN users u ON u.id = p.author_id
        JOIN communities c ON c.id = p.community_id
        WHERE 1=1
      `;
      const params = [];
      if (communityId && communityId !== 'All') {
        sql += ' AND p.community_id = ?';
        params.push(Number(communityId));
      }
      if (postType && postType !== 'All') {
        sql += ' AND p.post_type = ?';
        params.push(postType);
      }
      sql += ' ORDER BY p.created_at DESC, p.id DESC';

      const posts = db.prepare(sql).all(...params).filter((p) => {
        if (!search) return true;
        return `${p.title} ${p.body} ${p.tags} ${p.author_name}`.toLowerCase().includes(search);
      });

      const repliesStmt = db.prepare(`
        SELECT r.*, u.name AS author_name, u.academic_year AS author_year, u.branch AS author_branch, u.avatar_color AS author_color
        FROM post_replies r
        JOIN users u ON u.id = r.author_id
        WHERE r.post_id = ?
        ORDER BY r.is_accepted DESC, r.created_at ASC
      `);

      const enriched = posts.map((p) => ({
        ...p,
        tags: parseJsonSafe(p.tags, []),
        replies: repliesStmt.all(p.id)
      }));

      return sendJson(res, 200, { posts: enriched });
    }

    // Create Community Post (with optional credit bounty)
    if (method === 'POST' && pathname === '/api/communities/posts') {
      const user = requireAuth(req, db);
      const body = await readJsonBody(req);
      const communityId = Number(body.community_id);
      const postType = String(body.post_type || 'discussion');
      const title = String(body.title || '').trim();
      const postBody = String(body.body || '').trim();
      const tags = Array.isArray(body.tags) ? body.tags : [];
      const bounty = Math.max(0, Math.min(50, Number(body.bounty_credits) || 0));

      if (!communityId || !title || !postBody) {
        return sendJson(res, 400, { error: 'Community, title, and message body are required.' });
      }

      if (bounty > 0) {
        spendCredits(db, {
          userId: user.id,
          amount: bounty,
          category: 'Community Bounty',
          description: `Bounty attached to "${title}"`
        });
      }

      const info = db.prepare(`
        INSERT INTO community_posts (community_id, author_id, post_type, title, body, tags, bounty_credits)
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `).run(communityId, user.id, postType, title, postBody, JSON.stringify(tags), bounty);

      const created = db.prepare(`
        SELECT p.*, u.name AS author_name, u.academic_year AS author_year, u.branch AS author_branch,
               u.avatar_color AS author_color, c.name AS community_name
        FROM community_posts p
        JOIN users u ON u.id = p.author_id
        JOIN communities c ON c.id = p.community_id
        WHERE p.id = ?
      `).get(Number(info.lastInsertRowid));

      return sendJson(res, 201, {
        post: { ...created, tags: parseJsonSafe(created.tags, []), replies: [] }
      });
    }

    // Reply to Community Post
    const replyMatch = pathname.match(/^\/api\/communities\/posts\/(\d+)\/replies$/);
    if (method === 'POST' && replyMatch) {
      const user = requireAuth(req, db);
      const postId = Number(replyMatch[1]);
      const body = await readJsonBody(req);
      const replyText = String(body.body || '').trim();
      if (!replyText) {
        return sendJson(res, 400, { error: 'Reply text cannot be empty.' });
      }
      const post = db.prepare('SELECT * FROM community_posts WHERE id = ?').get(postId);
      if (!post) return sendJson(res, 404, { error: 'Post not found.' });

      const info = db.prepare(`
        INSERT INTO post_replies (post_id, author_id, body) VALUES (?, ?, ?)
      `).run(postId, user.id, replyText);

      const reply = db.prepare(`
        SELECT r.*, u.name AS author_name, u.academic_year AS author_year, u.branch AS author_branch, u.avatar_color AS author_color
        FROM post_replies r
        JOIN users u ON u.id = r.author_id
        WHERE r.id = ?
      `).get(Number(info.lastInsertRowid));

      return sendJson(res, 201, { reply });
    }

    // Accept Reply & Award Bounty
    const acceptMatch = pathname.match(/^\/api\/communities\/posts\/(\d+)\/accept\/(\d+)$/);
    if (method === 'POST' && acceptMatch) {
      const user = requireAuth(req, db);
      const postId = Number(acceptMatch[1]);
      const replyId = Number(acceptMatch[2]);

      const post = db.prepare('SELECT * FROM community_posts WHERE id = ?').get(postId);
      if (!post) return sendJson(res, 404, { error: 'Post not found.' });
      if (post.author_id !== user.id) {
        return sendJson(res, 403, { error: 'Only the post author can accept an answer.' });
      }
      if (post.status === 'answered') {
        return sendJson(res, 400, { error: 'An answer has already been accepted for this post.' });
      }

      const reply = db.prepare('SELECT * FROM post_replies WHERE id = ? AND post_id = ?').get(replyId, postId);
      if (!reply) return sendJson(res, 404, { error: 'Reply not found.' });

      db.prepare('UPDATE post_replies SET is_accepted = 1 WHERE id = ?').run(replyId);
      db.prepare("UPDATE community_posts SET status = 'answered' WHERE id = ?").run(postId);

      const reward = post.bounty_credits > 0 ? post.bounty_credits : 3;
      if (reply.author_id !== user.id) {
        awardCredits(db, {
          userId: reply.author_id,
          amount: reward,
          category: 'Peer Help Answer',
          description: `Accepted solution for "${post.title}"`,
          relatedId: `post:${postId}`
        });
      }

      return sendJson(res, 200, { ok: true, awardedCredits: reward });
    }

    // Marketplace Skill Listings
    if (method === 'GET' && pathname === '/api/marketplace/listings') {
      requireAuth(req, db);
      const branch = urlObj.searchParams.get('branch');
      const year = urlObj.searchParams.get('year');
      const search = (urlObj.searchParams.get('search') || '').trim().toLowerCase();

      let sql = `
        SELECT sl.*, u.name AS mentor_name, u.academic_year AS mentor_year, u.branch AS mentor_branch,
               u.rating AS mentor_rating, u.sessions_taught, u.avatar_color
        FROM skill_listings sl
        JOIN users u ON u.id = sl.mentor_id
        WHERE sl.is_active = 1
      `;
      const params = [];
      if (branch && branch !== 'All') {
        sql += ' AND sl.branch = ?';
        params.push(branch);
      }
      if (year && year !== 'All') {
        sql += ' AND sl.academic_year = ?';
        params.push(year);
      }
      sql += ' ORDER BY sl.created_at DESC, sl.id DESC';

      const { leaderboard } = computeAllRankings(db);
      const rankMap = new Map(leaderboard.map((u) => [u.id, u]));

      const listings = db.prepare(sql).all(...params)
        .filter((l) => {
          if (!search) return true;
          return `${l.title} ${l.skill_tag} ${l.description} ${l.mentor_name}`.toLowerCase().includes(search);
        })
        .map((l) => {
          const mentorRank = rankMap.get(l.mentor_id);
          return {
            ...l,
            mentor_tier: mentorRank?.tier || 'Campus Spark',
            mentor_tier_color: mentorRank?.tierColor || '#94A3B8',
            mentor_tier_icon: mentorRank?.tierIcon || '✦',
            mentor_global_rank: mentorRank?.global_rank || null,
            mentor_rank_points: mentorRank?.rank_points || 0
          };
        });

      return sendJson(res, 200, { listings });
    }

    // Create Skill Listing
    if (method === 'POST' && pathname === '/api/marketplace/listings') {
      const user = requireAuth(req, db);
      const body = await readJsonBody(req);
      const title = String(body.title || '').trim();
      const skillTag = String(body.skill_tag || '').trim();
      const description = String(body.description || '').trim();
      const durationMins = Math.max(15, Math.min(180, Number(body.duration_mins) || 45));
      const costCredits = Math.max(5, Math.min(100, Number(body.cost_credits) || 15));
      const format = String(body.format || '1-on-1 Live');
      const availability = String(body.availability || 'Flexible evenings').trim();

      if (!title || !skillTag || !description) {
        return sendJson(res, 400, { error: 'Title, skill tag, and description are required.' });
      }

      const info = db.prepare(`
        INSERT INTO skill_listings (mentor_id, title, skill_tag, branch, academic_year, description, duration_mins, cost_credits, format, availability)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(user.id, title, skillTag, user.branch, user.academic_year, description, durationMins, costCredits, format, availability);

      const created = db.prepare(`
        SELECT sl.*, u.name AS mentor_name, u.academic_year AS mentor_year, u.branch AS mentor_branch,
               u.rating AS mentor_rating, u.sessions_taught, u.avatar_color
        FROM skill_listings sl
        JOIN users u ON u.id = sl.mentor_id
        WHERE sl.id = ?
      `).get(Number(info.lastInsertRowid));

      return sendJson(res, 201, { listing: created });
    }

    // Sessions List
    if (method === 'GET' && pathname === '/api/sessions') {
      const user = requireAuth(req, db);
      const rows = db.prepare(`
        SELECT s.*, m.name AS mentor_name, m.branch AS mentor_branch, m.academic_year AS mentor_year,
               l.name AS learner_name, l.branch AS learner_branch, l.academic_year AS learner_year
        FROM sessions s
        JOIN users m ON m.id = s.mentor_id
        JOIN users l ON l.id = s.learner_id
        WHERE s.mentor_id = ? OR s.learner_id = ?
        ORDER BY s.created_at DESC, s.id DESC
      `).all(user.id, user.id);
      return sendJson(res, 200, { sessions: rows });
    }

    // Book a Peer Session (places credits in escrow hold)
    if (method === 'POST' && pathname === '/api/sessions') {
      const user = requireAuth(req, db);
      const body = await readJsonBody(req);
      const listingId = body.listing_id ? Number(body.listing_id) : null;
      let mentorId = body.mentor_id ? Number(body.mentor_id) : null;
      let topic = String(body.topic || '').trim();
      let durationMins = Number(body.duration_mins) || 45;
      let cost = Number(body.credits_escrowed) || 15;
      const scheduledFor = String(body.scheduled_for || '2026-12-12 18:00').trim();
      const notes = String(body.notes || '').trim();

      if (listingId) {
        const listing = db.prepare('SELECT * FROM skill_listings WHERE id = ?').get(listingId);
        if (!listing) return sendJson(res, 404, { error: 'Skill listing not found.' });
        mentorId = listing.mentor_id;
        topic = topic || listing.title;
        durationMins = listing.duration_mins;
        cost = listing.cost_credits;
      }

      if (!mentorId || !topic) {
        return sendJson(res, 400, { error: 'Mentor and topic are required.' });
      }
      if (mentorId === user.id) {
        return sendJson(res, 400, { error: 'You cannot book your own session.' });
      }

      placeEscrowHold(db, {
        learnerId: user.id,
        amount: cost,
        description: `Escrow hold for "${topic}"`,
        relatedId: listingId ? `listing:${listingId}` : ''
      });

      const info = db.prepare(`
        INSERT INTO sessions (listing_id, mentor_id, learner_id, topic, scheduled_for, duration_mins, credits_escrowed, status, notes)
        VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', ?)
      `).run(listingId, mentorId, user.id, topic, scheduledFor, durationMins, cost, notes);

      const session = db.prepare(`
        SELECT s.*, m.name AS mentor_name, l.name AS learner_name
        FROM sessions s
        JOIN users m ON m.id = s.mentor_id
        JOIN users l ON l.id = s.learner_id
        WHERE s.id = ?
      `).get(Number(info.lastInsertRowid));

      logBotAction(db, {
        userId: user.id,
        actionType: 'session_booked',
        summary: `Booked "${topic}" (${cost} cr held in escrow). Reminder scheduled.`,
        provider: 'local_engine'
      });

      return sendJson(res, 201, { session });
    }

    // Update Session Status (confirm / complete / cancel)
    const sessionStatusMatch = pathname.match(/^\/api\/sessions\/(\d+)\/status$/);
    if (method === 'PATCH' && sessionStatusMatch) {
      const user = requireAuth(req, db);
      const sessionId = Number(sessionStatusMatch[1]);
      const body = await readJsonBody(req);
      const nextStatus = String(body.status || '');

      const session = db.prepare('SELECT * FROM sessions WHERE id = ?').get(sessionId);
      if (!session) return sendJson(res, 404, { error: 'Session not found.' });
      if (session.mentor_id !== user.id && session.learner_id !== user.id) {
        return sendJson(res, 403, { error: 'Not authorized for this session.' });
      }
      if (session.status === 'completed' || session.status === 'cancelled') {
        return sendJson(res, 400, { error: `Session is already ${session.status}.` });
      }

      if (nextStatus === 'confirmed') {
        if (session.mentor_id !== user.id) {
          return sendJson(res, 403, { error: 'Only the mentor can confirm a pending session.' });
        }
        db.prepare("UPDATE sessions SET status = 'confirmed', updated_at = datetime('now') WHERE id = ?").run(sessionId);
      } else if (nextStatus === 'completed') {
        releaseEscrowToMentor(db, {
          learnerId: session.learner_id,
          mentorId: session.mentor_id,
          amount: session.credits_escrowed,
          description: session.topic,
          relatedId: `session:${sessionId}`
        });
        db.prepare("UPDATE sessions SET status = 'completed', updated_at = datetime('now') WHERE id = ?").run(sessionId);
      } else if (nextStatus === 'cancelled') {
        refundEscrowToLearner(db, {
          learnerId: session.learner_id,
          amount: session.credits_escrowed,
          description: `Cancelled "${session.topic}"`,
          relatedId: `session:${sessionId}`
        });
        db.prepare("UPDATE sessions SET status = 'cancelled', updated_at = datetime('now') WHERE id = ?").run(sessionId);
      } else {
        return sendJson(res, 400, { error: 'Invalid session status.' });
      }

      const updated = db.prepare(`
        SELECT s.*, m.name AS mentor_name, l.name AS learner_name
        FROM sessions s
        JOIN users m ON m.id = s.mentor_id
        JOIN users l ON l.id = s.learner_id
        WHERE s.id = ?
      `).get(sessionId);

      return sendJson(res, 200, { session: updated });
    }

    // Student Library List
    if (method === 'GET' && pathname === '/api/library') {
      const user = requireAuth(req, db);
      const branch = urlObj.searchParams.get('branch');
      const year = urlObj.searchParams.get('year');
      const type = urlObj.searchParams.get('type');
      const search = (urlObj.searchParams.get('search') || '').trim().toLowerCase();

      let sql = `
        SELECT li.*, u.name AS uploader_name, u.branch AS uploader_branch, u.academic_year AS uploader_year
        FROM library_items li
        JOIN users u ON u.id = li.uploader_id
        WHERE li.is_approved = 1
      `;
      const params = [];
      if (branch && branch !== 'All') {
        sql += ' AND li.branch = ?';
        params.push(branch);
      }
      if (year && year !== 'All') {
        sql += ' AND li.academic_year = ?';
        params.push(year);
      }
      if (type && type !== 'All') {
        sql += ' AND li.resource_type = ?';
        params.push(type);
      }
      sql += ' ORDER BY li.upvotes DESC, li.created_at DESC';

      const unlockRows = db.prepare('SELECT item_id FROM library_unlocks WHERE user_id = ?').all(user.id);
      const unlockedSet = new Set(unlockRows.map((r) => r.item_id));
      const upvoteRows = db.prepare('SELECT item_id FROM library_upvotes WHERE user_id = ?').all(user.id);
      const upvotedSet = new Set(upvoteRows.map((r) => r.item_id));

      const items = db.prepare(sql).all(...params)
        .filter((item) => {
          if (!search) return true;
          return `${item.title} ${item.subject} ${item.skill_tag} ${item.summary} ${item.tags}`.toLowerCase().includes(search);
        })
        .map((item) => {
          const isUnlocked = item.unlock_cost === 0 || item.uploader_id === user.id || unlockedSet.has(item.id);
          return {
            ...item,
            tags: parseJsonSafe(item.tags, []),
            isUnlocked,
            hasUpvoted: upvotedSet.has(item.id),
            content_or_url: isUnlocked ? item.content_or_url : 'LOCKED_PREMIUM_GUIDE'
          };
        });

      return sendJson(res, 200, { items });
    }

    // Upload Student Library Resource (+10 credit reward)
    if (method === 'POST' && pathname === '/api/library') {
      const user = requireAuth(req, db);
      const body = await readJsonBody(req);
      const title = String(body.title || '').trim();
      const resourceType = String(body.resource_type || 'Notes').trim();
      const subject = String(body.subject || '').trim();
      const branch = String(body.branch || user.branch).trim();
      const academicYear = String(body.academic_year || user.academic_year).trim();
      const skillTag = String(body.skill_tag || subject).trim();
      const contentOrUrl = String(body.content_or_url || '').trim();
      const unlockCost = Math.max(0, Math.min(30, Number(body.unlock_cost) || 0));

      if (!title || !subject || !contentOrUrl) {
        return sendJson(res, 400, { error: 'Title, subject, and notes/link content are required.' });
      }

      const aiMeta = await analyzeLibrarySubmission({
        title,
        subject,
        branch,
        academicYear,
        resourceType,
        contentOrUrl
      });

      const summary = String(body.summary || '').trim() || aiMeta.summary;
      const tags = Array.isArray(body.tags) && body.tags.length ? body.tags : aiMeta.tags;

      const info = db.prepare(`
        INSERT INTO library_items (uploader_id, title, resource_type, subject, branch, academic_year, skill_tag, summary, content_or_url, tags, unlock_cost)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(user.id, title, resourceType, subject, branch, academicYear, skillTag, summary, contentOrUrl, JSON.stringify(tags), unlockCost);

      const itemId = Number(info.lastInsertRowid);
      const rewardCredits = 10;
      awardCredits(db, {
        userId: user.id,
        amount: rewardCredits,
        category: 'Library Contribution',
        description: `Approved resource upload: "${title}"`,
        relatedId: `library:${itemId}`
      });

      logBotAction(db, {
        userId: user.id,
        actionType: 'library_autotag',
        summary: `Auto-tagged "${title}" with [${tags.join(', ')}]`,
        provider: aiMeta.provider
      });

      const created = db.prepare(`
        SELECT li.*, u.name AS uploader_name, u.branch AS uploader_branch, u.academic_year AS uploader_year
        FROM library_items li
        JOIN users u ON u.id = li.uploader_id
        WHERE li.id = ?
      `).get(itemId);

      return sendJson(res, 201, {
        item: { ...created, tags, isUnlocked: true, hasUpvoted: false },
        rewardedCredits: rewardCredits,
        botProvider: aiMeta.provider
      });
    }

    // Unlock / Download Library Resource
    const unlockMatch = pathname.match(/^\/api\/library\/(\d+)\/unlock$/);
    if (method === 'POST' && unlockMatch) {
      const user = requireAuth(req, db);
      const itemId = Number(unlockMatch[1]);
      const item = db.prepare('SELECT * FROM library_items WHERE id = ?').get(itemId);
      if (!item) return sendJson(res, 404, { error: 'Library item not found.' });

      const already = db.prepare('SELECT id FROM library_unlocks WHERE item_id = ? AND user_id = ?').get(itemId, user.id);

      if (item.unlock_cost > 0 && item.uploader_id !== user.id && !already) {
        spendCredits(db, {
          userId: user.id,
          amount: item.unlock_cost,
          category: 'Library Unlock',
          description: `Unlocked premium guide "${item.title}"`,
          relatedId: `library:${itemId}`
        });
        awardCredits(db, {
          userId: item.uploader_id,
          amount: item.unlock_cost,
          category: 'Library Royalty',
          description: `${user.name} unlocked your guide "${item.title}"`,
          relatedId: `library:${itemId}`
        });
        db.prepare('INSERT INTO library_unlocks (item_id, user_id, credits_paid) VALUES (?, ?, ?)').run(itemId, user.id, item.unlock_cost);
      }

      db.prepare('UPDATE library_items SET downloads = downloads + 1 WHERE id = ?').run(itemId);
      const updated = db.prepare('SELECT * FROM library_items WHERE id = ?').get(itemId);
      return sendJson(res, 200, {
        item: {
          ...updated,
          tags: parseJsonSafe(updated.tags, []),
          isUnlocked: true
        }
      });
    }

    // Upvote Library Resource (+2 credits to uploader)
    const upvoteMatch = pathname.match(/^\/api\/library\/(\d+)\/upvote$/);
    if (method === 'POST' && upvoteMatch) {
      const user = requireAuth(req, db);
      const itemId = Number(upvoteMatch[1]);
      const item = db.prepare('SELECT * FROM library_items WHERE id = ?').get(itemId);
      if (!item) return sendJson(res, 404, { error: 'Library item not found.' });

      const existing = db.prepare('SELECT id FROM library_upvotes WHERE item_id = ? AND user_id = ?').get(itemId, user.id);
      if (existing) {
        return sendJson(res, 200, { alreadyUpvoted: true, upvotes: item.upvotes });
      }

      db.prepare('INSERT INTO library_upvotes (item_id, user_id) VALUES (?, ?)').run(itemId, user.id);
      db.prepare('UPDATE library_items SET upvotes = upvotes + 1 WHERE id = ?').run(itemId);

      if (item.uploader_id !== user.id) {
        awardCredits(db, {
          userId: item.uploader_id,
          amount: 2,
          category: 'Library Upvote',
          description: `${user.name} upvoted "${item.title}"`,
          relatedId: `library:${itemId}`
        });
      }

      return sendJson(res, 200, { alreadyUpvoted: false, upvotes: item.upvotes + 1 });
    }

    // Credit Ledger
    if (method === 'GET' && pathname === '/api/credits/ledger') {
      const user = requireAuth(req, db);
      const transactions = db.prepare(`
        SELECT * FROM credit_transactions
        WHERE user_id = ?
        ORDER BY id DESC
        LIMIT 80
      `).all(user.id);

      return sendJson(res, 200, {
        summary: {
          credits: user.credits,
          held_credits: user.held_credits,
          total_earned: user.total_earned,
          total_spent: user.total_spent
        },
        transactions
      });
    }

    // Workflow Bot Insights
    if (method === 'GET' && pathname === '/api/bot/insights') {
      const user = requireAuth(req, db);
      const insights = getWorkflowAlerts(db, user);
      const logs = db.prepare(`
        SELECT * FROM bot_logs
        WHERE user_id IS NULL OR user_id = ?
        ORDER BY id DESC
        LIMIT 12
      `).all(user.id);
      return sendJson(res, 200, { ...insights, logs });
    }

    // Workflow Bot: Analyze Library Draft
    if (method === 'POST' && pathname === '/api/bot/analyze-library') {
      requireAuth(req, db);
      const body = await readJsonBody(req);
      const result = await analyzeLibrarySubmission({
        title: String(body.title || ''),
        subject: String(body.subject || ''),
        branch: String(body.branch || 'CSE'),
        academicYear: String(body.academic_year || 'Year 1'),
        resourceType: String(body.resource_type || 'Notes'),
        contentOrUrl: String(body.content_or_url || '')
      });
      return sendJson(res, 200, result);
    }

    // Workflow Bot: Ask Assistant
    if (method === 'POST' && pathname === '/api/bot/ask') {
      const user = requireAuth(req, db);
      const body = await readJsonBody(req);
      const question = String(body.question || '').trim();
      if (!question) {
        return sendJson(res, 400, { error: 'Please enter a question for SkillSwap Bot.' });
      }
      const result = await askWorkflowBot(db, user, question);
      return sendJson(res, 200, result);
    }

    // Workflow Bot: Toggle Rule
    const ruleMatch = pathname.match(/^\/api\/bot\/rules\/([a-z0-9_]+)$/i);
    if (method === 'PATCH' && ruleMatch) {
      requireAuth(req, db);
      const ruleKey = ruleMatch[1];
      const body = await readJsonBody(req);
      const enabled = body.is_enabled ? 1 : 0;
      db.prepare(`
        UPDATE bot_rules SET is_enabled = ?, updated_at = datetime('now') WHERE rule_key = ?
      `).run(enabled, ruleKey);
      return sendJson(res, 200, { ok: true, rule_key: ruleKey, is_enabled: Boolean(enabled) });
    }

    return sendJson(res, 404, { error: `API route not found: ${method} ${pathname}` });
  } catch (err) {
    const status = err.statusCode || 500;
    return sendJson(res, status, { error: err.message || 'Internal server error' });
  }
}

module.exports = { handleApiRequest };
