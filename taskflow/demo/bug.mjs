// Demo bug control for the TaskFlow sample app ONLY. It edits taskflow/public/app.js between the
// <create-task> markers. Usage: node taskflow/demo/bug.mjs inject | reset | status
// It never touches the KaneLoop dashboard or backend.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const file = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'public', 'app.js');
const START = '// <create-task>';
const END = '// </create-task>';

// The injected defect: the task is saved without its owner, so the owner-filtered list never shows it.
const BUGGY = `function createTask(title, description) {
  const task = { id: String(Date.now()) + Math.random().toString(16).slice(2, 6), title, description, completed: false };
  tasks.push(task);
  save();
  return task;
}`;

const FIXED = `function createTask(title, description) {
  const task = { id: String(Date.now()) + Math.random().toString(16).slice(2, 6), title, description, completed: false, owner: currentUser };
  tasks.push(task);
  save();
  return task;
}`;

export function readState(src = fs.readFileSync(file, 'utf8')) {
  const s = src.indexOf(START);
  const e = src.indexOf(END);
  if (s < 0 || e < 0) throw new Error('create-task markers not found in taskflow/public/app.js');
  const body = src.slice(s + START.length, e).trim();
  return { src, s, e, body, buggy: !/owner:\s*currentUser/.test(body) };
}

export function inject() {
  const st = readState();
  if (st.buggy) return { changed: false, buggy: true };
  fs.writeFileSync(file, st.src.slice(0, st.s + START.length) + '\n' + BUGGY + '\n' + st.src.slice(st.e));
  return { changed: true, buggy: true };
}

/** Test/reset helper only. In the demo the fix is made by Kiro, not by this function. */
export function reset() {
  const st = readState();
  if (!st.buggy) return { changed: false, buggy: false };
  fs.writeFileSync(file, st.src.slice(0, st.s + START.length) + '\n' + FIXED + '\n' + st.src.slice(st.e));
  return { changed: true, buggy: false };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const cmd = process.argv[2];
  if (cmd === 'inject') console.log(JSON.stringify(inject()));
  else if (cmd === 'reset') console.log(JSON.stringify(reset()));
  else console.log(JSON.stringify({ buggy: readState().buggy }));
}
