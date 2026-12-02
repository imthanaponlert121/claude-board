#!/usr/bin/env node
// token-guard: tracks context size and enforces a hard limit.
// Hook mode (UserPromptSubmit, PreToolUse): logs and blocks at the limit.
// Statusline mode (stdin has context_window, no hook_event_name): prints usage.
// Every prompt is logged to .claude/token-log.jsonl, including prompts where
// no token count could be read, so a wrong or missing reading can be diagnosed.
const fs = require('fs');
const path = require('path');

const LIMIT = parseInt(process.env.CLAUDE_TOKEN_LIMIT || '400000', 10);
const WARN_1 = Math.round((LIMIT * 2) / 3);
const WARN_2 = Math.round((LIMIT * 13) / 15);

const k = (n) => Math.round(n / 1000) + 'k';

// Returns { tokens, usage, lines, linesAfter, reason }. tokens is null when unreadable.
function readTranscript(file) {
  if (!file) return { tokens: null, reason: 'no transcript_path in hook input' };
  if (!fs.existsSync(file)) return { tokens: null, reason: 'transcript file not found' };
  const lines = fs.readFileSync(file, 'utf8').split('\n').filter((l) => l.trim());
  for (let i = lines.length - 1; i >= 0; i--) {
    let o;
    try { o = JSON.parse(lines[i]); } catch (e) { continue; }
    if (o.isSidechain) continue;
    const u = o.message && o.message.usage;
    if (u) {
      // Output tokens are included: they become input on the next request.
      const tokens = (u.input_tokens || 0) + (u.cache_creation_input_tokens || 0) +
        (u.cache_read_input_tokens || 0) + (u.output_tokens || 0);
      return {
        tokens,
        usage: {
          input: u.input_tokens || 0,
          cache_creation: u.cache_creation_input_tokens || 0,
          cache_read: u.cache_read_input_tokens || 0,
          output: u.output_tokens || 0,
        },
        lines: lines.length,
        linesAfter: lines.length - 1 - i,
      };
    }
  }
  return { tokens: null, lines: lines.length, reason: 'no usage entry in transcript' };
}

function writeLog(input, entry) {
  try {
    const dir = path.join(process.env.CLAUDE_PROJECT_DIR || input.cwd || process.cwd(), '.claude');
    fs.mkdirSync(dir, { recursive: true });
    fs.appendFileSync(
      path.join(dir, 'token-log.jsonl'),
      JSON.stringify(Object.assign({ ts: new Date().toISOString(), session_id: input.session_id, limit: LIMIT }, entry)) + '\n'
    );
  } catch (e) { /* logging must never break the session */ }
}

let raw = '';
process.stdin.on('data', (d) => (raw += d));
process.stdin.on('end', () => {
  let input;
  try { input = JSON.parse(raw || '{}'); } catch (e) { process.exit(0); }

  if (input.context_window && !input.hook_event_name) {
    const cu = input.context_window.current_usage;
    const used = cu
      ? (cu.input_tokens || 0) + (cu.cache_creation_input_tokens || 0) + (cu.cache_read_input_tokens || 0)
      : 0;
    console.log('ctx ' + k(used) + '/' + k(LIMIT) + ' (' + Math.round((used / LIMIT) * 100) + '%)');
    process.exit(0);
  }

  const event = input.hook_event_name;
  const r = readTranscript(input.transcript_path);
  const tokens = r.tokens;

  if (event === 'UserPromptSubmit') {
    const prompt = (input.prompt || '').trim();
    const isEscape = /^\/(compact|clear)(\s|$)/.test(prompt);
    const blocked = tokens !== null && tokens >= LIMIT && !isEscape;
    writeLog(input, { event, tokens, usage: r.usage, lines: r.lines, lines_after_usage: r.linesAfter, reason: r.reason, blocked });
    if (tokens === null) process.exit(0);
    if (blocked) {
      console.error('Token limit reached: context is ' + k(tokens) + ' of ' + k(LIMIT) + '. Run /compact or /clear to continue.');
      process.exit(2);
    }
    if (tokens >= WARN_1) {
      const level = tokens >= WARN_2 ? 'High' : 'Notice';
      console.log(JSON.stringify({
        systemMessage: level + ': context is ' + k(tokens) + ' of ' + k(LIMIT) + '. Consider /compact soon.',
      }));
    }
  } else if (event === 'PreToolUse' && tokens !== null && tokens >= LIMIT) {
    writeLog(input, { event, tokens, usage: r.usage, lines: r.lines, lines_after_usage: r.linesAfter, blocked: true });
    console.error('Token limit reached: context is ' + k(tokens) + ' of ' + k(LIMIT) + '. Stop and ask the user to run /compact or /clear.');
    process.exit(2);
  }
  process.exit(0);
});
