// Mini games page. Uses firebase-init.js (loaded first).
// It shares the store's login through localStorage, so log in on the store page first.

// ---------- Settings ----------
const SESSION_KEY = 'blossom-discord-id';        // same key the store uses
const GAME_COOLDOWN_MS = 5 * 60 * 60 * 1000;     // each game can be played once every 5 hours
const DAILY_PLAY_LIMIT = 10;                     // total plays per player per day (local date)

// All games are free. Set a tier price above 0 to make games locked again.
const TIER_PRICE = { low: 0, mid: 0, even: 0, coin: 0, high: 0, rare: 0, jackpot: 0 };

// ---------- Reward tables ----------
// "weight" is the chance: a higher weight means a more likely reward.
const TIERS = {
  low:     [{ points: 1, weight: 40 }, { points: 2, weight: 30 }, { points: 3, weight: 20 }, { points: 5, weight: 10 }],
  mid:     [{ points: 2, weight: 40 }, { points: 4, weight: 30 }, { points: 6, weight: 20 }, { points: 10, weight: 10 }],
  high:    [{ points: 3, weight: 40 }, { points: 8, weight: 30 }, { points: 12, weight: 20 }, { points: 20, weight: 10 }],
  rare:    [{ points: 1, weight: 60 }, { points: 5, weight: 25 }, { points: 10, weight: 10 }, { points: 20, weight: 5 }],
  even:    [{ points: 1, weight: 1 }, { points: 2, weight: 1 }, { points: 3, weight: 1 }, { points: 4, weight: 1 }, { points: 5, weight: 1 }],
  coin:    [{ points: 2, weight: 50 }, { points: 10, weight: 50 }],
  // Jackpot: 60 and 80 points are very rare
  jackpot: [{ points: 1, weight: 60 }, { points: 3, weight: 25 }, { points: 5, weight: 10 }, { points: 10, weight: 4 }, { points: 20, weight: 0.8 }, { points: 60, weight: 0.15 }, { points: 80, weight: 0.05 }],
  // Mega: 50 to 1000 points, very rare for the big amounts
  mega:    [{ points: 50, weight: 70 }, { points: 100, weight: 15 }, { points: 250, weight: 8 }, { points: 500, weight: 5 }, { points: 750, weight: 1.5 }, { points: 1000, weight: 0.5 }]
};

// ---------- Games ----------
const BASE_GAMES = [
  {
    id: 'lucky-spin', name: 'Lucky Spin', tag: 'Spin', price: 0,
    desc: 'Spin the wheel. Jackpots are very rare.', outcomes: TIERS.jackpot
  },
  {
    id: 'treasure-chest', name: 'Treasure Chest', tag: 'Chest', price: 0,
    desc: 'Open a chest and see what is inside.',
    outcomes: [{ points: 3, weight: 50 }, { points: 8, weight: 30 }, { points: 15, weight: 15 }, { points: 20, weight: 5 }]
  },
  {
    id: 'coin-toss', name: 'Coin Toss', tag: 'Coin', price: 0,
    desc: 'Heads or tails. Even odds, two possible rewards.', outcomes: TIERS.coin
  },
  {
    id: 'dice-roll', name: 'Dice Roll', tag: 'Dice', price: 0,
    desc: 'Roll the dice. Lower numbers come up more often.',
    outcomes: [{ points: 1, weight: 30 }, { points: 2, weight: 25 }, { points: 3, weight: 20 }, { points: 4, weight: 12 }, { points: 5, weight: 8 }, { points: 6, weight: 5 }]
  },
  {
    id: 'card-flip', name: 'Card Flip', tag: 'Cards', price: 0,
    desc: 'Flip a card. Every reward is equally likely.', outcomes: TIERS.even
  }
];

// The rare game: colorful card, 3 plays per day
const RARE_GAMES = [
  {
    id: 'mega-lucky-draw', name: 'Mega Lucky Draw', tag: 'Mega', price: 0,
    desc: 'Rare chance at 50 to 1000 points. Only 3 spins a day.',
    outcomes: TIERS.mega,
    dailyLimit: 3,
    cardClass: 'rainbow'
  }
];

// Other games: [id, name, tag, tier]
const MORE_GAMES = [
  ['sakura-slots', 'Sakura Slots', 'Slots', 'mid'],
  ['moon-wheel', 'Moon Wheel', 'Wheel', 'jackpot'],
  ['star-drop', 'Star Drop', 'Drop', 'low'],
  ['crystal-mine', 'Crystal Mine', 'Mine', 'rare'],
  ['forest-hunt', 'Forest Hunt', 'Hunt', 'mid'],
  ['lantern-raffle', 'Lantern Raffle', 'Raffle', 'high'],
  ['ocean-dive', 'Ocean Dive', 'Dive', 'low'],
  ['thunder-bolt', 'Thunder Bolt', 'Bolt', 'rare'],
  ['candy-grab', 'Candy Grab', 'Grab', 'low'],
  ['dragon-egg', 'Dragon Egg', 'Egg', 'jackpot'],
  ['bunny-hop', 'Bunny Hop', 'Hop', 'mid'],
  ['rainbow-roll', 'Rainbow Roll', 'Roll', 'jackpot'],
  ['snow-globe', 'Snow Globe', 'Globe', 'low'],
  ['pixel-pick', 'Pixel Pick', 'Pick', 'mid'],
  ['garden-dig', 'Garden Dig', 'Dig', 'low'],
  ['blossom-box', 'Blossom Box', 'Box', 'high'],
  ['fox-trail', 'Fox Trail', 'Trail', 'mid'],
  ['cloud-jump', 'Cloud Jump', 'Jump', 'low'],
  ['golden-fish', 'Golden Fish', 'Fish', 'jackpot'],
  ['pearl-diver', 'Pearl Diver', 'Diver', 'mid'],
  ['bamboo-cut', 'Bamboo Cut', 'Cut', 'low'],
  ['ninja-throw', 'Ninja Throw', 'Throw', 'high'],
  ['pinball-petal', 'Pinball Petal', 'Pinball', 'mid'],
  ['coin-stack', 'Coin Stack', 'Stack', 'even'],
  ['rune-draw', 'Rune Draw', 'Draw', 'rare'],
  ['wishing-well', 'Wishing Well', 'Well', 'high'],
  ['pixel-rush', 'Pixel Rush', 'Rush', 'low'],
  ['slot-cherry', 'Cherry Slots', 'Slots', 'mid'],
  ['magic-hat', 'Magic Hat', 'Hat', 'rare'],
  ['shell-shuffle', 'Shell Shuffle', 'Shuffle', 'even'],
  ['snowball-toss', 'Snowball Toss', 'Toss', 'low'],
  ['kite-run', 'Kite Run', 'Run', 'mid'],
  ['honey-jar', 'Honey Jar', 'Jar', 'high'],
  ['moon-rabbit', 'Moon Rabbit', 'Rabbit', 'low'],
  ['treasure-map', 'Treasure Map', 'Map', 'rare'],
  ['quick-draw', 'Quick Draw', 'Draw', 'mid'],
  ['lucky-clover', 'Lucky Clover', 'Clover', 'high'],
  ['rocket-launch', 'Rocket Launch', 'Launch', 'rare'],
  ['bubble-pop', 'Bubble Pop', 'Pop', 'low'],
  ['star-bingo', 'Star Bingo', 'Bingo', 'mid'],
  ['mystic-orb', 'Mystic Orb', 'Orb', 'high'],
  ['mine-cart', 'Mine Cart', 'Cart', 'low'],
  ['puzzle-box', 'Puzzle Box', 'Puzzle', 'rare'],
  ['maple-roll', 'Maple Roll', 'Roll', 'mid'],
  ['spark-wheel', 'Spark Wheel', 'Wheel', 'high'],
  ['cookie-jar', 'Cookie Jar', 'Jar', 'low'],
  ['ghost-hunt', 'Ghost Hunt', 'Hunt', 'rare'],
  ['lotus-draw', 'Lotus Draw', 'Draw', 'mid'],
  ['gem-drop', 'Gem Drop', 'Drop', 'jackpot'],
  ['royal-dice', 'Royal Dice', 'Dice', 'jackpot'],
  ['comet-catch', 'Comet Catch', 'Catch', 'jackpot']
];

const GAMES = BASE_GAMES.concat(
  RARE_GAMES,
  MORE_GAMES.map(([id, name, tag, tier]) => ({
    id,
    name,
    tag,
    price: TIER_PRICE[tier],
    desc: `Try your luck with the ${tag.toLowerCase()} and earn points.`,
    outcomes: TIERS[tier]
  }))
);

// ---------- State ----------
let discordId = localStorage.getItem(SESSION_KEY);
let user = {
  points: 0, gameCooldowns: {}, gameDaily: {}, unlockedGames: [], playsDate: '', playsToday: 0
};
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

// ---------- Helpers ----------
function todayKey() {
  const d = new Date();
  return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
}

function playsToday() {
  return user.playsDate === todayKey() ? user.playsToday : 0;
}

function playsLeft() {
  return Math.max(0, DAILY_PLAY_LIMIT - playsToday());
}

function cooldownRemaining(gameId) {
  return Math.max(0, (Number(user.gameCooldowns[gameId]) || 0) - Date.now());
}

function gamePlaysToday(game) {
  const gd = user.gameDaily[game.id] || {};
  return gd.date === todayKey() ? (Number(gd.count) || 0) : 0;
}

function isUnlocked(game) {
  return game.price === 0 || user.unlockedGames.includes(game.id);
}

function formatWait(ms) {
  const totalMin = Math.ceil(ms / 60000);
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  return h > 0 ? `${h}h ${m}m` : `${m}m`;
}

function rangeText(game) {
  const pts = game.outcomes.map(o => o.points);
  return `${Math.min(...pts)}-${Math.max(...pts)}`;
}

function fmtPct(p) {
  return p < 1 ? p.toFixed(2) : String(Math.round(p));
}

function oddsText(game) {
  const total = game.outcomes.reduce((sum, o) => sum + o.weight, 0);
  return game.outcomes
    .map(o => `${o.points} pts ${fmtPct((o.weight / total) * 100)}%`)
    .join(' · ');
}

function pickOutcome(game) {
  const total = game.outcomes.reduce((sum, o) => sum + o.weight, 0);
  let roll = Math.random() * total;
  for (const o of game.outcomes) {
    roll -= o.weight;
    if (roll < 0) return o.points;
  }
  return game.outcomes[game.outcomes.length - 1].points;
}

// ---------- Rendering ----------
function buildCards() {
  els.games.innerHTML = '';
  GAMES.forEach((g) => {
    const card = document.createElement('article');
    card.className = 'card' + (g.cardClass ? ' ' + g.cardClass : '');
    card.innerHTML = `
      <div class="card-thumb"><span>${g.tag}</span></div>
      <div class="card-body">
        <h3>${g.name}</h3>
        <p>${g.desc}</p>
        <div class="odds">Odds: ${oddsText(g)}</div>
        <div class="reveal" id="reveal-${g.id}">?</div>
        <div class="card-foot">
          <div class="price">${rangeText(g)}<small> pts</small></div>
          <button class="btn btn-primary btn-sm play-btn" data-id="${g.id}" type="button"></button>
        </div>
      </div>`;
    card.querySelector('.play-btn').addEventListener('click', () => onGameButton(g));
    els.games.appendChild(card);
  });
}

function render() {
  const loggedIn = Boolean(discordId);
  els.balanceBox.hidden = !loggedIn;
  els.loginLink.hidden = loggedIn;
  els.points.textContent = user.points;
  els.status.textContent = loggedIn
    ? `Plays left today: ${playsLeft()} of ${DAILY_PLAY_LIMIT}`
    : 'Log in on the store page to play.';

  GAMES.forEach((g) => {
    const btn = document.querySelector(`.play-btn[data-id="${g.id}"]`);
    if (!btn) return;

    let label;
    let disabled = busy;
    if (!loggedIn) {
      label = 'Log in';
    } else if (!isUnlocked(g)) {
      label = `Unlock for ${g.price} pts`;
    } else if (g.dailyLimit && gamePlaysToday(g) >= g.dailyLimit) {
      label = `${g.dailyLimit} spins used today`;
      disabled = true;
    } else if (cooldownRemaining(g.id) > 0) {
      label = `Ready in ${formatWait(cooldownRemaining(g.id))}`;
      disabled = true;
    } else if (playsLeft() <= 0) {
      label = 'Daily limit reached';
      disabled = true;
    } else {
      label = 'Play';
    }
    btn.textContent = label;
    btn.disabled = disabled;
  });
}

// ---------- Playing and unlocking ----------
function onGameButton(game) {
  if (!discordId) return showToast('Log in on the store page first.');
  if (!isUnlocked(game)) return unlockGame(game);
  return playGame(game);
}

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

async function playGame(game) {
  if (busy) return;
  if (game.dailyLimit && gamePlaysToday(game) >= game.dailyLimit) {
    return showToast(`${game.name}: you have used all ${game.dailyLimit} spins for today.`);
  }
  if (cooldownRemaining(game.id) > 0) {
    return showToast(`${game.name} is ready in ${formatWait(cooldownRemaining(game.id))}.`);
  }
  if (playsLeft() <= 0) {
    return showToast(`You have used all ${DAILY_PLAY_LIMIT} plays for today. Come back tomorrow.`);
  }

  busy = true;
  render();
  const reveal = $(`reveal-${game.id}`);
  const userRef = db.collection('users').doc(discordId);
  let earned = 0;
  let reason = '';

  try {
    await db.runTransaction(async (tx) => {
      const snap = await tx.get(userRef);
      const d = snap.data() || {};
      const unlocked = game.price === 0 || (Array.isArray(d.unlockedGames) && d.unlockedGames.includes(game.id));
      const cooldowns = d.gameCooldowns || {};
      const gameDaily = d.gameDaily || {};
      const today = todayKey();
      const count = d.playsDate === today ? (Number(d.playsToday) || 0) : 0;
      const gd = gameDaily[game.id] || {};
      const gameCount = gd.date === today ? (Number(gd.count) || 0) : 0;

      if (!unlocked) { reason = 'LOCKED'; return; }
      if (game.dailyLimit && gameCount >= game.dailyLimit) { reason = 'GAME_LIMIT'; return; }
      if ((Number(cooldowns[game.id]) || 0) > Date.now()) { reason = 'COOLDOWN'; return; }
      if (count >= DAILY_PLAY_LIMIT) { reason = 'LIMIT'; return; }

      earned = pickOutcome(game);
      tx.set(userRef, {
        points: (Number(d.points) || 0) + earned,
        gameCooldowns: { ...cooldowns, [game.id]: Date.now() + GAME_COOLDOWN_MS },
        gameDaily: { ...gameDaily, [game.id]: { date: today, count: gameCount + 1 } },
        playsDate: today,
        playsToday: count + 1
      }, { merge: true });
    });

    if (reason === 'GAME_LIMIT') return showToast(`${game.name}: you have used all ${game.dailyLimit} spins for today.`);
    if (reason === 'COOLDOWN') return showToast(`${game.name} is not ready yet.`);
    if (reason === 'LIMIT') return showToast(`You have used all ${DAILY_PLAY_LIMIT} plays for today.`);
    if (reason === 'LOCKED') return showToast(`Unlock ${game.name} first.`);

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

async function unlockGame(game) {
  if (busy) return;
  busy = true;
  render();
  const userRef = db.collection('users').doc(discordId);
  let reason = '';

  try {
    await db.runTransaction(async (tx) => {
      const snap = await tx.get(userRef);
      const d = snap.data() || {};
      const points = Number(d.points) || 0;
      const unlocked = Array.isArray(d.unlockedGames) ? d.unlockedGames : [];
      if (unlocked.includes(game.id)) { reason = 'OWNED'; return; }
      if (points < game.price) { reason = 'POOR'; return; }
      tx.set(userRef, {
        points: points - game.price,
        unlockedGames: FieldValue.arrayUnion(game.id)
      }, { merge: true });
    });

    if (reason === 'OWNED') return showToast(`${game.name} is already unlocked.`);
    if (reason === 'POOR') return showToast(`Not enough points. You need ${game.price - user.points} more.`);
    showToast(`${game.name} unlocked! You can play it now.`);
  } catch (err) {
    console.error(err);
    showToast('Could not unlock right now. Please try again.');
  } finally {
    busy = false;
    render();
  }
}

// ---------- Live data ----------
function startWatching() {
  if (!discordId) return;
  if (unsubscribe) unsubscribe();
  unsubscribe = db.collection('users').doc(discordId).onSnapshot((doc) => {
    const d = doc.data() || {};
    user = {
      points: Number(d.points) || 0,
      gameCooldowns: d.gameCooldowns || {},
      gameDaily: d.gameDaily || {},
      unlockedGames: Array.isArray(d.unlockedGames) ? d.unlockedGames : [],
      playsDate: d.playsDate || '',
      playsToday: Number(d.playsToday) || 0
    };
    render();
  }, () => showToast('Could not load your points. Check the Firestore rules.'));
}

// Sign-in is required before Firestore allows reads and writes
auth.onAuthStateChanged((u) => {
  if (!u) {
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
    user = { points: 0, gameCooldowns: {}, gameDaily: {}, unlockedGames: [], playsDate: '', playsToday: 0 };
    render();
  }
});

// ---------- Start ----------
buildCards();
render();
setInterval(render, 1000);  // keeps the timers current
