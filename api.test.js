const test = require('node:test');
const assert = require('node:assert/strict');
const { createAppServer } = require('../server/index');
const { resetDbConnection } = require('../server/db/database');

async function startTestServer() {
  resetDbConnection();
  const { server, db } = createAppServer({ dbPath: ':memory:', seed: true });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;
  return { server, db, baseUrl };
}

async function reqJson(baseUrl, path, { method = 'GET', token, body } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined
  });
  const data = await res.json();
  return { status: res.status, data };
}

test('SkillSwap full-stack API & credit economy end-to-end', async (t) => {
  const { server, baseUrl } = await startTestServer();
  t.after(() => {
    server.close();
    resetDbConnection();
  });

  // 1. Health check reports external API configured via .env
  const health = await reqJson(baseUrl, '/api/health');
  assert.equal(health.status, 200);
  assert.equal(health.data.ok, true);
  assert.equal(health.data.externalApiConfigured, true);

  // 2. Signup new student (+30 starter credits)
  const signup = await reqJson(baseUrl, '/api/auth/signup', {
    method: 'POST',
    body: {
      name: 'Neha Verma',
      email: 'neha.y2@campus.edu',
      password: 'secret123',
      academic_year: 'Year 2',
      branch: 'CSE',
      skills_offered: ['Python', 'Git'],
      skills_wanted: ['Figma & UI/UX', 'DSA']
    }
  });
  assert.equal(signup.status, 201);
  assert.equal(signup.data.user.credits, 30);
  const nehaToken = signup.data.token;

  // 3. Login seeded mentor (Maya Design Year 4+)
  const mayaLogin = await reqJson(baseUrl, '/api/auth/login', {
    method: 'POST',
    body: { email: 'maya.design@campus.edu', password: 'password123' }
  });
  assert.equal(mayaLogin.status, 200);
  const mayaToken = mayaLogin.data.token;
  const mayaInitialCredits = mayaLogin.data.user.credits;

  // 4. Workflow Bot insights match Neha with Maya/Aarav
  const insights = await reqJson(baseUrl, '/api/bot/insights', { token: nehaToken });
  assert.equal(insights.status, 200);
  assert.ok(insights.data.matches.length >= 1);
  assert.ok(insights.data.rules.length >= 4);

  // 5. Book a session -> places 15 cr in escrow hold
  const listings = await reqJson(baseUrl, '/api/marketplace/listings', { token: nehaToken });
  const mayaListing = listings.data.listings.find((l) => l.mentor_name === 'Maya Krishnan');
  assert.ok(mayaListing);

  const bookRes = await reqJson(baseUrl, '/api/sessions', {
    method: 'POST',
    token: nehaToken,
    body: {
      listing_id: mayaListing.id,
      scheduled_for: '2026-12-15 19:00',
      notes: 'Portfolio layout feedback'
    }
  });
  assert.equal(bookRes.status, 201);
  const sessionId = bookRes.data.session.id;

  const nehaAfterHold = await reqJson(baseUrl, '/api/auth/me', { token: nehaToken });
  assert.equal(nehaAfterHold.data.user.credits, 15);
  assert.equal(nehaAfterHold.data.user.held_credits, 15);

  // 6. Complete session -> releases escrow to Maya
  const completeRes = await reqJson(baseUrl, `/api/sessions/${sessionId}/status`, {
    method: 'PATCH',
    token: mayaToken,
    body: { status: 'completed' }
  });
  assert.equal(completeRes.status, 200);
  assert.equal(completeRes.data.session.status, 'completed');

  const mayaAfterComplete = await reqJson(baseUrl, '/api/auth/me', { token: mayaToken });
  assert.equal(mayaAfterComplete.data.user.credits, mayaInitialCredits + 15);

  // 7. Submit Library resource -> auto-tags and awards +10 credits
  const libUpload = await reqJson(baseUrl, '/api/library', {
    method: 'POST',
    token: nehaToken,
    body: {
      title: 'Python Pandas & NumPy Quick Guide',
      resource_type: 'Cheat Sheet',
      subject: 'Data Science',
      branch: 'CSE',
      academic_year: 'Year 2',
      content_or_url: 'Use df.groupby() and vectorized NumPy broadcasting for fast analysis.',
      unlock_cost: 0
    }
  });
  assert.equal(libUpload.status, 201);
  assert.equal(libUpload.data.rewardedCredits, 10);
  assert.ok(libUpload.data.item.tags.length >= 3);

  const nehaAfterLib = await reqJson(baseUrl, '/api/auth/me', { token: nehaToken });
  assert.equal(nehaAfterLib.data.user.credits, 25);

  // 8. Community post with bounty + accepted reply reward
  const comms = await reqJson(baseUrl, '/api/communities', { token: nehaToken });
  const postRes = await reqJson(baseUrl, '/api/communities/posts', {
    method: 'POST',
    token: nehaToken,
    body: {
      community_id: comms.data.communities[0].id,
      post_type: 'help_request',
      title: 'How to structure Figma component variants?',
      body: 'Need quick tips on hover states.',
      tags: ['Figma & UI/UX'],
      bounty_credits: 5
    }
  });
  assert.equal(postRes.status, 201);
  const postId = postRes.data.post.id;

  const replyRes = await reqJson(baseUrl, `/api/communities/posts/${postId}/replies`, {
    method: 'POST',
    token: mayaToken,
    body: { body: 'Use component properties for boolean & variant states!' }
  });
  assert.equal(replyRes.status, 201);

  const acceptRes = await reqJson(baseUrl, `/api/communities/posts/${postId}/accept/${replyRes.data.reply.id}`, {
    method: 'POST',
    token: nehaToken
  });
  assert.equal(acceptRes.status, 200);
  assert.equal(acceptRes.data.awardedCredits, 5);

  // 9. Workflow Bot assistant query
  const botAsk = await reqJson(baseUrl, '/api/bot/ask', {
    method: 'POST',
    token: nehaToken,
    body: { question: 'How can I earn more credits?' }
  });
  assert.equal(botAsk.status, 200);
  assert.ok(botAsk.data.reply.length > 10);

  // 10. Session cancellation refunds escrow credits
  const listings2 = await reqJson(baseUrl, '/api/marketplace/listings', { token: nehaToken });
  const aaravListing = listings2.data.listings.find((l) => l.mentor_name === 'Aarav Mehta');
  const beforeCancelMe = await reqJson(baseUrl, '/api/auth/me', { token: nehaToken });
  const bookCancel = await reqJson(baseUrl, '/api/sessions', {
    method: 'POST',
    token: nehaToken,
    body: { listing_id: aaravListing.id, scheduled_for: '2026-12-18 18:00' }
  });
  assert.equal(bookCancel.status, 201);
  const cancelRes = await reqJson(baseUrl, `/api/sessions/${bookCancel.data.session.id}/status`, {
    method: 'PATCH',
    token: nehaToken,
    body: { status: 'cancelled' }
  });
  assert.equal(cancelRes.status, 200);
  const afterCancelMe = await reqJson(baseUrl, '/api/auth/me', { token: nehaToken });
  assert.equal(afterCancelMe.data.user.credits, beforeCancelMe.data.user.credits);
  assert.equal(afterCancelMe.data.user.held_credits, 0);

  // 11. Premium library guide hides content until unlocked and transfers royalty
  const libBefore = await reqJson(baseUrl, '/api/library', { token: nehaToken });
  const premiumGuide = libBefore.data.items.find((i) => i.unlock_cost > 0);
  assert.ok(premiumGuide);
  assert.equal(premiumGuide.isUnlocked, false);
  assert.equal(premiumGuide.content_or_url, 'LOCKED_PREMIUM_GUIDE');

  const unlockRes = await reqJson(baseUrl, `/api/library/${premiumGuide.id}/unlock`, {
    method: 'POST',
    token: nehaToken
  });
  assert.equal(unlockRes.status, 200);
  assert.equal(unlockRes.data.item.isUnlocked, true);
  assert.notEqual(unlockRes.data.item.content_or_url, 'LOCKED_PREMIUM_GUIDE');

  // 12. Rankings & Campus Leaderboard
  const rankRes = await reqJson(baseUrl, '/api/rankings', { token: nehaToken });
  assert.equal(rankRes.status, 200);
  assert.ok(rankRes.data.leaderboard.length >= 6);
  assert.ok(rankRes.data.topThree.length === 3);
  assert.ok(rankRes.data.branchStandings.length >= 4);
  assert.ok(rankRes.data.currentUser.rank_points > 0);
  assert.ok(rankRes.data.currentUser.tier);
});
