// Mini games page. Uses firebase-init.js (loaded first).
// It shares the store's login through localStorage, so log in on the store page first.

// ---------- Settings ----------
const SESSION_KEY = 'blossom-discord-id';   // same key the store uses
const MINI_GAME_COOLDOWN_MS = 10 * 60 * 1000;  // shared wait between plays (change as needed)

// Each game has its own reward table. "weight" is the chance: a higher weight means a more likely reward.
const GAMES = [
  {
    id: 'lucky-spin', name: 'Lucky Spin', tag: 'Spin',
    desc: 'Spin the wheel. The big rewards are rare.',
    outcomes: [
      { points: 1, weight: 50 },
      { points: 5, weight: 30 },
      { points: 10, weight: 15 },
      { points: 20, weight: 5 }
    ]
  },
  {
    id: 'treasure-chest', name: 'Treasure Chest', tag: 'Chest',
    desc: 'Open a chest and see what is inside.',
    outcomes: [
      { points: 3, weight: 50 },
      { points: 8, weight: 30 },
      { points: 15, weight: 15 },
      { points: 20, weight: 5 }
    ]
  },
  {
    id: 'coin-toss', name: 'Coin Toss', tag: 'Coin',
    desc: 'Heads or tails. Even odds, two possible rewards.',
    outcomes: [
      { points: 2, weight: 50 },
      { points: 10, weight: 50 }
    ]
  },
  {
    id: 'dice-roll', name: 'Dice Roll', tag: 'Dice',
    desc: 'Roll the dice. Lower numbers come up more often.',
    outcomes: [
      { points: 1, weight: 30 },
      { points: 2, weight: 25 },
      { points: 3, weight: 20 },
      { points: 4, weight: 12 },
      { points: 5, weight: 8 },
      { points: 6, weight: 5 }
    ]
  },
  {
    id: 'card-flip', name: 'Card Flip', tag: 'Cards',
    desc: 'Flip a card. Every reward is equally likely.',
    outcomes: [
      { points: 1, weight: 1 },
      { points: 2, weight: 1 },
      { points: 3, weight: 1 },
      { points: 4, weight: 1 },
      { points: 5, weight: 1 }
    ]
  }
];

// ---------- State ----------
let discordId = localStorage.getItem(SESSION_KEY);
let points = 0;
let lastPlayedAt = 0;
let busy = false;
let unsubscribe = null;

// ---------- Elements ----------
const $ = (id) => document.getElementById(id);
const els = {
  games: $('games'), status: $('status'), points: $('points'),
  balanceBox: $('balanceBox'), loginLink: $('loginLink'), toast: $('toast')
};

function showToast(text) {
  els.toast.textContent = text;
  els.toast.classList.add('show');
  clearTimeout(showToast.t);
  showToast.t = setTimeout(() => els.toast.classList.remove('show'), 2800);
}

function cooldownLeft() {
  return Math.max(0, lastPlayedAt + MINI_GAME_COOLDOWN_MS - Date.now());
}

// ---------- Reward helpers ----------
function pickOutcome(game) {
  const total = game.outcomes.reduce((sum, o) => sum + o.weight, 0);
  let roll = Math.random() * total;
  for (const o of game.outcomes) {
    roll -= o.weight;
    if (roll < 0) return o.points;
  }
  return game.outcomes[game.outcomes.length - 1].points;
}

function rangeText(game) {
  const pts = game.outcomes.map(o => o.points);
  return `${Math.min(...pts)}-${Math.max(...pts)}`;
}

function oddsText(game) {
  const total = game.outcomes.reduce((sum, o) => sum + o.weight, 0);
  return game.outcomes
    .map(o => `${o.points} pts ${Math.round((o.weight / total) * 100)}%`)
    .join(' · ');
}

// ---------- Rendering ----------
function buildCards() {
  els.games.innerHTML = '';
  GAMES.forEach((g) => {
    const card = document.createElement('article');
    card.className = 'card';
    card.innerHTML = `
      <div class="card-thumb"><span>${g.tag}</span></div>
      <div class="card-body">
        <h3>${g.name}</h3>
        <p>${g.desc}</p>
        <div class="odds">Odds: ${oddsText(g)}</div>
        <div class="reveal" id="reveal-${g.id}">?</div>
        <div class="card-foot">
          <div class="price">${rangeText(g)}<small> pts</small></div>
          <button class="btn btn-primary btn-sm play-btn" type="button">Play</button>
        </div>
      </div>`;
    card.querySelector('.play-btn').addEventListener('click', () => play(g));
    els.games.appendChild(card);
  });
}

function render() {
  const loggedIn = Boolean(discordId);
  els.balanceBox.hidden = !loggedIn;
  els.loginLink.hidden = loggedIn;
  els.points.textContent = points;

  const left = cooldownLeft();
  if (!loggedIn) {
    els.status.textContent = 'Log in on the store page to play.';
  } else if (left > 0) {
    els.status.textContent = `Next play in ${Math.ceil(left / 60000)} min.`;
  } else {
    els.status.textContent = 'Ready to play!';
  }

  document.querySelectorAll('.play-btn').forEach((b) => {
    b.disabled = !loggedIn || busy || left > 0;
  });
}

// ---------- Playing ----------
function animateReveal(game, el, final) {
  return new Promise((resolve) => {
    el.classList.remove('done');
    let n = 0;
    const timer = setInterval(() => {
      el.textContent = pickOutcome(game);
      n++;
      if (n >= 12) {
        clearInterval(timer);
        el.textContent = final;
        el.classList.add('done');
        resolve();
      }
    }, 90);
  });
}

async function play(game) {
  if (!discordId) return showToast('Log in on the store page first.');
  if (busy) return;
  if (cooldownLeft() > 0) {
    return showToast(`Wait ${Math.ceil(cooldownLeft() / 60000)} min before playing again.`);
  }

  busy = true;
  render();
  const reveal = $(`reveal-${game.id}`);
  const userRef = db.collection('users').doc(discordId);
  let earned = 0;
  let blocked = false;

  try {
    await db.runTransaction(async (tx) => {
      const snap = await tx.get(userRef);
      const d = snap.data() || {};
      const last = Number(d.lastGamePlayedAt) || 0;
      if (last + MINI_GAME_COOLDOWN_MS > Date.now()) {
        blocked = true;
        return;
      }
      earned = pickOutcome(game);
      tx.set(userRef, {
        points: (Number(d.points) || 0) + earned,
        lastGamePlayedAt: Date.now()
      }, { merge: true });
    });

    if (blocked) {
      showToast('Not ready yet. Try again in a few minutes.');
      return;
    }

    await animateReveal(game, reveal, earned);
    showToast(`${game.name}: you earned ${earned} points!`);
  } catch (err) {
    console.error(err);
    showToast('Could not play right now. Please try again.');
  } finally {
    busy = false;
    render();
  }
}

// ---------- Live points ----------
function startWatching() {
  if (!discordId) return;
  if (unsubscribe) unsubscribe();
  unsubscribe = db.collection('users').doc(discordId).onSnapshot((doc) => {
    const d = doc.data() || {};
    points = Number(d.points) || 0;
    lastPlayedAt = Number(d.lastGamePlayedAt) || 0;
    render();
  }, () => showToast('Could not load your points. Check the Firestore rules.'));
}

// Sign-in is required before Firestore allows reads and writes
auth.onAuthStateChanged((user) => {
  if (!user) {
    auth.signInAnonymously().catch(() => showToast('Could not connect. Refresh the page.'));
    return;
  }
  startWatching();
});

// Pick up a login or logout made on the store page in another tab
window.addEventListener('focus', () => {
  const id = localStorage.getItem(SESSION_KEY);
  if (id === discordId) return;
  discordId = id;
  if (discordId) {
    startWatching();
  } else {
    if (unsubscribe) { unsubscribe(); unsubscribe = null; }
    points = 0;
    lastPlayedAt = 0;
    render();
  }
});

// ---------- Start ----------
buildCards();
render();
setInterval(render, 1000);  // keeps the countdown current
