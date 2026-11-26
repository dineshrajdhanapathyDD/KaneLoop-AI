// TaskFlow sample app. State lives in localStorage. Demo login: demo / demo1234
const USERS = { demo: 'demo1234' };
const KEY_TASKS = 'taskflow.tasks';
const KEY_SESSION = 'taskflow.session';
const $ = (id) => document.getElementById(id);

let currentUser = localStorage.getItem(KEY_SESSION);
let tasks = JSON.parse(localStorage.getItem(KEY_TASKS) || '[]');

const save = () => localStorage.setItem(KEY_TASKS, JSON.stringify(tasks));

let toastTimer;
function toast(message, kind) {
  const el = $('toast');
  el.textContent = message;
  el.className = kind;
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.hidden = true; }, 4000);
}

// <create-task>
function createTask(title, description) {
  const task = { id: String(Date.now()) + Math.random().toString(16).slice(2, 6), title, description, completed: false, owner: currentUser };
  tasks.push(task);
  save();
  return task;
}
// </create-task>

function visibleTasks() {
  const q = $('search').value.trim().toLowerCase();
  const f = $('filter').value;
  return tasks
    .filter((t) => t.owner === currentUser)
    .filter((t) => (t.title + ' ' + (t.description || '')).toLowerCase().includes(q))
    .filter((t) => f === 'all' || (f === 'active' ? !t.completed : t.completed));
}

function render() {
  const list = $('task-list');
  list.innerHTML = '';
  const items = visibleTasks();
  for (const t of items) {
    const li = document.createElement('li');
    li.className = t.completed ? 'done' : '';
    li.dataset.taskId = t.id;
    const box = document.createElement('input');
    box.type = 'checkbox';
    box.checked = t.completed;
    box.setAttribute('aria-label', `Complete ${t.title}`);
    box.addEventListener('change', () => {
      t.completed = box.checked;
      save();
      render();
      toast(t.completed ? `Task "${t.title}" marked as completed` : `Task "${t.title}" marked as active`, 'success');
    });
    const body = document.createElement('div');
    body.className = 'task-body';
    const title = document.createElement('span');
    title.className = 'task-title';
    title.textContent = t.title;
    body.append(title);
    if (t.description) {
      const d = document.createElement('small');
      d.textContent = t.description;
      body.append(d);
    }
    const status = document.createElement('span');
    status.className = 'status ' + (t.completed ? 'completed' : 'active');
    status.textContent = t.completed ? 'Completed' : 'Active';
    li.append(box, body, status);
    list.append(li);
  }
  $('empty-state').hidden = items.length > 0;
  const mine = tasks.filter((t) => t.owner === currentUser);
  $('task-count').textContent = `${mine.filter((t) => !t.completed).length} active, ${mine.filter((t) => t.completed).length} completed`;
}

function showView() {
  const loggedIn = Boolean(currentUser);
  $('login-view').hidden = loggedIn;
  $('dashboard-view').hidden = !loggedIn;
  if (loggedIn) {
    $('welcome').textContent = `Signed in as ${currentUser}`;
    render();
  }
}

$('login-form').addEventListener('submit', (e) => {
  e.preventDefault();
  const u = $('username').value.trim();
  const p = $('password').value;
  const err = $('login-error');
  if (!u || !p) {
    err.textContent = 'Username and password are required';
    err.hidden = false;
    return;
  }
  if (USERS[u] && USERS[u] === p) {
    currentUser = u;
    localStorage.setItem(KEY_SESSION, u);
    err.hidden = true;
    showView();
    toast(`Welcome, ${u}`, 'success');
  } else {
    err.textContent = 'Invalid username or password';
    err.hidden = false;
  }
});

$('logout-button').addEventListener('click', () => {
  currentUser = null;
  localStorage.removeItem(KEY_SESSION);
  showView();
});

$('task-form').addEventListener('submit', (e) => {
  e.preventDefault();
  const title = $('task-title').value.trim();
  const description = $('task-description').value.trim();
  const err = $('title-error');
  if (!title) {
    err.textContent = 'Task title is required';
    err.hidden = false;
    toast('Could not create task: title is required', 'error');
    return;
  }
  if (title.length > 80) {
    err.textContent = 'Task title must be 80 characters or fewer';
    err.hidden = false;
    return;
  }
  err.hidden = true;
  createTask(title, description);
  $('task-title').value = '';
  $('task-description').value = '';
  render();
  toast(`Task "${title}" created`, 'success');
});

$('search').addEventListener('input', render);
$('filter').addEventListener('change', render);
showView();
