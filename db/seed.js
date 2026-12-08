const { getDb } = require('./database');
const { hashPassword } = require('../services/auth');

function seedDatabase(db, { forceReset = false } = {}) {
  const existingUsers = db.prepare('SELECT COUNT(*) AS count FROM users').get().count;
  if (existingUsers > 0 && !forceReset) {
    return { seeded: false };
  }

  if (forceReset) {
    db.exec(`
      DELETE FROM bot_logs;
      DELETE FROM bot_rules;
      DELETE FROM credit_transactions;
      DELETE FROM library_upvotes;
      DELETE FROM library_unlocks;
      DELETE FROM library_items;
      DELETE FROM sessions;
      DELETE FROM skill_listings;
      DELETE FROM post_replies;
      DELETE FROM community_posts;
      DELETE FROM communities;
      DELETE FROM users;
    `);
  }

  const demoPasswordHash = hashPassword('password123');

  const users = [
    {
      name: 'Aarav Mehta',
      email: 'aarav.cse@campus.edu',
      academic_year: 'Year 3',
      branch: 'CSE',
      bio: 'Systems & React nerd. Love breaking down DSA graphs and SQL query tuning.',
      credits: 45,
      held_credits: 15,
      total_earned: 80,
      total_spent: 20,
      skills_offered: ['React', 'DSA', 'SQL & Databases', 'Node.js'],
      skills_wanted: ['Figma & UI/UX', 'Financial Modeling', 'Verilog & VLSI'],
      avatar_color: '#4F46E5',
      rating: 4.9,
      sessions_taught: 6
    },
    {
      name: 'Maya Krishnan',
      email: 'maya.design@campus.edu',
      academic_year: 'Year 4+',
      branch: 'Design',
      bio: 'Product design senior helping engineers craft clean interfaces and pitch decks.',
      credits: 65,
      held_credits: 0,
      total_earned: 95,
      total_spent: 30,
      skills_offered: ['Figma & UI/UX', 'Design Systems', 'Motion Prototyping'],
      skills_wanted: ['React', 'Python', 'Three.js'],
      avatar_color: '#EC4899',
      rating: 5.0,
      sessions_taught: 9
    },
    {
      name: 'Rohan Nair',
      email: 'rohan.ece@campus.edu',
      academic_year: 'Year 3',
      branch: 'ECE',
      bio: 'Embedded systems & FPGA tinkerer. Happy to debug STM32/Verilog labs.',
      credits: 12,
      held_credits: 0,
      total_earned: 42,
      total_spent: 30,
      skills_offered: ['Verilog & VLSI', 'Embedded C', 'Signal Processing'],
      skills_wanted: ['Machine Learning', 'Python', 'React'],
      avatar_color: '#0EA5E9',
      rating: 4.8,
      sessions_taught: 4
    },
    {
      name: 'Ishaan Verma',
      email: 'ishaan.mech@campus.edu',
      academic_year: 'Year 2',
      branch: 'Mechanical',
      bio: 'Formula Student CAD lead. Teaching SolidWorks assemblies & basic FEA.',
      credits: 35,
      held_credits: 0,
      total_earned: 50,
      total_spent: 15,
      skills_offered: ['SolidWorks & CAD', 'Thermodynamics', 'ANSYS Basics'],
      skills_wanted: ['Python', 'Arduino', 'Financial Modeling'],
      avatar_color: '#F59E0B',
      rating: 4.7,
      sessions_taught: 3
    },
    {
      name: 'Zoya Khan',
      email: 'zoya.comm@campus.edu',
      academic_year: 'Year 4+',
      branch: 'Commerce',
      bio: 'Finance & strategy mentor. DCF valuation, Excel modeling, and case interviews.',
      credits: 55,
      held_credits: 0,
      total_earned: 75,
      total_spent: 20,
      skills_offered: ['Financial Modeling', 'Excel & PowerBI', 'Case Prep'],
      skills_wanted: ['SQL & Databases', 'Python', 'Figma & UI/UX'],
      avatar_color: '#10B981',
      rating: 4.9,
      sessions_taught: 5
    },
    {
      name: 'Diya Patel',
      email: 'diya.y1@campus.edu',
      academic_year: 'Year 1',
      branch: 'CSE',
      bio: 'First-year student exploring full-stack dev, Git workflows, and calc prep.',
      credits: 25,
      held_credits: 0,
      total_earned: 30,
      total_spent: 5,
      skills_offered: ['Python Basics', 'Linear Algebra', 'LaTeX'],
      skills_wanted: ['DSA', 'React', 'Figma & UI/UX'],
      avatar_color: '#8B5CF6',
      rating: 4.8,
      sessions_taught: 1
    }
  ];

  const insertUser = db.prepare(`
    INSERT INTO users (name, email, password_hash, academic_year, branch, bio, credits, held_credits, total_earned, total_spent, skills_offered, skills_wanted, avatar_color, rating, sessions_taught)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const userIds = [];
  for (const u of users) {
    const info = insertUser.run(
      u.name, u.email, demoPasswordHash, u.academic_year, u.branch, u.bio,
      u.credits, u.held_credits, u.total_earned, u.total_spent,
      JSON.stringify(u.skills_offered), JSON.stringify(u.skills_wanted),
      u.avatar_color, u.rating, u.sessions_taught
    );
    userIds.push(Number(info.lastInsertRowid));
  }
  const [aaravId, mayaId, rohanId, ishaanId, zoyaId, diyaId] = userIds;

  // Communities
  const communities = [
    { slug: 'cse-year-3', name: 'CSE — Year 3 Core', scope: 'branch_year', branch: 'CSE', academic_year: 'Year 3', description: 'OS, DBMS, Networks, and internship interview prep for 3rd-year CSE peers.', member_count: 142 },
    { slug: 'cse-year-1', name: 'CSE — Year 1 Launchpad', scope: 'branch_year', branch: 'CSE', academic_year: 'Year 1', description: 'Intro to programming, Git, discrete math, and finding upper-year mentors.', member_count: 198 },
    { slug: 'ece-year-3', name: 'ECE — Year 3 VLSI & Signals', scope: 'branch_year', branch: 'ECE', academic_year: 'Year 3', description: 'Verilog RTL debugging, DSP labs, and embedded microcontroller projects.', member_count: 86 },
    { slug: 'mech-year-2', name: 'Mechanical — Year 2 Design & Thermo', scope: 'branch_year', branch: 'Mechanical', academic_year: 'Year 2', description: 'SolidWorks assemblies, fluid mechanics, and workshop fabrication help.', member_count: 94 },
    { slug: 'design-studio', name: 'Design Department Hub', scope: 'branch', branch: 'Design', academic_year: 'All', description: 'Portfolio critiques, Figma components, typography, and UX research.', member_count: 77 },
    { slug: 'commerce-finance', name: 'Commerce & FinTech Circle', scope: 'branch', branch: 'Commerce', academic_year: 'All', description: 'Financial modeling, accounting sprints, SQL for analysts, and case prep.', member_count: 112 },
    { slug: 'hub-ai-fullstack', name: 'Cross-Branch: AI & Full-Stack Hub', scope: 'skill_hub', branch: 'All', academic_year: 'All', description: 'Open campus hub connecting students across branches building apps and ML tools.', member_count: 265 },
    { slug: 'hub-hardware-cad', name: 'Cross-Branch: Hardware, CAD & IoT', scope: 'skill_hub', branch: 'All', academic_year: 'All', description: 'Robotics, PCB prototyping, SolidWorks, and Arduino/STM32 integration.', member_count: 134 }
  ];

  const insertComm = db.prepare(`
    INSERT INTO communities (slug, name, scope, branch, academic_year, description, member_count)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `);
  const commIds = [];
  for (const c of communities) {
    const info = insertComm.run(c.slug, c.name, c.scope, c.branch, c.academic_year, c.description, c.member_count);
    commIds.push(Number(info.lastInsertRowid));
  }
  const [cCse3, cCse1, cEce3, cMech2, cDesign, cComm, cHubAi, cHubHw] = commIds;

  // Community Posts
  const posts = [
    {
      community_id: cCse3, author_id: diyaId, post_type: 'help_request',
      title: 'Need 30-min help understanding Dynamic Programming memoization vs tabulation',
      body: 'Keep getting TLE on grid path problems. Looking for someone in Year 2–4 CSE to walk through state transitions with 2 examples.',
      tags: ['DSA', 'Dynamic Programming'], bounty_credits: 10, status: 'open', upvotes: 6
    },
    {
      community_id: cHubAi, author_id: rohanId, post_type: 'help_request',
      title: 'How to connect React frontend to a lightweight Python ML inference API?',
      body: 'Building an ECG signal classifier for our ECE mini-project and need quick guidance on CORS + clean React state updates.',
      tags: ['React', 'Python', 'Machine Learning'], bounty_credits: 12, status: 'open', upvotes: 8
    },
    {
      community_id: cDesign, author_id: mayaId, post_type: 'session_offer',
      title: 'Hosting live Figma Auto-Layout & Component Token teardown tonight',
      body: 'Drop your student project link below or book a 1-on-1 slot. Great for CSE/ECE devs prepping hackathon demos.',
      tags: ['Figma & UI/UX', 'Design Systems'], bounty_credits: 0, status: 'open', upvotes: 14
    },
    {
      community_id: cComm, author_id: zoyaId, post_type: 'resource_share',
      title: 'Uploaded 3-Statement DCF Excel Template + Ratios Cheat Sheet',
      body: 'Check the Student Library under Commerce! Includes step-by-step formulas and common case interview traps.',
      tags: ['Financial Modeling', 'Excel'], bounty_credits: 0, status: 'open', upvotes: 11
    },
    {
      community_id: cEce3, author_id: rohanId, post_type: 'discussion',
      title: 'Best testbench patterns in Verilog for synchronous FIFO verification?',
      body: 'Sharing what worked for our lab 4 submission—happy to compare edge-case assertions.',
      tags: ['Verilog & VLSI', 'RTL'], bounty_credits: 0, status: 'open', upvotes: 5
    },
    {
      community_id: cMech2, author_id: ishaanId, post_type: 'help_request',
      title: 'Looking for someone to review Python script parsing ANSYS stress CSV exports',
      body: 'Need help plotting von Mises stress curves cleanly in Matplotlib before Friday lab checkoff.',
      tags: ['Python', 'SolidWorks & CAD'], bounty_credits: 10, status: 'open', upvotes: 4
    }
  ];

  const insertPost = db.prepare(`
    INSERT INTO community_posts (community_id, author_id, post_type, title, body, tags, bounty_credits, status, upvotes)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const postIds = [];
  for (const p of posts) {
    const info = insertPost.run(
      p.community_id, p.author_id, p.post_type, p.title, p.body,
      JSON.stringify(p.tags), p.bounty_credits, p.status, p.upvotes
    );
    postIds.push(Number(info.lastInsertRowid));
  }

  // Replies on a couple posts (leaving the help requests from Diya, Rohan, Ishaan unanswered for Bot radar!)
  db.prepare(`INSERT INTO post_replies (post_id, author_id, body) VALUES (?, ?, ?)`)
    .run(postIds[2], aaravId, 'Count me in! Just booked your Figma review slot for our hackathon dashboard.');
  db.prepare(`INSERT INTO post_replies (post_id, author_id, body) VALUES (?, ?, ?)`)
    .run(postIds[3], ishaanId, 'Downloaded and upvoted—super clean layout on the sensitivity table.');

  // Skill Listings
  const listings = [
    {
      mentor_id: aaravId, title: 'DSA Graph & DP Problem-Solving Sprint',
      skill_tag: 'DSA', branch: 'CSE', academic_year: 'Year 3',
      description: 'Live walkthrough of BFS/DFS, shortest paths, and 1D/2D dynamic programming patterns with interview tips.',
      duration_mins: 45, cost_credits: 15, format: '1-on-1 Live', availability: 'Mon/Wed 7–10 PM'
    },
    {
      mentor_id: mayaId, title: 'Figma UI Polish & Design Systems Clinic',
      skill_tag: 'Figma & UI/UX', branch: 'Design', academic_year: 'Year 4+',
      description: 'Transform rough wireframes into crisp, accessible components using Auto-Layout and color tokens.',
      duration_mins: 45, cost_credits: 15, format: 'Code/Portfolio Review', availability: 'Tue/Thu 6–9 PM'
    },
    {
      mentor_id: rohanId, title: 'Verilog RTL & FPGA Testbench Bootcamp',
      skill_tag: 'Verilog & VLSI', branch: 'ECE', academic_year: 'Year 3',
      description: 'Debug synthesizable Verilog, finite state machines, and timing simulations for ECE coursework.',
      duration_mins: 45, cost_credits: 15, format: '1-on-1 Live', availability: 'Weekends 3–8 PM'
    },
    {
      mentor_id: ishaanId, title: 'SolidWorks Assemblies & Motion Study Prep',
      skill_tag: 'SolidWorks & CAD', branch: 'Mechanical', academic_year: 'Year 2',
      description: 'Parametric mates, interference detection, and exporting clean engineering drawings.',
      duration_mins: 40, cost_credits: 12, format: '1-on-1 Live', availability: 'Tue/Fri 5–8 PM'
    },
    {
      mentor_id: zoyaId, title: '3-Statement Financial Modeling & DCF Workshop',
      skill_tag: 'Financial Modeling', branch: 'Commerce', academic_year: 'Year 4+',
      description: 'Build an integrated financial model from scratch and prep for finance/consulting case rounds.',
      duration_mins: 50, cost_credits: 18, format: '1-on-1 Live', availability: 'Wed/Sat 6–9 PM'
    },
    {
      mentor_id: aaravId, title: 'React Hooks + REST API Architecture Review',
      skill_tag: 'React', branch: 'CSE', academic_year: 'Year 3',
      description: 'Hands-on code review covering state management, custom hooks, and clean frontend-backend integration.',
      duration_mins: 40, cost_credits: 15, format: 'Code/Portfolio Review', availability: 'Daily 8–10 PM'
    }
  ];

  const insertListing = db.prepare(`
    INSERT INTO skill_listings (mentor_id, title, skill_tag, branch, academic_year, description, duration_mins, cost_credits, format, availability)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const listingIds = [];
  for (const l of listings) {
    const info = insertListing.run(
      l.mentor_id, l.title, l.skill_tag, l.branch, l.academic_year,
      l.description, l.duration_mins, l.cost_credits, l.format, l.availability
    );
    listingIds.push(Number(info.lastInsertRowid));
  }

  // Sessions (1 confirmed escrow for Aarav->Maya, 1 pending for Maya->Aarav, 1 completed)
  db.prepare(`
    INSERT INTO sessions (listing_id, mentor_id, learner_id, topic, scheduled_for, duration_mins, credits_escrowed, status, notes)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(listingIds[1], mayaId, aaravId, 'Figma UI Polish & Design Systems Clinic', '2026-12-09 18:30', 45, 15, 'confirmed', 'Reviewing SkillSwap pitch deck & UI spacing.');

  db.prepare(`
    INSERT INTO sessions (listing_id, mentor_id, learner_id, topic, scheduled_for, duration_mins, credits_escrowed, status, notes)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(listingIds[5], aaravId, mayaId, 'React Hooks + REST API Architecture Review', '2026-12-10 20:00', 40, 15, 'pending', 'Need help wiring fetch hooks for my portfolio site.');

  db.prepare(`
    INSERT INTO sessions (listing_id, mentor_id, learner_id, topic, scheduled_for, duration_mins, credits_escrowed, status, notes)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(listingIds[0], aaravId, diyaId, 'DSA Graph & DP Problem-Solving Sprint', '2026-12-05 19:00', 45, 15, 'completed', 'Covered BFS vs Dijkstra cleanly.');

  // Student Library Items
  const libraryItems = [
    {
      uploader_id: aaravId,
      title: 'SQL Joins, Indexing & Query Execution Cheat Sheet',
      resource_type: 'Cheat Sheet',
      subject: 'Database Management Systems',
      branch: 'CSE',
      academic_year: 'Year 3',
      skill_tag: 'SQL & Databases',
      summary: 'Visual 2-page summary of B-Tree indexes, EXPLAIN ANALYZE plans, window functions, and normalization forms.',
      content_or_url: '# SQL & Indexing Quick Reference\n\n- **Covering Index**: Include filter + select columns to enable Index-Only Scans.\n- **Window Functions**: `ROW_NUMBER() OVER (PARTITION BY branch ORDER BY credits DESC)`.\n- **3NF Check**: Every non-key attribute depends on the key, the whole key, and nothing but the key.',
      tags: ['CSE', 'Year 3', 'SQL & Databases', 'DBMS'],
      unlock_cost: 0,
      downloads: 48,
      upvotes: 19
    },
    {
      uploader_id: mayaId,
      title: 'Design System Token Starter Kit & Accessibility Checklist',
      resource_type: 'Project Template',
      subject: 'UI/UX Engineering',
      branch: 'Design',
      academic_year: 'Year 4+',
      skill_tag: 'Figma & UI/UX',
      summary: 'WCAG AA contrast pairs, 4px/8px spacing scales, and reusable button/card specs ready for Figma or CSS.',
      content_or_url: 'https://www.figma.com/community',
      tags: ['Design', 'Year 4+', 'Figma & UI/UX', 'Tokens'],
      unlock_cost: 8,
      downloads: 34,
      upvotes: 15
    },
    {
      uploader_id: rohanId,
      title: 'Verilog FSM & Testbench Patterns (Midterm Past Paper Pack)',
      resource_type: 'Past Paper',
      subject: 'Digital VLSI Design',
      branch: 'ECE',
      academic_year: 'Year 3',
      skill_tag: 'Verilog & VLSI',
      summary: 'Solved Moore/Mealy state machine problems with non-blocking assignment rules and simulation wave notes.',
      content_or_url: '# Verilog FSM Checklist\n1. Use `always_ff @(posedge clk)` for sequential state registers.\n2. Use `always_comb` with default assignments to prevent inferred latches.\n3. Separate next-state logic from output decoding for clean debugging.',
      tags: ['ECE', 'Year 3', 'Verilog & VLSI', 'Past Paper'],
      unlock_cost: 0,
      downloads: 29,
      upvotes: 12
    },
    {
      uploader_id: ishaanId,
      title: 'Thermodynamics & Cycles Formula Sheet + Steam Table Guide',
      resource_type: 'Notes',
      subject: 'Engineering Thermodynamics',
      branch: 'Mechanical',
      academic_year: 'Year 2',
      skill_tag: 'Thermodynamics',
      summary: 'Carnot, Rankine, and Brayton cycle equations with unit conversion traps highlighted for Year 2 exams.',
      content_or_url: '# Thermo Quick Notes\n- First Law (Closed): Q - W = ΔU\n- Steady Flow Energy Equation: h1 + V1²/2 + gz1 + q = h2 + V2²/2 + gz2 + w\n- Always verify kJ vs J before plugging R = 0.287 kJ/(kg·K).',
      tags: ['Mechanical', 'Year 2', 'Thermodynamics', 'Notes'],
      unlock_cost: 0,
      downloads: 41,
      upvotes: 14
    },
    {
      uploader_id: zoyaId,
      title: '3-Statement DCF & Valuation Case Study Guide (Premium)',
      resource_type: 'Notes',
      subject: 'Corporate Finance',
      branch: 'Commerce',
      academic_year: 'Year 4+',
      skill_tag: 'Financial Modeling',
      summary: 'Complete walkthrough linking Income Statement, Balance Sheet, Cash Flow, WACC, and terminal multiple sensitivity.',
      content_or_url: '# 3-Statement Modeling Flow\n1. Project Revenue & COGS -> EBITDA.\n2. Build PP&E + Depreciation schedule.\n3. Compute Free Cash Flow to Firm (FCFF) = EBIT*(1-t) + D&A - CapEx - ΔNWC.\n4. Discount by WACC and cross-check with EV/EBITDA multiples.',
      tags: ['Commerce', 'Year 4+', 'Financial Modeling', 'DCF'],
      unlock_cost: 10,
      downloads: 27,
      upvotes: 16
    }
  ];

  const insertLib = db.prepare(`
    INSERT INTO library_items (uploader_id, title, resource_type, subject, branch, academic_year, skill_tag, summary, content_or_url, tags, unlock_cost, downloads, upvotes)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  for (const item of libraryItems) {
    insertLib.run(
      item.uploader_id, item.title, item.resource_type, item.subject,
      item.branch, item.academic_year, item.skill_tag, item.summary,
      item.content_or_url, JSON.stringify(item.tags), item.unlock_cost,
      item.downloads, item.upvotes
    );
  }

  // Credit Transactions Ledger
  const txs = [
    { user_id: aaravId, tx_type: 'EARN', amount: 30, balance_after: 30, category: 'Welcome Grant', description: 'Starter student credit allocation' },
    { user_id: aaravId, tx_type: 'EARN', amount: 15, balance_after: 45, category: 'Session Taught', description: 'Mentored Diya Patel on DSA Graph & DP' },
    { user_id: aaravId, tx_type: 'EARN', amount: 15, balance_after: 60, category: 'Library Rewards', description: 'Resource upvotes & upload bonus for SQL Cheat Sheet' },
    { user_id: aaravId, tx_type: 'HOLD', amount: -15, balance_after: 45, category: 'Session Escrow', description: 'Booked Figma UI Polish with Maya Krishnan' },

    { user_id: mayaId, tx_type: 'EARN', amount: 30, balance_after: 30, category: 'Welcome Grant', description: 'Starter student credit allocation' },
    { user_id: mayaId, tx_type: 'EARN', amount: 35, balance_after: 65, category: 'Session Taught', description: 'Completed 2 UI/UX portfolio clinics' },

    { user_id: rohanId, tx_type: 'EARN', amount: 30, balance_after: 30, category: 'Welcome Grant', description: 'Starter student credit allocation' },
    { user_id: rohanId, tx_type: 'SPEND', amount: -18, balance_after: 12, category: 'Session Completed', description: 'Attended ML & Signal Processing review' },

    { user_id: ishaanId, tx_type: 'EARN', amount: 35, balance_after: 35, category: 'Session Taught', description: 'SolidWorks CAD assembly clinic' },
    { user_id: zoyaId, tx_type: 'EARN', amount: 55, balance_after: 55, category: 'Library & Mentoring', description: 'DCF guide unlocks & finance case sessions' },
    { user_id: diyaId, tx_type: 'EARN', amount: 30, balance_after: 30, category: 'Welcome Grant', description: 'Starter student credit allocation' },
    { user_id: diyaId, tx_type: 'SPEND', amount: -5, balance_after: 25, category: 'Community Bounty', description: 'Posted study question bounty' }
  ];

  const insertTx = db.prepare(`
    INSERT INTO credit_transactions (user_id, tx_type, amount, balance_after, category, description)
    VALUES (?, ?, ?, ?, ?, ?)
  `);
  for (const t of txs) {
    insertTx.run(t.user_id, t.tx_type, t.amount, t.balance_after, t.category, t.description);
  }

  // Bot Workflow Rules
  const rules = [
    {
      rule_key: 'auto_mentor_match',
      name: 'Auto-Match Learners & Mentors',
      description: 'Scores active peer listings against your Skills Wanted and branch/year context.',
      is_enabled: 1,
      config_json: JSON.stringify({ minScore: 40 })
    },
    {
      rule_key: 'auto_tag_library',
      name: 'Auto-Tag & Summarize Library Uploads',
      description: 'Extracts branch, skill tags, and a concise revision summary when submitting notes.',
      is_enabled: 1,
      config_json: JSON.stringify({ useExternalApiWhenAvailable: true })
    },
    {
      rule_key: 'session_reminders',
      name: 'Upcoming Session Reminders',
      description: 'Flags pending mentor approvals and upcoming booked sessions with escrow status.',
      is_enabled: 1,
      config_json: JSON.stringify({ lookaheadHours: 48 })
    },
    {
      rule_key: 'low_credit_guard',
      name: 'Low-Credit Balance Guard',
      description: 'Warns when credits drop to or below 15 cr and suggests ways to earn via teaching or notes.',
      is_enabled: 1,
      config_json: JSON.stringify({ threshold: 15 })
    },
    {
      rule_key: 'unanswered_request_radar',
      name: 'Unanswered Help Request Radar',
      description: 'Surfaces open community help requests matching your offered skills so you can earn bounties.',
      is_enabled: 1,
      config_json: JSON.stringify({ prioritizeBounties: true })
    }
  ];

  const insertRule = db.prepare(`
    INSERT INTO bot_rules (rule_key, name, description, is_enabled, config_json)
    VALUES (?, ?, ?, ?, ?)
  `);
  for (const r of rules) {
    insertRule.run(r.rule_key, r.name, r.description, r.is_enabled, r.config_json);
  }

  db.prepare(`INSERT INTO bot_logs (user_id, action_type, summary, provider) VALUES (?, ?, ?, ?)`)
    .run(aaravId, 'seed_init', 'Initialized SkillSwap peer workflow rules and campus graph.', 'local_engine');

  return { seeded: true, userCount: userIds.length };
}

if (require.main === module) {
  const reset = process.argv.includes('--reset');
  const db = getDb();
  const result = seedDatabase(db, { forceReset: reset });
  console.log('SkillSwap seed result:', result);
}

module.exports = { seedDatabase };
