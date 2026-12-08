(() => {
  'use strict';

  const TOKEN_KEY = 'skillswap_jwt_token';
  const $ = (id) => document.getElementById(id);

  const state = {
    token: localStorage.getItem(TOKEN_KEY) || '',
    user: null,
    activeView: 'dashboard',
    communities: [],
    selectedCommunityId: 'All',
    posts: [],
    listings: [],
    sessions: [],
    libraryItems: [],
    ledger: { summary: {}, transactions: [] },
    botInsights: { alerts: [], matches: [], reminders: [], unansweredRequests: [], rules: [] },
    peers: []
  };

  function escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function showToast(msg, isError = false) {
    const el = document.createElement('div');
    el.className = `toast${isError ? ' error' : ''}`;
    el.textContent = msg;
    $('toast-container').appendChild(el);
    setTimeout(() => el.remove(), 3200);
  }

  async function api(path, options = {}) {
    const headers = { 'Content-Type': 'application/json', ...(options.headers || {}) };
    if (state.token) {
      headers.Authorization = `Bearer ${state.token}`;
    }
    const res = await fetch(path, { ...options, headers });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data.error || `Request failed (${res.status})`);
    }
    return data;
  }

  function openModal(id) {
    $(id).classList.remove('hidden');
  }

  function closeModal(id) {
    $(id).classList.add('hidden');
  }

  // =========================================================
  // AUTH & BOOTSTRAP
  // =========================================================
  async function loadDemoAccounts() {
    try {
      const { accounts } = await api('/api/auth/demo-accounts');
      const grid = $('demo-accounts-grid');
      grid.innerHTML = '';
      for (const acc of accounts) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'demo-user-btn';
        btn.innerHTML = `
          <div class="avatar-circle" style="background:${escapeHtml(acc.avatar_color)}; width:30px; height:30px; font-size:0.78rem;">
            ${escapeHtml(acc.name[0])}
          </div>
          <div>
            <strong>${escapeHtml(acc.name)}</strong>
            <span>${escapeHtml(acc.branch)} • ${escapeHtml(acc.academic_year)} • ${acc.credits} cr</span>
          </div>
        `;
        btn.addEventListener('click', () => loginWithCredentials(acc.email, 'password123'));
        grid.appendChild(btn);
      }
    } catch {
      // ignore if offline
    }
  }

  async function loginWithCredentials(email, password) {
    try {
      const data = await api('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email, password })
      });
      state.token = data.token;
      localStorage.setItem(TOKEN_KEY, data.token);
      state.user = data.user;
      enterWorkspace();
      showToast(`Welcome back, ${data.user.name}!`);
    } catch (err) {
      showToast(err.message, true);
    }
  }

  async function refreshUserAndInsights() {
    const [{ user }, botData] = await Promise.all([
      api('/api/auth/me'),
      api('/api/bot/insights')
    ]);
    state.user = user;
    state.botInsights = botData;
    renderHeaderAndSidebar();
    renderBotPanel();
  }

  async function enterWorkspace() {
    $('auth-view').classList.add('hidden');
    $('app-shell').classList.remove('hidden');
    await refreshAllData();
    switchView(state.activeView);
  }

  function logout() {
    state.token = '';
    state.user = null;
    localStorage.removeItem(TOKEN_KEY);
    $('app-shell').classList.add('hidden');
    $('auth-view').classList.remove('hidden');
    loadDemoAccounts();
  }

  async function refreshAllData() {
    const [meRes, commRes, postsRes, listRes, sessRes, libRes, ledgerRes, botRes, peersRes] = await Promise.all([
      api('/api/auth/me'),
      api('/api/communities'),
      api('/api/communities/posts'),
      api('/api/marketplace/listings'),
      api('/api/sessions'),
      api('/api/library'),
      api('/api/credits/ledger'),
      api('/api/bot/insights'),
      api('/api/users/peers')
    ]);

    state.user = meRes.user;
    state.communities = commRes.communities;
    state.posts = postsRes.posts;
    state.listings = listRes.listings;
    state.sessions = sessRes.sessions;
    state.libraryItems = libRes.items;
    state.ledger = ledgerRes;
    state.botInsights = botRes;
    state.peers = peersRes.peers;

    renderHeaderAndSidebar();
    renderDashboard();
    renderCommunities();
    renderMarketplace();
    renderLibrary();
    renderLedger();
    renderRankings();
    renderProfile();
    renderBotPanel();
  }

  // =========================================================
  // RENDERERS
  // =========================================================
  function renderHeaderAndSidebar() {
    const u = state.user;
    if (!u) return;
    $('sidebar-avatar').textContent = u.name[0].toUpperCase();
    $('sidebar-avatar').style.background = u.avatar_color || '#4F46E5';
    $('sidebar-user-name').textContent = u.name;
    $('sidebar-user-dept').textContent = `${u.branch} • ${u.academic_year}`;
    $('sidebar-credits').textContent = `${u.credits} cr`;
    $('sidebar-rank-tier').textContent = `${u.tierIcon || '✦'} ${u.tier || 'Campus Spark'}`;
    $('sidebar-rank-pos').textContent = `#${u.global_rank || 1}`;
    $('topbar-credits').textContent = u.credits;
    $('topbar-held').textContent = `(${u.held_credits} held)`;
    $('topbar-rank-icon').textContent = u.tierIcon || '✦';
    $('topbar-rank-label').textContent = `#${u.global_rank || 1} • ${u.tier || 'Campus Spark'}`;
  }

  function switchView(viewName) {
    state.activeView = viewName;
    const titles = {
      dashboard: 'Dashboard',
      communities: 'Year & Branch Communities',
      marketplace: 'Skill Marketplace & Sessions',
      library: 'Student Library',
      ledger: 'Credit Economy Ledger',
      rankings: 'Campus Leaderboard & Ranks',
      profile: 'Profile & Campus Peers'
    };
    $('topbar-title').textContent = titles[viewName] || 'SkillSwap';

    document.querySelectorAll('.nav-item').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.view === viewName);
    });
    document.querySelectorAll('.app-view').forEach((sec) => {
      sec.classList.toggle('hidden', sec.id !== `view-${viewName}`);
    });
    $('sidebar').classList.remove('mobile-open');
  }

  function renderDashboard() {
    const u = state.user;
    $('dash-credits').textContent = `${u.credits} cr`;
    $('dash-held').textContent = `${u.held_credits} cr`;
    $('dash-earned').textContent = `+${u.total_earned} cr`;
    $('dash-spent').textContent = `-${u.total_spent} cr`;

    // Matches
    const matchesEl = $('dash-matches-list');
    const matches = state.botInsights.matches || [];
    matchesEl.innerHTML = matches.length
      ? matches.slice(0, 3).map((m) => `
          <div class="list-item-card">
            <div>
              <strong>${escapeHtml(m.title)}</strong>
              <div class="muted small-text">${escapeHtml(m.mentor_name)} (${escapeHtml(m.mentor_branch)}, ${escapeHtml(m.mentor_year)}) • Match ${m.matchScore}%</div>
              <div class="muted small-text">${escapeHtml(m.matchReasons[0] || '')}</div>
            </div>
            <button type="button" class="btn btn-primary btn-xs js-book-listing" data-id="${m.id}">Book (${m.cost_credits} cr)</button>
          </div>
        `).join('')
      : '<p class="muted small-text">Add skills to "Skills Wanted" in Profile to unlock mentor matches.</p>';

    // Sessions
    const sessEl = $('dash-sessions-list');
    const activeSessions = state.sessions.filter((s) => s.status === 'pending' || s.status === 'confirmed');
    sessEl.innerHTML = activeSessions.length
      ? activeSessions.slice(0, 3).map((s) => `
          <div class="list-item-card">
            <div>
              <strong>${escapeHtml(s.topic)}</strong>
              <div class="muted small-text">${escapeHtml(s.scheduled_for)} • ${s.mentor_id === u.id ? `Mentoring ${escapeHtml(s.learner_name)}` : `With ${escapeHtml(s.mentor_name)}`}</div>
            </div>
            <span class="badge">${escapeHtml(s.status.toUpperCase())} • ${s.credits_escrowed} cr</span>
          </div>
        `).join('')
      : '<p class="muted small-text">No active sessions right now. Book one in the Marketplace!</p>';

    // Unanswered Requests
    const reqEl = $('dash-requests-list');
    const reqs = state.botInsights.unansweredRequests || [];
    reqEl.innerHTML = reqs.length
      ? reqs.slice(0, 3).map((r) => `
          <div class="list-item-card">
            <div>
              <strong>${escapeHtml(r.title)}</strong>
              <div class="muted small-text">${escapeHtml(r.communityName)} • by ${escapeHtml(r.authorName)}</div>
            </div>
            ${r.bountyCredits ? `<span class="badge bounty">+${r.bountyCredits} cr</span>` : '<span class="badge">Open</span>'}
          </div>
        `).join('')
      : '<p class="muted small-text">All peer requests have replies!</p>';

    // Recent Transactions
    const txEl = $('dash-tx-list');
    const txs = (state.ledger.transactions || []).slice(0, 4);
    txEl.innerHTML = txs.map((t) => `
      <div class="list-item-card">
        <div>
          <strong>${escapeHtml(t.category)}</strong>
          <div class="muted small-text">${escapeHtml(t.description)}</div>
        </div>
        <span class="mono ${t.amount >= 0 ? 'positive' : 'negative'}">${t.amount >= 0 ? `+${t.amount}` : t.amount} cr</span>
      </div>
    `).join('');
  }

  // =========================================================
  // COMMUNITIES
  // =========================================================
  function renderCommunities() {
    const chList = $('communities-list');
    const postCommSelect = $('post-community-select');

    const allActive = state.selectedCommunityId === 'All';
    let html = `
      <button type="button" class="channel-btn ${allActive ? 'active' : ''}" data-comm-id="All">
        <strong>All Campus Spaces</strong>
        <span>Combined feed across years &amp; branches</span>
      </button>
    `;

    postCommSelect.innerHTML = '';
    for (const c of state.communities) {
      const isSelected = String(state.selectedCommunityId) === String(c.id);
      html += `
        <button type="button" class="channel-btn ${isSelected ? 'active' : ''}" data-comm-id="${c.id}">
          <strong>${escapeHtml(c.name)}</strong>
          <span>${escapeHtml(c.branch)} • ${escapeHtml(c.academic_year)} • ${c.post_count || 0} posts</span>
        </button>
      `;
      const opt = document.createElement('option');
      opt.value = c.id;
      opt.textContent = c.name;
      postCommSelect.appendChild(opt);
    }
    chList.innerHTML = html;

    renderCommunityPosts();
  }

  async function renderCommunityPosts() {
    const postType = $('comm-type-filter').value;
    const search = $('comm-search-input').value.trim();
    const params = new URLSearchParams();
    if (state.selectedCommunityId !== 'All') params.set('communityId', state.selectedCommunityId);
    if (postType !== 'All') params.set('postType', postType);
    if (search) params.set('search', search);

    const { posts } = await api(`/api/communities/posts?${params.toString()}`);
    state.posts = posts;

    const listEl = $('community-posts-list');
    if (!posts.length) {
      listEl.innerHTML = '<div class="panel"><p class="muted">No posts in this space yet. Start a discussion or request peer help!</p></div>';
      return;
    }

    listEl.innerHTML = posts.map((p) => {
      const isOwner = p.author_id === state.user.id;
      const repliesHtml = (p.replies || []).map((r) => `
        <div class="reply-item ${r.is_accepted ? 'accepted' : ''}">
          <div style="display:flex; justify-content:space-between; align-items:center; gap:0.5rem;">
            <strong>${escapeHtml(r.author_name)} <span class="muted small-text">(${escapeHtml(r.author_branch)}, ${escapeHtml(r.author_year)})</span></strong>
            ${r.is_accepted ? '<span class="badge answered">✓ Accepted Solution</span>' : (isOwner && p.status !== 'answered' ? `<button type="button" class="btn btn-ghost btn-xs js-accept-reply" data-post-id="${p.id}" data-reply-id="${r.id}">Accept Answer</button>` : '')}
          </div>
          <div style="margin-top:0.25rem;">${escapeHtml(r.body)}</div>
        </div>
      `).join('');

      return `
        <article class="post-card">
          <div class="post-head">
            <div class="post-author">
              <div class="avatar-circle" style="background:${escapeHtml(p.author_color)}; width:30px; height:30px; font-size:0.78rem;">${escapeHtml(p.author_name[0])}</div>
              <div>
                <strong>${escapeHtml(p.author_name)}</strong>
                <div class="muted small-text">${escapeHtml(p.author_branch)} • ${escapeHtml(p.author_year)} • in ${escapeHtml(p.community_name)}</div>
              </div>
            </div>
            <div style="display:flex; gap:0.35rem; flex-wrap:wrap;">
              <span class="badge type-${escapeHtml(p.post_type)}">${escapeHtml(p.post_type.replace('_', ' ').toUpperCase())}</span>
              ${p.bounty_credits > 0 ? `<span class="badge bounty">+${p.bounty_credits} cr bounty</span>` : ''}
              ${p.status === 'answered' ? '<span class="badge answered">Solved</span>' : ''}
            </div>
          </div>
          <h4 style="margin:0.35rem 0;">${escapeHtml(p.title)}</h4>
          <p class="muted" style="margin:0; font-size:0.9rem;">${escapeHtml(p.body)}</p>
          <div class="tags-row">
            ${(p.tags || []).map((t) => `<span class="tag-chip">#${escapeHtml(t)}</span>`).join('')}
          </div>
          <div class="replies-box">
            ${repliesHtml}
            <form class="reply-form js-reply-form" data-post-id="${p.id}">
              <input type="text" placeholder="Write a helpful reply..." required />
              <button type="submit" class="btn btn-secondary btn-xs">Reply</button>
            </form>
          </div>
        </article>
      `;
    }).join('');
  }

  // =========================================================
  // MARKETPLACE & SESSIONS
  // =========================================================
  async function renderMarketplace() {
    const branch = $('mkt-branch-filter').value;
    const year = $('mkt-year-filter').value;
    const search = $('mkt-search-input').value.trim();

    const params = new URLSearchParams();
    if (branch !== 'All') params.set('branch', branch);
    if (year !== 'All') params.set('year', year);
    if (search) params.set('search', search);

    const { listings } = await api(`/api/marketplace/listings?${params.toString()}`);
    state.listings = listings;

    const grid = $('marketplace-grid');
    grid.innerHTML = listings.length
      ? listings.map((l) => {
          const isSelf = l.mentor_id === state.user.id;
          return `
            <article class="feature-card">
              <div style="display:flex; justify-content:space-between; align-items:center;">
                <span class="badge">${escapeHtml(l.branch)} • ${escapeHtml(l.mentor_year)}</span>
                <span class="mono" style="font-weight:700; color:var(--primary);">${l.cost_credits} cr</span>
              </div>
              <h4>${escapeHtml(l.title)}</h4>
              <p class="muted small-text" style="margin:0;">${escapeHtml(l.description)}</p>
              <div class="tags-row">
                <span class="tag-chip">${escapeHtml(l.skill_tag)}</span>
                <span class="tag-chip">${l.duration_mins} min</span>
                <span class="tag-chip">${escapeHtml(l.format)}</span>
              </div>
              <div class="card-footer">
                <div class="small-text">
                  <strong>${escapeHtml(l.mentor_name)}</strong> ★ ${Number(l.mentor_rating).toFixed(1)}
                  <div class="muted">${escapeHtml(l.availability)}</div>
                </div>
                ${isSelf
                  ? '<span class="badge">Your Offer</span>'
                  : `<button type="button" class="btn btn-primary btn-xs js-book-listing" data-id="${l.id}">Book Session</button>`}
              </div>
            </article>
          `;
        }).join('')
      : '<div class="panel"><p class="muted">No matching skill listings found.</p></div>';

    renderSessionsTable();
  }

  function renderSessionsTable() {
    const el = $('sessions-table-list');
    if (!state.sessions.length) {
      el.innerHTML = '<p class="muted small-text">No sessions booked yet.</p>';
      return;
    }

    el.innerHTML = state.sessions.map((s) => {
      const isMentor = s.mentor_id === state.user.id;
      const roleLabel = isMentor ? `Mentor → ${s.learner_name}` : `Learner ← ${s.mentor_name}`;
      let actions = '';
      if (s.status === 'pending' && isMentor) {
        actions += `<button type="button" class="btn btn-secondary btn-xs js-session-action" data-id="${s.id}" data-status="confirmed">Confirm</button>`;
      }
      if (s.status === 'pending' || s.status === 'confirmed') {
        actions += `<button type="button" class="btn btn-success btn-xs js-session-action" data-id="${s.id}" data-status="completed">Mark Completed</button>`;
        actions += `<button type="button" class="btn btn-danger-outline btn-xs js-session-action" data-id="${s.id}" data-status="cancelled">Cancel</button>`;
      }

      return `
        <div class="list-item-card" style="flex-wrap:wrap;">
          <div>
            <strong>${escapeHtml(s.topic)}</strong>
            <div class="muted small-text">${escapeHtml(roleLabel)} • ${escapeHtml(s.scheduled_for)} (${s.duration_mins}m)</div>
            ${s.notes ? `<div class="muted small-text">Note: ${escapeHtml(s.notes)}</div>` : ''}
          </div>
          <div style="display:flex; align-items:center; gap:0.45rem; flex-wrap:wrap;">
            <span class="badge">${escapeHtml(s.status.toUpperCase())} • ${s.credits_escrowed} cr</span>
            ${actions}
          </div>
        </div>
      `;
    }).join('');
  }

  // =========================================================
  // STUDENT LIBRARY
  // =========================================================
  async function renderLibrary() {
    const branch = $('lib-branch-filter').value;
    const year = $('lib-year-filter').value;
    const type = $('lib-type-filter').value;
    const search = $('lib-search-input').value.trim();

    const params = new URLSearchParams();
    if (branch !== 'All') params.set('branch', branch);
    if (year !== 'All') params.set('year', year);
    if (type !== 'All') params.set('type', type);
    if (search) params.set('search', search);

    const { items } = await api(`/api/library?${params.toString()}`);
    state.libraryItems = items;

    const grid = $('library-grid');
    grid.innerHTML = items.length
      ? items.map((item) => `
          <article class="feature-card">
            <div style="display:flex; justify-content:space-between; align-items:center;">
              <span class="badge">${escapeHtml(item.resource_type)} • ${escapeHtml(item.branch)}</span>
              <span class="mono small-text">${item.unlock_cost > 0 ? (item.isUnlocked ? 'UNLOCKED' : `${item.unlock_cost} cr`) : 'FREE'}</span>
            </div>
            <h4>${escapeHtml(item.title)}</h4>
            <p class="muted small-text" style="margin:0;">${escapeHtml(item.summary)}</p>
            <div class="tags-row">
              ${(item.tags || []).map((t) => `<span class="tag-chip">${escapeHtml(t)}</span>`).join('')}
            </div>
            <div class="card-footer">
              <div class="small-text muted">
                By ${escapeHtml(item.uploader_name)} • ${item.downloads} reads
              </div>
              <div style="display:flex; gap:0.35rem;">
                <button type="button" class="btn btn-ghost btn-xs js-lib-upvote" data-id="${item.id}" ${item.hasUpvoted ? 'disabled' : ''}>
                  ▲ ${item.upvotes}
                </button>
                <button type="button" class="btn ${item.isUnlocked ? 'btn-secondary' : 'btn-primary'} btn-xs js-lib-open" data-id="${item.id}">
                  ${item.isUnlocked ? 'Open' : `Unlock (${item.unlock_cost} cr)`}
                </button>
              </div>
            </div>
          </article>
        `).join('')
      : '<div class="panel"><p class="muted">No library resources match your filter.</p></div>';
  }

  // =========================================================
  // CREDIT LEDGER
  // =========================================================
  function renderLedger() {
    const { summary, transactions } = state.ledger;
    $('ledger-credits').textContent = `${summary.credits ?? state.user.credits} cr`;
    $('ledger-held').textContent = `${summary.held_credits ?? state.user.held_credits} cr`;
    $('ledger-earned').textContent = `+${summary.total_earned ?? state.user.total_earned} cr`;
    $('ledger-spent').textContent = `-${summary.total_spent ?? state.user.total_spent} cr`;

    const filter = $('ledger-type-filter').value;
    const rows = (transactions || []).filter((t) => filter === 'All' || t.tx_type === filter);

    $('ledger-tbody').innerHTML = rows.map((t) => `
      <tr>
        <td><span class="badge">${escapeHtml(t.tx_type)}</span></td>
        <td>${escapeHtml(t.category)}</td>
        <td>${escapeHtml(t.description)}</td>
        <td class="mono ${t.amount >= 0 ? 'positive' : 'negative'}">${t.amount >= 0 ? `+${t.amount}` : t.amount} cr</td>
        <td class="mono">${t.balance_after} cr</td>
        <td class="muted small-text mono">${escapeHtml(t.created_at)}</td>
      </tr>
    `).join('');
  }

  // =========================================================
  // RANKINGS & LEADERBOARD
  // =========================================================
  async function renderRankings() {
    const branch = $('rank-branch-filter').value;
    const year = $('rank-year-filter').value;
    const params = new URLSearchParams();
    if (branch !== 'All') params.set('branch', branch);
    if (year !== 'All') params.set('year', year);

    const data = await api(`/api/rankings?${params.toString()}`);
    const me = data.currentUser || state.user;

    $('my-rank-tier-pill').textContent = `${me.tierIcon || '✦'} ${(me.tier || 'Campus Spark').toUpperCase()}`;
    $('my-rank-heading').textContent = `Global Rank #${me.global_rank || 1} • ${me.branch} #${me.branch_rank || 1}`;
    $('my-rank-subtext').textContent = me.nextTier
      ? `Earn ${me.pointsToNext} more SkillScore XP to reach ${me.nextTier}.`
      : 'Maximum campus tier reached! You are a Grandmaster Tutor.';
    $('my-rank-points').textContent = `${me.rank_points || 0} XP`;
    $('my-rank-next-label').textContent = me.nextTier ? `Progress to ${me.nextTier}` : 'Max Tier Unlocked';
    $('my-rank-pct').textContent = `${me.progressPct ?? 100}%`;
    $('my-rank-progress-fill').style.width = `${me.progressPct ?? 100}%`;

    $('my-rank-badges').innerHTML = (me.badges || []).length
      ? me.badges.map((b) => `<span class="achievement-pill">${b.icon} ${escapeHtml(b.label)}</span>`).join('')
      : '<span class="achievement-pill">✨ Complete a session or upload notes to unlock badges</span>';

    const podiumEl = $('rankings-podium');
    const medals = ['🥇 #1 CAMPUS LEADER', '🥈 #2 RUNNER UP', '🥉 #3 TOP MENTOR'];
    podiumEl.innerHTML = (data.topThree || []).map((s, idx) => `
      <div class="podium-card rank-${idx + 1}">
        <span class="podium-medal">${medals[idx]}</span>
        <div style="display:flex; align-items:center; gap:0.6rem; margin-top:0.2rem;">
          <div class="avatar-circle" style="background:${escapeHtml(s.avatar_color)}">${escapeHtml(s.name[0])}</div>
          <div>
            <strong>${escapeHtml(s.name)}</strong>
            <div class="muted small-text">${escapeHtml(s.branch)} • ${escapeHtml(s.academic_year)}</div>
          </div>
        </div>
        <div style="display:flex; justify-content:space-between; align-items:center; margin-top:0.4rem;">
          <span class="badge">${escapeHtml(s.tierIcon)} ${escapeHtml(s.tier)}</span>
          <strong class="mono" style="color:var(--amber);">${s.rank_points} XP</strong>
        </div>
      </div>
    `).join('');

    $('rankings-tbody').innerHTML = (data.leaderboard || []).map((s) => `
      <tr style="${s.id === state.user.id ? 'background: var(--primary-soft);' : ''}">
        <td class="mono"><strong>#${s.global_rank}</strong></td>
        <td>
          <strong>${escapeHtml(s.name)}</strong>
          <div class="muted small-text">${escapeHtml(s.branch)} • ${escapeHtml(s.academic_year)}</div>
        </td>
        <td><span class="badge">${escapeHtml(s.tierIcon)} ${escapeHtml(s.tier)}</span></td>
        <td class="mono">${s.sessions_taught}</td>
        <td class="mono">${s.upvotes_received}</td>
        <td class="mono"><strong>${s.rank_points} XP</strong></td>
      </tr>
    `).join('');

    const maxBranchPts = Math.max(1, ...(data.branchStandings || []).map((b) => b.totalPoints));
    $('branch-standings-list').innerHTML = (data.branchStandings || []).map((b) => {
      const pct = Math.round((b.totalPoints / maxBranchPts) * 100);
      return `
        <div class="branch-cup-item">
          <div style="display:flex; justify-content:space-between; align-items:center;">
            <strong>#${b.rank} ${escapeHtml(b.branch)}</strong>
            <span class="mono small-text">${b.totalPoints} XP</span>
          </div>
          <div class="branch-bar-track">
            <div class="branch-bar-fill" style="width:${pct}%"></div>
          </div>
          <div class="muted small-text">Top: ${escapeHtml(b.topStudent)} • ${b.sessionsTaught} sessions taught</div>
        </div>
      `;
    }).join('');
  }

  // =========================================================
  // PROFILE & PEERS
  // =========================================================
  function renderProfile() {
    const u = state.user;
    $('prof-name').value = u.name;
    $('prof-year').value = u.academic_year;
    $('prof-branch').value = u.branch;
    $('prof-bio').value = u.bio || '';
    $('prof-offered').value = (u.skills_offered || []).join(', ');
    $('prof-wanted').value = (u.skills_wanted || []).join(', ');

    const branchFilter = $('peers-branch-filter').value;
    const peers = state.peers.filter((p) => branchFilter === 'All' || p.branch === branchFilter);

    $('peers-list').innerHTML = peers.map((p) => `
      <div class="list-item-card" style="align-items:flex-start;">
        <div>
          <strong>${escapeHtml(p.name)}</strong> <span class="muted small-text">(${escapeHtml(p.branch)}, ${escapeHtml(p.academic_year)})</span>
          <div class="muted small-text">${escapeHtml(p.bio || '')}</div>
          <div class="tags-row">
            ${(p.skills_offered || []).map((s) => `<span class="tag-chip">Teaches: ${escapeHtml(s)}</span>`).join('')}
          </div>
        </div>
        <span class="badge">★ ${Number(p.rating).toFixed(1)} • ${p.sessions_taught} taught</span>
      </div>
    `).join('');
  }

  // =========================================================
  // WORKFLOW BOT PANEL
  // =========================================================
  function renderBotPanel() {
    const b = state.botInsights;
    $('bot-api-status').textContent = b.externalApiConfigured ? 'API + RULES' : 'LOCAL RULES';
    $('bot-alert-count').textContent = (b.alerts || []).length;

    const alertsEl = $('bot-alerts-list');
    alertsEl.innerHTML = (b.alerts || []).length
      ? b.alerts.map((a) => `
          <div class="bot-alert-card ${escapeHtml(a.severity)}">
            <strong>${escapeHtml(a.title)}</strong>
            <div style="margin-top:0.2rem;">${escapeHtml(a.message)}</div>
          </div>
        `).join('')
      : '<div class="bot-alert-card">Everything looks healthy! No urgent credit or session alerts.</div>';

    const rulesEl = $('bot-rules-list');
    rulesEl.innerHTML = (b.rules || []).map((r) => `
      <label class="rule-row">
        <div>
          <strong>${escapeHtml(r.name)}</strong>
          <div class="muted small-text">${escapeHtml(r.description)}</div>
        </div>
        <input type="checkbox" class="js-rule-toggle" data-rule="${escapeHtml(r.rule_key)}" ${r.is_enabled ? 'checked' : ''} />
      </label>
    `).join('');
  }

  // =========================================================
  // EVENT BINDINGS
  // =========================================================
  function bindEvents() {
    // Auth Tabs
    $('auth-tab-login').addEventListener('click', () => {
      $('auth-tab-login').classList.add('active');
      $('auth-tab-signup').classList.remove('active');
      $('login-form').classList.remove('hidden');
      $('signup-form').classList.add('hidden');
    });
    $('auth-tab-signup').addEventListener('click', () => {
      $('auth-tab-signup').classList.add('active');
      $('auth-tab-login').classList.remove('active');
      $('signup-form').classList.remove('hidden');
      $('login-form').classList.add('hidden');
    });

    $('login-form').addEventListener('submit', (e) => {
      e.preventDefault();
      loginWithCredentials($('login-email').value, $('login-password').value);
    });

    $('signup-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        const offered = $('signup-offered').value.split(',').map((s) => s.trim()).filter(Boolean);
        const wanted = $('signup-wanted').value.split(',').map((s) => s.trim()).filter(Boolean);
        const data = await api('/api/auth/signup', {
          method: 'POST',
          body: JSON.stringify({
            name: $('signup-name').value,
            email: $('signup-email').value,
            academic_year: $('signup-year').value,
            branch: $('signup-branch').value,
            skills_offered: offered,
            skills_wanted: wanted,
            password: $('signup-password').value
          })
        });
        state.token = data.token;
        localStorage.setItem(TOKEN_KEY, data.token);
        state.user = data.user;
        enterWorkspace();
        showToast('Account created with +30 starter credits!');
      } catch (err) {
        showToast(err.message, true);
      }
    });

    $('logout-btn').addEventListener('click', logout);

    // Navigation
    document.querySelectorAll('.nav-item').forEach((btn) => {
      btn.addEventListener('click', () => switchView(btn.dataset.view));
    });
    document.querySelectorAll('[data-jump-view]').forEach((btn) => {
      btn.addEventListener('click', () => switchView(btn.dataset.jumpView));
    });

    $('toggle-sidebar-btn').addEventListener('click', () => {
      $('sidebar').classList.toggle('mobile-open');
    });

    $('toggle-bot-btn').addEventListener('click', () => {
      if (window.innerWidth <= 1120) {
        $('bot-panel').classList.toggle('mobile-hidden');
      } else {
        $('app-shell').classList.toggle('bot-collapsed');
      }
    });
    $('close-bot-btn').addEventListener('click', () => {
      if (window.innerWidth <= 1120) {
        $('bot-panel').classList.add('mobile-hidden');
      } else {
        $('app-shell').classList.add('bot-collapsed');
      }
    });

    // Modal closes
    document.querySelectorAll('[data-close]').forEach((btn) => {
      btn.addEventListener('click', () => closeModal(btn.dataset.close));
    });

    // Communities interactions
    $('communities-list').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-comm-id]');
      if (!btn) return;
      state.selectedCommunityId = btn.dataset.commId;
      renderCommunities();
    });
    $('comm-type-filter').addEventListener('change', renderCommunityPosts);
    $('comm-search-input').addEventListener('input', renderCommunityPosts);

    $('open-new-post-btn').addEventListener('click', () => openModal('modal-new-post'));
    $('open-new-community-btn').addEventListener('click', () => openModal('modal-new-community'));

    $('new-post-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        const tags = $('post-tags-input').value.split(',').map((s) => s.trim()).filter(Boolean);
        await api('/api/communities/posts', {
          method: 'POST',
          body: JSON.stringify({
            community_id: Number($('post-community-select').value),
            post_type: $('post-type-select').value,
            title: $('post-title-input').value,
            body: $('post-body-input').value,
            tags,
            bounty_credits: Number($('post-bounty-input').value) || 0
          })
        });
        e.target.reset();
        closeModal('modal-new-post');
        await refreshAllData();
        showToast('Post published!');
      } catch (err) {
        showToast(err.message, true);
      }
    });

    $('new-community-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        const { community } = await api('/api/communities', {
          method: 'POST',
          body: JSON.stringify({
            name: $('comm-name-input').value,
            scope: $('comm-scope-select').value,
            branch: $('comm-branch-select').value,
            academic_year: $('comm-year-select').value,
            description: $('comm-desc-input').value
          })
        });
        e.target.reset();
        closeModal('modal-new-community');
        state.selectedCommunityId = community.id;
        await refreshAllData();
        showToast(`Created channel "${community.name}"`);
      } catch (err) {
        showToast(err.message, true);
      }
    });

    $('community-posts-list').addEventListener('submit', async (e) => {
      const form = e.target.closest('.js-reply-form');
      if (!form) return;
      e.preventDefault();
      const input = form.querySelector('input');
      try {
        await api(`/api/communities/posts/${form.dataset.postId}/replies`, {
          method: 'POST',
          body: JSON.stringify({ body: input.value })
        });
        await refreshAllData();
        showToast('Reply posted.');
      } catch (err) {
        showToast(err.message, true);
      }
    });

    $('community-posts-list').addEventListener('click', async (e) => {
      const btn = e.target.closest('.js-accept-reply');
      if (!btn) return;
      try {
        const res = await api(`/api/communities/posts/${btn.dataset.postId}/accept/${btn.dataset.replyId}`, {
          method: 'POST'
        });
        await refreshAllData();
        showToast(`Answer accepted! Helper awarded +${res.awardedCredits} cr.`);
      } catch (err) {
        showToast(err.message, true);
      }
    });

    // Marketplace & Booking
    $('mkt-branch-filter').addEventListener('change', renderMarketplace);
    $('mkt-year-filter').addEventListener('change', renderMarketplace);
    $('mkt-search-input').addEventListener('input', renderMarketplace);
    $('open-new-listing-btn').addEventListener('click', () => openModal('modal-new-listing'));

    $('new-listing-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        await api('/api/marketplace/listings', {
          method: 'POST',
          body: JSON.stringify({
            title: $('list-title-input').value,
            skill_tag: $('list-skill-input').value,
            format: $('list-format-select').value,
            duration_mins: Number($('list-duration-input').value),
            cost_credits: Number($('list-cost-input').value),
            availability: $('list-availability-input').value,
            description: $('list-desc-input').value
          })
        });
        e.target.reset();
        closeModal('modal-new-listing');
        await refreshAllData();
        showToast('Skill offer published to Marketplace!');
      } catch (err) {
        showToast(err.message, true);
      }
    });

    document.body.addEventListener('click', (e) => {
      const bookBtn = e.target.closest('.js-book-listing');
      if (!bookBtn) return;
      const listing = state.listings.find((l) => String(l.id) === String(bookBtn.dataset.id))
        || (state.botInsights.matches || []).find((l) => String(l.id) === String(bookBtn.dataset.id));
      if (!listing) return;
      $('book-listing-id').value = listing.id;
      $('book-session-title').textContent = listing.title;
      $('book-session-mentor').textContent = `with ${listing.mentor_name} • ${listing.cost_credits} cr held in escrow`;
      openModal('modal-book-session');
    });

    $('book-session-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        await api('/api/sessions', {
          method: 'POST',
          body: JSON.stringify({
            listing_id: Number($('book-listing-id').value),
            scheduled_for: $('book-when-input').value,
            notes: $('book-notes-input').value
          })
        });
        e.target.reset();
        closeModal('modal-book-session');
        await refreshAllData();
        showToast('Session booked! Credits placed safely in escrow.');
      } catch (err) {
        showToast(err.message, true);
      }
    });

    $('sessions-table-list').addEventListener('click', async (e) => {
      const btn = e.target.closest('.js-session-action');
      if (!btn) return;
      try {
        await api(`/api/sessions/${btn.dataset.id}/status`, {
          method: 'PATCH',
          body: JSON.stringify({ status: btn.dataset.status })
        });
        await refreshAllData();
        showToast(`Session marked ${btn.dataset.status}.`);
      } catch (err) {
        showToast(err.message, true);
      }
    });

    // Student Library
    $('lib-branch-filter').addEventListener('change', renderLibrary);
    $('lib-year-filter').addEventListener('change', renderLibrary);
    $('lib-type-filter').addEventListener('change', renderLibrary);
    $('lib-search-input').addEventListener('input', renderLibrary);
    $('open-new-library-btn').addEventListener('click', () => {
      $('lib-branch-input').value = state.user.branch;
      $('lib-year-input').value = state.user.academic_year;
      openModal('modal-new-library');
    });

    $('bot-autotag-btn').addEventListener('click', async () => {
      try {
        $('bot-autotag-status').textContent = 'Analyzing...';
        const res = await api('/api/bot/analyze-library', {
          method: 'POST',
          body: JSON.stringify({
            title: $('lib-title-input').value,
            subject: $('lib-subject-input').value,
            branch: $('lib-branch-input').value,
            academic_year: $('lib-year-input').value,
            resource_type: $('lib-type-input').value,
            content_or_url: $('lib-content-input').value
          })
        });
        $('lib-summary-input').value = res.summary;
        $('lib-tags-input').value = res.tags.join(', ');
        $('bot-autotag-status').textContent = `Tagged via ${res.provider}`;
      } catch (err) {
        $('bot-autotag-status').textContent = err.message;
      }
    });

    $('new-library-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        const tags = $('lib-tags-input').value.split(',').map((s) => s.trim()).filter(Boolean);
        const res = await api('/api/library', {
          method: 'POST',
          body: JSON.stringify({
            title: $('lib-title-input').value,
            resource_type: $('lib-type-input').value,
            subject: $('lib-subject-input').value,
            branch: $('lib-branch-input').value,
            academic_year: $('lib-year-input').value,
            content_or_url: $('lib-content-input').value,
            summary: $('lib-summary-input').value,
            tags,
            unlock_cost: Number($('lib-cost-input').value) || 0
          })
        });
        e.target.reset();
        closeModal('modal-new-library');
        await refreshAllData();
        showToast(`Resource published! You earned +${res.rewardedCredits} credits.`);
      } catch (err) {
        showToast(err.message, true);
      }
    });

    $('library-grid').addEventListener('click', async (e) => {
      const openBtn = e.target.closest('.js-lib-open');
      if (openBtn) {
        try {
          const { item } = await api(`/api/library/${openBtn.dataset.id}/unlock`, { method: 'POST' });
          $('read-lib-title').textContent = item.title;
          $('read-lib-meta').textContent = `${item.resource_type} • ${item.branch} (${item.academic_year}) • ${item.subject}`;
          $('read-lib-content').textContent = item.content_or_url;
          openModal('modal-read-library');
          await refreshAllData();
        } catch (err) {
          showToast(err.message, true);
        }
        return;
      }

      const upBtn = e.target.closest('.js-lib-upvote');
      if (upBtn) {
        try {
          await api(`/api/library/${upBtn.dataset.id}/upvote`, { method: 'POST' });
          await refreshAllData();
          showToast('Upvoted! Author earned +2 credits.');
        } catch (err) {
          showToast(err.message, true);
        }
      }
    });

    // Ledger
    $('ledger-type-filter').addEventListener('change', renderLedger);

    // Rankings
    $('rank-branch-filter').addEventListener('change', renderRankings);
    $('rank-year-filter').addEventListener('change', renderRankings);

    // Theme Toggle
    const savedTheme = localStorage.getItem('skillswap_theme') || 'dark';
    if (savedTheme === 'light') {
      document.documentElement.setAttribute('data-theme', 'light');
      $('theme-toggle-btn').textContent = '🌙 Dark';
    }
    $('theme-toggle-btn').addEventListener('click', () => {
      const isLight = document.documentElement.getAttribute('data-theme') === 'light';
      if (isLight) {
        document.documentElement.removeAttribute('data-theme');
        localStorage.setItem('skillswap_theme', 'dark');
        $('theme-toggle-btn').textContent = '☀️ Light';
      } else {
        document.documentElement.setAttribute('data-theme', 'light');
        localStorage.setItem('skillswap_theme', 'light');
        $('theme-toggle-btn').textContent = '🌙 Dark';
      }
    });

    // Profile
    $('profile-edit-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        await api('/api/users/profile', {
          method: 'PUT',
          body: JSON.stringify({
            name: $('prof-name').value,
            academic_year: $('prof-year').value,
            branch: $('prof-branch').value,
            bio: $('prof-bio').value,
            skills_offered: $('prof-offered').value.split(',').map((s) => s.trim()).filter(Boolean),
            skills_wanted: $('prof-wanted').value.split(',').map((s) => s.trim()).filter(Boolean)
          })
        });
        await refreshAllData();
        showToast('Profile saved & bot matches refreshed!');
      } catch (err) {
        showToast(err.message, true);
      }
    });
    $('peers-branch-filter').addEventListener('change', renderProfile);

    // Bot Ask & Rules
    document.querySelectorAll('.js-bot-prompt').forEach((btn) => {
      btn.addEventListener('click', () => {
        $('bot-question-input').value = btn.dataset.q;
        $('bot-ask-form').dispatchEvent(new Event('submit'));
      });
    });

    $('bot-ask-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const q = $('bot-question-input').value.trim();
      if (!q) return;
      const box = $('bot-reply-box');
      box.classList.remove('hidden');
      box.textContent = 'Thinking...';
      try {
        const res = await api('/api/bot/ask', {
          method: 'POST',
          body: JSON.stringify({ question: q })
        });
        box.innerHTML = `<strong>Bot (${escapeHtml(res.provider)}):</strong> ${escapeHtml(res.reply)}`;
      } catch (err) {
        box.textContent = err.message;
      }
    });

    $('bot-rules-list').addEventListener('change', async (e) => {
      const toggle = e.target.closest('.js-rule-toggle');
      if (!toggle) return;
      try {
        await api(`/api/bot/rules/${toggle.dataset.rule}`, {
          method: 'PATCH',
          body: JSON.stringify({ is_enabled: toggle.checked })
        });
        await refreshUserAndInsights();
        renderDashboard();
        showToast('Workflow rule updated.');
      } catch (err) {
        showToast(err.message, true);
      }
    });
  }

  async function init() {
    bindEvents();
    await loadDemoAccounts();

    if (state.token) {
      try {
        await enterWorkspace();
        return;
      } catch {
        logout();
      }
    }
  }

  document.addEventListener('DOMContentLoaded', init);
})();
