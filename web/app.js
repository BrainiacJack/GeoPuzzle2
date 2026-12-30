import { haversineMeters, nearestPinWithinRadius } from '/shared/haversine.mjs';

const hostForm = document.querySelector('#host-form');
const pinsRoot = document.querySelector('#pins');
const pinTemplate = document.querySelector('#pin-template');
const hostError = document.querySelector('#host-error');
const hostResult = document.querySelector('#host-result');
const inviteOut = document.querySelector('#invite-out');
const inviteLink = document.querySelector('#invite-link');
const copyNote = document.querySelector('#copy-note');
const plantButton = document.querySelector('#plant');
const hostSignin = document.querySelector('#host-signin');
const hostCodeInput = document.querySelector('#host-code');
const signinError = document.querySelector('#signin-error');
const signinButton = document.querySelector('#signin');
const hostCodeOut = document.querySelector('#host-code-out');
const roster = document.querySelector('#roster');
const hostSignedIn = document.querySelector('#host-signed-in');
const progressCounts = document.querySelector('#progress-counts');
const progressEmpty = document.querySelector('#progress-empty');
const progressList = document.querySelector('#progress-list');
const progressError = document.querySelector('#progress-error');
const refreshProgressButton = document.querySelector('#refresh-progress');
const coadminForm = document.querySelector('#coadmin-form');
const coadminEmail = document.querySelector('#coadmin-email');
const coadminError = document.querySelector('#coadmin-error');
const coadminButton = document.querySelector('#invite-coadmin');
const coadminNote = document.querySelector('#coadmin-note');
const coadminCode = document.querySelector('#coadmin-code');
const copyCoadmin = document.querySelector('#copy-coadmin');
const recoveryForm = document.querySelector('#recovery-form');
const recoveryNickname = document.querySelector('#recovery-nickname');
const recoveryError = document.querySelector('#recovery-error');
const recoveryButton = document.querySelector('#read-recovery');
const recoveryNote = document.querySelector('#recovery-note');
const recoveryCode = document.querySelector('#recovery-code');
const placePinForm = document.querySelector('#place-pin-form');
const placePinButton = document.querySelector('#place-pin');
const placePinError = document.querySelector('#place-pin-error');
const placePinNote = document.querySelector('#place-pin-note');
const radiusForm = document.querySelector('#radius-form');
const radiusPin = document.querySelector('#radius-pin');
const radiusMeters = document.querySelector('#radius-meters');
const radiusError = document.querySelector('#radius-error');
const radiusButton = document.querySelector('#save-radius');
const radiusNote = document.querySelector('#radius-note');
const moveForm = document.querySelector('#move-form');
const movePin = document.querySelector('#move-pin');
const moveLat = document.querySelector('#move-lat');
const moveLng = document.querySelector('#move-lng');
const moveError = document.querySelector('#move-error');
const moveButton = document.querySelector('#save-move');
const moveNote = document.querySelector('#move-note');
const extraLetter = document.querySelector('#extra-letter');
const extraPlace = document.querySelector('#extra-place');
const extraRadius = document.querySelector('#extra-radius');
const extraLat = document.querySelector('#extra-lat');
const extraLng = document.querySelector('#extra-lng');
const returnCodeLabel = document.querySelector('#return-code-label');
const returnCodeInput = document.querySelector('#return-code');

const joinForm = document.querySelector('#join-form');
const inviteInput = document.querySelector('#invite');
const nicknameInput = document.querySelector('#nickname');
const joinError = document.querySelector('#join-error');
const joinButton = document.querySelector('#join');
const kit = document.querySelector('#kit');
const hello = document.querySelector('#hello');
const boardStatus = document.querySelector('#board-status');
const progress = document.querySelector('#progress');
const held = document.querySelector('#held');
const pinList = document.querySelector('#pin-list');
const claimForm = document.querySelector('#claim-form');
const hereLat = document.querySelector('#here-lat');
const hereLng = document.querySelector('#here-lng');
const locateButton = document.querySelector('#locate');
const pocketButton = document.querySelector('#pocket');
const pocketNote = document.querySelector('#pocket-note');
const watchButton = document.querySelector('#watch');
const watchNote = document.querySelector('#watch-note');
const letterFound = document.querySelector('#letter-found');
const letterFoundMark = document.querySelector('#letter-found-mark');
const letterFoundCopy = document.querySelector('#letter-found-copy');
const dailyForm = document.querySelector('#daily-form');
const weekdaySelect = document.querySelector('#weekday');
const dailyButton = document.querySelector('#take-daily');
const dailyNote = document.querySelector('#daily-note');
const slotsRoot = document.querySelector('#slots');
const guessBox = document.querySelector('#guess-box');
const lettersRoot = document.querySelector('#letters');
const guessNote = document.querySelector('#guess-note');
const celebration = document.querySelector('#celebration');
const celebrationCopy = document.querySelector('#celebration-copy');
const themeButton = document.querySelector('#theme');

const weekdayNames = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
let playerToken = sessionStorage.getItem('gp2-token') || '';
let nickname = sessionStorage.getItem('gp2-name') || '';
let hostToken = sessionStorage.getItem('gp2-host-token') || '';
let here = null;
let latestBoard = null;
let watchId = null;
let claimInFlight = false;
let openInFlight = false;
let cameBack = false;
let hostPins = [];

function api(method, pathname, body, token, hostToken) {
  return fetch(pathname, {
    method,
    headers: {
      'content-type': 'application/json',
      ...(token ? { 'x-player-token': token } : {}),
      ...(hostToken ? { 'x-host-token': hostToken } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  }).then(async (res) => {
    const text = await res.text();
    let data = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      data = { error: 'The server sent an unreadable answer.' };
    }
    return { status: res.status, data };
  });
}

function setBusy(button, busy, label) {
  button.disabled = busy;
  button.textContent = label;
}

function flash(node) {
  node.classList.remove('flash');
  void node.offsetWidth;
  node.classList.add('flash');
}

function addPinRow() {
  pinsRoot.append(pinTemplate.content.cloneNode(true));
  refreshRemoveButtons();
}

function refreshRemoveButtons() {
  const rows = [...pinsRoot.querySelectorAll('.pin-row')];
  for (const row of rows) {
    const button = row.querySelector('.remove-pin');
    button.hidden = rows.length === 1;
    button.onclick = () => {
      (row.closest('.pin-block') || row).remove();
      refreshRemoveButtons();
    };
  }
}

function readLetters(value) {
  const text = value.trim().toUpperCase();
  if (!text) return [];
  const letters = [];
  for (const part of text.split(/[^A-Z]+/).filter(Boolean)) letters.push(...part);
  return letters;
}

function currentTheme() {
  if (document.documentElement.dataset.theme === 'night' || document.documentElement.dataset.theme === 'paper') {
    return document.documentElement.dataset.theme;
  }
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'night' : 'paper';
}

function paintTheme() {
  const theme = currentTheme();
  themeButton.textContent = theme === 'night' ? 'Theme: Night' : 'Theme: Paper';
  themeButton.setAttribute('aria-pressed', theme === 'night' ? 'true' : 'false');
}

themeButton.addEventListener('click', () => {
  const next = currentTheme() === 'night' ? 'paper' : 'night';
  document.documentElement.dataset.theme = next;
  localStorage.setItem('gp2-theme', next);
  paintTheme();
});

const savedTheme = localStorage.getItem('gp2-theme');
if (savedTheme === 'night' || savedTheme === 'paper') document.documentElement.dataset.theme = savedTheme;
paintTheme();

document.querySelector('#add-pin').addEventListener('click', addPinRow);
addPinRow();

for (let day = 0; day < 7; day += 1) {
  const option = document.createElement('option');
  option.value = String(day);
  option.textContent = weekdayNames[day];
  if (day === new Date().getDay()) option.selected = true;
  weekdaySelect.append(option);
}

for (const letter of 'ABCDEFGHIJKLMNOPQRSTUVWXYZ') {
  const button = document.createElement('button');
  button.type = 'button';
  button.dataset.letter = letter;
  button.textContent = letter;
  lettersRoot.append(button);
}

const params = new URLSearchParams(location.search);
if (params.get('invite')) inviteInput.value = params.get('invite');
const rememberedInvite = sessionStorage.getItem('gp2-host-invite');
const rememberedTrail = sessionStorage.getItem('gp2-host-trail');
if (rememberedInvite) showInvite(rememberedInvite, rememberedTrail);

hostForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  hostError.textContent = '';
  const phrase = document.querySelector('#phrase').value.trim();
  const prize = document.querySelector('#prize-note').value.trim().replace(/\s+/g, ' ');
  const keeperEmail = document.querySelector('#keeper-email').value.trim().toLowerCase();
  const letterQuota = Number(document.querySelector('#quota').value);
  const missLimit = Number(document.querySelector('#miss-limit').value);
  const weekdays = [...hostForm.querySelectorAll('input[name="weekday"]:checked')].map((box) => Number(box.value));
  const dailyQueue = readLetters(document.querySelector('#daily').value);
  const pins = [...pinsRoot.querySelectorAll('.pin-row')].map((row) => ({
    letter: row.querySelector('[name="letter"]').value.trim().toUpperCase(),
    lat: Number(row.querySelector('[name="lat"]').value),
    lng: Number(row.querySelector('[name="lng"]').value),
    radiusM: Number(row.querySelector('[name="radius"]').value),
    place: (row.closest('.pin-block')?.querySelector('[name="place"]')?.value || '').trim(),
  }));
  if (pins.some((pin) => !/^[A-Z]$/.test(pin.letter))) {
    hostError.textContent = 'Each pin needs one letter.';
    return;
  }
  setBusy(plantButton, true, 'Planting');
  const { status, data } = await api('POST', '/api/admin/trails', {
    phrase,
    prize,
    keeperEmail,
    letterQuota,
    missLimit,
    pins,
    weekdays,
    dailyQueue,
  });
  setBusy(plantButton, false, 'Plant the trail');
  if (status !== 201 || !data?.inviteToken || !data?.hostToken) {
    hostError.textContent = data?.error || 'The trail was not planted.';
    return;
  }
  document.querySelector('#phrase').value = '';
  document.querySelector('#prize-note').value = '';
  document.querySelector('#keeper-email').value = '';
  sessionStorage.setItem('gp2-host-invite', data.inviteToken);
  sessionStorage.setItem('gp2-host-trail', data.trailId);
  showInvite(data.inviteToken, data.trailId);
  hostCodeOut.textContent = data.hostToken;
  await adoptHost(data.hostToken);
});

function signedInCopy(role, email) {
  if (role === 'co-admin') {
    return email ? `Signed in as a co-parent (${email}).` : 'Signed in as a co-parent.';
  }
  return 'Signed in as the host of this trail.';
}

function showRosterShell(role, email) {
  hostSignin.hidden = true;
  roster.hidden = false;
  hostSignedIn.textContent = signedInCopy(role, email);
}

function clearCoadminReveal() {
  coadminNote.textContent = '';
  coadminCode.textContent = '';
  coadminCode.hidden = true;
  copyCoadmin.hidden = true;
}

function clearRecoveryReveal() {
  recoveryError.textContent = '';
  recoveryNote.textContent = '';
  recoveryCode.textContent = '';
  recoveryCode.hidden = true;
}

function clearPlacePin() {
  placePinError.textContent = '';
  placePinNote.textContent = '';
}

function circleLabel(pin, index) {
  const place = typeof pin.place === 'string' && pin.place.trim() ? pin.place.trim() : '';
  const where = place || `Circle ${index + 1}`;
  const radius = Number(pin.radiusM);
  const meters = Number.isFinite(radius) ? `${radius} meters` : 'radius not set';
  return `${where}, ${meters}`;
}

function fillCircleSelect(select, previous) {
  select.replaceChildren();
  if (!hostPins.length) {
    const option = document.createElement('option');
    option.value = '';
    option.textContent = 'No circles yet';
    select.append(option);
    select.disabled = true;
    return '';
  }
  select.disabled = false;
  hostPins.forEach((pin, index) => {
    const option = document.createElement('option');
    option.value = pin.id;
    option.textContent = circleLabel(pin, index);
    select.append(option);
  });
  const keep = hostPins.find((pin) => pin.id === previous);
  select.value = keep ? keep.id : hostPins[0].id;
  return select.value;
}

function renderCircles(pins) {
  hostPins = Array.isArray(pins) ? pins : [];
  const empty = hostPins.length === 0;
  const radiusId = fillCircleSelect(radiusPin, radiusPin.value);
  radiusMeters.disabled = empty;
  radiusButton.disabled = empty;
  if (empty) radiusMeters.value = '';
  else if (document.activeElement !== radiusMeters) {
    const selected = hostPins.find((pin) => pin.id === radiusId);
    if (selected) radiusMeters.value = String(selected.radiusM);
  }
  const movedId = fillCircleSelect(movePin, movePin.value);
  moveLat.disabled = empty;
  moveLng.disabled = empty;
  moveButton.disabled = empty;
  if (empty) {
    moveLat.value = '';
    moveLng.value = '';
  } else if (document.activeElement !== moveLat && document.activeElement !== moveLng) {
    const selected = hostPins.find((pin) => pin.id === movedId);
    if (selected) {
      moveLat.value = String(selected.lat);
      moveLng.value = String(selected.lng);
    }
  }
}

function clearRadiusReveal() {
  radiusError.textContent = '';
  radiusNote.textContent = '';
  moveError.textContent = '';
  moveNote.textContent = '';
  renderCircles([]);
}

function renderProgress(data) {
  const players = Array.isArray(data?.players) ? data.players : [];
  const counts = data?.counts || {};
  const playersCount = Number(counts.players) || 0;
  const pickups = Number(counts.pickups) || 0;
  const solves = Number(counts.solves) || 0;
  const misses = Number(counts.misses) || 0;
  const word = (count, singular, plural) => `${count} ${count === 1 ? singular : plural}`;
  progressCounts.textContent = `${word(playersCount, 'player', 'players')}. ${word(pickups, 'letter', 'letters')} pocketed. ${solves} solved. ${word(misses, 'miss', 'misses')}.`;
  progressList.replaceChildren();
  progressEmpty.hidden = players.length > 0;
  progressEmpty.textContent = players.length ? '' : 'No one has joined this trail yet.';
  for (const player of players) {
    const item = document.createElement('li');
    const who = document.createElement('p');
    who.className = 'who';
    who.textContent = player.nickname || 'Player';
    const status = document.createElement('p');
    status.className = 'status';
    status.textContent = player.status || (player.unlocked ? 'Open' : 'Locked');
    const pocket = document.createElement('p');
    const still = Number(player.still) || 0;
    pocket.textContent = player.solved
      ? 'Every letter is in place.'
      : `${player.pickups} of ${player.letterQuota} letters pocketed. ${still} still to pocket.`;
    const misses = document.createElement('p');
    misses.textContent = `Misses: ${player.misses} of ${player.missLimit}.`;
    const heldLine = document.createElement('p');
    heldLine.textContent = player.held?.length
      ? `Pocketed letters: ${player.held.join(' ')}`
      : 'Nothing pocketed yet.';
    item.append(who, status, pocket, misses, heldLine);
    progressList.append(item);
  }
  renderCircles(data?.pins);
}

async function loadProgress() {
  if (!hostToken) return;
  progressError.textContent = '';
  const { status, data } = await api('GET', '/api/admin/progress?trailId=' + encodeURIComponent(sessionStorage.getItem('gp2-host-trail') || ''), undefined, undefined, hostToken);
  if (status === 401) return dropHost('That host code is no longer signed in.');
  if (status !== 200 || !data) {
    progressError.textContent = data?.error || 'Progress did not load.';
    return;
  }
  renderProgress(data);
}

async function adoptHost(token) {
  signinError.textContent = '';
  const { status, data } = await api('GET', '/api/admin/session', undefined, undefined, token);
  if (status !== 200 || !data?.trailId) {
    signinError.textContent = data?.error || 'That host code did not match a trail.';
    return false;
  }
  hostToken = token;
  const hostRole = data.role || 'owner';
  sessionStorage.setItem('gp2-host-token', hostToken);
  sessionStorage.setItem('gp2-host-trail', data.trailId);
  showRosterShell(hostRole, data.email);
  clearCoadminReveal();
  clearRecoveryReveal();
  clearPlacePin();
  clearRadiusReveal();
  await loadProgress();
  return true;
}

function dropHost(message) {
  hostToken = '';
  sessionStorage.removeItem('gp2-host-token');
  clearRecoveryReveal();
  clearPlacePin();
  clearRadiusReveal();
  roster.hidden = true;
  hostSignin.hidden = false;
  if (message) signinError.textContent = message;
}

hostSignin.addEventListener('submit', async (event) => {
  event.preventDefault();
  signinError.textContent = '';
  if (!hostCodeInput.value.trim()) {
    signinError.textContent = 'Enter the host code.';
    return;
  }
  setBusy(signinButton, true, 'Signing in');
  const ok = await adoptHost(hostCodeInput.value.trim());
  setBusy(signinButton, false, 'Sign in');
  if (ok) {
    hostCodeInput.value = '';
    roster.querySelector('#roster-title')?.focus?.();
  }
});

document.querySelector('#signout').addEventListener('click', () => {
  dropHost('');
  signinError.textContent = '';
  hostCodeInput.focus();
});

refreshProgressButton.addEventListener('click', () => {
  setBusy(refreshProgressButton, true, 'Refreshing');
  loadProgress().finally(() => setBusy(refreshProgressButton, false, 'Refresh progress'));
});

coadminForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  coadminError.textContent = '';
  const email = coadminEmail.value.trim();
  if (!/^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/i.test(email)) {
    coadminError.textContent = 'Enter an email address for the co-parent.';
    return;
  }
  coadminNote.textContent = '';
  const trailId = sessionStorage.getItem('gp2-host-trail') || '';
  setBusy(coadminButton, true, 'Inviting');
  const { status, data } = await api('POST', '/api/admin/co-admins', {
    trailId,
    email,
  }, undefined, hostToken);
  setBusy(coadminButton, false, 'Invite a co-parent');
  if (status === 401) return dropHost('That host code is no longer signed in.');
  if (status !== 201 || !data?.coAdminToken) {
    coadminError.textContent = data?.error || 'The co-parent was not added.';
    coadminCode.hidden = true;
    copyCoadmin.hidden = true;
    return;
  }
  coadminEmail.value = '';
  coadminNote.textContent = 'Co-parent added. Give them this host code. It is not the kids’ invite.';
  coadminCode.textContent = data.coAdminToken;
  coadminCode.hidden = false;
  copyCoadmin.hidden = false;
  flash(coadminNote);
  await loadProgress();
});

recoveryForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  recoveryError.textContent = '';
  recoveryNote.textContent = '';
  const nickname = recoveryNickname.value.trim().replace(/\s+/g, ' ');
  if (!nickname) {
    recoveryError.textContent = 'Name the player.';
    return;
  }
  const trailId = sessionStorage.getItem('gp2-host-trail') || '';
  setBusy(recoveryButton, true, 'Reading');
  const { status, data } = await api('POST', '/api/admin/recovery', { trailId, nickname }, undefined, hostToken);
  setBusy(recoveryButton, false, 'Read the return code');
  if (status === 401) return dropHost('That host code is no longer signed in.');
  if (status !== 200 || !data?.code) {
    recoveryCode.hidden = true;
    recoveryCode.textContent = '';
    recoveryError.textContent = data?.error || 'No return code is waiting.';
    return;
  }
  recoveryNickname.value = '';
  recoveryNote.textContent = `Return code for ${nickname}. Say it to them. It is not mailed.`;
  recoveryCode.textContent = data.code;
  recoveryCode.hidden = false;
  flash(recoveryNote);
});

placePinForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  placePinError.textContent = '';
  placePinNote.textContent = '';
  const letter = extraLetter.value.trim().toUpperCase();
  const place = extraPlace.value.trim();
  const lat = Number(extraLat.value);
  const lng = Number(extraLng.value);
  const radiusM = Number(extraRadius.value);
  if (!/^[A-Z]$/.test(letter)) {
    placePinError.textContent = 'Each pin needs one letter.';
    return;
  }
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || !Number.isFinite(radiusM)) {
    placePinError.textContent = 'Enter a latitude, a longitude, and a radius.';
    return;
  }
  const trailId = sessionStorage.getItem('gp2-host-trail') || '';
  setBusy(placePinButton, true, 'Adding');
  const { status, data } = await api('POST', '/api/admin/pins', {
    trailId,
    letter,
    place,
    lat,
    lng,
    radiusM,
  }, undefined, hostToken);
  setBusy(placePinButton, false, 'Add a pin');
  if (status === 401) return dropHost('That host code is no longer signed in.');
  if (status !== 201 || !data?.pinId) {
    placePinError.textContent = data?.error || 'The pin was not added.';
    return;
  }
  extraLetter.value = '';
  extraPlace.value = '';
  extraLat.value = '';
  extraLng.value = '';
  extraRadius.value = '80';
  placePinNote.textContent = 'Pin added. It starts unclaimed.';
  flash(placePinNote);
  await loadProgress();
});

radiusPin.addEventListener('change', () => {
  const pin = hostPins.find((item) => item.id === radiusPin.value);
  if (!pin) return;
  radiusMeters.value = String(pin.radiusM);
  radiusError.textContent = '';
});

radiusForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  radiusError.textContent = '';
  radiusNote.textContent = '';
  const pinId = radiusPin.value.trim();
  const radiusM = Number(radiusMeters.value);
  if (!pinId) {
    radiusError.textContent = 'Choose a circle.';
    return;
  }
  if (!Number.isFinite(radiusM)) {
    radiusError.textContent = 'Enter a radius in meters.';
    return;
  }
  const trailId = sessionStorage.getItem('gp2-host-trail') || '';
  setBusy(radiusButton, true, 'Saving');
  const { status, data } = await api('POST', '/api/admin/pins/radius', {
    trailId,
    pinId,
    radiusM,
  }, undefined, hostToken);
  setBusy(radiusButton, false, 'Save the radius');
  if (status === 401) return dropHost('That host code is no longer signed in.');
  if (status !== 200 || data?.radiusM !== radiusM || data?.pinId !== pinId) {
    radiusError.textContent = data?.error || 'The radius was not saved.';
    return;
  }
  radiusNote.textContent = `Saved. Players must stand within ${data.radiusM} meters. The letter stays folded.`;
  flash(radiusNote);
  await loadProgress();
});

movePin.addEventListener('change', () => {
  const pin = hostPins.find((item) => item.id === movePin.value);
  if (!pin) return;
  moveLat.value = String(pin.lat);
  moveLng.value = String(pin.lng);
  moveError.textContent = '';
});

moveForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  moveError.textContent = '';
  moveNote.textContent = '';
  const pinId = movePin.value.trim();
  const latText = moveLat.value.trim();
  const lngText = moveLng.value.trim();
  if (!pinId) {
    moveError.textContent = 'Choose a circle.';
    return;
  }
  if (!latText || !lngText) {
    moveError.textContent = 'Enter a latitude and a longitude.';
    return;
  }
  const lat = Number(latText);
  const lng = Number(lngText);
  if (!Number.isFinite(lat) || lat < -90 || lat > 90 || !Number.isFinite(lng) || lng < -180 || lng > 180) {
    moveError.textContent = 'Latitude must be between -90 and 90, and longitude between -180 and 180.';
    return;
  }
  const trailId = sessionStorage.getItem('gp2-host-trail') || '';
  setBusy(moveButton, true, 'Saving');
  const { status, data } = await api('POST', '/api/admin/pins/move', {
    trailId,
    pinId,
    lat,
    lng,
  }, undefined, hostToken);
  setBusy(moveButton, false, 'Save the spot');
  if (status === 401) return dropHost('That host code is no longer signed in.');
  if (status !== 200 || data?.pinId !== pinId || data?.lat !== lat || data?.lng !== lng) {
    moveError.textContent = data?.error || 'The spot was not saved.';
    return;
  }
  moveNote.textContent = `Saved. The circle now stands at ${data.lat}, ${data.lng}. The letter stays folded.`;
  flash(moveNote);
  await loadProgress();
});

document.querySelector('#copy-host').addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText(hostCodeOut.textContent || '');
    copyNote.textContent = 'Host code copied.';
  } catch {
    copyNote.textContent = 'Select the host code and copy it by hand.';
  }
});

copyCoadmin.addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText(coadminCode.textContent || '');
    coadminNote.textContent = 'Co-parent code copied.';
  } catch {
    coadminNote.textContent = 'Select the co-parent code and copy it by hand.';
  }
});

function showInvite(inviteToken, trailId) {
  inviteOut.textContent = inviteToken;
  const url = new URL(location.href);
  url.search = `?invite=${encodeURIComponent(inviteToken)}`;
  url.hash = 'player';
  inviteLink.href = url.pathname + url.search + url.hash;
  inviteLink.textContent = 'Open the field kit with this invite';
  hostResult.hidden = false;
  if (!inviteInput.value) inviteInput.value = inviteToken;
  copyNote.textContent = trailId ? 'Invite ready to share.' : '';
}

document.querySelector('#copy-invite').addEventListener('click', async () => {
  const token = inviteOut.textContent || '';
  try {
    await navigator.clipboard.writeText(token);
    copyNote.textContent = 'Invite copied.';
  } catch {
    copyNote.textContent = 'Select the invite and copy it by hand.';
  }
});

joinForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  joinError.textContent = '';
  setBusy(joinButton, true, 'Joining');
  const joinBody = {
    inviteToken: inviteInput.value.trim(),
    nickname: nicknameInput.value.trim(),
  };
  const typedCode = returnCodeInput.value.trim();
  if (!returnCodeLabel.hidden && typedCode) joinBody.code = typedCode;
  const { status, data } = await api('POST', '/api/play/join', joinBody);
  setBusy(joinButton, false, 'Join the trail');
  if (status === 409 && data?.recovery) {
    stopWatch();
    kit.hidden = true;
    returnCodeLabel.hidden = false;
    joinError.textContent = data.hint
      ? `It has been more than 48 hours. Ask the parent for a return code for ${data.hint}.`
      : 'It has been more than 48 hours. Ask the parent for a return code.';
    returnCodeInput.focus();
    return;
  }
  if ((status !== 201 && status !== 200) || !data?.playerToken) {
    stopWatch();
    kit.hidden = true;
    joinError.textContent = data?.error || 'The invite did not work.';
    return;
  }
  returnCodeLabel.hidden = true;
  returnCodeInput.value = '';
  playerToken = data.playerToken;
  cameBack = data.returning === true;
  nickname = typeof data.nickname === 'string' && data.nickname.trim()
    ? data.nickname.trim()
    : nicknameInput.value.trim().replace(/\s+/g, ' ');
  sessionStorage.setItem('gp2-token', playerToken);
  sessionStorage.setItem('gp2-name', nickname);
  await refresh();
  await openTrail();
});

function rememberHere(lat, lng) {
  here = { lat, lng };
  hereLat.value = String(lat);
  hereLng.value = String(lng);
  if (latestBoard) renderBoard(latestBoard);
}

function showLetterFound(letter, sentence) {
  letterFoundMark.textContent = letter;
  letterFoundCopy.textContent = sentence;
  letterFound.hidden = false;
  flash(letterFound);
}

function claimSentence(data, walked) {
  if (data?.place) return `You unlocked ${data.place}. The letter is ${data.letter}.`;
  return walked
    ? `You walked into a pin. The letter is ${data.letter}.`
    : `Pocketed the letter ${data.letter}.`;
}

function stopWatch() {
  if (watchId !== null && navigator.geolocation) navigator.geolocation.clearWatch(watchId);
  watchId = null;
  watchButton.setAttribute('aria-pressed', 'false');
  watchButton.textContent = 'Watch this walk';
}

function startWatch() {
  if (!navigator.geolocation) {
    watchNote.textContent = 'This browser has no location service. Type the latitude and longitude.';
    return;
  }
  if (watchId !== null) {
    stopWatch();
    watchNote.textContent = 'Stopped watching this walk.';
    return;
  }
  watchButton.setAttribute('aria-pressed', 'true');
  watchButton.textContent = 'Stop watching';
  watchNote.textContent = 'Watching this walk. A pin pockets itself when you enter it.';
  watchId = navigator.geolocation.watchPosition((position) => {
    rememberHere(position.coords.latitude, position.coords.longitude);
    pocketIfInside().catch(() => {});
  }, () => {
    stopWatch();
    watchNote.textContent = 'Location was blocked. Type the latitude and longitude.';
  }, { enableHighAccuracy: true, maximumAge: 5000, timeout: 10000 });
}

async function pocketIfInside(options = {}) {
  if (!playerToken || !here || claimInFlight || watchId === null || !latestBoard) return;
  const best = nearestPinWithinRadius(
    here.lat,
    here.lng,
    (latestBoard.pins || []).filter((pin) => !pin.claimed),
  );
  if (!best) {
    if (!options.quietIfEmpty) {
      watchNote.textContent = 'Watching this walk. No open pin is within reach.';
    }
    return;
  }
  claimInFlight = true;
  let followUp = false;
  try {
    const { status, data } = await api('POST', '/api/play/claim', { lat: here.lat, lng: here.lng }, playerToken);
    if (status === 401) {
      dropSession();
      return;
    }
    if (status === 200 && data?.claimed) {
      const sentence = claimSentence(data, true);
      watchNote.textContent = sentence;
      pocketNote.textContent = sentence;
      showLetterFound(data.letter, sentence);
      await refresh();
      const stillOpen = (latestBoard?.pins || []).some((pin) => pin.id === best.id && !pin.claimed);
      followUp = !stillOpen && watchId !== null;
    } else if (watchId !== null) {
      watchNote.textContent = data?.reason || 'Watching this walk. No open pin is within reach.';
    }
  } finally {
    claimInFlight = false;
  }
  if (followUp) await pocketIfInside({ quietIfEmpty: true });
}

locateButton.addEventListener('click', () => {
  if (!navigator.geolocation) {
    pocketNote.textContent = 'This browser has no location service. Type the latitude and longitude.';
    return;
  }
  setBusy(locateButton, true, 'Finding you');
  navigator.geolocation.getCurrentPosition((position) => {
    rememberHere(position.coords.latitude, position.coords.longitude);
    setBusy(locateButton, false, "Use this phone's location");
    pocketNote.textContent = watchId === null
      ? 'Location filled in. Pocket the letter if you are standing on a pin.'
      : 'Location filled in. The walk is still being watched.';
  }, () => {
    setBusy(locateButton, false, "Use this phone's location");
    pocketNote.textContent = 'Location was blocked. Type the latitude and longitude.';
  }, { enableHighAccuracy: true, maximumAge: 10000, timeout: 10000 });
});

watchButton.addEventListener('click', startWatch);

claimForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  const lat = Number(hereLat.value);
  const lng = Number(hereLng.value);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
    pocketNote.textContent = 'Enter a latitude and a longitude.';
    return;
  }
  rememberHere(lat, lng);
  setBusy(pocketButton, true, 'Checking the spot');
  const { status, data } = await api('POST', '/api/play/claim', { lat, lng }, playerToken);
  setBusy(pocketButton, false, 'Pocket the letter');
  if (status === 401) return dropSession();
  if (status === 200 && data?.claimed) {
    const sentence = claimSentence(data, false);
    pocketNote.textContent = sentence;
    showLetterFound(data.letter, sentence);
    flash(pocketNote);
  } else {
    pocketNote.textContent = data?.reason || 'No open pin is within reach.';
  }
  await refresh();
});

dailyForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  setBusy(dailyButton, true, 'Taking the letter');
  const { status, data } = await api('POST', '/api/play/daily', { weekday: Number(weekdaySelect.value) }, playerToken);
  setBusy(dailyButton, false, 'Take the daily letter');
  if (status === 401) return dropSession();
  if (status === 200 && data?.letter) {
    const sentence = `Today's letter is ${data.letter}.`;
    dailyNote.textContent = sentence;
    showLetterFound(data.letter, sentence);
    flash(dailyNote);
  } else {
    dailyNote.textContent = data?.reason || 'No daily letter on that day.';
  }
  await refresh();
});

lettersRoot.addEventListener('click', async (event) => {
  const button = event.target.closest('button[data-letter]');
  if (!button || button.disabled) return;
  button.disabled = true;
  const { status, data } = await api('POST', '/api/play/guess', { letter: button.dataset.letter }, playerToken);
  if (status === 401) return dropSession();
  if (status === 200 && data?.correct) guessNote.textContent = `${data.letter} fits.`;
  else if (status === 200) guessNote.textContent = `${button.dataset.letter} is a miss.`;
  else guessNote.textContent = data?.error || 'That guess was not accepted.';
  await refresh();
});

function dropSession() {
  stopWatch();
  claimInFlight = false;
  playerToken = '';
  cameBack = false;
  latestBoard = null;
  sessionStorage.removeItem('gp2-token');
  kit.hidden = true;
  joinError.textContent = 'That session is gone. Join again with the invite.';
}

function renderBoard(board) {
  latestBoard = board;
  kit.hidden = false;
  hello.textContent = nickname
    ? (cameBack ? `Welcome back, ${nickname}. Your letters are still in your pocket.` : `Hello, ${nickname}.`)
    : 'Hello.';
  boardStatus.textContent = board.status || (board.unlocked ? 'Open' : 'Locked');
  const still = Number(board.still) || 0;
  if (board.solved) progress.textContent = 'Every letter is in place.';
  else if (!board.unlocked) {
    progress.textContent = still === 1
      ? '1 letter still to pocket.'
      : `${still} letters still to pocket.`;
  } else progress.textContent = 'The notebook is open. Guess the remaining letters.';
  progress.textContent += ` Misses: ${board.misses} of ${board.missLimit}.`;

  held.textContent = board.held?.length
    ? `Pocketed letters: ${board.held.join(' ')}`
    : 'Nothing pocketed yet.';

  pinList.replaceChildren();
  const pins = board.pins || [];
  if (!pins.length) {
    const item = document.createElement('li');
    item.textContent = 'No map pins. Daily letters are the only pockets.';
    pinList.append(item);
  }
  pins.forEach((pin, index) => {
    const item = document.createElement('li');
    const place = typeof pin.place === 'string' && pin.place.trim() ? pin.place.trim() : '';
    let text = place
      ? `${place}. ${pin.claimed ? `Pocketed ${pin.letter}` : 'Not pocketed'}.`
      : `Pin ${index + 1}. ${pin.claimed ? `Pocketed ${pin.letter}` : 'Not pocketed'}.`;
    if (here && Number.isFinite(pin.lat) && Number.isFinite(pin.lng)) {
      const meters = Math.round(haversineMeters(here.lat, here.lng, pin.lat, pin.lng));
      text += ` About ${meters} meters from you.`;
    }
    item.textContent = text;
    const link = document.createElement('a');
    link.href = `https://www.openstreetmap.org/?mlat=${encodeURIComponent(pin.lat)}&mlon=${encodeURIComponent(pin.lng)}#map=18/${pin.lat}/${pin.lng}`;
    link.target = '_blank';
    link.rel = 'noreferrer';
    link.textContent = place ? `Open the map for ${place}` : 'Open the map';
    item.append(' ', link);
    pinList.append(item);
  });

  const open = board.unlocked === true && board.solved !== true && board.status !== 'Out of misses';
  guessBox.disabled = !open;
  slotsRoot.replaceChildren();
  if (board.unlocked && Array.isArray(board.slots)) {
    const letterSlots = board.slots.filter((slot) => slot.kind === 'letter');
    const revealedCount = letterSlots.filter((slot) => slot.revealed).length;
    slotsRoot.setAttribute('aria-hidden', 'false');
    slotsRoot.setAttribute('aria-label', `${revealedCount} of ${letterSlots.length} letters filled`);
    for (const slot of board.slots) {
      const mark = document.createElement('span');
      mark.className = slot.kind === 'gap' ? 'slot gap' : 'slot';
      mark.textContent = slot.kind === 'gap' ? slot.ch : (slot.revealed ? slot.ch : '');
      if (slot.kind === 'letter' && !slot.revealed) {
        mark.setAttribute('role', 'img');
        mark.setAttribute('aria-label', 'blank');
      }
      slotsRoot.append(mark);
    }
  } else {
    slotsRoot.setAttribute('aria-hidden', 'true');
  }

  const used = new Set([...(board.held || []), ...(board.wrong || [])]);
  for (const button of lettersRoot.querySelectorAll('button')) {
    button.disabled = !open || used.has(button.dataset.letter);
  }

  const showCelebration = board.solved === true;
  const celebrationWasHidden = celebration.hidden;
  celebrationCopy.textContent = board.prize
    ? `The prize is ${board.prize}. It stays on this page.`
    : 'The word was earned. It stays on this page.';
  celebration.hidden = !showCelebration;
  if (showCelebration && celebrationWasHidden) celebration.focus();
}

async function refresh() {
  if (!playerToken) return;
  const { status, data } = await api('GET', '/api/play/board', undefined, playerToken);
  if (status === 401) return dropSession();
  if (status !== 200 || !data) {
    joinError.textContent = data?.error || 'The board did not load.';
    return;
  }
  joinError.textContent = '';
  renderBoard(data);
  if (hostToken) await loadProgress();
}

async function openTrail() {
  if (!playerToken || openInFlight) return;
  openInFlight = true;
  try {
    const { status, data } = await api('POST', '/api/play/open', { weekday: new Date().getDay() }, playerToken);
    if (status === 401) return dropSession();
    if (status !== 200 || !data?.board) return;
    if (data.daily?.granted && data.daily.letter) {
      const sentence = `You opened the trail. Today's letter is ${data.daily.letter}.`;
      dailyNote.textContent = sentence;
      showLetterFound(data.daily.letter, sentence);
    }
    renderBoard(data.board);
    if (data.daily?.granted && hostToken) await loadProgress();
  } finally {
    openInFlight = false;
  }
}

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && playerToken) {
    openTrail().catch(() => {});
  }
});

if (playerToken) {
  refresh().then(() => openTrail()).catch(() => dropSession());
}
if (hostToken) adoptHost(hostToken).catch(() => dropHost('Sign in again with the host code.'));
