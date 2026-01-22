const express = require('express');
const fs = require('fs');
const path = require('path');

const router = express.Router();

function requireAuth(req, res, next) {
  if (req.session.userId) next();
  else res.status(401).json({ error: 'Not logged in' });
}

router.use(requireAuth);

const allowedFolders = {
  prompts: path.join(__dirname, '..', 'prompts'),
  ui_flows: path.join(__dirname, '..', 'ui_flows'),
};

function resolveFolder(folderName) {
  if (!folderName) return null;
  return allowedFolders[folderName] || null;
}

function isSafeFileName(name) {
  return name && name === path.basename(name) && !name.includes('..');
}

function ensureFolderExists(folderPath) {
  if (!fs.existsSync(folderPath)) {
    fs.mkdirSync(folderPath, { recursive: true });
  }
}

router.get('/', (req, res) => {
  const folderName = req.query.folder;
  const folderPath = resolveFolder(folderName);
  if (!folderPath) {
    return res.status(400).json({ error: 'Invalid folder' });
  }

  try {
    ensureFolderExists(folderPath);
    const page = parseInt(req.query.page, 10) || 1;
    const pageSize = parseInt(req.query.pageSize, 10) || 50;
    const offset = (page - 1) * pageSize;

    const files = fs.readdirSync(folderPath)
      .filter(name => {
        const fullPath = path.join(folderPath, name);
        return fs.statSync(fullPath).isFile();
      })
      .map(name => {
        const stats = fs.statSync(path.join(folderPath, name));
        return {
          name,
          size: stats.size,
          modified_date: Math.floor(stats.mtimeMs / 1000),
        };
      })
      .sort((a, b) => a.name.localeCompare(b.name));

    const total = files.length;
    const data = files.slice(offset, offset + pageSize);
    res.json({ data, total });
  } catch (error) {
    console.error('Error listing files:', error);
    res.status(500).json({ error: 'Failed to list files' });
  }
});

router.get('/:name', (req, res) => {
  const folderName = req.query.folder;
  const folderPath = resolveFolder(folderName);
  if (!folderPath) {
    return res.status(400).json({ error: 'Invalid folder' });
  }

  const name = req.params.name;
  if (!isSafeFileName(name)) {
    return res.status(400).json({ error: 'Invalid file name' });
  }

  const filePath = path.join(folderPath, name);
  if (!fs.existsSync(filePath)) {
    return res.status(404).json({ error: 'File not found' });
  }

  try {
    const content = fs.readFileSync(filePath, 'utf8');
    res.json({ name, content });
  } catch (error) {
    console.error('Error reading file:', error);
    res.status(500).json({ error: 'Failed to read file' });
  }
});

router.post('/', (req, res) => {
  const { name, content, folder } = req.body;
  const folderPath = resolveFolder(folder);
  if (!folderPath) {
    return res.status(400).json({ error: 'Invalid folder' });
  }

  const safeName = (name || '').trim();
  if (!isSafeFileName(safeName)) {
    return res.status(400).json({ error: 'Invalid file name' });
  }

  try {
    ensureFolderExists(folderPath);
    const filePath = path.join(folderPath, safeName);
    if (fs.existsSync(filePath)) {
      return res.status(409).json({ error: 'File already exists' });
    }
    fs.writeFileSync(filePath, content || '', 'utf8');
    res.json({ success: true, name: safeName });
  } catch (error) {
    console.error('Error creating file:', error);
    res.status(500).json({ error: 'Failed to create file' });
  }
});

router.put('/:name', (req, res) => {
  const { content, folder, name: newName } = req.body;
  const folderPath = resolveFolder(folder);
  if (!folderPath) {
    return res.status(400).json({ error: 'Invalid folder' });
  }

  const currentName = req.params.name;
  if (!isSafeFileName(currentName)) {
    return res.status(400).json({ error: 'Invalid file name' });
  }

  const safeNewName = (newName || currentName).trim();
  if (!isSafeFileName(safeNewName)) {
    return res.status(400).json({ error: 'Invalid file name' });
  }

  try {
    ensureFolderExists(folderPath);
    const currentPath = path.join(folderPath, currentName);
    if (!fs.existsSync(currentPath)) {
      return res.status(404).json({ error: 'File not found' });
    }

    const targetPath = path.join(folderPath, safeNewName);
    if (safeNewName !== currentName && fs.existsSync(targetPath)) {
      return res.status(409).json({ error: 'File already exists' });
    }

    if (safeNewName !== currentName) {
      fs.renameSync(currentPath, targetPath);
    }

    fs.writeFileSync(targetPath, content || '', 'utf8');
    res.json({ success: true, name: safeNewName });
  } catch (error) {
    console.error('Error updating file:', error);
    res.status(500).json({ error: 'Failed to update file' });
  }
});

router.delete('/:name', (req, res) => {
  const folderName = req.query.folder;
  const folderPath = resolveFolder(folderName);
  if (!folderPath) {
    return res.status(400).json({ error: 'Invalid folder' });
  }

  const name = req.params.name;
  if (!isSafeFileName(name)) {
    return res.status(400).json({ error: 'Invalid file name' });
  }

  const filePath = path.join(folderPath, name);
  if (!fs.existsSync(filePath)) {
    return res.status(404).json({ error: 'File not found' });
  }

  try {
    fs.unlinkSync(filePath);
    res.json({ success: true });
  } catch (error) {
    console.error('Error deleting file:', error);
    res.status(500).json({ error: 'Failed to delete file' });
  }
});

module.exports = router;
