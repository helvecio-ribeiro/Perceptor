const db = require('../db');

function requireAuth(req, res, next) {
  if (req.session.userId) {
    return next();
  }
  return res.status(401).json({ error: 'Not logged in' });
}

function isAdmin(userId) {
  if (!userId) return false;
  const user = db.prepare('SELECT admin FROM users WHERE id = ?').get(userId);
  return !!(user && user.admin);
}

function requireAdmin(req, res, next) {
  if (isAdmin(req.session.userId)) {
    return next();
  }
  return res.status(403).json({ error: 'Admin access required' });
}

function canAccessJob(userId, jobId) {
  if (isAdmin(userId)) return true;

  const job = db.prepare(`
    SELECT owner, user_id
    FROM jobs
    WHERE id = ?
  `).get(jobId);

  if (!job) return false;
  return job.owner === userId || job.user_id === userId;
}

function canAccessRun(userId, runId) {
  if (isAdmin(userId)) return true;

  const run = db.prepare(`
    SELECT j.owner, j.user_id
    FROM runs r
    JOIN jobs j ON r.job_id = j.id
    WHERE r.id = ?
  `).get(runId);

  if (!run) return false;
  return run.owner === userId || run.user_id === userId;
}

function getAccessibleJobFilter(userId, jobTableAlias = 'jobs') {
  if (isAdmin(userId)) {
    return { clause: '', params: [] };
  }

  return {
    clause: `(${jobTableAlias}.owner = ? OR ${jobTableAlias}.user_id = ?)`,
    params: [userId, userId]
  };
}

module.exports = {
  canAccessJob,
  canAccessRun,
  getAccessibleJobFilter,
  isAdmin,
  requireAdmin,
  requireAuth
};
