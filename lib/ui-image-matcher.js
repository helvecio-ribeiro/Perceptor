const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const { buildDebugArtifactPath, ensureTemplateStorage } = require('./ui-image-template-store');

const ROOT_DIR = path.resolve(__dirname, '..');
const PYTHON_VENV = path.join(ROOT_DIR, 'python', '.venv', 'bin', 'python');
const MATCHER_SCRIPT = path.join(ROOT_DIR, 'python', 'ui_flow_matcher.py');
const DEFAULT_THRESHOLD = 0.9;

function getPythonExecutable() {
  return fs.existsSync(PYTHON_VENV) ? PYTHON_VENV : 'python3';
}

function runMatcher(screenshotPath, templatePath, threshold = DEFAULT_THRESHOLD) {
  return new Promise((resolve, reject) => {
    const python = getPythonExecutable();
    const child = spawn(python, [MATCHER_SCRIPT, screenshotPath, templatePath, String(threshold)], {
      cwd: ROOT_DIR,
      env: process.env,
    });

    let stdout = '';
    let stderr = '';

    child.stdout.on('data', (chunk) => {
      stdout += chunk.toString();
    });
    child.stderr.on('data', (chunk) => {
      stderr += chunk.toString();
    });
    child.on('error', (error) => {
      reject(error);
    });
    child.on('close', (code) => {
      if (code !== 0 && !stdout.trim()) {
        reject(new Error(stderr.trim() || `Matcher exited with code ${code}`));
        return;
      }
      try {
        resolve(JSON.parse(stdout.trim() || '{}'));
      } catch (error) {
        reject(new Error(`Unable to parse matcher output: ${stdout || stderr}`));
      }
    });
  });
}

async function writeDebugOverlay(screenshotPath, matchResult, debugLabel = 'click-image') {
  ensureTemplateStorage();
  const outputPath = buildDebugArtifactPath(debugLabel);
  const python = getPythonExecutable();
  const overlayScript = [
    'import cv2, json, sys',
    `image = cv2.imread(${JSON.stringify(screenshotPath)})`,
    `x, y, w, h = ${Math.round(matchResult.x)}, ${Math.round(matchResult.y)}, ${Math.round(matchResult.width)}, ${Math.round(matchResult.height)}`,
    'if image is None: raise SystemExit(1)',
    'cv2.rectangle(image, (x, y), (x + w, y + h), (0, 255, 0), 2)',
    `cv2.imwrite(${JSON.stringify(outputPath)}, image)`,
  ].join('; ');

  return new Promise((resolve) => {
    const child = spawn(python, ['-c', overlayScript], {
      cwd: ROOT_DIR,
      env: process.env,
    });
    child.on('close', () => resolve(outputPath));
    child.on('error', () => resolve(''));
  });
}

module.exports = {
  DEFAULT_THRESHOLD,
  runMatcher,
  writeDebugOverlay,
};
