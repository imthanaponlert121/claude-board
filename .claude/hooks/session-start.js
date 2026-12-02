#!/usr/bin/env node
// session-start: reports git status and points to the relevant docs.
const { execSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const root = process.env.CLAUDE_PROJECT_DIR || process.cwd();
process.chdir(root);

const run = (cmd) => {
  try { return execSync(cmd, { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim(); } catch (e) { return ''; }
};

const out = [];
const branch = run('git branch --show-current');
if (branch) {
  out.push('branch: ' + branch);
  const last = run('git log -1 "--pretty=%h %s"');
  if (last) out.push('last commit: ' + last);
}

const changed = branch ? run('git diff --name-only HEAD~1') : '';
const rules = [
  [/test|spec/i, 'guides/TESTING.md'],
  [/dockerfile|k8s|deploy/i, 'guides/DEPLOYMENT.md'],
  [/api|routes/i, 'guides/API.md'],
  [/prisma|migrations|schema/i, 'guides/DATABASE.md'],
];
const suggested = new Set();
for (const [re, doc] of rules) {
  if (re.test(changed) && fs.existsSync(path.join('docs', doc))) suggested.add(doc);
}
suggested.forEach((d) => out.push('suggested doc: docs/' + d));
if (/prisma|migrations/i.test(changed)) out.push('warning: database changes detected, review migrations before deploying');

if (fs.existsSync('.env.production')) out.push('environment: production config present. Changes need PR review');
else if (fs.existsSync('.env.staging')) out.push('environment: staging config present. Test migrations on staging first, back up before deletes');
else out.push('environment: development');

if (fs.existsSync('docs/plan/roadmap.md')) out.push('status and next step: docs/plan/roadmap.md (read only if needed)');

console.log(out.join('\n'));
