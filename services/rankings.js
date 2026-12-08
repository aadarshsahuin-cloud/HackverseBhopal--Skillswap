const { sanitizeUser } = require('../db/database');

const RANK_TIERS = [
  { name: 'Campus Spark', minPoints: 0, color: '#94A3B8', icon: '✦' },
  { name: 'Peer Guide', minPoints: 150, color: '#38BDF8', icon: '◆' },
  { name: 'Branch Mentor', minPoints: 300, color: '#818CF8', icon: '◈' },
  { name: 'Campus Luminary', minPoints: 500, color: '#F59E0B', icon: '★' },
  { name: 'Grandmaster Tutor', minPoints: 800, color: '#EC4899', icon: '♛' }
];

function resolveTier(points) {
  let current = RANK_TIERS[0];
  let next = RANK_TIERS[1] || null;
  for (let i = 0; i < RANK_TIERS.length; i++) {
    if (points >= RANK_TIERS[i].minPoints) {
      current = RANK_TIERS[i];
      next = RANK_TIERS[i + 1] || null;
    }
  }
  const progressPct = next
    ? Math.min(100, Math.round(((points - current.minPoints) / (next.minPoints - current.minPoints)) * 100))
    : 100;

  return {
    tier: current.name,
    tierColor: current.color,
    tierIcon: current.icon,
    nextTier: next ? next.name : null,
    pointsToNext: next ? Math.max(0, next.minPoints - points) : 0,
    progressPct
  };
}

function computeBadges(row) {
  const badges = [];
  if (row.sessions_taught >= 5) badges.push({ label: 'Top Mentor', icon: '🏆' });
  if (row.uploads_count >= 1 && row.upvotes_received >= 10) badges.push({ label: 'Knowledge Vault', icon: '📚' });
  if (row.rating >= 4.9 && row.sessions_taught >= 3) badges.push({ label: '5-Star Educator', icon: '⭐' });
  if (row.accepted_answers >= 1) badges.push({ label: 'Problem Solver', icon: '⚡' });
  if (badges.length === 0 && (row.sessions_taught >= 1 || row.uploads_count >= 1)) {
    badges.push({ label: 'Active Contributor', icon: '✨' });
  }
  return badges;
}

function computeAllRankings(db) {
  const rows = db.prepare(`
    SELECT u.*,
      (SELECT COUNT(*) FROM library_items li WHERE li.uploader_id = u.id) AS uploads_count,
      (SELECT COALESCE(SUM(li.upvotes), 0) FROM library_items li WHERE li.uploader_id = u.id) AS upvotes_received,
      (SELECT COUNT(*) FROM post_replies pr WHERE pr.author_id = u.id AND pr.is_accepted = 1) AS accepted_answers
    FROM users u
  `).all();

  const enriched = rows.map((row) => {
    const clean = sanitizeUser(row);
    const rankPoints =
      (row.sessions_taught * 40) +
      (row.total_earned * 2) +
      (row.uploads_count * 30) +
      (row.upvotes_received * 8) +
      (row.accepted_answers * 25) +
      Math.round((row.rating || 5) * 10);

    const tierInfo = resolveTier(rankPoints);
    const badges = computeBadges(row);

    return {
      ...clean,
      uploads_count: row.uploads_count,
      upvotes_received: row.upvotes_received,
      accepted_answers: row.accepted_answers,
      rank_points: rankPoints,
      ...tierInfo,
      badges
    };
  });

  enriched.sort((a, b) =>
    b.rank_points - a.rank_points ||
    b.sessions_taught - a.sessions_taught ||
    b.total_earned - a.total_earned
  );

  // Assign global and per-branch ranks
  const branchCounters = new Map();
  const branchTotals = new Map();

  enriched.forEach((student, idx) => {
    student.global_rank = idx + 1;
    const bCount = (branchCounters.get(student.branch) || 0) + 1;
    branchCounters.set(student.branch, bCount);
    student.branch_rank = bCount;

    const existing = branchTotals.get(student.branch) || {
      branch: student.branch,
      totalPoints: 0,
      students: 0,
      sessionsTaught: 0,
      topStudent: student.name
    };
    existing.totalPoints += student.rank_points;
    existing.students += 1;
    existing.sessionsTaught += student.sessions_taught;
    branchTotals.set(student.branch, existing);
  });

  const branchStandings = Array.from(branchTotals.values())
    .sort((a, b) => b.totalPoints - a.totalPoints)
    .map((b, i) => ({ ...b, rank: i + 1 }));

  return {
    leaderboard: enriched,
    branchStandings,
    tiers: RANK_TIERS
  };
}

function getUserRankSummary(db, userId) {
  const { leaderboard, branchStandings, tiers } = computeAllRankings(db);
  const current = leaderboard.find((s) => s.id === userId) || null;
  return { current, leaderboard, branchStandings, tiers };
}

module.exports = {
  RANK_TIERS,
  computeAllRankings,
  getUserRankSummary
};
