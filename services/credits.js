const { runInTransaction } = require('../db/database');

function getUserRow(db, userId) {
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(userId);
  if (!user) {
    const err = new Error('Student account not found');
    err.statusCode = 404;
    throw err;
  }
  return user;
}

function insertTransaction(db, { userId, txType, amount, balanceAfter, category, description, relatedId = '' }) {
  db.prepare(`
    INSERT INTO credit_transactions (user_id, tx_type, amount, balance_after, category, description, related_id)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(userId, txType, amount, balanceAfter, category, description, String(relatedId));
}

function awardCredits(db, { userId, amount, category, description, relatedId = '' }) {
  if (amount <= 0) return null;
  return runInTransaction(db, () => {
    const user = getUserRow(db, userId);
    const newBalance = user.credits + amount;
    db.prepare(`
      UPDATE users SET credits = ?, total_earned = total_earned + ? WHERE id = ?
    `).run(newBalance, amount, userId);

    insertTransaction(db, {
      userId,
      txType: 'EARN',
      amount,
      balanceAfter: newBalance,
      category,
      description,
      relatedId
    });
    return newBalance;
  });
}

function spendCredits(db, { userId, amount, category, description, relatedId = '' }) {
  if (amount <= 0) return null;
  return runInTransaction(db, () => {
    const user = getUserRow(db, userId);
    if (user.credits < amount) {
      const err = new Error(`Insufficient credits: need ${amount}, available ${user.credits}`);
      err.statusCode = 400;
      throw err;
    }
    const newBalance = user.credits - amount;
    db.prepare(`
      UPDATE users SET credits = ?, total_spent = total_spent + ? WHERE id = ?
    `).run(newBalance, amount, userId);

    insertTransaction(db, {
      userId,
      txType: 'SPEND',
      amount: -amount,
      balanceAfter: newBalance,
      category,
      description,
      relatedId
    });
    return newBalance;
  });
}

function placeEscrowHold(db, { learnerId, amount, description, relatedId = '' }) {
  if (amount <= 0) return null;
  return runInTransaction(db, () => {
    const learner = getUserRow(db, learnerId);
    if (learner.credits < amount) {
      const err = new Error(`Insufficient credits for session booking: need ${amount}, available ${learner.credits}`);
      err.statusCode = 400;
      throw err;
    }
    const newBalance = learner.credits - amount;
    db.prepare(`
      UPDATE users SET credits = ?, held_credits = held_credits + ? WHERE id = ?
    `).run(newBalance, amount, learnerId);

    insertTransaction(db, {
      userId: learnerId,
      txType: 'HOLD',
      amount: -amount,
      balanceAfter: newBalance,
      category: 'Session Escrow',
      description,
      relatedId
    });
    return newBalance;
  });
}

function releaseEscrowToMentor(db, { learnerId, mentorId, amount, description, relatedId = '' }) {
  return runInTransaction(db, () => {
    const learner = getUserRow(db, learnerId);
    const mentor = getUserRow(db, mentorId);

    const releaseAmt = Math.min(amount, learner.held_credits);
    db.prepare(`
      UPDATE users
      SET held_credits = MAX(0, held_credits - ?),
          total_spent = total_spent + ?
      WHERE id = ?
    `).run(releaseAmt, amount, learnerId);

    insertTransaction(db, {
      userId: learnerId,
      txType: 'RELEASE',
      amount: 0,
      balanceAfter: learner.credits,
      category: 'Session Completed',
      description: `Escrow released to ${mentor.name}: ${description}`,
      relatedId
    });

    const mentorBalance = mentor.credits + amount;
    db.prepare(`
      UPDATE users
      SET credits = ?,
          total_earned = total_earned + ?,
          sessions_taught = sessions_taught + 1
      WHERE id = ?
    `).run(mentorBalance, amount, mentorId);

    insertTransaction(db, {
      userId: mentorId,
      txType: 'EARN',
      amount,
      balanceAfter: mentorBalance,
      category: 'Session Taught',
      description: `Earned from mentoring ${learner.name}: ${description}`,
      relatedId
    });

    return { learnerBalance: learner.credits, mentorBalance };
  });
}

function refundEscrowToLearner(db, { learnerId, amount, description, relatedId = '' }) {
  return runInTransaction(db, () => {
    const learner = getUserRow(db, learnerId);
    const refundAmt = Math.min(amount, learner.held_credits);
    const newBalance = learner.credits + refundAmt;

    db.prepare(`
      UPDATE users
      SET credits = ?,
          held_credits = MAX(0, held_credits - ?)
      WHERE id = ?
    `).run(newBalance, refundAmt, learnerId);

    insertTransaction(db, {
      userId: learnerId,
      txType: 'REFUND',
      amount: refundAmt,
      balanceAfter: newBalance,
      category: 'Session Cancelled',
      description,
      relatedId
    });

    return newBalance;
  });
}

module.exports = {
  awardCredits,
  spendCredits,
  placeEscrowHold,
  releaseEscrowToMentor,
  refundEscrowToLearner
};
