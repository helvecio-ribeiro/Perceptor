const db = require('../db');

function normalizeExecuteAccessUserIds(rawValue, authorId) {
  const ids = new Set();

  if (Array.isArray(rawValue)) {
    rawValue.forEach((value) => {
      const parsed = Number.parseInt(value, 10);
      if (Number.isInteger(parsed) && parsed > 0) {
        ids.add(parsed);
      }
    });
  } else if (typeof rawValue === 'string' && rawValue.trim()) {
    try {
      normalizeExecuteAccessUserIds(JSON.parse(rawValue), authorId).forEach((id) => ids.add(id));
    } catch (_) {
      rawValue.split(/[,\s]+/).forEach((value) => {
        const parsed = Number.parseInt(value, 10);
        if (Number.isInteger(parsed) && parsed > 0) {
          ids.add(parsed);
        }
      });
    }
  }

  const normalizedAuthorId = Number.parseInt(authorId, 10);
  if (Number.isInteger(normalizedAuthorId) && normalizedAuthorId > 0) {
    ids.add(normalizedAuthorId);
  }

  return Array.from(ids).sort((a, b) => a - b);
}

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

function canExecuteJob(userId, jobId) {
  if (isAdmin(userId)) return true;

  const job = db.prepare(`
    SELECT user_id, execute_access_user_ids
    FROM jobs
    WHERE id = ?
  `).get(jobId);

  if (!job) return false;
  return normalizeExecuteAccessUserIds(job.execute_access_user_ids, job.user_id).includes(Number(userId));
}

function canAccessRun(userId, runId) {
  if (isAdmin(userId)) return true;

  const run = db.prepare(`
    SELECT r.job_id
    FROM runs r
    WHERE r.id = ?
  `).get(runId);

  if (!run) return false;
  return canExecuteJob(userId, run.job_id);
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

function getExecutableJobFilter(userId, jobTableAlias = 'jobs') {
  if (isAdmin(userId)) {
    return { clause: '', params: [] };
  }

  const jobs = db.prepare(`
    SELECT id, user_id, execute_access_user_ids
    FROM jobs
  `).all();

  const allowedIds = jobs
    .filter((job) => normalizeExecuteAccessUserIds(job.execute_access_user_ids, job.user_id).includes(Number(userId)))
    .map((job) => job.id);

  if (!allowedIds.length) {
    return { clause: '1 = 0', params: [] };
  }

  const placeholders = allowedIds.map(() => '?').join(', ');
  return {
    clause: `${jobTableAlias}.id IN (${placeholders})`,
    params: allowedIds
  };
}

module.exports = {
  canAccessJob,
  canExecuteJob,
  canAccessRun,
  getAccessibleJobFilter,
  getExecutableJobFilter,
  isAdmin,
  normalizeExecuteAccessUserIds,
  requireAdmin,
  requireAuth
};
