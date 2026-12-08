const env = require('../config/env');
const { parseJsonSafe } = require('../db/database');

const SKILL_KEYWORD_MAP = {
  'React': ['react', 'jsx', 'hooks', 'frontend', 'next'],
  'DSA': ['dsa', 'algorithm', 'leetcode', 'tree', 'graph', 'dp', 'sorting'],
  'Python': ['python', 'pandas', 'numpy', 'flask', 'fastapi'],
  'Machine Learning': ['ml', 'machine learning', 'neural', 'pytorch', 'regression', 'ai'],
  'Verilog & VLSI': ['verilog', 'fpga', 'vlsi', 'rtl', 'digital', 'ece'],
  'Embedded C': ['arduino', 'stm32', 'embedded', 'microcontroller', 'uart', 'spi'],
  'SolidWorks & CAD': ['cad', 'solidworks', 'autocad', '3d', 'fea', 'ansys', 'gear'],
  'Figma & UI/UX': ['figma', 'wireframe', 'prototype', 'ux', 'ui', 'typography', 'design'],
  'Financial Modeling': ['dcf', 'excel', 'valuation', 'finance', 'balance sheet', 'accounting'],
  'SQL & Databases': ['sql', 'postgres', 'sqlite', 'database', 'normalization', 'schema']
};

function getEnabledRules(db) {
  const rows = db.prepare('SELECT * FROM bot_rules ORDER BY id ASC').all();
  return rows.map((r) => ({
    ...r,
    is_enabled: Boolean(r.is_enabled),
    config: parseJsonSafe(r.config_json, {})
  }));
}

function isRuleEnabled(rules, key) {
  const rule = rules.find((r) => r.rule_key === key);
  return rule ? rule.is_enabled : true;
}

function logBotAction(db, { userId = null, actionType, summary, provider = 'local_engine' }) {
  db.prepare(`
    INSERT INTO bot_logs (user_id, action_type, summary, provider)
    VALUES (?, ?, ?, ?)
  `).run(userId, actionType, summary, provider);
}

/**
 * Calls the configured external API (key loaded from .env via env.externalApiKey).
 * Gracefully returns null if offline, unconfigured, or if the remote API rejects.
 */
async function callExternalAssistant(prompt, timeoutMs = 4500) {
  if (!env.externalApiKey || !env.externalApiUrl) {
    return null;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const isGeminiEndpoint = env.externalApiUrl.includes('generativelanguage.googleapis.com');
    const url = isGeminiEndpoint
      ? `${env.externalApiUrl}?key=${encodeURIComponent(env.externalApiKey)}`
      : env.externalApiUrl;

    const headers = { 'Content-Type': 'application/json' };
    if (!isGeminiEndpoint) {
      headers.Authorization = `Bearer ${env.externalApiKey}`;
    }

    const body = isGeminiEndpoint
      ? JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig: { temperature: 0.3, maxOutputTokens: 280 }
        })
      : JSON.stringify({ prompt });

    const res = await fetch(url, {
      method: 'POST',
      headers,
      body,
      signal: controller.signal
    });

    if (!res.ok) {
      return null;
    }

    const data = await res.json();
    const text =
      data?.candidates?.[0]?.content?.parts?.[0]?.text ||
      data?.choices?.[0]?.message?.content ||
      data?.text ||
      null;

    return text ? { text: text.trim(), provider: 'external_api' } : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function getMentorMatches(db, user) {
  const wanted = parseJsonSafe(typeof user.skills_wanted === 'string' ? user.skills_wanted : JSON.stringify(user.skills_wanted), []);
  const listings = db.prepare(`
    SELECT sl.*, u.name AS mentor_name, u.academic_year AS mentor_year, u.branch AS mentor_branch,
           u.rating AS mentor_rating, u.sessions_taught, u.avatar_color
    FROM skill_listings sl
    JOIN users u ON u.id = sl.mentor_id
    WHERE sl.is_active = 1 AND sl.mentor_id != ?
  `).all(user.id);

  const scored = listings.map((listing) => {
    let score = 0;
    const reasons = [];

    const haystack = `${listing.title} ${listing.skill_tag} ${listing.description}`.toLowerCase();
    for (const skill of wanted) {
      const sLower = skill.toLowerCase();
      if (haystack.includes(sLower) || listing.skill_tag.toLowerCase().includes(sLower)) {
        score += 50;
        reasons.push(`Matches your wanted skill "${skill}"`);
      }
    }

    if (listing.branch === user.branch) {
      score += 18;
      reasons.push(`Same department (${user.branch})`);
    }
    if (listing.mentor_year !== user.academic_year) {
      score += 10;
      reasons.push(`Peer mentor (${listing.mentor_year})`);
    }
    if (listing.cost_credits <= user.credits) {
      score += 12;
    } else {
      reasons.push(`Needs ${listing.cost_credits - user.credits} more credits`);
    }

    score += Math.round((listing.mentor_rating || 5) * 3);

    return {
      ...listing,
      matchScore: Math.min(99, score),
      matchReasons: reasons.length ? reasons : ['Highly rated peer mentor']
    };
  });

  return scored
    .sort((a, b) => b.matchScore - a.matchScore)
    .slice(0, 5);
}

function getSessionReminders(db, userId) {
  const rows = db.prepare(`
    SELECT s.*, m.name AS mentor_name, l.name AS learner_name
    FROM sessions s
    JOIN users m ON m.id = s.mentor_id
    JOIN users l ON l.id = s.learner_id
    WHERE (s.mentor_id = ? OR s.learner_id = ?)
      AND s.status IN ('pending', 'confirmed')
    ORDER BY s.scheduled_for ASC
  `).all(userId, userId);

  return rows.map((s) => {
    const isMentor = s.mentor_id === userId;
    return {
      sessionId: s.id,
      topic: s.topic,
      scheduledFor: s.scheduled_for,
      status: s.status,
      role: isMentor ? 'Mentor' : 'Learner',
      counterpart: isMentor ? s.learner_name : s.mentor_name,
      creditsEscrowed: s.credits_escrowed,
      actionHint: isMentor && s.status === 'pending'
        ? 'Confirm this booking or mark complete after teaching to earn credits.'
        : 'Upcoming learning session — credits are safely held in escrow.'
    };
  });
}

function getUnansweredRequests(db, user) {
  const offered = parseJsonSafe(typeof user.skills_offered === 'string' ? user.skills_offered : JSON.stringify(user.skills_offered), []);
  const posts = db.prepare(`
    SELECT p.*, u.name AS author_name, u.branch AS author_branch, u.academic_year AS author_year,
           c.name AS community_name,
           (SELECT COUNT(*) FROM post_replies r WHERE r.post_id = p.id) AS reply_count
    FROM community_posts p
    JOIN users u ON u.id = p.author_id
    JOIN communities c ON c.id = p.community_id
    WHERE p.post_type = 'help_request' AND p.status = 'open' AND p.author_id != ?
    ORDER BY p.bounty_credits DESC, p.created_at DESC
  `).all(user.id);

  return posts
    .filter((p) => p.reply_count === 0)
    .map((p) => {
      const text = `${p.title} ${p.body} ${p.tags}`.toLowerCase();
      const matchedSkills = offered.filter((sk) => text.includes(sk.toLowerCase()));
      return {
        postId: p.id,
        communityId: p.community_id,
        communityName: p.community_name,
        title: p.title,
        authorName: p.author_name,
        bountyCredits: p.bounty_credits,
        matchedSkills,
        relevance: matchedSkills.length > 0 || p.author_branch === user.branch ? 'high' : 'normal'
      };
    })
    .slice(0, 5);
}

function getWorkflowAlerts(db, user) {
  const rules = getEnabledRules(db);
  const lowRule = rules.find((r) => r.rule_key === 'low_credit_guard');
  const threshold = lowRule?.config?.threshold || env.lowCreditThreshold;
  const alerts = [];

  if (isRuleEnabled(rules, 'low_credit_guard') && user.credits <= threshold) {
    const offered = parseJsonSafe(typeof user.skills_offered === 'string' ? user.skills_offered : JSON.stringify(user.skills_offered), []);
    const topSkill = offered[0] || `${user.branch} Fundamentals`;
    alerts.push({
      severity: 'warning',
      type: 'low_credit',
      title: `Low Credit Balance (${user.credits} cr left)`,
      message: `Teach a 30-min "${topSkill}" session (+15 cr) or upload study notes to the Student Library (+10 cr) to keep booking.`
    });
  }

  const reminders = isRuleEnabled(rules, 'session_reminders')
    ? getSessionReminders(db, user.id)
    : [];

  if (reminders.length > 0) {
    const pendingMentor = reminders.filter((r) => r.role === 'Mentor' && r.status === 'pending');
    if (pendingMentor.length > 0) {
      alerts.push({
        severity: 'info',
        type: 'pending_mentor_session',
        title: `${pendingMentor.length} Pending Teaching Request(s)`,
        message: `Review "${pendingMentor[0].topic}" with ${pendingMentor[0].counterpart} (+${pendingMentor[0].creditsEscrowed} cr upon completion).`
      });
    }
  }

  const unanswered = isRuleEnabled(rules, 'unanswered_request_radar')
    ? getUnansweredRequests(db, user)
    : [];

  if (unanswered.length > 0) {
    const highMatch = unanswered.find((u) => u.relevance === 'high') || unanswered[0];
    alerts.push({
      severity: 'accent',
      type: 'unanswered_request',
      title: 'Unanswered Peer Request Matches Your Profile',
      message: `"${highMatch.title}" in ${highMatch.communityName}${highMatch.bountyCredits ? ` (+${highMatch.bountyCredits} cr bounty)` : ''}.`
    });
  }

  const matches = isRuleEnabled(rules, 'auto_mentor_match')
    ? getMentorMatches(db, user)
    : [];

  return {
    alerts,
    matches,
    reminders,
    unansweredRequests: unanswered,
    rules,
    externalApiConfigured: Boolean(env.externalApiKey)
  };
}

async function analyzeLibrarySubmission({ title, subject, branch, academicYear, resourceType, contentOrUrl }) {
  const fallbackTags = new Set([branch, academicYear, resourceType, subject].filter(Boolean));
  const combined = `${title} ${subject} ${contentOrUrl}`.toLowerCase();

  for (const [skill, keywords] of Object.entries(SKILL_KEYWORD_MAP)) {
    if (keywords.some((kw) => combined.includes(kw))) {
      fallbackTags.add(skill);
    }
  }

  const cleanTags = Array.from(fallbackTags).slice(0, 6);
  const localSummary = `${resourceType} for ${branch} (${academicYear}) covering ${subject}: "${title}". Curated for quick peer revision and exam/project prep.`;

  const prompt = [
    `You are SkillSwap's Academic Library Bot.`,
    `Summarize this student resource in 1 concise sentence (max 28 words) and return 4 comma-separated tags.`,
    `Format strictly as JSON: {"summary":"...","tags":["tag1","tag2","tag3","tag4"]}`,
    `Title: ${title}`,
    `Subject: ${subject}`,
    `Branch/Year: ${branch} / ${academicYear}`,
    `Type: ${resourceType}`,
    `Content/URL: ${String(contentOrUrl).slice(0, 400)}`
  ].join('\n');

  const external = await callExternalAssistant(prompt);
  if (external) {
    try {
      const jsonMatch = external.text.match(/\{[\s\S]*\}/);
      if (jsonMatch) {
        const parsed = JSON.parse(jsonMatch[0]);
        if (parsed.summary && Array.isArray(parsed.tags)) {
          return {
            summary: String(parsed.summary).slice(0, 260),
            tags: parsed.tags.map((t) => String(t).trim()).filter(Boolean).slice(0, 6),
            provider: 'external_api'
          };
        }
      }
    } catch {
      // fall through to local deterministic summary
    }
  }

  return {
    summary: localSummary,
    tags: cleanTags,
    provider: 'local_engine'
  };
}

async function askWorkflowBot(db, user, question) {
  const insights = getWorkflowAlerts(db, user);
  const q = String(question || '').trim();
  const qLower = q.toLowerCase();

  const contextLines = [
    `Student: ${user.name} (${user.branch}, ${user.academic_year})`,
    `Credits: ${user.credits} available, ${user.held_credits} in escrow`,
    `Top mentor matches: ${insights.matches.slice(0, 3).map((m) => `${m.title} by ${m.mentor_name} (${m.cost_credits} cr)`).join('; ') || 'None'}`,
    `Upcoming sessions: ${insights.reminders.map((r) => `${r.topic} (${r.status})`).join('; ') || 'None'}`,
    `Open help requests: ${insights.unansweredRequests.slice(0, 2).map((u) => u.title).join('; ') || 'None'}`
  ].join('\n');

  const external = await callExternalAssistant(
    `You are SkillSwap Bot, a concise peer-learning workflow assistant.\nContext:\n${contextLines}\n\nStudent Question: ${q}\nGive practical, specific next steps in 2-4 sentences.`
  );

  let reply = external?.text;
  let provider = external ? 'external_api' : 'local_engine';

  if (!reply) {
    if (qLower.includes('mentor') || qLower.includes('learn') || qLower.includes('match')) {
      const top = insights.matches[0];
      reply = top
        ? `Best match for your goals is "${top.title}" with ${top.mentor_name} (${top.mentor_branch}, ${top.mentor_year}) for ${top.cost_credits} credits — ${top.matchReasons.join(', ')}. Open the Skill Marketplace tab to book with instant escrow protection.`
        : `I didn't find an exact match yet—try adding more skills to "Skills Wanted" in your Profile or posting a bounty in your Branch Community.`;
    } else if (qLower.includes('credit') || qLower.includes('earn') || qLower.includes('low')) {
      const req = insights.unansweredRequests[0];
      reply = `You currently have ${user.credits} available credits (${user.held_credits} held in escrow). Fastest ways to earn: upload a helpful guide to the Student Library (+10 cr), offer a 45-min mentoring listing, or answer "${req ? req.title : 'an open peer help request'}" in Communities.`;
    } else if (qLower.includes('session') || qLower.includes('remind') || qLower.includes('schedule')) {
      const rem = insights.reminders[0];
      reply = rem
        ? `You have ${insights.reminders.length} active session(s). Next up: "${rem.topic}" as ${rem.role} with ${rem.counterpart} (${rem.scheduledFor}, status: ${rem.status}).`
        : `You have no pending or confirmed sessions scheduled right now. Browse the Skill Marketplace to book a peer mentor!`;
    } else {
      reply = `Here is your live workspace snapshot: ${insights.matches.length} mentor match(es) ready, ${insights.reminders.length} upcoming session reminder(s), and ${insights.unansweredRequests.length} unanswered peer request(s) you could help with. Ask me to "match a mentor", "check credits", or "summarize sessions".`;
    }
  }

  logBotAction(db, {
    userId: user.id,
    actionType: 'assistant_query',
    summary: `Q: "${q.slice(0, 60)}" -> ${provider}`,
    provider
  });

  return {
    reply,
    provider,
    insights
  };
}

module.exports = {
  getEnabledRules,
  getWorkflowAlerts,
  analyzeLibrarySubmission,
  askWorkflowBot,
  logBotAction
};
