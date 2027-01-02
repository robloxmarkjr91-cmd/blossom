// Mini games page: Mystery Box, Tap to Earn, Balloon Pop, and Spin the Wheel (spin.html).
// Uses firebase-init.js, shared.js and limits.js (loaded first). Each game allows 5 plays per 24 hours.
// A timed round uses its play when it starts. Closing it early pays nothing.

const GAMES = [
  {
    id: 'mystery-box', name: 'Mystery Box', icon: 'MB', cls: 'chest', kind: 'box',
    desc: 'Open a mystery box for a reward between 20 and 200 points.', range: '20 to 200 pts', chance: '3% jackpot',
    outcomes: [{ points: 20, weight: 40 }, { points: 50, weight: 30 }, { points: 100, weight: 18 }, { points: 150, weight: 9 }, { points: 200, weight: 3 }]
  },
  {
    id: 'tap-to-earn', name: 'Tap to Earn', icon: 'TE', cls: 'coin', kind: 'tap',
    desc: 'Tap the coin for 10 seconds. One point per tap, up to 100.', range: '1 per tap, max 100', chance: '10% lucky tap x3'
  },
  {
    id: 'balloon-pop', name: 'Balloon Pop', icon: 'BP', cls: 'dice', kind: 'balloon',
    desc: 'Pop as many balloons as you can in 30 seconds. Up to 100 points.', range: '5 per balloon, max 100', chance: '12% gold balloon x3'
  },
  {
    // The wheel has its own page. The prizes and odds are set in spin.html.
    id: 'spin-wheel', name: 'Spin the Wheel', icon: 'SW', cls: 'spin', kind: 'link', href: 'spin.html',
    desc: 'Spin the big wheel for a chance at up to 100 points.', range: '5 to 100 pts'
  }
];

const TAP_MS = 10000;
const BALLOON_MS = 30000;
const BALLOON_COLORS = ['#ff5c93', '#ff8fb8', '#ffd166', '#7fdcaa', '#5ec8ff', '#b47cff'];

const $ = (id) => document.getElementById(id);
const cardRefs = {};            // gameId -> { btn, bar, text, reset }
let current = null;             // game whose popup is open
let running = false;            // a round is in progress or being saved
let timers = [];

function pickOutcome(game) {
  const total = game.outcomes.reduce((sum, o) => sum + o.weight, 0);
  let roll = Math.random() * total;
  for (const o of game.outcomes) {
    roll -= o.weight;
    if (roll < 0) return o;
  }
  return game.outcomes[game.outcomes.length - 1];
}

function buildCards() {
  const wrap = $('games');
  wrap.innerHTML = '';
  GAMES.forEach((g) => {
    const card = document.createElement('article');
    card.className = `game-card ${g.cls}`;
    card.innerHTML = `
      <div class="game-top">
        <div class="game-icon">${g.icon}</div>
        <div class="game-head">
          <h3>${g.name}</h3>
          <p>${g.desc}</p>
        </div>
      </div>
      <div class="game-chips">
        <span class="chip">${g.range}</span>${g.chance ? `<span class="chip lucky">${g.chance}</span>` : ''}
        <span class="chip">${window.Limits.LIMIT} plays per 24h</span>
      </div>
      <div class="cooldown">
        <div class="cooldown-track"><span class="cooldown-fill" id="bar-${g.id}"></span></div>
        <div class="cooldown-text"><span id="text-${g.id}">Ready</span><span id="reset-${g.id}"></span></div>
      </div>
      <div class="game-foot">
        <div class="reward">Reward <b>${g.range}</b></div>
        <button class="btn btn-primary btn-sm" id="btn-${g.id}" type="button">Play</button>
      </div>`;
    wrap.appendChild(card);

    cardRefs[g.id] = { btn: $(`btn-${g.id}`), bar: $(`bar-${g.id}`), text: $(`text-${g.id}`), reset: $(`reset-${g.id}`) };
    cardRefs[g.id].btn.addEventListener('click', () => {
      if (!window.Blossom.state.discordId) return (window.location.href = 'store.html');
      if (g.kind === 'link') return (window.location.href = g.href);
      openGame(g);
    });
  });
}

function render() {
  const { Blossom, Limits } = window;
  const s = Blossom.state;
  const loggedIn = Boolean(s.discordId);
  let ready = 0;
  let total = 0;

  $('balanceBox').hidden = !loggedIn;
  $('loginLink').hidden = loggedIn;
  $('points').textContent = s.points;
  $('heroPoints').textContent = s.points;

  GAMES.forEach((g) => {
    const refs = cardRefs[g.id];
    if (!refs) return;
    const p = Limits.status(g.id);
    if (loggedIn && p.loaded && p.left > 0) { ready++; total += p.left; }

    refs.bar.style.width = `${loggedIn && p.loaded ? (p.left / Limits.LIMIT) * 100 : 100}%`;
    refs.reset.textContent = loggedIn && p.resetMs ? `Resets in ${Limits.format(p.resetMs)}` : '';

    if (!loggedIn) {
      refs.text.textContent = 'Log in to play';
      refs.btn.textContent = 'Log in';
      refs.btn.disabled = false;
    } else if (!p.loaded) {
      refs.text.textContent = 'Loading...';
      refs.btn.textContent = 'Play';
      refs.btn.disabled = true;
    } else {
      refs.text.textContent = `${p.left} of ${Limits.LIMIT} plays left`;
      refs.btn.textContent = g.kind === 'link' ? 'Open' : p.left ? 'Play' : 'No plays left';
      refs.btn.disabled = g.kind !== 'link' && !p.left;
    }
  });

  $('readyCount').textContent = loggedIn ? total : '0';
  $('status').textContent = loggedIn
    ? `${ready} of ${GAMES.length} games ready`
    : 'Log in on the store page to play.';
}

// ---------- Popup ----------
function clearTimers() {
  timers.forEach((t) => clearInterval(t));
  timers = [];
}

function closeGame() {
  clearTimers();
  running = false;
  current = null;
  $('playModal').hidden = true;
  $('playStage').innerHTML = '';
  $('playResult').textContent = '';
}

function openGame(game) {
  if (running) return;
  const p = window.Limits.status(game.id);
  if (!p.loaded) return;
  if (!p.left) return window.Blossom.toast(limitMessage(game, p.resetMs));

  current = game;
  $('playTag').textContent = game.range;
  $('playTitle').textContent = game.name;
  $('playDesc').textContent = game.desc;
  $('playResult').textContent = '';
  $('playModal').hidden = false;

  if (game.kind === 'box') startBox(game);
  if (game.kind === 'tap') startTap(game);
  if (game.kind === 'balloon') startBalloon(game);
}

const limitMessage = (game, ms) => `No ${game.name} plays left. Resets in ${window.Limits.format(ms)}.`;

function showError(game, result) {
  const msg = result.reason === 'LIMIT'
    ? limitMessage(game, result.resetMs)
    : 'Could not save this round. Please try again.';
  $('playResult').textContent = msg;
  window.Blossom.toast(msg);
}

function showWin(game, points) {
  const { left } = window.Limits.status(game.id);
  $('playResult').textContent = points > 0
    ? `+${points} points added. ${left} play${left === 1 ? '' : 's'} left.`
    : 'No points this time.';
  window.Blossom.toast(`${game.name}: +${points} points!`);
  window.celebrate?.(game.name, points);
}

// Timed rounds: use one play before the round starts. False if it cannot start.
async function beginRound(game) {
  if (running) return false;
  running = true;
  $('startBtn').disabled = true;
  const result = await window.Limits.record(game.id, { usePlay: true });
  if (current !== game || !$('startBtn')) return false;   // popup was closed
  if (!result.ok) {
    running = false;
    $('startBtn').disabled = false;
    showError(game, result);
    return false;
  }
  return true;
}

// Timed rounds: add the points when time is up
async function endRound(game, points) {
  const result = await window.Limits.record(game.id, { points });
  running = false;
  if (!result.ok) return showError(game, result);
  showWin(game, points);
}

// ---------- Mystery Box ----------
function startBox(game) {
  const stage = $('playStage');
  stage.innerHTML = `
    <button class="mystery-box" id="boxBtn" type="button" aria-label="Open the mystery box">
      <span class="box-lid"></span>
      <span class="box-body" id="boxBody">?</span>
    </button>
    <p class="stage-hint">Tap the box to open it</p>
    <ul class="odds-list">${game.outcomes.map(o => `<li><span>${o.points} pts</span><b>${o.weight}%</b></li>`).join('')}</ul>`;

  const btn = $('boxBtn');
  btn.addEventListener('click', async () => {
    if (running || btn.classList.contains('open')) return;
    running = true;
    const reward = pickOutcome(game).points;
    btn.classList.add('shake');
    // The play and the reward are saved together, before the box opens
    const result = await window.Limits.record(game.id, { usePlay: true, points: reward });
    setTimeout(() => {
      running = false;
      if (current !== game) return;
      btn.classList.remove('shake');
      if (!result.ok) return showError(game, result);
      btn.classList.add('open');
      $('boxBody').textContent = `${reward}`;
      showWin(game, reward);
    }, 700);
  });
}

// ---------- Tap to Earn ----------
function startTap(game) {
  const stage = $('playStage');
  stage.innerHTML = `
    <div class="round-hud">
      <div><b id="tapCount">0</b><span>score</span></div>
      <div><b id="tapTime">10.0s</b><span>left</span></div>
    </div>
    <div class="cooldown-track round-bar"><span class="cooldown-fill" id="tapBar" style="width:100%"></span></div>
    <button class="coin-btn" id="coinBtn" type="button" disabled>Tap</button>
    <button class="btn btn-primary" id="startBtn" type="button">Start round</button>`;

  let taps = 0;
  let endAt = 0;
  const coin = $('coinBtn');

  $('startBtn').addEventListener('click', async () => {
    if (!await beginRound(game)) return;
    taps = 0;
    endAt = Date.now() + TAP_MS;
    $('startBtn').hidden = true;
    coin.disabled = false;
    coin.focus();
    const t = setInterval(() => {
      const left = Math.max(0, endAt - Date.now());
      $('tapTime').textContent = `${(left / 1000).toFixed(1)}s`;
      $('tapBar').style.width = `${(left / TAP_MS) * 100}%`;
      if (left <= 0) {
        clearInterval(t);
        coin.disabled = true;
        endRound(game, Math.min(taps, 100));
      }
    }, 100);
    timers.push(t);
  });

  coin.addEventListener('click', () => {
    if (!running || coin.disabled) return;
    const lucky = Math.random() < 0.1;
    taps += lucky ? 3 : 1;
    coin.textContent = lucky ? '+3!' : 'Tap';
    $('tapCount').textContent = taps;
  });
}

// ---------- Balloon Pop ----------
function startBalloon(game) {
  const stage = $('playStage');
  stage.innerHTML = `
    <div class="round-hud">
      <div><b id="popCount">0</b><span>popped</span></div>
      <div><b id="balloonTime">30.0s</b><span>left</span></div>
    </div>
    <div class="cooldown-track round-bar"><span class="cooldown-fill" id="balloonBar" style="width:100%"></span></div>
    <div class="balloon-field" id="field"></div>
    <button class="btn btn-primary" id="startBtn" type="button">Start round</button>`;

  let pops = 0;
  let endAt = 0;
  const field = $('field');

  $('startBtn').addEventListener('click', async () => {
    if (!await beginRound(game)) return;
    pops = 0;
    endAt = Date.now() + BALLOON_MS;
    $('startBtn').hidden = true;

    const spawn = setInterval(() => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'balloon';
      b.style.left = `${6 + Math.random() * 82}%`;
      b.style.background = `radial-gradient(circle at 35% 30%, #fff 0 8%, ${BALLOON_COLORS[Math.floor(Math.random() * BALLOON_COLORS.length)]} 40%, #1d2028 140%)`;
      b.style.animationDuration = `${3 + Math.random() * 1.6}s`;
      const gold = Math.random() < 0.12;
      if (gold) {
        b.style.background = 'radial-gradient(circle at 35% 30%, #fff 0 8%, #ffd700 40%, #8a6500 140%)';
        b.style.boxShadow = '0 0 18px #ffd700';
      }
      b.addEventListener('click', () => {
        if (b.classList.contains('popped') || Date.now() > endAt) return;
        pops += gold ? 3 : 1;
        $('popCount').textContent = pops;
        b.classList.add('popped');
        setTimeout(() => b.remove(), 140);
      });
      b.addEventListener('animationend', () => b.remove());
      field.appendChild(b);
    }, 620);

    const tick = setInterval(() => {
      const left = Math.max(0, endAt - Date.now());
      $('balloonTime').textContent = `${(left / 1000).toFixed(1)}s`;
      $('balloonBar').style.width = `${(left / BALLOON_MS) * 100}%`;
      if (left <= 0) {
        clearInterval(spawn);
        clearInterval(tick);
        field.querySelectorAll('.balloon').forEach((el) => { el.style.pointerEvents = 'none'; });
        endRound(game, Math.min(pops * 5, 100));
      }
    }, 100);
    timers.push(spawn, tick);
  });
}

// ---------- Start ----------
function boot() {
  buildCards();
  $('playClose').addEventListener('click', closeGame);
  $('playModal').addEventListener('click', (e) => { if (e.target === $('playModal') && !running) closeGame(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('playModal').hidden && !running) closeGame(); });
  window.Blossom.subscribe(render);
  setInterval(render, 500);  // keeps the countdowns moving
}

boot();
