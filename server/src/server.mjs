import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { nearestPinWithinRadius } from '../../shared/haversine.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const webRoot = path.join(root, 'web');
const sharedRoot = path.join(root, 'shared');

const trails = new Map();
const invites = new Map();
const players = new Map();
const hosts = new Map();
const issuedIds = new Set();

function productName() {
  const fromEnv = process.env.PRODUCT_NAME;
  if (typeof fromEnv === 'string' && fromEnv.trim()) return fromEnv.trim();
  try {
    const meta = JSON.parse(fs.readFileSync(path.join(root, '.dcc/greenfield.json'), 'utf8'));
    if (typeof meta.projectName === 'string' && meta.projectName.trim()) return meta.projectName.trim();
  } catch {
    // The health check still needs a name when the metadata file is absent.
  }
  return 'GeoPuzzle2';
}

function httpError(status, message) {
  const err = new Error(message);
  err.status = status;
  return err;
}

function sendBody(res, status, body, contentType) {
  const payload = Buffer.isBuffer(body) ? body : Buffer.from(body);
  res.writeHead(status, {
    'content-type': contentType,
    'content-length': payload.length,
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
  });
  res.end(payload);
}

function sendJson(res, status, body) {
  sendBody(res, status, JSON.stringify(body), 'application/json; charset=utf-8');
}

function readJson(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    let settled = false;
    const fail = (err) => {
      if (settled) return;
      settled = true;
      reject(err);
    };
    const ok = (value) => {
      if (settled) return;
      settled = true;
      resolve(value);
    };
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > 1_000_000) {
        fail(httpError(413, 'That request is too large.'));
        req.destroy();
      } else {
        chunks.push(chunk);
      }
    });
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8');
      if (!raw.trim()) {
        ok({});
        return;
      }
      try {
        const body = JSON.parse(raw);
        if (!body || typeof body !== 'object' || Array.isArray(body)) {
          fail(httpError(400, 'Send a JSON object.'));
          return;
        }
        ok(body);
      } catch {
        fail(httpError(400, 'Send JSON.'));
      }
    });
    req.on('error', () => fail(httpError(400, 'Send JSON.')));
  });
}

function digitString(length) {
  let out = '';
  while (out.length < length) {
    const bytes = randomBytes(length);
    for (const byte of bytes) {
      out += String(byte % 10);
      if (out.length >= length) break;
    }
  }
  return out;
}

function mintId(reserved) {
  for (;;) {
    const id = digitString(20);
    if (reserved?.has(id) || issuedIds.has(id)) continue;
    if (trails.has(id) || invites.has(id) || players.has(id) || hosts.has(id)) continue;
    issuedIds.add(id);
    reserved?.add(id);
    return id;
  }
}

function headerToken(req, name) {
  const header = req.headers[name];
  return typeof header === 'string' ? header.trim() : '';
}

const REBIND_MS = 48 * 60 * 60 * 1000;
const SESSION_MS = 30 * 24 * 60 * 60 * 1000;
const EMAIL_RE = /^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/;

// Smoke sets GEOPUZZLE_CLOCK so it can move the bind clock. A normal launch ignores the header.
function nowMs(req) {
  if (process.env.GEOPUZZLE_CLOCK === 'smoke') {
    const header = headerToken(req, 'x-play-now');
    if (/^\d{1,16}$/.test(header)) {
      const value = Number(header);
      if (Number.isSafeInteger(value)) return value;
    }
  }
  return Date.now();
}

function maskEmail(email) {
  const at = email.indexOf('@');
  if (at <= 0) return '***';
  return `${email.slice(0, 1)}***${email.slice(at)}`;
}

function parseKeeperEmail(value) {
  if (value == null || value === '') return '';
  if (typeof value !== 'string') return { error: 'The parent email must be an email address.' };
  const email = value.trim().toLowerCase();
  if (!email) return '';
  if (email.length > 120 || !EMAIL_RE.test(email)) {
    return { error: 'Enter an email address for the return code.' };
  }
  return email;
}

function forgetIfExpired(player, now) {
  if (!player || typeof player.expiresAt !== 'number' || now < player.expiresAt) return false;
  players.delete(player.token);
  return true;
}

// Prize, place, phrase, and nickname all store a single gap between words.
function collapseSpaces(value) {
  return value.trim().replace(/\s+/g, ' ');
}

function normalizePhrase(phrase) {
  if (typeof phrase !== 'string') return '';
  return collapseSpaces(phrase).toUpperCase();
}

// A short note the host plants. Blank and whitespace-only notes are stored as ''.
function parseNote(value, max, notWords, tooLong) {
  if (value == null || value === '') return '';
  if (typeof value !== 'string') return { error: notWords };
  const text = collapseSpaces(value);
  if (!text) return '';
  if (text.length > max) return { error: tooLong };
  return text;
}

// The prize is a note the host plants, not a payment. Blank is allowed.
function parsePrize(value) {
  return parseNote(value, 120, 'The prize must be words.', 'Keep the prize to 120 characters.');
}

// A place is the name of the spot. Blank is allowed. It is not the letter.
function parsePlace(value) {
  return parseNote(value, 40, 'The place must be words.', 'Keep the place to 40 characters.');
}

// The board shows the place before the letter is earned, so the name cannot carry the secret.
function placeRevealsSecret(place, secret) {
  if (!place || typeof secret !== 'string') return false;
  const needle = secret.toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (needle.length < 2) return false;
  const hay = place.toUpperCase().replace(/[^A-Z0-9]/g, '');
  return hay.includes(needle);
}

function normalizeLetter(value) {
  if (typeof value !== 'string') return '';
  const text = value.trim().toUpperCase();
  return /^[A-Z]$/.test(text) ? text : '';
}

// Planting and adding a pin later share one check. The letter stays off the response.
function parsePinFields(pin) {
  if (!pin || typeof pin !== 'object' || Array.isArray(pin)) {
    return { error: 'Each pin needs a letter and a place.' };
  }
  const letter = normalizeLetter(pin.letter);
  if (!letter) return { error: 'Each pin needs one letter.' };
  const lat = pin.lat;
  const lng = pin.lng;
  const radiusM = pin.radiusM;
  if (typeof lat !== 'number' || !Number.isFinite(lat) || lat < -90 || lat > 90) {
    return { error: 'Latitude must be between -90 and 90.' };
  }
  if (typeof lng !== 'number' || !Number.isFinite(lng) || lng < -180 || lng > 180) {
    return { error: 'Longitude must be between -180 and 180.' };
  }
  if (typeof radiusM !== 'number' || !Number.isFinite(radiusM) || radiusM < 0 || radiusM > 100000) {
    return { error: 'Radius must be a distance in meters.' };
  }
  const place = parsePlace(pin.place);
  if (typeof place !== 'string') return place;
  return { letter, lat, lng, radiusM, place };
}

function phraseLetters(phrase) {
  const set = new Set();
  for (const ch of phrase) {
    if (ch >= 'A' && ch <= 'Z') set.add(ch);
  }
  return set;
}

function knownLetters(player) {
  const seen = new Set();
  const ordered = [];
  for (const letter of [...player.collected, ...player.guessed]) {
    if (seen.has(letter)) continue;
    seen.add(letter);
    ordered.push(letter);
  }
  return { seen, ordered };
}

function covered(phrase, known) {
  const need = phraseLetters(phrase);
  if (!need.size) return false;
  for (const ch of need) {
    if (!known.has(ch)) return false;
  }
  return true;
}

function parseTrail(body) {
  const phrase = normalizePhrase(body.phrase);
  if (![...phrase].some((ch) => ch >= 'A' && ch <= 'Z')) {
    return { error: 'The secret needs at least one letter.' };
  }
  if (phrase.length > 80) return { error: 'Keep the secret to 80 characters.' };
  const prize = parsePrize(body.prize);
  if (typeof prize !== 'string') return prize;
  const keeperEmail = parseKeeperEmail(body.keeperEmail);
  if (typeof keeperEmail !== 'string') return keeperEmail;

  const { letterQuota, missLimit } = body;
  if (typeof letterQuota !== 'number' || !Number.isInteger(letterQuota) || letterQuota < 1 || letterQuota > 100) {
    return { error: 'Letter quota must be a whole number from 1 to 100.' };
  }
  if (typeof missLimit !== 'number' || !Number.isInteger(missLimit) || missLimit < 1 || missLimit > 26) {
    return { error: 'Miss limit must be a whole number from 1 to 26.' };
  }
  if (!Array.isArray(body.pins) || body.pins.length > 100) {
    return { error: 'Add the pins as a list.' };
  }

  const reserved = new Set();
  const pins = [];
  for (const pin of body.pins) {
    const fields = parsePinFields(pin);
    if (fields.error) return fields;
    if (placeRevealsSecret(fields.place, phrase) || placeRevealsSecret(fields.place, prize)) {
      return { error: 'Name the place without the hidden words.' };
    }
    pins.push({ id: mintId(reserved), ...fields });
  }

  if (!Array.isArray(body.weekdays)) {
    return { error: 'Name the weekdays the daily letter is open.' };
  }
  const weekdays = [];
  for (const day of body.weekdays) {
    if (typeof day !== 'number' || !Number.isInteger(day) || day < 0 || day > 6) {
      return { error: 'Weekdays are numbers from 0 (Sunday) to 6 (Saturday).' };
    }
    if (!weekdays.includes(day)) weekdays.push(day);
  }

  if (!Array.isArray(body.dailyQueue) || body.dailyQueue.length > 100) {
    return { error: 'Daily letters need to be a list.' };
  }
  const dailyQueue = [];
  for (const item of body.dailyQueue) {
    const letter = normalizeLetter(item);
    if (!letter) return { error: 'Each daily letter must be one letter.' };
    dailyQueue.push(letter);
  }

  return { phrase, prize, keeperEmail, letterQuota, missLimit, pins, weekdays, dailyQueue };
}

function trailStatus(trail, player) {
  // Each pin claim and each daily letter counts as one pickup, even when the letter repeats.
  const unlocked = player.pickups >= trail.letterQuota;
  const known = knownLetters(player);
  const solved = unlocked && covered(trail.phrase, known.seen);
  const failed = unlocked && !solved && player.misses >= trail.missLimit;
  const status = solved ? 'Solved' : failed ? 'Out of misses' : unlocked ? 'Open' : 'Locked';
  return { unlocked, solved, status, known };
}

function snapshot(trail, player) {
  const state = trailStatus(trail, player);
  const { unlocked, solved, known } = state;
  const body = {
    unlocked,
    solved,
    misses: player.misses,
    missLimit: trail.missLimit,
    pickups: player.pickups,
    letterQuota: trail.letterQuota,
    still: Math.max(0, trail.letterQuota - player.pickups),
    status: state.status,
    held: known.ordered,
    pins: trail.pins.map((pin) => {
      const claimed = player.claimedPinIds.has(pin.id);
      const row = {
        id: pin.id,
        lat: pin.lat,
        lng: pin.lng,
        radiusM: pin.radiusM,
        claimed,
      };
      if (pin.place) row.place = pin.place;
      if (claimed) row.letter = pin.letter;
      return row;
    }),
  };
  if (unlocked) {
    body.wrong = [...player.wrong];
    body.slots = [...trail.phrase].map((ch) => {
      if (ch >= 'A' && ch <= 'Z') {
        const revealed = known.seen.has(ch);
        return { kind: 'letter', revealed, ch: revealed ? ch : '' };
      }
      return { kind: 'gap', revealed: true, ch };
    });
  }
  // Unlocking the notebook is not enough. The prize stays off the JSON until the phrase is solved.
  if (solved && trail.prize) body.prize = trail.prize;
  return body;
}

function requirePlayer(req, res) {
  const token = headerToken(req, 'x-player-token');
  const player = token ? players.get(token) : undefined;
  const trail = player ? trails.get(player.trailId) : undefined;
  if (!player || !trail || forgetIfExpired(player, nowMs(req))) {
    sendJson(res, 401, { error: 'Join with an invite first.' });
    return null;
  }
  return { player, trail };
}

// Local host codes stand in for sign-in. Google accounts are out of scope.
function requireHost(req, res, trailId) {
  const token = headerToken(req, 'x-host-token');
  const host = token ? hosts.get(token) : undefined;
  const trail = host ? trails.get(host.trailId) : undefined;
  if (!host || !trail || host.trailId !== trailId) {
    sendJson(res, 401, { error: 'Sign in with a host code for this trail.' });
    return null;
  }
  return { host, trail };
}

function progressBody(trail) {
  const rows = [];
  let pickups = 0;
  let misses = 0;
  let solves = 0;
  for (const player of players.values()) {
    if (player.trailId !== trail.id) continue;
    const state = trailStatus(trail, player);
    if (state.solved) solves += 1;
    pickups += player.pickups;
    misses += player.misses;
    rows.push({
      nickname: player.nickname,
      pickups: player.pickups,
      letterQuota: trail.letterQuota,
      still: Math.max(0, trail.letterQuota - player.pickups),
      misses: player.misses,
      missLimit: trail.missLimit,
      unlocked: state.unlocked,
      solved: state.solved,
      status: state.status,
      held: state.known.ordered,
    });
  }
  return {
    trailId: trail.id,
    players: rows,
    pins: trail.pins.map((pin) => {
      const row = { id: pin.id, lat: pin.lat, lng: pin.lng, radiusM: pin.radiusM };
      if (pin.place) row.place = pin.place;
      return row;
    }),
    coAdmins: trail.coAdmins.map((admin) => ({ coAdminId: admin.coAdminId, email: admin.email })),
    counts: {
      players: rows.length,
      pickups,
      solves,
      misses,
    },
  };
}

function getSession(req, res) {
  const token = headerToken(req, 'x-host-token');
  const host = token ? hosts.get(token) : undefined;
  const trail = host ? trails.get(host.trailId) : undefined;
  if (!host || !trail) {
    return sendJson(res, 401, { error: 'That host code does not match a trail.' });
  }
  sendJson(res, 200, { trailId: host.trailId, role: host.role, email: host.email });
}

function getProgress(req, res, url) {
  const trailId = url.searchParams.get('trailId')?.trim() || '';
  if (!trailId) return sendJson(res, 400, { error: 'Name the trail.' });
  const session = requireHost(req, res, trailId);
  if (!session) return;
  sendJson(res, 200, progressBody(session.trail));
}

async function createCoAdmin(req, res) {
  const body = await readJson(req);
  const trailId = typeof body.trailId === 'string' ? body.trailId.trim() : '';
  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
  if (!trailId) return sendJson(res, 400, { error: 'Name the trail.' });
  const session = requireHost(req, res, trailId);
  if (!session) return;
  if (!email || email.length > 120 || !EMAIL_RE.test(email)) {
    return sendJson(res, 400, { error: 'Enter an email address for the co-parent.' });
  }
  const existing = session.trail.coAdmins.find((admin) => admin.email === email);
  if (existing) {
    return sendJson(res, 409, { error: 'That co-parent is already on this trail.' });
  }
  if (session.trail.coAdmins.length >= 20) {
    return sendJson(res, 422, { error: 'This trail already has enough co-parents.' });
  }
  const coAdminId = mintId();
  const coAdminToken = mintId();
  session.trail.coAdmins.push({ coAdminId, email });
  hosts.set(coAdminToken, {
    trailId,
    role: 'co-admin',
    email,
  });
  sendJson(res, 201, { coAdminId, coAdminToken });
}

async function addPin(req, res) {
  const body = await readJson(req);
  const trailId = typeof body.trailId === 'string' ? body.trailId.trim() : '';
  if (!trailId) return sendJson(res, 400, { error: 'Name the trail.' });
  const session = requireHost(req, res, trailId);
  if (!session) return;
  const fields = parsePinFields(body);
  if (fields.error) return sendJson(res, 400, { error: fields.error });
  if (placeRevealsSecret(fields.place, session.trail.phrase) || placeRevealsSecret(fields.place, session.trail.prize)) {
    return sendJson(res, 400, { error: 'Name the place without the hidden words.' });
  }
  if (session.trail.pins.length >= 100) {
    return sendJson(res, 422, { error: 'This trail already has enough pins.' });
  }
  const pin = {
    id: mintId(),
    letter: fields.letter,
    lat: fields.lat,
    lng: fields.lng,
    radiusM: fields.radiusM,
    place: fields.place,
  };
  session.trail.pins.push(pin);
  sendJson(res, 201, { pinId: pin.id });
}

async function setPinRadius(req, res) {
  const body = await readJson(req);
  const trailId = typeof body.trailId === 'string' ? body.trailId.trim() : '';
  const pinId = typeof body.pinId === 'string' ? body.pinId.trim() : '';
  if (!trailId) return sendJson(res, 400, { error: 'Name the trail.' });
  if (!pinId) return sendJson(res, 400, { error: 'Name the circle.' });
  const session = requireHost(req, res, trailId);
  if (!session) return;
  const radiusM = body.radiusM;
  if (typeof radiusM !== 'number' || !Number.isFinite(radiusM) || radiusM < 0 || radiusM > 100000) {
    return sendJson(res, 400, { error: 'Radius must be a distance in meters.' });
  }
  const pin = session.trail.pins.find((item) => item.id === pinId);
  if (!pin) return sendJson(res, 404, { error: 'That circle is not on this trail.' });
  pin.radiusM = radiusM;
  sendJson(res, 200, { pinId: pin.id, radiusM: pin.radiusM });
}

async function movePin(req, res) {
  const body = await readJson(req);
  const trailId = typeof body.trailId === 'string' ? body.trailId.trim() : '';
  const pinId = typeof body.pinId === 'string' ? body.pinId.trim() : '';
  if (!trailId) return sendJson(res, 400, { error: 'Name the trail.' });
  if (!pinId) return sendJson(res, 400, { error: 'Name the circle.' });
  const session = requireHost(req, res, trailId);
  if (!session) return;
  const lat = body.lat;
  const lng = body.lng;
  if (typeof lat !== 'number' || !Number.isFinite(lat) || lat < -90 || lat > 90) {
    return sendJson(res, 400, { error: 'Latitude must be between -90 and 90.' });
  }
  if (typeof lng !== 'number' || !Number.isFinite(lng) || lng < -180 || lng > 180) {
    return sendJson(res, 400, { error: 'Longitude must be between -180 and 180.' });
  }
  const pin = session.trail.pins.find((item) => item.id === pinId);
  if (!pin) return sendJson(res, 404, { error: 'That circle is not on this trail.' });
  pin.lat = lat;
  pin.lng = lng;
  sendJson(res, 200, { pinId: pin.id, lat: pin.lat, lng: pin.lng });
}

async function createTrail(req, res) {
  const body = await readJson(req);
  const parsed = parseTrail(body);
  if (parsed.error) return sendJson(res, 400, { error: parsed.error });
  const trailId = mintId();
  const inviteToken = mintId();
  const hostToken = mintId();
  trails.set(trailId, {
    id: trailId,
    phrase: parsed.phrase,
    prize: parsed.prize,
    keeperEmail: parsed.keeperEmail,
    letterQuota: parsed.letterQuota,
    missLimit: parsed.missLimit,
    pins: parsed.pins,
    weekdays: parsed.weekdays,
    dailyQueue: parsed.dailyQueue,
    coAdmins: [],
  });
  invites.set(inviteToken, trailId);
  hosts.set(hostToken, {
    trailId,
    role: 'owner',
    email: null,
  });
  sendJson(res, 201, { trailId, inviteToken, hostToken });
}

function nicknameKey(value) {
  return collapseSpaces(value).toLowerCase();
}

// A nickname match inside 48 hours and a correct return code refresh the same session.
function sendReturning(res, player, now) {
  player.boundAt = now;
  player.expiresAt = now + SESSION_MS;
  player.recoveryCode = '';
  sendJson(res, 200, { playerToken: player.token, returning: true, nickname: player.nickname });
}

function findPlayerByNickname(trailId, nickname) {
  const key = nicknameKey(nickname);
  for (const player of players.values()) {
    if (player.trailId === trailId && nicknameKey(player.nickname) === key) return player;
  }
  return undefined;
}

async function joinTrail(req, res) {
  const body = await readJson(req);
  const inviteToken = typeof body.inviteToken === 'string' ? body.inviteToken.trim() : '';
  const nickname = typeof body.nickname === 'string' ? collapseSpaces(body.nickname) : '';
  const trailId = invites.get(inviteToken);
  const trail = trailId ? trails.get(trailId) : undefined;
  if (!trail) {
    return sendJson(res, 404, { error: 'That invite does not match a trail.' });
  }
  if (!nickname || nickname.length > 40) {
    return sendJson(res, 400, { error: 'Use a nickname of 40 characters or fewer.' });
  }
  const now = nowMs(req);
  // The invite is the account. Within 48 hours the same nickname is the same player.
  // After that, only the return code for the parent email binds them again.
  let returning = findPlayerByNickname(trailId, nickname);
  if (returning && forgetIfExpired(returning, now)) returning = undefined;
  if (returning) {
    const code = typeof body.code === 'string' ? body.code.trim() : '';
    if (now - returning.boundAt <= REBIND_MS) return sendReturning(res, returning, now);
    if (!trail.keeperEmail) {
      return sendJson(res, 422, { error: 'Ask the host to add a parent email before a return code can be read.' });
    }
    if (!code) {
      let next = digitString(6);
      if (next === returning.recoveryCode) next = digitString(6);
      returning.recoveryCode = next;
      return sendJson(res, 409, { recovery: true, hint: maskEmail(trail.keeperEmail) });
    }
    if (code !== returning.recoveryCode) {
      return sendJson(res, 422, { error: 'That return code does not match.' });
    }
    return sendReturning(res, returning, now);
  }
  const playerToken = mintId();
  players.set(playerToken, {
    token: playerToken,
    trailId,
    nickname,
    claimedPinIds: new Set(),
    collected: [],
    guessed: [],
    wrong: [],
    misses: 0,
    pickups: 0,
    dailyDays: [],
    dailyIndex: 0,
    boundAt: now,
    expiresAt: now + SESSION_MS,
    recoveryCode: '',
  });
  sendJson(res, 201, { playerToken });
}

async function readRecovery(req, res) {
  const body = await readJson(req);
  const trailId = typeof body.trailId === 'string' ? body.trailId.trim() : '';
  const nickname = typeof body.nickname === 'string' ? collapseSpaces(body.nickname) : '';
  if (!trailId) return sendJson(res, 400, { error: 'Name the trail.' });
  const session = requireHost(req, res, trailId);
  if (!session) return;
  if (!nickname) return sendJson(res, 400, { error: 'Name the player.' });
  const now = nowMs(req);
  let player = findPlayerByNickname(trailId, nickname);
  if (player && forgetIfExpired(player, now)) player = undefined;
  if (!player) return sendJson(res, 404, { error: 'That nickname is not on this trail.' });
  if (!player.recoveryCode) return sendJson(res, 404, { error: 'No return code is waiting.' });
  // The code is for the host to read aloud. It is not mailed, and it is not on the roster.
  sendJson(res, 200, { code: player.recoveryCode });
}

function getBoard(req, res) {
  const session = requirePlayer(req, res);
  if (!session) return;
  sendJson(res, 200, snapshot(session.trail, session.player));
}

async function claimPin(req, res) {
  const body = await readJson(req);
  const session = requirePlayer(req, res);
  if (!session) return;
  const { player, trail } = session;
  const lat = body.lat;
  const lng = body.lng;
  if (typeof lat !== 'number' || typeof lng !== 'number' || !Number.isFinite(lat) || !Number.isFinite(lng)) {
    return sendJson(res, 400, { error: 'Send a latitude and a longitude.' });
  }

  const best = nearestPinWithinRadius(
    lat,
    lng,
    trail.pins.filter((pin) => !player.claimedPinIds.has(pin.id)),
  );
  if (!best) {
    return sendJson(res, 422, { claimed: false, reason: 'No open pin is within reach.' });
  }
  player.claimedPinIds.add(best.id);
  player.collected.push(best.letter);
  player.pickups += 1;
  const claimedBody = { claimed: true, letter: best.letter };
  if (best.place) claimedBody.place = best.place;
  sendJson(res, 200, claimedBody);
}

// Opening the trail and the catch-up route share one queue. A weekday pays once per player.
function grantDaily(player, trail, weekday) {
  if (typeof weekday !== 'number' || !Number.isInteger(weekday) || weekday < 0 || weekday > 6) {
    return { granted: false, reason: 'That day is not open for a letter.' };
  }
  if (!trail.weekdays.includes(weekday)) {
    return { granted: false, reason: 'That day is not open for a letter.' };
  }
  if (player.dailyDays.includes(weekday)) {
    return { granted: false, reason: 'You already took a letter on that day.' };
  }
  if (player.dailyIndex >= trail.dailyQueue.length) {
    return { granted: false, reason: 'The daily queue is empty.' };
  }
  const letter = trail.dailyQueue[player.dailyIndex];
  player.dailyIndex += 1;
  player.dailyDays.push(weekday);
  player.collected.push(letter);
  player.pickups += 1;
  return { granted: true, letter };
}

async function claimDaily(req, res) {
  const body = await readJson(req);
  const session = requirePlayer(req, res);
  if (!session) return;
  const result = grantDaily(session.player, session.trail, body.weekday);
  if (!result.granted) return sendJson(res, 422, { granted: false, reason: result.reason });
  sendJson(res, 200, { letter: result.letter });
}

async function openTrail(req, res) {
  const body = await readJson(req);
  const session = requirePlayer(req, res);
  if (!session) return;
  const daily = grantDaily(session.player, session.trail, body.weekday);
  sendJson(res, 200, {
    opened: true,
    daily,
    board: snapshot(session.trail, session.player),
  });
}

async function guessLetter(req, res) {
  const session = requirePlayer(req, res);
  if (!session) return;
  const body = await readJson(req);
  const { player, trail } = session;
  if (player.pickups < trail.letterQuota) {
    return sendJson(res, 409, { error: 'Pick up more letters before the puzzle opens.' });
  }
  const letter = normalizeLetter(typeof body.letter === 'string' ? body.letter : '');
  if (!letter) return sendJson(res, 400, { error: 'Send one letter.' });

  const known = knownLetters(player);
  const alreadySolved = player.pickups >= trail.letterQuota && covered(trail.phrase, known.seen);
  if (alreadySolved) {
    return sendJson(res, 200, {
      letter,
      correct: known.seen.has(letter),
      already: true,
      solved: true,
      misses: player.misses,
    });
  }
  if (player.misses >= trail.missLimit) {
    return sendJson(res, 422, { solved: false, misses: player.misses, failed: true });
  }
  if (known.seen.has(letter) || player.wrong.includes(letter)) {
    return sendJson(res, 200, {
      letter,
      correct: known.seen.has(letter),
      already: true,
      solved: alreadySolved,
      misses: player.misses,
    });
  }
  const inPhrase = phraseLetters(trail.phrase).has(letter);
  if (inPhrase) player.guessed.push(letter);
  else {
    player.wrong.push(letter);
    player.misses += 1;
  }
  const solved = covered(trail.phrase, knownLetters(player).seen);
  sendJson(res, 200, { letter, correct: inPhrase, already: false, solved, misses: player.misses });
}

function serveHome(res) {
  const name = productName();
  let html = fs.readFileSync(path.join(webRoot, 'index.html'), 'utf8');
  if (!html.includes(name)) html = html.replaceAll('GeoPuzzle2', name);
  sendBody(res, 200, html, 'text/html; charset=utf-8');
}

function serveFile(res, fileName, type, base = webRoot) {
  sendBody(res, 200, fs.readFileSync(path.join(base, fileName)), type);
}

// One entry owns the verb and the handler. A wrong verb still returns that verb in Allow.
const apiRoutes = new Map([
  ['GET /api/health', (_req, res) => sendJson(res, 200, { ok: true, name: productName() })],
  ['POST /api/admin/trails', createTrail],
  ['GET /api/admin/session', getSession],
  ['GET /api/admin/progress', getProgress],
  ['POST /api/admin/co-admins', createCoAdmin],
  ['POST /api/admin/pins', addPin],
  ['POST /api/admin/pins/radius', setPinRadius],
  ['POST /api/admin/pins/move', movePin],
  ['POST /api/admin/recovery', readRecovery],
  ['POST /api/play/join', joinTrail],
  ['GET /api/play/board', getBoard],
  ['POST /api/play/claim', claimPin],
  ['POST /api/play/daily', claimDaily],
  ['POST /api/play/open', openTrail],
  ['POST /api/play/guess', guessLetter],
]);

function allowedVerbs(pathname) {
  const verbs = [];
  for (const key of apiRoutes.keys()) {
    const splitAt = key.indexOf(' ');
    if (key.slice(splitAt + 1) === pathname) verbs.push(key.slice(0, splitAt));
  }
  return verbs;
}

async function handle(req, res) {
  const url = new URL(req.url || '/', 'http://127.0.0.1');
  const pathname = url.pathname;

  if (req.method === 'GET' && (pathname === '/' || pathname === '/index.html')) return serveHome(res);
  if (req.method === 'GET' && pathname === '/styles.css') {
    return serveFile(res, 'styles.css', 'text/css; charset=utf-8');
  }
  if (req.method === 'GET' && pathname === '/app.js') {
    return serveFile(res, 'app.js', 'text/javascript; charset=utf-8');
  }
  if (req.method === 'GET' && pathname === '/shared/haversine.mjs') {
    return serveFile(res, 'haversine.mjs', 'text/javascript; charset=utf-8', sharedRoot);
  }
  if (req.method === 'GET' && pathname === '/favicon.ico') {
    res.writeHead(204);
    res.end();
    return;
  }

  const handler = apiRoutes.get(`${req.method} ${pathname}`);
  if (handler) return handler(req, res, url);

  const verbs = allowedVerbs(pathname);
  if (verbs.length) {
    res.setHeader('allow', verbs.join(', '));
    return sendJson(res, 405, { error: 'Method not allowed.' });
  }
  sendJson(res, 404, { error: 'Not found.' });
}

const port = Number(process.env.PORT || 4173);
if (!Number.isInteger(port) || port <= 0 || port > 65535) {
  console.error('PORT must be a TCP port.');
  process.exit(1);
}

const server = http.createServer((req, res) => {
  handle(req, res).catch((err) => {
    const status = Number(err.status) || 500;
    if (res.headersSent) {
      res.destroy();
      return;
    }
    sendJson(res, status, { error: status === 500 ? 'Something went wrong.' : err.message });
  });
});

server.on('error', (err) => {
  console.error(err.message);
  process.exit(1);
});

// Smoke sends SIGTERM when the assertions finish. Close the port, then leave.
function shutdown() {
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 500).unref();
}
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);

server.listen(port, '127.0.0.1');
