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

let failed = false;

function fail(message) {
  console.error(message);
  failed = true;
  const error = new Error(message);
  error.smoke = true;
  throw error;
}

function containsSecret(raw, secret) {
  return String(raw || '').toLowerCase().includes(String(secret).toLowerCase());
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
  env: { ...process.env, PORT: String(port), PRODUCT_NAME: projectName, GEOPUZZLE_CLOCK: 'smoke' },
  stdio: ['ignore', 'pipe', 'pipe'],
});
let serverLog = '';
child.stdout.on('data', (chunk) => { serverLog += chunk.toString(); });
child.stderr.on('data', (chunk) => { serverLog += chunk.toString(); });
child.on('error', (err) => { serverLog += err.message + '\n'; });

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
  if (!html.includes('id="host"') || !html.includes('id="player"')) {
    fail('The home page needs a host section (id="host") and a player section (id="player").');
  } else {
    console.log('host and player screens');
  }

  const base = 'http://127.0.0.1:' + port;
  let playNow = '';
  async function call(method, pathname, body, token, hostToken) {
    const res = await fetch(base + pathname, {
      method,
      headers: {
        'content-type': 'application/json',
        ...(token ? { 'x-player-token': token } : {}),
        ...(hostToken ? { 'x-host-token': hostToken } : {}),
        ...(playNow ? { 'x-play-now': playNow } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return readJson(res);
  }

  const phrase = 'BARN';
  const prize = 'Ice cream';
  const badPrize = await call('POST', '/api/admin/trails', {
    phrase,
    prize: 4,
    letterQuota: 1,
    missLimit: 6,
    pins: [],
    weekdays: [],
    dailyQueue: [],
  });
  if (badPrize.status !== 400 || containsSecret(badPrize.raw, phrase)) {
    fail('A prize must be words, and the error must not include the phrase. Got ' + badPrize.status + ' ' + badPrize.raw);
  }
  const longPrize = await call('POST', '/api/admin/trails', {
    phrase,
    prize: 'x'.repeat(121),
    letterQuota: 1,
    missLimit: 6,
    pins: [],
    weekdays: [],
    dailyQueue: [],
  });
  if (longPrize.status !== 400) {
    fail('A prize longer than 120 characters must return 400. Got ' + longPrize.status + ' ' + longPrize.raw);
  }
  const created = await call('POST', '/api/admin/trails', {
    phrase,
    prize,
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
  if (createdRaw.toUpperCase().includes(phrase) || containsSecret(createdRaw, prize)) {
    fail('Creating a trail leaked the phrase or the prize in the response.');
  } else {
    console.log('trail created without leaking the phrase or the prize');
  }
  const hostToken = created.body.hostToken;
  if (!hostToken) {
    fail('POST /api/admin/trails must return a hostToken so the host can sign in. Got ' + createdRaw);
  }
  const session = await call('GET', '/api/admin/session', undefined, undefined, hostToken);
  if (session.status !== 200 || session.body?.trailId !== created.body.trailId || session.body?.role !== 'owner') {
    fail('GET /api/admin/session must identify the host. Got ' + session.status + ' ' + session.raw);
  }
  if (containsSecret(session.raw, prize) || containsSecret(session.raw, phrase)) {
    fail('The host session leaked the prize or the phrase.');
  }
  const noAuth = await call('GET', '/api/admin/progress?trailId=' + encodeURIComponent(created.body.trailId));
  if (noAuth.status !== 401) {
    fail('Progress without a host code must return 401. Got ' + noAuth.status + ' ' + noAuth.raw);
  }

  const joined = await call('POST', '/api/play/join', { inviteToken: created.body.inviteToken, nickname: 'Kid' });
  const token = joined.body?.playerToken;
  if (joined.status !== 201 || !token) {
    fail('POST /api/play/join must return 201 { playerToken } but returned ' + joined.raw);
  }

  const early = await call('GET', '/api/admin/progress?trailId=' + encodeURIComponent(created.body.trailId), undefined, undefined, hostToken);
  const kid = early.body?.players?.[0];
  if (early.status !== 200 || early.body?.players?.length !== 1 || kid?.nickname !== 'Kid' || kid?.status !== 'Locked' || kid?.unlocked !== false || kid?.pickups !== 0) {
    fail('Host progress must list the new player as locked. Got ' + early.status + ' ' + early.raw);
  }
  if ((early.raw || '').toUpperCase().includes(phrase) || containsSecret(early.raw, prize) || early.body?.counts?.players !== 1) {
    fail('Progress leaked the phrase, the prize, or the player count. Got ' + early.raw);
  } else {
    console.log('host progress locked');
  }
  const badEmail = await call('POST', '/api/admin/co-admins', { trailId: created.body.trailId, email: 'not-an-email' }, undefined, hostToken);
  if (badEmail.status !== 400) {
    fail('A co-parent invite needs an email. Got ' + badEmail.status + ' ' + badEmail.raw);
  }
  const coadmin = await call('POST', '/api/admin/co-admins', { trailId: created.body.trailId, email: 'co-parent@example.com' }, undefined, hostToken);
  if (coadmin.status !== 201 || !coadmin.body?.coAdminId || !coadmin.body?.coAdminToken) {
    fail('POST /api/admin/co-admins must return 201 { coAdminId, coAdminToken }. Got ' + coadmin.status + ' ' + coadmin.raw);
  }
  if ((coadmin.raw || '').toUpperCase().includes(phrase) || containsSecret(coadmin.raw, prize)) {
    fail('The co-parent response leaked the phrase or the prize.');
  }
  const asCo = await call('GET', '/api/admin/progress?trailId=' + encodeURIComponent(created.body.trailId), undefined, undefined, coadmin.body.coAdminToken);
  if (asCo.status !== 200 || asCo.body?.players?.length !== 1 || asCo.body?.coAdmins?.[0]?.email !== 'co-parent@example.com' || containsSecret(asCo.raw, prize)) {
    fail('A co-parent host code must see the same progress and not the prize. Got ' + asCo.status + ' ' + asCo.raw);
  } else {
    console.log('co-parent signed in');
  }

  const locked = await call('GET', '/api/play/board', undefined, token);
  if (locked.status !== 200 || locked.body?.unlocked !== false || locked.body?.prize !== undefined || (locked.raw || '').toUpperCase().includes(phrase) || containsSecret(locked.raw, prize)) {
    fail('Board must stay locked and hide the phrase and the prize before the quota. Got ' + locked.raw);
  } else {
    console.log('board locked');
  }

  const far = await call('POST', '/api/play/claim', { lat: 0, lng: 0 }, token);
  if (far.status !== 422 || far.body?.claimed !== false) {
    fail('A claim far from every pin must return 422 { claimed: false }. Got ' + far.status + ' ' + far.raw);
  }

  const nearB = await call('POST', '/api/play/claim', { lat: 40, lng: -74 }, token);
  if (nearB.status !== 200 || nearB.body?.claimed !== true || nearB.body?.letter !== 'B' || containsSecret(nearB.raw, prize)) {
    fail('Claiming the first pin must return 200 { claimed: true, letter: "B" } and hide the prize. Got ' + nearB.raw);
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
  if (daily.status !== 200 || daily.body?.letter !== 'R' || containsSecret(daily.raw, prize)) {
    fail('Tuesday daily letter must return 200 { letter: "R" } and hide the prize. Got ' + daily.raw);
  }

  const open = await call('GET', '/api/play/board', undefined, token);
  if (open.status !== 200 || open.body?.unlocked !== true) {
    fail('Three pickups (two pins and one daily) must unlock the board. Got ' + open.raw);
  }
  const earlyGuess = open.body?.solved === true;
  if (earlyGuess) fail('The board must not be solved before the missing letter is guessed.');
  if (open.body?.prize !== undefined || containsSecret(open.raw, prize)) {
    fail('The prize must stay hidden until the phrase is solved. Got ' + open.raw);
  }

  const wrong = await call('POST', '/api/play/guess', { letter: 'Z' }, token);
  if (wrong.status !== 200 || !(Number(wrong.body?.misses) >= 1) || containsSecret(wrong.raw, prize)) {
    fail('A wrong guess must return 200, increment misses, and hide the prize. Got ' + wrong.raw);
  }
  const solved = await call('POST', '/api/play/guess', { letter: 'N' }, token);
  const board = await call('GET', '/api/play/board', undefined, token);
  if (solved.body?.solved !== true && board.body?.solved !== true) {
    fail('Guessing the last letter N must solve BARN. Got guess ' + solved.raw + ' board ' + board.raw);
  }
  if (board.body?.prize !== prize || containsSecret(solved.raw, prize)) {
    fail('Solving must reveal the prize on the board only. Got guess ' + solved.raw + ' board ' + board.raw);
  } else {
    console.log('solved');
  }
  const done = await call('GET', '/api/admin/progress?trailId=' + encodeURIComponent(created.body.trailId), undefined, undefined, hostToken);
  const solvedKid = done.body?.players?.find((player) => player.nickname === 'Kid');
  if (done.status !== 200 || solvedKid?.solved !== true || solvedKid?.status !== 'Solved' || !(done.body?.counts?.solves >= 1)) {
    fail('Host progress must show the solved player. Got ' + done.status + ' ' + done.raw);
  }
  if ((done.raw || '').toUpperCase().includes(phrase) || containsSecret(done.raw, prize)) {
    fail('Solved progress leaked the phrase or the prize.');
  } else {
    console.log('host progress solved');
  }

  const walker = await call('POST', '/api/play/join', { inviteToken: created.body.inviteToken, nickname: 'Walker' });
  const walkerToken = walker.body?.playerToken;
  if (walker.status !== 201 || !walkerToken) {
    fail('A second player must be able to join the same invite. Got ' + walker.raw);
  }
  const openAnon = await call('POST', '/api/play/open', { weekday: 2 });
  if (openAnon.status !== 401) {
    fail('Opening without a player token must return 401. Got ' + openAnon.status + ' ' + openAnon.raw);
  }
  const closedOpen = await call('POST', '/api/play/open', { weekday: 0 }, walkerToken);
  if (closedOpen.status !== 200 || closedOpen.body?.opened !== true || closedOpen.body?.daily?.granted !== false || closedOpen.body?.board?.pickups !== 0 || closedOpen.body?.board?.unlocked !== false) {
    fail('Opening on a closed weekday must stay 200 and grant nothing. Got ' + closedOpen.status + ' ' + closedOpen.raw);
  }
  if ((closedOpen.raw || '').toUpperCase().includes(phrase) || containsSecret(closedOpen.raw, prize)) {
    fail('Opening a locked trail leaked the phrase or the prize.');
  }
  const opened = await call('POST', '/api/play/open', { weekday: 2 }, walkerToken);
  const openedPins = opened.body?.board?.pins || [];
  if (opened.status !== 200 || opened.body?.daily?.granted !== true || opened.body?.daily?.letter !== 'R' || opened.body?.board?.pickups !== 1 || opened.body?.board?.unlocked !== false) {
    fail('Opening on Tuesday must grant the queued letter R without unlocking. Got ' + opened.status + ' ' + opened.raw);
  }
  if (openedPins.some((pin) => pin.claimed) || (opened.raw || '').toUpperCase().includes(phrase) || containsSecret(opened.raw, prize) || opened.body?.board?.prize !== undefined) {
    fail('Opening the trail must not claim a pin or reveal the phrase or the prize. Got ' + opened.raw);
  } else {
    console.log('trail opened');
  }
  const openedAgain = await call('POST', '/api/play/open', { weekday: 2 }, walkerToken);
  if (openedAgain.status !== 200 || openedAgain.body?.daily?.granted !== false || openedAgain.body?.board?.pickups !== 1) {
    fail('Opening again on Tuesday must not grant a second letter. Got ' + openedAgain.status + ' ' + openedAgain.raw);
  }
  const catchUp = await call('POST', '/api/play/daily', { weekday: 2 }, walkerToken);
  if (catchUp.status !== 422) {
    fail('The catch-up route must not pay a weekday that opening already paid. Got ' + catchUp.status + ' ' + catchUp.raw);
  }
  const walkerFar = await call('POST', '/api/play/claim', { lat: 0, lng: 0 }, walkerToken);
  if (walkerFar.status !== 422 || walkerFar.body?.claimed !== false) {
    fail('Opening the trail must leave a far pin unclaimed. Got ' + walkerFar.status + ' ' + walkerFar.raw);
  }
  const walkerNear = await call('POST', '/api/play/claim', { lat: 40, lng: -74 }, walkerToken);
  if (walkerNear.status !== 200 || walkerNear.body?.claimed !== true || walkerNear.body?.letter !== 'B') {
    fail('Entering the first pin after opening must still pocket B. Got ' + walkerNear.raw);
  } else {
    console.log('pin entered');
  }

  const back = await call('POST', '/api/play/join', { inviteToken: created.body.inviteToken, nickname: 'kid' });
  if (back.status !== 200 || back.body?.returning !== true || back.body?.playerToken !== token || back.body?.nickname !== 'Kid') {
    fail('The same invite and nickname must return the same player. Got ' + back.status + ' ' + back.raw);
  }
  if ((back.raw || '').toUpperCase().includes(phrase) || containsSecret(back.raw, prize)) {
    fail('Coming back leaked the phrase or the prize.');
  }
  const backBoard = await call('GET', '/api/play/board', undefined, back.body.playerToken);
  if (backBoard.status !== 200 || backBoard.body?.solved !== true || backBoard.body?.prize !== prize || !(backBoard.body?.pickups >= 3)) {
    fail('Coming back must keep the solved board and the prize. Got ' + backBoard.raw);
  }
  const rosterAfter = await call('GET', '/api/admin/progress?trailId=' + encodeURIComponent(created.body.trailId), undefined, undefined, hostToken);
  const kidRows = (rosterAfter.body?.players || []).filter((player) => String(player.nickname).toLowerCase() === 'kid');
  if (rosterAfter.status !== 200 || rosterAfter.body?.players?.length !== 2 || kidRows.length !== 1 || kidRows[0]?.solved !== true || containsSecret(rosterAfter.raw, prize)) {
    fail('Coming back must not add a second player or reveal the prize. Got ' + rosterAfter.status + ' ' + rosterAfter.raw);
  }
  const pip = await call('POST', '/api/play/join', { inviteToken: created.body.inviteToken, nickname: 'Pip' });
  if (pip.status !== 201 || !pip.body?.playerToken || pip.body.playerToken === token || pip.body?.returning === true) {
    fail('A new nickname must still join as a new player. Got ' + pip.status + ' ' + pip.raw);
  } else {
    console.log('player returned');
  }

  const bare = await call('POST', '/api/admin/trails', {
    phrase: 'G',
    prize: '   ',
    letterQuota: 1,
    missLimit: 3,
    pins: [],
    weekdays: [2],
    dailyQueue: ['G'],
  });
  const bareJoin = await call('POST', '/api/play/join', { inviteToken: bare.body?.inviteToken, nickname: 'Gem' });
  const bareDaily = await call('POST', '/api/play/daily', { weekday: 2 }, bareJoin.body?.playerToken);
  const bareBoard = await call('GET', '/api/play/board', undefined, bareJoin.body?.playerToken);
  if (bare.status !== 201 || bareJoin.status !== 201 || bareDaily.status !== 200 || bareBoard.body?.solved !== true || bareBoard.body?.prize !== undefined) {
    fail('A blank prize must stay off a solved board. Got ' + bare.status + ' ' + bareBoard.raw);
  } else {
    console.log('blank prize stays hidden');
  }

  const hour = 60 * 60 * 1000;
  const start = Date.now();
  const badKeeper = await call('POST', '/api/admin/trails', {
    phrase: 'POND',
    keeperEmail: 'not-an-email',
    letterQuota: 1,
    missLimit: 3,
    pins: [],
    weekdays: [],
    dailyQueue: [],
  });
  if (badKeeper.status !== 400 || containsSecret(badKeeper.raw, 'POND')) {
    fail('A parent email must be an email address, and the error must not include the phrase. Got ' + badKeeper.status + ' ' + badKeeper.raw);
  }
  playNow = String(start);
  const kept = await call('POST', '/api/admin/trails', {
    phrase: 'POND',
    keeperEmail: 'Parent@Example.com',
    letterQuota: 1,
    missLimit: 3,
    pins: [],
    weekdays: [2],
    dailyQueue: ['P'],
  });
  if (kept.status !== 201 || !kept.body?.inviteToken || !kept.body?.hostToken || containsSecret(kept.raw, 'POND') || kept.body?.keeperEmail) {
    fail('A trail with a parent email must return 201 and hide the phrase and the email. Got ' + kept.status + ' ' + kept.raw);
  }
  const moss = await call('POST', '/api/play/join', { inviteToken: kept.body.inviteToken, nickname: 'Moss' });
  const mossToken = moss.body?.playerToken;
  if (moss.status !== 201 || !mossToken) {
    fail('Moss must join the pond trail. Got ' + moss.status + ' ' + moss.raw);
  }
  const dot = await call('POST', '/api/play/join', { inviteToken: kept.body.inviteToken, nickname: 'Dot' });
  playNow = String(start + 48 * hour);
  const dotBack = await call('POST', '/api/play/join', { inviteToken: kept.body.inviteToken, nickname: 'dot' });
  if (dot.status !== 201 || dotBack.status !== 200 || dotBack.body?.returning !== true || dotBack.body?.playerToken !== dot.body?.playerToken || dotBack.body?.code) {
    fail('Exactly 48 hours still returns the same player with no code. Got ' + dotBack.status + ' ' + dotBack.raw);
  }
  playNow = String(start + 48 * hour + 60 * 1000);
  const late = await call('POST', '/api/play/join', { inviteToken: kept.body.inviteToken, nickname: 'moss' });
  if (late.status !== 409 || late.body?.recovery !== true || late.body?.hint !== 'p***@example.com' || late.body?.playerToken || late.body?.code || /\d{6}/.test(late.raw || '') || containsSecret(late.raw, 'POND')) {
    fail('After 48 hours join must ask for a return code and hide the token, the code, and the phrase. Got ' + late.status + ' ' + late.raw);
  }
  const foreign = await call('POST', '/api/admin/recovery', { trailId: kept.body.trailId, nickname: 'Moss' }, undefined, hostToken);
  if (foreign.status !== 401 || (foreign.raw || '').includes('POND')) {
    fail('Another trail\'s host must not read the return code. Got ' + foreign.status + ' ' + foreign.raw);
  }
  const waiting = await call('POST', '/api/admin/recovery', { trailId: kept.body.trailId, nickname: 'Moss' }, undefined, kept.body.hostToken);
  const returnCode = waiting.body?.code;
  if (waiting.status !== 200 || !/^\d{6}$/.test(returnCode || '') || waiting.body?.playerToken || containsSecret(waiting.raw, 'POND')) {
    fail('The host must be able to read a 6-digit return code. Got ' + waiting.status + ' ' + waiting.raw);
  }
  const earlyRoster = await call('GET', '/api/admin/progress?trailId=' + encodeURIComponent(kept.body.trailId), undefined, undefined, kept.body.hostToken);
  if (earlyRoster.status !== 200 || (earlyRoster.raw || '').includes('"' + returnCode + '"') || containsSecret(earlyRoster.raw, 'POND')) {
    fail('The roster must not include the return code or the phrase. Got ' + earlyRoster.raw);
  }
  const wrongCode = returnCode === '000000' ? '111111' : '000000';
  const wrongReturn = await call('POST', '/api/play/join', { inviteToken: kept.body.inviteToken, nickname: 'Moss', code: wrongCode });
  if (wrongReturn.status !== 422 || (wrongReturn.raw || '').includes('"' + returnCode + '"') || wrongReturn.body?.playerToken) {
    fail('A wrong return code must be refused and must not reveal the code. Got ' + wrongReturn.status + ' ' + wrongReturn.raw);
  }
  const askedAgain = await call('POST', '/api/play/join', { inviteToken: kept.body.inviteToken, nickname: 'Moss' });
  const fresh = await call('POST', '/api/admin/recovery', { trailId: kept.body.trailId, nickname: 'Moss' }, undefined, kept.body.hostToken);
  const nextCode = fresh.body?.code;
  if (askedAgain.status !== 409 || fresh.status !== 200 || !/^\d{6}$/.test(nextCode || '') || nextCode === returnCode) {
    fail('Asking again must replace the return code. Got ' + askedAgain.status + ' ' + fresh.raw);
  }
  const stale = await call('POST', '/api/play/join', { inviteToken: kept.body.inviteToken, nickname: 'Moss', code: returnCode });
  if (stale.status !== 422 || stale.body?.playerToken) {
    fail('The replaced return code must not work. Got ' + stale.status + ' ' + stale.raw);
  }
  const restored = await call('POST', '/api/play/join', { inviteToken: kept.body.inviteToken, nickname: 'Moss', code: nextCode });
  if (restored.status !== 200 || restored.body?.returning !== true || restored.body?.playerToken !== mossToken || restored.body?.nickname !== 'Moss' || restored.body?.code || (restored.raw || '').includes('"' + nextCode + '"') || containsSecret(restored.raw, 'POND')) {
    fail('The new return code must restore Moss without echoing the code or the phrase. Got ' + restored.status + ' ' + restored.raw);
  }
  const still = await call('GET', '/api/play/board', undefined, mossToken);
  if (still.status !== 200 || still.body?.pickups !== 0 || still.body?.unlocked !== false || containsSecret(still.raw, 'POND')) {
    fail('A return code must keep the same locked board. Got ' + still.raw);
  }
  const spent = await call('POST', '/api/admin/recovery', { trailId: kept.body.trailId, nickname: 'Moss' }, undefined, kept.body.hostToken);
  if (spent.status !== 404 || (spent.raw || '').includes('"' + nextCode + '"')) {
    fail('A used return code must leave nothing for the host to read. Got ' + spent.status + ' ' + spent.raw);
  }
  playNow = String(start + 48 * hour + 60 * 1000 + 30 * 24 * hour);
  const expired = await call('POST', '/api/play/join', { inviteToken: kept.body.inviteToken, nickname: 'Moss' });
  const gone = await call('GET', '/api/play/board', undefined, mossToken);
  const freshBoard = await call('GET', '/api/play/board', undefined, expired.body?.playerToken);
  if (expired.status !== 201 || expired.body?.playerToken === mossToken || expired.body?.returning === true || gone.status !== 401 || freshBoard.status !== 200 || freshBoard.body?.pickups !== 0 || freshBoard.body?.unlocked !== false || containsSecret(expired.raw, 'POND') || containsSecret(freshBoard.raw, 'POND')) {
    fail('A bind older than 30 days must not return that player. Got join ' + expired.status + ' ' + expired.raw + ' old ' + gone.status + ' board ' + freshBoard.raw);
  } else {
    console.log('return code and 30 day session');
  }
  playNow = '';

  const badPin = await call('POST', '/api/admin/pins', {
    trailId: created.body.trailId,
    letter: 'BR',
    lat: 41,
    lng: -75,
    radiusM: 40,
  }, undefined, hostToken);
  if (badPin.status !== 400 || containsSecret(badPin.raw, phrase) || containsSecret(badPin.raw, prize)) {
    fail('A pin needs one letter, and the error must not include the phrase or the prize. Got ' + badPin.status + ' ' + badPin.raw);
  }
  const badPlace = await call('POST', '/api/admin/pins', {
    trailId: created.body.trailId,
    letter: 'N',
    lat: 'north',
    lng: -75,
    radiusM: 40,
  }, undefined, hostToken);
  if (badPlace.status !== 400 || (badPlace.raw || '').toUpperCase().includes(phrase) || containsSecret(badPlace.raw, prize)) {
    fail('A pin needs a real latitude, and the error must hide the phrase and the prize. Got ' + badPlace.status + ' ' + badPlace.raw);
  }
  const noHostPin = await call('POST', '/api/admin/pins', {
    trailId: created.body.trailId,
    letter: 'N',
    lat: 41,
    lng: -75,
    radiusM: 40,
  });
  if (noHostPin.status !== 401 || (noHostPin.raw || '').toUpperCase().includes(phrase)) {
    fail('Adding a pin without a host code must return 401. Got ' + noHostPin.status + ' ' + noHostPin.raw);
  }
  const foreignPin = await call('POST', '/api/admin/pins', {
    trailId: created.body.trailId,
    letter: 'N',
    lat: 41,
    lng: -75,
    radiusM: 40,
  }, undefined, kept.body.hostToken);
  if (foreignPin.status !== 401 || (foreignPin.raw || '').toUpperCase().includes(phrase) || (foreignPin.raw || '').toUpperCase().includes('POND')) {
    fail('A host code from another trail must not add a pin. Got ' + foreignPin.status + ' ' + foreignPin.raw);
  }
  const added = await call('POST', '/api/admin/pins', {
    trailId: created.body.trailId,
    letter: 'n',
    lat: 41,
    lng: -75,
    radiusM: 40,
  }, undefined, hostToken);
  if (added.status !== 201 || !/^\d{20}$/.test(added.body?.pinId || '') || added.body?.letter || (added.raw || '').toUpperCase().includes(phrase) || containsSecret(added.raw, prize)) {
    fail('POST /api/admin/pins must return 201 { pinId } and hide the letter, the phrase, and the prize. Got ' + added.status + ' ' + added.raw);
  }
  const addedByCo = await call('POST', '/api/admin/pins', {
    trailId: created.body.trailId,
    letter: 'X',
    lat: 10,
    lng: 10,
    radiusM: 25,
  }, undefined, coadmin.body.coAdminToken);
  if (addedByCo.status !== 201 || !addedByCo.body?.pinId || addedByCo.body.pinId === added.body.pinId || (addedByCo.raw || '').toUpperCase().includes(phrase) || containsSecret(addedByCo.raw, prize)) {
    fail('A co-parent must be able to add a different pin without the phrase or the prize. Got ' + addedByCo.status + ' ' + addedByCo.raw);
  }
  const pipBoard = await call('GET', '/api/play/board', undefined, pip.body.playerToken);
  const waitingPin = (pipBoard.body?.pins || []).find((pin) => pin.lat === 41 && pin.lng === -75);
  const coPin = (pipBoard.body?.pins || []).find((pin) => pin.lat === 10 && pin.lng === 10);
  if (pipBoard.status !== 200 || pipBoard.body?.unlocked !== false || !waitingPin || waitingPin.claimed !== false || waitingPin.letter || waitingPin.id !== added.body.pinId || !coPin || coPin.letter || (pipBoard.raw || '').toUpperCase().includes(phrase) || containsSecret(pipBoard.raw, prize)) {
    fail('The new pin must show on a locked board with no letter and no phrase. Got ' + pipBoard.raw);
  }
  const pipNear = await call('POST', '/api/play/claim', { lat: 41, lng: -75 }, pip.body.playerToken);
  const pipAfter = await call('GET', '/api/play/board', undefined, pip.body.playerToken);
  const claimedPin = (pipAfter.body?.pins || []).find((pin) => pin.id === added.body.pinId);
  if (pipNear.status !== 200 || pipNear.body?.claimed !== true || pipNear.body?.letter !== 'N' || containsSecret(pipNear.raw, prize) || pipAfter.body?.unlocked !== false || claimedPin?.claimed !== true || claimedPin?.letter !== 'N' || (pipAfter.raw || '').toUpperCase().includes(phrase)) {
    fail('Standing on the added pin must pocket N and keep the board locked. Got claim ' + pipNear.raw + ' board ' + pipAfter.raw);
  } else {
    console.log('pin added');
  }

  const namedTrail = await call('POST', '/api/admin/trails', {
    phrase: 'MOTH',
    prize: 'Stickers',
    letterQuota: 2,
    missLimit: 3,
    pins: [{ letter: 'm', lat: 5, lng: 5, radiusM: 25, place: '  The   stump ' }],
    weekdays: [],
    dailyQueue: [],
  });
  if (namedTrail.status !== 201 || !namedTrail.body?.inviteToken || namedTrail.body?.place || (namedTrail.raw || '').includes('The stump') || (namedTrail.raw || '').toUpperCase().includes('MOTH') || containsSecret(namedTrail.raw, 'Stickers')) {
    fail('Planting a named pin must hide the place, the phrase, and the prize. Got ' + namedTrail.status + ' ' + namedTrail.raw);
  }
  const ada = await call('POST', '/api/play/join', { inviteToken: namedTrail.body.inviteToken, nickname: 'Ada' });
  const adaBoard = await call('GET', '/api/play/board', undefined, ada.body?.playerToken);
  const stump = (adaBoard.body?.pins || [])[0];
  if (ada.status !== 201 || adaBoard.status !== 200 || adaBoard.body?.unlocked !== false || stump?.place !== 'The stump' || stump?.claimed !== false || stump?.letter || (adaBoard.raw || '').toUpperCase().includes('MOTH') || containsSecret(adaBoard.raw, 'Stickers')) {
    fail('A locked board must show the place and hide the letter, the phrase, and the prize. Got ' + adaBoard.raw);
  }
  const adaClaim = await call('POST', '/api/play/claim', { lat: 5, lng: 5 }, ada.body.playerToken);
  const adaAfter = await call('GET', '/api/play/board', undefined, ada.body.playerToken);
  const stumpAfter = (adaAfter.body?.pins || [])[0];
  if (adaClaim.status !== 200 || adaClaim.body?.claimed !== true || adaClaim.body?.letter !== 'M' || adaClaim.body?.place !== 'The stump' || containsSecret(adaClaim.raw, 'Stickers') || (adaClaim.raw || '').toUpperCase().includes('MOTH') || adaAfter.body?.unlocked !== false || stumpAfter?.letter !== 'M' || stumpAfter?.place !== 'The stump' || (adaAfter.raw || '').toUpperCase().includes('MOTH') || containsSecret(adaAfter.raw, 'Stickers')) {
    fail('Claiming a named pin must return the letter and the place and keep the board locked. Got claim ' + adaClaim.raw + ' board ' + adaAfter.raw);
  }

  const leakedPlace = await call('POST', '/api/admin/pins', {
    trailId: created.body.trailId,
    letter: 'Q',
    lat: 42,
    lng: -76,
    radiusM: 20,
    place: 'old barn',
  }, undefined, hostToken);
  if (leakedPlace.status !== 400 || (leakedPlace.raw || '').toUpperCase().includes(phrase) || containsSecret(leakedPlace.raw, prize) || (leakedPlace.raw || '').toLowerCase().includes('old barn')) {
    fail('A place that repeats the phrase must be refused without echoing it. Got ' + leakedPlace.status + ' ' + leakedPlace.raw);
  }
  const leakedPrizePlace = await call('POST', '/api/admin/pins', {
    trailId: created.body.trailId,
    letter: 'Q',
    lat: 42,
    lng: -76,
    radiusM: 20,
    place: 'Ice cream stand',
  }, undefined, hostToken);
  if (leakedPrizePlace.status !== 400 || containsSecret(leakedPrizePlace.raw, prize) || (leakedPrizePlace.raw || '').toUpperCase().includes(phrase)) {
    fail('A place that repeats the prize must be refused without echoing it. Got ' + leakedPrizePlace.status + ' ' + leakedPrizePlace.raw);
  }
  const placeNotWords = await call('POST', '/api/admin/pins', {
    trailId: created.body.trailId,
    letter: 'Q',
    lat: 42,
    lng: -76,
    radiusM: 20,
    place: 9,
  }, undefined, hostToken);
  if (placeNotWords.status !== 400 || (placeNotWords.raw || '').toUpperCase().includes(phrase) || containsSecret(placeNotWords.raw, prize)) {
    fail('A place must be words, and the error must hide the phrase and the prize. Got ' + placeNotWords.status + ' ' + placeNotWords.raw);
  }
  const placeTooLong = await call('POST', '/api/admin/pins', {
    trailId: created.body.trailId,
    letter: 'Q',
    lat: 42,
    lng: -76,
    radiusM: 20,
    place: 'x'.repeat(41),
  }, undefined, hostToken);
  if (placeTooLong.status !== 400 || containsSecret(placeTooLong.raw, prize) || (placeTooLong.raw || '').toUpperCase().includes(phrase)) {
    fail('A place longer than 40 characters must return 400. Got ' + placeTooLong.status + ' ' + placeTooLong.raw);
  }
  const oak = await call('POST', '/api/admin/pins', {
    trailId: created.body.trailId,
    letter: 'Q',
    lat: 42,
    lng: -76,
    radiusM: 20,
    place: '  the   oak  ',
  }, undefined, hostToken);
  if (oak.status !== 201 || !/^\d{20}$/.test(oak.body?.pinId || '') || oak.body?.place || oak.body?.letter || (oak.raw || '').toLowerCase().includes('oak') || (oak.raw || '').toUpperCase().includes(phrase) || containsSecret(oak.raw, prize)) {
    fail('Adding a named pin must return the pin id only. Got ' + oak.status + ' ' + oak.raw);
  }
  const blankPlace = await call('POST', '/api/admin/pins', {
    trailId: created.body.trailId,
    letter: 'Y',
    lat: 43,
    lng: -77,
    radiusM: 15,
    place: '   ',
  }, undefined, hostToken);
  if (blankPlace.status !== 201 || blankPlace.body?.place || (blankPlace.raw || '').toUpperCase().includes(phrase) || containsSecret(blankPlace.raw, prize)) {
    fail('A blank place must stay off the add response. Got ' + blankPlace.status + ' ' + blankPlace.raw);
  }
  const nim = await call('POST', '/api/play/join', { inviteToken: created.body.inviteToken, nickname: 'Nim' });
  const nimBoard = await call('GET', '/api/play/board', undefined, nim.body?.playerToken);
  const oakPin = (nimBoard.body?.pins || []).find((pin) => pin.lat === 42 && pin.lng === -76);
  const blankPin = (nimBoard.body?.pins || []).find((pin) => pin.lat === 43 && pin.lng === -77);
  if (nim.status !== 201 || nimBoard.body?.unlocked !== false || oakPin?.place !== 'the oak' || oakPin?.claimed !== false || oakPin?.letter || oakPin?.id !== oak.body.pinId || !blankPin || blankPin.place || blankPin.letter || (nimBoard.raw || '').toUpperCase().includes(phrase) || containsSecret(nimBoard.raw, prize)) {
    fail('The named pin must show the place with no letter, and a blank place must be omitted. Got ' + nimBoard.raw);
  }
  const nimOak = await call('POST', '/api/play/claim', { lat: 42, lng: -76 }, nim.body.playerToken);
  const nimBlank = await call('POST', '/api/play/claim', { lat: 43, lng: -77 }, nim.body.playerToken);
  const nimAfter = await call('GET', '/api/play/board', undefined, nim.body.playerToken);
  const oakAfter = (nimAfter.body?.pins || []).find((pin) => pin.id === oak.body.pinId);
  const blankAfter = (nimAfter.body?.pins || []).find((pin) => pin.id === blankPlace.body.pinId);
  if (nimOak.status !== 200 || nimOak.body?.letter !== 'Q' || nimOak.body?.place !== 'the oak' || containsSecret(nimOak.raw, prize) || (nimOak.raw || '').toUpperCase().includes(phrase) || nimBlank.status !== 200 || nimBlank.body?.letter !== 'Y' || nimBlank.body?.place || nimAfter.body?.unlocked !== false || oakAfter?.place !== 'the oak' || oakAfter?.letter !== 'Q' || blankAfter?.place || blankAfter?.letter !== 'Y' || (nimAfter.raw || '').toUpperCase().includes(phrase) || containsSecret(nimAfter.raw, prize)) {
    fail('Claiming the oak must return the place, and a blank place must stay omitted. Got oak ' + nimOak.raw + ' blank ' + nimBlank.raw + ' board ' + nimAfter.raw);
  } else {
    console.log('place named');
  }

  const gate = await call('POST', '/api/admin/trails', {
    phrase: 'LANE',
    prize: 'Hot cocoa',
    letterQuota: 1,
    missLimit: 3,
    pins: [{ letter: 'L', lat: 40, lng: -74, radiusM: 30, place: 'The gate' }],
    weekdays: [],
    dailyQueue: [],
  });
  const lou = await call('POST', '/api/play/join', { inviteToken: gate.body?.inviteToken, nickname: 'Lou' });
  const gateBoard = await call('GET', '/api/play/board', undefined, lou.body?.playerToken);
  const gatePin = gateBoard.body?.pins?.[0];
  const gateId = gatePin?.id;
  const outside = await call('POST', '/api/play/claim', { lat: 40.0005, lng: -74 }, lou.body?.playerToken);
  if (gate.status !== 201 || lou.status !== 201 || gateBoard.body?.unlocked !== false || gatePin?.place !== 'The gate' || gatePin?.radiusM !== 30 || gatePin?.letter || outside.status !== 422 || outside.body?.claimed !== false || (gate.raw || '').toUpperCase().includes('LANE') || containsSecret(gate.raw, 'Hot cocoa') || containsSecret(gate.raw, 'The gate')) {
    fail('A tight circle must hide the letter and refuse a spot about 56 meters away. Got plant ' + gate.status + ' board ' + gateBoard.raw + ' claim ' + outside.raw);
  }
  const playerRadius = await call('POST', '/api/admin/pins/radius', {
    trailId: gate.body?.trailId,
    pinId: gateId,
    radiusM: 80,
  }, lou.body?.playerToken);
  if (playerRadius.status !== 401 || (playerRadius.raw || '').toUpperCase().includes('LANE') || containsSecret(playerRadius.raw, 'Hot cocoa') || containsSecret(playerRadius.raw, 'The gate')) {
    fail('A player token must not change a radius. Got ' + playerRadius.status + ' ' + playerRadius.raw);
  }
  const foreignRadius = await call('POST', '/api/admin/pins/radius', {
    trailId: gate.body?.trailId,
    pinId: gateId,
    radiusM: 80,
  }, undefined, hostToken);
  if (foreignRadius.status !== 401 || (foreignRadius.raw || '').toUpperCase().includes('LANE') || (foreignRadius.raw || '').toUpperCase().includes('BARN') || containsSecret(foreignRadius.raw, 'Hot cocoa')) {
    fail('A host code from another trail must not change the radius. Got ' + foreignRadius.status + ' ' + foreignRadius.raw);
  }
  const badRadius = await call('POST', '/api/admin/pins/radius', {
    trailId: gate.body?.trailId,
    pinId: gateId,
    radiusM: '80',
  }, undefined, gate.body?.hostToken);
  const missingRadius = await call('POST', '/api/admin/pins/radius', {
    trailId: gate.body?.trailId,
    pinId: '00000000000000000000',
    radiusM: 80,
  }, undefined, gate.body?.hostToken);
  const stillTight = await call('GET', '/api/play/board', undefined, lou.body?.playerToken);
  if (badRadius.status !== 400 || missingRadius.status !== 404 || stillTight.body?.pins?.[0]?.radiusM !== 30 || (badRadius.raw || '').toUpperCase().includes('LANE') || containsSecret(badRadius.raw, 'Hot cocoa') || containsSecret(badRadius.raw, 'The gate') || (missingRadius.raw || '').includes('The gate')) {
    fail('A bad radius or an unknown circle must change nothing and hide the place. Got bad ' + badRadius.status + ' ' + badRadius.raw + ' missing ' + missingRadius.status + ' ' + missingRadius.raw);
  }
  const widened = await call('POST', '/api/admin/pins/radius', {
    trailId: gate.body?.trailId,
    pinId: gateId,
    radiusM: 80,
  }, undefined, gate.body?.hostToken);
  const widenedKeys = widened.body ? Object.keys(widened.body).sort() : [];
  const widenedBoard = await call('GET', '/api/play/board', undefined, lou.body?.playerToken);
  const widenedPin = widenedBoard.body?.pins?.[0];
  if (widened.status !== 200 || widened.body?.pinId !== gateId || widened.body?.radiusM !== 80 || widenedKeys.join() !== 'pinId,radiusM' || widenedPin?.radiusM !== 80 || widenedPin?.place !== 'The gate' || widenedPin?.letter || widenedPin?.claimed !== false || widenedBoard.body?.unlocked !== false || (widened.raw || '').toUpperCase().includes('LANE') || containsSecret(widened.raw, 'Hot cocoa') || containsSecret(widened.raw, 'The gate') || (widenedBoard.raw || '').toUpperCase().includes('LANE') || containsSecret(widenedBoard.raw, 'Hot cocoa')) {
    fail('Widening must return the pin id and radius only, and the board must use it. Got ' + widened.status + ' ' + widened.raw + ' board ' + widenedBoard.raw);
  }
  const reached = await call('POST', '/api/play/claim', { lat: 40.0005, lng: -74 }, lou.body?.playerToken);
  const gateRoster = await call('GET', '/api/admin/progress?trailId=' + encodeURIComponent(gate.body.trailId), undefined, undefined, gate.body.hostToken);
  const rosterPin = (gateRoster.body?.pins || []).find((pin) => pin.id === gateId);
  if (reached.status !== 200 || reached.body?.letter !== 'L' || reached.body?.place !== 'The gate' || containsSecret(reached.raw, 'Hot cocoa') || (reached.raw || '').toUpperCase().includes('LANE') || gateRoster.status !== 200 || rosterPin?.radiusM !== 80 || rosterPin?.place !== 'The gate' || rosterPin?.letter || (gateRoster.raw || '').toUpperCase().includes('LANE') || containsSecret(gateRoster.raw, 'Hot cocoa')) {
    fail('The wider circle must claim the letter, and the roster must show the radius without the letter or the prize. Got claim ' + reached.raw + ' roster ' + gateRoster.raw);
  }
  const gateCo = await call('POST', '/api/admin/co-admins', { trailId: gate.body.trailId, email: 'gate@example.com' }, undefined, gate.body.hostToken);
  const shrunk = await call('POST', '/api/admin/pins/radius', {
    trailId: gate.body.trailId,
    pinId: gateId,
    radiusM: 20,
  }, undefined, gateCo.body?.coAdminToken);
  const ned = await call('POST', '/api/play/join', { inviteToken: gate.body.inviteToken, nickname: 'Ned' });
  const nedFar = await call('POST', '/api/play/claim', { lat: 40.0005, lng: -74 }, ned.body?.playerToken);
  const nedNear = await call('POST', '/api/play/claim', { lat: 40, lng: -74 }, ned.body?.playerToken);
  if (gateCo.status !== 201 || shrunk.status !== 200 || shrunk.body?.radiusM !== 20 || shrunk.body?.place || (shrunk.raw || '').toUpperCase().includes('LANE') || containsSecret(shrunk.raw, 'Hot cocoa') || containsSecret(shrunk.raw, 'The gate') || ned.status !== 201 || nedFar.status !== 422 || nedFar.body?.claimed !== false || nedNear.status !== 200 || nedNear.body?.letter !== 'L' || nedNear.body?.place !== 'The gate' || containsSecret(nedNear.raw, 'Hot cocoa')) {
    fail('A co-parent may shrink the circle. The far spot is then out of reach and the pin itself still claims. Got shrink ' + shrunk.status + ' ' + shrunk.raw + ' far ' + nedFar.raw + ' near ' + nedNear.raw);
  } else {
    console.log('radius changed');
  }

  const playerMove = await call('POST', '/api/admin/pins/move', {
    trailId: gate.body.trailId,
    pinId: gateId,
    lat: 41,
    lng: -75,
  }, lou.body?.playerToken);
  if (playerMove.status !== 401 || (playerMove.raw || '').toUpperCase().includes('LANE') || containsSecret(playerMove.raw, 'Hot cocoa') || containsSecret(playerMove.raw, 'The gate')) {
    fail('A player token must not move a pin. Got ' + playerMove.status + ' ' + playerMove.raw);
  }
  const foreignMove = await call('POST', '/api/admin/pins/move', {
    trailId: gate.body.trailId,
    pinId: gateId,
    lat: 41,
    lng: -75,
  }, undefined, hostToken);
  if (foreignMove.status !== 401 || (foreignMove.raw || '').toUpperCase().includes('LANE') || (foreignMove.raw || '').toUpperCase().includes('BARN') || containsSecret(foreignMove.raw, 'Hot cocoa')) {
    fail('A host code from another trail must not move the pin. Got ' + foreignMove.status + ' ' + foreignMove.raw);
  }
  const badMove = await call('POST', '/api/admin/pins/move', {
    trailId: gate.body.trailId,
    pinId: gateId,
    lat: '41',
    lng: -75,
  }, undefined, gate.body.hostToken);
  const missingMove = await call('POST', '/api/admin/pins/move', {
    trailId: gate.body.trailId,
    pinId: '00000000000000000000',
    lat: 41,
    lng: -75,
  }, undefined, gate.body.hostToken);
  const unmoved = await call('GET', '/api/play/board', undefined, lou.body?.playerToken);
  const unmovedPin = unmoved.body?.pins?.[0];
  if (badMove.status !== 400 || missingMove.status !== 404 || unmovedPin?.lat !== 40 || unmovedPin?.lng !== -74 || unmovedPin?.radiusM !== 20 || (badMove.raw || '').toUpperCase().includes('LANE') || containsSecret(badMove.raw, 'Hot cocoa') || containsSecret(badMove.raw, 'The gate') || (missingMove.raw || '').includes('The gate')) {
    fail('A bad spot or an unknown circle must change nothing and hide the place. Got bad ' + badMove.status + ' ' + badMove.raw + ' missing ' + missingMove.status + ' ' + missingMove.raw);
  }
  const moved = await call('POST', '/api/admin/pins/move', {
    trailId: gate.body.trailId,
    pinId: gateId,
    lat: 41,
    lng: -75,
  }, undefined, gate.body.hostToken);
  const movedKeys = moved.body ? Object.keys(moved.body).sort() : [];
  const louMoved = await call('GET', '/api/play/board', undefined, lou.body?.playerToken);
  const louPin = louMoved.body?.pins?.[0];
  const bea = await call('POST', '/api/play/join', { inviteToken: gate.body.inviteToken, nickname: 'Bea' });
  const beaBoard = await call('GET', '/api/play/board', undefined, bea.body?.playerToken);
  const beaPin = beaBoard.body?.pins?.[0];
  if (moved.status !== 200 || moved.body?.pinId !== gateId || moved.body?.lat !== 41 || moved.body?.lng !== -75 || movedKeys.join() !== 'lat,lng,pinId' || louPin?.lat !== 41 || louPin?.lng !== -75 || louPin?.claimed !== true || louPin?.letter !== 'L' || louPin?.place !== 'The gate' || bea.status !== 201 || beaBoard.body?.unlocked !== false || beaPin?.lat !== 41 || beaPin?.lng !== -75 || beaPin?.radiusM !== 20 || beaPin?.place !== 'The gate' || beaPin?.claimed !== false || beaPin?.letter || (moved.raw || '').toUpperCase().includes('LANE') || containsSecret(moved.raw, 'Hot cocoa') || containsSecret(moved.raw, 'The gate') || (beaBoard.raw || '').toUpperCase().includes('LANE') || containsSecret(beaBoard.raw, 'Hot cocoa')) {
    fail('Moving must return the pin id and the new spot only. A pocketed letter stays, and a new player sees the spot with the letter folded. Got ' + moved.status + ' ' + moved.raw + ' lou ' + louMoved.raw + ' bea ' + beaBoard.raw);
  }
  const oldSpot = await call('POST', '/api/play/claim', { lat: 40, lng: -74 }, bea.body?.playerToken);
  const newSpot = await call('POST', '/api/play/claim', { lat: 41, lng: -75 }, bea.body?.playerToken);
  const movedRoster = await call('GET', '/api/admin/progress?trailId=' + encodeURIComponent(gate.body.trailId), undefined, undefined, gate.body.hostToken);
  const movedRosterPin = (movedRoster.body?.pins || []).find((pin) => pin.id === gateId);
  if (oldSpot.status !== 422 || oldSpot.body?.claimed !== false || newSpot.status !== 200 || newSpot.body?.letter !== 'L' || newSpot.body?.place !== 'The gate' || containsSecret(newSpot.raw, 'Hot cocoa') || (newSpot.raw || '').toUpperCase().includes('LANE') || movedRoster.status !== 200 || movedRosterPin?.lat !== 41 || movedRosterPin?.lng !== -75 || movedRosterPin?.place !== 'The gate' || movedRosterPin?.letter || (movedRoster.raw || '').toUpperCase().includes('LANE') || containsSecret(movedRoster.raw, 'Hot cocoa')) {
    fail('The old spot must be out of reach, and the new spot must claim. The roster shows the coordinate without the letter or the prize. Got old ' + oldSpot.raw + ' new ' + newSpot.raw + ' roster ' + movedRoster.raw);
  }
  const movedByCo = await call('POST', '/api/admin/pins/move', {
    trailId: gate.body.trailId,
    pinId: gateId,
    lat: 42,
    lng: -76,
  }, undefined, gateCo.body?.coAdminToken);
  const movedByCoKeys = movedByCo.body ? Object.keys(movedByCo.body).sort() : [];
  const ida = await call('POST', '/api/play/join', { inviteToken: gate.body.inviteToken, nickname: 'Ida' });
  const idaOld = await call('POST', '/api/play/claim', { lat: 41, lng: -75 }, ida.body?.playerToken);
  const idaNew = await call('POST', '/api/play/claim', { lat: 42, lng: -76 }, ida.body?.playerToken);
  if (movedByCo.status !== 200 || movedByCo.body?.pinId !== gateId || movedByCo.body?.lat !== 42 || movedByCo.body?.lng !== -76 || movedByCoKeys.join() !== 'lat,lng,pinId' || movedByCo.body?.place || (movedByCo.raw || '').toUpperCase().includes('LANE') || containsSecret(movedByCo.raw, 'Hot cocoa') || containsSecret(movedByCo.raw, 'The gate') || ida.status !== 201 || idaOld.status !== 422 || idaOld.body?.claimed !== false || idaNew.status !== 200 || idaNew.body?.letter !== 'L' || idaNew.body?.place !== 'The gate' || containsSecret(idaNew.raw, 'Hot cocoa')) {
    fail('A co-parent may move the circle. The previous spot is then out of reach and the new spot still claims. Got move ' + movedByCo.status + ' ' + movedByCo.raw + ' old ' + idaOld.raw + ' new ' + idaNew.raw);
  } else {
    console.log('pin moved');
  }

} catch (err) {
  failed = true;
  if (!err || !err.smoke) {
    console.error(err instanceof Error ? err.stack || err.message : String(err));
  }
  if (serverLog.trim()) console.error(serverLog.slice(-2000));
} finally {
  const exited = new Promise((resolve) => {
    if (child.exitCode !== null || child.signalCode !== null) {
      resolve();
      return;
    }
    child.once('exit', () => resolve());
    setTimeout(resolve, 2000);
  });
  try {
    if (child.exitCode === null && !child.killed) child.kill('SIGTERM');
  } catch {
    // The child already left.
  }
  await exited;
}

process.exit(failed ? 1 : 0);
