// Mini games page (4 games). Spin the Wheel lives on spin.html.
// Uses firebase-init.js and shared.js (loaded first).

// Each game: a chip style class, a short label for the icon, and weighted rewards.
// "weight" is the chance: a higher weight means a more likely reward.
const GAMES = [
  {
    id: 'lucky-draw', name: 'Lucky Draw', icon: 'LD', cls: 'draw',
    desc: 'Pull a card from the draw. Small rewards are common, big ones are rare.',
    outcomes: [
      { points: 1, weight: 40 }, { points: 5, weight: 30 }, { points: 10, weight: 20 }, { points: 20, weight: 10 }
    ]
  },
  {
    id: 'dice-roll', name: 'Dice Roll', icon: 'DR', cls: 'dice',
    desc: 'Roll the dice. Lower numbers come up more often.',
    outcomes: [
      { points: 1, weight: 30 }, { points: 2, weight: 25 }, { points: 3, weight: 20 },
      { points: 4, weight: 12 }, { points: 5, weight: 8 }, { points: 6, weight: 5 }
    ]
  },
  {
    id: 'coin-toss', name: 'Coin Toss', icon: 'CT', cls: 'coin',
    desc: 'Heads or tails. Two possible rewards, even odds.',
    outcomes: [{ points: 2, weight: 50 }, { points: 10, weight: 50 }]
  },
  {
    id: 'treasure-chest', name: 'Treasure Chest', icon: 'TC', cls: 'chest',
    desc: 'Open the chest and see what is inside.',
    outcomes: [{ points: 3, weight: 50 }, { points: 8, weight: 30 }, { points: 15, weight: 15 }, { points: 20, weight: 5 }]
  },
  {
    // The wheel has its own page. Keep these outcomes in line with spin.html.
    id: 'spin-wheel', name: 'Spin the Wheel', icon: 'SW', cls: 'spin', href: 'spin.html',
    desc: 'Spin the big wheel. Land on the jackpot for 50 points.',
    outcomes: [
      { points: 0, weight: 30 }, { points: 5, weight: 25 }, { points: 10, weight: 20 },
      { points: 15, weight: 15 }, { points: 20, weight: 8 }, { points: 50, weight: 2 }
    ]
  }
];

const $ = (id) => document.getElementById(id);
const cardRefs = {};   // gameId -> { btn, bar, text, reveal }
let busy = false;

function pickOutcome(game) {
  const total = game.outcomes.reduce((sum, o) => sum + o.weight, 0);
  let roll = Math.random() * total;
  for (const o of game.outcomes) {
    roll -= o.weight;
    if (roll < 0) return o;
  }
  return game.outcomes[game.outcomes.length - 1];
}

function rangeText(game) {
  const pts = game.outcomes.map(o => o.points);
  return `${Math.min(...pts)} to ${Math.max(...pts)}`;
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
        <span class="chip">${rangeText(g)} pts</span>
        <span class="chip">1 min cooldown</span>
      </div>
      <div class="reveal" id="reveal-${g.id}" hidden></div>
      <div class="cooldown">
        <div class="cooldown-track"><span class="cooldown-fill" id="bar-${g.id}"></span></div>
        <div class="cooldown-text"><span id="text-${g.id}">Ready</span><span></span></div>
      </div>
      <div class="game-foot">
        <div class="reward">Reward <b>${rangeText(g)} pts</b></div>
        <button class="btn btn-primary btn-sm" id="btn-${g.id}" type="button">Play</button>
      </div>`;
    wrap.appendChild(card);

    cardRefs[g.id] = {
      btn: $(`btn-${g.id}`),
      bar: $(`bar-${g.id}`),
      text: $(`text-${g.id}`),
      reveal: $(`reveal-${g.id}`)
    };
    cardRefs[g.id].btn.addEventListener('click', () => {
      if (g.href) return (window.location.href = g.href);
      play(g);
    });
  });
}

// Animate a short shuffle of numbers, then show the final reward
function animateReveal(game, el, final) {
  return new Promise((resolve) => {
    el.hidden = false;
    el.classList.remove('done');
    let n = 0;
    const timer = setInterval(() => {
      el.textContent = pickOutcome(game).points;
      n++;
      if (n >= 10) {
        clearInterval(timer);
        el.textContent = final;
        el.classList.add('done');
        resolve();
      }
    }, 80);
  });
}

async function play(game) {
  const { Blossom } = window;
  if (busy) return;
  if (!Blossom.state.discordId) return Blossom.toast('Log in on the store page first.');
  if (Blossom.cooldownLeft(game.id) > 0) return;

  busy = true;
  render();
  try {
    const result = await Blossom.playGame(game.id, () => pickOutcome(game));
    if (result.reason === 'COOLDOWN') {
      Blossom.toast(`${game.name} is ready in ${Blossom.formatWait(result.waitMs)}.`);
      return;
    }
    if (!result.ok) {
      Blossom.toast('Could not play right now. Please try again.');
      return;
    }
    await animateReveal(game, cardRefs[game.id].reveal, result.earned);
    Blossom.toast(`${game.name}: you earned ${result.earned} points!`);
  } catch (err) {
    console.error(err);
    Blossom.toast('Could not play right now. Please try again.');
  } finally {
    busy = false;
    render();
  }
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
    const isReady = loggedIn && left === 0;
    if (isReady) ready++;

    const progress = left > 0 ? 1 - left / Blossom.GAME_COOLDOWN_MS : 1;
    refs.bar.style.setProperty('--p', `${Math.round(progress * 100)}%`);
    refs.bar.style.width = `${Math.round(progress * 100)}%`;

    if (!loggedIn) {
      refs.text.textContent = 'Log in to play';
      refs.btn.textContent = 'Log in';
      refs.btn.disabled = false;
    } else if (g.href) {
      // Games on their own page: this card just links there
      refs.text.textContent = left > 0 ? `Ready in ${Blossom.formatWait(left)}` : 'Ready';
      refs.btn.textContent = 'Open';
      refs.btn.disabled = false;
    } else if (left > 0) {
      refs.text.textContent = `Ready in ${Blossom.formatWait(left)}`;
      refs.btn.textContent = Blossom.formatWait(left);
      refs.btn.disabled = true;
    } else {
      refs.text.textContent = 'Ready';
      refs.btn.textContent = busy ? 'Playing...' : 'Play';
      refs.btn.disabled = busy;
    }
  });

  $('readyCount').textContent = loggedIn ? `${ready}/${GAMES.length}` : '0';
  $('status').textContent = loggedIn
    ? `${ready} of ${GAMES.length} games ready`
    : 'Log in on the store page to play.';
}

buildCards();
window.Blossom.subscribe(render);
setInterval(render, 500);  // keeps the countdowns moving
