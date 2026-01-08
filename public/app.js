async function post(url, data) {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data)
  });
  return res.json();
}

async function put(url, data) {
  const res = await fetch(url, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data)
  });
  return res.json();
}

async function del(url) {
  const res = await fetch(url, {
    method: 'DELETE'
  });
  return res.json();
}

async function get(url) {
  const res = await fetch(url);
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
  document.getElementById('login-tile').style.display = 'none';
  document.getElementById('signup-tile').style.display = 'block';
}

function showLogin() {
  document.getElementById('signup-tile').style.display = 'none';
  document.getElementById('login-tile').style.display = 'block';
}

function toggleSidebar() {
  const sidebar = document.querySelector('.sidebar');
  const svg = document.querySelector('.menu-toggle svg path');
  if (sidebar.classList.contains('collapsed')) {
    sidebar.classList.remove('collapsed');
    svg.setAttribute('d', 'M15 18L9 12L15 6'); // Left arrow
  } else {
    sidebar.classList.add('collapsed');
    svg.setAttribute('d', 'M9 18L15 12L9 6'); // Right arrow
  }
}

function showPage(pageId) {
  const pages = document.querySelectorAll('.page');
  pages.forEach(page => page.style.display = 'none');
  document.getElementById(pageId).style.display = 'block';
}

function showDashboard() {
  showPage('dashboard');
  loadDashboardCharts();
  setupChartPillHandlers();
}

let usersChart = null;
let tasksChart = null;

function setupChartPillHandlers() {
  const pillBtns = document.querySelectorAll('.pill-btn');
  pillBtns.forEach(btn => {
    btn.addEventListener('click', function() {
      const chartType = this.dataset.chart;
      const days = this.dataset.days;
      
      // Update active state for this chart's pills
      document.querySelectorAll(`.pill-btn[data-chart="${chartType}"]`).forEach(p => p.classList.remove('active'));
      this.classList.add('active');
      
      // Reload the specific chart or label
      if (chartType === 'users') {
        loadUsersChart(days);
      } else if (chartType === 'tasks') {
        loadTasksChart(days);
      } else if (chartType === 'runs') {
        loadRunsCount(days);
      }
    });
  });
}

async function loadDashboardCharts() {
  const usersDays = document.querySelector('.pill-btn[data-chart="users"].active')?.dataset.days || 7;
  const tasksDays = document.querySelector('.pill-btn[data-chart="tasks"].active')?.dataset.days || 7;
  const runsDays = document.querySelector('.pill-btn[data-chart="runs"].active')?.dataset.days || 7;
  
  await loadUsersChart(usersDays);
  await loadTasksChart(tasksDays);
  await loadRunsCount(runsDays);
}

async function loadUsersChart(days) {
  const usersData = await get(`/api/analytics/users?days=${days}`);
  renderUsersChart(usersData);
}

async function loadTasksChart(days) {
  const tasksData = await get(`/api/analytics/tasks?days=${days}`);
  renderTasksChart(tasksData);
}

async function loadRunsCount(days) {
  const runsData = await get(`/api/analytics/runs?days=${days}`);
  document.getElementById('total-runs-count').textContent = runsData.count;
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

function renderTasksChart(data) {
  const ctx = document.getElementById('tasks-chart').getContext('2d');
  
  if (tasksChart) {
    tasksChart.destroy();
  }
  
  tasksChart = new Chart(ctx, {
    type: 'bar',
    data: {
      labels: data.map(d => d.date),
      datasets: [{
        label: 'Tasks Added',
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
    showTasks();
  };
}

function showTasks() {
  showPage('tasks-page');
  loadTasks();
}

function showJobs() {
  showPage('jobs-page');
  loadJobs();
}

function showRuns() {
  showPage('runs-page');
  loadRuns();
}

function showUsers() {
  showPage('users-page');
  loadUsers(); // Placeholder
}

function showEngines() {
  showPage('engines-page');
  loadEngines();
}

function showSettings() {
  showPage('settings-page');
  loadSettings();
}

async function signup() {
  const username = document.getElementById('signup-username').value;
  const password = document.getElementById('signup-password').value;
  const result = await post('/api/auth/signup', { username, password });
  alert(result.success ? 'Signup successful' : result.error);
}

async function login() {
  const username = document.getElementById('login-username').value;
  const password = document.getElementById('login-password').value;
  const result = await post('/api/auth/login', { username, password });
  if (result.success) {
    document.getElementById('auth').style.display = 'none';
    document.getElementById('app').style.display = 'flex';
    
    // Check if user is admin to show/hide Settings menu
    const users = await get('/api/users');
    const currentUser = users.find(u => u.username === username);
    if (currentUser && currentUser.admin) {
      document.getElementById('settings-menu-item').style.display = 'block';
    }
    
    showDashboard(); // Default to dashboard
  } else {
    alert(result.error);
  }
}

async function logout() {
  await post('/api/auth/logout');
  document.getElementById('auth').style.display = 'block';
  document.getElementById('app').style.display = 'none';
}

async function loadTasks() {
  const tasks = await get('/api/tasks');
  const container = document.getElementById('tasks-list');
  const configs = await loadGridConfigs();
  const visibleColumns = configs.tasks;
  createDataGrid(container, tasks, (row) => editTask(row), async (row) => {
    if (confirm('Delete task ' + row.name + '?')) {
      const result = await del('/api/tasks/' + row.id);
      if (result.success) {
        loadTasks();
      } else {
        alert('Error deleting task');
      }
    }
  }, visibleColumns);
}

async function loadJobs() {
  const jobs = await get('/api/jobs');
  const container = document.getElementById('jobs-list');
  const configs = await loadGridConfigs();
  const visibleColumns = configs.jobs;
  createDataGrid(container, jobs, (row) => viewResult(row.id), async (row) => {
    if (confirm('Delete job ' + row.id + '?')) {
      const result = await del('/api/jobs/' + row.id);
      if (result.success) {
        loadJobs();
      } else {
        alert('Error deleting job');
      }
    }
  }, visibleColumns);
}

async function viewResult(jobId) {
  const result = await get(`/api/jobs/${jobId}/result`);
  alert('Result: ' + JSON.stringify(result.result));
}

function addTask() {
  const modal = document.getElementById('edit-task-modal');
  const content = modal.querySelector('.modal-content');
  content.classList.remove('modal-edit');
  content.classList.add('modal-add');
  document.querySelector('#edit-task-modal h3').textContent = 'Add Task';
  document.getElementById('edit-task-id').value = '';
  document.getElementById('edit-task-name').value = '';
  document.getElementById('edit-task-config').value = '';
  modal.style.display = 'flex';
}

function editTask(row) {
  const modal = document.getElementById('edit-task-modal');
  const content = modal.querySelector('.modal-content');
  content.classList.remove('modal-add');
  content.classList.add('modal-edit');
  document.querySelector('#edit-task-modal h3').textContent = 'Edit Task';
  document.getElementById('edit-task-id').value = row.id;
  document.getElementById('edit-task-name').value = row.name;
  document.getElementById('edit-task-config').value = JSON.stringify(row.config, null, 2);
  modal.style.display = 'flex';
}

async function saveTask() {
  const id = document.getElementById('edit-task-id').value;
  const name = document.getElementById('edit-task-name').value;
  let config;
  try {
    config = JSON.parse(document.getElementById('edit-task-config').value);
  } catch (e) {
    document.getElementById('task-error-message').textContent = 'Invalid JSON config';
    return;
  }

  let result;
  if (id) {
    // Edit
    result = await put('/api/tasks/' + id, { name, config });
  } else {
    // Add
    result = await post('/api/tasks', { name, config });
  }

  if (result.success || result.id) {
    document.getElementById('task-error-message').textContent = '';
    closeModal();
    loadTasks();
  } else {
    document.getElementById('task-error-message').textContent = result.error || 'Error saving task';
  }
}

async function addJob() {
  const modal = document.getElementById('edit-job-modal');
  const content = modal.querySelector('.modal-content');
  content.classList.add('modal-add');
  const tasks = await get('/api/tasks');
  const select = document.getElementById('edit-job-task');
  select.innerHTML = '';
  tasks.forEach(task => {
    const option = document.createElement('option');
    option.value = task.id;
    option.textContent = task.name;
    select.appendChild(option);
  });
  modal.style.display = 'flex';
}

async function saveJob() {
  const task_id = document.getElementById('edit-job-task').value;
  const result = await post('/api/jobs', { task_id });
  if (result.id) {
    document.getElementById('job-error-message').textContent = '';
    closeModal();
    loadJobs();
  } else {
    document.getElementById('job-error-message').textContent = result.error || 'Error creating job';
  }
}

function editUser(row) {
  const modal = document.getElementById('edit-user-modal');
  const content = modal.querySelector('.modal-content');
  content.classList.remove('modal-add');
  content.classList.add('modal-edit');
  document.querySelector('#edit-user-modal h3').textContent = 'Edit User';
  document.getElementById('edit-id').value = row.id;
  document.getElementById('edit-username').value = row.username;
  document.getElementById('edit-username').readOnly = true;
  document.getElementById('password-label').style.display = 'none';
  document.getElementById('edit-name').value = row.name || '';
  document.getElementById('edit-picture').value = row.picture || '';
  document.getElementById('edit-admin').checked = !!row.admin;
  document.getElementById('edit-approved').checked = !!row.approved;
  document.getElementById('error-message').textContent = '';
  modal.style.display = 'flex';
}

function addUser() {
  const modal = document.getElementById('edit-user-modal');
  const content = modal.querySelector('.modal-content');
  content.classList.remove('modal-edit');
  content.classList.add('modal-add');
  document.querySelector('#edit-user-modal h3').textContent = 'Add User';
  document.getElementById('edit-id').value = '';
  document.getElementById('edit-username').value = '';
  document.getElementById('edit-username').readOnly = false;
  document.getElementById('password-label').style.display = 'block';
  document.getElementById('edit-name').value = '';
  document.getElementById('edit-picture').value = '';
  document.getElementById('edit-admin').checked = false;
  document.getElementById('edit-approved').checked = false;
  document.getElementById('error-message').textContent = '';
  modal.style.display = 'flex';
}

function closeModal() {
  const modals = document.querySelectorAll('.modal');
  modals.forEach(modal => modal.style.display = 'none');
}

async function saveUser() {
  const id = document.getElementById('edit-id').value;
  const username = document.getElementById('edit-username').value;
  const password = document.getElementById('edit-password').value;
  const name = document.getElementById('edit-name').value;
  const picture = document.getElementById('edit-picture').value;
  const admin = document.getElementById('edit-admin').checked ? 1 : 0;
  const approved = document.getElementById('edit-approved').checked ? 1 : 0;

  let result;
  if (id) {
    // Edit
    result = await put('/api/users/' + id, { name, picture, admin, approved });
  } else {
    // Add
    result = await post('/api/users', { username, password, name, picture, admin, approved });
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
  const users = await get('/api/users');
  const container = document.getElementById('users-list');
  const configs = await loadGridConfigs();
  const visibleColumns = configs.users;
  createDataGrid(container, users, (row) => editUser(row), (row) => deleteUser(row), visibleColumns);
}

let userToDelete = null;

function deleteUser(row) {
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
    } else {
      alert('Error deleting user');
    }
  }
}

async function loadRuns() {
  const runs = await get('/api/runs');
  const container = document.getElementById('runs-list');
  const configs = await loadGridConfigs();
  const visibleColumns = configs.runs;
  createDataGrid(container, runs, (row) => viewResult(row.id), null, visibleColumns);
}

async function loadEngines() {
  const engines = await get('/api/engines');
  const container = document.getElementById('engines-list');
  const configs = await loadGridConfigs();
  const visibleColumns = configs.engines;
  createDataGrid(container, engines, (row) => editEngine(row), (row) => deleteEngine(row), visibleColumns);
}

function addEngine() {
  const modal = document.getElementById('edit-engine-modal');
  const content = modal.querySelector('.modal-content');
  content.classList.remove('modal-edit');
  content.classList.add('modal-add');
  document.querySelector('#edit-engine-modal h3').textContent = 'Add Engine';
  document.getElementById('edit-engine-id').value = '';
  document.getElementById('edit-engine-name').value = '';
  document.getElementById('edit-engine-description').value = '';
  document.getElementById('engine-audit-fields').style.display = 'none';
  modal.style.display = 'flex';
}

async function editEngine(row) {
  const modal = document.getElementById('edit-engine-modal');
  const content = modal.querySelector('.modal-content');
  content.classList.remove('modal-add');
  content.classList.add('modal-edit');
  document.querySelector('#edit-engine-modal h3').textContent = 'Edit Engine';
  document.getElementById('edit-engine-id').value = row.id;
  document.getElementById('edit-engine-name').value = row.name;
  document.getElementById('edit-engine-description').value = row.description || '';
  
  // Show and populate audit fields
  document.getElementById('engine-audit-fields').style.display = 'block';
  document.getElementById('edit-engine-created-date').value = formatEpochDate(row.created_date);
  document.getElementById('edit-engine-modified-date').value = formatEpochDate(row.modified_date);
  
  // Resolve modified_by user ID to username
  if (row.modified_by) {
    const users = await get('/api/users');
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

  let result;
  if (id) {
    result = await put('/api/engines/' + id, { name, description });
  } else {
    result = await post('/api/engines', { name, description });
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
    } else {
      alert('Error deleting engine');
    }
  }
}

async function loadSettings() {
  const settings = await get('/api/settings');
  const container = document.getElementById('settings-list');
  const configs = await loadGridConfigs();
  const visibleColumns = configs.settings;
  createDataGrid(container, settings, (row) => editSetting(row), (row) => deleteSetting(row), visibleColumns);
}

function addSetting() {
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
    const users = await get('/api/users');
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
    } else {
      alert('Error deleting setting');
    }
  }
}

function createDataGrid(container, data, onEdit, onDelete, visibleColumns) {
  container.innerHTML = '';
  if (data.length === 0) return;

  const wrapper = document.createElement('div');
  wrapper.style.borderRadius = '20px';
  wrapper.style.overflow = 'hidden';
  wrapper.style.border = '1px solid #ccc';

  const table = document.createElement('table');
  table.style.width = '100%';
  table.style.borderCollapse = 'collapse';

  // Header
  const thead = document.createElement('thead');
  const headerRow = document.createElement('tr');
  const allKeys = Object.keys(data[0]);
  const keys = visibleColumns ? allKeys.filter(k => visibleColumns.includes(k)) : allKeys;
  keys.forEach((key, index) => {
    const th = document.createElement('th');
    // Format header: remove underscores and capitalize all words
    const headerText = key.split('_').map(word => word.charAt(0).toUpperCase() + word.slice(1)).join(' ');
    th.textContent = headerText;
    th.style.padding = index === 0 ? '11px 4px 11px 9px' : '11px 4px';
    th.style.backgroundColor = '#f4f4f4';
    th.style.textAlign = 'center';
    
    // Add priority classes for responsive collapse
    if (['id', 'username', 'key', 'value'].includes(key)) {
      th.classList.add('col-priority-1'); // Always visible
    } else if (['admin', 'approved', 'status', 'name', 'task_name'].includes(key)) {
      th.classList.add('col-priority-2'); // Hide on medium screens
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
  actionsTh.style.width = '60px';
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
      if (typeof value === 'boolean' || (['admin', 'approved'].includes(key.toLowerCase()) && typeof value === 'number')) {
        value = value ? 'Yes' : 'No';
      } else if (typeof value === 'number' && ['created_date', 'modified_date'].includes(key.toLowerCase())) {
        // Format epoch timestamp as yyyy-mm-dd hh:mm:ss
        const date = new Date(value * 1000);
        const yyyy = date.getFullYear();
        const mm = String(date.getMonth() + 1).padStart(2, '0');
        const dd = String(date.getDate()).padStart(2, '0');
        const hh = String(date.getHours()).padStart(2, '0');
        const min = String(date.getMinutes()).padStart(2, '0');
        const ss = String(date.getSeconds()).padStart(2, '0');
        value = `${yyyy}-${mm}-${dd} ${hh}:${min}:${ss}`;
      }
      td.textContent = value;
      td.style.padding = index === 0 ? '4px 4px 4px 9px' : '4px';
      td.style.lineHeight = '1.2';
      td.style.textAlign = 'left';
      
      // Add priority classes for responsive collapse
      if (['id', 'username', 'key', 'value'].includes(key)) {
        td.classList.add('col-priority-1'); // Always visible
      } else if (['admin', 'approved', 'status', 'name', 'task_name'].includes(key)) {
        td.classList.add('col-priority-2'); // Hide on medium screens
      } else {
        td.classList.add('col-priority-3'); // Hide first
      }
      
      tr.appendChild(td);
    });
    // Actions
    const actionsTd = document.createElement('td');
    actionsTd.style.padding = '4px 8px 4px 14px';
    actionsTd.style.display = 'flex';
    actionsTd.style.alignItems = 'center';
    actionsTd.style.justifyContent = 'center';
    actionsTd.style.width = '70px';
    actionsTd.style.height = '24px';
    const editBtn = document.createElement('button');
    editBtn.innerHTML = `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7" stroke="#333" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/><path d="m18.5 2.5 3 3L12 15l-4 1 1-4 9.5-9.5z" stroke="#333" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
    editBtn.onclick = () => onEdit(row);
    editBtn.style.background = 'none';
    editBtn.style.border = 'none';
    editBtn.style.cursor = 'pointer';
    const deleteBtn = document.createElement('button');
    deleteBtn.innerHTML = `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M3 6h18" stroke="#333" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" stroke="#333" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/><path d="M10 11v6" stroke="#333" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/><path d="M14 11v6" stroke="#333" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
    deleteBtn.onclick = () => onDelete(row);
    deleteBtn.style.background = 'none';
    deleteBtn.style.border = 'none';
    deleteBtn.style.cursor = 'pointer';
    actionsTd.appendChild(editBtn);
    actionsTd.appendChild(deleteBtn);
    tr.appendChild(actionsTd);
    tbody.appendChild(tr);
  });
  table.appendChild(tbody);
  wrapper.appendChild(table);
  container.appendChild(wrapper);
}