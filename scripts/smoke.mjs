import { spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const meta = JSON.parse(fs.readFileSync(path.join(root, '.dcc/greenfield.json'), 'utf8'));
const projectName = process.env.PRODUCT_NAME || meta.projectName;

function freePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      const port = typeof address === 'object' && address ? address.port : 0;
      server.close(() => resolve(port));
    });
  });
}

function fail(message) {
  console.error(message);
  throw new Error(message);
}

async function waitForHealth(port) {
  const deadline = Date.now() + 8000;
  let last = 'not up';
  while (Date.now() < deadline) {
    try {
      const res = await fetch('http://127.0.0.1:' + port + '/api/health');
      if (res.ok) return res;
      const text = await res.text();
      throw new Error('GET /api/health returned HTTP ' + res.status + ' ' + text.slice(0, 200));
    } catch (err) {
      last = err instanceof Error ? err.message : String(err);
      if (last.startsWith('GET /api/health')) throw new Error(last);
    }
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error('Server did not become healthy: ' + last);
}

async function readJson(res) {
  const text = await res.text();
  try {
    return { status: res.status, body: text ? JSON.parse(text) : null, raw: text };
  } catch {
    return { status: res.status, body: null, raw: text };
  }
}

const port = await freePort();
const child = spawn(process.execPath, ['server/src/server.mjs'], {
  cwd: root,
  env: { ...process.env, PORT: String(port), PRODUCT_NAME: projectName },
  stdio: ['ignore', 'pipe', 'pipe'],
});
let serverLog = '';
child.stdout.on('data', (chunk) => { serverLog += chunk.toString(); });
child.stderr.on('data', (chunk) => { serverLog += chunk.toString(); });

try {
  const healthRes = await waitForHealth(port);
  const health = await healthRes.json();
  if (health.ok !== true || health.name !== projectName) {
    fail('GET /api/health must return {"ok":true,"name":"' + projectName + '"} but returned ' + JSON.stringify(health));
  } else {
    console.log('health ok');
  }

  const home = await fetch('http://127.0.0.1:' + port + '/');
  const html = await home.text();
  if (!home.headers.get('content-type')?.includes('text/html') || !html.includes(projectName)) {
    fail('GET / must be HTML containing ' + projectName);
  } else {
    console.log('home ok');
  }

  const base = 'http://127.0.0.1:' + port;
  async function call(method, pathname, body, token) {
    const res = await fetch(base + pathname, {
      method,
      headers: {
        'content-type': 'application/json',
        ...(token ? { 'x-player-token': token } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return readJson(res);
  }

  const phrase = 'BARN';
  const created = await call('POST', '/api/admin/trails', {
    phrase,
    letterQuota: 3,
    missLimit: 6,
    pins: [
      { letter: 'B', lat: 40, lng: -74, radiusM: 80 },
      { letter: 'A', lat: 40.002, lng: -74, radiusM: 80 },
    ],
    weekdays: [2],
    dailyQueue: ['R'],
  });
  const createdRaw = created.raw || '';
  if (created.status !== 201 || !created.body?.trailId || !created.body?.inviteToken) {
    fail('POST /api/admin/trails must return 201 { trailId, inviteToken } but returned ' + created.status + ' ' + createdRaw);
  }
  if (createdRaw.toUpperCase().includes(phrase)) {
    fail('Creating a trail leaked the phrase in the response.');
  } else {
    console.log('trail created without leaking the phrase');
  }

  const joined = await call('POST', '/api/play/join', { inviteToken: created.body.inviteToken, nickname: 'Kid' });
  const token = joined.body?.playerToken;
  if (joined.status !== 201 || !token) {
    fail('POST /api/play/join must return 201 { playerToken } but returned ' + joined.raw);
  }

  const locked = await call('GET', '/api/play/board', undefined, token);
  if (locked.status !== 200 || locked.body?.unlocked !== false || (locked.raw || '').toUpperCase().includes(phrase)) {
    fail('Board must stay locked and hide the phrase before the quota. Got ' + locked.raw);
  } else {
    console.log('board locked');
  }

  const far = await call('POST', '/api/play/claim', { lat: 0, lng: 0 }, token);
  if (far.status !== 422 || far.body?.claimed !== false) {
    fail('A claim far from every pin must return 422 { claimed: false }. Got ' + far.status + ' ' + far.raw);
  }

  const nearB = await call('POST', '/api/play/claim', { lat: 40, lng: -74 }, token);
  if (nearB.status !== 200 || nearB.body?.claimed !== true || nearB.body?.letter !== 'B') {
    fail('Claiming the first pin must return 200 { claimed: true, letter: "B" }. Got ' + nearB.raw);
  }
  const nearA = await call('POST', '/api/play/claim', { lat: 40.002, lng: -74 }, token);
  if (nearA.status !== 200 || nearA.body?.claimed !== true || nearA.body?.letter !== 'A') {
    fail('Claiming the second pin must return 200 { claimed: true, letter: "A" }. Got ' + nearA.raw);
  }

  const badDay = await call('POST', '/api/play/daily', { weekday: 0 }, token);
  if (badDay.status !== 422) {
    fail('A daily letter on a closed weekday must return 422. Got ' + badDay.status + ' ' + badDay.raw);
  }
  const daily = await call('POST', '/api/play/daily', { weekday: 2 }, token);
  if (daily.status !== 200 || daily.body?.letter !== 'R') {
    fail('Tuesday daily letter must return 200 { letter: "R" }. Got ' + daily.raw);
  }

  const open = await call('GET', '/api/play/board', undefined, token);
  if (open.status !== 200 || open.body?.unlocked !== true) {
    fail('Three pickups (two pins and one daily) must unlock the board. Got ' + open.raw);
  }
  const earlyGuess = open.body?.solved === true;
  if (earlyGuess) fail('The board must not be solved before the missing letter is guessed.');

  const wrong = await call('POST', '/api/play/guess', { letter: 'Z' }, token);
  if (wrong.status !== 200 || !(Number(wrong.body?.misses) >= 1)) {
    fail('A wrong guess must return 200 and increment misses. Got ' + wrong.raw);
  }
  const solved = await call('POST', '/api/play/guess', { letter: 'N' }, token);
  const board = await call('GET', '/api/play/board', undefined, token);
  if (solved.body?.solved !== true && board.body?.solved !== true) {
    fail('Guessing the last letter N must solve BARN. Got guess ' + solved.raw + ' board ' + board.raw);
  } else {
    console.log('solved');
  }

} catch (err) {
  fail(err instanceof Error ? err.stack || err.message : String(err));
  if (serverLog.trim()) console.error(serverLog.slice(-2000));
} finally {
  if (!child.killed) child.kill('SIGTERM');
}
if (process.exitCode) process.exit(process.exitCode);
