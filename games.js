// Mini games page: Scratch Card, Mystery Box, Tap to Earn, Balloon Pop, and Spin the Wheel (spin.html).
// Uses firebase-init.js and shared.js (loaded first). Every game has a 1-minute cooldown.
// Closing a round early cancels it and nothing is paid out.

const GAMES = [
  {
    id: 'scratch-card', name: 'Scratch Card', icon: 'SC', cls: 'draw', kind: 'scratch',
    desc: 'Scratch the card to reveal your points.', range: '10 to 150 pts',
    outcomes: [{ points: 10, weight: 40 }, { points: 25, weight: 30 }, { points: 50, weight: 18 }, { points: 100, weight: 9 }, { points: 150, weight: 3 }]
  },
  {
    id: 'mystery-box', name: 'Mystery Box', icon: 'MB', cls: 'chest', kind: 'box',
    desc: 'Open a mystery box for a reward between 20 and 200 points.', range: '20 to 200 pts',
    outcomes: [{ points: 20, weight: 40 }, { points: 50, weight: 30 }, { points: 100, weight: 18 }, { points: 150, weight: 9 }, { points: 200, weight: 3 }]
  },
  {
    id: 'tap-to-earn', name: 'Tap to Earn', icon: 'TE', cls: 'coin', kind: 'tap',
    desc: 'Tap the coin for 10 seconds. One point per tap, up to 100.', range: '1 per tap, max 100'
  },
  {
    id: 'balloon-pop', name: 'Balloon Pop', icon: 'BP', cls: 'dice', kind: 'balloon',
    desc: 'Pop as many balloons as you can in 30 seconds. Up to 100 points.', range: '5 per balloon, max 100'
  },
  {
    // The wheel has its own page. Keep these outcomes in line with spin.html.
    id: 'spin-wheel', name: 'Spin the Wheel', icon: 'SW', cls: 'spin', kind: 'link', href: 'spin.html',
    desc: 'Spin the big wheel for a chance at up to 100 points.', range: '10 to 100 pts',
    outcomes: [
      { points: 10, weight: 30 }, { points: 20, weight: 25 }, { points: 30, weight: 20 },
      { points: 50, weight: 13 }, { points: 75, weight: 8 }, { points: 100, weight: 4 }
    ]
  }
];

const TAP_MS = 10000;
const BALLOON_MS = 30000;
const SCRATCH_DONE = 0.55;                 // share of the card scratched before it reveals
const BALLOON_COLORS = ['#ff5c93', '#ff8fb8', '#ffd166', '#7fdcaa', '#5ec8ff', '#b47cff'];

const $ = (id) => document.getElementById(id);
const cardRefs = {};            // gameId -> { btn, bar, text }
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
        <span class="chip">${g.range}</span>
        <span class="chip">1 min cooldown</span>
      </div>
      <div class="cooldown">
        <div class="cooldown-track"><span class="cooldown-fill" id="bar-${g.id}"></span></div>
        <div class="cooldown-text"><span id="text-${g.id}">Ready</span><span></span></div>
      </div>
      <div class="game-foot">
        <div class="reward">Reward <b>${g.range}</b></div>
        <button class="btn btn-primary btn-sm" id="btn-${g.id}" type="button">Play</button>
      </div>`;
    wrap.appendChild(card);

    cardRefs[g.id] = { btn: $(`btn-${g.id}`), bar: $(`bar-${g.id}`), text: $(`text-${g.id}`) };
    cardRefs[g.id].btn.addEventListener('click', () => {
      if (!window.Blossom.state.discordId) return (window.location.href = 'store.html');
      if (g.kind === 'link') return (window.location.href = g.href);
      openGame(g);
    });
  });
}

function render() {
  const { Blossom } = window;
  const s = Blossom.state;
  const loggedIn = Boolean(s.discordId);
  let ready = 0;

  $('balanceBox').hidden = !loggedIn;
  $('loginLink').hidden = loggedIn;
  $('points').textContent = s.points;
  $('heroPoints').textContent = s.points;

  GAMES.forEach((g) => {
    const refs = cardRefs[g.id];
    if (!refs) return;
    const left = Blossom.cooldownLeft(g.id);
    if (loggedIn && left === 0) ready++;

    const pct = left > 0 ? Math.round((1 - left / Blossom.GAME_COOLDOWN_MS) * 100) : 100;
    refs.bar.style.width = `${pct}%`;

    if (!loggedIn) {
      refs.text.textContent = 'Log in to play';
      refs.btn.textContent = 'Log in';
      refs.btn.disabled = false;
    } else if (g.kind === 'link') {
      refs.text.textContent = left > 0 ? `Ready in ${Blossom.formatWait(left)}` : 'Ready';
      refs.btn.textContent = 'Open';
      refs.btn.disabled = false;
    } else if (left > 0) {
      refs.text.textContent = `Ready in ${Blossom.formatWait(left)}`;
      refs.btn.textContent = Blossom.formatWait(left);
      refs.btn.disabled = true;
    } else {
      refs.text.textContent = 'Ready';
      refs.btn.textContent = 'Play';
      refs.btn.disabled = false;
    }
  });

  $('readyCount').textContent = loggedIn ? `${ready}/${GAMES.length}` : '0';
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
  const { Blossom } = window;
  if (running) return;
  const left = Blossom.cooldownLeft(game.id);
  if (left > 0) return Blossom.toast(`${game.name} is ready in ${Blossom.formatWait(left)}.`);

  current = game;
  $('playTag').textContent = game.range;
  $('playTitle').textContent = game.name;
  $('playDesc').textContent = game.desc;
  $('playResult').textContent = '';
  $('playModal').hidden = false;

  if (game.kind === 'scratch') startScratch(game);
  if (game.kind === 'box') startBox(game);
  if (game.kind === 'tap') startTap(game);
  if (game.kind === 'balloon') startBalloon(game);
}

// Save the round: charge the cooldown and add the points. Called once per round.
async function settle(points) {
  const { Blossom } = window;
  const game = current;
  if (!game) return;
  running = true;
  const result = await Blossom.playGame(game.id, () => ({ points }));
  running = false;

  if (!result.ok) {
    const msg = result.reason === 'COOLDOWN'
      ? `${game.name} is ready in ${Blossom.formatWait(result.waitMs)}.`
      : 'Could not save this round. Please try again.';
    $('playResult').textContent = msg;
    Blossom.toast(msg);
    return;
  }
  $('playResult').textContent = points > 0
    ? `+${points} points added. Come back in 1 minute.`
    : 'No points this time. Come back in 1 minute.';
  Blossom.toast(`${game.name}: +${points} points!`);
}

// ---------- Scratch Card ----------
function startScratch(game) {
  const reward = pickOutcome(game).points;
  const stage = $('playStage');
  stage.innerHTML = `
    <div class="scratch">
      <div class="scratch-under"><b>${reward}</b><span>points</span></div>
      <canvas class="scratch-canvas" width="320" height="180" aria-label="Scratch here"></canvas>
    </div>
    <p class="stage-hint">Scratch the card with your finger or mouse</p>`;

  const canvas = stage.querySelector('canvas');
  const ctx = canvas.getContext('2d');
  const grad = ctx.createLinearGradient(0, 0, 320, 180);
  grad.addColorStop(0, '#8d96a8');
  grad.addColorStop(0.5, '#dfe4ee');
  grad.addColorStop(1, '#737c8e');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 320, 180);
  ctx.fillStyle = 'rgba(255, 255, 255, .45)';
  ctx.font = '600 15px Inter, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('SCRATCH HERE', 160, 96);
  ctx.globalCompositeOperation = 'destination-out';

  let scratching = false;
  let finished = false;
  let moves = 0;

  const pos = (e) => {
    const r = canvas.getBoundingClientRect();
    return {
      x: (e.clientX - r.left) * canvas.width / r.width,
      y: (e.clientY - r.top) * canvas.height / r.height
    };
  };
  const scratchAt = (p) => {
    ctx.beginPath();
    ctx.arc(p.x, p.y, 16, 0, Math.PI * 2);
    ctx.fill();
  };
  const revealedShare = () => {
    const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
    let clear = 0;
    let total = 0;
    for (let i = 3; i < data.length; i += 4 * 12) {
      total++;
      if (data[i] === 0) clear++;
    }
    return clear / total;
  };

  canvas.addEventListener('pointerdown', (e) => {
    if (finished) return;
    scratching = true;
    canvas.setPointerCapture(e.pointerId);
    scratchAt(pos(e));
  });
  canvas.addEventListener('pointermove', (e) => {
    if (!scratching || finished) return;
    scratchAt(pos(e));
    moves++;
    if (moves % 8 === 0 && revealedShare() >= SCRATCH_DONE) {
      finished = true;
      canvas.style.transition = 'opacity .3s ease';
      canvas.style.opacity = '0';
      settle(reward);
    }
  });
  const stop = () => { scratching = false; };
  canvas.addEventListener('pointerup', stop);
  canvas.addEventListener('pointercancel', stop);
  canvas.addEventListener('pointerleave', stop);
}

// ---------- Mystery Box ----------
function startBox(game) {
  const stage = $('playStage');
  stage.innerHTML = `
    <button class="mystery-box" id="boxBtn" type="button" aria-label="Open the mystery box">
      <span class="box-lid"></span>
      <span class="box-body" id="boxBody">?</span>
    </button>
    <p class="stage-hint">Tap the box to open it</p>`;

  const btn = $('boxBtn');
  btn.addEventListener('click', () => {
    if (running || btn.classList.contains('open')) return;
    running = true;
    const reward = pickOutcome(game).points;
    btn.classList.add('shake');
    setTimeout(() => {
      btn.classList.remove('shake');
      btn.classList.add('open');
      $('boxBody').textContent = `${reward}`;
      settle(reward);
    }, 700);
  });
}

// ---------- Tap to Earn ----------
function startTap(game) {
  const stage = $('playStage');
  stage.innerHTML = `
    <div class="round-hud">
      <div><b id="tapCount">0</b><span>taps</span></div>
      <div><b id="tapTime">10.0s</b><span>left</span></div>
    </div>
    <div class="cooldown-track round-bar"><span class="cooldown-fill" id="tapBar" style="width:100%"></span></div>
    <button class="coin-btn" id="coinBtn" type="button" disabled>Tap</button>
    <button class="btn btn-primary" id="startBtn" type="button">Start round</button>`;

  let taps = 0;
  let endAt = 0;
  const coin = $('coinBtn');

  $('startBtn').addEventListener('click', () => {
    if (running) return;
    running = true;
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
        settle(Math.min(taps, 100));
      }
    }, 100);
    timers.push(t);
  });

  coin.addEventListener('click', () => {
    if (!running || coin.disabled) return;
    taps++;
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

  $('startBtn').addEventListener('click', () => {
    if (running) return;
    running = true;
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
      b.addEventListener('click', () => {
        if (b.classList.contains('popped') || Date.now() > endAt) return;
        pops++;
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
        settle(Math.min(pops * 5, 100));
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
