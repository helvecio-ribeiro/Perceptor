const fs = require('fs');
const path = require('path');
const db = require('../db');

const ROOT_DIR = path.resolve(__dirname, '..');
const TEMPLATE_DIR = path.join(ROOT_DIR, 'ui_flow_templates');
const TEMP_TEMPLATE_ROOT = path.join(ROOT_DIR, 'logs', 'tmp', 'ui-flow-templates');
const DEBUG_DIR = path.join(ROOT_DIR, 'logs', 'ui-flow-match-debug');

function ensureDir(dirPath) {
  if (!fs.existsSync(dirPath)) {
    fs.mkdirSync(dirPath, { recursive: true });
  }
}

function ensureTemplateStorage() {
  ensureDir(TEMPLATE_DIR);
  ensureDir(TEMP_TEMPLATE_ROOT);
  ensureDir(DEBUG_DIR);
}

function nowEpoch() {
  return Math.floor(Date.now() / 1000);
}

function sanitizeSessionId(sessionId) {
  return String(sessionId || 'anonymous').replace(/[^A-Za-z0-9_-]/g, '_');
}

function buildTempTemplatePath(sessionId, tempId) {
  ensureTemplateStorage();
  const safeSessionId = sanitizeSessionId(sessionId);
  const sessionDir = path.join(TEMP_TEMPLATE_ROOT, safeSessionId);
  ensureDir(sessionDir);
  return path.join(sessionDir, `${tempId}.png`);
}

function buildDebugArtifactPath(prefix) {
  ensureTemplateStorage();
  const safePrefix = String(prefix || 'match').replace(/[^A-Za-z0-9_-]/g, '_');
  return path.join(DEBUG_DIR, `${safePrefix}-${Date.now()}.png`);
}

function createImageTemplate({ description, imagePath, width, height, clickOffsetX, clickOffsetY, sourceUrl, userId }) {
  ensureTemplateStorage();
  const now = nowEpoch();
  const insert = db.prepare(`
    INSERT INTO ui_image_templates (
      description,
      image_path,
      width,
      height,
      click_offset_x,
      click_offset_y,
      source_url,
      is_active,
      created_date,
      modified_date,
      created_by,
      modified_by
    ) VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?)
  `);
  const result = insert.run(
    description,
    imagePath,
    width,
    height,
    clickOffsetX,
    clickOffsetY,
    sourceUrl || '',
    now,
    now,
    userId || null,
    userId || null
  );
  return getImageTemplateById(result.lastInsertRowid);
}

function promoteTempTemplateToLibrary({ description, tempFilePath, width, height, clickOffsetX, clickOffsetY, sourceUrl, userId }) {
  ensureTemplateStorage();
  const placeholderPath = buildPermanentTemplateRelativePath(`pending-${path.basename(String(tempFilePath || ''), '.png')}`);
  const created = createImageTemplate({
    description,
    imagePath: placeholderPath,
    width,
    height,
    clickOffsetX,
    clickOffsetY,
    sourceUrl,
    userId,
  });

  const finalRelativePath = buildPermanentTemplateRelativePath(created.id);
  const finalAbsolutePath = path.join(TEMPLATE_DIR, `${created.id}.png`);
  fs.copyFileSync(tempFilePath, finalAbsolutePath);
  db.prepare(`
    UPDATE ui_image_templates
    SET image_path = ?, modified_date = ?, modified_by = ?
    WHERE id = ?
  `).run(finalRelativePath, nowEpoch(), userId || null, created.id);

  return getImageTemplateById(created.id);
}

function getImageTemplateById(id) {
  return db.prepare(`
    SELECT
      id,
      description,
      image_path AS imagePath,
      width,
      height,
      click_offset_x AS clickOffsetX,
      click_offset_y AS clickOffsetY,
      source_url AS sourceUrl,
      is_active AS isActive,
      created_date AS createdDate,
      modified_date AS modifiedDate,
      created_by AS createdBy,
      modified_by AS modifiedBy
    FROM ui_image_templates
    WHERE id = ? AND is_active = 1
  `).get(id);
}

function searchImageTemplates(searchTerm = '', limit = 100) {
  const normalizedSearch = String(searchTerm || '').trim();
  const normalizedLimit = Math.max(1, Math.min(Number(limit) || 100, 500));
  if (!normalizedSearch) {
    return db.prepare(`
      SELECT
        id,
        description,
        image_path AS imagePath,
        width,
        height,
        click_offset_x AS clickOffsetX,
        click_offset_y AS clickOffsetY,
        source_url AS sourceUrl,
        created_date AS createdDate,
        modified_date AS modifiedDate
      FROM ui_image_templates
      WHERE is_active = 1
      ORDER BY modified_date DESC, id DESC
      LIMIT ?
    `).all(normalizedLimit);
  }

  return db.prepare(`
    SELECT
      id,
      description,
      image_path AS imagePath,
      width,
      height,
      click_offset_x AS clickOffsetX,
      click_offset_y AS clickOffsetY,
      source_url AS sourceUrl,
      created_date AS createdDate,
      modified_date AS modifiedDate
    FROM ui_image_templates
    WHERE is_active = 1
      AND description LIKE ?
    ORDER BY modified_date DESC, id DESC
    LIMIT ?
  `).all(`%${normalizedSearch}%`, normalizedLimit);
}

function buildPermanentTemplateRelativePath(templateId) {
  return path.join('ui_flow_templates', `${templateId}.png`);
}

function updateImageTemplateDescription(id, description, userId) {
  const now = nowEpoch();
  db.prepare(`
    UPDATE ui_image_templates
    SET description = ?, modified_date = ?, modified_by = ?
    WHERE id = ? AND is_active = 1
  `).run(description, now, userId || null, id);
  return getImageTemplateById(id);
}

function deactivateImageTemplate(id, userId) {
  const now = nowEpoch();
  db.prepare(`
    UPDATE ui_image_templates
    SET is_active = 0, modified_date = ?, modified_by = ?
    WHERE id = ? AND is_active = 1
  `).run(now, userId || null, id);
}

module.exports = {
  TEMPLATE_DIR,
  TEMP_TEMPLATE_ROOT,
  DEBUG_DIR,
  ensureTemplateStorage,
  buildTempTemplatePath,
  buildDebugArtifactPath,
  createImageTemplate,
  promoteTempTemplateToLibrary,
  getImageTemplateById,
  searchImageTemplates,
  buildPermanentTemplateRelativePath,
  updateImageTemplateDescription,
  deactivateImageTemplate,
  nowEpoch,
};
