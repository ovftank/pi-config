#!/usr/bin/env node
'use strict';
// tabrun: run a command line in a Herdr tab that stays open after it ends.
// Exits with the command's code, or 124 when it is still running after the timeout.

const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

// Where herdr-core installs hc on Windows; run from there, not from whatever PATH finds first.
const HC = path.join(process.env.LOCALAPPDATA ?? '', 'Programs', 'herdr-core', 'hc.exe');

const USAGE = 'usage: tabrun.js [-t secs] [-b] [-C dir] <name> <command...>';
const TAIL_LINES = 40;

function die(message, code = 2) {
  console.error(`[tabrun] ${message}`);
  process.exit(code);
}

function hc(...args) {
  return spawnSync(HC, args, { encoding: 'utf8' });
}

function get(terminal) {
  const result = hc('get', terminal, '--json');
  if (result.status !== 0) return null;
  try {
    return JSON.parse(result.stdout);
  } catch {
    return null;
  }
}

function screen(terminal) {
  return hc('read', terminal, '--lines', '200')
    .stdout.split(/\r?\n/)
    .map((line) => line.trimEnd())
    .filter((line) => line && !line.startsWith('[hc] '));
}

const argv = process.argv.slice(2);
let timeout = 60;
let background = false;
let cwd = process.cwd();
while (argv[0]?.startsWith('-')) {
  const flag = argv.shift();
  if (flag === '-b') background = true;
  else if (flag === '-t') timeout = Number(argv.shift());
  else if (flag === '-C') cwd = path.resolve(argv.shift() ?? '');
  else die(USAGE);
}
const name = argv.shift();
const line = argv.join(' ');
if (!name || !line || !Number.isFinite(timeout) || timeout <= 0) die(USAGE);
if (!fs.existsSync(HC)) die(`hc is not installed at ${HC}`);
if (!/^[a-z0-9_-]{1,32}$/.test(name)) die(`name "${name}": use 1-32 of a-z 0-9 - _`);

// A finished run keeps its tab; running the same name again replaces it.
const previous = get(name);
if (previous?.state === 'live') {
  if (!previous.labels?.tabrun) die(`"${name}" is another live terminal (${previous.address}); pick another name`);
  if (previous.status?.state === 'working') {
    die(`${name} is still running (${previous.address}). Not starting another copy. hc wait ${name}, or hc kill ${name}`, 3);
  }
  hc('kill', name);
  hc('wait', name, '--timeout', '10');
}
if (previous?.labels?.tabrun) hc('rm', name);

const self = process.env.HC_TERMINAL_ID;
const space = self ? get(self)?.labels?.['herdr.space'] : undefined;
const deadline = background ? 0 : Date.now() + timeout * 1000;
const run = hc(
  'run', '--bg', '--no-notify',
  '--name', name,
  '--cwd', cwd,
  '--label', 'tabrun=1',
  ...(space ? ['--label', `herdr.space=${space}`] : []),
  '--',
  'pwsh', '-NoLogo', '-NoProfile', '-NoExit', '-File', path.join(__dirname, 'tabrun.ps1'),
  name, Buffer.from(line, 'utf8').toString('base64'), String(deadline),
);
if (run.status !== 0) die(run.stderr.trim() || 'hc run failed', run.status ?? 1);

if (background) {
  console.log(`[tabrun] ${name} started in its tab. Wait for a line it prints: hc wait ${name} --output <text>`);
  process.exit(0);
}

// A message typed to this agent ends `hc wait` early, so wait again until the deadline.
let ended = false;
while (!ended && Date.now() < deadline) {
  const wait = hc('wait', name, '--timeout', String(Math.ceil((deadline - Date.now()) / 1000)), '--json');
  if (wait.status !== 0) break;
  ended = JSON.parse(wait.stdout).ended;
}
if (!ended && get(name)?.status?.state === 'working') {
  console.log(screen(name).slice(-5).join('\n'));
  console.log(
    `[tabrun] ${name} is still running after ${timeout}s, in its tab. Do not start it again. ` +
      `A note arrives when it ends; if you cannot go on without it: hc wait ${name}`,
  );
  process.exit(124);
}

const lines = screen(name);
const end = lines.findLastIndex((text) => /^\[tabrun\] exit -?\d+$/.test(text));
if (end === -1) {
  // The tab's shell itself ended: the tab was closed, or the terminal was killed.
  const terminal = get(name);
  console.log(lines.slice(-TAIL_LINES).join('\n'));
  if (terminal?.state !== 'finished') die(`${name} ended without a result`, 1);
  console.log(`[tabrun] ${name} exit ${terminal.exit_code} (its tab closed)`);
  process.exit(terminal.exit_code ?? 1);
}
const code = Number(lines[end].split(' ').pop());
console.log(lines.slice(Math.max(0, end - TAIL_LINES), end).join('\n'));
console.log(`[tabrun] ${name} exit ${code}`);
process.exit(code >= 0 && code <= 255 ? code : 1);
