const express = require('express');
const path = require('path');
const crypto = require('crypto');
const {
  buildTempTemplatePath,
  getImageTemplateById,
  promoteTempTemplateToLibrary,
  searchImageTemplates,
  updateImageTemplateDescription,
  deactivateImageTemplate,
} = require('../lib/ui-image-template-store');

function createImageTemplatesRouter(options) {
  const {
    recorderSessions,
    DEFAULT_VIEWPORT,
    serializeError,
    getInteractiveRecorderSession,
  } = options;

  const router = express.Router();

  function getTemplatePublicUrl(id) {
    return `/api/ui-flows-beta/image-templates/${id}/image`;
  }

  function getTempTemplatePublicUrl(tempId) {
    return `/api/ui-flows-beta/image-templates/temp/${encodeURIComponent(tempId)}/image`;
  }

  function sanitizeCaptureBox(payload) {
    const x = Math.max(0, Math.round(Number(payload?.x) || 0));
    const y = Math.max(0, Math.round(Number(payload?.y) || 0));
    const width = Math.max(1, Math.round(Number(payload?.width) || 0));
    const height = Math.max(1, Math.round(Number(payload?.height) || 0));
    return { x, y, width, height };
  }

  function getSessionTempTemplate(session, tempId) {
    if (!session || !session.tempTemplates || !tempId) {
      return null;
    }
    return session.tempTemplates.get(String(tempId)) || null;
  }

  router.get('/', (req, res) => {
    const search = String(req.query?.search || '').trim();
    const limit = Math.max(1, Math.min(Number(req.query?.limit) || 100, 500));
    try {
      const templates = searchImageTemplates(search, limit).map((template) => ({
        ...template,
        imageUrl: getTemplatePublicUrl(template.id),
      }));
      res.json({ success: true, data: templates });
    } catch (error) {
      console.error('UI Flows Beta: failed to list image templates', serializeError(error));
      res.status(500).json({ error: 'Unable to list image templates.' });
    }
  });

  router.get('/:id', (req, res) => {
    try {
      const template = getImageTemplateById(Number(req.params.id));
      if (!template) {
        return res.status(404).json({ error: 'Image template not found.' });
      }
      res.json({ success: true, data: { ...template, imageUrl: getTemplatePublicUrl(template.id) } });
    } catch (error) {
      console.error('UI Flows Beta: failed to load image template', serializeError(error));
      res.status(500).json({ error: 'Unable to load image template.' });
    }
  });

  router.get('/:id/image', (req, res) => {
    try {
      const template = getImageTemplateById(Number(req.params.id));
      if (!template) {
        return res.status(404).json({ error: 'Image template not found.' });
      }
      res.sendFile(path.resolve(template.imagePath));
    } catch (error) {
      console.error('UI Flows Beta: failed to serve image template asset', serializeError(error));
      res.status(500).json({ error: 'Unable to serve image template asset.' });
    }
  });

  router.get('/temp/:tempId/image', (req, res) => {
    const session = recorderSessions.get(req.session.userId);
    const tempTemplate = getSessionTempTemplate(session, req.params.tempId);
    if (!tempTemplate) {
      return res.status(404).json({ error: 'Temporary image template not found.' });
    }
    res.sendFile(path.resolve(tempTemplate.filePath));
  });

  router.post('/capture', async (req, res) => {
    const lookup = getInteractiveRecorderSession(req.session.userId);
    if (lookup.error) {
      return res.status(lookup.status).json({ error: lookup.error });
    }
    const { session } = lookup;

    const box = sanitizeCaptureBox(req.body);
    if (!box.width || !box.height) {
      return res.status(400).json({ error: 'Capture width and height are required.' });
    }

    try {
      const viewport = session.viewport || DEFAULT_VIEWPORT;
      const maxWidth = Math.max(1, Number(viewport.width) || DEFAULT_VIEWPORT.width);
      const maxHeight = Math.max(1, Number(viewport.height) || DEFAULT_VIEWPORT.height);
      const clipX = Math.min(box.x, maxWidth - 1);
      const clipY = Math.min(box.y, maxHeight - 1);
      const clip = {
        x: clipX,
        y: clipY,
        width: Math.max(1, Math.min(box.width, maxWidth - clipX)),
        height: Math.max(1, Math.min(box.height, maxHeight - clipY)),
      };
      const tempId = crypto.randomUUID();
      const filePath = buildTempTemplatePath(req.session.userId, tempId);
      await session.page.screenshot({ path: filePath, type: 'png', clip });
      const tempTemplate = {
        id: tempId,
        filePath,
        width: clip.width,
        height: clip.height,
        clickOffsetX: Math.max(0, Math.min(Math.round(Number(req.body?.clickOffsetX) || Math.round(clip.width / 2)), clip.width)),
        clickOffsetY: Math.max(0, Math.min(Math.round(Number(req.body?.clickOffsetY) || Math.round(clip.height / 2)), clip.height)),
        sourceUrl: session.page.url(),
        createdDate: Date.now(),
      };
      if (!session.tempTemplates) {
        session.tempTemplates = new Map();
      }
      session.tempTemplates.set(tempId, tempTemplate);
      res.json({
        success: true,
        data: {
          id: tempTemplate.id,
          width: tempTemplate.width,
          height: tempTemplate.height,
          clickOffsetX: tempTemplate.clickOffsetX,
          clickOffsetY: tempTemplate.clickOffsetY,
          sourceUrl: tempTemplate.sourceUrl,
          imageUrl: getTempTemplatePublicUrl(tempTemplate.id),
        },
      });
    } catch (error) {
      console.error('UI Flows Beta: failed to capture image template', serializeError(error));
      res.status(500).json({ error: `Unable to capture image template: ${error.message}` });
    }
  });

  router.post('/', async (req, res) => {
    const session = recorderSessions.get(req.session.userId);
    const tempId = String(req.body?.tempId || '').trim();
    const description = String(req.body?.description || '').trim();
    const tempTemplate = getSessionTempTemplate(session, tempId);

    if (!tempId || !tempTemplate) {
      return res.status(400).json({ error: 'Valid temporary template id is required.' });
    }
    if (!description) {
      return res.status(400).json({ error: 'Template description is required.' });
    }

    try {
      const template = promoteTempTemplateToLibrary({
        description,
        tempFilePath: tempTemplate.filePath,
        width: tempTemplate.width,
        height: tempTemplate.height,
        clickOffsetX: tempTemplate.clickOffsetX,
        clickOffsetY: tempTemplate.clickOffsetY,
        sourceUrl: tempTemplate.sourceUrl,
        userId: req.session.userId,
      });
      session.tempTemplates.delete(tempId);
      res.json({ success: true, data: { ...template, imageUrl: getTemplatePublicUrl(template.id) } });
    } catch (error) {
      console.error('UI Flows Beta: failed to save image template', serializeError(error));
      res.status(500).json({ error: `Unable to save image template: ${error.message}` });
    }
  });

  router.put('/:id', (req, res) => {
    const id = Number(req.params.id);
    const description = String(req.body?.description || '').trim();
    if (!id) {
      return res.status(400).json({ error: 'Template id is required.' });
    }
    if (!description) {
      return res.status(400).json({ error: 'Template description is required.' });
    }

    try {
      const template = updateImageTemplateDescription(id, description, req.session.userId);
      if (!template) {
        return res.status(404).json({ error: 'Image template not found.' });
      }
      res.json({ success: true, data: { ...template, imageUrl: getTemplatePublicUrl(template.id) } });
    } catch (error) {
      console.error('UI Flows Beta: failed to update image template', serializeError(error));
      res.status(500).json({ error: 'Unable to update image template.' });
    }
  });

  router.delete('/:id', (req, res) => {
    const id = Number(req.params.id);
    if (!id) {
      return res.status(400).json({ error: 'Template id is required.' });
    }

    try {
      const success = deactivateImageTemplate(id, req.session.userId);
      if (!success) {
        return res.status(404).json({ error: 'Image template not found.' });
      }
      res.json({ success: true });
    } catch (error) {
      console.error('UI Flows Beta: failed to delete image template', serializeError(error));
      res.status(500).json({ error: 'Unable to delete image template.' });
    }
  });

  return router;
}

module.exports = { createImageTemplatesRouter };
