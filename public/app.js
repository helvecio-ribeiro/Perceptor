// Show upload modal for Layouts (Excel/CSV import)
function openUploadModal() {
  document.getElementById('upload-layout-name').value = '';
  document.getElementById('upload-description').value = '';
  document.getElementById('excel-file-input').value = '';
  document.getElementById('selected-file-name').textContent = '';
  document.getElementById('upload-error-message').textContent = '';
  uploadedPreviewData = null;

  const modal = document.getElementById('upload-modal');
  modal.style.display = 'flex';
}

function closeUploadModal() {
  const modal = document.getElementById('upload-layout-modal');
  if (modal) modal.style.display = 'none';
}

async function uploadLayoutFile() {
  const input = document.getElementById('layout-upload-input');
  const status = document.getElementById('upload-layout-status');
  if (!input.files || input.files.length === 0) {
    status.textContent = 'Please select a file.';
    return;
  }
  const file = input.files[0];
  const formData = new FormData();
  formData.append('file', file);
  status.textContent = 'Uploading...';
  try {
    const res = await fetch('/api/layouts/upload', {
      method: 'POST',
      body: formData
    });
    if (!res.ok) throw new Error('Upload failed');
    status.textContent = 'Upload successful!';
    setTimeout(() => {
      closeUploadModal();
      location.reload();
    }, 1000);
  } catch (err) {
    status.textContent = 'Upload failed: ' + err.message;
  }
}
// Global current user state
let currentUser = null;

// Global WebSocket connection
let ws = null;

// Global grid page size (will be loaded from settings)
let gridPageSize = 50;

// Utility function to escape HTML special characters
function escapeHtml(text) {
  if (text == null) return '';
  const div = document.createElement('div');
  div.textContent = String(text);
  return div.innerHTML;
}

// Pagination state for each grid
let jobsPage = { current: 1, get pageSize() { return gridPageSize; }, total: 0 };
let runsPage = { current: 1, get pageSize() { return gridPageSize; }, total: 0 };
let runsJobFilterId = '';
let runsMinIdFilter = '';
let runsMinIdDebounce = null;
let runsJobsCache = null;
let runsOutcomeChart = null;
let purgeRunsJobId = null;
let usersPage = { current: 1, get pageSize() { return gridPageSize; }, total: 0 };
let enginesPage = { current: 1, get pageSize() { return gridPageSize; }, total: 0 };
let settingsPage = { current: 1, get pageSize() { return gridPageSize; }, total: 0 };
let promptsPage = { current: 1, get pageSize() { return gridPageSize; }, total: 0 };
let uiFlowsPage = { current: 1, get pageSize() { return gridPageSize; }, total: 0 };
let imageTemplatesPage = { current: 1, get pageSize() { return gridPageSize; }, total: 0 };
const helpDocs = [
  { id: 'overview', title: 'Overview', group: 'Start Here', path: '/docs/user/01-overview.md' },
  { id: 'getting-started', title: 'Getting Started', group: 'Start Here', path: '/docs/user/02-getting-started.md' },
  { id: 'jobs-and-tasks', title: 'Jobs and Tasks', group: 'Core Workflows', path: '/docs/user/03-jobs-and-tasks.md' },
  { id: 'runs-and-monitoring', title: 'Runs and Monitoring', group: 'Core Workflows', path: '/docs/user/04-runs-and-monitoring.md' },
  { id: 'engines-settings-prompts', title: 'Engines, Settings, and Prompts', group: 'Core Workflows', path: '/docs/user/05-engines-settings-prompts.md' },
  { id: 'ui-flows-and-templates', title: 'UI Flows and Templates', group: 'Core Workflows', path: '/docs/user/06-ui-flows-and-templates.md' },
  { id: 'layouts-and-dynamic-tables', title: 'Layouts and Dynamic Tables', group: 'Core Workflows', path: '/docs/user/07-layouts-and-dynamic-tables.md' },
  { id: 'troubleshooting-and-faq', title: 'Troubleshooting and FAQ', group: 'Troubleshooting', path: '/docs/user/08-troubleshooting-and-faq.md' },
  { id: 'case-study-curp-validation', title: 'Case Study: Validate CURPs From Excel', group: 'Case Studies', path: '/docs/user/09-case-study-curp-validation-from-excel.md' },
  { id: 'case-study-http-engine-ratings', title: 'Case Study: Collect App Ratings With The HTTP Engine', group: 'Case Studies', path: '/docs/user/10-case-study-http-engine-ratings-ingestion.md' },
];
const helpState = {
  activeDocId: '',
  search: '',
  cache: new Map(),
  index: [],
  indexLoaded: false,
};
const taskVariablesState = {
  settingsKeys: [],
  settingsKeysLoaded: false,
  settingsKeysLoading: false,
  settingsKeysLoadedAt: 0,
  activeTaskIndex: -1,
  activeTextarea: null,
  activeEngineName: '',
  search: '',
};
const uiFlowsBetaState = {
  sessionActive: false,
  isRecording: false,
  mode: 'recording',
  currentUrl: '',
  screenshotDataUrl: '',
  viewport: null,
  steps: [],
  pollHandle: null,
  selectedAction: 'type',
  recordingActionPending: '',
  pendingSave: null,
  saveDetailsOpen: false,
  saveResetHandle: null,
  entryMode: 'standalone',
  editingFileName: '',
  editingOriginalTitle: '',
  editingStepIndex: -1,
  previewPending: false,
  previewCurrentStepIndex: -1,
  previewCurrentStepSummary: '',
  previewRunning: false,
  previewStatus: '',
  previewError: '',
  settingsKeys: [],
  settingsKeysLoaded: false,
  settingsKeysLoading: false,
  settingsKeysLoadedAt: 0,
  settingsPickerVisible: false,
  settingsPickerQuery: '',
  settingsPickerAnchor: -1,
  settingsPickerIndex: 0,
  specialPickerVisible: false,
  specialPickerQuery: '',
  specialPickerAnchor: -1,
  specialPickerIndex: 0,
  clickImageMode: 'idle',
  clickImageStatus: '',
  clickImageStatusTone: '',
  captureDragActive: false,
  captureStartX: 0,
  captureStartY: 0,
  captureBox: null,
  tempTemplate: null,
  templateDescriptionDraft: '',
  templateLibrary: [],
  templateLibraryLoading: false,
  templateLibraryQuery: '',
  selectedTemplateId: null,
};

const uiComponentMap = {
  jobs: 'components/jobs/view.html',
  runs: 'components/runs/view.html',
  users: 'components/users/view.html',
  engines: 'components/engines/view.html',
  prompts: 'components/prompts/view.html',
  'ui-flows': 'components/ui-flows/view.html',
  help: 'components/help/view.html',
  'ui-flows-beta': 'components/ui-flows-beta/view.html',
  'image-templates': 'components/image-templates/view.html',
  settings: 'components/settings/view.html',
  layouts: 'components/layouts/view.html',
  'dynamic-table': 'components/dynamic-table/view.html',
  logs: 'components/logs/view.html',
  shell: 'components/shell/view.html',
};

const uiComponentPromises = {};
let passwordChangeKeyPromise = null;

function getVersaAboutMarkup(options = {}) {
  const authActions = options.auth
    ? `
      <div class="about-auth-actions">
        <a href="#" onclick="showLogin(); return false;">Back to login</a>
        <span>•</span>
        <a href="#" onclick="showSignup(); return false;">Create account</a>
      </div>
    `
    : '';

  const appHeader = options.app
    ? `
      <div class="page-header">
        <h3>About Versa</h3>
      </div>
    `
    : '';

  const panelClass = options.app ? 'about-app-panel' : '';

  return `
    <div class="centered-content about-page-wrap">
      ${appHeader}
      <div class="${panelClass}">
        <section class="about-hero content-body">
          <div class="about-kicker">What is Versa?</div>
          <h2>Versa helps teams run recurring work without relying on memory, spreadsheets, or manual follow-up.</h2>
          <p>
            It gives you one place to organize repeatable processes, schedule them, track what happened, and keep the
            right people informed.
          </p>
        </section>

        <section class="about-card about-overview-panel content-body">
          <section class="about-section-block">
            <h3 class="about-section-title">What It Can Do</h3>
            <ul class="about-points">
              <li>Set up repeatable jobs for operational tasks that need to happen again and again.</li>
              <li>Run those jobs now or schedule them for later on a recurring cadence.</li>
              <li>Keep logs, outputs, and status history so users can see what happened.</li>
              <li>Notify owners when a run finishes or fails.</li>
            </ul>
          </section>

          <hr class="content-rule">

          <section class="about-section-block">
            <h3 class="about-section-title">Main Components</h3>
            <ul class="about-points">
              <li><strong>Jobs</strong>: reusable workflows that describe the work to be done.</li>
              <li><strong>Runs</strong>: each execution of a job, with timing, results, and logs.</li>
              <li><strong>Layouts and Tables</strong>: imported spreadsheet-style data managed inside the system.</li>
              <li><strong>Engines</strong>: the different ways Versa can carry out a task behind the scenes.</li>
            </ul>
          </section>

          <hr class="content-rule">

          <section class="about-section-block">
            <h3 class="about-section-title">How It Helps</h3>
            <ul class="about-points">
              <li>Reduces repetitive manual work by turning it into a managed routine.</li>
              <li>Improves consistency because the same process can run the same way every time.</li>
              <li>Gives visibility into ownership, timing, and outcomes.</li>
              <li>Makes recurring work easier to maintain as teams grow or responsibilities change.</li>
            </ul>
          </section>
        </section>

        <section class="about-card about-flow-card content-body">
          <h3 class="about-section-title">How Recurring Tasks Work</h3>
          <div class="about-flow">
            <div class="about-step content-body">
              <span class="about-step-number">1</span>
              <div>
                <strong>Create a job</strong>
                <p>Define the process once, including the steps that should happen in order.</p>
              </div>
            </div>
            <div class="about-step content-body">
              <span class="about-step-number">2</span>
              <div>
                <strong>Choose a schedule</strong>
                <p>Run it immediately or set it to repeat every few minutes, hours, days, or weeks.</p>
              </div>
            </div>
            <div class="about-step content-body">
              <span class="about-step-number">3</span>
              <div>
                <strong>Monitor the run</strong>
                <p>See progress, review logs, and understand whether the work finished successfully.</p>
              </div>
            </div>
            <div class="about-step content-body">
              <span class="about-step-number">4</span>
              <div>
                <strong>Review and improve</strong>
                <p>Use the history of runs to troubleshoot issues and refine the process over time.</p>
              </div>
            </div>
          </div>
        </section>
      </div>
      ${authActions}
    </div>
  `;
}

function initializeAboutPages() {
  const authAbout = document.getElementById('about-auth');
  const appAbout = document.getElementById('about-page');
  if (authAbout) {
    authAbout.innerHTML = getVersaAboutMarkup({ auth: true });
  }
  if (appAbout) {
    appAbout.innerHTML = getVersaAboutMarkup({ app: true });
  }
}

function showAboutVersa() {
  const appVisible = document.getElementById('app').style.display !== 'none';
  if (appVisible) {
    showPage('about-page');
    document.querySelectorAll('.menu-item').forEach(item => item.classList.remove('active'));
    return;
  }

  const loginTile = document.getElementById('login-tile');
  const signupTile = document.getElementById('signup-tile');
  const publicLanding = document.getElementById('public-landing');
  const aboutTile = document.getElementById('about-auth');
  if (publicLanding) publicLanding.style.display = 'none';
  if (loginTile) loginTile.style.display = 'none';
  if (signupTile) signupTile.style.display = 'none';
  if (aboutTile) aboutTile.style.display = 'block';
}

function showPublicHome() {
  const appVisible = document.getElementById('app').style.display !== 'none';
  if (appVisible) {
    if (document.body.classList.contains('public-help-mode')) {
      showPublicLanding();
      return;
    }
    showAboutVersa();
    return;
  }
  showPublicLanding();
}

function emitComponentEvent(target, eventName, detail) {
  if (!target) return;
  target.dispatchEvent(new CustomEvent(eventName, { detail, bubbles: true }));
}

function emitComponentError(name, message, error, context) {
  const host = document.querySelector(`[data-component="${name}"]`);
  const detail = {
    name,
    message,
    error: error ? String(error) : undefined,
    context: context || null
  };
  emitComponentEvent(host, 'component-error', detail);
}

async function logClientError(detail) {
  const payload = {
    level: 'error',
    message: detail.message || 'Component error',
    component: detail.name || 'unknown',
    context: detail.context || null,
    error: detail.error || null
  };
  console.error(`[Component Error] ${payload.component}: ${payload.message}`, payload);
  try {
    await post('/api/client-logs', payload, { allowUnauthorized: true });
  } catch (err) {
    console.warn('Failed to send client log:', err);
  }
}

document.addEventListener('component-error', (event) => {
  const detail = event.detail || {};
  showDashboardErrorBanner(detail.message || `Component error in ${detail.name || 'unknown'}`);
  logClientError(detail);
});

async function loadAppMeta() {
  try {
    const meta = await fetch('/api/app-meta', { cache: 'no-store' }).then((res) => {
      if (!res.ok) throw new Error(`Failed to load app metadata: ${res.status}`);
      return res.json();
    });
    const versionLabel = document.getElementById('app-version-label');
    if (versionLabel && meta?.version) {
      versionLabel.textContent = `v${meta.version}`;
    }
  } catch (error) {
    console.warn('Could not load app metadata:', error);
  }
}

function bindOnce(element, key, bindFn) {
  if (!element) return;
  if (element.dataset[key]) return;
  element.dataset[key] = 'true';
  bindFn(element);
}

function setupAdditionalRecipientsInput() {
  const input = document.getElementById('jobAdditionalRecipientsInput');
  bindOnce(input, 'recipientsBound', (el) => {
    el.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' || event.key === ',' || event.key === ';') {
        event.preventDefault();
        addRecipientsFromInput();
      }
    });
    el.addEventListener('blur', () => {
      addRecipientsFromInput();
    });
  });
}

function setupJobFieldSync() {
  const jobDesc = document.getElementById('jobDescription');
  const jobOwner = document.getElementById('jobOwner');
  const jobName = document.getElementById('jobName');

  bindOnce(jobDesc, 'jobDescBound', (el) => {
    el.addEventListener('input', () => {
      currentJob.description = el.value;
    });
  });

  bindOnce(jobOwner, 'jobOwnerBound', (el) => {
    el.addEventListener('input', () => {
      currentJob.owner = el.value;
    });
  });

  bindOnce(jobName, 'jobNameBound', (el) => {
    el.addEventListener('input', () => {
      currentJob.name = el.value;
    });
  });
}

function setupRunScheduleControls() {
  const scheduleLaterCheckbox = document.getElementById('schedule-later');
  bindOnce(scheduleLaterCheckbox, 'scheduleLaterBound', (el) => {
    el.addEventListener('change', (e) => {
      const container = document.getElementById('schedule-datetime-container');
      if (container) {
        container.style.display = e.target.checked ? 'block' : 'none';
      }

      if (!e.target.checked) {
        const repeatEnabled = document.getElementById('repeat-enabled');
        const repeatOptions = document.getElementById('repeat-options-container');
        if (repeatEnabled) repeatEnabled.checked = false;
        if (repeatOptions) repeatOptions.style.display = 'none';
      }
    });
  });

  const repeatEnabledCheckbox = document.getElementById('repeat-enabled');
  bindOnce(repeatEnabledCheckbox, 'repeatEnabledBound', (el) => {
    el.addEventListener('change', (e) => {
      const container = document.getElementById('repeat-options-container');
      if (container) {
        container.style.display = e.target.checked ? 'block' : 'none';
      }
    });
  });

  const repeatValueInput = document.getElementById('repeat-value');
  bindOnce(repeatValueInput, 'repeatValueBound', (el) => {
    el.addEventListener('input', () => {
      const value = parseInt(el.value, 10);
      if (!value || value < 1) {
        el.value = '1';
      }
    });
  });
}

function setupExcelUploadDragDrop() {
  const dropZone = document.getElementById('drop-zone');
  bindOnce(dropZone, 'dropZoneBound', (el) => {
    const preventDefaults = (event) => {
      event.preventDefault();
      event.stopPropagation();
    };

    ['dragenter', 'dragover', 'dragleave', 'drop'].forEach(eventName => {
      el.addEventListener(eventName, preventDefaults, false);
    });

    ['dragenter', 'dragover'].forEach(eventName => {
      el.addEventListener(eventName, () => {
        el.style.borderColor = '#4CAF50';
        el.style.background = '#e8f5e9';
      }, false);
    });

    ['dragleave', 'drop'].forEach(eventName => {
      el.addEventListener(eventName, () => {
        el.style.borderColor = '#ccc';
        el.style.background = '#f9f9f9';
      }, false);
    });

    el.addEventListener('drop', (event) => {
      const files = event.dataTransfer.files;
      if (files.length > 0) {
        const fileInput = document.getElementById('excel-file-input');
        if (fileInput) {
          fileInput.files = files;
          handleFileSelect({ target: fileInput });
        }
      }
    }, false);
  });
}

const componentInit = {
  jobs: () => {
    setupAdditionalRecipientsInput();
    setupJobFieldSync();
  },
  runs: () => {
    setupRunScheduleControls();
  },
  layouts: () => {
    setupExcelUploadDragDrop();
  },
  help: () => {
    initializeHelp();
  },
  'ui-flows-beta': () => {
    initializeUIFlowsBeta();
  },
};

function showDashboardErrorBanner(message) {
  const container = document.getElementById('dashboard-banner-container');
  if (!container) return;

  const banner = document.createElement('div');
  banner.className = 'dashboard-banner';

  const text = document.createElement('div');
  text.className = 'dashboard-banner-text';
  text.textContent = message;

  const closeBtn = document.createElement('button');
  closeBtn.className = 'dashboard-banner-close';
  closeBtn.type = 'button';
  closeBtn.innerHTML = '&times;';
  closeBtn.addEventListener('click', () => banner.remove());

  banner.appendChild(text);
  banner.appendChild(closeBtn);
  container.appendChild(banner);
}

async function loadUiComponent(name, path) {
  const host = document.querySelector(`[data-component="${name}"]`);
  if (!host) return;

  emitComponentEvent(host, 'loading', { name });
  try {
    const response = await fetch(path, { cache: 'no-store' });
    if (!response.ok) {
      throw new Error(`Failed to load ${name}: ${response.status}`);
    }
    const html = await response.text();
    host.innerHTML = html;
    host.dataset.componentLoaded = 'true';
    if (componentInit[name]) {
      bindOnce(host, 'componentInit', () => componentInit[name]());
    }
    emitComponentEvent(host, 'loaded', { name });
  } catch (error) {
    host.dataset.componentLoaded = 'error';
    emitComponentEvent(host, 'loaded', { name, error: error.message });
    emitComponentError(name, `Failed to load ${name} component: ${error.message}`, error);
  }
}

function loadUiComponents() {
  const tasks = Object.entries(uiComponentMap).map(([name, path]) => loadUiComponent(name, path));
  return Promise.allSettled(tasks);
}

async function ensureComponentLoaded(name) {
  const host = document.querySelector(`[data-component="${name}"]`);
  if (!host) return;
  if (host.dataset.componentLoaded === 'true') return;
  if (!uiComponentPromises[name]) {
    uiComponentPromises[name] = loadUiComponent(name, uiComponentMap[name]);
  }
  await uiComponentPromises[name];
}

function getHelpDocById(docId) {
  return helpState.index.find((doc) => doc.id === docId) || helpDocs.find((doc) => doc.id === docId) || helpDocs[0];
}

function getHelpDocIdFromHref(href) {
  if (!href) return null;
  const normalizedHref = String(href).trim();
  const match = helpDocs.find((doc) =>
    normalizedHref === doc.path ||
    normalizedHref === doc.path.replace('/docs/user/', '') ||
    normalizedHref === doc.path.split('/').pop()
  );
  return match ? match.id : null;
}

async function loadHelpIndex() {
  if (helpState.indexLoaded) {
    return helpState.index;
  }
  const payload = await get('/api/help/index');
  helpState.index = Array.isArray(payload?.docs) && payload.docs.length > 0 ? payload.docs : helpDocs.map((doc) => ({ ...doc, url: doc.path, sections: [] }));
  helpState.indexLoaded = true;
  return helpState.index;
}

function renderHelpInlineMarkdown(text) {
  let html = escapeHtml(text);
  html = html.replace(/\[([^\]]+)\]\(([^)]+)\)/g, (_, label, href) => {
    const docId = getHelpDocIdFromHref(href);
    if (docId) {
      return `<a href="#" class="help-link" data-help-doc="${escapeHtml(docId)}">${escapeHtml(label)}</a>`;
    }
    return `<a href="${escapeHtml(href)}" class="help-link" target="_blank" rel="noopener noreferrer">${escapeHtml(label)}</a>`;
  });
  html = html.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  html = html.replace(/`([^`]+)`/g, '<code>$1</code>');
  return html;
}

function renderHelpMarkdown(markdown) {
  const lines = String(markdown || '').replace(/\r\n/g, '\n').split('\n');
  const html = [];
  let index = 0;
  let firstHeadingRendered = false;
  let leadParagraphRendered = false;

  function isMarkdownBlockStart(value) {
    return (
      !value ||
      value.startsWith('```') ||
      /^(#{1,4})\s+/.test(value) ||
      /^[-*]\s+/.test(value) ||
      /^\d+\.\s+/.test(value) ||
      /^>\s+/.test(value) ||
      /^([-*_])\1{2,}\s*$/.test(value) ||
      /^\|.*\|\s*$/.test(value)
    );
  }

  function renderTable(startIndex) {
    const headerLine = lines[startIndex]?.trim();
    const separatorLine = lines[startIndex + 1]?.trim();
    if (!headerLine || !separatorLine) {
      return null;
    }
    if (!/^\|.*\|\s*$/.test(headerLine) || !/^\|\s*[-:| ]+\|\s*$/.test(separatorLine)) {
      return null;
    }

    const parseCells = (line) =>
      line
        .trim()
        .replace(/^\|/, '')
        .replace(/\|$/, '')
        .split('|')
        .map((cell) => renderHelpInlineMarkdown(cell.trim()));

    const headers = parseCells(headerLine);
    const rows = [];
    let cursor = startIndex + 2;
    while (cursor < lines.length && /^\|.*\|\s*$/.test(lines[cursor].trim())) {
      rows.push(parseCells(lines[cursor]));
      cursor += 1;
    }

    return {
      nextIndex: cursor,
      html: `
        <div class="content-table-wrap">
          <table class="content-table">
            <thead><tr>${headers.map((cell) => `<th>${cell}</th>`).join('')}</tr></thead>
            <tbody>
              ${rows.map((row) => `<tr>${row.map((cell) => `<td>${cell}</td>`).join('')}</tr>`).join('')}
            </tbody>
          </table>
        </div>
      `,
    };
  }

  while (index < lines.length) {
    const line = lines[index];
    const trimmed = line.trim();

    if (!trimmed) {
      index += 1;
      continue;
    }

    if (trimmed.startsWith('```')) {
      const codeLines = [];
      const language = trimmed.slice(3).trim();
      index += 1;
      while (index < lines.length && !lines[index].trim().startsWith('```')) {
        codeLines.push(lines[index]);
        index += 1;
      }
      index += 1;
      html.push(`
        <div class="content-code-block">
          ${language ? `<div class="content-code-label">${escapeHtml(language)}</div>` : ''}
          <pre><code>${escapeHtml(codeLines.join('\n'))}</code></pre>
        </div>
      `);
      continue;
    }

    if (/^([-*_])\1{2,}\s*$/.test(trimmed)) {
      html.push('<hr class="content-rule">');
      index += 1;
      continue;
    }

    const headingMatch = trimmed.match(/^(#{1,4})\s+(.*)$/);
    if (headingMatch) {
      const level = Math.min(4, headingMatch[1].length + 1);
      let className = '';
      if (!firstHeadingRendered) {
        className = ' class="content-title"';
        firstHeadingRendered = true;
      } else if (level === 3) {
        className = ' class="content-section-title"';
      } else if (level === 4) {
        className = ' class="content-subsection-title"';
      }
      html.push(`<h${level}${className}>${renderHelpInlineMarkdown(headingMatch[2])}</h${level}>`);
      index += 1;
      continue;
    }

    const table = renderTable(index);
    if (table) {
      html.push(table.html);
      index = table.nextIndex;
      continue;
    }

    if (/^[-*]\s+/.test(trimmed)) {
      const items = [];
      while (index < lines.length && /^[-*]\s+/.test(lines[index].trim())) {
        items.push(`<li>${renderHelpInlineMarkdown(lines[index].trim().replace(/^[-*]\s+/, ''))}</li>`);
        index += 1;
      }
      html.push(`<ul>${items.join('')}</ul>`);
      continue;
    }

    if (/^\d+\.\s+/.test(trimmed)) {
      const items = [];
      while (index < lines.length && /^\d+\.\s+/.test(lines[index].trim())) {
        items.push(`<li>${renderHelpInlineMarkdown(lines[index].trim().replace(/^\d+\.\s+/, ''))}</li>`);
        index += 1;
      }
      html.push(`<ol>${items.join('')}</ol>`);
      continue;
    }

    if (/^>\s+/.test(trimmed)) {
      const quoteLines = [];
      while (index < lines.length && /^>\s+/.test(lines[index].trim())) {
        quoteLines.push(lines[index].trim().replace(/^>\s+/, ''));
        index += 1;
      }
      html.push(`<div class="content-callout"><p>${renderHelpInlineMarkdown(quoteLines.join(' '))}</p></div>`);
      continue;
    }

    const paragraphLines = [];
    while (index < lines.length) {
      const paragraphLine = lines[index];
      const paragraphTrimmed = paragraphLine.trim();
      if (isMarkdownBlockStart(paragraphTrimmed)) {
        break;
      }
      paragraphLines.push(paragraphTrimmed);
      index += 1;
    }
    if (paragraphLines.length > 0) {
      const paragraphClass = firstHeadingRendered && !leadParagraphRendered ? ' class="content-lead"' : '';
      html.push(`<p${paragraphClass}>${renderHelpInlineMarkdown(paragraphLines.join(' '))}</p>`);
      if (firstHeadingRendered && !leadParagraphRendered) {
        leadParagraphRendered = true;
      }
    } else {
      index += 1;
    }
  }

  return html.join('');
}

function getHelpTileIcon(groupName) {
  const icons = {
    'Start Here': `
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="M12 3l8 7v10a1 1 0 01-1 1h-4v-6H9v6H5a1 1 0 01-1-1V10l8-7z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>
      </svg>
    `,
    'Core Workflows': `
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <rect x="4" y="5" width="6" height="6" rx="1.5" fill="none" stroke="currentColor" stroke-width="1.8"/>
        <rect x="14" y="5" width="6" height="6" rx="1.5" fill="none" stroke="currentColor" stroke-width="1.8"/>
        <rect x="9" y="13" width="6" height="6" rx="1.5" fill="none" stroke="currentColor" stroke-width="1.8"/>
        <path d="M10 8h4M12 11v2" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>
      </svg>
    `,
    Troubleshooting: `
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" stroke-width="1.8"/>
        <path d="M9.75 9a2.25 2.25 0 114.2 1.15c-.34.62-.92 1-1.41 1.39-.64.5-1.04.86-1.04 1.71v.25" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>
        <circle cx="12" cy="17" r="1" fill="currentColor"/>
      </svg>
    `,
    'Case Studies': `
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <rect x="4" y="4" width="16" height="16" rx="2" fill="none" stroke="currentColor" stroke-width="1.8"/>
        <path d="M8 8h8M8 12h8M8 16h5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>
        <path d="M15.5 14.5l1.25 1.25 2.75-3.25" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>
      </svg>
    `,
  };
  return icons[groupName] || '';
}

function renderHelpTiles() {
  const tiles = document.getElementById('help-tiles');
  if (!tiles) return;

  const docs = helpState.index.length > 0 ? helpState.index : helpDocs;
  const groups = [];
  docs.forEach((doc) => {
    let group = groups.find((entry) => entry.name === doc.group);
    if (!group) {
      group = { name: doc.group, docs: [] };
      groups.push(group);
    }
    group.docs.push(doc);
  });

  tiles.innerHTML = groups.map((group) => `
    <section class="help-tile">
      <div class="help-tile-heading">
        <span class="help-tile-heading-icon">${getHelpTileIcon(group.name)}</span>
        <span>${escapeHtml(group.name)}</span>
      </div>
      <div class="help-tile-links">
      ${group.docs.map((doc) => `
        <button
          type="button"
          class="help-tile-link${doc.id === helpState.activeDocId ? ' active' : ''}"
          data-help-doc="${escapeHtml(doc.id)}"
        >${escapeHtml(doc.title)}</button>
      `).join('')}
      </div>
    </section>
  `).join('');
}

function renderHelpLoading(message) {
  const article = document.getElementById('help-article');
  if (!article) return;
  article.style.display = 'block';
  article.innerHTML = `<div class="help-loading">${escapeHtml(message)}</div>`;
}

function clearHelpArticleHighlights(root) {
  if (!root) return;
  root.querySelectorAll('mark.help-highlight').forEach((mark) => {
    const textNode = document.createTextNode(mark.textContent || '');
    mark.replaceWith(textNode);
  });
  root.normalize();
}

function highlightHelpArticle(term) {
  const article = document.getElementById('help-article');
  if (!article) return;

  const shell = article.querySelector('.help-article-shell');
  if (!shell) return;

  clearHelpArticleHighlights(shell);

  const normalizedTerm = String(term || '').trim();
  if (!normalizedTerm) return;

  const escapedTerm = normalizedTerm.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const matcher = new RegExp(escapedTerm, 'gi');
  const walker = document.createTreeWalker(shell, NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      const parent = node.parentElement;
      if (!parent) return NodeFilter.FILTER_REJECT;
      if (parent.closest('pre, code, mark')) return NodeFilter.FILTER_REJECT;
      if (!node.nodeValue || !node.nodeValue.trim()) return NodeFilter.FILTER_REJECT;
      return matcher.test(node.nodeValue) ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT;
    },
  });

  const textNodes = [];
  let currentNode = walker.nextNode();
  while (currentNode) {
    textNodes.push(currentNode);
    currentNode = walker.nextNode();
  }

  textNodes.forEach((node) => {
    const text = node.nodeValue || '';
    matcher.lastIndex = 0;
    if (!matcher.test(text)) return;

    const fragment = document.createDocumentFragment();
    let lastIndex = 0;
    text.replace(matcher, (match, offset) => {
      if (offset > lastIndex) {
        fragment.appendChild(document.createTextNode(text.slice(lastIndex, offset)));
      }
      const mark = document.createElement('mark');
      mark.className = 'help-highlight';
      mark.textContent = match;
      fragment.appendChild(mark);
      lastIndex = offset + match.length;
      return match;
    });

    if (lastIndex < text.length) {
      fragment.appendChild(document.createTextNode(text.slice(lastIndex)));
    }

    node.parentNode.replaceChild(fragment, node);
  });

  const firstHighlight = shell.querySelector('mark.help-highlight');
  if (firstHighlight) {
    firstHighlight.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }
}

function renderHelpSearchResults() {
  const resultsEl = document.getElementById('help-search-results');
  if (!resultsEl) return;

  const query = helpState.search.trim().toLowerCase();
  if (!query) {
    resultsEl.style.display = 'none';
    resultsEl.innerHTML = '';
    return;
  }

  const docs = helpState.index.length > 0 ? helpState.index : helpDocs;
  const matches = [];
  docs.forEach((doc) => {
    if (doc.title.toLowerCase().includes(query)) {
      matches.push({ type: 'article', label: doc.title, meta: doc.group, docId: doc.id });
    }
    (doc.sections || []).forEach((sectionTitle) => {
      if (String(sectionTitle).toLowerCase().includes(query)) {
        matches.push({ type: 'section', label: sectionTitle, meta: doc.title, docId: doc.id });
      }
    });
  });

  if (matches.length === 0) {
    resultsEl.style.display = 'block';
    resultsEl.innerHTML = '<div class="help-search-empty">No matches found.</div>';
    return;
  }

  resultsEl.style.display = 'block';
  resultsEl.innerHTML = matches.slice(0, 12).map((match) => `
    <button type="button" class="help-search-result" data-help-doc="${escapeHtml(match.docId)}">
      <span class="help-search-result-label">${escapeHtml(match.label)}</span>
      <span class="help-search-result-meta">${escapeHtml(match.meta)}</span>
    </button>
  `).join('');
}

async function loadHelpDoc(docId) {
  const doc = getHelpDocById(docId);
  helpState.activeDocId = doc.id;
  renderHelpTiles();
  renderHelpLoading('Loading article...');

  try {
    let markdown = helpState.cache.get(doc.id);
    if (!markdown) {
      const response = await fetch(doc.url || doc.path, { cache: 'no-store' });
      if (!response.ok) {
        throw new Error(`Failed to load help article: ${response.status}`);
      }
      markdown = await response.text();
      helpState.cache.set(doc.id, markdown);
    }

    const article = document.getElementById('help-article');
    if (!article) return;
    article.style.display = 'block';
    article.innerHTML = `
      <div class="help-article-shell">
        <div class="help-article-header">
          <div class="help-breadcrumb">Help / ${escapeHtml(doc.group)}</div>
        </div>
        <div class="help-article-body content-body">
          ${renderHelpMarkdown(markdown)}
        </div>
      </div>
    `;
    highlightHelpArticle(helpState.search);
  } catch (error) {
    const article = document.getElementById('help-article');
    if (!article) return;
    article.innerHTML = `<div class="help-error">Failed to load help article: ${escapeHtml(error.message || 'Unknown error')}</div>`;
  }
}

function initializeHelp() {
  const searchInput = document.getElementById('help-search');
  if (searchInput && !searchInput.dataset.bound) {
    searchInput.dataset.bound = 'true';
    searchInput.addEventListener('input', (event) => {
      helpState.search = event.target.value || '';
      renderHelpSearchResults();
    });
  }

  const tiles = document.getElementById('help-tiles');
  if (tiles && !tiles.dataset.bound) {
    tiles.dataset.bound = 'true';
    tiles.addEventListener('click', (event) => {
      const button = event.target.closest('[data-help-doc]');
      if (!button) return;
      const docId = button.getAttribute('data-help-doc');
      if (!docId) return;
      loadHelpDoc(docId);
    });
  }

  const results = document.getElementById('help-search-results');
  if (results && !results.dataset.bound) {
    results.dataset.bound = 'true';
    results.addEventListener('click', (event) => {
      const button = event.target.closest('[data-help-doc]');
      if (!button) return;
      const docId = button.getAttribute('data-help-doc');
      if (!docId) return;
      loadHelpDoc(docId);
    });
  }

  const article = document.getElementById('help-article');
  if (article && !article.dataset.bound) {
    article.dataset.bound = 'true';
    article.addEventListener('click', (event) => {
      const link = event.target.closest('[data-help-doc]');
      if (!link) return;
      event.preventDefault();
      const docId = link.getAttribute('data-help-doc');
      if (docId) {
        loadHelpDoc(docId);
      }
    });
  }

  renderHelpTiles();
  renderHelpSearchResults();
}

// Load grid page size from settings
async function loadGridPageSize() {
  try {
    const setting = await get('/api/settings/public/GRID_PAGE_SIZE');
    if (setting && setting.value) {
      const size = parseInt(setting.value);
      if (size > 0 && size <= 500) {
        gridPageSize = size;
      }
    }
  } catch (error) {
    console.warn('Could not load GRID_PAGE_SIZE setting, using default:', error);
  }
}

document.addEventListener('DOMContentLoaded', () => {
  initializeAboutPages();
  loadAppMeta();
  loadUiComponents();
  if (componentInit.jobs) {
    componentInit.jobs();
  }
});

// Check if current user is admin
function isAdmin() {
  return currentUser && currentUser.admin === 1;
}

// Show restricted access modal
function showRestrictedModal() {
  ensureComponentLoaded('shell').then(() => {
    const modal = document.getElementById('restricted-modal');
    if (!modal) return;
    modal.style.display = 'flex';
  });
}

// Close restricted modal
function closeRestrictedModal() {
  const modal = document.getElementById('restricted-modal');
  modal.style.display = 'none';
}

// Require admin access - returns true if admin, shows modal if not
function requireAdmin(action) {
  if (!isAdmin()) {
    console.warn(`[Access Control] ${action} requires admin privileges`);
    showRestrictedModal();
    return false;
  }
  return true;
}

async function post(url, data, options = {}) {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data)
  });
  if (res.status === 401) {
    if (!options.allowUnauthorized) {
      showAuth();
      throw new Error('Unauthorized - please log in');
    }
  }
  return res.json();
}

async function postWithStatus(url, data, options = {}) {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data)
  });
  if (res.status === 401) {
    if (!options.allowUnauthorized) {
      showAuth();
      throw new Error('Unauthorized - please log in');
    }
  }
  return {
    status: res.status,
    body: await res.json()
  };
}

async function putWithStatus(url, data) {
  const res = await fetch(url, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data)
  });
  if (res.status === 401) {
    showAuth();
    throw new Error('Unauthorized - please log in');
  }
  return {
    status: res.status,
    body: await res.json()
  };
}

async function put(url, data) {
  const res = await fetch(url, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data)
  });
  if (res.status === 401) {
    showAuth();
    throw new Error('Unauthorized - please log in');
  }
  return res.json();
}

async function del(url) {
  const res = await fetch(url, {
    method: 'DELETE'
  });
  if (res.status === 401) {
    showAuth();
    throw new Error('Unauthorized - please log in');
  }
  return res.json();
}

async function get(url) {
  const res = await fetch(url);
  if (res.status === 401) {
    showAuth();
    throw new Error('Unauthorized - please log in');
  }
  return res.json();
}

function formatEpochDate(epoch) {
  if (!epoch) return '';
  const date = new Date(epoch * 1000);
  const yyyy = date.getFullYear();
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  const dd = String(date.getDate()).padStart(2, '0');
  const hh = String(date.getHours()).padStart(2, '0');
  const min = String(date.getMinutes()).padStart(2, '0');
  const ss = String(date.getSeconds()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd} ${hh}:${min}:${ss}`;
}

function showSignup() {
  const publicLanding = document.getElementById('public-landing');
  if (publicLanding) publicLanding.style.display = 'none';
  document.getElementById('login-tile').style.display = 'none';
  document.getElementById('signup-tile').style.display = 'block';
  document.getElementById('change-password-tile').style.display = 'none';
  document.getElementById('about-auth').style.display = 'none';
  document.getElementById('login-error-message').textContent = '';
  document.getElementById('login-success-message').textContent = '';
}

function showLogin() {
  const publicLanding = document.getElementById('public-landing');
  if (publicLanding) publicLanding.style.display = 'none';
  document.getElementById('signup-tile').style.display = 'none';
  document.getElementById('login-tile').style.display = 'block';
  document.getElementById('change-password-tile').style.display = 'none';
  document.getElementById('about-auth').style.display = 'none';
  document.getElementById('signup-error-message').textContent = '';
  toggleChangePasswordLink();
}

function showPublicLanding() {
  document.body.classList.remove('public-help-mode');
  document.getElementById('auth').style.display = 'flex';
  document.getElementById('app').style.display = 'none';
  const publicLanding = document.getElementById('public-landing');
  if (publicLanding) publicLanding.style.display = 'flex';
  document.getElementById('login-tile').style.display = 'none';
  document.getElementById('signup-tile').style.display = 'none';
  document.getElementById('change-password-tile').style.display = 'none';
  document.getElementById('about-auth').style.display = 'none';
  document.getElementById('login-error-message').textContent = '';
  document.getElementById('login-success-message').textContent = '';
  document.getElementById('signup-error-message').textContent = '';
  document.getElementById('change-password-error-message').textContent = '';
}

async function showPublicHelp(docId = null) {
  document.body.classList.add('public-help-mode');
  document.getElementById('auth').style.display = 'none';
  document.getElementById('app').style.display = 'flex';
  await showHelp(docId || 'overview');
}

function toggleChangePasswordLink() {
  const username = document.getElementById('login-username').value.trim();
  const linkRow = document.getElementById('change-password-link-row');
  if (!linkRow) return;
  linkRow.style.display = username ? 'block' : 'none';
}

function showChangePassword() {
  const loginUsername = document.getElementById('login-username').value.trim();
  if (!loginUsername) return;
  const publicLanding = document.getElementById('public-landing');
  if (publicLanding) publicLanding.style.display = 'none';
  document.getElementById('login-tile').style.display = 'none';
  document.getElementById('signup-tile').style.display = 'none';
  document.getElementById('about-auth').style.display = 'none';
  document.getElementById('change-password-tile').style.display = 'block';
  document.getElementById('change-password-username').value = loginUsername;
  document.getElementById('change-password-current').value = '';
  document.getElementById('change-password-new').value = '';
  document.getElementById('change-password-confirm').value = '';
  document.getElementById('change-password-error-message').textContent = '';
  document.getElementById('login-success-message').textContent = '';
}

function showAuth() {
  if (typeof stopUIFlowsBetaPolling === 'function') {
    stopUIFlowsBetaPolling();
  }
  document.getElementById('auth').style.display = 'flex';
  document.getElementById('app').style.display = 'none';
  showPublicLanding();
}

function getPasswordToggleSvg(isVisible) {
  if (isVisible) {
    return '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/><line x1="1" y1="1" x2="23" y2="23" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  }
  return '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/><circle cx="12" cy="12" r="3" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
}

function togglePasswordVisibility(inputId, button) {
  const input = document.getElementById(inputId);
  if (input.type === 'password') {
    input.type = 'text';
    button.innerHTML = getPasswordToggleSvg(true);
  } else {
    input.type = 'password';
    button.innerHTML = getPasswordToggleSvg(false);
  }
}

async function getPasswordChangePublicKey() {
  if (!passwordChangeKeyPromise) {
    passwordChangeKeyPromise = get('/api/auth/password-key').then((data) => data.publicKey);
  }
  return passwordChangeKeyPromise;
}

function pemToArrayBuffer(pem) {
  const base64 = pem.replace(/-----BEGIN PUBLIC KEY-----|-----END PUBLIC KEY-----|\s+/g, '');
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes.buffer;
}

async function encryptPasswordForTransport(value) {
  const publicKeyPem = await getPasswordChangePublicKey();
  const key = await window.crypto.subtle.importKey(
    'spki',
    pemToArrayBuffer(publicKeyPem),
    { name: 'RSA-OAEP', hash: 'SHA-256' },
    false,
    ['encrypt']
  );

  const encrypted = await window.crypto.subtle.encrypt(
    { name: 'RSA-OAEP' },
    key,
    new TextEncoder().encode(value)
  );

  const bytes = new Uint8Array(encrypted);
  let binary = '';
  bytes.forEach((byte) => {
    binary += String.fromCharCode(byte);
  });
  return btoa(binary);
}

function toggleSidebar() {
  const sidebar = document.querySelector('.sidebar');
  if (sidebar.classList.contains('collapsed')) {
    sidebar.classList.remove('collapsed');
  } else {
    sidebar.classList.add('collapsed');
  }
}

// Initialize sidebar state based on screen size
function initializeSidebar() {
  const sidebar = document.querySelector('.sidebar');
  if (window.innerWidth <= 768) {
    sidebar.classList.add('collapsed');
  }
}

// Handle window resize to auto-collapse on mobile
window.addEventListener('resize', () => {
  const sidebar = document.querySelector('.sidebar');
  if (window.innerWidth <= 768 && !sidebar.classList.contains('collapsed')) {
    sidebar.classList.add('collapsed');
  }
});

function showPage(pageId) {
  const pages = document.querySelectorAll('.page');
  pages.forEach(page => page.style.display = 'none');
  document.getElementById(pageId).style.display = 'block';

  // Clear dashboard interval when navigating away
  if (pageId !== 'dashboard' && dashboardInterval) {
    clearInterval(dashboardInterval);
    dashboardInterval = null;
  }
  if (pageId !== 'dashboard' && connectedUsersInterval) {
    clearInterval(connectedUsersInterval);
    connectedUsersInterval = null;
  }

  // Clear runs interval when navigating away
  if (pageId !== 'runs-page' && window.runsInterval) {
    clearInterval(window.runsInterval);
    window.runsInterval = null;
  }
}

let dashboardInterval = null;
let connectedUsersInterval = null;

function showDashboard() {
  showPage('dashboard');
  loadDashboardCharts();
  updateConnectedUsersCount();
  setupChartPillHandlers();

  // Clear existing interval if any
  if (dashboardInterval) {
    clearInterval(dashboardInterval);
  }
  if (connectedUsersInterval) {
    clearInterval(connectedUsersInterval);
  }

  // Auto-refresh every 5 minutes
  dashboardInterval = setInterval(() => {
    loadDashboardCharts();
  }, 300000); // 300000ms = 5 minutes

  // Quasi-live connected users count
  connectedUsersInterval = setInterval(() => {
    updateConnectedUsersCount();
  }, 10000); // 10 seconds
}

let usersChart = null;
let jobsChart = null;
let runsPerDayChart = null;

function applyDashboardRange(days) {
  const chartTypes = ['users', 'jobs', 'runs', 'runs-per-day'];
  chartTypes.forEach((chartType) => {
    const pills = document.querySelectorAll(`.pill-btn[data-chart="${chartType}"]`);
    pills.forEach((pill) => {
      if (pill.dataset.days === String(days)) {
        pill.classList.add('active');
      } else {
        pill.classList.remove('active');
      }
    });
  });

  loadUsersChart(days);
  loadJobsChart(days);
  loadRunsCount(days);
  loadRunsPerDay(days);
}

function setupChartPillHandlers() {
  const pillBtns = document.querySelectorAll('.pill-btn');
  pillBtns.forEach(btn => {
    if (btn.dataset.dashboardBound) return;
    btn.dataset.dashboardBound = 'true';
    btn.addEventListener('click', function () {
      const days = this.dataset.days;
      const event = new CustomEvent('dashboard-range-change', { detail: { days } });
      document.dispatchEvent(event);
    });
  });
}

document.addEventListener('dashboard-range-change', (event) => {
  const days = event?.detail?.days || 7;
  applyDashboardRange(days);
});

async function loadDashboardCharts() {
  const usersDays = document.querySelector('.pill-btn[data-chart="users"].active')?.dataset.days || 7;
  const jobsDays = document.querySelector('.pill-btn[data-chart="jobs"].active')?.dataset.days || 7;
  const runsDays = document.querySelector('.pill-btn[data-chart="runs"].active')?.dataset.days || 7;
  const runsPerDayDays = document.querySelector('.pill-btn[data-chart="runs-per-day"].active')?.dataset.days || 7;

  await loadUsersChart(usersDays);
  await loadJobsChart(jobsDays);
  await loadRunsCount(runsDays);
  await loadRunsPerDay(runsPerDayDays);
  await loadQueueStatus();
}

async function updateConnectedUsersCount() {
  try {
    const res = await fetch('/api/connected-users');
    const data = await res.json();
    document.getElementById('connected-users-count').textContent = data.count;
  } catch (err) {
    document.getElementById('connected-users-count').textContent = '0';
  }
}

async function loadQueueStatus() {
  try {
    const queueData = await get('/api/queue/status');
    document.getElementById('queue-count').textContent = queueData.totalRuns ?? queueData.totalTasks ?? 0;
  } catch (error) {
    console.error('Error loading queue status:', error);
    document.getElementById('queue-count').textContent = '0';
  }
}

async function loadUsersChart(days) {
  const usersData = await get(`/api/analytics/users?days=${days}`);
  renderUsersChart(usersData);
}

async function loadJobsChart(days) {
  const jobsData = await get(`/api/analytics/jobs?days=${days}`);
  renderJobsChart(jobsData);
}

async function loadRunsCount(days) {
  const runsData = await get(`/api/analytics/runs?days=${days}`);
  document.getElementById('total-runs-count').textContent = runsData.count;

  const statusData = await get(`/api/analytics/runs/status?days=${days}`);
  renderRunsStatusChart(statusData, runsData.count);
}

async function loadRunsPerDay(days) {
  const runsPerDayData = await get(`/api/analytics/runs-per-day?days=${days}`);
  renderRunsPerDayChart(runsPerDayData || []);
}

let runsStatusChart = null;

function renderRunsStatusChart(statusData, totalCount) {
  const statusColors = {
    scheduled: '#808080',
    started: '#007bff',
    running: '#0056b3',
    aborted: '#ffc107',
    finished: '#28a745',
    error: '#dc3545'
  };

  const statusOrder = ['scheduled', 'started', 'running', 'finished', 'error', 'aborted'];
  const statusCounts = {
    scheduled: 0,
    started: 0,
    running: 0,
    finished: 0,
    error: 0,
    aborted: 0
  };

  statusData.forEach(item => {
    if (statusCounts.hasOwnProperty(item.status)) {
      statusCounts[item.status] = item.count;
    }
  });

  const labels = [];
  const data = [];
  const colors = [];

  statusOrder.forEach(status => {
    const count = statusCounts[status];
    if (count > 0 || totalCount === 0) {
      labels.push(status.charAt(0).toUpperCase() + status.slice(1));
      data.push(count);
      colors.push(statusColors[status]);
    }
  });

  const ctx = document.getElementById('runs-status-chart').getContext('2d');

  if (runsStatusChart) {
    runsStatusChart.destroy();
  }

  runsStatusChart = new Chart(ctx, {
    type: 'pie',
    data: {
      labels: labels,
      datasets: [{
        data: data,
        backgroundColor: colors,
        borderWidth: 2,
        borderColor: '#fff'
      }]
    },
    options: {
      responsive: true,
      maintainAspectRatio: true,
      plugins: {
        legend: {
          display: false
        },
        tooltip: {
          callbacks: {
            label: function (context) {
              const label = context.label || '';
              const value = context.parsed || 0;
              const percentage = totalCount > 0 ? ((value / totalCount) * 100).toFixed(1) : 0;
              return `${label}: ${value} (${percentage}%)`;
            }
          }
        }
      }
    },
    plugins: [{
      afterDraw: function (chart) {
        const ctx = chart.ctx;
        const chartArea = chart.chartArea;
        const meta = chart.getDatasetMeta(0);

        ctx.save();
        ctx.font = '13px Arial';
        ctx.fillStyle = '#fff';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';

        meta.data.forEach((arc, index) => {
          const value = chart.data.datasets[0].data[index];
          const percentage = totalCount > 0 ? ((value / totalCount) * 100).toFixed(0) : 0;

          if (percentage > 5) {
            const centerPoint = arc.getCenterPoint();
            ctx.fillText(`${percentage}%`, centerPoint.x, centerPoint.y);
          }
        });

        ctx.restore();
      }
    }]
  });

  // Create custom legend
  const legendContainer = document.getElementById('runs-status-legend');
  legendContainer.innerHTML = '';

  statusOrder.forEach(status => {
    const count = statusCounts[status];
    const legendItem = document.createElement('div');
    legendItem.style.display = 'flex';
    legendItem.style.alignItems = 'center';
    legendItem.style.gap = '5px';

    const colorBox = document.createElement('div');
    colorBox.style.width = '8px';
    colorBox.style.height = '8px';
    colorBox.style.backgroundColor = statusColors[status];

    const labelText = document.createElement('span');
    labelText.textContent = `${status.charAt(0).toUpperCase() + status.slice(1)}: ${count}`;

    legendItem.appendChild(colorBox);
    legendItem.appendChild(labelText);
    legendContainer.appendChild(legendItem);
  });
}

function renderUsersChart(data) {
  const ctx = document.getElementById('users-chart').getContext('2d');

  if (usersChart) {
    usersChart.destroy();
  }

  usersChart = new Chart(ctx, {
    type: 'bar',
    data: {
      labels: data.map(d => d.date),
      datasets: [{
        label: 'Users Added',
        data: data.map(d => d.count),
        backgroundColor: 'rgba(54, 162, 235, 0.6)',
        borderColor: 'rgba(54, 162, 235, 1)',
        borderWidth: 1
      }]
    },
    options: {
      responsive: true,
      maintainAspectRatio: true,
      scales: {
        y: {
          beginAtZero: true,
          ticks: {
            stepSize: 1
          }
        }
      },
      plugins: {
        legend: {
          display: false
        }
      }
    }
  });

  // Add click handler directly to canvas
  ctx.canvas.onclick = () => {
    showUsers();
  };
}

function renderJobsChart(data) {
  const ctx = document.getElementById('jobs-chart').getContext('2d');

  if (jobsChart) {
    jobsChart.destroy();
  }

  jobsChart = new Chart(ctx, {
    type: 'bar',
    data: {
      labels: data.map(d => d.date),
      datasets: [{
        label: 'Jobs Added',
        data: data.map(d => d.count),
        backgroundColor: 'rgba(75, 192, 192, 0.6)',
        borderColor: 'rgba(75, 192, 192, 1)',
        borderWidth: 1
      }]
    },
    options: {
      responsive: true,
      maintainAspectRatio: true,
      scales: {
        y: {
          beginAtZero: true,
          ticks: {
            stepSize: 1
          }
        }
      },
      plugins: {
        legend: {
          display: false
        }
      }
    }
  });

  // Add click handler directly to canvas
  ctx.canvas.onclick = () => {
    showJobs();
  };
}

function renderRunsPerDayChart(data) {
  const ctx = document.getElementById('runs-per-day-chart').getContext('2d');

  if (runsPerDayChart) {
    runsPerDayChart.destroy();
  }

  runsPerDayChart = new Chart(ctx, {
    type: 'line',
    data: {
      labels: data.map(d => d.date),
      datasets: [{
        label: 'Runs per Day',
        data: data.map(d => d.count),
        borderColor: 'rgba(0, 123, 255, 0.8)',
        backgroundColor: 'rgba(0, 0, 0, 0)',
        borderWidth: 2,
        tension: 0.4,
        pointRadius: 2,
        pointHoverRadius: 4,
        fill: false
      }]
    },
    options: {
      responsive: true,
      maintainAspectRatio: true,
      scales: {
        y: {
          beginAtZero: true,
          ticks: {
            stepSize: 1
          }
        }
      },
      plugins: {
        legend: {
          display: false
        }
      }
    }
  });
}

async function loadRunsOutcomeChart(jobId) {
  const jobParam = jobId ? `?job_id=${encodeURIComponent(jobId)}` : '';
  const minIdParam = jobId && runsMinIdFilter ? `${jobParam ? '&' : '?'}run_id_min=${encodeURIComponent(runsMinIdFilter)}` : '';
  const data = await get(`/api/runs/outcomes${jobParam}${minIdParam}`);
  renderRunsOutcomeChart(Array.isArray(data) ? data : []);
}

function renderRunsOutcomeChart(data) {
  const canvas = document.getElementById('runs-outcome-chart');
  if (!canvas) return;

  const ctx = canvas.getContext('2d');

  if (runsOutcomeChart) {
    runsOutcomeChart.destroy();
  }

  const labels = data.map((d) => String(d.id));
  const rootStyles = getComputedStyle(document.documentElement);
  const passColor = (rootStyles.getPropertyValue('--color-success') || '#166534').trim();
  const failColor = (rootStyles.getPropertyValue('--color-danger') || '#b42318').trim();
  const neutralLineColor = (rootStyles.getPropertyValue('--color-border') || '#d0dae7').trim();
  const axisTextColor = (rootStyles.getPropertyValue('--color-text-muted') || '#5c6b82').trim();
  const pointColors = data.map((point) => (point.status === 'finished' ? passColor : failColor));
  const timelinePoints = data.map(() => 1);

  runsOutcomeChart = new Chart(ctx, {
    type: 'line',
    data: {
      labels,
      datasets: [{
        label: 'Runs Timeline',
        data: timelinePoints,
        borderColor: neutralLineColor,
        backgroundColor: pointColors,
        pointBackgroundColor: pointColors,
        pointBorderColor: '#ffffff',
        pointBorderWidth: 2,
        borderWidth: 2,
        showLine: true,
        tension: 0,
        pointRadius: 6,
        pointHoverRadius: 8,
        fill: false
      }]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      scales: {
        y: {
          min: 0.8,
          max: 1.2,
          display: false,
          grid: {
            display: false,
            drawBorder: false
          },
          ticks: {
            display: false
          }
        },
        x: {
          ticks: {
            color: axisTextColor,
            maxRotation: 0,
            autoSkip: false,
            callback: (_value, index) => {
              const count = labels.length;
              if (count <= 12) return labels[index];
              const step = Math.ceil(count / 10);
              return index % step === 0 || index === count - 1 ? labels[index] : '';
            }
          },
          grid: {
            drawBorder: false,
            color: 'rgba(0,0,0,0)'
          }
        }
      },
      plugins: {
        legend: {
          display: false
        },
        tooltip: {
          callbacks: {
            title: (items) => {
              const item = items?.[0];
              if (!item) return '';
              const point = data[item.dataIndex];
              return point ? `Run #${point.id}` : '';
            },
            label: (context) => {
              const point = data[context.dataIndex];
              if (!point) return '';
              const label = point.status === 'finished' ? 'Pass' : point.status === 'aborted' ? 'Aborted' : 'Fail';
              return `Status: ${label}`;
            },
            afterLabel: (context) => {
              const point = data[context.dataIndex];
              if (!point?.created_date) return '';
              return `Created: ${formatEpochDate(point.created_date)}`;
            }
          }
        }
      },
      onClick: (evt, elements) => {
        if (!elements || elements.length === 0) return;
        const idx = elements[0].index;
        const point = data[idx];
        if (!point || !point.id) return;
        ensureComponentLoaded('runs').then(() => {
          viewRunResult({ id: point.id, job_name: point.job_name });
        });
      }
    }
  });
}

async function showJobs() {
  await ensureComponentLoaded('jobs');
  showPage('jobs-page');
  loadJobs();
}

async function showRuns() {
  await ensureComponentLoaded('runs');
  showPage('runs-page');
  runsJobsCache = null;
  await loadRuns();

  // Clear any existing runs interval
  if (window.runsInterval) {
    clearInterval(window.runsInterval);
  }

  // Set up auto-refresh every minute
  window.runsInterval = setInterval(() => {
    loadRuns();
  }, 60000); // 60000ms = 1 minute
}

async function quickRunJob(jobId, options = {}) {
  const numericJobId = Number(jobId);
  if (!Number.isInteger(numericJobId) || numericJobId <= 0) {
    throw new Error('Invalid job id');
  }

  await post('/api/runs', {
    job_id: numericJobId,
    scheduled_time: Math.floor(Date.now() / 1000),
    status: 'scheduled'
  });

  runsJobFilterId = String(numericJobId);
  runsMinIdFilter = '';
  runsPage.current = 1;

  if (options.showRunsPage) {
    await showRuns();
  } else {
    await loadRuns();
  }
}

async function ensureRunsJobsLoaded() {
  if (runsJobsCache) return runsJobsCache;
  const jobs = await get('/api/jobs?all=true&executable=true');
  runsJobsCache = Array.isArray(jobs) ? jobs : (jobs.data || []);
  return runsJobsCache;
}

function renderRunsJobFilter(jobs) {
  const container = document.getElementById('runs-filter-bar');
  if (!container) return;

  container.innerHTML = '';
  const filterRow = document.createElement('div');
  filterRow.style.marginBottom = '10px';
  filterRow.style.display = 'flex';
  filterRow.style.alignItems = 'center';
  filterRow.style.gap = '10px';

  const select = document.createElement('select');
  select.style.width = 'auto';
  select.style.minWidth = '240px';
  select.style.maxWidth = '100%';
  select.style.padding = '8px 12px';
  select.style.fontSize = '13px';
  select.style.border = '1px solid #ccc';
  select.style.borderRadius = '10px';
  select.style.boxSizing = 'border-box';

  const allOption = document.createElement('option');
  allOption.value = '';
  allOption.textContent = 'All jobs';
  select.appendChild(allOption);

  const sortedJobs = jobs
    .filter(job => job && job.id && job.name)
    .slice()
    .sort((a, b) => a.name.localeCompare(b.name));

  sortedJobs.forEach(job => {
    const option = document.createElement('option');
    option.value = String(job.id);
    option.textContent = job.name;
    select.appendChild(option);
  });

  select.value = runsJobFilterId;
  select.addEventListener('change', (e) => {
    runsJobFilterId = e.target.value;
    runsPage.current = 1;
    if (!runsJobFilterId) {
      runsMinIdFilter = '';
    }
    loadRuns();
  });

  filterRow.appendChild(select);

  if (runsJobFilterId) {
    const minIdWrapper = document.createElement('div');
    minIdWrapper.style.display = 'flex';
    minIdWrapper.style.alignItems = 'center';
    minIdWrapper.style.gap = '8px';
    minIdWrapper.style.marginLeft = '20px';

    const minIdLabel = document.createElement('label');
    minIdLabel.textContent = 'From run #:';
    minIdLabel.style.fontSize = '13px';

    const minIdInput = document.createElement('input');
    minIdInput.type = 'number';
    minIdInput.min = '1';
    minIdInput.placeholder = 'e.g. 120';
    minIdInput.value = runsMinIdFilter;
    minIdInput.style.width = '140px';
    minIdInput.style.padding = '8px 12px';
    minIdInput.style.fontSize = '13px';
    minIdInput.style.border = '1px solid #ccc';
    minIdInput.style.borderRadius = '10px';
    minIdInput.style.boxSizing = 'border-box';

    minIdInput.addEventListener('input', (e) => {
      const value = e.target.value.trim();
      runsMinIdFilter = value;
      runsPage.current = 1;
      if (runsMinIdDebounce) {
        clearTimeout(runsMinIdDebounce);
      }
      runsMinIdDebounce = setTimeout(() => {
        loadRuns();
      }, 350);
    });

    minIdWrapper.appendChild(minIdLabel);
    minIdWrapper.appendChild(minIdInput);
    filterRow.appendChild(minIdWrapper);

    if (isAdmin()) {
      const purgeButton = document.createElement('button');
      purgeButton.type = 'button';
      purgeButton.className = 'secondary-btn';
      purgeButton.textContent = 'Purge';
      purgeButton.addEventListener('click', () => {
        openPurgeRunsModal();
      });
      filterRow.appendChild(purgeButton);
    }

    const quickRunButton = createActionIconButton(
      '<svg width="16" height="16" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg"><circle cx="10" cy="10" r="9" stroke="currentColor" stroke-width="1"/><path d="M8 7l5 3-5 3V7z" fill="currentColor"/></svg>',
      {
        title: 'Quick Run',
        onClick: async () => {
          try {
            await quickRunJob(runsJobFilterId);
          } catch (error) {
            emitComponentError('runs', 'Error creating quick run', error);
          }
        }
      }
    );
    filterRow.appendChild(quickRunButton);
  }

  container.appendChild(filterRow);
}

function openPurgeRunsModal() {
  if (!runsJobFilterId || !isAdmin()) return;
  purgeRunsJobId = Number(runsJobFilterId);
  const copy = document.getElementById('purge-runs-copy');
  const input = document.getElementById('purge-runs-max-id');
  const error = document.getElementById('purge-runs-error-message');
  if (copy) {
    copy.textContent = 'purge all runs for this job ending on run #';
  }
  if (input) {
    input.value = '';
  }
  if (error) {
    error.textContent = '';
  }
  document.getElementById('purge-runs-modal').style.display = 'flex';
}

async function showUsers() {
  if (!requireAdmin('Viewing users')) return;
  await ensureComponentLoaded('users');
  showPage('users-page');
  loadUsers();
}

async function showEngines() {
  if (!requireAdmin('Viewing engines')) return;
  await ensureComponentLoaded('engines');
  showPage('engines-page');
  loadEngines();
}

async function showPrompts() {
  if (!requireAdmin('Viewing prompts')) return;
  await ensureComponentLoaded('prompts');
  showPage('prompts-page');
  promptsPage.current = 1;
  loadPrompts();
}

async function showHelp(docId = null) {
  await ensureComponentLoaded('help');
  showPage('help-page');
  await loadHelpIndex();
  const searchInput = document.getElementById('help-search');
  if (searchInput) {
    searchInput.value = helpState.search;
  }
  renderHelpTiles();
  renderHelpSearchResults();
  const article = document.getElementById('help-article');
  if (article && !docId && !helpState.activeDocId) {
    article.style.display = 'none';
    article.innerHTML = '';
  }
  if (docId) {
    await loadHelpDoc(docId);
  }
}

async function showUIFlows() {
  if (!requireAdmin('Viewing UI flows')) return;
  await ensureComponentLoaded('ui-flows');
  showPage('ui-flows-page');
  uiFlowsPage.current = 1;
  loadUIFlows();
}

async function showSettings() {
  if (!requireAdmin('Viewing settings')) return;
  await ensureComponentLoaded('settings');
  showPage('settings-page');
  loadSettings();
}

async function showImageTemplates() {
  if (!requireAdmin('Viewing image templates')) return;
  await ensureComponentLoaded('image-templates');
  showPage('image-templates-page');
  imageTemplatesPage.current = 1;
  loadImageTemplates();
}

async function showLogs() {
  if (!requireAdmin('Viewing server logs')) return;
  await ensureComponentLoaded('logs');
  showPage('logs-page');
  loadLogs();
}

async function loadLogs() {
  try {
    const response = await get('/api/logs');
    const logsTerminal = document.getElementById('logs-terminal');
    logsTerminal.setAttribute('data-original-logs', response.logs || '');
    logsTerminal.textContent = response.logs || 'No logs available';
    // Auto-scroll to bottom
    logsTerminal.scrollTop = logsTerminal.scrollHeight;

    // Trigger search highlight if there's a search term
    const searchInput = document.getElementById('logs-search');
    if (searchInput && searchInput.value) {
      highlightLogsSearch();
    }
  } catch (error) {
    console.error('Error loading logs:', error);
    emitComponentError('logs', 'Error loading server logs', error);
    document.getElementById('logs-terminal').textContent = 'Error loading logs: ' + error.message;
  }
}

function highlightLogsSearch() {
  const searchInput = document.getElementById('logs-search');
  const logsTerminal = document.getElementById('logs-terminal');
  const searchTerm = searchInput.value.trim();

  // Get original logs from data attribute or current text
  let originalLogs = logsTerminal.getAttribute('data-original-logs') || logsTerminal.textContent;

  if (!searchTerm) {
    // No search term, show original logs
    logsTerminal.innerHTML = '';
    logsTerminal.textContent = originalLogs;
    return;
  }

  // Escape HTML special characters
  const escapeHtml = (text) => {
    const div = document.createElement('div');
    div.textContent = text;
    return div.innerHTML;
  };

  // Escape regex special characters
  const escapeRegex = (str) => str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

  // Create regex for case-insensitive search
  const regex = new RegExp(escapeRegex(searchTerm), 'gi');

  // Split into lines and highlight matches
  const lines = originalLogs.split('\n');
  const highlightedLines = lines.map(line => {
    if (!line) return '';

    const escapedLine = escapeHtml(line);
    return escapedLine.replace(regex, (match) => {
      return `<span style="background: #007bff; color: white; font-weight: bold;">${match}</span>`;
    });
  });

  logsTerminal.innerHTML = highlightedLines.join('\n');
}

function refreshLogs() {
  loadLogs();
}

async function signup() {
  const username = document.getElementById('signup-username').value.trim();
  const email = document.getElementById('signup-email').value.trim();
  const password = document.getElementById('signup-password').value;
  const errorEl = document.getElementById('signup-error-message');

  errorEl.textContent = '';

  // Validation
  if (!username || !email || !password) {
    errorEl.textContent = 'All fields are required';
    return;
  }

  // Email validation
  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  if (!emailRegex.test(email)) {
    errorEl.textContent = 'Please enter a valid email address';
    return;
  }

  const result = await post('/api/auth/signup', { username, email, password }, { allowUnauthorized: true });
  if (result.success) {
    errorEl.textContent = '';
    showLogin();
  } else {
    errorEl.textContent = result.error;
  }
}

async function changePassword() {
  const username = document.getElementById('change-password-username').value.trim();
  const currentPassword = document.getElementById('change-password-current').value;
  const newPassword = document.getElementById('change-password-new').value;
  const confirmPassword = document.getElementById('change-password-confirm').value;
  const errorEl = document.getElementById('change-password-error-message');

  errorEl.textContent = '';

  if (!username || !currentPassword || !newPassword || !confirmPassword) {
    errorEl.textContent = 'All fields are required';
    return;
  }

  try {
    const [encryptedCurrent, encryptedNew, encryptedConfirm] = await Promise.all([
      encryptPasswordForTransport(currentPassword),
      encryptPasswordForTransport(newPassword),
      encryptPasswordForTransport(confirmPassword)
    ]);

    const result = await post('/api/auth/change-password', {
      username,
      current_password: encryptedCurrent,
      new_password: encryptedNew,
      confirm_password: encryptedConfirm
    }, { allowUnauthorized: true });

    if (!result.success) {
      errorEl.textContent = result.error || 'Unable to update password';
      return;
    }

    try {
      await post('/api/auth/logout', {}, { allowUnauthorized: true });
    } catch (_) {
      // Best effort logout. The server already destroys any session on success.
    }

    document.getElementById('login-username').value = username;
    document.getElementById('login-password').value = '';
    document.getElementById('login-error-message').textContent = '';
    document.getElementById('login-success-message').textContent = 'Password updated. Please log in again.';
    showAuth();
  } catch (error) {
    errorEl.textContent = error.error || error.message || 'Unable to update password';
  }
}

async function login() {
  const username = document.getElementById('login-username').value.trim();
  const password = document.getElementById('login-password').value;
  const errorEl = document.getElementById('login-error-message');
  const result = await post('/api/auth/login', { username, password }, { allowUnauthorized: true });
  if (result.success) {
    document.body.classList.remove('public-help-mode');
    errorEl.textContent = '';
    document.getElementById('auth').style.display = 'none';
    document.getElementById('app').style.display = 'flex';

    currentUser = await get('/api/auth/me');

    stopUIFlowsBetaPolling();
    uiFlowsBetaState.sessionActive = false;
    uiFlowsBetaState.isRecording = false;
    uiFlowsBetaState.currentUrl = '';
    uiFlowsBetaState.screenshotDataUrl = '';
    uiFlowsBetaState.viewport = null;
    uiFlowsBetaState.steps = [];
    uiFlowsBetaState.recordingActionPending = '';
    uiFlowsBetaState.selectedAction = 'type';

    if (currentUser && currentUser.admin) {
      try {
        await del('/api/ui-flows-beta/session');
      } catch (_) {
        // Best effort cleanup of any stale recorder session from a prior login.
      }
    }

    // Load grid page size from settings
    await loadGridPageSize();

    document.getElementById('users-menu-item').style.display = 'none';
    document.getElementById('image-templates-menu-item').style.display = 'none';
    document.getElementById('settings-menu-item').style.display = 'none';
    document.getElementById('logs-menu-item').style.display = 'none';

    if (currentUser && currentUser.admin) {
      document.getElementById('users-menu-item').style.display = 'block';
      document.getElementById('image-templates-menu-item').style.display = 'block';
      document.getElementById('settings-menu-item').style.display = 'block';
      document.getElementById('logs-menu-item').style.display = 'block';
    }

    // Initialize sidebar state based on screen size
    initializeSidebar();

    // Connect to WebSocket after successful login
    connectWebSocket();

    showDashboard(); // Default to dashboard
  } else {
    errorEl.textContent = result.error;
  }
}

// WebSocket connection for connected users tracking
function connectWebSocket() {
  // Close any existing connection before opening a new one
  if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) {
    ws.close();
  }
  // Use wss if page is loaded over https, otherwise ws
  const protocol = window.location.protocol === 'https:' ? 'wss' : 'ws';
  const host = window.location.host;
  const wsUrl = `${protocol}://${host}`;
  ws = new WebSocket(wsUrl);
  ws.onopen = function() {
    console.log('WebSocket connected');
    updateConnectedUsersCount();
  };
  ws.onclose = function() {
    console.log('WebSocket disconnected');
    updateConnectedUsersCount();
  };
  ws.onerror = function(e) {
    console.error('WebSocket error', e);
  };
}

async function logout() {
  try {
    if (currentUser && currentUser.admin) {
      await del('/api/ui-flows-beta/session').catch(() => {});
    }
    await post('/api/auth/logout');
  } catch (e) {
    console.error('Logout API error', e);
  }
  stopUIFlowsBetaPolling();
  document.getElementById('auth').style.display = 'flex';
  document.getElementById('app').style.display = 'none';
  // Clear user state
  currentUser = null;
  document.getElementById('users-menu-item').style.display = 'none';
  document.getElementById('image-templates-menu-item').style.display = 'none';
  document.getElementById('settings-menu-item').style.display = 'none';
  document.getElementById('logs-menu-item').style.display = 'none';
  // Close WebSocket connection if open
  if (ws && ws.readyState === WebSocket.OPEN) {
    ws.close();
  }
  ws = null;
  showPublicLanding();
}

async function loadJobs() {
  try {
    const response = await get(`/api/jobs?page=${jobsPage.current}&pageSize=${jobsPage.pageSize}`);
    const jobs = response.data || response; // Support both old and new format
    jobsPage.total = response.total || jobs.length;

    const container = document.getElementById('jobs-list');
    const noDataMsg = document.getElementById('jobs-no-data');
    const configs = await loadGridConfigs();
    const visibleColumns = configs.jobs;

    if (jobs.length === 0) {
      container.style.display = 'none';
      noDataMsg.style.display = 'block';
    } else {
      container.style.display = 'block';
      noDataMsg.style.display = 'none';
      createDataGrid(container, jobs, (row) => editJob(row), async (row) => {
        deleteJob(row);
      }, visibleColumns, jobsPage, loadJobs);
    }
  } catch (error) {
    emitComponentError('jobs', 'Error loading jobs', error);
    console.error('Error loading jobs:', error);
  }
}

async function editJob(row) {
  if (!requireAdmin('Editing jobs')) return;

  try {
    const job = await get(`/api/jobs/${row.id}`);
    currentJob = {
      id: job.id,
      name: job.name || '',
      description: job.description || '',
      authorId: job.user_id || null,
      owner: job.owner || null,
      ownerUsername: job.ownerUsername || '',
      execute_access_user_ids: Array.isArray(job.executeAccessUserIds) ? job.executeAccessUserIds : [],
      status: job.status || 'enabled',
      additional_notification_recipients: job.additional_notification_recipients || '',
      email_failures_only: job.email_failures_only || 0,
      tasks: Array.isArray(job.tasks) ? job.tasks : []
    };
    await renderJobEditor();
    showPage('jobs-editor-page');
  } catch (error) {
    emitComponentError('jobs', 'Failed to load job for editing', error, { jobId: row.id });
    console.error('Failed to load job for editing:', error);
  }
}

async function viewResult(jobId) {
  const result = await get(`/api/jobs/${jobId}/result`);
  console.log('Job result:', result);
}

let jobToDelete = null;

function deleteJob(row) {
  if (!requireAdmin('Deleting jobs')) return;

  jobToDelete = row;
  document.getElementById('delete-job-name').textContent = row.name;
  document.getElementById('delete-job-modal').style.display = 'flex';
}

async function confirmDeleteJob() {
  if (jobToDelete) {
    const result = await del('/api/jobs/' + jobToDelete.id);
    if (result.success) {
      closeModal();
      loadJobs();
      jobToDelete = null;
    }
  }
}

// Job Editor - full page experience
let currentJob = {
  description: "",
  authorId: null,
  owner: "",
  name: "",
  execute_access_user_ids: [],
  additional_notification_recipients: "",
  email_failures_only: 0,
  tasks: []
};

let additionalRecipientsTokens = [];
let jobEditorEnginesCache = [];
let jobEditorEnginesPromise = null;
let jobEditorEnginesLoadedAt = 0;
let jobEditorUsersCache = [];
const taskWizardOptionsCache = {
  pythonScripts: null,
  uiFlows: null,
  dynamicTables: null,
  jobs: null,
};
const taskWizardOptionsPromises = {};
const taskWizardOptionsLoadedAt = {
  pythonScripts: 0,
  uiFlows: 0,
  dynamicTables: 0,
  jobs: 0,
};
const TASK_WIZARD_CACHE_TTL_MS = 15000;
const SETTINGS_KEYS_CACHE_TTL_MS = 15000;

function ensureTaskUiState(task) {
  if (!task.__ui) {
    task.__ui = {
      rawMode: false,
      advancedNotice: '',
      loadError: '',
    };
  }
  if (!task.__wizard) {
    task.__wizard = null;
  }
  return task.__ui;
}

function resetTaskWizardOptionsCache(kind = null) {
  if (!kind) {
    Object.keys(taskWizardOptionsCache).forEach((key) => {
      taskWizardOptionsCache[key] = null;
      taskWizardOptionsLoadedAt[key] = 0;
    });
    return;
  }
  if (Object.prototype.hasOwnProperty.call(taskWizardOptionsCache, kind)) {
    taskWizardOptionsCache[kind] = null;
    taskWizardOptionsLoadedAt[kind] = 0;
  }
}

async function ensureJobEditorEnginesLoaded(force = false) {
  const cacheFresh = (Date.now() - jobEditorEnginesLoadedAt) < TASK_WIZARD_CACHE_TTL_MS;
  if (jobEditorEnginesCache.length > 0 && !force && cacheFresh) {
    return jobEditorEnginesCache;
  }
  if (jobEditorEnginesPromise && !force) {
    return jobEditorEnginesPromise;
  }
  jobEditorEnginesPromise = get('/api/engines?all=true')
    .then((engines) => {
      jobEditorEnginesCache = Array.isArray(engines) ? engines : [];
      jobEditorEnginesLoadedAt = Date.now();
      return jobEditorEnginesCache;
    })
    .finally(() => {
      jobEditorEnginesPromise = null;
    });
  return jobEditorEnginesPromise;
}

function getJobEditorEngineById(engineId) {
  if (!engineId) return null;
  return jobEditorEnginesCache.find((engine) => Number(engine.id) === Number(engineId)) || null;
}

function normalizeEngineName(name) {
  return String(name || '').trim().toLowerCase();
}

function getTaskWizardType(engine) {
  const normalizedName = normalizeEngineName(engine?.name);
  if (normalizedName === 'python' || normalizedName.includes(' python')) return 'python';
  if (normalizedName.includes('puppeteer')) return 'puppeteer';
  if (normalizedName.includes('database query')) return 'databaseQuery';
  if (normalizedName === 'run job' || normalizedName.includes('run job')) return 'runJob';
  if (normalizedName === 'http request' || normalizedName.includes('http request')) return 'httpRequest';
  return null;
}

async function ensureTaskWizardOptions(kind) {
  const cacheFresh = (Date.now() - (taskWizardOptionsLoadedAt[kind] || 0)) < TASK_WIZARD_CACHE_TTL_MS;
  if (taskWizardOptionsCache[kind] && cacheFresh) {
    return taskWizardOptionsCache[kind];
  }
  if (taskWizardOptionsPromises[kind]) {
    return taskWizardOptionsPromises[kind];
  }

  const endpointMap = {
    pythonScripts: '/api/task-helpers/python-scripts',
    uiFlows: '/api/task-helpers/ui-flows',
    dynamicTables: '/api/task-helpers/dynamic-tables',
    jobs: '/api/task-helpers/jobs',
  };
  const endpoint = endpointMap[kind];
  if (!endpoint) {
    return [];
  }

  taskWizardOptionsPromises[kind] = get(endpoint)
    .then((response) => {
      const data = Array.isArray(response?.data) ? response.data : [];
      taskWizardOptionsCache[kind] = data;
      taskWizardOptionsLoadedAt[kind] = Date.now();
      return data;
    })
    .finally(() => {
      taskWizardOptionsPromises[kind] = null;
    });
  return taskWizardOptionsPromises[kind];
}

function basename(value) {
  return String(value || '').split('/').pop();
}

function parseSimpleWizardValue(rawValue) {
  const value = String(rawValue ?? '').trim();
  if (value === '') return '';
  if (value === 'true') return true;
  if (value === 'false') return false;
  if (value === 'null') return null;
  if (/^-?\d+(\.\d+)?$/.test(value)) return Number(value);
  if ((value.startsWith('{') && value.endsWith('}')) || (value.startsWith('[') && value.endsWith(']')) || (value.startsWith('"') && value.endsWith('"'))) {
    try {
      return JSON.parse(value);
    } catch (_) {
      return value;
    }
  }
  return value;
}

function stringifyWizardValue(value) {
  if (value === null || value === undefined) return '';
  if (typeof value === 'string') return value;
  if (typeof value === 'object') {
    try {
      return JSON.stringify(value);
    } catch (_) {
      return String(value);
    }
  }
  return String(value);
}

function buildSimpleTokenParameters(firstToken, args) {
  const normalizedFirst = String(firstToken || '').trim();
  const normalizedArgs = String(args || '').trim();
  if (!normalizedFirst) return '';
  return normalizedArgs ? `${normalizedFirst} ${normalizedArgs}` : normalizedFirst;
}

function hydratePythonWizardState(parameters) {
  if (parameters == null || parameters === '') {
    return {
      guided: true,
      state: { script: '', args: '' },
      advancedNotice: '',
      error: '',
    };
  }
  if (typeof parameters !== 'string') {
    return {
      guided: false,
      state: null,
      advancedNotice: 'This task uses non-string Python parameters. Raw mode is active.',
      error: '',
    };
  }
  const trimmed = parameters.trim();
  if (!trimmed) {
    return {
      guided: true,
      state: { script: '', args: '' },
      advancedNotice: '',
      error: '',
    };
  }
  const match = trimmed.match(/^(\S+)(?:\s+([\s\S]*))?$/);
  if (!match) {
    return {
      guided: false,
      state: null,
      advancedNotice: 'This Python command could not be mapped back into the helper. Raw mode is active.',
      error: '',
    };
  }
  return {
    guided: true,
    state: {
      script: basename(match[1]),
      args: match[2] || '',
    },
    advancedNotice: '',
    error: '',
  };
}

function serializePythonWizardState(state) {
  return buildSimpleTokenParameters(state?.script, state?.args);
}

function hydratePuppeteerWizardState(parameters) {
  if (parameters == null || parameters === '') {
    return {
      guided: true,
      state: { flow: '', args: '' },
      advancedNotice: '',
      error: '',
    };
  }
  if (typeof parameters !== 'string') {
    return {
      guided: false,
      state: null,
      advancedNotice: 'This task uses non-string Puppeteer parameters. Raw mode is active.',
      error: '',
    };
  }
  const trimmed = parameters.trim();
  if (!trimmed) {
    return {
      guided: true,
      state: { flow: '', args: '' },
      advancedNotice: '',
      error: '',
    };
  }
  const match = trimmed.match(/^(\S+)(?:\s+([\s\S]*))?$/);
  if (!match) {
    return {
      guided: false,
      state: null,
      advancedNotice: 'This Puppeteer command could not be mapped back into the helper. Raw mode is active.',
      error: '',
    };
  }
  return {
    guided: true,
    state: {
      flow: basename(match[1]),
      args: match[2] || '',
    },
    advancedNotice: '',
    error: '',
  };
}

function serializePuppeteerWizardState(state) {
  return buildSimpleTokenParameters(state?.flow, state?.args);
}

function hydrateRunJobWizardState(task) {
  const rawParameters = typeof task?.parameters === 'string' ? task.parameters.trim() : task?.parameters;
  const rawInputMapping = task?.input_mapping;
  let parsedParameters = {};
  let parsedInputMapping = {};

  if (rawParameters) {
    try {
      parsedParameters = typeof rawParameters === 'string' ? JSON.parse(rawParameters) : rawParameters;
    } catch (error) {
      return {
        guided: false,
        state: null,
        advancedNotice: '',
        error: `Invalid Run Job JSON: ${error.message}`,
      };
    }
  }

  if (rawInputMapping) {
    try {
      parsedInputMapping = typeof rawInputMapping === 'string' ? JSON.parse(rawInputMapping) : rawInputMapping;
    } catch (error) {
      return {
        guided: false,
        state: null,
        advancedNotice: '',
        error: `Invalid input mapping JSON: ${error.message}`,
      };
    }
  }

  if (!parsedParameters || typeof parsedParameters !== 'object' || Array.isArray(parsedParameters)) {
    parsedParameters = {};
  }
  if (!parsedInputMapping || typeof parsedInputMapping !== 'object' || Array.isArray(parsedInputMapping)) {
    parsedInputMapping = {};
  }

  const mappings = Object.entries(parsedInputMapping).length > 0
    ? Object.entries(parsedInputMapping).map(([key, value]) => ({ key, value: String(value ?? '') }))
    : [{ key: '', value: '' }];

  return {
    guided: true,
    state: {
      jobId: parsedParameters.jobId != null ? String(parsedParameters.jobId) : '',
      waitForCompletion: parsedParameters.waitForCompletion !== false,
      failIfChildFails: parsedParameters.failIfChildFails !== false,
      mappings,
    },
    advancedNotice: '',
    error: '',
  };
}

function hydrateHttpRequestWizardState(parameters) {
  const source = typeof parameters === 'string' ? parameters.trim() : parameters;
  if (!source) {
    return {
      guided: true,
      state: {
        method: 'GET',
        url: '',
        timeoutSeconds: '30',
        responseFormat: 'text',
        failOnNon2xx: true,
        trustCaCertificate: false,
        bodyMode: 'none',
        bodyText: '',
        headers: [{ key: '', value: '' }],
      },
      advancedNotice: '',
      error: '',
    };
  }

  let parsed;
  try {
    parsed = typeof source === 'string' ? JSON.parse(source) : source;
  } catch (error) {
    return {
      guided: false,
      state: null,
      advancedNotice: '',
      error: `Invalid JSON: ${error.message}`,
    };
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return {
      guided: false,
      state: null,
      advancedNotice: 'The HTTP Request helper only supports JSON object parameters.',
      error: '',
    };
  }

  const allowedKeys = new Set(['method', 'url', 'headers', 'body', 'timeoutSeconds', 'responseFormat', 'failOnNon2xx', 'trustCaCertificate']);
  const hasUnsupportedKeys = Object.keys(parsed).some((key) => !allowedKeys.has(key));
  if (hasUnsupportedKeys) {
    return {
      guided: false,
      state: null,
      advancedNotice: 'This request uses advanced fields not supported by the helper. Raw mode is active.',
      error: '',
    };
  }

  const headerEntries = parsed.headers && typeof parsed.headers === 'object' && !Array.isArray(parsed.headers)
    ? Object.entries(parsed.headers).map(([key, value]) => ({ key, value: String(value ?? '') }))
    : [{ key: '', value: '' }];

  let bodyMode = 'none';
  let bodyText = '';
  if (Object.prototype.hasOwnProperty.call(parsed, 'body')) {
    if (parsed.body != null && typeof parsed.body === 'object') {
      bodyMode = 'json';
      bodyText = JSON.stringify(parsed.body, null, 2);
    } else if (parsed.body != null && typeof parsed.body !== 'undefined') {
      bodyMode = 'raw';
      bodyText = String(parsed.body);
    }
  }

  return {
    guided: true,
    state: {
      method: String(parsed.method || 'GET').trim().toUpperCase() || 'GET',
      url: parsed.url || '',
      timeoutSeconds: parsed.timeoutSeconds != null ? String(parsed.timeoutSeconds) : '30',
      responseFormat: parsed.responseFormat === 'json' ? 'json' : 'text',
      failOnNon2xx: parsed.failOnNon2xx !== false,
      trustCaCertificate: parsed.trustCaCertificate === true,
      bodyMode,
      bodyText,
      headers: headerEntries.length > 0 ? headerEntries : [{ key: '', value: '' }],
    },
    advancedNotice: '',
    error: '',
  };
}

function hydrateDatabaseQueryWizardState(parameters) {
  const source = typeof parameters === 'string' ? parameters.trim() : parameters;
  if (!source) {
    return {
      guided: true,
      state: {
        operation: 'select',
        table: '',
        columnsText: '',
        conjunction: 'AND',
        conditions: [{ column: '', operator: '=', value: '' }],
        values: [{ column: '', value: '' }],
        orderByColumn: '',
        orderByDirection: 'ASC',
        limit: '',
        source: '',
      },
      advancedNotice: '',
      error: '',
    };
  }

  let parsed;
  try {
    parsed = typeof source === 'string' ? JSON.parse(source) : source;
  } catch (error) {
    return {
      guided: false,
      state: null,
      advancedNotice: '',
      error: `Invalid JSON: ${error.message}`,
    };
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return {
      guided: false,
      state: null,
      advancedNotice: 'The Database Query helper only supports JSON object parameters.',
      error: '',
    };
  }

  if (parsed.joins || parsed.groupBy || parsed.offset || (Array.isArray(parsed.orderBy) && parsed.orderBy.length > 1)) {
    return {
      guided: false,
      state: null,
      advancedNotice: 'This query uses advanced fields not supported by the helper. Raw mode is active.',
      error: '',
    };
  }

  const conditions = Array.isArray(parsed.where?.conditions) && parsed.where.conditions.length > 0
    ? parsed.where.conditions.map((condition) => ({
        column: condition.column || '',
        operator: condition.operator || '=',
        value: stringifyWizardValue(condition.value),
      }))
    : [{ column: '', operator: '=', value: '' }];

  const valuesObject = parsed.values && typeof parsed.values === 'object' && !Array.isArray(parsed.values) ? parsed.values : {};
  const values = Object.keys(valuesObject).length > 0
    ? Object.entries(valuesObject).map(([column, value]) => ({
        column,
        value: stringifyWizardValue(value),
      }))
    : [{ column: '', value: '' }];

  return {
    guided: true,
    state: {
      operation: parsed.operation || 'select',
      table: parsed.table || '',
      columnsText: Array.isArray(parsed.columns) ? parsed.columns.join(', ') : '',
      conjunction: parsed.where?.conjunction || 'AND',
      conditions,
      values,
      orderByColumn: Array.isArray(parsed.orderBy) && parsed.orderBy[0] ? parsed.orderBy[0].column || '' : '',
      orderByDirection: Array.isArray(parsed.orderBy) && parsed.orderBy[0] ? parsed.orderBy[0].direction || 'ASC' : 'ASC',
      limit: parsed.limit != null ? String(parsed.limit) : '',
      source: parsed.source || '',
    },
    advancedNotice: '',
    error: '',
  };
}

function serializeDatabaseQueryWizardState(state) {
  const operation = state?.operation || 'select';
  const query = {
    operation,
    table: String(state?.table || '').trim(),
  };

  const conditions = Array.isArray(state?.conditions)
    ? state.conditions
        .filter((condition) => String(condition.column || '').trim())
        .map((condition) => ({
          column: String(condition.column || '').trim(),
          operator: String(condition.operator || '=').trim() || '=',
          value: parseSimpleWizardValue(condition.value),
        }))
    : [];

  const values = Array.isArray(state?.values)
    ? state.values.reduce((acc, entry) => {
        const column = String(entry.column || '').trim();
        if (column) {
          acc[column] = parseSimpleWizardValue(entry.value);
        }
        return acc;
      }, {})
    : {};

  if (operation === 'select') {
    const columns = String(state?.columnsText || '')
      .split(',')
      .map((value) => value.trim())
      .filter(Boolean);
    if (columns.length > 0) {
      query.columns = columns;
    }
    if (conditions.length > 0) {
      query.where = {
        conjunction: state?.conjunction === 'OR' ? 'OR' : 'AND',
        conditions,
      };
    }
    if (state?.orderByColumn) {
      query.orderBy = [{
        column: String(state.orderByColumn).trim(),
        direction: state?.orderByDirection === 'DESC' ? 'DESC' : 'ASC',
      }];
    }
    if (state?.limit && !Number.isNaN(Number(state.limit))) {
      query.limit = Number(state.limit);
    }
  } else if (operation === 'insert') {
    query.values = values;
  } else if (operation === 'update') {
    query.values = values;
    if (conditions.length > 0) {
      query.where = {
        conjunction: state?.conjunction === 'OR' ? 'OR' : 'AND',
        conditions,
      };
    }
  } else if (operation === 'delete') {
    if (conditions.length > 0) {
      query.where = {
        conjunction: state?.conjunction === 'OR' ? 'OR' : 'AND',
        conditions,
      };
    }
  } else if (operation === 'upload') {
    query.source = String(state?.source || '').trim();
  }

  return query;
}

function serializeHttpRequestWizardState(state) {
  const request = {
    method: String(state?.method || 'GET').trim().toUpperCase() || 'GET',
    url: String(state?.url || '').trim(),
    timeoutSeconds: Number.isFinite(Number(state?.timeoutSeconds)) && Number(state.timeoutSeconds) > 0
      ? Number(state.timeoutSeconds)
      : 30,
    responseFormat: state?.responseFormat === 'json' ? 'json' : 'text',
    failOnNon2xx: state?.failOnNon2xx !== false,
    trustCaCertificate: state?.trustCaCertificate === true,
  };

  const headers = Array.isArray(state?.headers)
    ? state.headers.reduce((acc, entry) => {
        const key = String(entry?.key || '').trim();
        if (!key) return acc;
        acc[key] = String(entry?.value || '');
        return acc;
      }, {})
    : {};
  if (Object.keys(headers).length > 0) {
    request.headers = headers;
  }

  const bodyMode = state?.bodyMode || 'none';
  const bodyText = String(state?.bodyText || '').trim();
  if (bodyMode === 'json' && bodyText) {
    request.body = JSON.parse(bodyText);
  } else if (bodyMode === 'raw' && bodyText) {
    request.body = bodyText;
  }

  return request;
}

function getWizardHydrator(type) {
  if (type === 'python') return (task) => hydratePythonWizardState(task?.parameters);
  if (type === 'puppeteer') return (task) => hydratePuppeteerWizardState(task?.parameters);
  if (type === 'databaseQuery') return (task) => hydrateDatabaseQueryWizardState(task?.parameters);
  if (type === 'runJob') return hydrateRunJobWizardState;
  if (type === 'httpRequest') return (task) => hydrateHttpRequestWizardState(task?.parameters);
  return null;
}

function getWizardSerializer(type) {
  if (type === 'python') return serializePythonWizardState;
  if (type === 'puppeteer') return serializePuppeteerWizardState;
  if (type === 'databaseQuery') return serializeDatabaseQueryWizardState;
  if (type === 'httpRequest') return serializeHttpRequestWizardState;
  if (type === 'runJob') {
    return (state) => ({
      parameters: {
        jobId: state?.jobId ? Number(state.jobId) : null,
        waitForCompletion: state?.waitForCompletion !== false,
        failIfChildFails: state?.failIfChildFails !== false,
      },
      inputMapping: Array.isArray(state?.mappings)
        ? state.mappings.reduce((acc, entry) => {
            const key = String(entry?.key || '').trim();
            if (!key) return acc;
            acc[key] = String(entry?.value || '');
            return acc;
          }, {})
        : {},
    });
  }
  return null;
}

function hydrateTaskWizardState(task, wizardType) {
  const ui = ensureTaskUiState(task);
  const hydrator = getWizardHydrator(wizardType);
  if (!hydrator) {
    task.__wizard = null;
    return;
  }
  const result = hydrator(task);
  task.__wizard = result.state;
  ui.advancedNotice = result.advancedNotice || '';
  ui.loadError = result.error || '';
  ui.rawMode = !result.guided;
}

function syncTaskParametersFromWizard(task, wizardType) {
  if (!task || !task.__wizard) return;
  const serializer = getWizardSerializer(wizardType);
  if (!serializer) return;
  const ui = ensureTaskUiState(task);
  let serialized;
  try {
    serialized = serializer(task.__wizard);
    ui.loadError = '';
  } catch (error) {
    ui.loadError = error?.message || 'Failed to serialize helper parameters';
    return;
  }
  if (serialized && typeof serialized === 'object' && !Array.isArray(serialized) && (
    Object.prototype.hasOwnProperty.call(serialized, 'parameters')
    || Object.prototype.hasOwnProperty.call(serialized, 'inputMapping')
  )) {
    task.parameters = serialized.parameters;
    task.input_mapping = serialized.inputMapping;
    return;
  }
  task.parameters = serialized;
}

function ensureTaskWizardHydrated(task, wizardType) {
  const ui = ensureTaskUiState(task);
  if (ui.wizardType !== wizardType || task.__wizard == null) {
    ui.wizardType = wizardType;
    hydrateTaskWizardState(task, wizardType);
  }
}

function createTaskFieldWrapper(labelText) {
  const wrapper = document.createElement('div');
  const label = document.createElement('label');
  label.textContent = labelText;
  wrapper.appendChild(label);
  return wrapper;
}

function createWizardRowControls(task, collectionKey) {
  const row = document.createElement('div');
  row.className = 'editor-task-helper-actions';

  const addBtn = document.createElement('button');
  addBtn.type = 'button';
  addBtn.className = 'secondary-btn';
  addBtn.textContent = collectionKey === 'conditions' ? 'Add Condition' : 'Add Value';
  addBtn.addEventListener('click', () => {
    if (collectionKey === 'conditions') {
      task.__wizard.conditions.push({ column: '', operator: '=', value: '' });
    } else {
      task.__wizard.values.push({ column: '', value: '' });
    }
    syncTaskParametersFromWizard(task, 'databaseQuery');
    renderEditorTasks();
  });
  row.appendChild(addBtn);
  return row;
}

function createActionIconButton(svgMarkup, options = {}) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'action-icon-btn';
  if (options.className) {
    button.classList.add(options.className);
  }
  if (options.title) {
    button.title = options.title;
    button.setAttribute('aria-label', options.title);
  }
  button.innerHTML = svgMarkup;
  if (options.disabled) {
    button.disabled = true;
    button.classList.add('is-disabled');
  }
  if (typeof options.onClick === 'function' && !options.disabled) {
    button.addEventListener('click', options.onClick);
  }
  return button;
}

function createDeleteIconButton(onClick, ariaLabel = 'Delete') {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'icon-btn editor-task-helper-remove';
  button.setAttribute('aria-label', ariaLabel);
  button.innerHTML = '<svg viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M3 6h18" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/><path d="M10 11v6" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/><path d="M14 11v6" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  button.addEventListener('click', onClick);
  return button;
}

function taskSupportsRawVariableInsert(task) {
  if (!task) return false;
  const ui = ensureTaskUiState(task);
  const wizardType = ui.wizardType || getTaskWizardType(getJobEditorEngineById(task.engine_id));
  return !wizardType || ui.rawMode;
}

function setActiveTaskVariablesTarget(index, textarea, engine) {
  taskVariablesState.activeTaskIndex = Number.isInteger(index) ? index : -1;
  taskVariablesState.activeTextarea = textarea || null;
  taskVariablesState.activeEngineName = engine?.name || '';
}

async function ensureTaskVariablesSettingsLoaded() {
  const cacheFresh = (Date.now() - (taskVariablesState.settingsKeysLoadedAt || 0)) < SETTINGS_KEYS_CACHE_TTL_MS;
  if ((taskVariablesState.settingsKeysLoaded && cacheFresh) || taskVariablesState.settingsKeysLoading) {
    return;
  }
  taskVariablesState.settingsKeysLoading = true;
  try {
    const response = await get('/api/task-helpers/settings-keys');
    const rows = Array.isArray(response?.data) ? response.data : [];
    taskVariablesState.settingsKeys = rows
      .map((row) => String(row.key || '').trim())
      .filter(Boolean);
    taskVariablesState.settingsKeysLoaded = true;
    taskVariablesState.settingsKeysLoadedAt = Date.now();
  } catch (error) {
    console.error('Unable to load settings keys for task variables:', error);
  } finally {
    taskVariablesState.settingsKeysLoading = false;
  }
}

function getTaskVariablesModalElements() {
  return {
    modal: document.getElementById('task-variables-modal'),
    copy: document.getElementById('task-variables-modal-copy'),
    search: document.getElementById('task-variables-search'),
    insertHint: document.getElementById('task-variables-insert-hint'),
    list: document.getElementById('task-variables-list'),
    empty: document.getElementById('task-variables-empty'),
  };
}

function getTaskVariablesCatalog() {
  const settingsItems = (taskVariablesState.settingsKeys || []).map((key) => ({
    token: `{${key}}`,
    label: key,
    type: 'Setting',
    description: 'Reusable value from Settings.',
  }));
  return [
    {
      token: '{RUN_TEMP_DIR}',
      label: 'RUN_TEMP_DIR',
      type: 'Run',
      description: 'Per-run working directory for task files and temporary artifacts.',
    },
    {
      token: '{ETC_DIR}',
      label: 'ETC_DIR',
      type: 'System',
      description: 'Shared etc directory for reusable job input files.',
    },
    {
      token: '{TASK_OUTPUT}',
      label: 'TASK_OUTPUT',
      type: 'Run',
      description: 'Stdout text from the previous successful task in this run.',
    },
    {
      token: '{TASK_FILE}',
      label: 'TASK_FILE',
      type: 'Run',
      description: 'Resolved output file path from the previous successful task.',
    },
    {
      token: '{ITEM}',
      label: 'ITEM',
      type: 'Loop',
      description: 'Current item value when the task runs with "For Each Item in".',
    },
    {
      token: '{ITEM_INDEX}',
      label: 'ITEM_INDEX',
      type: 'Loop',
      description: 'Zero-based index for the current loop item.',
    },
    ...settingsItems,
  ];
}

function getFilteredTaskVariables() {
  const query = String(taskVariablesState.search || '').trim().toUpperCase();
  const items = getTaskVariablesCatalog();
  if (!query) {
    return items;
  }
  return items.filter((item) => (
    item.label.toUpperCase().includes(query)
    || item.token.toUpperCase().includes(query)
    || item.type.toUpperCase().includes(query)
    || item.description.toUpperCase().includes(query)
  ));
}

function insertTaskVariableToken(token) {
  const textarea = taskVariablesState.activeTextarea;
  const taskIndex = taskVariablesState.activeTaskIndex;
  if (!textarea || !Number.isInteger(taskIndex) || taskIndex < 0 || !currentJob?.tasks?.[taskIndex]) {
    return;
  }
  const start = textarea.selectionStart ?? textarea.value.length;
  const end = textarea.selectionEnd ?? textarea.value.length;
  const nextValue = `${textarea.value.slice(0, start)}${token}${textarea.value.slice(end)}`;
  textarea.value = nextValue;
  textarea.focus();
  textarea.setSelectionRange(start + token.length, start + token.length);
  textarea.dispatchEvent(new Event('input', { bubbles: true }));
  closeTaskVariablesModal();
}

function renderTaskVariablesModal() {
  const { copy, insertHint, list, empty } = getTaskVariablesModalElements();
  if (!copy || !insertHint || !list || !empty) {
    return;
  }

  const task = currentJob?.tasks?.[taskVariablesState.activeTaskIndex] || null;
  const canInsert = Boolean(taskVariablesState.activeTextarea && task && taskSupportsRawVariableInsert(task));
  const engineName = taskVariablesState.activeEngineName || 'this engine';
  copy.textContent = canInsert
    ? `Insert reusable settings or previous-task variables into raw parameters for ${engineName}.`
    : `Review reusable settings and previous-task variables for ${engineName}. Switch to raw mode to insert them directly.`;
  insertHint.textContent = canInsert
    ? 'Select a variable to insert it at the current cursor position.'
    : 'Insertion is available when the task is in raw mode.';

  list.innerHTML = '';
  const items = getFilteredTaskVariables();
  empty.style.display = items.length === 0 ? 'block' : 'none';

  items.forEach((item) => {
    const row = document.createElement('div');
    row.className = 'task-variables-item';

    const meta = document.createElement('div');
    meta.className = 'task-variables-item-meta';

    const type = document.createElement('div');
    type.className = 'task-variables-item-type';
    type.textContent = item.type;
    meta.appendChild(type);

    const token = document.createElement('div');
    token.className = 'task-variables-item-token';
    token.textContent = item.token;
    meta.appendChild(token);

    const description = document.createElement('div');
    description.className = 'task-variables-item-description';
    description.textContent = item.description;
    meta.appendChild(description);

    row.appendChild(meta);

    if (canInsert) {
      const insertBtn = document.createElement('button');
      insertBtn.type = 'button';
      insertBtn.className = 'text-link-subtle task-variables-insert-btn';
      insertBtn.textContent = 'insert';
      insertBtn.addEventListener('click', () => insertTaskVariableToken(item.token));
      row.appendChild(insertBtn);
    }

    list.appendChild(row);
  });
}

async function openTaskVariablesModal(index, textarea, engine) {
  setActiveTaskVariablesTarget(index, textarea, engine);
  taskVariablesState.search = '';
  const { modal, search } = getTaskVariablesModalElements();
  if (!modal) {
    return;
  }
  modal.style.display = 'flex';
  if (search) {
    search.value = '';
  }
  renderTaskVariablesModal();
  await ensureTaskVariablesSettingsLoaded();
  renderTaskVariablesModal();
  if (search) {
    search.focus();
  }
}

function closeTaskVariablesModal() {
  const { modal, search } = getTaskVariablesModalElements();
  if (modal) {
    modal.style.display = 'none';
  }
  if (search) {
    search.value = '';
  }
  taskVariablesState.search = '';
}

function bindTaskVariablesSearch() {
  const { search } = getTaskVariablesModalElements();
  if (!search || search.dataset.bound === 'true') {
    return;
  }
  search.dataset.bound = 'true';
  search.addEventListener('input', () => {
    taskVariablesState.search = search.value || '';
    renderTaskVariablesModal();
  });
}

function renderPythonTaskWizard(task, container) {
  const state = task.__wizard || { script: '', args: '' };
  const options = taskWizardOptionsCache.pythonScripts || [];
  if (!taskWizardOptionsCache.pythonScripts && !taskWizardOptionsPromises.pythonScripts) {
    ensureTaskWizardOptions('pythonScripts').then(() => renderEditorTasks()).catch(() => renderEditorTasks());
  }

  const scriptWrapper = createTaskFieldWrapper('Script');
  const select = document.createElement('select');
  select.innerHTML = '<option value="">-- Select Python script --</option>';
  options.forEach((entry) => {
    const option = document.createElement('option');
    option.value = entry.name;
    option.textContent = entry.name;
    if (entry.name === state.script) option.selected = true;
    select.appendChild(option);
  });
  if (state.script && !options.some((entry) => entry.name === state.script)) {
    const custom = document.createElement('option');
    custom.value = state.script;
    custom.textContent = `${state.script} (custom)`;
    custom.selected = true;
    select.appendChild(custom);
  }
  select.addEventListener('change', () => {
    task.__wizard.script = select.value;
    syncTaskParametersFromWizard(task, 'python');
  });
  scriptWrapper.appendChild(select);
  container.appendChild(scriptWrapper);

  const argsWrapper = createTaskFieldWrapper('Additional parameters');
  const argsInput = document.createElement('input');
  argsInput.type = 'text';
  argsInput.placeholder = '--model lite --debug';
  argsInput.value = state.args || '';
  argsInput.addEventListener('input', () => {
    task.__wizard.args = argsInput.value;
    syncTaskParametersFromWizard(task, 'python');
  });
  argsWrapper.appendChild(argsInput);
  container.appendChild(argsWrapper);
}

function renderPuppeteerTaskWizard(task, container) {
  const state = task.__wizard || { flow: '', args: '' };
  const options = taskWizardOptionsCache.uiFlows || [];
  if (!taskWizardOptionsCache.uiFlows && !taskWizardOptionsPromises.uiFlows) {
    ensureTaskWizardOptions('uiFlows').then(() => renderEditorTasks()).catch(() => renderEditorTasks());
  }

  const flowWrapper = createTaskFieldWrapper('UI Flow');
  const select = document.createElement('select');
  select.innerHTML = '<option value="">-- Select UI flow --</option>';
  options.forEach((entry) => {
    const option = document.createElement('option');
    option.value = entry.name;
    option.textContent = entry.name;
    if (entry.name === state.flow) option.selected = true;
    select.appendChild(option);
  });
  if (state.flow && !options.some((entry) => entry.name === state.flow)) {
    const custom = document.createElement('option');
    custom.value = state.flow;
    custom.textContent = `${state.flow} (custom)`;
    custom.selected = true;
    select.appendChild(custom);
  }
  select.addEventListener('change', () => {
    task.__wizard.flow = select.value;
    syncTaskParametersFromWizard(task, 'puppeteer');
  });
  flowWrapper.appendChild(select);
  container.appendChild(flowWrapper);

  const argsWrapper = createTaskFieldWrapper('Additional parameters');
  const argsInput = document.createElement('input');
  argsInput.type = 'text';
  argsInput.placeholder = '--headful';
  argsInput.value = state.args || '';
  argsInput.addEventListener('input', () => {
    task.__wizard.args = argsInput.value;
    syncTaskParametersFromWizard(task, 'puppeteer');
  });
  argsWrapper.appendChild(argsInput);
  container.appendChild(argsWrapper);
}

function renderHttpRequestTaskWizard(task, container) {
  const state = task.__wizard || {
    method: 'GET',
    url: '',
    timeoutSeconds: '30',
    responseFormat: 'text',
    failOnNon2xx: true,
    bodyMode: 'none',
    bodyText: '',
    headers: [{ key: '', value: '' }],
  };

  const methodWrapper = createTaskFieldWrapper('Method');
  const methodSelect = document.createElement('select');
  ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD'].forEach((method) => {
    const option = document.createElement('option');
    option.value = method;
    option.textContent = method;
    if (method === state.method) option.selected = true;
    methodSelect.appendChild(option);
  });
  methodSelect.addEventListener('change', () => {
    task.__wizard.method = methodSelect.value;
    syncTaskParametersFromWizard(task, 'httpRequest');
    renderEditorTasks();
  });
  methodWrapper.appendChild(methodSelect);
  container.appendChild(methodWrapper);

  const urlWrapper = createTaskFieldWrapper('URL');
  const urlInput = document.createElement('input');
  urlInput.type = 'text';
  urlInput.placeholder = 'https://api.example.com/resource';
  urlInput.value = state.url || '';
  urlInput.addEventListener('input', () => {
    task.__wizard.url = urlInput.value;
    syncTaskParametersFromWizard(task, 'httpRequest');
  });
  urlWrapper.appendChild(urlInput);
  container.appendChild(urlWrapper);

  const requestOptionsWrapper = createTaskFieldWrapper('Request options');
  const requestOptionsRow = document.createElement('div');
  requestOptionsRow.className = 'editor-task-helper-inline';

  const timeoutInput = document.createElement('input');
  timeoutInput.type = 'number';
  timeoutInput.min = '1';
  timeoutInput.placeholder = '30';
  timeoutInput.value = state.timeoutSeconds || '30';
  timeoutInput.addEventListener('input', () => {
    task.__wizard.timeoutSeconds = timeoutInput.value;
    syncTaskParametersFromWizard(task, 'httpRequest');
  });

  const responseSelect = document.createElement('select');
  [
    { value: 'text', label: 'Response: text' },
    { value: 'json', label: 'Response: json' },
  ].forEach((entry) => {
    const option = document.createElement('option');
    option.value = entry.value;
    option.textContent = entry.label;
    if (entry.value === state.responseFormat) option.selected = true;
    responseSelect.appendChild(option);
  });
  responseSelect.addEventListener('change', () => {
    task.__wizard.responseFormat = responseSelect.value;
    syncTaskParametersFromWizard(task, 'httpRequest');
  });

  requestOptionsRow.appendChild(timeoutInput);
  requestOptionsRow.appendChild(responseSelect);
  requestOptionsWrapper.appendChild(requestOptionsRow);
  container.appendChild(requestOptionsWrapper);

  const failRow = document.createElement('div');
  failRow.className = 'editor-task-helper-checklist';
  const failLabel = document.createElement('label');
  failLabel.className = 'editor-task-helper-check';
  const failCheckbox = document.createElement('input');
  failCheckbox.type = 'checkbox';
  failCheckbox.checked = state.failOnNon2xx !== false;
  failCheckbox.addEventListener('change', () => {
    task.__wizard.failOnNon2xx = failCheckbox.checked;
    syncTaskParametersFromWizard(task, 'httpRequest');
  });
  const failText = document.createElement('span');
  failText.textContent = 'Fail on non-2xx';
  failLabel.appendChild(failCheckbox);
  failLabel.appendChild(failText);
  failRow.appendChild(failLabel);

  const trustCaLabel = document.createElement('label');
  trustCaLabel.className = 'editor-task-helper-check';
  const trustCaCheckbox = document.createElement('input');
  trustCaCheckbox.type = 'checkbox';
  trustCaCheckbox.checked = state.trustCaCertificate === true;
  trustCaCheckbox.addEventListener('change', () => {
    task.__wizard.trustCaCertificate = trustCaCheckbox.checked;
    syncTaskParametersFromWizard(task, 'httpRequest');
  });
  const trustCaText = document.createElement('span');
  trustCaText.textContent = 'Trust CA certificate';
  trustCaLabel.appendChild(trustCaCheckbox);
  trustCaLabel.appendChild(trustCaText);
  failRow.appendChild(trustCaLabel);
  container.appendChild(failRow);

  const headersSection = document.createElement('div');
  headersSection.className = 'editor-task-helper-group';
  const headersTitle = document.createElement('div');
  headersTitle.className = 'editor-task-helper-group-title';
  headersTitle.textContent = 'Headers';
  headersSection.appendChild(headersTitle);

  const headersNote = document.createElement('div');
  headersNote.className = 'editor-task-helper-note';
  headersNote.textContent = 'Header values support {SETTING_KEY} and other runtime variables. Secret headers are redacted in logs.';
  headersSection.appendChild(headersNote);

  (state.headers || []).forEach((entry, headerIndex) => {
    const row = document.createElement('div');
    row.className = 'editor-task-helper-row editor-task-helper-row-mapping';

    const keyInput = document.createElement('input');
    keyInput.type = 'text';
    keyInput.placeholder = 'Authorization';
    keyInput.value = entry.key || '';
    keyInput.addEventListener('input', () => {
      task.__wizard.headers[headerIndex].key = keyInput.value;
      syncTaskParametersFromWizard(task, 'httpRequest');
    });

    const valueInput = document.createElement('input');
    valueInput.type = 'text';
    valueInput.placeholder = 'Bearer {API_TOKEN}';
    valueInput.value = entry.value || '';
    valueInput.addEventListener('input', () => {
      task.__wizard.headers[headerIndex].value = valueInput.value;
      syncTaskParametersFromWizard(task, 'httpRequest');
    });

    const removeBtn = createDeleteIconButton(() => {
      task.__wizard.headers.splice(headerIndex, 1);
      if (task.__wizard.headers.length === 0) {
        task.__wizard.headers.push({ key: '', value: '' });
      }
      syncTaskParametersFromWizard(task, 'httpRequest');
      renderEditorTasks();
    }, 'Delete header');

    row.appendChild(keyInput);
    row.appendChild(valueInput);
    row.appendChild(removeBtn);
    headersSection.appendChild(row);
  });

  const addHeaderRow = document.createElement('div');
  addHeaderRow.className = 'editor-task-helper-actions';
  const addHeaderBtn = document.createElement('button');
  addHeaderBtn.type = 'button';
  addHeaderBtn.className = 'secondary-btn';
  addHeaderBtn.textContent = 'Add Header';
  addHeaderBtn.addEventListener('click', () => {
    task.__wizard.headers.push({ key: '', value: '' });
    syncTaskParametersFromWizard(task, 'httpRequest');
    renderEditorTasks();
  });
  addHeaderRow.appendChild(addHeaderBtn);
  headersSection.appendChild(addHeaderRow);
  container.appendChild(headersSection);

  const bodyModeWrapper = createTaskFieldWrapper('Payload');
  const bodyModeSelect = document.createElement('select');
  [
    { value: 'none', label: 'No payload' },
    { value: 'json', label: 'JSON body' },
    { value: 'raw', label: 'Raw text body' },
  ].forEach((entry) => {
    const option = document.createElement('option');
    option.value = entry.value;
    option.textContent = entry.label;
    if (entry.value === state.bodyMode) option.selected = true;
    bodyModeSelect.appendChild(option);
  });
  bodyModeSelect.addEventListener('change', () => {
    task.__wizard.bodyMode = bodyModeSelect.value;
    if (bodyModeSelect.value === 'none') {
      task.__wizard.bodyText = '';
    }
    syncTaskParametersFromWizard(task, 'httpRequest');
    renderEditorTasks();
  });
  bodyModeWrapper.appendChild(bodyModeSelect);
  container.appendChild(bodyModeWrapper);

  if (state.bodyMode !== 'none') {
    const payloadWrapper = createTaskFieldWrapper(state.bodyMode === 'json' ? 'JSON payload' : 'Raw payload');
    const payloadInput = document.createElement('textarea');
    payloadInput.rows = state.bodyMode === 'json' ? 8 : 5;
    payloadInput.placeholder = state.bodyMode === 'json'
      ? '{\n  "curp": "{CURP}"\n}'
      : 'token={API_TOKEN}&curp={CURP}';
    payloadInput.value = state.bodyText || '';
    payloadInput.addEventListener('input', () => {
      task.__wizard.bodyText = payloadInput.value;
      syncTaskParametersFromWizard(task, 'httpRequest');
    });
    payloadWrapper.appendChild(payloadInput);
    container.appendChild(payloadWrapper);
  }
}

function renderRunJobTaskWizard(task, container) {
  const state = task.__wizard || {
    jobId: '',
    waitForCompletion: true,
    failIfChildFails: true,
    mappings: [{ key: '', value: '' }],
  };
  const options = taskWizardOptionsCache.jobs || [];
  if (!taskWizardOptionsCache.jobs && !taskWizardOptionsPromises.jobs) {
    ensureTaskWizardOptions('jobs').then(() => renderEditorTasks()).catch(() => renderEditorTasks());
  }

  const jobWrapper = createTaskFieldWrapper('Target job');
  const select = document.createElement('select');
  select.innerHTML = '<option value="">-- Select job --</option>';
  options.forEach((entry) => {
    const option = document.createElement('option');
    option.value = entry.id;
    option.textContent = entry.name;
    if (String(entry.id) === String(state.jobId || '')) option.selected = true;
    select.appendChild(option);
  });
  if (state.jobId && !options.some((entry) => String(entry.id) === String(state.jobId))) {
    const custom = document.createElement('option');
    custom.value = state.jobId;
    custom.textContent = `Job #${state.jobId} (custom)`;
    custom.selected = true;
    select.appendChild(custom);
  }
  select.addEventListener('change', () => {
    task.__wizard.jobId = select.value;
    syncTaskParametersFromWizard(task, 'runJob');
  });
  jobWrapper.appendChild(select);
  container.appendChild(jobWrapper);

  const optionsRow = document.createElement('div');
  optionsRow.className = 'editor-task-helper-checklist';

  const waitLabel = document.createElement('label');
  waitLabel.className = 'editor-task-helper-check';
  const waitCheckbox = document.createElement('input');
  waitCheckbox.type = 'checkbox';
  waitCheckbox.checked = true;
  waitCheckbox.disabled = true;
  const waitText = document.createElement('span');
  waitText.textContent = 'Wait for completion';
  waitLabel.appendChild(waitCheckbox);
  waitLabel.appendChild(waitText);
  optionsRow.appendChild(waitLabel);

  const failLabel = document.createElement('label');
  failLabel.className = 'editor-task-helper-check';
  const failCheckbox = document.createElement('input');
  failCheckbox.type = 'checkbox';
  failCheckbox.checked = state.failIfChildFails !== false;
  failCheckbox.addEventListener('change', () => {
    task.__wizard.failIfChildFails = failCheckbox.checked;
    syncTaskParametersFromWizard(task, 'runJob');
  });
  const failText = document.createElement('span');
  failText.textContent = 'Fail if child fails';
  failLabel.appendChild(failCheckbox);
  failLabel.appendChild(failText);
  optionsRow.appendChild(failLabel);
  container.appendChild(optionsRow);

  const mappingsSection = document.createElement('div');
  mappingsSection.className = 'editor-task-helper-group';
  const mappingsTitle = document.createElement('div');
  mappingsTitle.className = 'editor-task-helper-group-title';
  mappingsTitle.textContent = 'Input mapping';
  mappingsSection.appendChild(mappingsTitle);

  const mappingsNote = document.createElement('div');
  mappingsNote.className = 'editor-task-helper-note';
  mappingsNote.textContent = 'Use the left name inside the child job, for example {FILE_PATH}.';
  mappingsSection.appendChild(mappingsNote);

  (state.mappings || []).forEach((entry, mappingIndex) => {
    const row = document.createElement('div');
    row.className = 'editor-task-helper-row editor-task-helper-row-mapping';

    const keyInput = document.createElement('input');
    keyInput.type = 'text';
    keyInput.placeholder = 'FILE_PATH';
    keyInput.value = entry.key || '';
    keyInput.addEventListener('input', () => {
      task.__wizard.mappings[mappingIndex].key = keyInput.value;
      syncTaskParametersFromWizard(task, 'runJob');
    });

    const valueInput = document.createElement('input');
    valueInput.type = 'text';
    valueInput.placeholder = '{ITEM}';
    valueInput.value = entry.value || '';
    valueInput.addEventListener('input', () => {
      task.__wizard.mappings[mappingIndex].value = valueInput.value;
      syncTaskParametersFromWizard(task, 'runJob');
    });

    const removeBtn = createDeleteIconButton(() => {
      task.__wizard.mappings.splice(mappingIndex, 1);
      if (task.__wizard.mappings.length === 0) {
        task.__wizard.mappings.push({ key: '', value: '' });
      }
      syncTaskParametersFromWizard(task, 'runJob');
      renderEditorTasks();
    }, 'Delete input mapping');

    row.appendChild(keyInput);
    row.appendChild(valueInput);
    row.appendChild(removeBtn);
    mappingsSection.appendChild(row);
  });

  const addBtnRow = document.createElement('div');
  addBtnRow.className = 'editor-task-helper-actions';
  const addBtn = document.createElement('button');
  addBtn.type = 'button';
  addBtn.className = 'secondary-btn';
  addBtn.textContent = 'Add Mapping';
  addBtn.addEventListener('click', () => {
    task.__wizard.mappings.push({ key: '', value: '' });
    syncTaskParametersFromWizard(task, 'runJob');
    renderEditorTasks();
  });
  addBtnRow.appendChild(addBtn);
  mappingsSection.appendChild(addBtnRow);
  container.appendChild(mappingsSection);
}

function renderDatabaseQueryTaskWizard(task, container) {
  const state = task.__wizard || hydrateDatabaseQueryWizardState('').state;
  const options = taskWizardOptionsCache.dynamicTables || [];
  if (!taskWizardOptionsCache.dynamicTables && !taskWizardOptionsPromises.dynamicTables) {
    ensureTaskWizardOptions('dynamicTables').then(() => renderEditorTasks()).catch(() => renderEditorTasks());
  }

  const opWrapper = createTaskFieldWrapper('Operation');
  const opSelect = document.createElement('select');
  ['select', 'insert', 'update', 'delete', 'upload'].forEach((operation) => {
    const option = document.createElement('option');
    option.value = operation;
    option.textContent = operation;
    if (operation === state.operation) option.selected = true;
    opSelect.appendChild(option);
  });
  opSelect.addEventListener('change', () => {
    task.__wizard.operation = opSelect.value;
    syncTaskParametersFromWizard(task, 'databaseQuery');
    renderEditorTasks();
  });
  opWrapper.appendChild(opSelect);
  container.appendChild(opWrapper);

  const tableWrapper = createTaskFieldWrapper('Table');
  const tableSelect = document.createElement('select');
  tableSelect.innerHTML = '<option value="">-- Select table --</option>';
  options.forEach((entry) => {
    const option = document.createElement('option');
    option.value = entry.table_name;
    option.textContent = entry.name ? `${entry.name} (${entry.table_name})` : entry.table_name;
    if (entry.table_name === state.table) option.selected = true;
    tableSelect.appendChild(option);
  });
  if (state.table && !options.some((entry) => entry.table_name === state.table)) {
    const custom = document.createElement('option');
    custom.value = state.table;
    custom.textContent = `${state.table} (custom)`;
    custom.selected = true;
    tableSelect.appendChild(custom);
  }
  tableSelect.addEventListener('change', () => {
    task.__wizard.table = tableSelect.value;
    syncTaskParametersFromWizard(task, 'databaseQuery');
  });
  tableWrapper.appendChild(tableSelect);
  container.appendChild(tableWrapper);

  const shouldShowConditions = ['select', 'update', 'delete'].includes(state.operation);
  const shouldShowValues = ['insert', 'update'].includes(state.operation);

  if (state.operation === 'select') {
    const columnsWrapper = createTaskFieldWrapper('Columns');
    const columnsInput = document.createElement('input');
    columnsInput.type = 'text';
    columnsInput.placeholder = 'status, created_date';
    columnsInput.value = state.columnsText || '';
    columnsInput.addEventListener('input', () => {
      task.__wizard.columnsText = columnsInput.value;
      syncTaskParametersFromWizard(task, 'databaseQuery');
    });
    columnsWrapper.appendChild(columnsInput);
    container.appendChild(columnsWrapper);

    const orderWrapper = createTaskFieldWrapper('Order by');
    const orderRow = document.createElement('div');
    orderRow.className = 'editor-task-helper-inline';
    const orderColumn = document.createElement('input');
    orderColumn.type = 'text';
    orderColumn.placeholder = 'created_date';
    orderColumn.value = state.orderByColumn || '';
    orderColumn.addEventListener('input', () => {
      task.__wizard.orderByColumn = orderColumn.value;
      syncTaskParametersFromWizard(task, 'databaseQuery');
    });
    const orderDirection = document.createElement('select');
    ['ASC', 'DESC'].forEach((direction) => {
      const option = document.createElement('option');
      option.value = direction;
      option.textContent = direction;
      if (direction === (state.orderByDirection || 'ASC')) option.selected = true;
      orderDirection.appendChild(option);
    });
    orderDirection.addEventListener('change', () => {
      task.__wizard.orderByDirection = orderDirection.value;
      syncTaskParametersFromWizard(task, 'databaseQuery');
    });
    orderRow.appendChild(orderColumn);
    orderRow.appendChild(orderDirection);
    orderWrapper.appendChild(orderRow);
    container.appendChild(orderWrapper);

    const limitWrapper = createTaskFieldWrapper('Limit');
    const limitInput = document.createElement('input');
    limitInput.type = 'number';
    limitInput.min = '1';
    limitInput.placeholder = '100';
    limitInput.value = state.limit || '';
    limitInput.addEventListener('input', () => {
      task.__wizard.limit = limitInput.value;
      syncTaskParametersFromWizard(task, 'databaseQuery');
    });
    limitWrapper.appendChild(limitInput);
    container.appendChild(limitWrapper);
  }

  if (shouldShowValues) {
    const valuesSection = document.createElement('div');
    valuesSection.className = 'editor-task-helper-group';
    const valuesLabel = document.createElement('div');
    valuesLabel.className = 'editor-task-helper-group-title';
    valuesLabel.textContent = 'Values';
    valuesSection.appendChild(valuesLabel);

    (state.values || []).forEach((entry, valueIndex) => {
      const row = document.createElement('div');
      row.className = 'editor-task-helper-row';
      const columnInput = document.createElement('input');
      columnInput.type = 'text';
      columnInput.placeholder = 'column';
      columnInput.value = entry.column || '';
      columnInput.addEventListener('input', () => {
        task.__wizard.values[valueIndex].column = columnInput.value;
        syncTaskParametersFromWizard(task, 'databaseQuery');
      });
      const valueInput = document.createElement('input');
      valueInput.type = 'text';
      valueInput.placeholder = 'value';
      valueInput.value = entry.value || '';
      valueInput.addEventListener('input', () => {
        task.__wizard.values[valueIndex].value = valueInput.value;
        syncTaskParametersFromWizard(task, 'databaseQuery');
      });
      const removeBtn = createDeleteIconButton(() => {
        task.__wizard.values.splice(valueIndex, 1);
        if (task.__wizard.values.length === 0) {
          task.__wizard.values.push({ column: '', value: '' });
        }
        syncTaskParametersFromWizard(task, 'databaseQuery');
        renderEditorTasks();
      }, 'Delete value');
      row.appendChild(columnInput);
      row.appendChild(valueInput);
      row.appendChild(removeBtn);
      valuesSection.appendChild(row);
    });

    valuesSection.appendChild(createWizardRowControls(task, 'values'));
    container.appendChild(valuesSection);
  }

  if (state.operation === 'upload') {
    const sourceWrapper = createTaskFieldWrapper('Source CSV');
    const sourceInput = document.createElement('input');
    sourceInput.type = 'text';
    sourceInput.placeholder = '{RUN_TEMP_DIR}/data.csv or {ETC_DIR}/data.csv';
    sourceInput.value = state.source || '';
    sourceInput.addEventListener('input', () => {
      task.__wizard.source = sourceInput.value;
      syncTaskParametersFromWizard(task, 'databaseQuery');
    });
    sourceWrapper.appendChild(sourceInput);
    container.appendChild(sourceWrapper);
  }

  if (shouldShowConditions) {
    const conjunctionWrapper = createTaskFieldWrapper('Condition logic');
    const conjunctionSelect = document.createElement('select');
    ['AND', 'OR'].forEach((value) => {
      const option = document.createElement('option');
      option.value = value;
      option.textContent = value;
      if (value === (state.conjunction || 'AND')) option.selected = true;
      conjunctionSelect.appendChild(option);
    });
    conjunctionSelect.addEventListener('change', () => {
      task.__wizard.conjunction = conjunctionSelect.value;
      syncTaskParametersFromWizard(task, 'databaseQuery');
    });
    conjunctionWrapper.appendChild(conjunctionSelect);
    container.appendChild(conjunctionWrapper);

    const conditionsSection = document.createElement('div');
    conditionsSection.className = 'editor-task-helper-group';
    const conditionsLabel = document.createElement('div');
    conditionsLabel.className = 'editor-task-helper-group-title';
    conditionsLabel.textContent = 'Conditions';
    conditionsSection.appendChild(conditionsLabel);

    (state.conditions || []).forEach((condition, conditionIndex) => {
      const row = document.createElement('div');
      row.className = 'editor-task-helper-row editor-task-helper-row-wide';
      const columnInput = document.createElement('input');
      columnInput.type = 'text';
      columnInput.placeholder = 'column';
      columnInput.value = condition.column || '';
      columnInput.addEventListener('input', () => {
        task.__wizard.conditions[conditionIndex].column = columnInput.value;
        syncTaskParametersFromWizard(task, 'databaseQuery');
      });
      const operatorSelect = document.createElement('select');
      ['=', '!=', '>', '>=', '<', '<=', 'LIKE', 'IN', 'IS NULL', 'IS NOT NULL'].forEach((operator) => {
        const option = document.createElement('option');
        option.value = operator;
        option.textContent = operator;
        if (operator === (condition.operator || '=')) option.selected = true;
        operatorSelect.appendChild(option);
      });
      operatorSelect.addEventListener('change', () => {
        task.__wizard.conditions[conditionIndex].operator = operatorSelect.value;
        syncTaskParametersFromWizard(task, 'databaseQuery');
        renderEditorTasks();
      });
      const valueInput = document.createElement('input');
      valueInput.type = 'text';
      valueInput.placeholder = 'value';
      valueInput.value = condition.value || '';
      valueInput.disabled = ['IS NULL', 'IS NOT NULL'].includes(condition.operator || '=');
      valueInput.addEventListener('input', () => {
        task.__wizard.conditions[conditionIndex].value = valueInput.value;
        syncTaskParametersFromWizard(task, 'databaseQuery');
      });
      const removeBtn = createDeleteIconButton(() => {
        task.__wizard.conditions.splice(conditionIndex, 1);
        if (task.__wizard.conditions.length === 0) {
          task.__wizard.conditions.push({ column: '', operator: '=', value: '' });
        }
        syncTaskParametersFromWizard(task, 'databaseQuery');
        renderEditorTasks();
      }, 'Delete condition');
      row.appendChild(columnInput);
      row.appendChild(operatorSelect);
      row.appendChild(valueInput);
      row.appendChild(removeBtn);
      conditionsSection.appendChild(row);
    });

    conditionsSection.appendChild(createWizardRowControls(task, 'conditions'));
    container.appendChild(conditionsSection);
  }
}

function renderTaskParametersEditor(task, index, body, engine) {
  const wizardType = getTaskWizardType(engine);
  const paramsWrapper = document.createElement('div');
  const ui = ensureTaskUiState(task);

  if (wizardType) {
    ensureTaskWizardHydrated(task, wizardType);
  }

  const paramsHeader = document.createElement('div');
  paramsHeader.className = 'editor-task-field-header';

  const paramsLabel = document.createElement('label');
  paramsLabel.textContent = 'Parameters';
  paramsHeader.appendChild(paramsLabel);

  const paramsTools = document.createElement('div');
  paramsTools.className = 'editor-task-field-tools';

  const variablesBtn = document.createElement('button');
  variablesBtn.type = 'button';
  variablesBtn.className = 'text-link-subtle editor-task-vars-link';
  variablesBtn.textContent = 'variables';
  variablesBtn.addEventListener('click', () => {
    bindTaskVariablesSearch();
    openTaskVariablesModal(index, paramsTextarea, engine);
  });
  paramsTools.appendChild(variablesBtn);

  if (wizardType) {
    const wizardBtn = document.createElement('button');
    wizardBtn.type = 'button';
    wizardBtn.className = 'editor-task-tool-btn';
    wizardBtn.title = ui.rawMode ? 'Switch to guided mode' : 'Switch to raw mode';
    wizardBtn.setAttribute('aria-label', ui.rawMode ? 'Switch to guided mode' : 'Switch to raw mode');
    wizardBtn.setAttribute('aria-pressed', ui.rawMode ? 'false' : 'true');
    if (!ui.rawMode) {
      wizardBtn.classList.add('is-active');
    }
    wizardBtn.textContent = ui.rawMode ? 'raw' : 'wiz';
    wizardBtn.addEventListener('click', () => {
      ui.rawMode = !ui.rawMode;
      if (!ui.rawMode) {
        hydrateTaskWizardState(task, wizardType);
      }
      renderEditorTasks();
    });
    paramsTools.appendChild(wizardBtn);
  }

  paramsHeader.appendChild(paramsTools);
  paramsWrapper.appendChild(paramsHeader);

  const helperNotice = document.createElement('div');
  helperNotice.className = ui.loadError ? 'editor-task-helper-error' : 'editor-task-helper-note';

  if (wizardType) {
    if (ui.loadError) {
      helperNotice.className = 'editor-task-helper-error';
      helperNotice.textContent = ui.loadError;
      paramsWrapper.appendChild(helperNotice);
    } else if (ui.advancedNotice) {
      helperNotice.className = 'editor-task-helper-note';
      helperNotice.textContent = ui.advancedNotice;
      paramsWrapper.appendChild(helperNotice);
    }

    if (!ui.rawMode) {
      const helperPanel = document.createElement('div');
      helperPanel.className = 'editor-task-helper-panel';
      if (wizardType === 'python') {
        renderPythonTaskWizard(task, helperPanel);
      } else if (wizardType === 'puppeteer') {
        renderPuppeteerTaskWizard(task, helperPanel);
      } else if (wizardType === 'databaseQuery') {
        renderDatabaseQueryTaskWizard(task, helperPanel);
      } else if (wizardType === 'httpRequest') {
        renderHttpRequestTaskWizard(task, helperPanel);
      } else if (wizardType === 'runJob') {
        renderRunJobTaskWizard(task, helperPanel);
      }
      paramsWrapper.appendChild(helperPanel);
    }
  }

  const paramsTextarea = document.createElement('textarea');
  paramsTextarea.rows = (wizardType === 'databaseQuery' || wizardType === 'httpRequest') ? 8 : 3;
  paramsTextarea.placeholder = wizardType === 'databaseQuery'
    ? 'Enter query JSON'
    : (wizardType === 'runJob'
      ? 'Enter Run Job JSON'
      : (wizardType === 'httpRequest' ? 'Enter HTTP Request JSON' : 'Enter command parameters or arguments'));
  paramsTextarea.value = typeof task.parameters === 'object' && task.parameters !== null
    ? JSON.stringify(task.parameters, null, 2)
    : (task.parameters || '');
  paramsTextarea.style.display = !wizardType || ui.rawMode ? 'block' : 'none';
  paramsTextarea.addEventListener('focus', () => {
    setActiveTaskVariablesTarget(index, paramsTextarea, engine);
  });
  paramsTextarea.addEventListener('click', () => {
    setActiveTaskVariablesTarget(index, paramsTextarea, engine);
  });
  paramsTextarea.addEventListener('input', () => {
    currentJob.tasks[index].parameters = paramsTextarea.value;
    if (wizardType && ui.rawMode) {
      ui.loadError = '';
      ui.advancedNotice = '';
    }
  });
  paramsWrapper.appendChild(paramsTextarea);

  if (wizardType === 'runJob' && ui.rawMode) {
    const mappingWrapper = document.createElement('div');
    mappingWrapper.className = 'editor-task-raw-subfield';

    const mappingLabel = document.createElement('label');
    mappingLabel.textContent = 'Input mapping JSON';
    mappingWrapper.appendChild(mappingLabel);

    const mappingTextarea = document.createElement('textarea');
    mappingTextarea.rows = 4;
    mappingTextarea.placeholder = '{"FILE_PATH":"{ITEM}"}';
    mappingTextarea.value = typeof task.input_mapping === 'object' && task.input_mapping !== null
      ? JSON.stringify(task.input_mapping, null, 2)
      : (task.input_mapping || '');
    mappingTextarea.addEventListener('input', () => {
      currentJob.tasks[index].input_mapping = mappingTextarea.value;
      ui.loadError = '';
      ui.advancedNotice = '';
    });
    mappingWrapper.appendChild(mappingTextarea);
    paramsWrapper.appendChild(mappingWrapper);
  }

  body.appendChild(paramsWrapper);
}

function sanitizeTaskForPersistence(task) {
  return {
    id: task.id || null,
    name: task.name || '',
    description: task.description || '',
    engine_id: task.engine_id || null,
    parameters: task.parameters,
    qualifier_type: task.qualifier_type || 'none',
    qualifier_source: task.qualifier_source || '',
    input_mapping: task.input_mapping || '',
    output_to: task.output_to || '',
    max_retries: task.max_retries != null ? task.max_retries : 0,
    task_order: task.task_order != null ? task.task_order : null,
  };
}

function addJob() {
  if (!requireAdmin('Creating jobs')) return;

  newJob();
  showPage('jobs-editor-page');
}

function closeJobEditor() {
  showJobs();
}

function newJob() {
  currentJob = {
    description: "",
    authorId: currentUser?.id || null,
    owner: "",
    name: "",
    execute_access_user_ids: currentUser?.id ? [currentUser.id] : [],
    additional_notification_recipients: "",
    email_failures_only: 0,
    tasks: []
  };
  additionalRecipientsTokens = [];
  renderJobEditor();
}

async function renderJobEditor() {
  await ensureJobEditorEnginesLoaded(true);
  resetTaskWizardOptionsCache();
  taskVariablesState.settingsKeysLoaded = false;
  taskVariablesState.settingsKeysLoadedAt = 0;
  document.getElementById('jobDescription').value = currentJob.description || "";
  document.getElementById('jobName').value = currentJob.name || "";
  const exportBtn = document.getElementById('job-editor-export-btn');
  if (exportBtn) {
    exportBtn.style.display = currentJob.id ? 'inline-flex' : 'none';
  }
  const recipients = currentJob.additional_notification_recipients || "";
  additionalRecipientsTokens = recipients
    .split(/[;,]/)
    .map(entry => entry.trim())
    .filter(Boolean);
  renderRecipientsTokens();
  document.getElementById('jobEmailFailuresOnly').checked = currentJob.email_failures_only === 1;

  // Load users and populate owner dropdown
  const users = await get('/api/users?all=true');
  jobEditorUsersCache = Array.isArray(users) ? users.slice() : [];
  const ownerSelect = document.getElementById('jobOwner');
  const authorId = Number(currentJob.authorId || currentUser?.id || 0) || null;
  ownerSelect.innerHTML = '<option value="">-- Select Owner --</option>';
  const selectedExecuteIds = new Set(
    (Array.isArray(currentJob.execute_access_user_ids) ? currentJob.execute_access_user_ids : [])
      .map((value) => Number.parseInt(value, 10))
      .filter((value) => Number.isInteger(value) && value > 0)
  );
  if (authorId) {
    selectedExecuteIds.add(authorId);
    currentJob.authorId = authorId;
  }
  users.forEach(user => {
    const option = document.createElement('option');
    option.value = user.id;
    option.textContent = user.username;
    if (currentJob.owner === user.id) option.selected = true;
    ownerSelect.appendChild(option);
  });
  currentJob.execute_access_user_ids = Array.from(selectedExecuteIds);
  renderJobExecuteAccessTokens();
  updateJobExecuteAccessModalState();

  // Set status dropdown
  document.getElementById('jobStatus').value = currentJob.status || 'enabled';

  renderEditorTasks();
}

function renderRecipientsTokens() {
  const list = document.getElementById('jobAdditionalRecipientsList');
  const input = document.getElementById('jobAdditionalRecipientsInput');
  if (!list || !input) return;

  list.innerHTML = '';
  additionalRecipientsTokens.forEach((token, index) => {
    const chip = document.createElement('span');
    chip.className = 'token-chip';
    chip.textContent = token;

    const removeBtn = document.createElement('button');
    removeBtn.type = 'button';
    removeBtn.textContent = '×';
    removeBtn.addEventListener('click', () => {
      additionalRecipientsTokens.splice(index, 1);
      renderRecipientsTokens();
    });

    chip.appendChild(removeBtn);
    list.appendChild(chip);
  });

  input.value = '';
}

function addRecipientsFromInput() {
  const input = document.getElementById('jobAdditionalRecipientsInput');
  if (!input) return;
  const raw = input.value.trim();
  if (!raw) return;
  const entries = raw
    .split(/[;,]/)
    .map(entry => entry.trim())
    .filter(Boolean);
  entries.forEach(entry => {
    if (!additionalRecipientsTokens.includes(entry)) {
      additionalRecipientsTokens.push(entry);
    }
  });
  renderRecipientsTokens();
}

function renderEditorTasks() {
  const taskListEl = document.getElementById('editorTaskList');
  const taskStatusEl = document.getElementById('editorTaskStatus');
  taskListEl.innerHTML = "";
  taskStatusEl.textContent = "";

  if (!currentJob.tasks || currentJob.tasks.length === 0) {
    taskStatusEl.textContent = "No tasks defined yet. Use '+' to create one.";
    return;
  }

  currentJob.tasks.forEach((task, index) => {
    const card = document.createElement("div");
    card.className = "editor-task-card";

    // Header (task name)
    const header = document.createElement("div");
    header.className = "editor-task-header";

    const nameInput = document.createElement("input");
    nameInput.type = "text";
    nameInput.value = task.name || "";
    nameInput.addEventListener("input", () => {
      currentJob.tasks[index].name = nameInput.value;
    });

    header.appendChild(nameInput);
    card.appendChild(header);

    // Body
    const body = document.createElement("div");
    body.className = "editor-task-body";

    // Description
    const descWrapper = createEditorInput("Description", task.description || "",
      (value) => currentJob.tasks[index].description = value, true);
    body.appendChild(descWrapper);

    // Engine
    const engineWrapper = document.createElement("div");
    const engineLabel = document.createElement("label");
    engineLabel.textContent = "Engine";
    engineWrapper.appendChild(engineLabel);

    const engineSelect = document.createElement("select");
    const emptyOpt = document.createElement("option");
    emptyOpt.value = "";
    emptyOpt.textContent = "-- select engine --";
    engineSelect.appendChild(emptyOpt);
    jobEditorEnginesCache.forEach((engine) => {
      const opt = document.createElement("option");
      opt.value = engine.id;
      opt.textContent = engine.name;
      if (engine.id == (task.engine_id || "")) opt.selected = true;
      engineSelect.appendChild(opt);
    });

    engineSelect.addEventListener("change", () => {
      currentJob.tasks[index].engine_id = engineSelect.value ? parseInt(engineSelect.value) : null;
      const ui = ensureTaskUiState(currentJob.tasks[index]);
      ui.rawMode = false;
      currentJob.tasks[index].__wizard = null;
      renderEditorTasks();
    });
    engineWrapper.appendChild(engineSelect);
    body.appendChild(engineWrapper);

    renderTaskExecutionEditor(task, index, body);

    renderTaskParametersEditor(task, index, body, getJobEditorEngineById(task.engine_id));

    // Output to
    body.appendChild(createEditorInput("Output to", task.output_to || "",
      (value) => currentJob.tasks[index].output_to = value, false));

    // Max retries
    const maxRetriesWrapper = document.createElement("div");
    const maxRetriesLabel = document.createElement("label");
    maxRetriesLabel.textContent = "Max retries";
    maxRetriesWrapper.appendChild(maxRetriesLabel);

    const maxRetriesInput = document.createElement("input");
    maxRetriesInput.type = "number";
    maxRetriesInput.min = "0";
    maxRetriesInput.value = (task.max_retries != null ? task.max_retries : 0);
    maxRetriesInput.addEventListener("input", () => {
      currentJob.tasks[index].max_retries = parseInt(maxRetriesInput.value || "0", 10);
    });
    maxRetriesWrapper.appendChild(maxRetriesInput);
    body.appendChild(maxRetriesWrapper);

    card.appendChild(body);

    // Actions
    const actions = document.createElement("div");
    actions.className = "editor-task-actions";
    const upBtn = createActionIconButton(
      '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M6 15l6-6 6 6" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
      { title: 'Move task up', onClick: () => moveEditorTask(index, index - 1), disabled: index === 0 }
    );
    const downBtn = createActionIconButton(
      '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M6 9l6 6 6-6" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
      { title: 'Move task down', onClick: () => moveEditorTask(index, index + 1), disabled: index === currentJob.tasks.length - 1 }
    );
    const removeBtn = createActionIconButton(
      '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M3 6h18" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/><path d="M10 11v6" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/><path d="M14 11v6" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
      { title: 'Delete task', onClick: () => removeEditorTask(index) }
    );

    actions.appendChild(upBtn);
    actions.appendChild(downBtn);
    actions.appendChild(removeBtn);
    card.appendChild(actions);

    taskListEl.appendChild(card);
  });
}

function normalizeEmailList(value) {
  if (!value) return '';
  const emails = value
    .split(/[;,]/)
    .map(entry => entry.trim())
    .filter(Boolean);
  return emails.join(', ');
}

function validateEmailList(value) {
  if (!value) return [];
  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  const emails = value
    .split(/[;,]/)
    .map(entry => entry.trim())
    .filter(Boolean);
  const invalid = emails.filter(email => !emailRegex.test(email));
  return invalid;
}

function getSelectedJobExecuteAccessUserIds() {
  const selected = new Set(
    (Array.isArray(currentJob.execute_access_user_ids) ? currentJob.execute_access_user_ids : [])
      .map((value) => Number.parseInt(value, 10))
      .filter((value) => Number.isInteger(value) && value > 0)
  );
  const authorId = Number(currentJob.authorId || currentUser?.id || 0);
  if (Number.isInteger(authorId) && authorId > 0) {
    selected.add(authorId);
  }
  return Array.from(selected).sort((a, b) => a - b);
}

function renderJobExecuteAccessTokens() {
  const container = document.getElementById('jobExecuteAccessList');
  if (!container) return;

  container.innerHTML = '';
  const authorId = Number(currentJob.authorId || currentUser?.id || 0);
  const selectedIds = getSelectedJobExecuteAccessUserIds();
  currentJob.execute_access_user_ids = selectedIds;

  if (!selectedIds.length) {
    const empty = document.createElement('div');
    empty.className = 'execute-access-empty';
    empty.textContent = 'No execute access entries configured.';
    container.appendChild(empty);
    return;
  }

  selectedIds.forEach((userId) => {
    const user = jobEditorUsersCache.find((entry) => Number(entry.id) === Number(userId));
    const chip = document.createElement('span');
    chip.className = 'execute-access-chip';
    chip.textContent = user ? user.username : `User #${userId}`;

    if (authorId === userId) {
      chip.textContent += ' (author)';
    } else {
      const removeBtn = document.createElement('button');
      removeBtn.type = 'button';
      removeBtn.className = 'execute-access-chip-remove';
      removeBtn.setAttribute('aria-label', `Remove ${chip.textContent}`);
      removeBtn.textContent = 'x';
      removeBtn.addEventListener('click', () => {
        currentJob.execute_access_user_ids = selectedIds.filter((id) => Number(id) !== Number(userId));
        renderJobExecuteAccessTokens();
        updateJobExecuteAccessModalState();
      });
      chip.appendChild(removeBtn);
    }

    container.appendChild(chip);
  });
}

function openJobExecuteAccessModal() {
  const modal = document.getElementById('job-execute-access-modal');
  const select = document.getElementById('jobExecuteAccessAddUser');
  const authorId = Number(currentJob.authorId || currentUser?.id || 0);
  const selectedIds = new Set(getSelectedJobExecuteAccessUserIds());

  select.innerHTML = '<option value="">-- Select User --</option>';
  jobEditorUsersCache
    .filter((user) => Number(user.id) !== authorId && !selectedIds.has(Number(user.id)))
    .sort((a, b) => String(a.username || '').localeCompare(String(b.username || '')))
    .forEach((user) => {
      const option = document.createElement('option');
      option.value = user.id;
      option.textContent = user.username;
      select.appendChild(option);
    });

  select.value = '';
  updateJobExecuteAccessModalState();
  modal.style.display = 'flex';
}

function closeJobExecuteAccessModal() {
  const modal = document.getElementById('job-execute-access-modal');
  const select = document.getElementById('jobExecuteAccessAddUser');
  if (select) {
    select.value = '';
  }
  updateJobExecuteAccessModalState();
  if (modal) {
    modal.style.display = 'none';
  }
}

function updateJobExecuteAccessModalState() {
  const select = document.getElementById('jobExecuteAccessAddUser');
  const saveBtn = document.getElementById('jobExecuteAccessSaveBtn');
  if (!saveBtn || !select) return;
  saveBtn.disabled = !String(select.value || '').trim();
}

function saveJobExecuteAccessSelection() {
  const select = document.getElementById('jobExecuteAccessAddUser');
  const userId = Number.parseInt(select?.value || '', 10);
  if (!Number.isInteger(userId) || userId <= 0) {
    updateJobExecuteAccessModalState();
    return;
  }

  const selectedIds = new Set(getSelectedJobExecuteAccessUserIds());
  selectedIds.add(userId);
  currentJob.execute_access_user_ids = Array.from(selectedIds).sort((a, b) => a - b);
  renderJobExecuteAccessTokens();
  closeJobExecuteAccessModal();
}

function buildJobSummaryData() {
  const ownerSelect = document.getElementById('jobOwner');
  const ownerLabel = ownerSelect && ownerSelect.selectedOptions && ownerSelect.selectedOptions[0]
    ? ownerSelect.selectedOptions[0].textContent
    : '';
  const ownerId = ownerSelect && ownerSelect.value ? parseInt(ownerSelect.value, 10) : currentJob.owner || null;
  const executeAccessUserIds = getSelectedJobExecuteAccessUserIds();

  return {
    id: currentJob.id || null,
    name: document.getElementById('jobName').value.trim(),
    description: document.getElementById('jobDescription').value.trim(),
    user_id: currentJob.authorId || currentUser?.id || null,
    owner: ownerId,
    owner_name: ownerLabel || currentJob.ownerUsername || '',
    execute_access_user_ids: executeAccessUserIds,
    status: document.getElementById('jobStatus').value || currentJob.status || '',
    additional_notification_recipients: normalizeEmailList(
      additionalRecipientsTokens.join(', ')
    ),
    email_failures_only: document.getElementById('jobEmailFailuresOnly').checked ? 1 : 0,
    tasks: Array.isArray(currentJob.tasks) ? currentJob.tasks.map(sanitizeTaskForPersistence) : []
  };
}

async function exportJobPdf() {
  const job = buildJobSummaryData();
  const statusEl = document.getElementById('editorTaskStatus');

  try {
    const res = await fetch('/api/jobs/pdf', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(job)
    });

    if (res.status === 401) {
      showAuth();
      return;
    }

    if (!res.ok) {
      const errorText = await res.text();
      if (statusEl) statusEl.textContent = errorText || 'Failed to generate PDF.';
      return;
    }

    const blob = await res.blob();
    const disposition = res.headers.get('content-disposition') || '';
    const match = disposition.match(/filename=\"?([^\";]+)\"?/i);
    const fileName = match ? match[1] : `${(job.name || 'job').replace(/[^a-zA-Z0-9_-]+/g, '_')}.pdf`;

    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = fileName;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);

    if (statusEl) statusEl.textContent = '';
  } catch (error) {
    if (statusEl) statusEl.textContent = 'Failed to generate PDF.';
  }
}

function createEditorInput(labelText, value, onChange, isTextarea) {
  const wrapper = document.createElement("div");

  const label = document.createElement("label");
  label.textContent = labelText;
  wrapper.appendChild(label);

  let input;
  if (isTextarea) {
    input = document.createElement("textarea");
    input.rows = 2;
  } else {
    input = document.createElement("input");
    input.type = "text";
  }
  input.value = value;
  input.addEventListener("input", () => onChange(input.value));
  wrapper.appendChild(input);

  return wrapper;
}

function renderTaskExecutionEditor(task, index, body) {
  const panel = document.createElement('div');
  panel.className = 'editor-task-execution-panel';

  const title = document.createElement('div');
  title.className = 'editor-task-helper-group-title';
  title.textContent = 'Execution';
  panel.appendChild(title);

  const modeWrapper = createTaskFieldWrapper('Mode');
  const modeSelect = document.createElement('select');
  modeSelect.innerHTML = '<option value="none">Run once</option><option value="for_each_item">For Each Item in</option>';
  modeSelect.value = task.qualifier_type || 'none';
  modeSelect.addEventListener('change', () => {
    currentJob.tasks[index].qualifier_type = modeSelect.value;
    if (modeSelect.value !== 'for_each_item') {
      currentJob.tasks[index].qualifier_source = '';
    }
    renderEditorTasks();
  });
  modeWrapper.appendChild(modeSelect);
  panel.appendChild(modeWrapper);

  if ((task.qualifier_type || 'none') === 'for_each_item') {
    const sourceWrapper = createTaskFieldWrapper('For Each Item in');
    const sourceInput = document.createElement('input');
    sourceInput.type = 'text';
    sourceInput.placeholder = '{TASK_OUTPUT}, {TASK_FILE}, or {ETC_DIR}/file-list.txt';
    sourceInput.value = task.qualifier_source || '';
    sourceInput.addEventListener('input', () => {
      currentJob.tasks[index].qualifier_source = sourceInput.value;
    });
    sourceWrapper.appendChild(sourceInput);
    panel.appendChild(sourceWrapper);

    const note = document.createElement('div');
    note.className = 'editor-task-helper-note';
    note.textContent = 'Accepts multiline text or a path to a text file. Each non-empty line becomes one item and is exposed as {ITEM}.';
    panel.appendChild(note);
  }

  body.appendChild(panel);
}

function addTaskToEditor() {
  if (!currentJob.tasks) currentJob.tasks = [];
  currentJob.tasks.push({
    name: "New Task " + (currentJob.tasks.length + 1),
    description: "",
    engine_id: null,
    parameters: "",
    qualifier_type: 'none',
    qualifier_source: '',
    input_mapping: '',
    output_to: "",
    max_retries: 0
  });
  renderEditorTasks();
}

function removeEditorTask(index) {
  currentJob.tasks.splice(index, 1);
  renderEditorTasks();
}

function moveEditorTask(fromIndex, toIndex) {
  if (toIndex < 0 || toIndex >= currentJob.tasks.length) return;
  const task = currentJob.tasks.splice(fromIndex, 1)[0];
  currentJob.tasks.splice(toIndex, 0, task);
  renderEditorTasks();
}

function updateJobFieldsFromInputs() {
  currentJob.description = document.getElementById('jobDescription').value || "";
  currentJob.owner = parseInt(document.getElementById('jobOwner').value) || null;
  currentJob.name = document.getElementById('jobName').value || "";
  currentJob.execute_access_user_ids = getSelectedJobExecuteAccessUserIds();
  currentJob.status = document.getElementById('jobStatus').value || 'enabled';
  currentJob.additional_notification_recipients = normalizeEmailList(
    additionalRecipientsTokens.join(', ')
  );
  currentJob.email_failures_only = document.getElementById('jobEmailFailuresOnly').checked ? 1 : 0;
}

function getTaskParametersValidationText(task) {
  if (!task) return '';
  if (typeof task.parameters === 'string') {
    return task.parameters;
  }
  if (task.parameters && typeof task.parameters === 'object') {
    try {
      return JSON.stringify(task.parameters);
    } catch (error) {
      return '';
    }
  }
  return '';
}

function hasPreviousTaskMacroReference(task) {
  const text = getTaskParametersValidationText(task);
  const qualifierSource = String(task?.qualifier_source || '');
  return /\{TASK_(OUTPUT|FILE)\}/.test(text) || /\{TASK_(OUTPUT|FILE)\}/.test(qualifierSource);
}

function parseTaskInputMappingForValidation(task) {
  if (!task?.input_mapping) return {};
  if (typeof task.input_mapping === 'object' && task.input_mapping !== null) {
    return task.input_mapping;
  }
  if (typeof task.input_mapping !== 'string' || !task.input_mapping.trim()) {
    return {};
  }
  try {
    const parsed = JSON.parse(task.input_mapping);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch (_) {
    return null;
  }
}

function validateRunJobTask(task, idx, errors) {
  let parsed = task.parameters;
  if (typeof parsed === 'string') {
    if (!parsed.trim()) {
      errors.push(`Task ${idx + 1}: Run Job target is required`);
      return;
    }
    try {
      parsed = JSON.parse(parsed);
    } catch (error) {
      errors.push(`Task ${idx + 1}: Run Job parameters must be valid JSON`);
      return;
    }
  }
  const jobId = Number(parsed?.jobId);
  if (!jobId) {
    errors.push(`Task ${idx + 1}: Run Job target is required`);
  }

  const inputMapping = parseTaskInputMappingForValidation(task);
  if (inputMapping === null) {
    errors.push(`Task ${idx + 1}: input mapping must be valid JSON`);
    return;
  }
  const reservedKeys = new Set(['TASK_OUTPUT', 'TASK_FILE', 'ITEM', 'ITEM_INDEX', 'RUN_TEMP_DIR', 'ETC_DIR']);
  Object.keys(inputMapping).forEach((key) => {
    const normalizedKey = String(key || '').trim();
    if (!normalizedKey) {
      errors.push(`Task ${idx + 1}: input mapping keys cannot be blank`);
    } else if (reservedKeys.has(normalizedKey)) {
      errors.push(`Task ${idx + 1}: ${normalizedKey} is reserved and cannot be used as an input mapping key`);
    }
  });
}

function validateHttpRequestTask(task, idx, errors) {
  let parsed = task.parameters;
  if (typeof parsed === 'string') {
    if (!parsed.trim()) {
      errors.push(`Task ${idx + 1}: HTTP Request parameters are required`);
      return;
    }
    try {
      parsed = JSON.parse(parsed);
    } catch (error) {
      errors.push(`Task ${idx + 1}: HTTP Request parameters must be valid JSON`);
      return;
    }
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    errors.push(`Task ${idx + 1}: HTTP Request parameters must be a JSON object`);
    return;
  }

  if (!String(parsed.url || '').trim()) {
    errors.push(`Task ${idx + 1}: HTTP Request URL is required`);
  }

      if (!String(parsed.method || '').trim()) {
        errors.push(`Task ${idx + 1}: HTTP Request method is required`);
      }

  if (parsed.headers != null && (typeof parsed.headers !== 'object' || Array.isArray(parsed.headers))) {
    errors.push(`Task ${idx + 1}: HTTP Request headers must be a JSON object`);
  }

      if (parsed.timeoutSeconds != null) {
        const timeoutSeconds = Number(parsed.timeoutSeconds);
        if (!Number.isFinite(timeoutSeconds) || timeoutSeconds <= 0) {
          errors.push(`Task ${idx + 1}: HTTP Request timeout must be greater than 0`);
        }
      }

      if (parsed.trustCaCertificate != null && typeof parsed.trustCaCertificate !== 'boolean') {
        errors.push(`Task ${idx + 1}: HTTP Request trustCaCertificate must be true or false`);
      }
}

function validateJobEditor() {
  const errors = [];

  if (!currentJob.name || currentJob.name.trim() === "") {
    errors.push("Job name is required");
  }

  if (!currentJob.description || currentJob.description.trim() === "") {
    errors.push("Job description is required");
  }

  if (!currentJob.owner) {
    errors.push("Job owner is required");
  }

  if (currentJob.additional_notification_recipients) {
    const invalid = validateEmailList(currentJob.additional_notification_recipients);
    if (invalid.length > 0) {
      errors.push(`Additional recipients invalid: ${invalid.join(', ')}`);
    }
  }

  if (!currentJob.tasks || currentJob.tasks.length === 0) {
    errors.push("Job must have at least one task");
  } else {
    currentJob.tasks.forEach((task, idx) => {
      if (!task.name || task.name.trim() === "") {
        errors.push(`Task ${idx + 1}: name is required`);
      }
      if (!task.engine_id) {
        errors.push(`Task ${idx + 1}: engine must be selected`);
      }
      if (!task.parameters || (typeof task.parameters === 'string' ? task.parameters.trim() === "" : false)) {
        errors.push(`Task ${idx + 1}: parameters are required`);
      }
      if ((task.qualifier_type || 'none') === 'for_each_item' && !String(task.qualifier_source || '').trim()) {
        errors.push(`Task ${idx + 1}: qualifier source is required`);
      }
      if (idx === 0 && hasPreviousTaskMacroReference(task)) {
        errors.push('Task 1: TASK_OUTPUT and TASK_FILE require a previous successful task');
      }
      const engine = getJobEditorEngineById(task.engine_id);
      if (getTaskWizardType(engine) === 'runJob') {
        validateRunJobTask(task, idx, errors);
      } else if (getTaskWizardType(engine) === 'httpRequest') {
        validateHttpRequestTask(task, idx, errors);
      }
    });
  }

  return errors;
}

async function saveJobFromEditor() {
  updateJobFieldsFromInputs();

  const errors = validateJobEditor();
  if (errors.length > 0) {
    document.getElementById('editorTaskStatus').textContent = "Validation errors:\n" + errors.join("\n");
    document.getElementById('editorTaskStatus').style.color = '#8B0000';
    return;
  }

  const jobData = {
    name: currentJob.name,
    description: currentJob.description,
    owner: currentJob.owner,
    execute_access_user_ids: currentJob.execute_access_user_ids,
    status: currentJob.status || 'enabled',
    additional_notification_recipients: currentJob.additional_notification_recipients || '',
    email_failures_only: currentJob.email_failures_only || 0,
    tasks: Array.isArray(currentJob.tasks) ? currentJob.tasks.map(sanitizeTaskForPersistence) : []
  };

  let result;
  if (currentJob.id) {
    // Update existing job
    result = await put(`/api/jobs/${currentJob.id}`, jobData);
    if (result.success) {
      resetTaskWizardOptionsCache('jobs');
      document.getElementById('editorTaskStatus').textContent = 'Job updated successfully!';
      document.getElementById('editorTaskStatus').style.color = '#070';
      setTimeout(() => {
        showJobs();
      }, 1000);
    } else {
      document.getElementById('editorTaskStatus').textContent = result.error || 'Error updating job';
    }
  } else {
    // Create new job
    result = await post('/api/jobs', jobData);
    if (result.id) {
      resetTaskWizardOptionsCache('jobs');
      document.getElementById('editorTaskStatus').textContent = 'Job saved successfully!';
      document.getElementById('editorTaskStatus').style.color = '#070';
      setTimeout(() => {
        showJobs();
      }, 1000);
    } else {
      document.getElementById('editorTaskStatus').textContent = result.error || 'Error creating job';
    }
  }
}

function loadExampleJob() {
  currentJob = {
    description: "Example automation workflow",
    owner: "user@example.com",
    name: "example-job",
    tasks: [
      {
        name: "Bot Lupita Recording",
        description: "Run a puppeteer recording with Bot Lupita",
        agent: "puppetter",
        parameters: "BotLupita1.json",
        output_to: "output/lupita/example",
        max_retries: 1
      },
      {
        name: "Python Calculation",
        description: "Add two numbers using Python",
        agent: "python",
        parameters: "add(5, 3)",
        output_to: "",
        max_retries: 2
      },
      {
        name: "Echo Message",
        description: "Echo a message using Python",
        agent: "python",
        parameters: "echo('Hello from job runner!')",
        output_to: "",
        max_retries: 0
      },
      {
        name: "List Directory",
        description: "List current directory contents",
        agent: "cmd",
        parameters: "ls -la",
        output_to: "",
        max_retries: 1
      }
    ]
  };
  renderJobEditor();
  document.getElementById('editorTaskStatus').textContent = "Example job loaded. You can now modify and save it.";
  document.getElementById('editorTaskStatus').style.color = "#070";
}

// Keep job fields in sync
function editUser(row) {
  if (!requireAdmin('Editing users')) return;

  const modal = document.getElementById('edit-user-modal');
  const content = modal.querySelector('.modal-content');
  content.classList.remove('modal-add');
  content.classList.add('modal-edit');
  document.querySelector('#edit-user-modal h3').textContent = 'Edit User';
  document.getElementById('edit-id').value = row.id;
  document.getElementById('edit-username').value = row.username;
  document.getElementById('edit-username').readOnly = true;
  document.getElementById('edit-email').value = row.email || '';
  document.getElementById('password-label').style.display = 'none';
  document.getElementById('edit-name').value = row.name || '';
  document.getElementById('edit-picture').value = row.picture || '';
  document.getElementById('edit-admin').checked = !!row.admin;
  document.getElementById('edit-approved').checked = !!row.approved;
  document.getElementById('error-message').textContent = '';

  document.getElementById('user-audit-fields').style.display = 'block';
  document.getElementById('edit-user-created-date').value = formatEpochDate(row.created_date);
  document.getElementById('edit-user-modified-date').value = formatEpochDate(row.modified_date);

  if (row.modified_by) {
    get('/api/users').then((usersResponse) => {
      const users = usersResponse.data || usersResponse;
      const user = users.find(u => u.id === row.modified_by);
      document.getElementById('edit-user-modified-by').value = user ? user.username : row.modified_by;
    }).catch(() => {
      document.getElementById('edit-user-modified-by').value = row.modified_by;
    });
  } else {
    document.getElementById('edit-user-modified-by').value = '';
  }

  modal.style.display = 'flex';
}

function addUser() {
  if (!requireAdmin('Creating users')) return;

  const modal = document.getElementById('edit-user-modal');
  const content = modal.querySelector('.modal-content');
  content.classList.remove('modal-edit');
  content.classList.add('modal-add');
  document.querySelector('#edit-user-modal h3').textContent = 'Add User';
  document.getElementById('edit-id').value = '';
  document.getElementById('edit-username').value = '';
  document.getElementById('edit-username').readOnly = false;
  document.getElementById('edit-email').value = '';
  document.getElementById('password-label').style.display = 'block';
  document.getElementById('edit-name').value = '';
  document.getElementById('edit-picture').value = '';
  document.getElementById('edit-admin').checked = false;
  document.getElementById('edit-approved').checked = false;
  document.getElementById('error-message').textContent = '';
  document.getElementById('user-audit-fields').style.display = 'none';
  modal.style.display = 'flex';
}

function closeModal() {
  const modals = document.querySelectorAll('.modal');
  modals.forEach(modal => modal.style.display = 'none');

  // Clear auto-refresh interval when closing run logs modal
  if (autoRefreshInterval) {
    clearInterval(autoRefreshInterval);
    autoRefreshInterval = null;
  }
}

async function saveUser() {
  const id = document.getElementById('edit-id').value;
  const username = document.getElementById('edit-username').value;
  const email = document.getElementById('edit-email').value;
  const password = document.getElementById('edit-password').value;
  const name = document.getElementById('edit-name').value;
  const picture = document.getElementById('edit-picture').value;
  const admin = document.getElementById('edit-admin').checked ? 1 : 0;
  const approved = document.getElementById('edit-approved').checked ? 1 : 0;

  // Email validation
  if (email) {
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(email)) {
      document.getElementById('error-message').textContent = 'Please enter a valid email address';
      return;
    }
  }

  let result;
  if (id) {
    // Edit
    result = await put('/api/users/' + id, { email, name, picture, admin, approved });
  } else {
    // Add
    result = await post('/api/users', { username, password, email, name, picture, admin, approved });
  }

  if (result.success) {
    document.getElementById('error-message').textContent = '';
    closeModal();
    loadUsers();
  } else {
    document.getElementById('error-message').textContent = result.error || 'Error saving user';
  }
}

// Grid configuration for visible columns per table
let gridConfigs = null;

async function loadGridConfigs() {
  if (!gridConfigs) {
    gridConfigs = await get('/grid-configs.json?v=' + Date.now());
  }
  return gridConfigs;
}

async function loadUsers() {
  try {
    const response = await get(`/api/users?page=${usersPage.current}&pageSize=${usersPage.pageSize}`);
    const users = response.data || response;
    usersPage.total = response.total || users.length;

    const container = document.getElementById('users-list');
    const noDataMsg = document.getElementById('users-no-data');
    const configs = await loadGridConfigs();
    const visibleColumns = configs.users;

    if (users.length === 0) {
      container.style.display = 'none';
      noDataMsg.style.display = 'block';
    } else {
      container.style.display = 'block';
      noDataMsg.style.display = 'none';
      createDataGrid(container, users, (row) => editUser(row), (row) => deleteUser(row), visibleColumns, usersPage, loadUsers);
    }
  } catch (error) {
    emitComponentError('users', 'Error loading users', error);
    console.error('Error loading users:', error);
  }
}

let userToDelete = null;

function deleteUser(row) {
  if (!requireAdmin('Deleting users')) return;

  userToDelete = row;
  document.getElementById('delete-username').textContent = row.username;
  document.getElementById('delete-user-modal').style.display = 'flex';
}

async function confirmDeleteUser() {
  if (userToDelete) {
    const result = await del('/api/users/' + userToDelete.id);
    if (result.success) {
      closeModal();
      loadUsers();
      userToDelete = null;
    }
  }
}

async function loadRuns() {
  try {
    const jobs = await ensureRunsJobsLoaded();
    renderRunsJobFilter(jobs);
    const jobParam = runsJobFilterId ? `&job_id=${encodeURIComponent(runsJobFilterId)}` : '';
    const minIdParam = runsJobFilterId && runsMinIdFilter ? `&run_id_min=${encodeURIComponent(runsMinIdFilter)}` : '';
    const response = await get(`/api/runs?page=${runsPage.current}&pageSize=${runsPage.pageSize}${jobParam}${minIdParam}`);
    const runs = response.data || response;
    runsPage.total = response.total || runs.length;

    await loadRunsOutcomeChart(runsJobFilterId);

    console.log('Loaded runs:', runs);
    const container = document.getElementById('runs-list');
    const noDataMsg = document.getElementById('runs-no-data');

    // Force clear the container completely
    container.innerHTML = '';
    container.style.display = 'none';

    const configs = await loadGridConfigs();
    const visibleColumns = configs.runs || ['id', 'job_name', 'status', 'start_datetime', 'end_datetime', 'last_task_name'];

    if (runs.length === 0) {
      container.style.display = 'none';
      noDataMsg.style.display = 'block';
    } else {
      noDataMsg.style.display = 'none';
      createDataGrid(container, runs, (row) => viewRunResult(row), (row) => deleteRun(row), visibleColumns, runsPage, loadRuns);
      container.style.display = 'block';
    }
  } catch (error) {
    console.error('Error loading runs:', error);
    emitComponentError('runs', 'Error loading runs', error);
  }
}

let currentRunId = null;
let autoRefreshInterval = null;

function viewRunResult(row) {
  currentRunId = row.id;
  document.getElementById('run-logs-id').textContent = row.id;
  document.getElementById('run-logs-job').textContent = row.job_name || 'Unknown';

  const modal = document.getElementById('run-logs-modal');
  modal.style.display = 'flex';

  // Clear any existing interval
  if (autoRefreshInterval) {
    clearInterval(autoRefreshInterval);
    autoRefreshInterval = null;
  }

  loadRunLogs(row.id);
  loadRunReplays(row.id);
  loadRunScreenshots(row.id);
}

async function loadRunLogs(runId) {
  try {
    const response = await get(`/api/runs/${runId}/logs`);
    const logsTerminal = document.getElementById('run-logs-terminal');
    logsTerminal.setAttribute('data-original-logs', response.logs || '');
    logsTerminal.textContent = response.logs || 'No logs available for this run yet.';
    logsTerminal.scrollTop = logsTerminal.scrollHeight;

    console.log(`[Run Logs] Status: ${response.status}, Interval active: ${!!autoRefreshInterval}`);

    // Set up auto-refresh if status is not finished/error/aborted
    const activeStatuses = ['scheduled', 'started', 'running'];
    const isActive = activeStatuses.includes(response.status);

    if (isActive && !autoRefreshInterval) {
      console.log('[Run Logs] Starting auto-refresh (2s interval)');
      autoRefreshInterval = setInterval(() => {
        loadRunLogs(runId);
      }, 2000); // Refresh every 2 seconds
    } else if (!isActive && autoRefreshInterval) {
      // Clear interval if status is finished/error/aborted
      console.log(`[Run Logs] Stopping auto-refresh (status: ${response.status})`);
      clearInterval(autoRefreshInterval);
      autoRefreshInterval = null;
    }

    // Trigger search highlight if there's a search term
    const searchInput = document.getElementById('run-logs-search');
    if (searchInput && searchInput.value) {
      highlightRunLogsSearch();
    }
  } catch (error) {
    console.error('Error loading run logs:', error);
    emitComponentError('runs', 'Error loading run logs', error, { runId });
    document.getElementById('run-logs-terminal').textContent = 'Error loading logs: ' + error.message;
  }
}

function refreshRunLogs() {
  if (currentRunId) {
    loadRunLogs(currentRunId);
    loadRunReplays(currentRunId);
    loadRunScreenshots(currentRunId);
  }
}

async function loadRunReplays(runId) {
  const container = document.getElementById('run-replays');
  if (!container) return;
  container.innerHTML = '';

  try {
    const response = await get(`/api/runs/${runId}/replays`);
    const files = response.files || [];

    files.slice(0, 5).forEach((file) => {
      const btn = document.createElement('button');
      btn.title = file.name;
      btn.style.background = 'none';
      btn.style.border = 'none';
      btn.style.padding = '0';
      btn.style.cursor = 'pointer';
      btn.innerHTML = `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
        <rect x="3" y="4" width="18" height="16" rx="2" stroke="#333" stroke-width="2"/>
        <path d="M10 9l5 3-5 3V9z" fill="#333"/>
      </svg>`;
      btn.onclick = () => window.open(file.url, '_blank', 'noopener');
      container.appendChild(btn);
    });
  } catch (error) {
    console.error('Error loading run replays:', error);
    emitComponentError('runs', 'Error loading run replays', error, { runId });
  }
}

async function loadRunScreenshots(runId) {
  const container = document.getElementById('run-screenshots');
  if (!container) return;
  container.innerHTML = '';

  try {
    const response = await get(`/api/runs/${runId}/screenshots`);
    const files = response.files || [];

    files.slice(0, 5).forEach((file) => {
      const btn = document.createElement('button');
      btn.title = file.name;
      btn.style.background = 'none';
      btn.style.border = 'none';
      btn.style.padding = '0';
      btn.style.cursor = 'pointer';
      btn.innerHTML = `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
        <path d="M4 7h3l2-2h6l2 2h3v11H4V7z" stroke="#333" stroke-width="2" stroke-linejoin="round"/>
        <circle cx="12" cy="13" r="3" stroke="#333" stroke-width="2"/>
      </svg>`;
      btn.onclick = () => window.open(file.url, '_blank', 'noopener');
      container.appendChild(btn);
    });
  } catch (error) {
    console.error('Error loading run screenshots:', error);
    emitComponentError('runs', 'Error loading run screenshots', error, { runId });
  }
}

function highlightRunLogsSearch() {
  const searchInput = document.getElementById('run-logs-search');
  const logsTerminal = document.getElementById('run-logs-terminal');
  const searchTerm = searchInput.value.trim();

  // Get original logs from data attribute or current text
  let originalLogs = logsTerminal.getAttribute('data-original-logs') || logsTerminal.textContent;

  if (!searchTerm) {
    // No search term, show original logs
    logsTerminal.innerHTML = '';
    logsTerminal.textContent = originalLogs;
    return;
  }

  // Escape HTML special characters
  const escapeHtml = (text) => {
    const div = document.createElement('div');
    div.textContent = text;
    return div.innerHTML;
  };

  // Escape regex special characters
  const escapeRegex = (str) => str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

  // Create regex for case-insensitive search
  const regex = new RegExp(escapeRegex(searchTerm), 'gi');

  // Split into lines and highlight matches
  const lines = originalLogs.split('\n');
  const highlightedLines = lines.map(line => {
    if (!line) return '';

    const escapedLine = escapeHtml(line);
    return escapedLine.replace(regex, (match) => {
      return `<span style="background: #007bff; color: white; font-weight: bold;">${match}</span>`;
    });
  });

  logsTerminal.innerHTML = highlightedLines.join('\n');
}

let runToAbort = null;
let purgeRunsPending = false;

async function deleteRun(row) {
  runToAbort = row;
  document.getElementById('abort-run-id').textContent = row.id;
  document.getElementById('abort-run-job-name').textContent = row.job_name;
  document.getElementById('abort-run-modal').style.display = 'flex';
}

async function confirmAbortRun() {
  if (runToAbort) {
    const now = Math.floor(Date.now() / 1000);
    await put(`/api/runs/${runToAbort.id}`, {
      status: 'aborted',
      end_datetime: now
    });
    runToAbort = null;
    closeModal();
    loadRuns();
  }
}

async function confirmPurgeRuns() {
  if (!purgeRunsJobId || !isAdmin() || purgeRunsPending) {
    return;
  }
  const input = document.getElementById('purge-runs-max-id');
  const error = document.getElementById('purge-runs-error-message');
  const maxRunId = Number(input?.value);

  if (!Number.isInteger(maxRunId) || maxRunId <= 0) {
    if (error) error.textContent = 'Enter a valid run number.';
    return;
  }

  try {
    purgeRunsPending = true;
    if (error) error.textContent = '';
    const result = await post('/api/runs/purge', {
      job_id: purgeRunsJobId,
      max_run_id: maxRunId,
    });
    if (result.error) {
      throw new Error(result.error);
    }
    purgeRunsJobId = null;
    closeModal();
    await loadRuns();
  } catch (err) {
    if (error) {
      error.textContent = err.message || 'Failed to purge runs.';
    }
  } finally {
    purgeRunsPending = false;
  }
}

async function openAddRunModal() {
  // Load jobs for the dropdown
  const jobs = await get('/api/jobs?all=true&executable=true');
  const jobSelect = document.getElementById('run-job');
  jobSelect.innerHTML = '<option value="">-- Select Job --</option>';

  // Only show enabled jobs
  jobs.filter(job => job.status === 'enabled').forEach(job => {
    const option = document.createElement('option');
    option.value = job.id;
    option.textContent = job.name;
    jobSelect.appendChild(option);
  });

  // Reset form
  document.getElementById('schedule-later').checked = false;
  document.getElementById('schedule-datetime-container').style.display = 'none';
  document.getElementById('schedule-datetime').value = '';
  document.getElementById('repeat-enabled').checked = false;
  document.getElementById('repeat-options-container').style.display = 'none';
  document.getElementById('repeat-value').value = '1';
  document.getElementById('repeat-unit').value = 'hours';

  // Show modal
  const modal = document.getElementById('add-run-modal');
  modal.style.display = 'flex';
}

// Toggle schedule datetime visibility

function handleFileSelect(event) {
  const file = event.target.files[0];
  if (file) {
    document.getElementById('selected-file-name').textContent = `Selected: ${file.name}`;
  }
}

async function saveNewRun() {
  const jobId = document.getElementById('run-job').value;
  const scheduleLater = document.getElementById('schedule-later').checked;
  const errorMsg = document.getElementById('run-error-message');
  errorMsg.textContent = '';

  if (!jobId) {
    errorMsg.textContent = 'Please select a job';
    return;
  }

  let scheduledTime = 0;

  if (scheduleLater) {
    const datetimeValue = document.getElementById('schedule-datetime').value;
    if (!datetimeValue) {
      errorMsg.textContent = 'Please select a date and time';
      return;
    }

    // Convert datetime-local to epoch time
    scheduledTime = Math.floor(new Date(datetimeValue).getTime() / 1000);
  }

  // Get repeat options
  const repeatEnabled = document.getElementById('repeat-enabled').checked;
  const repeatValue = repeatEnabled ? parseInt(document.getElementById('repeat-value').value, 10) : 0;
  const repeatUnit = repeatEnabled ? document.getElementById('repeat-unit').value : 'hours';

  // Validate repeat value
  if (repeatEnabled && (!repeatValue || repeatValue < 1)) {
    errorMsg.textContent = 'Repeat value must be at least 1';
    return;
  }

  const runData = {
    job_id: parseInt(jobId),
    scheduled_time: scheduledTime,
    status: 'scheduled',
    repeat_enabled: repeatEnabled ? 1 : 0,
    repeat_value: repeatValue,
    repeat_unit: repeatUnit
  };


  try {
    await post('/api/runs', runData);
    closeModal();
    await loadRuns();
  } catch (error) {
    console.error('Error creating run:', error);
    emitComponentError('runs', 'Error creating run', error);
    errorMsg.textContent = 'Failed to create run: ' + error.message;
  }
}

async function loadEngines() {
  try {
    const response = await get(`/api/engines?page=${enginesPage.current}&pageSize=${enginesPage.pageSize}`);
    const engines = response.data || response;
    enginesPage.total = response.total || engines.length;

    const container = document.getElementById('engines-list');
    const noDataMsg = document.getElementById('engines-no-data');
    const configs = await loadGridConfigs();
    const visibleColumns = configs.engines;

    if (engines.length === 0) {
      container.style.display = 'none';
      noDataMsg.style.display = 'block';
    } else {
      container.style.display = 'block';
      noDataMsg.style.display = 'none';
      createDataGrid(container, engines, (row) => editEngine(row), (row) => deleteEngine(row), visibleColumns, enginesPage, loadEngines);
    }
  } catch (error) {
    emitComponentError('engines', 'Error loading engines', error);
    console.error('Error loading engines:', error);
  }
}

function addEngine() {
  if (!requireAdmin('Creating engines')) return;

  const modal = document.getElementById('edit-engine-modal');
  const content = modal.querySelector('.modal-content');
  content.classList.remove('modal-edit');
  content.classList.add('modal-add');
  document.querySelector('#edit-engine-modal h3').textContent = 'Add Engine';
  document.getElementById('edit-engine-id').value = '';
  document.getElementById('edit-engine-name').value = '';
  document.getElementById('edit-engine-description').value = '';
  document.getElementById('edit-engine-spawn').value = '';
  document.getElementById('engine-audit-fields').style.display = 'none';
  modal.style.display = 'flex';
}

async function editEngine(row) {
  if (!requireAdmin('Editing engines')) return;

  const modal = document.getElementById('edit-engine-modal');
  const content = modal.querySelector('.modal-content');
  content.classList.remove('modal-add');
  content.classList.add('modal-edit');
  document.querySelector('#edit-engine-modal h3').textContent = 'Edit Engine';
  document.getElementById('edit-engine-id').value = row.id;
  document.getElementById('edit-engine-name').value = row.name;
  document.getElementById('edit-engine-description').value = row.description || '';
  document.getElementById('edit-engine-spawn').value = row.spawn || '';

  // Show and populate audit fields
  document.getElementById('engine-audit-fields').style.display = 'block';
  document.getElementById('edit-engine-created-date').value = formatEpochDate(row.created_date);
  document.getElementById('edit-engine-modified-date').value = formatEpochDate(row.modified_date);

  // Resolve modified_by user ID to username
  if (row.modified_by) {
    const usersResponse = await get('/api/users');
    const users = usersResponse.data || usersResponse;
    const user = users.find(u => u.id === row.modified_by);
    document.getElementById('edit-engine-modified-by').value = user ? user.username : row.modified_by;
  } else {
    document.getElementById('edit-engine-modified-by').value = '';
  }

  modal.style.display = 'flex';
}

async function saveEngine() {
  const id = document.getElementById('edit-engine-id').value;
  const name = document.getElementById('edit-engine-name').value;
  const description = document.getElementById('edit-engine-description').value;
  const spawn = document.getElementById('edit-engine-spawn').value;

  let result;
  if (id) {
    result = await put('/api/engines/' + id, { name, description, spawn });
  } else {
    result = await post('/api/engines', { name, description, spawn });
  }

  if (result.success || result.id) {
    document.getElementById('engine-error-message').textContent = '';
    closeModal();
    loadEngines();
  } else {
    document.getElementById('engine-error-message').textContent = result.error || 'Error saving engine';
  }
}

let engineToDelete = null;

function deleteEngine(row) {
  if (!requireAdmin('Deleting engines')) return;

  engineToDelete = row;
  document.getElementById('delete-engine-name').textContent = row.name;
  document.getElementById('delete-engine-modal').style.display = 'flex';
}

async function confirmDeleteEngine() {
  if (engineToDelete) {
    const result = await del('/api/engines/' + engineToDelete.id);
    if (result.success) {
      closeModal();
      loadEngines();
      engineToDelete = null;
    }
  }
}

// Prompts (file-based)
const promptsFolder = 'prompts';
let promptToDelete = null;
let currentPromptName = null;
let promptJsonInvalid = false;

function stripJsonExtension(name) {
  if (!name) return '';
  return name.toLowerCase().endsWith('.json') ? name.slice(0, -5) : name;
}

function normalizeJsonFileName(name) {
  const trimmed = (name || '').trim();
  const withoutExt = trimmed.replace(/\.[^/.]+$/, '');
  const normalizedBase = withoutExt.toLowerCase().replace(/\s+/g, '_');
  return {
    baseName: normalizedBase,
    fileName: `${normalizedBase}.json`,
  };
}

async function loadFileGrid(folderName, listId, noDataId, pageState, visibleColumnsKey, onEdit, onDelete, reloadFn) {
  let files = [];
  try {
    const response = await get(`/api/files?folder=${encodeURIComponent(folderName)}&page=${pageState.current}&pageSize=${pageState.pageSize}`);
    files = response.data || response;
    pageState.total = response.total || files.length;
  } catch (error) {
    console.error('Error loading files:', error);
    if (folderName === promptsFolder) {
      emitComponentError('prompts', 'Error loading prompts', error);
    } else if (folderName === 'ui_flows') {
      emitComponentError('ui-flows', 'Error loading UI flows', error);
    }
    const container = document.getElementById(listId);
    if (container) {
      container.style.display = 'block';
      container.textContent = 'Error loading files: ' + (error.error || error.message || 'Unknown error');
    }
    return;
  }

  const container = document.getElementById(listId);
  const noDataMsg = document.getElementById(noDataId);
  const configs = await loadGridConfigs();
  const visibleColumns = configs[visibleColumnsKey] || (files[0] ? Object.keys(files[0]) : []);

  if (files.length === 0) {
    container.style.display = 'none';
    noDataMsg.style.display = 'block';
  } else {
    container.style.display = 'block';
    noDataMsg.style.display = 'none';
    createDataGrid(container, files, onEdit, onDelete, visibleColumns, pageState, reloadFn);
  }
}

async function loadPrompts() {
  try {
    const response = await get(`/api/files?folder=${encodeURIComponent(promptsFolder)}&page=${promptsPage.current}&pageSize=${promptsPage.pageSize}`);
    const files = response.data || response;
    promptsPage.total = response.total || files.length;

    const prompts = files.map((file) => ({
      ...file,
      file_name: file.name,
      name: stripJsonExtension(file.name),
    }));

    const container = document.getElementById('prompts-list');
    const noDataMsg = document.getElementById('prompts-no-data');
    const configs = await loadGridConfigs();
    const visibleColumns = configs.prompts;

    if (prompts.length === 0) {
      container.style.display = 'none';
      noDataMsg.style.display = 'block';
    } else {
      container.style.display = 'block';
      noDataMsg.style.display = 'none';
      createDataGrid(container, prompts, (row) => editPrompt(row), (row) => deletePrompt(row), visibleColumns, promptsPage, loadPrompts);
    }
  } catch (error) {
    console.error('Error loading files:', error);
    emitComponentError('prompts', 'Error loading prompts', error);
    const container = document.getElementById('prompts-list');
    if (container) {
      container.style.display = 'block';
      container.textContent = 'Error loading files: ' + (error.error || error.message || 'Unknown error');
    }
  }
}

function addPrompt() {
  if (!requireAdmin('Creating prompts')) return;
  currentPromptName = null;
  promptJsonInvalid = false;
  document.getElementById('prompt-modal-title').textContent = 'Add Prompt';
  const nameInput = document.getElementById('edit-prompt-name');
  nameInput.value = '';
  nameInput.readOnly = false;
  document.getElementById('edit-prompt-system').value = '';
  document.getElementById('edit-prompt-instructions').value = '';
  document.getElementById('edit-prompt-output-format').value = '';
  document.getElementById('prompt-error-message').textContent = '';
  document.getElementById('prompt-ok-btn').disabled = false;
  document.getElementById('edit-prompt-modal').style.display = 'flex';
}

async function editPrompt(row) {
  if (!requireAdmin('Editing prompts')) return;
  currentPromptName = row.file_name || row.name;
  promptJsonInvalid = false;
  document.getElementById('prompt-modal-title').textContent = 'Edit Prompt';
  const nameInput = document.getElementById('edit-prompt-name');
  nameInput.value = stripJsonExtension(currentPromptName);
  nameInput.readOnly = true;
  document.getElementById('edit-prompt-system').value = '';
  document.getElementById('edit-prompt-instructions').value = '';
  document.getElementById('edit-prompt-output-format').value = '';
  document.getElementById('prompt-error-message').textContent = '';
  document.getElementById('prompt-ok-btn').disabled = false;
  document.getElementById('edit-prompt-modal').style.display = 'flex';

  try {
    const promptFile = row.file_name || row.name;
    const response = await get(`/api/files/${encodeURIComponent(promptFile)}?folder=${encodeURIComponent(promptsFolder)}`);
    const content = response.content || '';
    try {
      const parsed = JSON.parse(content);
      document.getElementById('edit-prompt-system').value = parsed.system || '';
      document.getElementById('edit-prompt-instructions').value = parsed.instructions || '';
      document.getElementById('edit-prompt-output-format').value = parsed.output_format || '';
    } catch (parseError) {
      promptJsonInvalid = true;
      document.getElementById('prompt-error-message').textContent = 'Prompt JSON is invalid. Fix the file on disk before editing here.';
      document.getElementById('prompt-ok-btn').disabled = true;
    }
  } catch (error) {
    document.getElementById('prompt-error-message').textContent = error.error || error.message || 'Error loading prompt';
  }
}

function buildPromptContent() {
  const system = document.getElementById('edit-prompt-system').value || '';
  const instructions = document.getElementById('edit-prompt-instructions').value || '';
  const outputFormat = document.getElementById('edit-prompt-output-format').value || '';

  const payload = {
    system,
    instructions,
    output_format: outputFormat,
  };

  return JSON.stringify(payload, null, 2);
}

async function savePrompt() {
  if (!requireAdmin('Saving prompts')) return;
  if (promptJsonInvalid) {
    document.getElementById('prompt-error-message').textContent = 'Cannot save invalid JSON prompts.';
    return;
  }

  const rawName = document.getElementById('edit-prompt-name').value.trim();
  const normalized = normalizeJsonFileName(rawName);
  const name = currentPromptName ? currentPromptName : normalized.fileName;
  const content = buildPromptContent();
  if ((!rawName || !normalized.baseName) && !currentPromptName) {
    document.getElementById('prompt-error-message').textContent = 'Name is required';
    return;
  }

  let result;
  if (currentPromptName) {
    result = await put(`/api/files/${encodeURIComponent(currentPromptName)}`, { name, content, folder: promptsFolder });
  } else {
    result = await post('/api/files', { name, content, folder: promptsFolder });
  }

  if (result.success || result.name) {
    document.getElementById('prompt-error-message').textContent = '';
    closeModal();
    loadPrompts();
  } else {
    document.getElementById('prompt-error-message').textContent = result.error || 'Error saving prompt';
  }
}

function deletePrompt(row) {
  if (!requireAdmin('Deleting prompts')) return;
  promptToDelete = row;
  document.getElementById('delete-prompt-name').textContent = row.name;
  document.getElementById('delete-prompt-modal').style.display = 'flex';
}

async function confirmDeletePrompt() {
  if (promptToDelete) {
    const fileName = promptToDelete.file_name || promptToDelete.name;
    const result = await del(`/api/files/${encodeURIComponent(fileName)}?folder=${encodeURIComponent(promptsFolder)}`);
    if (result.success) {
      closeModal();
      loadPrompts();
      promptToDelete = null;
    }
  }
}

// UI Flows (file-based)
const uiFlowsFolder = 'ui_flows';
let uiFlowToDelete = null;
let currentUIFlowName = null;

async function loadUIFlows() {
  try {
    const response = await get(`/api/files?folder=${encodeURIComponent(uiFlowsFolder)}&page=${uiFlowsPage.current}&pageSize=${uiFlowsPage.pageSize}`);
    const files = response.data || response;
    uiFlowsPage.total = response.total || files.length;

    const flows = files.map((file) => ({
      ...file,
      file_name: file.name,
      name: stripJsonExtension(file.name),
    }));

    const container = document.getElementById('ui-flows-list');
    const noDataMsg = document.getElementById('ui-flows-no-data');
    const configs = await loadGridConfigs();
    const visibleColumns = configs.ui_flows;

    if (flows.length === 0) {
      container.style.display = 'none';
      noDataMsg.style.display = 'block';
    } else {
      container.style.display = 'block';
      noDataMsg.style.display = 'none';
      createDataGrid(container, flows, (row) => editUIFlow(row), (row) => deleteUIFlow(row), visibleColumns, uiFlowsPage, loadUIFlows);
    }
  } catch (error) {
    console.error('Error loading UI flows:', error);
    emitComponentError('ui-flows', 'Error loading UI flows', error);
    const container = document.getElementById('ui-flows-list');
    if (container) {
      container.style.display = 'block';
      container.textContent = 'Error loading UI flows: ' + (error.error || error.message || 'Unknown error');
    }
  }
}

function addUIFlow() {
  if (!requireAdmin('Creating UI flows')) return;
  showUIFlowsBetaForNewFlow().catch((error) => {
    console.error('Error opening UI Flows Beta for new flow:', error);
    emitComponentError('ui-flows-beta', 'Error opening new UI flow recorder', error);
  });
}

function openLegacyAddUIFlowModal(options = {}) {
  currentUIFlowName = options.currentName || null;
  document.getElementById('ui-flow-modal-title').textContent = currentUIFlowName ? 'Edit UI Flow' : 'Add UI Flow';
  const nameInput = document.getElementById('edit-ui-flow-name');
  nameInput.value = options.name || '';
  nameInput.readOnly = false;
  document.getElementById('edit-ui-flow-content').value = options.content || '';
  document.getElementById('ui-flow-error-message').textContent = '';
  document.getElementById('ui-flow-ok-btn').disabled = false;
  document.getElementById('edit-ui-flow-modal').style.display = 'flex';
}

async function showUIFlowsBetaForNewFlow() {
  if (!requireAdmin('Creating UI flows')) return;
  await ensureComponentLoaded('ui-flows-beta');
  uiFlowsBetaState.entryMode = 'ui-flows-create';
  showPage('ui-flows-beta-page');
  await resetUIFlowsBeta();
  renderUIFlowsBetaState();
}

function inferUIFlowsBetaCurrentUrl(steps) {
  if (!Array.isArray(steps)) {
    return '';
  }
  const navigateStep = steps.find((step) => step && step.type === 'navigate' && typeof step.url === 'string' && step.url.trim());
  return navigateStep ? navigateStep.url.trim() : '';
}

function applyUIFlowsBetaFlowDraft({ fileName = '', title = '', steps = [] } = {}) {
  uiFlowsBetaState.steps = Array.isArray(steps) ? steps : [];
  uiFlowsBetaState.editingFileName = fileName || '';
  uiFlowsBetaState.editingOriginalTitle = title || '';
  uiFlowsBetaState.currentUrl = inferUIFlowsBetaCurrentUrl(uiFlowsBetaState.steps);

  const {
    urlInput,
    textInput,
    nameInput,
    validateMatch,
    timeoutInput,
    scrollBlock,
    scrollDirection,
    scrollPixelsInput,
  } = getUIFlowsBetaElements();

  if (urlInput) {
    urlInput.value = uiFlowsBetaState.currentUrl || 'https://';
  }
  if (textInput) {
    textInput.value = '';
  }
  if (nameInput) {
    nameInput.value = stripJsonExtension(fileName) || title || '';
  }
  if (validateMatch) {
    validateMatch.value = 'text';
  }
  if (timeoutInput) {
    timeoutInput.value = '10000';
  }
  if (scrollBlock) {
    scrollBlock.value = 'center';
  }
  if (scrollDirection) {
    scrollDirection.value = 'down';
  }
  if (scrollPixelsInput) {
    scrollPixelsInput.value = '300';
  }
}

async function showUIFlowsBetaForEdit(fileName, content) {
  if (!requireAdmin('Editing UI flows')) return;
  await ensureComponentLoaded('ui-flows-beta');

  let parsed;
  try {
    parsed = JSON.parse(content);
  } catch (_) {
    throw new Error('This UI Flow could not be loaded into the new editor because its JSON is invalid.');
  }

  if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.steps)) {
    throw new Error('This UI Flow could not be loaded into the new editor because it does not contain a steps array.');
  }

  uiFlowsBetaState.entryMode = 'ui-flows-edit';
  showPage('ui-flows-beta-page');
  await resetUIFlowsBeta();
  applyUIFlowsBetaFlowDraft({
    fileName,
    title: typeof parsed.title === 'string' ? parsed.title : '',
    steps: parsed.steps,
  });
  setUIFlowsBetaError('');
  setUIFlowsBetaStatus('Flow loaded for editing.', 'success');
  setUIFlowsBetaSaveStatus('');
  renderUIFlowsBetaState();
  openUIFlowsBetaSaveModal();
}

function buildUIFlowsBetaLegacyDraft() {
  if (!Array.isArray(uiFlowsBetaState.steps) || uiFlowsBetaState.steps.length === 0) {
    return null;
  }

  const { rawName, payload } = buildUIFlowsBetaFlowPayload();
  return {
    name: rawName || '',
    content: JSON.stringify(payload, null, 2),
  };
}

async function openLegacyUIFlowFromBeta() {
  if (!requireAdmin('Editing UI flows')) return;
  const draft = buildUIFlowsBetaLegacyDraft();
  await ensureComponentLoaded('ui-flows');
  const currentName = uiFlowsBetaState.editingFileName || null;
  const legacyOptions = {
    ...(draft || {}),
    currentName,
  };
  uiFlowsBetaState.entryMode = 'standalone';
  await resetUIFlowsBeta();
  showPage('ui-flows-page');
  uiFlowsPage.current = 1;
  loadUIFlows();
  openLegacyAddUIFlowModal(legacyOptions);
}

async function editUIFlow(row) {
  if (!requireAdmin('Editing UI flows')) return;
  currentUIFlowName = row.file_name || row.name;

  try {
    const response = await get(`/api/files/${encodeURIComponent(currentUIFlowName)}?folder=${encodeURIComponent(uiFlowsFolder)}`);
    await showUIFlowsBetaForEdit(currentUIFlowName, response.content || '');
  } catch (error) {
    console.error('Error opening UI Flow in beta editor:', error);
    emitComponentError('ui-flows-beta', 'Error opening UI flow in beta editor', error);
    document.getElementById('ui-flow-modal-title').textContent = 'Edit UI Flow';
    const nameInput = document.getElementById('edit-ui-flow-name');
    nameInput.value = stripJsonExtension(currentUIFlowName);
    nameInput.readOnly = false;
    document.getElementById('edit-ui-flow-content').value = '';
    document.getElementById('ui-flow-error-message').textContent = error.error || error.message || '';
    document.getElementById('ui-flow-ok-btn').disabled = false;
    document.getElementById('edit-ui-flow-modal').style.display = 'flex';
    try {
      const response = await get(`/api/files/${encodeURIComponent(currentUIFlowName)}?folder=${encodeURIComponent(uiFlowsFolder)}`);
      document.getElementById('edit-ui-flow-content').value = response.content || '';
      if (!document.getElementById('ui-flow-error-message').textContent) {
        document.getElementById('ui-flow-error-message').textContent = 'Loaded in legacy editor because the new editor could not load this flow.';
      }
    } catch (legacyError) {
      document.getElementById('ui-flow-error-message').textContent = legacyError.error || legacyError.message || error.error || error.message || 'Error loading UI flow';
    }
  }
}

async function saveUIFlow() {
  if (!requireAdmin('Saving UI flows')) return;
  const rawName = document.getElementById('edit-ui-flow-name').value.trim();
  const normalized = normalizeJsonFileName(rawName);
  const name = normalized.fileName;
  const content = document.getElementById('edit-ui-flow-content').value || '';

  if (!rawName || !normalized.baseName) {
    document.getElementById('ui-flow-error-message').textContent = 'Name is required';
    return;
  }

  let result;
  if (currentUIFlowName) {
    result = await put(`/api/files/${encodeURIComponent(currentUIFlowName)}`, { name, content, folder: uiFlowsFolder });
  } else {
    result = await post('/api/files', { name, content, folder: uiFlowsFolder });
  }

  if (result.success || result.name) {
    resetTaskWizardOptionsCache('uiFlows');
    currentUIFlowName = result.name || name;
    document.getElementById('ui-flow-error-message').textContent = '';
    closeModal();
    loadUIFlows();
  } else {
    document.getElementById('ui-flow-error-message').textContent = result.error || 'Error saving UI flow';
  }
}

function deleteUIFlow(row) {
  if (!requireAdmin('Deleting UI flows')) return;
  uiFlowToDelete = row;
  document.getElementById('delete-ui-flow-name').textContent = row.name;
  document.getElementById('delete-ui-flow-modal').style.display = 'flex';
}

async function confirmDeleteUIFlow() {
  if (uiFlowToDelete) {
    const fileName = uiFlowToDelete.file_name || uiFlowToDelete.name;
    const result = await del(`/api/files/${encodeURIComponent(fileName)}?folder=${encodeURIComponent(uiFlowsFolder)}`);
    if (result.success) {
      resetTaskWizardOptionsCache('uiFlows');
      closeModal();
      loadUIFlows();
      uiFlowToDelete = null;
    }
  }
}

function initializeUIFlowsBeta() {
  const urlInput = document.getElementById('ui-flow-beta-url');
  const nameInput = document.getElementById('ui-flow-beta-name');
  const preview = document.getElementById('ui-flow-beta-preview');
  const previewShell = document.getElementById('ui-flow-beta-preview-shell');
  const templateSearch = document.getElementById('ui-flow-beta-template-search');
  const templateDescription = document.getElementById('ui-flow-beta-template-description');
  if (!urlInput || !preview || !previewShell) return;

  bindOnce(urlInput, 'betaRecorderUrlBound', (el) => {
    el.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') {
        event.preventDefault();
        if (!uiFlowsBetaState.recordingActionPending && !uiFlowsBetaState.isRecording) {
          startUIFlowsBetaRecording();
        }
      }
    });
  });

  bindOnce(nameInput, 'betaRecorderNameBound', (el) => {
    el.addEventListener('input', () => {
      renderUIFlowsBetaState();
    });
  });

  bindOnce(templateSearch, 'betaTemplateSearchBound', (el) => {
    el.addEventListener('input', () => {
      uiFlowsBetaState.templateLibraryQuery = el.value || '';
      loadUIFlowsBetaImageTemplateLibrary();
    });
  });

  bindOnce(templateDescription, 'betaTemplateDescriptionBound', (el) => {
    el.addEventListener('input', () => {
      uiFlowsBetaState.templateDescriptionDraft = el.value || '';
    });
  });

  bindOnce(preview, 'betaRecorderPreviewBound', (el) => {
    el.addEventListener('click', (event) => {
      sendUIFlowsBetaPreviewClick(event);
    });
  });

  bindOnce(previewShell, 'betaRecorderPreviewShellBound', (el) => {
    el.addEventListener('mousedown', beginUIFlowsBetaCaptureDrag);
  });

  if (!document.body.dataset.uiFlowsBetaCaptureBound) {
    document.body.dataset.uiFlowsBetaCaptureBound = 'true';
    document.addEventListener('mousemove', updateUIFlowsBetaCaptureDrag);
    document.addEventListener('mouseup', endUIFlowsBetaCaptureDrag);
  }

  if (!urlInput.value) {
    urlInput.value = 'https://';
  }
  if (currentUser || document.getElementById('app').style.display !== 'none') {
    refreshUIFlowsBetaSession(false);
  }
  renderUIFlowsBetaState();
}

function setUIFlowsBetaTypingPanelOpen(open) {
  const panel = document.querySelector('.ui-flow-beta-inline-panel');
  const content = document.getElementById('ui-flow-beta-typing-panel');
  if (!panel || !content) return;
  panel.classList.toggle('is-collapsed', !open);
  content.style.display = open ? 'block' : 'none';
}

function clearUIFlowsBetaTextInput() {
  const input = document.getElementById('ui-flow-beta-text');
  if (!input) return;
  input.value = '';
}

function getUIFlowsBetaActionLabel(action) {
  if (action === 'clear_and_type') {
    return 'Clear + Type';
  }
  if (action === 'validate') {
    return 'Validate';
  }
  if (action === 'wait_for') {
    return 'Wait For';
  }
  if (action === 'scroll_to') {
    return 'Scroll To';
  }
  if (action === 'scroll') {
    return 'Scroll';
  }
  if (action === 'click_on') {
    return 'Click On';
  }
  if (action === 'click_image') {
    return 'Click Image';
  }
  return 'Type';
}

function selectUIFlowsBetaAction(action) {
  if (action === 'clear_and_type') {
    uiFlowsBetaState.selectedAction = 'clear_and_type';
  } else if (action === 'validate') {
    uiFlowsBetaState.selectedAction = 'validate';
  } else if (action === 'wait_for') {
    uiFlowsBetaState.selectedAction = 'wait_for';
  } else if (action === 'scroll_to') {
    uiFlowsBetaState.selectedAction = 'scroll_to';
  } else if (action === 'scroll') {
    uiFlowsBetaState.selectedAction = 'scroll';
  } else if (action === 'click_on') {
    uiFlowsBetaState.selectedAction = 'click_on';
  } else if (action === 'click_image') {
    uiFlowsBetaState.selectedAction = 'click_image';
  } else {
    uiFlowsBetaState.selectedAction = 'type';
  }
  setUIFlowsBetaTypingPanelOpen(true);
  renderUIFlowsBetaState();
}

function getUIFlowsBetaElements() {
  return {
    pageTitle: document.getElementById('ui-flow-beta-page-title'),
    legacyButton: document.getElementById('ui-flow-beta-legacy-btn'),
    urlInput: document.getElementById('ui-flow-beta-url'),
    preview: document.getElementById('ui-flow-beta-preview'),
    previewEmpty: document.getElementById('ui-flow-beta-preview-empty'),
    previewShell: document.getElementById('ui-flow-beta-preview-shell'),
    captureOverlay: document.getElementById('ui-flow-beta-capture-overlay'),
    captureSelection: document.getElementById('ui-flow-beta-capture-selection'),
    currentUrl: document.getElementById('ui-flow-beta-current-url'),
    sessionBadge: document.getElementById('ui-flow-beta-session-badge'),
    textInput: document.getElementById('ui-flow-beta-text'),
    settingsPicker: document.getElementById('ui-flow-beta-settings-picker'),
    settingsPickerStatus: document.getElementById('ui-flow-beta-settings-picker-status'),
    settingsPickerList: document.getElementById('ui-flow-beta-settings-picker-list'),
    specialPicker: document.getElementById('ui-flow-beta-special-picker'),
    specialPickerStatus: document.getElementById('ui-flow-beta-special-picker-status'),
    specialPickerList: document.getElementById('ui-flow-beta-special-picker-list'),
    clickImageControls: document.getElementById('ui-flow-beta-click-image-controls'),
    clickImageStatus: document.getElementById('ui-flow-beta-click-image-status'),
    validateMatch: document.getElementById('ui-flow-beta-validate-match'),
    timeoutInput: document.getElementById('ui-flow-beta-timeout-ms'),
    scrollBlock: document.getElementById('ui-flow-beta-scroll-block'),
    scrollDirection: document.getElementById('ui-flow-beta-scroll-direction'),
    scrollPixelsInput: document.getElementById('ui-flow-beta-scroll-pixels'),
    nameInput: document.getElementById('ui-flow-beta-name'),
    status: document.getElementById('ui-flow-beta-status'),
    saveStatus: document.getElementById('ui-flow-beta-save-status'),
    saveModal: document.getElementById('ui-flow-beta-save-modal'),
    saveDetails: document.getElementById('ui-flow-beta-save-details'),
    saveToggle: document.querySelector('#ui-flow-beta-save-modal .ui-flow-beta-modal-toggle'),
    stepEditModal: document.getElementById('ui-flow-beta-step-edit-modal'),
    stepEditStatus: document.getElementById('ui-flow-beta-step-edit-status'),
    stepEditType: document.getElementById('ui-flow-beta-step-edit-type'),
    stepEditPrimaryGroup: document.getElementById('ui-flow-beta-step-edit-primary-group'),
    stepEditPrimary: document.getElementById('ui-flow-beta-step-edit-primary'),
    stepEditSelectorGroup: document.getElementById('ui-flow-beta-step-edit-selector-group'),
    stepEditSelector: document.getElementById('ui-flow-beta-step-edit-selector'),
    stepEditMatchGroup: document.getElementById('ui-flow-beta-step-edit-match-group'),
    stepEditMatch: document.getElementById('ui-flow-beta-step-edit-match'),
    stepEditTimeoutGroup: document.getElementById('ui-flow-beta-step-edit-timeout-group'),
    stepEditTimeout: document.getElementById('ui-flow-beta-step-edit-timeout'),
    stepEditBlockGroup: document.getElementById('ui-flow-beta-step-edit-block-group'),
    stepEditBlock: document.getElementById('ui-flow-beta-step-edit-block'),
    stepEditDirectionGroup: document.getElementById('ui-flow-beta-step-edit-direction-group'),
    stepEditDirection: document.getElementById('ui-flow-beta-step-edit-direction'),
    stepEditPixelsGroup: document.getElementById('ui-flow-beta-step-edit-pixels-group'),
    stepEditPixels: document.getElementById('ui-flow-beta-step-edit-pixels'),
    stepEditKeyGroup: document.getElementById('ui-flow-beta-step-edit-key-group'),
    stepEditKey: document.getElementById('ui-flow-beta-step-edit-key'),
    stepEditWidthGroup: document.getElementById('ui-flow-beta-step-edit-width-group'),
    stepEditWidth: document.getElementById('ui-flow-beta-step-edit-width'),
    stepEditHeightGroup: document.getElementById('ui-flow-beta-step-edit-height-group'),
    stepEditHeight: document.getElementById('ui-flow-beta-step-edit-height'),
    stepEditXGroup: document.getElementById('ui-flow-beta-step-edit-x-group'),
    stepEditX: document.getElementById('ui-flow-beta-step-edit-x'),
    stepEditYGroup: document.getElementById('ui-flow-beta-step-edit-y-group'),
    stepEditY: document.getElementById('ui-flow-beta-step-edit-y'),
    stepEditTemplateIdGroup: document.getElementById('ui-flow-beta-step-edit-template-id-group'),
    stepEditTemplateId: document.getElementById('ui-flow-beta-step-edit-template-id'),
    stepEditDescriptionGroup: document.getElementById('ui-flow-beta-step-edit-description-group'),
    stepEditDescription: document.getElementById('ui-flow-beta-step-edit-description'),
    stepEditConfidenceGroup: document.getElementById('ui-flow-beta-step-edit-confidence-group'),
    stepEditConfidence: document.getElementById('ui-flow-beta-step-edit-confidence'),
    previewModal: document.getElementById('ui-flow-beta-preview-modal'),
    previewStatus: document.getElementById('ui-flow-beta-preview-status'),
    previewCurrentStep: document.getElementById('ui-flow-beta-preview-current-step'),
    previewLiveImage: document.getElementById('ui-flow-beta-preview-live-image'),
    previewLiveEmpty: document.getElementById('ui-flow-beta-preview-live-empty'),
    previewSteps: document.getElementById('ui-flow-beta-preview-steps'),
    previewResumeBtn: document.getElementById('ui-flow-beta-resume-btn'),
    templatePickerModal: document.getElementById('ui-flow-beta-template-picker-modal'),
    templatePickerStatus: document.getElementById('ui-flow-beta-template-picker-status'),
    templatePickerEmpty: document.getElementById('ui-flow-beta-template-picker-empty'),
    templatePickerList: document.getElementById('ui-flow-beta-template-picker-list'),
    templatePickerPreviewCard: document.getElementById('ui-flow-beta-template-picker-preview-card'),
    templatePickerPreview: document.getElementById('ui-flow-beta-template-picker-preview'),
    templateSearchInput: document.getElementById('ui-flow-beta-template-search'),
    templateSaveModal: document.getElementById('ui-flow-beta-template-save-modal'),
    templateSaveStatus: document.getElementById('ui-flow-beta-template-save-status'),
    templateSavePreview: document.getElementById('ui-flow-beta-template-save-preview'),
    templateDescriptionInput: document.getElementById('ui-flow-beta-template-description'),
    steps: document.getElementById('ui-flow-beta-steps'),
    stepsEmpty: document.getElementById('ui-flow-beta-steps-empty'),
    stepCount: document.getElementById('ui-flow-beta-step-count'),
  };
}

function ensureUIFlowsBetaInputBindings() {
  const { textInput } = getUIFlowsBetaElements();
  if (!textInput || textInput.dataset.settingsPickerBound === 'true') {
    return;
  }
  textInput.dataset.settingsPickerBound = 'true';
  textInput.addEventListener('input', handleUIFlowsBetaTextInput);
  textInput.addEventListener('click', handleUIFlowsBetaTextInput);
  textInput.addEventListener('keyup', handleUIFlowsBetaTextInput);
  textInput.addEventListener('keydown', handleUIFlowsBetaTextKeydown);
  if (!document.body.dataset.uiFlowsBetaPickerBound) {
    document.body.dataset.uiFlowsBetaPickerBound = 'true';
    document.addEventListener('mousedown', handleUIFlowsBetaPickerDocumentClick);
  }
}

function handleUIFlowsBetaPickerDocumentClick(event) {
  if (!uiFlowsBetaState.settingsPickerVisible && !uiFlowsBetaState.specialPickerVisible) {
    return;
  }
  const { textInput, settingsPicker, specialPicker } = getUIFlowsBetaElements();
  if (textInput?.contains(event.target) || settingsPicker?.contains(event.target) || specialPicker?.contains(event.target)) {
    return;
  }
  closeUIFlowsBetaSettingsPicker();
  closeUIFlowsBetaSpecialPicker();
  renderUIFlowsBetaState();
}

function getUIFlowsBetaMacroContext(text, cursorPosition) {
  const safeText = String(text || '');
  const cursor = Math.max(0, Number.isFinite(cursorPosition) ? cursorPosition : safeText.length);
  const beforeCursor = safeText.slice(0, cursor);
  const lastOpen = beforeCursor.lastIndexOf('{');
  if (lastOpen < 0) {
    return null;
  }
  const lastClose = beforeCursor.lastIndexOf('}');
  if (lastClose > lastOpen) {
    return null;
  }
  const query = beforeCursor.slice(lastOpen + 1);
  if (/[^A-Za-z0-9_]/.test(query)) {
    return null;
  }
  return {
    start: lastOpen,
    end: cursor,
    query,
  };
}

function getUIFlowsBetaSpecialTokenContext(text, cursorPosition) {
  const safeText = String(text || '');
  const cursor = Math.max(0, Number.isFinite(cursorPosition) ? cursorPosition : safeText.length);
  const beforeCursor = safeText.slice(0, cursor);
  const lastOpen = beforeCursor.lastIndexOf('{{');
  if (lastOpen < 0) {
    return null;
  }
  const afterOpen = beforeCursor.slice(lastOpen + 2);
  if (afterOpen.includes('}')) {
    return null;
  }
  if (/[^A-Za-z_]/.test(afterOpen)) {
    return null;
  }
  return {
    start: lastOpen,
    end: cursor,
    query: afterOpen.toUpperCase(),
  };
}

function getUIFlowsBetaSpecialTokenOptions() {
  return [
    { key: 'TAB', label: 'Tab', token: '{{TAB}}' },
    { key: 'SHIFT_TAB', label: 'Shift+Tab', token: '{{SHIFT_TAB}}' },
    { key: 'ENTER', label: 'Enter', token: '{{ENTER}}' },
    { key: 'ESCAPE', label: 'Escape', token: '{{ESCAPE}}' },
    { key: 'BACKSPACE', label: 'Backspace', token: '{{BACKSPACE}}' },
    { key: 'DELETE', label: 'Delete', token: '{{DELETE}}' },
    { key: 'ARROW_UP', label: 'Arrow Up', token: '{{ARROW_UP}}' },
    { key: 'ARROW_DOWN', label: 'Arrow Down', token: '{{ARROW_DOWN}}' },
    { key: 'ARROW_LEFT', label: 'Arrow Left', token: '{{ARROW_LEFT}}' },
    { key: 'ARROW_RIGHT', label: 'Arrow Right', token: '{{ARROW_RIGHT}}' },
  ];
}

async function ensureUIFlowsBetaSettingsKeys() {
  const cacheFresh = (Date.now() - (uiFlowsBetaState.settingsKeysLoadedAt || 0)) < SETTINGS_KEYS_CACHE_TTL_MS;
  if ((uiFlowsBetaState.settingsKeysLoaded && cacheFresh) || uiFlowsBetaState.settingsKeysLoading) {
    return;
  }
  uiFlowsBetaState.settingsKeysLoading = true;
  renderUIFlowsBetaState();
  try {
    const response = await get('/api/settings?page=1&pageSize=5000');
    const rows = Array.isArray(response?.data) ? response.data : Array.isArray(response) ? response : [];
    uiFlowsBetaState.settingsKeys = rows
      .map((row) => String(row?.key || '').trim())
      .filter(Boolean)
      .sort((a, b) => a.localeCompare(b));
    uiFlowsBetaState.settingsKeysLoaded = true;
    uiFlowsBetaState.settingsKeysLoadedAt = Date.now();
  } catch (error) {
    console.error('Unable to load settings keys for UI Flows Beta:', error);
  } finally {
    uiFlowsBetaState.settingsKeysLoading = false;
    renderUIFlowsBetaState();
  }
}

function closeUIFlowsBetaSettingsPicker() {
  uiFlowsBetaState.settingsPickerVisible = false;
  uiFlowsBetaState.settingsPickerQuery = '';
  uiFlowsBetaState.settingsPickerAnchor = -1;
  uiFlowsBetaState.settingsPickerIndex = 0;
}

function closeUIFlowsBetaSpecialPicker() {
  uiFlowsBetaState.specialPickerVisible = false;
  uiFlowsBetaState.specialPickerQuery = '';
  uiFlowsBetaState.specialPickerAnchor = -1;
  uiFlowsBetaState.specialPickerIndex = 0;
}

function getFilteredUIFlowsBetaSettingsKeys() {
  const query = String(uiFlowsBetaState.settingsPickerQuery || '').trim().toUpperCase();
  const keys = Array.isArray(uiFlowsBetaState.settingsKeys) ? uiFlowsBetaState.settingsKeys : [];
  if (!query) {
    return keys;
  }
  return keys.filter((key) => key.includes(query));
}

function openUIFlowsBetaSettingsPicker(context) {
  uiFlowsBetaState.settingsPickerVisible = true;
  uiFlowsBetaState.settingsPickerQuery = String(context?.query || '').toUpperCase();
  uiFlowsBetaState.settingsPickerAnchor = Number.isInteger(context?.start) ? context.start : -1;
  uiFlowsBetaState.settingsPickerIndex = 0;
  void ensureUIFlowsBetaSettingsKeys();
}

function openUIFlowsBetaSpecialPicker(context) {
  uiFlowsBetaState.specialPickerVisible = true;
  uiFlowsBetaState.specialPickerQuery = String(context?.query || '').toUpperCase();
  uiFlowsBetaState.specialPickerAnchor = Number.isInteger(context?.start) ? context.start : -1;
  uiFlowsBetaState.specialPickerIndex = 0;
}

function getFilteredUIFlowsBetaSpecialOptions() {
  const query = String(uiFlowsBetaState.specialPickerQuery || '').trim().toUpperCase();
  const options = getUIFlowsBetaSpecialTokenOptions();
  if (!query) {
    return options;
  }
  return options.filter((option) =>
    option.key.includes(query) || option.label.toUpperCase().includes(query)
  );
}

function applyUIFlowsBetaSettingsMacro(key) {
  const { textInput } = getUIFlowsBetaElements();
  if (!textInput || !key) {
    closeUIFlowsBetaSettingsPicker();
    renderUIFlowsBetaState();
    return;
  }
  const selectionStart = Number.isFinite(textInput.selectionStart) ? textInput.selectionStart : textInput.value.length;
  const context = getUIFlowsBetaMacroContext(textInput.value, selectionStart);
  const anchor = Number.isInteger(uiFlowsBetaState.settingsPickerAnchor) && uiFlowsBetaState.settingsPickerAnchor >= 0
    ? uiFlowsBetaState.settingsPickerAnchor
    : context?.start;
  const end = context?.end ?? selectionStart;
  if (!Number.isInteger(anchor) || anchor < 0) {
    closeUIFlowsBetaSettingsPicker();
    renderUIFlowsBetaState();
    return;
  }

  let suffix = textInput.value.slice(end);
  if (suffix.startsWith('}')) {
    suffix = suffix.slice(1);
  }
  const replacement = `{${key}}`;
  textInput.value = `${textInput.value.slice(0, anchor)}${replacement}${suffix}`;
  const cursor = anchor + replacement.length;
  textInput.focus();
  textInput.setSelectionRange(cursor, cursor);
  closeUIFlowsBetaSettingsPicker();
  renderUIFlowsBetaState();
}

function applyUIFlowsBetaSpecialToken(option) {
  const { textInput } = getUIFlowsBetaElements();
  if (!textInput || !option?.token) {
    closeUIFlowsBetaSpecialPicker();
    renderUIFlowsBetaState();
    return;
  }
  const selectionStart = Number.isFinite(textInput.selectionStart) ? textInput.selectionStart : textInput.value.length;
  const context = getUIFlowsBetaSpecialTokenContext(textInput.value, selectionStart);
  const anchor = Number.isInteger(uiFlowsBetaState.specialPickerAnchor) && uiFlowsBetaState.specialPickerAnchor >= 0
    ? uiFlowsBetaState.specialPickerAnchor
    : context?.start;
  const end = context?.end ?? selectionStart;
  if (!Number.isInteger(anchor) || anchor < 0) {
    closeUIFlowsBetaSpecialPicker();
    renderUIFlowsBetaState();
    return;
  }

  let suffix = textInput.value.slice(end);
  if (suffix.startsWith('}}')) {
    suffix = suffix.slice(2);
  }
  textInput.value = `${textInput.value.slice(0, anchor)}${option.token}${suffix}`;
  const cursor = anchor + option.token.length;
  textInput.focus();
  textInput.setSelectionRange(cursor, cursor);
  closeUIFlowsBetaSpecialPicker();
  renderUIFlowsBetaState();
}

function handleUIFlowsBetaTextInput() {
  const { textInput } = getUIFlowsBetaElements();
  if (!textInput) {
    return;
  }
  const specialContext = getUIFlowsBetaSpecialTokenContext(textInput.value, textInput.selectionStart);
  if (specialContext) {
    closeUIFlowsBetaSettingsPicker();
    openUIFlowsBetaSpecialPicker(specialContext);
    renderUIFlowsBetaState();
    return;
  }
  const context = getUIFlowsBetaMacroContext(textInput.value, textInput.selectionStart);
  if (!context) {
    if (uiFlowsBetaState.settingsPickerVisible) {
      closeUIFlowsBetaSettingsPicker();
    }
    if (uiFlowsBetaState.specialPickerVisible) {
      closeUIFlowsBetaSpecialPicker();
    }
    renderUIFlowsBetaState();
    return;
  }
  closeUIFlowsBetaSpecialPicker();
  openUIFlowsBetaSettingsPicker(context);
  renderUIFlowsBetaState();
}

function handleUIFlowsBetaTextKeydown(event) {
  if (uiFlowsBetaState.specialPickerVisible) {
    const items = getFilteredUIFlowsBetaSpecialOptions();
    if (event.key === 'Escape') {
      event.preventDefault();
      closeUIFlowsBetaSpecialPicker();
      renderUIFlowsBetaState();
      return;
    }
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      if (items.length > 0) {
        uiFlowsBetaState.specialPickerIndex = Math.min(uiFlowsBetaState.specialPickerIndex + 1, items.length - 1);
        renderUIFlowsBetaState();
      }
      return;
    }
    if (event.key === 'ArrowUp') {
      event.preventDefault();
      if (items.length > 0) {
        uiFlowsBetaState.specialPickerIndex = Math.max(uiFlowsBetaState.specialPickerIndex - 1, 0);
        renderUIFlowsBetaState();
      }
      return;
    }
    if (event.key === 'Enter' || event.key === 'Tab') {
      if (items.length > 0) {
        event.preventDefault();
        applyUIFlowsBetaSpecialToken(items[uiFlowsBetaState.specialPickerIndex] || items[0]);
      }
      return;
    }
  }
  if (!uiFlowsBetaState.settingsPickerVisible) {
    return;
  }
  const items = getFilteredUIFlowsBetaSettingsKeys();
  if (event.key === 'Escape') {
    event.preventDefault();
    closeUIFlowsBetaSettingsPicker();
    renderUIFlowsBetaState();
    return;
  }
  if (event.key === 'ArrowDown') {
    event.preventDefault();
    if (items.length > 0) {
      uiFlowsBetaState.settingsPickerIndex = Math.min(uiFlowsBetaState.settingsPickerIndex + 1, items.length - 1);
      renderUIFlowsBetaState();
    }
    return;
  }
  if (event.key === 'ArrowUp') {
    event.preventDefault();
    if (items.length > 0) {
      uiFlowsBetaState.settingsPickerIndex = Math.max(uiFlowsBetaState.settingsPickerIndex - 1, 0);
      renderUIFlowsBetaState();
    }
    return;
  }
  if (event.key === 'Enter' || event.key === 'Tab') {
    if (items.length > 0) {
      event.preventDefault();
      applyUIFlowsBetaSettingsMacro(items[uiFlowsBetaState.settingsPickerIndex] || items[0]);
    }
  }
}

function resetUIFlowsBetaClickImageState() {
  uiFlowsBetaState.clickImageMode = 'idle';
  uiFlowsBetaState.clickImageStatus = '';
  uiFlowsBetaState.clickImageStatusTone = '';
  uiFlowsBetaState.captureDragActive = false;
  uiFlowsBetaState.captureStartX = 0;
  uiFlowsBetaState.captureStartY = 0;
  uiFlowsBetaState.captureBox = null;
  uiFlowsBetaState.tempTemplate = null;
  uiFlowsBetaState.templateDescriptionDraft = '';
  uiFlowsBetaState.templateLibraryLoading = false;
  uiFlowsBetaState.templateLibraryQuery = '';
  uiFlowsBetaState.selectedTemplateId = null;
}

function setUIFlowsBetaClickImageStatus(message, tone) {
  uiFlowsBetaState.clickImageStatus = message || '';
  uiFlowsBetaState.clickImageStatusTone = tone || '';
  const { clickImageStatus } = getUIFlowsBetaElements();
  if (!clickImageStatus) {
    return;
  }
  clickImageStatus.textContent = message || '';
  clickImageStatus.className = 'status';
  if (tone) {
    clickImageStatus.classList.add(`status-${tone}`);
  }
}

function shouldUseUIFlowsBetaImageCapture() {
  return (
    uiFlowsBetaState.selectedAction === 'click_image' &&
    uiFlowsBetaState.clickImageMode === 'capture' &&
    uiFlowsBetaState.sessionActive &&
    uiFlowsBetaState.mode !== 'preview' &&
    !!uiFlowsBetaState.viewport &&
    !!uiFlowsBetaState.screenshotDataUrl
  );
}

function getUIFlowsBetaPreviewPointer(event) {
  const { preview } = getUIFlowsBetaElements();
  if (!preview || !uiFlowsBetaState.viewport) {
    return null;
  }
  const rect = preview.getBoundingClientRect();
  if (!rect.width || !rect.height) {
    return null;
  }
  const localX = Math.min(Math.max(event.clientX - rect.left, 0), rect.width);
  const localY = Math.min(Math.max(event.clientY - rect.top, 0), rect.height);
  return {
    rect,
    localX,
    localY,
    viewportX: Math.round(localX * (uiFlowsBetaState.viewport.width / rect.width)),
    viewportY: Math.round(localY * (uiFlowsBetaState.viewport.height / rect.height)),
  };
}

function beginUIFlowsBetaImageTemplateCapture() {
  if (!uiFlowsBetaState.sessionActive || !uiFlowsBetaState.screenshotDataUrl) {
    setUIFlowsBetaError('Open a live preview before capturing an image template.');
    return;
  }
  uiFlowsBetaState.clickImageMode = 'capture';
  uiFlowsBetaState.captureDragActive = false;
  uiFlowsBetaState.captureBox = null;
  setUIFlowsBetaError('');
  setUIFlowsBetaClickImageStatus('Drag on the preview to capture the image template.', 'running');
  renderUIFlowsBetaState();
}

function beginUIFlowsBetaCaptureDrag(event) {
  if (!shouldUseUIFlowsBetaImageCapture()) {
    return;
  }
  const pointer = getUIFlowsBetaPreviewPointer(event);
  if (!pointer) {
    return;
  }
  event.preventDefault();
  uiFlowsBetaState.captureDragActive = true;
  uiFlowsBetaState.captureStartX = pointer.localX;
  uiFlowsBetaState.captureStartY = pointer.localY;
  uiFlowsBetaState.captureBox = {
    x: pointer.localX,
    y: pointer.localY,
    width: 1,
    height: 1,
  };
  renderUIFlowsBetaState();
}

function updateUIFlowsBetaCaptureDrag(event) {
  if (!uiFlowsBetaState.captureDragActive || !shouldUseUIFlowsBetaImageCapture()) {
    return;
  }
  const pointer = getUIFlowsBetaPreviewPointer(event);
  if (!pointer) {
    return;
  }
  event.preventDefault();
  const left = Math.min(uiFlowsBetaState.captureStartX, pointer.localX);
  const top = Math.min(uiFlowsBetaState.captureStartY, pointer.localY);
  const width = Math.abs(pointer.localX - uiFlowsBetaState.captureStartX);
  const height = Math.abs(pointer.localY - uiFlowsBetaState.captureStartY);
  uiFlowsBetaState.captureBox = { x: left, y: top, width, height };
  renderUIFlowsBetaState();
}

async function endUIFlowsBetaCaptureDrag(event) {
  if (!uiFlowsBetaState.captureDragActive || !shouldUseUIFlowsBetaImageCapture()) {
    return;
  }
  const pointer = getUIFlowsBetaPreviewPointer(event);
  uiFlowsBetaState.captureDragActive = false;
  if (!pointer || !uiFlowsBetaState.captureBox) {
    renderUIFlowsBetaState();
    return;
  }
  const left = Math.min(uiFlowsBetaState.captureStartX, pointer.localX);
  const top = Math.min(uiFlowsBetaState.captureStartY, pointer.localY);
  const width = Math.abs(pointer.localX - uiFlowsBetaState.captureStartX);
  const height = Math.abs(pointer.localY - uiFlowsBetaState.captureStartY);
  uiFlowsBetaState.captureBox = { x: left, y: top, width, height };
  renderUIFlowsBetaState();

  if (width < 12 || height < 12) {
    setUIFlowsBetaClickImageStatus('Capture area is too small. Drag a larger box around the full visual target.', 'error');
    return;
  }

  const viewportWidth = uiFlowsBetaState.viewport?.width || 0;
  const viewportHeight = uiFlowsBetaState.viewport?.height || 0;
  const x = Math.round(left * (viewportWidth / pointer.rect.width));
  const y = Math.round(top * (viewportHeight / pointer.rect.height));
  const captureWidth = Math.round(width * (viewportWidth / pointer.rect.width));
  const captureHeight = Math.round(height * (viewportHeight / pointer.rect.height));

  setUIFlowsBetaClickImageStatus('Capturing image template…', 'running');
  try {
    const result = assertUIFlowsBetaResponse(
      await post('/api/ui-flows-beta/image-templates/capture', {
        x,
        y,
        width: captureWidth,
        height: captureHeight,
        clickOffsetX: Math.round(captureWidth / 2),
        clickOffsetY: Math.round(captureHeight / 2),
      }),
      'Unable to capture image template.'
    );
    uiFlowsBetaState.tempTemplate = result.data || result;
    uiFlowsBetaState.clickImageMode = 'captured';
    uiFlowsBetaState.captureBox = null;
    uiFlowsBetaState.templateDescriptionDraft = '';
    openUIFlowsBetaTemplateSaveModal();
    setUIFlowsBetaClickImageStatus('Template captured. Add a description to save it.', 'success');
  } catch (error) {
    setUIFlowsBetaClickImageStatus(error.error || error.message || 'Unable to capture image template.', 'error');
  } finally {
    renderUIFlowsBetaState();
  }
}

async function loadUIFlowsBetaImageTemplateLibrary() {
  const { templatePickerStatus } = getUIFlowsBetaElements();
  uiFlowsBetaState.templateLibraryLoading = true;
  if (templatePickerStatus) {
    templatePickerStatus.textContent = 'Loading templates…';
    templatePickerStatus.className = 'status';
  }
  try {
    const response = await get(`/api/ui-flows-beta/image-templates?limit=200&search=${encodeURIComponent(uiFlowsBetaState.templateLibraryQuery || '')}`);
    const templates = Array.isArray(response?.data) ? response.data : Array.isArray(response) ? response : [];
    uiFlowsBetaState.templateLibrary = templates;
    if (!templates.some((template) => template.id === uiFlowsBetaState.selectedTemplateId)) {
      uiFlowsBetaState.selectedTemplateId = templates[0]?.id || null;
    }
  } catch (error) {
    uiFlowsBetaState.templateLibrary = [];
    if (templatePickerStatus) {
      templatePickerStatus.textContent = error.error || error.message || 'Unable to load templates.';
      templatePickerStatus.classList.add('status-error');
    }
  } finally {
    uiFlowsBetaState.templateLibraryLoading = false;
    renderUIFlowsBetaState();
  }
}

function openUIFlowsBetaImageTemplatePicker() {
  if (!uiFlowsBetaState.sessionActive) {
    setUIFlowsBetaError('Open a live preview before using an image template.');
    return;
  }
  const { templatePickerModal, templateSearchInput } = getUIFlowsBetaElements();
  if (!templatePickerModal) {
    setUIFlowsBetaError('Unable to open the image template picker.');
    return;
  }
  uiFlowsBetaState.clickImageMode = 'library';
  uiFlowsBetaState.templateLibraryQuery = '';
  uiFlowsBetaState.selectedTemplateId = null;
  if (templateSearchInput) {
    templateSearchInput.value = '';
  }
  templatePickerModal.style.display = 'flex';
  void loadUIFlowsBetaImageTemplateLibrary();
  renderUIFlowsBetaState();
}

function closeUIFlowsBetaImageTemplatePicker() {
  const { templatePickerModal } = getUIFlowsBetaElements();
  if (templatePickerModal) {
    templatePickerModal.style.display = 'none';
  }
  if (uiFlowsBetaState.clickImageMode === 'library') {
    uiFlowsBetaState.clickImageMode = 'idle';
  }
}

function openUIFlowsBetaTemplateSaveModal() {
  const { templateSaveModal, templateSavePreview, templateDescriptionInput, templateSaveStatus } = getUIFlowsBetaElements();
  if (!templateSaveModal) {
    setUIFlowsBetaError('Unable to open template save dialog.');
    return;
  }
  if (templateSavePreview) {
    templateSavePreview.src = uiFlowsBetaState.tempTemplate?.imageUrl || '';
  }
  if (templateDescriptionInput) {
    templateDescriptionInput.value = uiFlowsBetaState.templateDescriptionDraft || '';
    templateDescriptionInput.focus();
  }
  if (templateSaveStatus) {
    templateSaveStatus.textContent = '';
    templateSaveStatus.className = 'status';
  }
  templateSaveModal.style.display = 'flex';
}

function closeUIFlowsBetaTemplateSaveModal() {
  const { templateSaveModal } = getUIFlowsBetaElements();
  if (templateSaveModal) {
    templateSaveModal.style.display = 'none';
  }
}

function cancelUIFlowsBetaImageTemplateSave() {
  closeUIFlowsBetaTemplateSaveModal();
  resetUIFlowsBetaClickImageState();
  renderUIFlowsBetaState();
}

function retakeUIFlowsBetaImageTemplateCapture() {
  closeUIFlowsBetaTemplateSaveModal();
  uiFlowsBetaState.tempTemplate = null;
  uiFlowsBetaState.clickImageMode = 'capture';
  uiFlowsBetaState.templateDescriptionDraft = '';
  uiFlowsBetaState.captureBox = null;
  setUIFlowsBetaClickImageStatus('Drag on the preview to capture the image template.', 'running');
  renderUIFlowsBetaState();
}

async function executeUIFlowsBetaClickImageTemplate(templateId) {
  const session = assertUIFlowsBetaResponse(
    await post('/api/ui-flows-beta/actions/click-image', { templateId }),
    'Unable to click image template.'
  );
  applyUIFlowsBetaSessionState(session, false);
  setUIFlowsBetaStatus(uiFlowsBetaState.isRecording ? 'Image click recorded.' : 'Image click sent.', uiFlowsBetaState.isRecording ? 'running' : 'success');
}

async function saveUIFlowsBetaCapturedTemplate() {
  const { templateDescriptionInput, templateSaveStatus } = getUIFlowsBetaElements();
  const description = (templateDescriptionInput?.value || '').trim();
  if (!uiFlowsBetaState.tempTemplate?.id) {
    if (templateSaveStatus) {
      templateSaveStatus.textContent = 'No captured template is available.';
      templateSaveStatus.className = 'status status-error';
    }
    return;
  }
  if (!description) {
    if (templateSaveStatus) {
      templateSaveStatus.textContent = 'Description is required.';
      templateSaveStatus.className = 'status status-error';
    }
    return;
  }

  uiFlowsBetaState.templateDescriptionDraft = description;
  if (templateSaveStatus) {
    templateSaveStatus.textContent = 'Saving template…';
    templateSaveStatus.className = 'status status-running';
  }

  try {
    const result = assertUIFlowsBetaResponse(
      await post('/api/ui-flows-beta/image-templates', {
        tempId: uiFlowsBetaState.tempTemplate.id,
        description,
      }),
      'Unable to save image template.'
    );
    closeUIFlowsBetaTemplateSaveModal();
    await executeUIFlowsBetaClickImageTemplate((result.data || result).id);
    resetUIFlowsBetaClickImageState();
    setUIFlowsBetaClickImageStatus(`Saved template "${description}" and applied it.`, 'success');
    renderUIFlowsBetaState();
  } catch (error) {
    if (templateSaveStatus) {
      templateSaveStatus.textContent = error.error || error.message || 'Unable to save image template.';
      templateSaveStatus.className = 'status status-error';
    }
  }
}

async function confirmUIFlowsBetaImageTemplateSelection() {
  if (!uiFlowsBetaState.selectedTemplateId) {
    const { templatePickerStatus } = getUIFlowsBetaElements();
    if (templatePickerStatus) {
      templatePickerStatus.textContent = 'Choose a template first.';
      templatePickerStatus.className = 'status status-error';
    }
    return;
  }

  try {
    await executeUIFlowsBetaClickImageTemplate(uiFlowsBetaState.selectedTemplateId);
    closeUIFlowsBetaImageTemplatePicker();
    resetUIFlowsBetaClickImageState();
    setUIFlowsBetaClickImageStatus('Image template applied.', 'success');
    renderUIFlowsBetaState();
  } catch (error) {
    const { templatePickerStatus } = getUIFlowsBetaElements();
    if (templatePickerStatus) {
      templatePickerStatus.textContent = error.error || error.message || 'Unable to apply image template.';
      templatePickerStatus.className = 'status status-error';
    }
  }
}

function setUIFlowsBetaStatus(message, tone) {
  const { status } = getUIFlowsBetaElements();
  if (!status) return;
  status.textContent = message;
  status.className = 'status';
  if (tone) {
    status.classList.add(`status-${tone}`);
  }
}

function setUIFlowsBetaError(message) {
  if (!message) return;
  setUIFlowsBetaStatus(message, 'error');
}

function setUIFlowsBetaSaveStatus(message, tone) {
  const { saveStatus } = getUIFlowsBetaElements();
  if (!saveStatus) return;
  saveStatus.textContent = message || '';
  saveStatus.className = 'status';
  if (tone) {
    saveStatus.classList.add(`status-${tone}`);
  }
}

function setUIFlowsBetaPreviewStatus(message, tone) {
  const { previewStatus } = getUIFlowsBetaElements();
  if (!previewStatus) return;
  previewStatus.textContent = message || '';
  previewStatus.className = 'status';
  if (tone) {
    previewStatus.classList.add(`status-${tone}`);
  }
}

function openUIFlowsBetaSaveModal() {
  const { saveModal } = getUIFlowsBetaElements();
  if (!saveModal) {
    setUIFlowsBetaError('Unable to open save dialog.');
    return;
  }
  uiFlowsBetaState.saveDetailsOpen = true;
  setUIFlowsBetaSaveStatus('');
  saveModal.style.display = 'flex';
  renderUIFlowsBetaState();
}

function closeUIFlowsBetaSaveModal() {
  const { saveModal } = getUIFlowsBetaElements();
  if (saveModal) {
    saveModal.style.display = 'none';
  }
}

function setUIFlowsBetaStepEditStatus(message, tone) {
  const { stepEditStatus } = getUIFlowsBetaElements();
  if (!stepEditStatus) return;
  stepEditStatus.textContent = message || '';
  stepEditStatus.className = 'status';
  if (tone) {
    stepEditStatus.classList.add(`status-${tone}`);
  }
}

function closeUIFlowsBetaStepEditModal() {
  const { stepEditModal } = getUIFlowsBetaElements();
  if (stepEditModal) {
    stepEditModal.style.display = 'none';
  }
  uiFlowsBetaState.editingStepIndex = -1;
  setUIFlowsBetaStepEditStatus('');
}

function toggleUIFlowsBetaStepEditField(group, visible) {
  if (group) {
    group.style.display = visible ? 'block' : 'none';
  }
}

function openUIFlowsBetaStepEdit(index) {
  const step = uiFlowsBetaState.steps[index];
  const {
    stepEditModal,
    stepEditType,
    stepEditPrimaryGroup,
    stepEditPrimary,
    stepEditSelectorGroup,
    stepEditSelector,
    stepEditMatchGroup,
    stepEditMatch,
    stepEditTimeoutGroup,
    stepEditTimeout,
    stepEditBlockGroup,
    stepEditBlock,
    stepEditDirectionGroup,
    stepEditDirection,
    stepEditPixelsGroup,
    stepEditPixels,
    stepEditKeyGroup,
    stepEditKey,
    stepEditWidthGroup,
    stepEditWidth,
    stepEditHeightGroup,
    stepEditHeight,
    stepEditXGroup,
    stepEditX,
    stepEditYGroup,
    stepEditY,
    stepEditTemplateIdGroup,
    stepEditTemplateId,
    stepEditDescriptionGroup,
    stepEditDescription,
    stepEditConfidenceGroup,
    stepEditConfidence,
  } = getUIFlowsBetaElements();

  if (!step || !stepEditModal || !stepEditType) {
    setUIFlowsBetaError('Unable to open the step editor.');
    return;
  }

  uiFlowsBetaState.editingStepIndex = index;
  setUIFlowsBetaStepEditStatus('');
  stepEditType.value = step.type || 'unknown';

  const groups = [
    stepEditPrimaryGroup,
    stepEditSelectorGroup,
    stepEditMatchGroup,
    stepEditTimeoutGroup,
    stepEditBlockGroup,
    stepEditDirectionGroup,
    stepEditPixelsGroup,
    stepEditKeyGroup,
    stepEditWidthGroup,
    stepEditHeightGroup,
    stepEditXGroup,
    stepEditYGroup,
    stepEditTemplateIdGroup,
    stepEditDescriptionGroup,
    stepEditConfidenceGroup,
  ];
  groups.forEach((group) => toggleUIFlowsBetaStepEditField(group, false));

  if (stepEditPrimary) stepEditPrimary.value = '';
  if (stepEditSelector) stepEditSelector.value = '';
  if (stepEditMatch) stepEditMatch.value = 'text';
  if (stepEditTimeout) stepEditTimeout.value = '10000';
  if (stepEditBlock) stepEditBlock.value = 'center';
  if (stepEditDirection) stepEditDirection.value = 'down';
  if (stepEditPixels) stepEditPixels.value = '300';
  if (stepEditKey) stepEditKey.value = '';
  if (stepEditWidth) stepEditWidth.value = '';
  if (stepEditHeight) stepEditHeight.value = '';
  if (stepEditX) stepEditX.value = '';
  if (stepEditY) stepEditY.value = '';
  if (stepEditTemplateId) stepEditTemplateId.value = '';
  if (stepEditDescription) stepEditDescription.value = '';
  if (stepEditConfidence) stepEditConfidence.value = '0.9';

  switch (step.type) {
    case 'setViewport':
      toggleUIFlowsBetaStepEditField(stepEditWidthGroup, true);
      toggleUIFlowsBetaStepEditField(stepEditHeightGroup, true);
      stepEditWidth.value = String(step.width || '');
      stepEditHeight.value = String(step.height || '');
      break;
    case 'navigate':
      toggleUIFlowsBetaStepEditField(stepEditPrimaryGroup, true);
      stepEditPrimary.value = step.url || '';
      break;
    case 'click': {
      toggleUIFlowsBetaStepEditField(stepEditSelectorGroup, true);
      toggleUIFlowsBetaStepEditField(stepEditXGroup, true);
      toggleUIFlowsBetaStepEditField(stepEditYGroup, true);
      const firstSelector = Array.isArray(step.selectors?.[0]) ? step.selectors[0][0] : step.selectors?.[0];
      stepEditSelector.value = firstSelector || '';
      stepEditX.value = String(step.x ?? '');
      stepEditY.value = String(step.y ?? '');
      break;
    }
    case 'change': {
      toggleUIFlowsBetaStepEditField(stepEditPrimaryGroup, true);
      toggleUIFlowsBetaStepEditField(stepEditSelectorGroup, true);
      const firstSelector = Array.isArray(step.selectors?.[0]) ? step.selectors[0][0] : step.selectors?.[0];
      stepEditPrimary.value = String(step.value ?? '');
      stepEditSelector.value = firstSelector || '';
      break;
    }
    case 'assertElement':
    case 'waitForElement':
    case 'scrollToElement':
    case 'clickElement':
      toggleUIFlowsBetaStepEditField(stepEditPrimaryGroup, true);
      toggleUIFlowsBetaStepEditField(stepEditMatchGroup, true);
      stepEditPrimary.value = String(step.value ?? '');
      stepEditMatch.value = step.match || 'text';
      if (step.type === 'waitForElement') {
        toggleUIFlowsBetaStepEditField(stepEditTimeoutGroup, true);
        stepEditTimeout.value = String(step.timeoutMs || 10000);
      }
      if (step.type === 'scrollToElement') {
        toggleUIFlowsBetaStepEditField(stepEditBlockGroup, true);
        stepEditBlock.value = step.block || 'center';
      }
      break;
    case 'scrollPage':
      toggleUIFlowsBetaStepEditField(stepEditDirectionGroup, true);
      toggleUIFlowsBetaStepEditField(stepEditPixelsGroup, true);
      stepEditDirection.value = step.deltaY < 0 ? 'up' : 'down';
      stepEditPixels.value = String(Math.abs(step.deltaY || 300));
      break;
    case 'clickImage':
      toggleUIFlowsBetaStepEditField(stepEditTemplateIdGroup, true);
      toggleUIFlowsBetaStepEditField(stepEditDescriptionGroup, true);
      toggleUIFlowsBetaStepEditField(stepEditConfidenceGroup, true);
      stepEditTemplateId.value = String(step.templateId ?? '');
      stepEditDescription.value = step.description || '';
      stepEditConfidence.value = String(step.confidenceThreshold ?? 0.9);
      break;
    case 'pressKey':
      toggleUIFlowsBetaStepEditField(stepEditKeyGroup, true);
      stepEditKey.value = step.modifiers?.includes('Shift') && step.key === 'Tab' ? 'Shift+Tab' : (step.key || '');
      break;
    default:
      toggleUIFlowsBetaStepEditField(stepEditPrimaryGroup, true);
      stepEditPrimary.value = JSON.stringify(step, null, 2);
      break;
  }

  stepEditModal.style.display = 'flex';
}

function saveUIFlowsBetaStepEdit() {
  const index = uiFlowsBetaState.editingStepIndex;
  const step = uiFlowsBetaState.steps[index];
  const {
    stepEditPrimary,
    stepEditSelector,
    stepEditMatch,
    stepEditTimeout,
    stepEditBlock,
    stepEditDirection,
    stepEditPixels,
    stepEditKey,
    stepEditWidth,
    stepEditHeight,
    stepEditX,
    stepEditY,
    stepEditTemplateId,
    stepEditDescription,
    stepEditConfidence,
  } = getUIFlowsBetaElements();

  if (!step || index < 0) {
    setUIFlowsBetaStepEditStatus('No step is selected.', 'error');
    return;
  }

  try {
    const nextStep = { ...step };
    switch (step.type) {
      case 'setViewport': {
        const width = Math.max(1, Number(stepEditWidth?.value || 0));
        const height = Math.max(1, Number(stepEditHeight?.value || 0));
        if (!width || !height) {
          throw new Error('Viewport width and height are required.');
        }
        nextStep.width = width;
        nextStep.height = height;
        break;
      }
      case 'navigate':
        if (!stepEditPrimary?.value.trim()) {
          throw new Error('A URL is required.');
        }
        nextStep.url = stepEditPrimary.value.trim();
        break;
      case 'click': {
        const selector = stepEditSelector?.value.trim();
        if (selector) {
          nextStep.selectors = [[selector]];
        }
        const x = Number(stepEditX?.value);
        const y = Number(stepEditY?.value);
        if (!Number.isNaN(x)) nextStep.x = x;
        if (!Number.isNaN(y)) nextStep.y = y;
        break;
      }
      case 'change': {
        const selector = stepEditSelector?.value.trim();
        if (selector) {
          nextStep.selectors = [[selector]];
        }
        nextStep.value = stepEditPrimary?.value ?? '';
        break;
      }
      case 'assertElement':
      case 'waitForElement':
      case 'scrollToElement':
      case 'clickElement':
        if (!stepEditPrimary?.value.trim()) {
          throw new Error('A target value is required.');
        }
        nextStep.value = stepEditPrimary.value.trim();
        nextStep.match = stepEditMatch?.value || 'text';
        if (step.type === 'waitForElement') {
          nextStep.timeoutMs = Math.max(0, Number(stepEditTimeout?.value || 0) || 10000);
        }
        if (step.type === 'scrollToElement') {
          nextStep.block = stepEditBlock?.value || 'center';
        }
        break;
      case 'scrollPage': {
        const pixels = Math.max(1, Number(stepEditPixels?.value || 0) || 300);
        nextStep.deltaY = (stepEditDirection?.value === 'up' ? -1 : 1) * pixels;
        break;
      }
      case 'clickImage': {
        const templateId = Number(stepEditTemplateId?.value || 0);
        if (!templateId) {
          throw new Error('A template ID is required.');
        }
        nextStep.templateId = templateId;
        nextStep.description = stepEditDescription?.value.trim() || '';
        nextStep.confidenceThreshold = Math.min(1, Math.max(0, Number(stepEditConfidence?.value || 0.9)));
        break;
      }
      case 'pressKey': {
        const rawKey = stepEditKey?.value.trim() || '';
        if (!rawKey) {
          throw new Error('A key is required.');
        }
        if (rawKey.toLowerCase() === 'shift+tab') {
          nextStep.key = 'Tab';
          nextStep.modifiers = ['Shift'];
        } else {
          nextStep.key = rawKey;
          if (Array.isArray(nextStep.modifiers) && nextStep.modifiers.length) {
            delete nextStep.modifiers;
          }
        }
        break;
      }
      default:
        throw new Error('This step type is not editable yet in the Beta editor.');
    }

    uiFlowsBetaState.steps[index] = nextStep;
    closeUIFlowsBetaStepEditModal();
    renderUIFlowsBetaState();
    setUIFlowsBetaSaveStatus('Step updated.', 'success');
  } catch (error) {
    setUIFlowsBetaStepEditStatus(error.message || 'Unable to save step changes.', 'error');
  }
}

function moveUIFlowsBetaStep(index, direction) {
  const targetIndex = index + direction;
  if (index < 0 || targetIndex < 0 || targetIndex >= uiFlowsBetaState.steps.length) {
    return;
  }
  const nextSteps = [...uiFlowsBetaState.steps];
  const [movedStep] = nextSteps.splice(index, 1);
  nextSteps.splice(targetIndex, 0, movedStep);
  uiFlowsBetaState.steps = nextSteps;
  renderUIFlowsBetaState();
}

function deleteUIFlowsBetaStep(index) {
  if (index < 0 || index >= uiFlowsBetaState.steps.length) {
    return;
  }
  uiFlowsBetaState.steps = uiFlowsBetaState.steps.filter((_, stepIndex) => stepIndex !== index);
  renderUIFlowsBetaState();
}

function openUIFlowsBetaPreviewModal() {
  const { previewModal } = getUIFlowsBetaElements();
  if (!previewModal) {
    setUIFlowsBetaError('Unable to open preview dialog.');
    return false;
  }
  previewModal.style.display = 'flex';
  return true;
}

function closeUIFlowsBetaPreviewModal(reopenSave = true) {
  const { previewModal, previewLiveImage } = getUIFlowsBetaElements();
  if (previewLiveImage) {
    previewLiveImage.removeAttribute('src');
  }
  if (previewModal) {
    previewModal.style.display = 'none';
  }
  setUIFlowsBetaPreviewStatus('');
  const shouldCloseSession = uiFlowsBetaState.sessionActive && uiFlowsBetaState.mode === 'preview';
  const finishClose = async () => {
    if (shouldCloseSession) {
      try {
        assertUIFlowsBetaResponse(
          await del('/api/ui-flows-beta/session'),
          'Unable to close preview session.'
        );
      } catch (_) {
        // Keep the save flow usable even if cleanup fails.
      }
      markUIFlowsBetaSessionClosed({ preserveSteps: true });
    }
    if (reopenSave) {
      openUIFlowsBetaSaveModal();
    }
  };
  void finishClose();
}

async function resumeUIFlowsBetaRecording() {
  if (!requireAdmin('Recording UI flows beta')) return;
  if (!uiFlowsBetaState.sessionActive || uiFlowsBetaState.mode !== 'preview_complete') {
    setUIFlowsBetaError('Preview must complete before recording can resume.');
    return;
  }

  uiFlowsBetaState.recordingActionPending = 'starting';
  renderUIFlowsBetaState();
  setUIFlowsBetaError('');
  setUIFlowsBetaSaveStatus('');

  try {
    const session = assertUIFlowsBetaResponse(
      await post('/api/ui-flows-beta/recording/start', {
        append: true,
        steps: uiFlowsBetaState.steps,
      }),
      'Unable to resume recording.'
    );
    applyUIFlowsBetaSessionState(session, false);
    closeUIFlowsBetaPreviewModal(false);
    setUIFlowsBetaStatus('Recording resumed from the preview end state.', 'running');
  } catch (error) {
    setUIFlowsBetaError(error.error || error.message || 'Unable to resume recording.');
  } finally {
    uiFlowsBetaState.recordingActionPending = '';
    renderUIFlowsBetaState();
  }
}

function cancelUIFlowBetaSave() {
  closeUIFlowsBetaSaveModal();
}

function toggleUIFlowsBetaSaveDetails() {
  uiFlowsBetaState.saveDetailsOpen = !uiFlowsBetaState.saveDetailsOpen;
  renderUIFlowsBetaState();
}

function resetUIFlowsBetaPreviewState() {
  uiFlowsBetaState.previewPending = false;
  uiFlowsBetaState.previewCurrentStepIndex = -1;
  uiFlowsBetaState.previewCurrentStepSummary = '';
  uiFlowsBetaState.previewRunning = false;
  uiFlowsBetaState.previewStatus = '';
  uiFlowsBetaState.previewError = '';
}

function resetUIFlowsBetaUI() {
  if (uiFlowsBetaState.saveResetHandle) {
    clearTimeout(uiFlowsBetaState.saveResetHandle);
    uiFlowsBetaState.saveResetHandle = null;
  }
  uiFlowsBetaState.sessionActive = false;
  uiFlowsBetaState.isRecording = false;
  uiFlowsBetaState.currentUrl = '';
  uiFlowsBetaState.screenshotDataUrl = '';
  uiFlowsBetaState.viewport = null;
  uiFlowsBetaState.mode = 'recording';
  uiFlowsBetaState.steps = [];
  uiFlowsBetaState.selectedAction = 'type';
  uiFlowsBetaState.recordingActionPending = '';
  uiFlowsBetaState.pendingSave = null;
  uiFlowsBetaState.saveDetailsOpen = false;
  uiFlowsBetaState.editingFileName = '';
  uiFlowsBetaState.editingOriginalTitle = '';
  resetUIFlowsBetaPreviewState();
  resetUIFlowsBetaClickImageState();
  closeUIFlowsBetaSettingsPicker();
  closeUIFlowsBetaSpecialPicker();
  stopUIFlowsBetaPolling();

  const {
    urlInput,
    textInput,
    nameInput,
    validateMatch,
    timeoutInput,
    scrollBlock,
    scrollDirection,
    scrollPixelsInput,
  } = getUIFlowsBetaElements();

  if (urlInput) {
    urlInput.value = 'https://';
  }
  if (textInput) {
    textInput.value = '';
  }
  if (nameInput) {
    nameInput.value = '';
  }
  if (validateMatch) {
    validateMatch.value = 'text';
  }
  if (timeoutInput) {
    timeoutInput.value = '10000';
  }
  if (scrollBlock) {
    scrollBlock.value = 'center';
  }
  if (scrollDirection) {
    scrollDirection.value = 'down';
  }
  if (scrollPixelsInput) {
    scrollPixelsInput.value = '300';
  }

  setUIFlowsBetaTypingPanelOpen(false);
  setUIFlowsBetaStatus('No active recorder session.');
  setUIFlowsBetaSaveStatus('');
  setUIFlowsBetaPreviewStatus('');
  closeUIFlowsBetaSaveModal();
  closeUIFlowsBetaStepEditModal();
  closeUIFlowsBetaPreviewModal(false);
  closeUIFlowsBetaImageTemplatePicker();
  closeUIFlowsBetaTemplateSaveModal();
  closeUIFlowBetaOverwriteModal();
  renderUIFlowsBetaState();
}

function scheduleUIFlowsBetaResetAfterSave() {
  if (uiFlowsBetaState.saveResetHandle) {
    clearTimeout(uiFlowsBetaState.saveResetHandle);
  }
  uiFlowsBetaState.saveResetHandle = setTimeout(() => {
    uiFlowsBetaState.saveResetHandle = null;
    resetUIFlowsBetaUI();
  }, 3000);
}

async function resetUIFlowsBeta() {
  if (uiFlowsBetaState.sessionActive) {
    try {
      assertUIFlowsBetaResponse(
        await del('/api/ui-flows-beta/session'),
        'Unable to close recorder session.'
      );
    } catch (error) {
      setUIFlowsBetaError(error.error || error.message || 'Unable to reset recorder.');
      return;
    }
  }

  resetUIFlowsBetaUI();
}

function openUIFlowBetaOverwriteModal(fileName, content) {
  const modal = document.getElementById('ui-flow-beta-overwrite-modal');
  const message = document.getElementById('ui-flow-beta-overwrite-message');
  if (!modal || !message) {
    setUIFlowsBetaError('Unable to prompt for override.');
    setUIFlowsBetaSaveStatus('');
    return false;
  }
  uiFlowsBetaState.pendingSave = { fileName, content };
  message.textContent = `Override ${fileName}?`;
  modal.style.display = 'flex';
  return true;
}

function closeUIFlowBetaOverwriteModal() {
  const modal = document.getElementById('ui-flow-beta-overwrite-modal');
  if (modal) {
    modal.style.display = 'none';
  }
  uiFlowsBetaState.pendingSave = null;
}

async function confirmUIFlowBetaOverwrite() {
  if (!requireAdmin('Overriding UI flows beta')) return;
  const pendingSave = uiFlowsBetaState.pendingSave;
  if (!pendingSave) {
    closeUIFlowBetaOverwriteModal();
    setUIFlowsBetaError('No pending flow override was found.');
    setUIFlowsBetaSaveStatus('');
    return;
  }

  closeUIFlowBetaOverwriteModal();
  setUIFlowsBetaError('');
  setUIFlowsBetaSaveStatus('Overriding flow…');

  try {
    const response = await putWithStatus(`/api/files/${encodeURIComponent(pendingSave.fileName)}`, {
      name: pendingSave.fileName,
      content: pendingSave.content,
      folder: uiFlowsFolder,
    });

    if (response.status < 200 || response.status >= 300) {
      throw new Error((response.body && response.body.error) || 'Unable to override flow.');
    }

    const result = assertUIFlowsBetaResponse(response.body, 'Unable to override flow.');
    if (response.status >= 200 && response.status < 300 && (result.success || result.name)) {
      resetTaskWizardOptionsCache('uiFlows');
      setUIFlowsBetaSaveStatus(`Saved as ${pendingSave.fileName}.`, 'success');
      if (uiFlowsPage) {
        uiFlowsPage.current = 1;
      }
      scheduleUIFlowsBetaResetAfterSave();
      return;
    }

    setUIFlowsBetaSaveStatus('');
    setUIFlowsBetaError(result.error || 'Unable to override flow.');
  } catch (error) {
    setUIFlowsBetaSaveStatus('');
    setUIFlowsBetaError(error.error || error.message || 'Unable to override flow.');
  }
}

function assertUIFlowsBetaResponse(response, fallbackMessage) {
  if (response && !response.error) {
    return response;
  }
  throw new Error((response && response.error) || fallbackMessage);
}

function normalizeUIFlowsBetaUrl(rawUrl) {
  const trimmed = (rawUrl || '').trim();
  if (!trimmed) {
    return '';
  }
  try {
    if (/^https?:\/\//i.test(trimmed)) {
      return new URL(trimmed).href;
    }
    if (trimmed.startsWith('/')) {
      return new URL(trimmed, window.location.origin).href;
    }
    return new URL(`https://${trimmed}`).href;
  } catch (_) {
    return '';
  }
}

function stopUIFlowsBetaPolling() {
  if (uiFlowsBetaState.pollHandle) {
    clearInterval(uiFlowsBetaState.pollHandle);
    uiFlowsBetaState.pollHandle = null;
  }
}

function startUIFlowsBetaPolling() {
  stopUIFlowsBetaPolling();
  uiFlowsBetaState.pollHandle = setInterval(() => {
    if (!uiFlowsBetaState.sessionActive) return;
    refreshUIFlowsBetaSession(false);
  }, 1000);
}

async function refreshUIFlowsBetaSession(showIdleMessage = true) {
  try {
    const session = assertUIFlowsBetaResponse(
      await get('/api/ui-flows-beta/session'),
      'Unable to refresh recorder session.'
    );
    applyUIFlowsBetaSessionState(session, showIdleMessage);
  } catch (error) {
    console.error('Error refreshing UI Flows Beta session:', error);
    if ((error && error.message) === 'Unauthorized - please log in') {
      stopUIFlowsBetaPolling();
      return;
    }
    setUIFlowsBetaError(error.error || error.message || 'Unable to refresh recorder session.');
  }
}

function applyUIFlowsBetaSessionState(session, showIdleMessage = true) {
  const payload = session || {};
  uiFlowsBetaState.sessionActive = !!payload.active;
  uiFlowsBetaState.isRecording = !!payload.isRecording;
  uiFlowsBetaState.mode = payload.mode || 'recording';
  uiFlowsBetaState.currentUrl = payload.currentUrl || '';
  uiFlowsBetaState.screenshotDataUrl = payload.screenshotDataUrl || '';
  uiFlowsBetaState.viewport = payload.viewport || null;
  uiFlowsBetaState.steps = Array.isArray(payload.steps) ? payload.steps : [];
  uiFlowsBetaState.previewCurrentStepIndex = Number.isInteger(payload.preview?.currentStepIndex)
    ? payload.preview.currentStepIndex
    : -1;
  uiFlowsBetaState.previewCurrentStepSummary = payload.preview?.currentStepSummary || '';
  uiFlowsBetaState.previewRunning = !!payload.preview?.running;
  uiFlowsBetaState.previewStatus = payload.preview?.status || '';
  uiFlowsBetaState.previewError = payload.preview?.error || '';

  if (uiFlowsBetaState.sessionActive) {
    startUIFlowsBetaPolling();
  } else {
    stopUIFlowsBetaPolling();
    uiFlowsBetaState.mode = 'recording';
    uiFlowsBetaState.currentUrl = '';
    uiFlowsBetaState.screenshotDataUrl = '';
    uiFlowsBetaState.viewport = null;
    resetUIFlowsBetaPreviewState();
    if (showIdleMessage) {
      setUIFlowsBetaStatus('No active recorder session.');
    }
  }

  renderUIFlowsBetaState();
}

async function openUIFlowsBetaTarget() {
  if (!requireAdmin('Using UI flows beta')) return;
  const { urlInput } = getUIFlowsBetaElements();
  if (!urlInput) return;

  const targetUrl = normalizeUIFlowsBetaUrl(urlInput.value);
  if (!targetUrl) {
    setUIFlowsBetaError('Enter a valid URL or relative path.');
    return;
  }

  setUIFlowsBetaError('');
  setUIFlowsBetaSaveStatus('');
  setUIFlowsBetaStatus('Opening remote browser session…');
  urlInput.value = targetUrl;
  try {
    const session = assertUIFlowsBetaResponse(
      await post('/api/ui-flows-beta/session', { url: targetUrl }),
      'Unable to open recorder session.'
    );
    applyUIFlowsBetaSessionState(session, false);
    setUIFlowsBetaStatus('Remote browser session ready.', 'success');
  } catch (error) {
    setUIFlowsBetaError(error.error || error.message || 'Unable to open recorder session.');
  }
}

function markUIFlowsBetaSessionClosed(options = {}) {
  const preserveSteps = options.preserveSteps !== false;
  uiFlowsBetaState.sessionActive = false;
  uiFlowsBetaState.isRecording = false;
  uiFlowsBetaState.mode = 'recording';
  uiFlowsBetaState.currentUrl = '';
  uiFlowsBetaState.screenshotDataUrl = '';
  uiFlowsBetaState.viewport = null;
  resetUIFlowsBetaPreviewState();
  if (!preserveSteps) {
    uiFlowsBetaState.steps = [];
  }
  stopUIFlowsBetaPolling();
  renderUIFlowsBetaState();
}

async function startUIFlowsBetaRecording() {
  if (!requireAdmin('Recording UI flows beta')) return;
  uiFlowsBetaState.recordingActionPending = 'starting';
  renderUIFlowsBetaState();
  setUIFlowsBetaError('');
  setUIFlowsBetaSaveStatus('');
  try {
    if (!uiFlowsBetaState.sessionActive) {
      await openUIFlowsBetaTarget();
      if (!uiFlowsBetaState.sessionActive) {
        return;
      }
    }
    const appendMode = uiFlowsBetaState.entryMode === 'ui-flows-edit' && uiFlowsBetaState.steps.length > 0;
    const session = assertUIFlowsBetaResponse(
      await post('/api/ui-flows-beta/recording/start', {
        append: appendMode,
        steps: appendMode ? uiFlowsBetaState.steps : [],
      }),
      'Unable to start recording.'
    );
    applyUIFlowsBetaSessionState(session, false);
    setUIFlowsBetaStatus(appendMode
      ? 'Append recording started. New actions will be added to the existing flow.'
      : 'Recording started. Click in the preview and use the typing controls.', 'running');
  } catch (error) {
    setUIFlowsBetaError(error.error || error.message || 'Unable to start recording.');
  } finally {
    uiFlowsBetaState.recordingActionPending = '';
    renderUIFlowsBetaState();
  }
}

async function toggleUIFlowsBetaRecording() {
  if (uiFlowsBetaState.isRecording) {
    await stopUIFlowsBetaRecording();
    return;
  }
  await startUIFlowsBetaRecording();
}

async function stopUIFlowsBetaRecording() {
  if (!uiFlowsBetaState.sessionActive) return;
  uiFlowsBetaState.recordingActionPending = 'stopping';
  renderUIFlowsBetaState();
  try {
    const session = assertUIFlowsBetaResponse(
      await post('/api/ui-flows-beta/recording/stop', {}),
      'Unable to stop recording.'
    );
    applyUIFlowsBetaSessionState(session, false);
    assertUIFlowsBetaResponse(
      await del('/api/ui-flows-beta/session'),
      'Unable to close recorder session.'
    );
    markUIFlowsBetaSessionClosed({ preserveSteps: true });
    setUIFlowsBetaStatus(`Recording stopped. ${uiFlowsBetaState.steps.length} steps captured.`, 'success');
    openUIFlowsBetaSaveModal();
  } catch (error) {
    setUIFlowsBetaError(error.error || error.message || 'Unable to stop recording.');
  } finally {
    uiFlowsBetaState.recordingActionPending = '';
    renderUIFlowsBetaState();
  }
}

function createUIFlowsBetaStepSummary(step, index) {
  if (!step) return `${index + 1}. Unknown step`;
  switch (step.type) {
    case 'setViewport':
      return `${index + 1}. Viewport ${step.width}x${step.height}`;
    case 'navigate':
      return `${index + 1}. Navigate to ${step.url}`;
    case 'click': {
      const firstSelector = Array.isArray(step.selectors?.[0]) ? step.selectors[0][0] : step.selectors?.[0];
      return `${index + 1}. Click ${firstSelector || 'element'}`;
    }
    case 'change': {
      const firstSelector = Array.isArray(step.selectors?.[0]) ? step.selectors[0][0] : step.selectors?.[0];
      return `${index + 1}. Change ${firstSelector || 'field'} to ${JSON.stringify(step.value ?? '')}`;
    }
    case 'assertElement':
      return `${index + 1}. Validate ${step.match || 'value'} ${JSON.stringify(step.value ?? '')}`;
    case 'waitForElement':
      return `${index + 1}. Wait for ${step.match || 'value'} ${JSON.stringify(step.value ?? '')}${step.timeoutMs ? ` (${step.timeoutMs}ms)` : ''}`;
    case 'scrollToElement':
      return `${index + 1}. Scroll to ${step.match || 'value'} ${JSON.stringify(step.value ?? '')}${step.block ? ` (${step.block})` : ''}`;
    case 'scrollPage':
      return `${index + 1}. Scroll ${step.deltaY < 0 ? 'up' : 'down'} ${Math.abs(step.deltaY || 0)}px`;
    case 'clickElement':
      return `${index + 1}. Click on ${step.match || 'value'} ${JSON.stringify(step.value ?? '')}`;
    case 'clickImage':
      return `${index + 1}. Click image ${JSON.stringify(step.description || `template ${step.templateId}`)}`;
    case 'pressKey': {
      const keyLabel = step.modifiers?.includes('Shift') && step.key === 'Tab'
        ? 'Shift+Tab'
        : (step.key || 'key');
      return `${index + 1}. Press ${keyLabel}`;
    }
    default:
      return `${index + 1}. ${step.type}`;
  }
}

function buildUIFlowsBetaFlowPayload() {
  const { nameInput } = getUIFlowsBetaElements();
  const rawName = nameInput?.value.trim() || '';
  const fallbackTitle = rawName || 'ui_flow_beta_preview';
  const normalized = normalizeJsonFileName(fallbackTitle);
  return {
    rawName,
    normalized,
    payload: {
      title: normalized.baseName || 'ui_flow_beta_preview',
      steps: uiFlowsBetaState.steps,
    },
  };
}

function renderUIFlowsBetaPreviewExecution() {
  const {
    previewCurrentStep,
    previewLiveImage,
    previewLiveEmpty,
    previewSteps,
  } = getUIFlowsBetaElements();

  if (previewCurrentStep) {
    if (uiFlowsBetaState.previewStatus === 'failed') {
      if (uiFlowsBetaState.previewCurrentStepIndex >= 0) {
        previewCurrentStep.textContent = `Failed on ${uiFlowsBetaState.previewCurrentStepSummary || `step ${uiFlowsBetaState.previewCurrentStepIndex + 1}`}.`;
      } else {
        previewCurrentStep.textContent = 'Preview failed.';
      }
    } else if (uiFlowsBetaState.previewCurrentStepSummary) {
      previewCurrentStep.textContent = uiFlowsBetaState.previewCurrentStepSummary;
    } else if (uiFlowsBetaState.previewRunning) {
      previewCurrentStep.textContent = 'Running preview…';
    } else if (uiFlowsBetaState.previewStatus === 'completed') {
      previewCurrentStep.textContent = 'Preview completed.';
    } else {
      previewCurrentStep.textContent = 'Preparing preview…';
    }
  }

  if (previewLiveImage && previewLiveEmpty) {
    if (uiFlowsBetaState.screenshotDataUrl) {
      previewLiveImage.src = uiFlowsBetaState.screenshotDataUrl;
      previewLiveImage.style.display = 'block';
      previewLiveEmpty.style.display = 'none';
    } else {
      previewLiveImage.removeAttribute('src');
      previewLiveImage.style.display = 'none';
      previewLiveEmpty.style.display = 'block';
    }
  }

  if (!previewSteps) {
    return;
  }

  previewSteps.innerHTML = '';
  uiFlowsBetaState.steps.forEach((step, index) => {
    const row = document.createElement('div');
    row.className = 'ui-flow-beta-step';
    row.style.padding = '10px 12px';
    row.style.border = '1px solid #e2e2e2';
    row.style.borderRadius = '8px';
    row.style.background = index === uiFlowsBetaState.previewCurrentStepIndex ? '#eef4ff' : '#fff';
    row.style.borderColor = index === uiFlowsBetaState.previewCurrentStepIndex ? '#96b5ff' : '#e2e2e2';

    const text = document.createElement('div');
    text.className = 'ui-flow-beta-step-text';
    text.textContent = createUIFlowsBetaStepSummary(step, index);

    row.appendChild(text);
    previewSteps.appendChild(row);
  });
}

function renderUIFlowsBetaState() {
  const {
    pageTitle,
    legacyButton,
    textInput,
    settingsPicker,
    settingsPickerStatus,
    settingsPickerList,
    specialPicker,
    specialPickerStatus,
    specialPickerList,
    steps,
    stepsEmpty,
    stepCount,
    preview,
    previewEmpty,
    currentUrl,
    sessionBadge,
    urlInput,
    saveDetails,
    saveToggle,
    previewModal,
    previewResumeBtn,
  } = getUIFlowsBetaElements();
  if (!steps || !stepsEmpty || !stepCount || !preview || !previewEmpty || !currentUrl || !sessionBadge || !urlInput) return;
  ensureUIFlowsBetaInputBindings();
  const recordingBtn = document.getElementById('ui-flow-beta-recording-btn');
  const refreshLink = document.querySelector('.ui-flow-beta-refresh-link');
  const previewButton = document.getElementById('ui-flow-beta-preview-btn');
  const selectedAction = document.getElementById('ui-flow-beta-selected-action');
  const actionTypeBtn = document.getElementById('ui-flow-beta-action-type');
  const actionClearTypeBtn = document.getElementById('ui-flow-beta-action-clear-type');
  const actionValidateBtn = document.getElementById('ui-flow-beta-action-validate');
  const actionWaitForBtn = document.getElementById('ui-flow-beta-action-wait-for');
  const actionScrollToBtn = document.getElementById('ui-flow-beta-action-scroll-to');
  const actionScrollBtn = document.getElementById('ui-flow-beta-action-scroll');
  const actionClickOnBtn = document.getElementById('ui-flow-beta-action-click-on');
  const actionClickImageBtn = document.getElementById('ui-flow-beta-action-click-image');
  const validateControls = document.getElementById('ui-flow-beta-validate-controls');
  const timeoutControls = document.getElementById('ui-flow-beta-timeout-controls');
  const scrollControls = document.getElementById('ui-flow-beta-scroll-controls');
  const scrollPageControls = document.getElementById('ui-flow-beta-scroll-page-controls');
  const clickImageControls = document.getElementById('ui-flow-beta-click-image-controls');
  const saveActions = document.querySelector('#ui-flow-beta-typing-panel .ui-flow-beta-save-actions');
  const matchLabel = document.getElementById('ui-flow-beta-match-label');
  const timeoutInput = document.getElementById('ui-flow-beta-timeout-ms');
  const scrollPixelsInput = document.getElementById('ui-flow-beta-scroll-pixels');
  const actionsEnabled = uiFlowsBetaState.sessionActive && uiFlowsBetaState.mode !== 'preview';

  stepCount.textContent = `${uiFlowsBetaState.steps.length} step${uiFlowsBetaState.steps.length === 1 ? '' : 's'}`;
  if (pageTitle) {
    pageTitle.textContent = uiFlowsBetaState.entryMode === 'ui-flows-create'
      ? 'New UI Flow'
      : (uiFlowsBetaState.entryMode === 'ui-flows-edit' ? 'Edit UI Flow' : 'UI Flows Beta');
  }
  if (legacyButton) {
    legacyButton.style.display = (
      ['ui-flows-create', 'ui-flows-edit'].includes(uiFlowsBetaState.entryMode) && !uiFlowsBetaState.isRecording
    ) ? 'inline' : 'none';
  }
  currentUrl.textContent = uiFlowsBetaState.currentUrl || 'Open a page to begin.';
  if (uiFlowsBetaState.currentUrl) {
    urlInput.value = uiFlowsBetaState.currentUrl;
  }
  if (recordingBtn) {
    if (uiFlowsBetaState.recordingActionPending === 'starting') {
      recordingBtn.textContent = 'Starting...';
      recordingBtn.disabled = true;
    } else if (uiFlowsBetaState.recordingActionPending === 'stopping') {
      recordingBtn.textContent = 'Stopping...';
      recordingBtn.disabled = true;
    } else if (uiFlowsBetaState.mode === 'preview') {
      recordingBtn.textContent = uiFlowsBetaState.previewRunning ? 'Preview Running' : 'Preview Ready';
      recordingBtn.disabled = true;
    } else {
      recordingBtn.textContent = uiFlowsBetaState.isRecording
        ? 'Stop Recording'
        : ((uiFlowsBetaState.entryMode === 'ui-flows-edit' && uiFlowsBetaState.steps.length > 0) ? 'Append Recording' : 'Start Recording');
      recordingBtn.disabled = false;
    }
  }
  if (refreshLink) {
    refreshLink.style.display = uiFlowsBetaState.sessionActive ? 'inline' : 'none';
  }
  if (previewButton) {
    previewButton.disabled = uiFlowsBetaState.previewPending || uiFlowsBetaState.steps.length === 0 || uiFlowsBetaState.previewRunning;
    previewButton.textContent = uiFlowsBetaState.previewPending ? 'Starting Preview...' : 'Preview';
  }
  if (previewResumeBtn) {
    const canResume = uiFlowsBetaState.sessionActive
      && uiFlowsBetaState.mode === 'preview_complete'
      && uiFlowsBetaState.previewStatus === 'completed';
    previewResumeBtn.style.display = canResume ? 'inline-flex' : 'none';
    previewResumeBtn.disabled = uiFlowsBetaState.recordingActionPending === 'starting';
  }
  if (selectedAction) {
    selectedAction.textContent = getUIFlowsBetaActionLabel(uiFlowsBetaState.selectedAction);
  }
  if (actionTypeBtn) {
    actionTypeBtn.disabled = !actionsEnabled;
  }
  if (actionClearTypeBtn) {
    actionClearTypeBtn.disabled = !actionsEnabled;
  }
  if (actionValidateBtn) {
    actionValidateBtn.disabled = !actionsEnabled;
  }
  if (actionWaitForBtn) {
    actionWaitForBtn.disabled = !actionsEnabled;
  }
  if (actionScrollToBtn) {
    actionScrollToBtn.disabled = !actionsEnabled;
  }
  if (actionScrollBtn) {
    actionScrollBtn.disabled = !actionsEnabled;
  }
  if (actionClickOnBtn) {
    actionClickOnBtn.disabled = !actionsEnabled;
  }
  if (actionClickImageBtn) {
    actionClickImageBtn.disabled = !actionsEnabled;
  }
  if (validateControls) {
    validateControls.style.display = ['validate', 'wait_for', 'scroll_to', 'click_on'].includes(uiFlowsBetaState.selectedAction) ? 'block' : 'none';
  }
  if (timeoutControls) {
    timeoutControls.style.display = uiFlowsBetaState.selectedAction === 'wait_for' ? 'block' : 'none';
  }
  if (scrollControls) {
    scrollControls.style.display = uiFlowsBetaState.selectedAction === 'scroll_to' ? 'block' : 'none';
  }
  if (scrollPageControls) {
    scrollPageControls.style.display = uiFlowsBetaState.selectedAction === 'scroll' ? 'block' : 'none';
  }
  if (clickImageControls) {
    clickImageControls.style.display = uiFlowsBetaState.selectedAction === 'click_image' ? 'block' : 'none';
  }
  if (saveActions) {
    saveActions.style.display = uiFlowsBetaState.selectedAction === 'click_image' ? 'none' : 'flex';
  }
  if (matchLabel) {
    matchLabel.textContent = uiFlowsBetaState.selectedAction === 'validate'
      ? 'Validation type'
      : 'Target type';
  }
  if (timeoutInput && !timeoutInput.value) {
    timeoutInput.value = '10000';
  }
  if (scrollPixelsInput && !scrollPixelsInput.value) {
    scrollPixelsInput.value = '300';
  }
  if (saveDetails) {
    saveDetails.classList.toggle('is-collapsed', !uiFlowsBetaState.saveDetailsOpen);
  }
  if (saveToggle) {
    saveToggle.setAttribute('aria-expanded', uiFlowsBetaState.saveDetailsOpen ? 'true' : 'false');
  }
  if (textInput) {
    if (uiFlowsBetaState.selectedAction === 'validate') {
      textInput.placeholder = 'Enter the text, id, or class value to validate.';
    } else if (uiFlowsBetaState.selectedAction === 'wait_for') {
      textInput.placeholder = 'Enter the text, id, or class value to wait for.';
    } else if (uiFlowsBetaState.selectedAction === 'scroll_to') {
      textInput.placeholder = 'Enter the text, id, or class value to scroll to.';
    } else if (uiFlowsBetaState.selectedAction === 'click_on') {
      textInput.placeholder = 'Enter the text, id, or class value to click on.';
    } else if (uiFlowsBetaState.selectedAction === 'click_image') {
      textInput.placeholder = '';
    } else if (uiFlowsBetaState.selectedAction === 'scroll') {
      textInput.placeholder = '';
    } else {
      textInput.placeholder = 'Click into a field on the preview, then type here. Use {{TAB}} to move focus.';
    }
    textInput.style.display = ['scroll', 'click_image'].includes(uiFlowsBetaState.selectedAction) ? 'none' : 'block';
  }
  if (settingsPicker && settingsPickerStatus && settingsPickerList) {
    const shouldShowPicker = uiFlowsBetaState.settingsPickerVisible && textInput && textInput.style.display !== 'none';
    settingsPicker.style.display = shouldShowPicker ? 'block' : 'none';
    settingsPickerList.innerHTML = '';
    if (shouldShowPicker) {
      const items = getFilteredUIFlowsBetaSettingsKeys();
      if (uiFlowsBetaState.settingsPickerIndex >= items.length) {
        uiFlowsBetaState.settingsPickerIndex = Math.max(0, items.length - 1);
      }
      if (uiFlowsBetaState.settingsKeysLoading) {
        settingsPickerStatus.textContent = 'Loading settings keys…';
      } else if (items.length === 0) {
        settingsPickerStatus.textContent = uiFlowsBetaState.settingsPickerQuery
          ? `No settings key matches "${uiFlowsBetaState.settingsPickerQuery}".`
          : 'No settings keys found.';
      } else {
        settingsPickerStatus.textContent = uiFlowsBetaState.settingsPickerQuery
          ? `Insert setting key for {${uiFlowsBetaState.settingsPickerQuery}…}`
          : 'Insert a setting key';
      }

      items.forEach((key, index) => {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'ui-flow-beta-settings-picker-item';
        if (index === uiFlowsBetaState.settingsPickerIndex) {
          button.classList.add('is-active');
        }
        button.onclick = () => applyUIFlowsBetaSettingsMacro(key);

        const name = document.createElement('span');
        name.className = 'ui-flow-beta-settings-picker-key';
        name.textContent = key;

        const token = document.createElement('span');
        token.className = 'ui-flow-beta-settings-picker-token';
        token.textContent = `{${key}}`;

        button.appendChild(name);
        button.appendChild(token);
        settingsPickerList.appendChild(button);
      });
    }
  }
  if (specialPicker && specialPickerStatus && specialPickerList) {
    const shouldShowPicker = uiFlowsBetaState.specialPickerVisible && textInput && textInput.style.display !== 'none';
    specialPicker.style.display = shouldShowPicker ? 'block' : 'none';
    specialPickerList.innerHTML = '';
    if (shouldShowPicker) {
      const items = getFilteredUIFlowsBetaSpecialOptions();
      if (uiFlowsBetaState.specialPickerIndex >= items.length) {
        uiFlowsBetaState.specialPickerIndex = Math.max(0, items.length - 1);
      }
      specialPickerStatus.textContent = uiFlowsBetaState.specialPickerQuery
        ? `Insert special key for {{${uiFlowsBetaState.specialPickerQuery}…}}`
        : 'Insert a special key';

      items.forEach((option, index) => {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'ui-flow-beta-settings-picker-item';
        if (index === uiFlowsBetaState.specialPickerIndex) {
          button.classList.add('is-active');
        }
        button.onclick = () => applyUIFlowsBetaSpecialToken(option);

        const name = document.createElement('span');
        name.className = 'ui-flow-beta-settings-picker-key';
        name.textContent = option.label;

        const token = document.createElement('span');
        token.className = 'ui-flow-beta-settings-picker-token';
        token.textContent = option.token;

        button.appendChild(name);
        button.appendChild(token);
        specialPickerList.appendChild(button);
      });
    }
  }
  sessionBadge.textContent = uiFlowsBetaState.sessionActive ? (uiFlowsBetaState.isRecording ? 'Recording' : 'Ready') : 'Inactive';
  sessionBadge.classList.toggle('active', uiFlowsBetaState.sessionActive);

  if (clickImageControls) {
    const { clickImageStatus } = getUIFlowsBetaElements();
    if (clickImageStatus) {
      clickImageStatus.textContent = uiFlowsBetaState.clickImageStatus || '';
      clickImageStatus.className = 'status';
      if (uiFlowsBetaState.clickImageStatusTone) {
        clickImageStatus.classList.add(`status-${uiFlowsBetaState.clickImageStatusTone}`);
      }
    }
  }

  if (uiFlowsBetaState.screenshotDataUrl) {
    preview.src = uiFlowsBetaState.screenshotDataUrl;
    preview.classList.add('is-visible');
    previewEmpty.style.display = 'none';
  } else {
    preview.removeAttribute('src');
    preview.classList.remove('is-visible');
    previewEmpty.style.display = 'block';
  }

  const { captureOverlay, captureSelection, templatePickerStatus, templatePickerEmpty, templatePickerList, templatePickerPreviewCard, templatePickerPreview, templateDescriptionInput } = getUIFlowsBetaElements();
  if (captureOverlay && captureSelection) {
    const showCaptureOverlay = shouldUseUIFlowsBetaImageCapture();
    captureOverlay.style.display = showCaptureOverlay ? 'block' : 'none';
    if (showCaptureOverlay && uiFlowsBetaState.captureBox) {
      captureSelection.style.display = 'block';
      captureSelection.style.left = `${uiFlowsBetaState.captureBox.x}px`;
      captureSelection.style.top = `${uiFlowsBetaState.captureBox.y}px`;
      captureSelection.style.width = `${uiFlowsBetaState.captureBox.width}px`;
      captureSelection.style.height = `${uiFlowsBetaState.captureBox.height}px`;
    } else {
      captureSelection.style.display = 'none';
    }
  }

  if (templateDescriptionInput && document.activeElement !== templateDescriptionInput && uiFlowsBetaState.tempTemplate) {
    templateDescriptionInput.value = uiFlowsBetaState.templateDescriptionDraft || '';
  }

  if (templatePickerStatus && templatePickerEmpty && templatePickerList && templatePickerPreviewCard && templatePickerPreview) {
    templatePickerList.innerHTML = '';
    const templates = Array.isArray(uiFlowsBetaState.templateLibrary) ? uiFlowsBetaState.templateLibrary : [];
    if (uiFlowsBetaState.templateLibraryLoading) {
      templatePickerStatus.textContent = 'Loading templates…';
      templatePickerStatus.className = 'status';
    } else {
      templatePickerStatus.textContent = '';
      templatePickerStatus.className = 'status';
    }
    templatePickerEmpty.style.display = (!uiFlowsBetaState.templateLibraryLoading && templates.length === 0) ? 'block' : 'none';

    templates.forEach((template) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'ui-flow-beta-template-picker-item';
      if (template.id === uiFlowsBetaState.selectedTemplateId) {
        button.classList.add('is-active');
      }
      button.onclick = () => {
        uiFlowsBetaState.selectedTemplateId = template.id;
        renderUIFlowsBetaState();
      };

      const title = document.createElement('div');
      title.className = 'ui-flow-beta-template-picker-title';
      title.textContent = template.description || `Template ${template.id}`;

      const meta = document.createElement('div');
      meta.className = 'ui-flow-beta-template-picker-meta';
      meta.textContent = `${template.width || 0} x ${template.height || 0}`;

      button.appendChild(title);
      button.appendChild(meta);
      templatePickerList.appendChild(button);
    });

    const selectedTemplate = templates.find((template) => template.id === uiFlowsBetaState.selectedTemplateId);
    if (selectedTemplate?.imageUrl) {
      templatePickerPreview.src = selectedTemplate.imageUrl;
      templatePickerPreviewCard.style.display = 'flex';
    } else {
      templatePickerPreview.removeAttribute('src');
      templatePickerPreviewCard.style.display = 'none';
    }
  }

  steps.innerHTML = '';

  if (uiFlowsBetaState.steps.length === 0) {
    stepsEmpty.style.display = 'block';
    return;
  }

  stepsEmpty.style.display = 'none';
  uiFlowsBetaState.steps.forEach((step, index) => {
    const row = document.createElement('div');
    row.className = 'ui-flow-beta-step';

    const text = document.createElement('div');
    text.className = 'ui-flow-beta-step-text';
    text.textContent = createUIFlowsBetaStepSummary(step, index);

    const actions = document.createElement('div');
    actions.className = 'ui-flow-beta-step-actions';

    const moveUpBtn = document.createElement('button');
    moveUpBtn.type = 'button';
    moveUpBtn.className = 'action-icon-btn';
    moveUpBtn.disabled = index === 0;
    if (index === 0) {
      moveUpBtn.classList.add('is-disabled');
    }
    moveUpBtn.title = 'Move up';
    moveUpBtn.setAttribute('aria-label', 'Move step up');
    moveUpBtn.onclick = () => moveUIFlowsBetaStep(index, -1);
    moveUpBtn.innerHTML = '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M12 5l-5 5M12 5l5 5M12 5v14" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>';

    const moveDownBtn = document.createElement('button');
    moveDownBtn.type = 'button';
    moveDownBtn.className = 'action-icon-btn';
    moveDownBtn.disabled = index === uiFlowsBetaState.steps.length - 1;
    if (index === uiFlowsBetaState.steps.length - 1) {
      moveDownBtn.classList.add('is-disabled');
    }
    moveDownBtn.title = 'Move down';
    moveDownBtn.setAttribute('aria-label', 'Move step down');
    moveDownBtn.onclick = () => moveUIFlowsBetaStep(index, 1);
    moveDownBtn.innerHTML = '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M12 19l5-5M12 19l-5-5M12 19V5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>';

    const editBtn = document.createElement('button');
    editBtn.type = 'button';
    editBtn.className = 'action-icon-btn';
    editBtn.title = 'Edit step';
    editBtn.setAttribute('aria-label', 'Edit step');
    editBtn.onclick = () => openUIFlowsBetaStepEdit(index);
    editBtn.innerHTML = '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M4 20h4l10-10-4-4L4 16v4Z" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/><path d="M13 7l4 4" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>';

    const deleteBtn = document.createElement('button');
    deleteBtn.type = 'button';
    deleteBtn.className = 'action-icon-btn';
    deleteBtn.title = 'Delete step';
    deleteBtn.setAttribute('aria-label', 'Delete step');
    deleteBtn.onclick = () => deleteUIFlowsBetaStep(index);
    deleteBtn.innerHTML = '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M5 7h14M9 7V5h6v2M8 7l1 12h6l1-12" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>';

    actions.appendChild(moveUpBtn);
    actions.appendChild(moveDownBtn);
    actions.appendChild(editBtn);
    actions.appendChild(deleteBtn);

    row.appendChild(text);
    row.appendChild(actions);
    steps.appendChild(row);
  });

  if (previewModal && previewModal.style.display === 'flex') {
    renderUIFlowsBetaPreviewExecution();
    if (uiFlowsBetaState.previewStatus === 'failed') {
      setUIFlowsBetaPreviewStatus(uiFlowsBetaState.previewError || 'Preview failed.', 'error');
    } else if (uiFlowsBetaState.previewStatus === 'completed') {
      setUIFlowsBetaPreviewStatus('Preview completed.', 'success');
    } else if (uiFlowsBetaState.previewRunning) {
      setUIFlowsBetaPreviewStatus('Preview is running.', 'running');
    } else if (uiFlowsBetaState.previewPending) {
      setUIFlowsBetaPreviewStatus('Starting preview…');
    }
  }
}

async function sendUIFlowsBetaPreviewClick(event) {
  if (uiFlowsBetaState.selectedAction === 'click_image') {
    return;
  }
  if (!uiFlowsBetaState.sessionActive) {
    setUIFlowsBetaError('Open a session before sending clicks.');
    return;
  }

  const { preview } = getUIFlowsBetaElements();
  if (!preview || !uiFlowsBetaState.viewport) return;

  const rect = preview.getBoundingClientRect();
  const scaleX = uiFlowsBetaState.viewport.width / rect.width;
  const scaleY = uiFlowsBetaState.viewport.height / rect.height;
  const x = Math.max(1, Math.round((event.clientX - rect.left) * scaleX));
  const y = Math.max(1, Math.round((event.clientY - rect.top) * scaleY));

  setUIFlowsBetaError('');
  setUIFlowsBetaStatus(`Sending click at ${x}, ${y}…`);

  try {
    const session = assertUIFlowsBetaResponse(
      await post('/api/ui-flows-beta/actions/click', { x, y }),
      'Unable to send click.'
    );
    applyUIFlowsBetaSessionState(session, false);
    setUIFlowsBetaStatus(uiFlowsBetaState.isRecording ? 'Click recorded.' : 'Click sent.', uiFlowsBetaState.isRecording ? 'running' : 'success');
  } catch (error) {
    setUIFlowsBetaError(error.error || error.message || 'Unable to send click.');
  }
}

async function typeUIFlowsBetaText(clearFirst) {
  if (!uiFlowsBetaState.sessionActive) {
    setUIFlowsBetaError('Open a session before typing.');
    return false;
  }

  const { textInput } = getUIFlowsBetaElements();
  const text = textInput ? textInput.value : '';
  if (!text && !clearFirst) {
    setUIFlowsBetaError('Enter text before sending it to the browser.');
    return false;
  }

  setUIFlowsBetaError('');
  setUIFlowsBetaStatus(clearFirst ? 'Clearing field and typing…' : 'Typing into focused field…');

  try {
    const session = assertUIFlowsBetaResponse(
      await post('/api/ui-flows-beta/actions/type', { text, clearFirst }),
      'Unable to type into browser session.'
    );
    applyUIFlowsBetaSessionState(session, false);
    setUIFlowsBetaStatus(uiFlowsBetaState.isRecording ? 'Typing recorded.' : 'Typing sent.', uiFlowsBetaState.isRecording ? 'running' : 'success');
    return true;
  } catch (error) {
    setUIFlowsBetaError(error.error || error.message || 'Unable to type into browser session.');
    return false;
  }
}

async function validateUIFlowsBetaElement() {
  if (!uiFlowsBetaState.sessionActive) {
    setUIFlowsBetaError('Open a session before validating.');
    return false;
  }

  const { textInput, validateMatch } = getUIFlowsBetaElements();
  const value = textInput ? textInput.value.trim() : '';
  const match = validateMatch ? validateMatch.value : 'text';
  if (!value) {
    setUIFlowsBetaError('Enter a value to validate.');
    return false;
  }

  setUIFlowsBetaError('');
  setUIFlowsBetaStatus(`Validating ${match}…`);

  try {
    const session = assertUIFlowsBetaResponse(
      await post('/api/ui-flows-beta/actions/validate', { match, value }),
      'Unable to validate element.'
    );
    applyUIFlowsBetaSessionState(session, false);
    setUIFlowsBetaStatus(`Validation passed for ${match}.`, uiFlowsBetaState.isRecording ? 'running' : 'success');
    return true;
  } catch (error) {
    setUIFlowsBetaError(error.error || error.message || 'Unable to validate element.');
    return false;
  }
}

async function waitForUIFlowsBetaElement() {
  if (!uiFlowsBetaState.sessionActive) {
    setUIFlowsBetaError('Open a session before waiting.');
    return false;
  }

  const { textInput, validateMatch, timeoutInput } = getUIFlowsBetaElements();
  const value = textInput ? textInput.value.trim() : '';
  const match = validateMatch ? validateMatch.value : 'text';
  const timeoutMs = Math.max(0, Number(timeoutInput ? timeoutInput.value : 10000) || 10000);
  if (!value) {
    setUIFlowsBetaError('Enter a value to wait for.');
    return false;
  }

  setUIFlowsBetaError('');
  setUIFlowsBetaStatus(`Waiting for ${match}…`);

  try {
    const session = assertUIFlowsBetaResponse(
      await post('/api/ui-flows-beta/actions/wait-for', { match, value, timeoutMs }),
      'Unable to wait for element.'
    );
    applyUIFlowsBetaSessionState(session, false);
    setUIFlowsBetaStatus(`Wait condition met for ${match}.`, uiFlowsBetaState.isRecording ? 'running' : 'success');
    return true;
  } catch (error) {
    setUIFlowsBetaError(error.error || error.message || 'Unable to wait for element.');
    return false;
  }
}

async function scrollToUIFlowsBetaElement() {
  if (!uiFlowsBetaState.sessionActive) {
    setUIFlowsBetaError('Open a session before scrolling.');
    return false;
  }

  const { textInput, validateMatch, scrollBlock } = getUIFlowsBetaElements();
  const value = textInput ? textInput.value.trim() : '';
  const match = validateMatch ? validateMatch.value : 'text';
  const block = scrollBlock ? scrollBlock.value : 'center';
  if (!value) {
    setUIFlowsBetaError('Enter a value to scroll to.');
    return false;
  }

  setUIFlowsBetaError('');
  setUIFlowsBetaStatus(`Scrolling to ${match}…`);

  try {
    const session = assertUIFlowsBetaResponse(
      await post('/api/ui-flows-beta/actions/scroll-to', { match, value, block }),
      'Unable to scroll to element.'
    );
    applyUIFlowsBetaSessionState(session, false);
    setUIFlowsBetaStatus(`Scrolled to ${match}.`, uiFlowsBetaState.isRecording ? 'running' : 'success');
    return true;
  } catch (error) {
    setUIFlowsBetaError(error.error || error.message || 'Unable to scroll to element.');
    return false;
  }
}

async function scrollUIFlowsBetaPage() {
  if (!uiFlowsBetaState.sessionActive) {
    setUIFlowsBetaError('Open a session before scrolling.');
    return false;
  }

  const { scrollDirection, scrollPixelsInput } = getUIFlowsBetaElements();
  const direction = scrollDirection ? scrollDirection.value : 'down';
  const pixels = Math.max(1, Number(scrollPixelsInput ? scrollPixelsInput.value : 300) || 300);

  setUIFlowsBetaError('');
  setUIFlowsBetaStatus(`Scrolling ${direction}…`);

  try {
    const session = assertUIFlowsBetaResponse(
      await post('/api/ui-flows-beta/actions/scroll', { direction, pixels }),
      'Unable to scroll page.'
    );
    applyUIFlowsBetaSessionState(session, false);
    setUIFlowsBetaStatus(`Scrolled ${direction}.`, uiFlowsBetaState.isRecording ? 'running' : 'success');
    return true;
  } catch (error) {
    setUIFlowsBetaError(error.error || error.message || 'Unable to scroll page.');
    return false;
  }
}

async function clickOnUIFlowsBetaElement() {
  if (!uiFlowsBetaState.sessionActive) {
    setUIFlowsBetaError('Open a session before clicking.');
    return false;
  }

  const { textInput, validateMatch } = getUIFlowsBetaElements();
  const value = textInput ? textInput.value.trim() : '';
  const match = validateMatch ? validateMatch.value : 'text';
  if (!value) {
    setUIFlowsBetaError('Enter a value to click on.');
    return false;
  }

  setUIFlowsBetaError('');
  setUIFlowsBetaStatus(`Clicking on ${match}…`);

  try {
    const session = assertUIFlowsBetaResponse(
      await post('/api/ui-flows-beta/actions/click-on', { match, value }),
      'Unable to click on element.'
    );
    applyUIFlowsBetaSessionState(session, false);
    setUIFlowsBetaStatus(`Clicked on ${match}.`, uiFlowsBetaState.isRecording ? 'running' : 'success');
    return true;
  } catch (error) {
    const message = error.error || error.message || 'Unable to click on element.';
    const shouldSuggestImage = /resolve|visible|target/i.test(message);
    setUIFlowsBetaError(shouldSuggestImage ? `${message} Try Click Image.` : message);
    return false;
  }
}

async function runUIFlowsBetaSelectedAction() {
  let success = false;
  if (uiFlowsBetaState.selectedAction === 'validate') {
    success = await validateUIFlowsBetaElement();
  } else if (uiFlowsBetaState.selectedAction === 'wait_for') {
    success = await waitForUIFlowsBetaElement();
  } else if (uiFlowsBetaState.selectedAction === 'scroll_to') {
    success = await scrollToUIFlowsBetaElement();
  } else if (uiFlowsBetaState.selectedAction === 'scroll') {
    success = await scrollUIFlowsBetaPage();
  } else if (uiFlowsBetaState.selectedAction === 'click_on') {
    success = await clickOnUIFlowsBetaElement();
  } else if (uiFlowsBetaState.selectedAction === 'click_image') {
    openUIFlowsBetaImageTemplatePicker();
    success = false;
  } else {
    success = await typeUIFlowsBetaText(uiFlowsBetaState.selectedAction === 'clear_and_type');
  }
  if (success) {
    setUIFlowsBetaTypingPanelOpen(false);
  }
}

async function saveUIFlowBeta() {
  if (!requireAdmin('Saving UI flows beta')) return;
  const { rawName, normalized, payload } = buildUIFlowsBetaFlowPayload();
  if (!rawName || !normalized.baseName) {
    setUIFlowsBetaError('A flow name is required.');
    return;
  }
  if (uiFlowsBetaState.steps.length === 0) {
    setUIFlowsBetaError('Record at least one step before saving.');
    return;
  }

  setUIFlowsBetaError('');
  setUIFlowsBetaSaveStatus('Saving flow…');

  const content = JSON.stringify(payload, null, 2);
  const editingExisting = uiFlowsBetaState.entryMode === 'ui-flows-edit' && uiFlowsBetaState.editingFileName;
  const targetFileName = editingExisting ? uiFlowsBetaState.editingFileName : normalized.fileName;

  try {
    const response = editingExisting
      ? await putWithStatus(`/api/files/${encodeURIComponent(targetFileName)}`, {
        name: normalized.fileName,
        content,
        folder: uiFlowsFolder,
      })
      : await postWithStatus('/api/files', {
        name: normalized.fileName,
        content,
        folder: uiFlowsFolder,
      });

    if (!editingExisting && response.status === 409) {
      setUIFlowsBetaSaveStatus('');
      if (!openUIFlowBetaOverwriteModal(normalized.fileName, content)) {
        setUIFlowsBetaError(`Unable to save ${normalized.fileName} because the override prompt could not be shown.`);
      }
      return;
    }

    if (response.status < 200 || response.status >= 300) {
      throw new Error((response.body && response.body.error) || 'Unable to save flow.');
    }

    const result = assertUIFlowsBetaResponse(response.body, 'Unable to save flow.');
    if (response.status >= 200 && response.status < 300 && (result.success || result.name)) {
      uiFlowsBetaState.editingFileName = result.name || normalized.fileName;
      uiFlowsBetaState.editingOriginalTitle = payload.title || '';
      resetTaskWizardOptionsCache('uiFlows');
      setUIFlowsBetaSaveStatus(`Saved as ${uiFlowsBetaState.editingFileName || normalized.fileName}.`, 'success');
      if (uiFlowsPage) {
        uiFlowsPage.current = 1;
      }
      scheduleUIFlowsBetaResetAfterSave();
      return;
    }

    setUIFlowsBetaSaveStatus('');
    setUIFlowsBetaError(result.error || 'Unable to save flow.');
  } catch (error) {
    setUIFlowsBetaSaveStatus('');
    setUIFlowsBetaError(error.error || error.message || 'Unable to save flow.');
  }
}

async function previewUIFlowBeta() {
  if (!requireAdmin('Previewing UI flows beta')) return;
  if (uiFlowsBetaState.previewPending) {
    return;
  }
  if (uiFlowsBetaState.steps.length === 0) {
    setUIFlowsBetaError('Record at least one step before previewing.');
    return;
  }

  const { payload } = buildUIFlowsBetaFlowPayload();

  uiFlowsBetaState.previewPending = true;
  renderUIFlowsBetaState();
  setUIFlowsBetaError('');
  setUIFlowsBetaSaveStatus('Starting preview…');

  try {
    const result = assertUIFlowsBetaResponse(
      await post('/api/ui-flows-beta/preview', payload),
      'Unable to start preview.'
    );
    closeUIFlowsBetaSaveModal();
    if (!openUIFlowsBetaPreviewModal()) {
      openUIFlowsBetaSaveModal();
      return;
    }
    applyUIFlowsBetaSessionState(result, false);
    setUIFlowsBetaPreviewStatus('Preview is running.', 'running');
  } catch (error) {
    closeUIFlowsBetaPreviewModal(false);
    setUIFlowsBetaSaveStatus('');
    setUIFlowsBetaError(error.error || error.message || 'Unable to start preview.');
    openUIFlowsBetaSaveModal();
  } finally {
    uiFlowsBetaState.previewPending = false;
    renderUIFlowsBetaState();
  }
}

async function loadSettings() {
  try {
    const response = await get(`/api/settings?page=${settingsPage.current}&pageSize=${settingsPage.pageSize}`);
    const settings = response.data || response;
    settingsPage.total = response.total || settings.length;

    const container = document.getElementById('settings-list');
    const noDataMsg = document.getElementById('settings-no-data');
    const configs = await loadGridConfigs();
    const visibleColumns = configs.settings;

    if (settings.length === 0) {
      container.style.display = 'none';
      noDataMsg.style.display = 'block';
    } else {
      container.style.display = 'block';
      noDataMsg.style.display = 'none';
      createDataGrid(container, settings, (row) => editSetting(row), (row) => deleteSetting(row), visibleColumns, settingsPage, loadSettings);
    }
  } catch (error) {
    emitComponentError('settings', 'Error loading settings', error);
    console.error('Error loading settings:', error);
  }
}

function addSetting() {
  if (!requireAdmin('Creating settings')) return;

  const modal = document.getElementById('edit-settings-modal');
  const content = modal.querySelector('.modal-content');
  content.classList.remove('modal-edit');
  content.classList.add('modal-add');
  document.querySelector('#edit-settings-modal h3').textContent = 'Add Setting';
  document.getElementById('edit-settings-id').value = '';
  document.getElementById('edit-settings-key').value = '';
  document.getElementById('edit-settings-value').value = '';
  document.getElementById('settings-audit-fields').style.display = 'none';
  modal.style.display = 'flex';
}

async function editSetting(row) {
  if (!requireAdmin('Editing settings')) return;

  const modal = document.getElementById('edit-settings-modal');
  const content = modal.querySelector('.modal-content');
  content.classList.remove('modal-add');
  content.classList.add('modal-edit');
  document.querySelector('#edit-settings-modal h3').textContent = 'Edit Setting';
  document.getElementById('edit-settings-id').value = row.id;
  document.getElementById('edit-settings-key').value = row.key;
  document.getElementById('edit-settings-value').value = row.value || '';

  // Show and populate audit fields
  document.getElementById('settings-audit-fields').style.display = 'block';
  document.getElementById('edit-settings-created-date').value = formatEpochDate(row.created_date);
  document.getElementById('edit-settings-modified-date').value = formatEpochDate(row.modified_date);

  // Resolve modified_by user ID to username
  if (row.modified_by) {
    const usersResponse = await get('/api/users');
    const users = usersResponse.data || usersResponse;
    const user = users.find(u => u.id === row.modified_by);
    document.getElementById('edit-settings-modified-by').value = user ? user.username : row.modified_by;
  } else {
    document.getElementById('edit-settings-modified-by').value = '';
  }

  modal.style.display = 'flex';
}

async function saveSetting() {
  const id = document.getElementById('edit-settings-id').value;
  const key = document.getElementById('edit-settings-key').value;
  const value = document.getElementById('edit-settings-value').value;

  let result;
  if (id) {
    result = await put('/api/settings/' + id, { key, value });
  } else {
    result = await post('/api/settings', { key, value });
  }

  if (result.success || result.id) {
    document.getElementById('settings-error-message').textContent = '';
    closeModal();
    loadSettings();
  } else {
    document.getElementById('settings-error-message').textContent = result.error || 'Error saving setting';
  }
}

let settingToDelete = null;

function deleteSetting(row) {
  if (!requireAdmin('Deleting settings')) return;

  settingToDelete = row;
  document.getElementById('delete-settings-key').textContent = row.key;
  document.getElementById('delete-settings-modal').style.display = 'flex';
}

async function confirmDeleteSetting() {
  if (settingToDelete) {
    const result = await del('/api/settings/' + settingToDelete.id);
    if (result.success) {
      closeModal();
      loadSettings();
      settingToDelete = null;
    }
  }
}

async function loadImageTemplates() {
  try {
    const response = await get('/api/ui-flows-beta/image-templates?limit=500');
    const templates = (response.data || response || []).map((template) => ({
      id: template.id,
      preview: template.imageUrl || '',
      description: template.description || '',
      width: template.width,
      height: template.height,
      created_date: template.createdDate,
      modified_date: template.modifiedDate,
      image_url: template.imageUrl || '',
    }));
    imageTemplatesPage.total = Math.min(templates.length, imageTemplatesPage.pageSize);

    const container = document.getElementById('image-templates-list');
    const noDataMsg = document.getElementById('image-templates-no-data');
    const configs = await loadGridConfigs();
    const visibleColumns = configs.image_templates || ['id', 'preview', 'description', 'width', 'height', 'modified_date'];

    if (templates.length === 0) {
      container.style.display = 'none';
      noDataMsg.style.display = 'block';
    } else {
      container.style.display = 'block';
      noDataMsg.style.display = 'none';
      createDataGrid(
        container,
        templates,
        (row) => editImageTemplate(row),
        (row) => deleteImageTemplate(row),
        visibleColumns,
        imageTemplatesPage,
        loadImageTemplates
      );
    }
  } catch (error) {
    emitComponentError('image-templates', 'Error loading image templates', error);
    console.error('Error loading image templates:', error);
  }
}

async function editImageTemplate(row) {
  if (!requireAdmin('Editing image templates')) return;

  const response = await get(`/api/ui-flows-beta/image-templates/${row.id}`);
  const template = response.data || response;
  const modal = document.getElementById('edit-image-template-modal');

  document.getElementById('image-template-error-message').textContent = '';
  document.getElementById('edit-image-template-id').value = template.id;
  document.getElementById('edit-image-template-description').value = template.description || '';
  document.getElementById('edit-image-template-source-url').value = template.sourceUrl || '';
  document.getElementById('edit-image-template-size').value = `${template.width || 0} x ${template.height || 0}`;
  document.getElementById('edit-image-template-created-date').value = formatEpochDate(template.createdDate);
  document.getElementById('edit-image-template-modified-date').value = formatEpochDate(template.modifiedDate);

  const preview = document.getElementById('edit-image-template-preview');
  preview.src = template.imageUrl || '';
  preview.style.display = template.imageUrl ? 'block' : 'none';

  modal.style.display = 'flex';
}

async function saveImageTemplate() {
  const id = document.getElementById('edit-image-template-id').value;
  const description = document.getElementById('edit-image-template-description').value.trim();
  const errorMessage = document.getElementById('image-template-error-message');

  if (!description) {
    errorMessage.textContent = 'Description is required.';
    return;
  }

  const result = await put(`/api/ui-flows-beta/image-templates/${id}`, { description });
  if (result.success || result.data) {
    errorMessage.textContent = '';
    closeModal();
    loadImageTemplates();
  } else {
    errorMessage.textContent = result.error || 'Error saving image template';
  }
}

let imageTemplateToDelete = null;

function deleteImageTemplate(row) {
  if (!requireAdmin('Deleting image templates')) return;

  imageTemplateToDelete = row;
  document.getElementById('delete-image-template-description').textContent = row.description || `Template ${row.id}`;
  document.getElementById('delete-image-template-modal').style.display = 'flex';
}

async function confirmDeleteImageTemplate() {
  if (!imageTemplateToDelete) return;

  const result = await del(`/api/ui-flows-beta/image-templates/${imageTemplateToDelete.id}`);
  if (result.success) {
    closeModal();
    loadImageTemplates();
    imageTemplateToDelete = null;
  }
}

function createDataGrid(container, data, onEdit, onDelete, visibleColumns, pageState, loadFunction) {
  container.innerHTML = '';
  if (data.length === 0) return;

  const hasQuickRun = data.some(row => row && Object.prototype.hasOwnProperty.call(row, 'tasks'));
  const actionsColWidth = hasQuickRun ? 76 : 56;

  // Create search input
  const searchContainer = document.createElement('div');
  searchContainer.style.marginBottom = '10px';

  const searchInput = document.createElement('input');
  searchInput.type = 'text';
  searchInput.placeholder = 'Search...';
  searchInput.style.width = '100%';
  searchInput.style.padding = '8px 12px';
  searchInput.style.fontSize = '13px';
  searchInput.style.border = '1px solid #ccc';
  searchInput.style.borderRadius = '10px';
  searchInput.style.boxSizing = 'border-box';

  searchContainer.appendChild(searchInput);
  container.appendChild(searchContainer);

  const wrapper = document.createElement('div');
  wrapper.style.borderRadius = '10px';
  wrapper.style.overflow = 'hidden';
  wrapper.style.border = '1px solid #ccc';

  const table = document.createElement('table');
  table.style.width = '100%';
  table.style.borderCollapse = 'collapse';

  // Header
  const thead = document.createElement('thead');
  const headerRow = document.createElement('tr');
  const allKeys = Object.keys(data[0]);
  const keys = visibleColumns ? visibleColumns.filter(k => allKeys.includes(k)) : allKeys;
  keys.forEach((key, index) => {
    const th = document.createElement('th');
    // Format header: remove underscores and capitalize all words
    const headerText = key.split('_').map(word => word.charAt(0).toUpperCase() + word.slice(1)).join(' ');
    th.textContent = headerText;
    th.style.padding = index === 0 ? '11px 4px 11px 9px' : '11px 4px';
    th.style.backgroundColor = '#f4f4f4';
    th.style.textAlign = 'center';

    // Add priority classes for responsive collapse
    if (['id', 'username', 'key', 'value', 'name', 'modified_date', 'job_name'].includes(key)) {
      th.classList.add('col-priority-1'); // Always visible
    } else if (['admin', 'approved', 'status', 'created_by'].includes(key)) {
      th.classList.add('col-priority-2'); // Hide on medium screens
    } else if (['last_task_name', 'start_datetime', 'end_datetime'].includes(key)) {
      th.classList.add('col-priority-3'); // Hide first (collapsible)
    } else {
      th.classList.add('col-priority-3'); // Hide first
    }

    headerRow.appendChild(th);
  });
  // Actions header
  const actionsTh = document.createElement('th');
  actionsTh.textContent = 'Actions';
  actionsTh.style.padding = '11px 8px 11px 14px';
  actionsTh.style.backgroundColor = '#f4f4f4';
  actionsTh.style.width = `${actionsColWidth}px`;
  actionsTh.style.minWidth = `${actionsColWidth}px`;
  actionsTh.style.maxWidth = `${actionsColWidth}px`;
  actionsTh.style.textAlign = 'center';
  headerRow.appendChild(actionsTh);
  thead.appendChild(headerRow);
  table.appendChild(thead);

  // Body
  const tbody = document.createElement('tbody');
  data.forEach(row => {
    const tr = document.createElement('tr');
    keys.forEach((key, index) => {
      const td = document.createElement('td');
      let value = row[key];

      // For owner column, display the username instead of ID
      if (key === 'owner' && row.ownerUsername) {
        value = row.ownerUsername;
      }

      // For status column, render as pill
      if (key === 'status') {
        // Job status pills (enabled/disabled)
        if (value === 'enabled' || value === 'disabled') {
          const pill = document.createElement('span');
          pill.className = `status-pill ${value}`;
          pill.textContent = value.charAt(0).toUpperCase() + value.slice(1);
          td.appendChild(pill);
          td.style.padding = index === 0 ? '8px 4px 8px 9px' : '8px 4px';
          td.style.textAlign = 'center';
          tr.appendChild(td);
          return;
        }
        // Run status pills (scheduled, started, running, aborted, finished, error)
        if (['scheduled', 'started', 'running', 'finished', 'error', 'aborted'].includes(value)) {
          const pill = document.createElement('span');
          pill.className = `status-pill run-${value}`;
          pill.textContent = value.charAt(0).toUpperCase() + value.slice(1);
          td.appendChild(pill);
          td.style.padding = index === 0 ? '8px 4px 8px 9px' : '8px 4px';
          td.style.textAlign = 'center';
          tr.appendChild(td);
          return;
        }
      }

      if (typeof value === 'boolean' || (['admin', 'approved'].includes(key.toLowerCase()) && typeof value === 'number')) {
        value = value ? 'Yes' : 'No';
      } else if (key.toLowerCase() === 'scheduled_time') {
        // Format epoch timestamp for scheduled time and add repeat indicator
        if (!value || value === 0 || value === null) {
          value = '...';
        } else {
          const date = new Date(value * 1000);
          const yyyy = date.getFullYear();
          const mm = String(date.getMonth() + 1).padStart(2, '0');
          const dd = String(date.getDate()).padStart(2, '0');
          const hh = String(date.getHours()).padStart(2, '0');
          const min = String(date.getMinutes()).padStart(2, '0');
          const ss = String(date.getSeconds()).padStart(2, '0');
          value = `${yyyy}-${mm}-${dd} ${hh}:${min}:${ss}`;

          // Add repeat indicator if enabled
          if (row.repeat_enabled === 1 && row.repeat_value && row.repeat_unit) {
            const repeatIcon = document.createElement('span');
            repeatIcon.innerHTML = ' 🔄';
            repeatIcon.title = `Repeats every ${row.repeat_value} ${row.repeat_unit}`;
            repeatIcon.style.cursor = 'help';
            td.textContent = value;
            td.appendChild(repeatIcon);
            td.style.padding = index === 0 ? '4px 4px 4px 9px' : '4px';
            td.style.lineHeight = '1.2';
            td.style.textAlign = 'left';

            // Add priority class
            td.classList.add('col-priority-3');
            tr.appendChild(td);
            return;
          }
        }
      } else if (['created_date', 'modified_date', 'start_datetime', 'end_datetime'].includes(key.toLowerCase())) {
        // Format epoch timestamp as yyyy-mm-dd hh:mm:ss
        if ((!value || value === 0 || value === null) && key.toLowerCase() === 'start_datetime' && row.status === 'scheduled' && row.scheduled_time) {
          value = row.scheduled_time;
        }

        if (!value || value === 0 || value === null) {
          value = '...';
        } else {
          const date = new Date(value * 1000);
          const yyyy = date.getFullYear();
          const mm = String(date.getMonth() + 1).padStart(2, '0');
          const dd = String(date.getDate()).padStart(2, '0');
          const hh = String(date.getHours()).padStart(2, '0');
          const min = String(date.getMinutes()).padStart(2, '0');
          const ss = String(date.getSeconds()).padStart(2, '0');
          value = `${yyyy}-${mm}-${dd} ${hh}:${min}:${ss}`;
        }
      } else if (['last_task_name'].includes(key.toLowerCase()) && (!value || value === '')) {
        value = '...';
      }
      if (key.toLowerCase() === 'preview') {
        td.textContent = '';
        if (value) {
          const thumb = document.createElement('img');
          thumb.src = value;
          thumb.alt = row.description ? `${row.description} preview` : `Template ${row.id} preview`;
          thumb.className = 'grid-thumbnail';
          td.appendChild(thumb);
        } else {
          td.textContent = '...';
        }
        td.style.padding = index === 0 ? '4px 4px 4px 9px' : '4px';
        td.style.lineHeight = '1.2';
        td.style.textAlign = 'center';
        td.classList.add('col-priority-1');
        tr.appendChild(td);
        return;
      }
      td.textContent = value;
      td.style.padding = index === 0 ? '4px 4px 4px 9px' : '4px';
      td.style.lineHeight = '1.2';
      td.style.textAlign = 'left';

      // Add priority classes for responsive collapse
      if (['id', 'preview', 'username', 'key', 'value', 'name', 'modified_date', 'job_name'].includes(key)) {
        td.classList.add('col-priority-1'); // Always visible
      } else if (['admin', 'approved', 'status', 'created_by'].includes(key)) {
        td.classList.add('col-priority-2'); // Hide on medium screens
      } else if (['last_task_name', 'start_datetime', 'end_datetime'].includes(key)) {
        td.classList.add('col-priority-3'); // Hide first (collapsible)
      } else {
        td.classList.add('col-priority-3'); // Hide first
      }

      tr.appendChild(td);
    });
    // Actions
    const actionsTd = document.createElement('td');
    const actionDiv = document.createElement('div');
    actionsTd.style.padding = '4px 8px';
    actionsTd.style.width = `${actionsColWidth}px`;
    actionsTd.style.minWidth = `${actionsColWidth}px`;
    actionsTd.style.maxWidth = `${actionsColWidth}px`;
    actionsTd.style.height = '24px';
    actionsTd.style.textAlign = 'center';
    actionsTd.style.verticalAlign = 'middle';
    actionDiv.style.display = 'inline-flex';
    actionDiv.style.alignItems = 'center';
    actionDiv.style.justifyContent = 'center';
    actionDiv.style.gap = '5px';
    actionDiv.style.width = 'auto';

    // Collect all action buttons in an array
    const actionButtons = [];
    // Edit button
    const editBtn = createActionIconButton(
      '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
      { title: 'Edit', onClick: () => onEdit(row) }
    );
    actionButtons.push(editBtn);

    // Delete button
    if (onDelete) {
      // For runs, only enable delete for non-terminal statuses
      const inactiveStatuses = ['finished', 'error', 'aborted'];
      if (row.status && inactiveStatuses.includes(row.status)) {
        const deleteBtn = createActionIconButton(
          '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M3 6h18" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/><path d="M10 11v6" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/><path d="M14 11v6" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
          { title: 'Cannot delete completed runs', disabled: true }
        );
        actionButtons.push(deleteBtn);
      } else {
        const deleteBtn = createActionIconButton(
          '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M3 6h18" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/><path d="M10 11v6" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/><path d="M14 11v6" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
          { title: 'Delete', onClick: () => onDelete(row) }
        );
        actionButtons.push(deleteBtn);
      }
    }

    // Quick Start button (Jobs UI only)
    if (typeof row === 'object' && row.hasOwnProperty('tasks')) {
      const quickStartBtn = createActionIconButton(
        '<svg width="16" height="16" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg"><circle cx="10" cy="10" r="9" stroke="currentColor" stroke-width="1"/><path d="M8 7l5 3-5 3V7z" fill="currentColor"/></svg>',
        {
          title: 'Quick Start',
          onClick: async () => {
            try {
              await quickRunJob(row.id, { showRunsPage: true });
            } catch (error) {
              emitComponentError('jobs', 'Error creating quick run', error);
            }
          }
        }
      );
      actionButtons.push(quickStartBtn);
    }

    // Add all buttons to actionsTd with 10px spacing between them
    actionButtons.forEach((btn, idx) => {
      actionDiv.appendChild(btn);
    });
    actionsTd.appendChild(actionDiv);
    tr.appendChild(actionsTd);
    tbody.appendChild(tr);
  });
  table.appendChild(tbody);
  wrapper.appendChild(table);
  container.appendChild(wrapper);

  // Add search functionality
  searchInput.addEventListener('input', (e) => {
    const searchTerm = e.target.value.toLowerCase();
    const rows = tbody.querySelectorAll('tr');

    rows.forEach(row => {
      const cells = row.querySelectorAll('td');
      let matchFound = false;

      // Search through all cells except the actions column
      for (let i = 0; i < cells.length - 1; i++) {
        const cellText = cells[i].textContent.toLowerCase();
        if (cellText.includes(searchTerm)) {
          matchFound = true;
          break;
        }
      }

      row.style.display = matchFound ? '' : 'none';
    });
  });

  // Add pagination controls if pageState is provided
  if (pageState && loadFunction) {
    createPaginationControls(wrapper, pageState, loadFunction);
  }
}

/**
 * REUSABLE PAGINATION CONTROL COMPONENT
 * 
 * This function creates standardized pagination controls for all data grids.
 * Any visual changes to pagination should be made here to propagate across all grids.
 * 
 * Used by: Jobs, Runs, Users, Engines, Settings, Layouts, Dynamic Tables
 * 
 * @param {HTMLElement} wrapper - Container element to append pagination controls to
 * @param {Object} pageState - Pagination state object with { current, pageSize, total }
 * @param {Function} loadFunction - Async function to call when page changes
 */
function createPaginationControls(wrapper, pageState, loadFunction) {
  const totalPages = Math.ceil(pageState.total / pageState.pageSize);

  // Don't show pagination if only one page
  if (totalPages <= 1) return;

  const paginationRow = document.createElement('div');
  paginationRow.className = 'pagination-controls';
  paginationRow.style.display = 'flex';
  paginationRow.style.justifyContent = 'center';
  paginationRow.style.alignItems = 'center';
  paginationRow.style.padding = '6px';
  paginationRow.style.backgroundColor = '#f4f4f4';
  paginationRow.style.borderTop = '1px solid #ccc';
  paginationRow.style.gap = '6px';

  // First page button (double triangle left)
  const firstBtn = document.createElement('button');
  firstBtn.innerHTML = `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
    <path d="M18 17L13 12L18 7" stroke="white" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
    <path d="M11 17L6 12L11 7" stroke="white" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
  </svg>`;
  firstBtn.className = 'pagination-btn';
  firstBtn.disabled = pageState.current === 1;
  firstBtn.title = 'First page';
  firstBtn.onclick = async () => {
    pageState.current = 1;
    await loadFunction();
  };

  // Previous page button (single triangle left)
  const prevBtn = document.createElement('button');
  prevBtn.innerHTML = `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
    <path d="M15 18L9 12L15 6" stroke="white" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
  </svg>`;
  prevBtn.className = 'pagination-btn';
  prevBtn.disabled = pageState.current === 1;
  prevBtn.title = 'Previous page';
  prevBtn.onclick = async () => {
    if (pageState.current > 1) {
      pageState.current--;
      await loadFunction();
    }
  };

  // Page info
  const pageInfo = document.createElement('span');
  pageInfo.style.padding = '0 8px';
  pageInfo.style.fontSize = '11px';
  pageInfo.style.color = '#666';
  pageInfo.textContent = `Page ${pageState.current} of ${totalPages}`;

  // Next page button (single triangle right)
  const nextBtn = document.createElement('button');
  nextBtn.innerHTML = `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
    <path d="M9 18L15 12L9 6" stroke="white" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
  </svg>`;
  nextBtn.className = 'pagination-btn';
  nextBtn.disabled = pageState.current === totalPages;
  nextBtn.title = 'Next page';
  nextBtn.onclick = async () => {
    if (pageState.current < totalPages) {
      pageState.current++;
      await loadFunction();
    }
  };

  // Last page button (double triangle right)
  const lastBtn = document.createElement('button');
  lastBtn.innerHTML = `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
    <path d="M6 17L11 12L6 7" stroke="white" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
    <path d="M13 17L18 12L13 7" stroke="white" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
  </svg>`;
  lastBtn.className = 'pagination-btn';
  lastBtn.disabled = pageState.current === totalPages;
  lastBtn.title = 'Last page';
  lastBtn.onclick = async () => {
    pageState.current = totalPages;
    await loadFunction();
  };

  paginationRow.appendChild(firstBtn);
  paginationRow.appendChild(prevBtn);
  paginationRow.appendChild(pageInfo);
  paginationRow.appendChild(nextBtn);
  paginationRow.appendChild(lastBtn);

  wrapper.appendChild(paginationRow);
}

// ========================================
// LAYOUTS MANAGEMENT
// ========================================

// Pagination state for layouts and dynamic tables
let layoutsPage = { current: 1, get pageSize() { return gridPageSize; }, total: 0 };
let dynamicTablePage = { current: 1, get pageSize() { return gridPageSize; }, total: 0 };
let currentLayoutTableName = null;
let currentLayoutDisplayName = null;
let uploadedPreviewData = null;

// Show Layouts page
async function showLayouts() {
  if (!requireAdmin('Viewing layouts')) return;
  await ensureComponentLoaded('layouts');
  document.querySelectorAll('.page').forEach(p => p.style.display = 'none');
  document.getElementById('layouts-page').style.display = 'block';

  document.querySelectorAll('.menu-item').forEach(item => item.classList.remove('active'));
  document.getElementById('layouts-menu-item').classList.add('active');

  layoutsPage.current = 1;
  loadLayouts();
}

// Load layouts grid with pagination
async function loadLayouts() {
  try {
    console.log('Loading layouts...');
    const response = await get(`/api/layouts?page=${layoutsPage.current}&pageSize=${layoutsPage.pageSize}`);
    console.log('Layouts response:', response);
    const data = response.data || response;
    const total = response.total || data.length;
    layoutsPage.total = total;

    console.log('Layouts data:', data, 'Total:', total);

    const list = document.getElementById('layouts-list');
    const noData = document.getElementById('layouts-no-data');

    if (!list) {
      console.error('layouts-list element not found!');
      return;
    }

    if (data.length === 0) {
      list.innerHTML = '';
      noData.style.display = 'block';
      return;
    }

    noData.style.display = 'none';

    // Use standard createDataGrid for consistent look and feel
    const visibleColumns = ['id', 'name', 'description', 'table_name', 'created_date', 'modified_date'];
    createDataGrid(list, data,
      (row) => viewLayoutTable(row.table_name, row.name),  // onEdit -> View
      (row) => openDeleteLayoutModal(row.id, row.name),     // onDelete
      visibleColumns,
      layoutsPage,
      loadLayouts
    );

  } catch (error) {
    console.error('Failed to load layouts:', error);
    emitComponentError('layouts', 'Failed to load layouts', error);
    const list = document.getElementById('layouts-list');
    if (list) {
      list.innerHTML = `<div style="padding: 20px; color: #d32f2f;">Failed to load layouts: ${error.message}</div>`;
    }
  }
}

// Upload and preview Excel file
async function uploadAndPreview() {
  if (!requireAdmin('Uploading layouts')) return;
  const nameInput = document.getElementById('upload-layout-name');
  const descInput = document.getElementById('upload-description');
  const fileInput = document.getElementById('excel-file-input');
  const errorMsg = document.getElementById('upload-error-message');

  errorMsg.textContent = '';

  const name = nameInput.value.trim();
  if (!name) {
    errorMsg.textContent = 'Please enter a layout name';
    return;
  }

  const file = fileInput.files[0];
  if (!file) {
    errorMsg.textContent = 'Please select an Excel file';
    return;
  }

  if (file.size > 10 * 1024 * 1024) {
    errorMsg.textContent = 'File size exceeds 10MB limit';
    return;
  }

  try {
    const formData = new FormData();
    formData.append('file', file);
    formData.append('name', name);
    formData.append('description', descInput.value.trim());

    const response = await fetch('/api/dynamic-tables/upload', {
      method: 'POST',
      body: formData
    });

    if (!response.ok) {
      const error = await response.json();
      throw new Error(error.error || 'Upload failed');
    }

    uploadedPreviewData = await response.json();
    closeModal();
    showPreviewModal();

  } catch (error) {
    console.error('Upload failed:', error);
    errorMsg.textContent = error.message || 'Failed to upload file';
  }
}

// Show preview modal with parsed data
function showPreviewModal() {
  if (!uploadedPreviewData) return;

  const modal = document.getElementById('preview-modal');
  const content = document.getElementById('preview-content');
  const errorMsg = document.getElementById('preview-error-message');

  errorMsg.textContent = '';

  const { headers, columnTypes, sampleRows } = uploadedPreviewData;
  const dateColumns = uploadedPreviewData.dateColumns || [];

  let html = '<table style="width: 100%; border-collapse: collapse; font-size: 14px;">';
  html += '<thead><tr style="background: #f5f5f5;">';
  html += '<th style="padding: 8px; text-align: left; border: 1px solid #ddd;">Column</th>';
  html += '<th style="padding: 8px; text-align: left; border: 1px solid #ddd;">Detected Type</th>';
  html += '<th style="padding: 8px; text-align: left; border: 1px solid #ddd;">Sample Data</th>';
  html += '</tr></thead><tbody>';

  headers.forEach((header, idx) => {
    const samples = sampleRows.map(row => row[header]).filter(v => v != null).slice(0, 3);
    const detectedType = columnTypes[header] || 'TEXT';
    const isDateColumn = dateColumns.includes(header);

    // Format sample values for display
    const formattedSamples = samples.map(s => {
      if (typeof s === 'boolean') {
        return `${s} (→${s ? 1 : 0})`;
      }
      if (isDateColumn && typeof s === 'number') {
        // Convert Unix epoch to readable date
        const date = new Date(s * 1000);
        return `${date.toLocaleString()} (→${s})`;
      }
      return escapeHtml(String(s));
    });

    html += '<tr>';
    html += `<td style="padding: 8px; border: 1px solid #ddd; font-weight: bold; display: flex; align-items: center; gap: 6px;">
      <input type="text" id="colname-${idx}" value="${escapeHtml(header)}" style="width: 100%; padding: 8px 12px; font-weight: bold;" />
      <button onclick="showDeletePreviewColModal('${escapeHtml(header)}')" title="Delete column" style="background: none; border: none; cursor: pointer; padding: 0; margin-left: 4px;">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
          <path d="M3 6h18" stroke="#333" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"></path>
          <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" stroke="#333" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"></path>
          <path d="M10 11v6" stroke="#333" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"></path>
          <path d="M14 11v6" stroke="#333" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"></path>
        </svg>
      </button>
    </td>`;
    html += `<td style="padding: 8px; border: 1px solid #ddd;">
      <select id="type-${idx}" data-header="${escapeHtml(header)}" style="width: 100%; padding: 8px 12px;">
        <option value="TEXT" ${detectedType === 'TEXT' ? 'selected' : ''}>TEXT</option>
        <option value="INTEGER" ${detectedType === 'INTEGER' ? 'selected' : ''}>INTEGER${isDateColumn ? ' (Date/Time)' : ''}</option>
        <option value="REAL" ${detectedType === 'REAL' ? 'selected' : ''}>REAL</option>
      </select>
    </td>`;
    html += `<td style="padding: 8px; border: 1px solid #ddd; color: #666; font-size: 12px;">${formattedSamples.join(', ')}</td>`;
    html += '</tr>';
  });
  // State for column to delete in preview
  let previewColToDelete = null;

  window.showDeletePreviewColModal = function(header) {
    previewColToDelete = header;
    document.getElementById('delete-preview-col-name').textContent = header;
    document.getElementById('delete-preview-col-modal').style.display = 'flex';
  }

  window.confirmDeletePreviewCol = function() {
    if (!uploadedPreviewData || !previewColToDelete) return;
    // Remove column from headers
    const idx = uploadedPreviewData.headers.indexOf(previewColToDelete);
    if (idx !== -1) {
      uploadedPreviewData.headers.splice(idx, 1);
      // Remove from columnTypes
      delete uploadedPreviewData.columnTypes[previewColToDelete];
      // Remove from dateColumns
      if (uploadedPreviewData.dateColumns) {
        uploadedPreviewData.dateColumns = uploadedPreviewData.dateColumns.filter(col => col !== previewColToDelete);
      }
      // Remove from all rows
      if (uploadedPreviewData.sampleRows) {
        uploadedPreviewData.sampleRows.forEach(row => { delete row[previewColToDelete]; });
      }
      if (uploadedPreviewData.rows) {
        uploadedPreviewData.rows.forEach(row => { delete row[previewColToDelete]; });
      }
    }
    previewColToDelete = null;
    closeModal();
    showPreviewModal();
  }

  html += '</tbody></table>';
  content.innerHTML = html;

  modal.style.display = 'flex';
}

// Confirm import and create table
async function confirmImport() {
  if (!requireAdmin('Creating layouts')) return;
  if (!uploadedPreviewData) return;

  const errorMsg = document.getElementById('preview-error-message');
  errorMsg.textContent = '';

  try {
    const { headers, name, description, table_name } = uploadedPreviewData;

    // Collect user-selected column names and types and build columns array
    const columns = headers.map((header, idx) => {
      const colInput = document.getElementById(`colname-${idx}`);
      const colName = colInput ? colInput.value.trim() : header;
      const select = document.getElementById(`type-${idx}`);
      const type = select ? select.value : 'TEXT';
      return { name: colName, type };
    });

    const response = await fetch('/api/dynamic-tables/create-table', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name,
        description,
        tableName: table_name,
        columns,
        data: uploadedPreviewData.rows
      })
    });

    if (!response.ok) {
      const error = await response.json();
      throw new Error(error.error || 'Failed to create table');
    }

    closeModal();
    uploadedPreviewData = null;
    showLayouts();

  } catch (error) {
    console.error('Failed to create table:', error);
    errorMsg.textContent = error.message || 'Failed to create table';
  }
}

// View layout table data
async function viewLayoutTable(tableName, layoutName) {
  if (!requireAdmin('Viewing dynamic tables')) return;
  currentLayoutTableName = tableName;
  currentLayoutDisplayName = layoutName;
  dynamicTablePage.current = 1;

  await ensureComponentLoaded('dynamic-table');
  document.querySelectorAll('.page').forEach(p => p.style.display = 'none');
  document.getElementById('dynamic-table-page').style.display = 'block';
  document.getElementById('dynamic-table-title').textContent = layoutName;

  loadDynamicTable();
}

async function exportCurrentLayoutCsv() {
  if (!requireAdmin('Exporting layout data')) return;
  if (!currentLayoutTableName) return;

  try {
    const res = await fetch(`/api/dynamic-tables/${encodeURIComponent(currentLayoutTableName)}/export.csv`);

    if (res.status === 401) {
      showAuth();
      return;
    }

    if (!res.ok) {
      let errorText = 'Failed to export CSV.';
      try {
        const error = await res.json();
        errorText = error.error || errorText;
      } catch (_) {}
      throw new Error(errorText);
    }

    const blob = await res.blob();
    const disposition = res.headers.get('content-disposition') || '';
    const match = disposition.match(/filename=\"?([^\";]+)\"?/i);
    const fallbackBase = (currentLayoutDisplayName || currentLayoutTableName || 'layout')
      .replace(/[^a-zA-Z0-9_-]+/g, '_');
    const fileName = match ? match[1] : `${fallbackBase}.csv`;

    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = fileName;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  } catch (error) {
    console.error('Failed to export layout CSV:', error);
    emitComponentError('dynamic-table', 'Failed to export layout CSV', error, { table: currentLayoutTableName });
    alert(error.message || 'Failed to export CSV.');
  }
}

// Load dynamic table data with pagination
async function loadDynamicTable() {
  if (!currentLayoutTableName) return;

  try {
    const response = await get(`/api/dynamic-tables/${currentLayoutTableName}?page=${dynamicTablePage.current}&pageSize=${dynamicTablePage.pageSize}`);
    const data = response.data || response;
    const total = response.total || data.length;
    dynamicTablePage.total = total;

    const list = document.getElementById('dynamic-table-list');
    const noData = document.getElementById('dynamic-table-no-data');

    if (data.length === 0) {
      list.innerHTML = '';
      noData.style.display = 'block';
      return;
    }

    noData.style.display = 'none';
    list.innerHTML = '';

    // Create search input
    const searchContainer = document.createElement('div');
    searchContainer.style.marginBottom = '10px';

    const searchInput = document.createElement('input');
    searchInput.type = 'text';
    searchInput.placeholder = 'Search...';
    searchInput.style.width = '100%';
    searchInput.style.padding = '8px 12px';
    searchInput.style.fontSize = '13px';
    searchInput.style.border = '1px solid #ccc';
    searchInput.style.borderRadius = '10px';
    searchInput.style.boxSizing = 'border-box';

    searchContainer.appendChild(searchInput);
    list.appendChild(searchContainer);

    // Create container for table and pagination
    const container = document.createElement('div');

    // Create wrapper with horizontal scrolling (for table only)
    const wrapper = document.createElement('div');
    wrapper.style.borderRadius = '10px';
    wrapper.style.overflow = 'auto';
    wrapper.style.border = '1px solid #ccc';
    wrapper.style.maxWidth = '100%';

    const table = document.createElement('table');
    table.style.width = '100%';
    table.style.borderCollapse = 'collapse';
    table.style.minWidth = 'max-content';

    // Get column names from first row
    const columns = Object.keys(data[0]);

    // Create header
    const thead = document.createElement('thead');
    const headerRow = document.createElement('tr');
    columns.forEach((col, index) => {
      const th = document.createElement('th');
      const headerText = col.split('_').map(word => word.charAt(0).toUpperCase() + word.slice(1)).join(' ');
      th.textContent = headerText;
      th.style.padding = index === 0 ? '11px 4px 11px 9px' : '11px 4px';
      th.style.backgroundColor = '#f4f4f4';
      th.style.textAlign = 'center';
      th.style.whiteSpace = 'nowrap';
      headerRow.appendChild(th);
    });

    // Actions header
    const actionsTh = document.createElement('th');
    actionsTh.textContent = 'Actions';
    actionsTh.style.padding = '11px 8px 11px 14px';
    actionsTh.style.backgroundColor = '#f4f4f4';
    actionsTh.style.textAlign = 'center';
    actionsTh.style.whiteSpace = 'nowrap';
    actionsTh.style.position = 'sticky';
    actionsTh.style.right = '0';
    actionsTh.style.backgroundColor = '#f4f4f4';
    actionsTh.style.boxShadow = '-2px 0 5px rgba(0,0,0,0.1)';
    actionsTh.style.width = '56px';
    actionsTh.style.minWidth = '56px';
    actionsTh.style.maxWidth = '56px';
    headerRow.appendChild(actionsTh);

    thead.appendChild(headerRow);
    table.appendChild(thead);

    // Create body
    const tbody = document.createElement('tbody');
    data.forEach((row, rowIndex) => {
      const tr = document.createElement('tr');
      tr.style.borderBottom = '1px solid #eee';

      columns.forEach((col, colIndex) => {
        const td = document.createElement('td');
        const value = row[col];

        // Format value
        let displayValue = '';
        if (value == null) {
          displayValue = '';
        } else if (typeof value === 'number' && value > 1000000000 && value < 2000000000) {
          // Looks like epoch timestamp
          const date = new Date(value * 1000);
          displayValue = date.getFullYear() + '-' +
            String(date.getMonth() + 1).padStart(2, '0') + '-' +
            String(date.getDate()).padStart(2, '0') + ' ' +
            String(date.getHours()).padStart(2, '0') + ':' +
            String(date.getMinutes()).padStart(2, '0') + ':' +
            String(date.getSeconds()).padStart(2, '0');
        } else {
          displayValue = String(value);
        }

        td.textContent = displayValue;
        td.style.padding = colIndex === 0 ? '4px 4px 4px 9px' : '4px';
        td.style.textAlign = 'center';
        td.style.whiteSpace = 'nowrap';
        td.style.lineHeight = '1.2';

        tr.appendChild(td);
      });

      // Actions column with edit and delete buttons
      const actionsTd = document.createElement('td');
      actionsTd.style.padding = '4px 8px';
      actionsTd.style.width = '56px';
      actionsTd.style.minWidth = '56px';
      actionsTd.style.maxWidth = '56px';
      actionsTd.style.textAlign = 'center';
      actionsTd.style.whiteSpace = 'nowrap';
      actionsTd.style.position = 'sticky';
      actionsTd.style.right = '0';
      actionsTd.style.backgroundColor = rowIndex % 2 === 0 ? 'white' : '#fafafa';
      actionsTd.style.boxShadow = '-2px 0 5px rgba(0,0,0,0.1)';

      // Create container for buttons to ensure horizontal layout
      const actionsContainer = document.createElement('div');
      actionsContainer.style.display = 'inline-flex';
      actionsContainer.style.justifyContent = 'center';
      actionsContainer.style.alignItems = 'center';
      actionsContainer.style.gap = '5px';

      // Edit button
      const editBtn = document.createElement('button');
      editBtn.innerHTML = `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
        <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7" stroke="#333" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
        <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z" stroke="#333" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
      </svg>`;
      editBtn.onclick = () => openEditDynamicRowModal(row);
      editBtn.style.background = 'none';
      editBtn.style.border = 'none';
      editBtn.style.padding = '0';
      editBtn.style.cursor = 'pointer';
      const deleteBtn = document.createElement('button');
      deleteBtn.innerHTML = `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
        <path d="M3 6h18" stroke="#333" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
        <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" stroke="#333" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
        <path d="M10 11v6" stroke="#333" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
        <path d="M14 11v6" stroke="#333" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
      </svg>`;
      deleteBtn.style.background = 'none';
      deleteBtn.style.border = 'none';
      deleteBtn.style.padding = '0';

      // For runs, only enable delete for non-terminal statuses
      const inactiveStatuses = ['finished', 'error', 'aborted'];
      if (row.status && inactiveStatuses.includes(row.status)) {
        // Disable delete for inactive runs - gray out the icon
        deleteBtn.style.opacity = '0.3';
        deleteBtn.style.cursor = 'not-allowed';
        deleteBtn.onclick = null;
        deleteBtn.title = 'Cannot delete completed runs';
      } else {
        // Enable delete for active runs or non-run items
        deleteBtn.style.cursor = 'pointer';
        deleteBtn.onclick = () => openDeleteDynamicRowModal(row);
      }

      // Add all buttons to actionsTd with 10px spacing
      [editBtn, deleteBtn].forEach((b) => {
        actionsContainer.appendChild(b);
      });
      actionsTd.appendChild(actionsContainer);
      tr.appendChild(actionsTd);
      tbody.appendChild(tr);
    });
    table.appendChild(tbody);
    wrapper.appendChild(table);
    container.appendChild(wrapper);

    // Add pagination controls outside the scrollable wrapper
    createPaginationControls(container, dynamicTablePage, loadDynamicTable);

    list.appendChild(container);

    // Search functionality
    searchInput.addEventListener('input', (e) => {
      const searchTerm = e.target.value.toLowerCase();
      const rows = tbody.querySelectorAll('tr');

      rows.forEach(row => {
        const text = row.textContent.toLowerCase();
        row.style.display = text.includes(searchTerm) ? '' : 'none';
      });
    });

  } catch (error) {
    console.error('Failed to load table data:', error);
    emitComponentError('dynamic-table', 'Failed to load table data', error, { table: currentLayoutTableName });
    const list = document.getElementById('dynamic-table-list');
    if (list) {
      list.innerHTML = `<div style="padding: 20px; color: #d32f2f;">Failed to load table data: ${error.message}</div>`;
    }
  }
}

// Global variable to store the current row being edited
let currentEditingRow = null;
let isAddingNewRow = false;

// Open add dynamic row modal
function openAddDynamicRowModal() {
  if (!requireAdmin('Adding dynamic table rows')) return;
  if (!currentLayoutTableName) return;

  isAddingNewRow = true;
  const fieldsContainer = document.getElementById('edit-dynamic-row-fields');
  const errorMsg = document.getElementById('dynamic-row-error-message');
  const modalTitle = document.getElementById('dynamic-row-modal-title');

  errorMsg.textContent = '';
  fieldsContainer.innerHTML = '';
  modalTitle.textContent = 'Add Row';
  modalTitle.style.color = '#2d5016'; // Dark green
  document.getElementById('dynamic-row-ok-btn').textContent = 'Create';

  // Get columns from the first row in the table to know structure
  // For now, create empty fields - we'll fetch table structure
  fetch(`/api/dynamic-tables/${currentLayoutTableName}?page=1&pageSize=1`)
    .then(res => res.json())
    .then(result => {
      const data = result.data || result;
      if (data.length > 0) {
        const sampleRow = data[0];
        const auditFields = ['id', 'created_date', 'modified_date', 'modified_by'];
        const sortedKeys = [
          ...Object.keys(sampleRow).filter(k => !auditFields.includes(k.toLowerCase())),
          ...auditFields.filter(field => Object.keys(sampleRow).some(k => k.toLowerCase() === field))
        ];
        sortedKeys.forEach(key => {
          const label = document.createElement('label');
          const displayName = key.split('_').map(word => word.charAt(0).toUpperCase() + word.slice(1)).join(' ');

          const input = document.createElement('input');
          input.id = `edit-field-${key}`;
          input.value = '';

          // Make audit/id fields readonly and auto-filled
          if (['id', 'created_date', 'modified_date', 'modified_by'].includes(key.toLowerCase())) {
            input.readOnly = true;
            input.style.backgroundColor = '#f5f5f5';
            input.placeholder = 'Auto-generated';
          }

          label.textContent = displayName + ' ';
          label.appendChild(input);
          fieldsContainer.appendChild(label);
        });
      }
    });

  // Set up OK button click handler
  document.getElementById('dynamic-row-ok-btn').onclick = saveDynamicRow;

  const modal = document.getElementById('edit-dynamic-row-modal');
  modal.style.display = 'flex';
}

// Open edit dynamic row modal
function openEditDynamicRowModal(row) {
  if (!requireAdmin('Editing dynamic table rows')) return;
  currentEditingRow = row;
  isAddingNewRow = false;
  const fieldsContainer = document.getElementById('edit-dynamic-row-fields');
  const errorMsg = document.getElementById('dynamic-row-error-message');
  const modalTitle = document.getElementById('dynamic-row-modal-title');

  errorMsg.textContent = '';
  fieldsContainer.innerHTML = '';
  modalTitle.textContent = 'Edit Row';
  modalTitle.style.color = '#1e3a5f'; // Dark blue
  document.getElementById('dynamic-row-ok-btn').textContent = 'Save';

  const auditFields = ['id', 'created_date', 'modified_date', 'modified_by'];
  const sortedKeys = [
    ...Object.keys(row).filter(key => !auditFields.includes(key.toLowerCase())),
    ...auditFields.filter(field => Object.keys(row).some(key => key.toLowerCase() === field))
  ];
  const usersPromise = row.modified_by ? get('/api/users') : Promise.resolve(null);

  // Generate form fields for each column
  Promise.resolve(usersPromise).then(usersResponse => {
    const users = usersResponse ? (usersResponse.data || usersResponse) : [];
    const modifiedByUser = users.find(u => u.id === row.modified_by);

    sortedKeys.forEach(key => {
      const keyLower = key.toLowerCase();
      const label = document.createElement('label');
      const displayName = key.split('_').map(word => word.charAt(0).toUpperCase() + word.slice(1)).join(' ');

      const input = document.createElement('input');
      input.id = `edit-field-${key}`;
      let value = row[key] != null ? row[key] : '';

      if (keyLower === 'created_date' || keyLower === 'modified_date') {
        value = formatEpochDate(value) || '';
      }
      if (keyLower === 'modified_by' && modifiedByUser) {
        value = modifiedByUser.username;
      }
      input.value = value;

      // Make audit/id fields readonly
      if (auditFields.includes(keyLower)) {
        input.readOnly = true;
        input.style.backgroundColor = '#f5f5f5';
      }

      label.textContent = displayName + ' ';
      label.appendChild(input);
      fieldsContainer.appendChild(label);
    });
  });

  // Set up OK button click handler
  document.getElementById('dynamic-row-ok-btn').onclick = saveDynamicRow;

  const modal = document.getElementById('edit-dynamic-row-modal');
  modal.style.display = 'flex';
}

// Save dynamic row
async function saveDynamicRow() {
  if (!requireAdmin('Saving dynamic table rows')) return;
  if (!currentLayoutTableName) return;

  const errorMsg = document.getElementById('dynamic-row-error-message');
  errorMsg.textContent = '';

  try {
    // Collect values from form
    const fieldsContainer = document.getElementById('edit-dynamic-row-fields');
    const inputs = fieldsContainer.querySelectorAll('input');
    const rowData = {};

    inputs.forEach(input => {
      const key = input.id.replace('edit-field-', '');
      const keyLower = key.toLowerCase();
      // Skip ID field for add mode
      if (isAddingNewRow && keyLower === 'id') {
        return;
      }
      if (['created_date', 'modified_date', 'modified_by'].includes(keyLower)) {
        return;
      }
      rowData[key] = input.value;
    });

    if (isAddingNewRow) {
      // Send POST request to add new row
      await post(`/api/dynamic-tables/${currentLayoutTableName}/rows`, rowData);
    } else {
      // Send PUT request to update existing row
      await put(`/api/dynamic-tables/${currentLayoutTableName}`, rowData);
    }

    closeModal();
    await loadDynamicTable();
  } catch (error) {
    console.error('Failed to save row:', error);
    errorMsg.textContent = error.message || 'Failed to save row';
  }
}

// Open delete dynamic row modal
function openDeleteDynamicRowModal(row) {
  if (!requireAdmin('Deleting dynamic table rows')) return;
  currentEditingRow = row;

  // Display first two column values on a single line with pipe separator
  const columns = Object.keys(row);
  const firstValue = columns[0] ? row[columns[0]] : '';
  const secondValue = columns[1] ? row[columns[1]] : '';

  const infoElement = document.getElementById('delete-dynamic-row-info');
  infoElement.innerHTML = `<strong>${escapeHtml(String(firstValue))} | ${escapeHtml(String(secondValue))}</strong>`;

  document.getElementById('delete-dynamic-row-ok-btn').onclick = confirmDeleteDynamicRow;

  const modal = document.getElementById('delete-dynamic-row-modal');
  modal.style.display = 'flex';
}

// Confirm delete dynamic row
async function confirmDeleteDynamicRow() {
  if (!requireAdmin('Deleting dynamic table rows')) return;
  if (!currentEditingRow || !currentLayoutTableName) return;

  try {
    // Find the ID column value
    const idKey = Object.keys(currentEditingRow).find(k => k.toLowerCase() === 'id');
    const idValue = idKey ? currentEditingRow[idKey] : null;

    if (!idValue) {
      alert('Cannot delete row: No ID found');
      return;
    }

    await del(`/api/dynamic-tables/${currentLayoutTableName}/${idValue}`);

    closeModal();
    await loadDynamicTable();
  } catch (error) {
    console.error('Failed to delete row:', error);
    alert('Failed to delete row: ' + (error.message || 'Unknown error'));
  }
}

// Open delete layout modal
function openDeleteLayoutModal(id, name) {
  if (!requireAdmin('Deleting layouts')) return;
  document.getElementById('delete-layout-name').textContent = name;
  document.getElementById('delete-layout-ok-btn').onclick = () => confirmDeleteLayout(id);

  const modal = document.getElementById('delete-layout-modal');
  modal.style.display = 'flex';
}

// Confirm delete layout
async function confirmDeleteLayout(id) {
  if (!requireAdmin('Deleting layouts')) return;
  if (!id) {
    // Get id from button onclick if not passed
    const btn = document.getElementById('delete-layout-ok-btn');
    const onclickStr = btn.getAttribute('onclick');
    const match = onclickStr.match(/confirmDeleteLayout\((\d+)\)/);
    if (match) id = parseInt(match[1]);
  }

  if (!id) {
    console.error('No layout ID provided');
    return;
  }

  try {
    await del(`/api/layouts/${id}`);
    closeModal();
    showLayouts();
  } catch (error) {
    console.error('Failed to delete layout:', error);
    alert('Failed to delete layout: ' + (error.message || 'Unknown error'));
  }
}
