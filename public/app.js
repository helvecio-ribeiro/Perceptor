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
  document.getElementById('login-error-message').textContent = '';
}

function showLogin() {
  document.getElementById('signup-tile').style.display = 'none';
  document.getElementById('login-tile').style.display = 'block';
  document.getElementById('signup-error-message').textContent = '';
}

function togglePasswordVisibility(inputId, button) {
  const input = document.getElementById(inputId);
  if (input.type === 'password') {
    input.type = 'text';
    button.innerHTML = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24" stroke="#666" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/><line x1="1" y1="1" x2="23" y2="23" stroke="#666" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  } else {
    input.type = 'password';
    button.innerHTML = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" stroke="#666" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/><circle cx="12" cy="12" r="3" stroke="#666" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  }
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
}

function showDashboard() {
  showPage('dashboard');
  loadDashboardCharts();
  setupChartPillHandlers();
}

let usersChart = null;
let jobsChart = null;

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
      } else if (chartType === 'jobs') {
        loadJobsChart(days);
      } else if (chartType === 'runs') {
        loadRunsCount(days);
      }
    });
  });
}

async function loadDashboardCharts() {
  const usersDays = document.querySelector('.pill-btn[data-chart="users"].active')?.dataset.days || 7;
  const jobsDays = document.querySelector('.pill-btn[data-chart="jobs"].active')?.dataset.days || 7;
  const runsDays = document.querySelector('.pill-btn[data-chart="runs"].active')?.dataset.days || 7;
  
  await loadUsersChart(usersDays);
  await loadJobsChart(jobsDays);
  await loadRunsCount(runsDays);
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
  const email = document.getElementById('signup-email').value;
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
  
  const result = await post('/api/auth/signup', { username, email, password });
  if (result.success) {
    errorEl.textContent = '';
    alert('Signup successful! Please wait for approval.');
    showLogin();
  } else {
    errorEl.textContent = result.error;
  }
}

async function login() {
  const username = document.getElementById('login-username').value;
  const password = document.getElementById('login-password').value;
  const errorEl = document.getElementById('login-error-message');
  const result = await post('/api/auth/login', { username, password });
  if (result.success) {
    errorEl.textContent = '';
    document.getElementById('auth').style.display = 'none';
    document.getElementById('app').style.display = 'flex';
    
    // Check if user is admin to show/hide Settings menu
    const users = await get('/api/users');
    const currentUser = users.find(u => u.username === username);
    if (currentUser && currentUser.admin) {
      document.getElementById('settings-menu-item').style.display = 'block';
    }
    
    // Initialize sidebar state based on screen size
    initializeSidebar();
    
    showDashboard(); // Default to dashboard
  } else {
    errorEl.textContent = result.error;
  }
}

async function logout() {
  await post('/api/auth/logout');
  document.getElementById('auth').style.display = 'flex';
  document.getElementById('app').style.display = 'none';
}

async function loadJobs() {
  const jobs = await get('/api/jobs');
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
    }, visibleColumns);
  }
}

function editJob(row) {
  // Load the job data into the editor
  currentJob = {
    id: row.id,
    name: row.name || '',
    description: row.description || '',
    owner: row.owner || null,
    tasks: row.tasks || []
  };
  renderJobEditor();
  showPage('jobs-editor-page');
}

async function viewResult(jobId) {
  const result = await get(`/api/jobs/${jobId}/result`);
  alert('Result: ' + JSON.stringify(result.result));
}

let jobToDelete = null;

function deleteJob(row) {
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
    } else {
      alert('Error deleting job');
    }
  }
}

// Job Editor - full page experience
let currentJob = {
  description: "",
  owner: "",
  name: "",
  tasks: []
};

function addJob() {
  newJob();
  showPage('jobs-editor-page');
}

function closeJobEditor() {
  showJobs();
}

function newJob() {
  currentJob = {
    description: "",
    owner: "",
    name: "",
    tasks: []
  };
  renderJobEditor();
}

async function renderJobEditor() {
  document.getElementById('jobDescription').value = currentJob.description || "";
  document.getElementById('jobName').value = currentJob.name || "";
  
  // Load users and populate owner dropdown
  const users = await get('/api/users');
  const ownerSelect = document.getElementById('jobOwner');
  ownerSelect.innerHTML = '<option value="">-- Select Owner --</option>';
  users.forEach(user => {
    const option = document.createElement('option');
    option.value = user.id;
    option.textContent = user.username;
    if (currentJob.owner === user.id) option.selected = true;
    ownerSelect.appendChild(option);
  });
  
  // Set status dropdown
  document.getElementById('jobStatus').value = currentJob.status || 'enabled';
  
  renderEditorTasks();
}

function renderEditorTasks() {
  const taskListEl = document.getElementById('editorTaskList');
  const taskStatusEl = document.getElementById('editorTaskStatus');
  taskListEl.innerHTML = "";
  taskStatusEl.textContent = "";

  if (!currentJob.tasks || currentJob.tasks.length === 0) {
    taskStatusEl.textContent = "No tasks defined yet. Use 'Add Task' to create one.";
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

    // Agent
    const agentWrapper = document.createElement("div");
    const agentLabel = document.createElement("label");
    agentLabel.textContent = "Agent";
    agentWrapper.appendChild(agentLabel);

    const agentSelect = document.createElement("select");
    ["", "puppetter", "node", "python", "cmd"].forEach(optVal => {
      const opt = document.createElement("option");
      opt.value = optVal;
      opt.textContent = optVal || "-- select --";
      if (optVal === (task.agent || "")) opt.selected = true;
      agentSelect.appendChild(opt);
    });
    agentSelect.addEventListener("change", () => {
      currentJob.tasks[index].agent = agentSelect.value;
      updateParamsPlaceholder();
    });
    agentWrapper.appendChild(agentSelect);
    body.appendChild(agentWrapper);

    // Parameters
    const paramsWrapper = document.createElement("div");
    const paramsLabel = document.createElement("label");
    paramsLabel.textContent = "Parameters";
    paramsWrapper.appendChild(paramsLabel);

    const paramsTextarea = document.createElement("textarea");
    paramsTextarea.rows = 2;
    paramsTextarea.value = task.parameters || "";

    const updateParamsPlaceholder = () => {
      const agent = currentJob.tasks[index].agent;
      if (agent === "puppetter") {
        paramsTextarea.placeholder = "e.g., BotLupita1.json or BotLupita1.json|output_dir";
      } else if (agent === "python") {
        paramsTextarea.placeholder = "e.g., add(2, 2) or echo('Hello')";
      } else if (agent === "node") {
        paramsTextarea.placeholder = "e.g., test_script.js arg1 arg2";
      } else if (agent === "cmd") {
        paramsTextarea.placeholder = "e.g., ls -la or echo 'Hello'";
      } else {
        paramsTextarea.placeholder = "Task parameters";
      }
    };
    updateParamsPlaceholder();

    paramsTextarea.addEventListener("input", () => {
      currentJob.tasks[index].parameters = paramsTextarea.value;
    });

    paramsWrapper.appendChild(paramsTextarea);
    body.appendChild(paramsWrapper);

    // Output directory
    body.appendChild(createEditorInput("Output Directory (optional)", task.output_dir || "",
      (value) => currentJob.tasks[index].output_dir = value, false));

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

    const upBtn = document.createElement("button");
    upBtn.textContent = "↑";
    upBtn.disabled = (index === 0);
    upBtn.addEventListener("click", () => moveEditorTask(index, index - 1));

    const downBtn = document.createElement("button");
    downBtn.textContent = "↓";
    downBtn.disabled = (index === currentJob.tasks.length - 1);
    downBtn.addEventListener("click", () => moveEditorTask(index, index + 1));

    const removeBtn = document.createElement("button");
    removeBtn.textContent = "Remove";
    removeBtn.addEventListener("click", () => removeEditorTask(index));

    actions.appendChild(upBtn);
    actions.appendChild(downBtn);
    actions.appendChild(removeBtn);
    card.appendChild(actions);

    taskListEl.appendChild(card);
  });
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

function addTaskToEditor() {
  if (!currentJob.tasks) currentJob.tasks = [];
  currentJob.tasks.push({
    name: "New Task " + (currentJob.tasks.length + 1),
    description: "",
    agent: "",
    parameters: "",
    output_dir: "",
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
  currentJob.status = document.getElementById('jobStatus').value || 'enabled';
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

  if (!currentJob.tasks || currentJob.tasks.length === 0) {
    errors.push("Job must have at least one task");
  } else {
    currentJob.tasks.forEach((task, idx) => {
      if (!task.name || task.name.trim() === "") {
        errors.push(`Task ${idx + 1}: name is required`);
      }
      if (!task.agent || task.agent === "") {
        errors.push(`Task ${idx + 1}: agent must be selected`);
      }
      if (!task.parameters || task.parameters.trim() === "") {
        errors.push(`Task ${idx + 1}: parameters are required`);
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
    status: currentJob.status || 'enabled',
    tasks: currentJob.tasks
  };

  let result;
  if (currentJob.id) {
    // Update existing job
    result = await put(`/api/jobs/${currentJob.id}`, jobData);
    if (result.success) {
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
        output_dir: "output/lupita/example",
        max_retries: 1
      },
      {
        name: "Python Calculation",
        description: "Add two numbers using Python",
        agent: "python",
        parameters: "add(5, 3)",
        output_dir: "",
        max_retries: 2
      },
      {
        name: "Echo Message",
        description: "Echo a message using Python",
        agent: "python",
        parameters: "echo('Hello from job runner!')",
        output_dir: "",
        max_retries: 0
      },
      {
        name: "List Directory",
        description: "List current directory contents",
        agent: "cmd",
        parameters: "ls -la",
        output_dir: "",
        max_retries: 1
      }
    ]
  };
  renderJobEditor();
  document.getElementById('editorTaskStatus').textContent = "Example job loaded. You can now modify and save it.";
  document.getElementById('editorTaskStatus').style.color = "#070";
}

// Keep job fields in sync
document.addEventListener('DOMContentLoaded', () => {
  const jobDesc = document.getElementById('jobDescription');
  const jobOwner = document.getElementById('jobOwner');
  const jobName = document.getElementById('jobName');
  
  if (jobDesc) {
    jobDesc.addEventListener('input', () => {
      currentJob.description = jobDesc.value;
    });
  }
  if (jobOwner) {
    jobOwner.addEventListener('input', () => {
      currentJob.owner = jobOwner.value;
    });
  }
  if (jobName) {
    jobName.addEventListener('input', () => {
      currentJob.name = jobName.value;
    });
  }
});

function editUser(row) {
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
  document.getElementById('edit-email').value = '';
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
  const users = await get('/api/users');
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
    createDataGrid(container, users, (row) => editUser(row), (row) => deleteUser(row), visibleColumns);
  }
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
  const noDataMsg = document.getElementById('runs-no-data');
  const configs = await loadGridConfigs();
  const visibleColumns = configs.runs;
  
  if (runs.length === 0) {
    container.style.display = 'none';
    noDataMsg.style.display = 'block';
  } else {
    container.style.display = 'block';
    noDataMsg.style.display = 'none';
    createDataGrid(container, runs, (row) => viewResult(row.id), null, visibleColumns);
  }
}

async function loadEngines() {
  const engines = await get('/api/engines');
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
    createDataGrid(container, engines, (row) => editEngine(row), (row) => deleteEngine(row), visibleColumns);
  }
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
  const noDataMsg = document.getElementById('settings-no-data');
  const configs = await loadGridConfigs();
  const visibleColumns = configs.settings;
  
  if (settings.length === 0) {
    container.style.display = 'none';
    noDataMsg.style.display = 'block';
  } else {
    container.style.display = 'block';
    noDataMsg.style.display = 'none';
    createDataGrid(container, settings, (row) => editSetting(row), (row) => deleteSetting(row), visibleColumns);
  }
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
    if (['id', 'username', 'key', 'value', 'name', 'modified_date'].includes(key)) {
      th.classList.add('col-priority-1'); // Always visible
    } else if (['admin', 'approved', 'status', 'created_by'].includes(key)) {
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
      
      // For owner column, display the username instead of ID
      if (key === 'owner' && row.ownerUsername) {
        value = row.ownerUsername;
      }
      
      // For status column, render as pill
      if (key === 'status' && (value === 'enabled' || value === 'disabled')) {
        const pill = document.createElement('span');
        pill.className = `status-pill ${value}`;
        pill.textContent = value.charAt(0).toUpperCase() + value.slice(1);
        td.appendChild(pill);
        td.style.padding = index === 0 ? '8px 4px 8px 9px' : '8px 4px';
        td.style.textAlign = 'center';
        tr.appendChild(td);
        return;
      }
      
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
      if (['id', 'username', 'key', 'value', 'name', 'modified_date'].includes(key)) {
        td.classList.add('col-priority-1'); // Always visible
      } else if (['admin', 'approved', 'status', 'created_by'].includes(key)) {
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
}