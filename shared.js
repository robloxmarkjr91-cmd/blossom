// Shared session and helpers for the Games, Spin and Tasks pages.
// Load after firebase-init.js. Log in on the store page first: this page reads the same login from localStorage.
(function () {
  const SESSION_KEY = 'blossom-discord-id';   // same key the store uses
  const GAME_COOLDOWN_MS = 60 * 1000;          // every game waits 1 minute between plays

  const state = {
    discordId: localStorage.getItem(SESSION_KEY),
    points: 0,
    minecraftName: '',
    gameCooldowns: {},   // { gameId: timestamp when the game is ready again }
    tasksDone: {}        // { taskId: true | 'YYYY-MM-DD' }
  };
  const listeners = [];
  let unsubscribe = null;

  function emit() {
    listeners.forEach((fn) => {
      try { fn(state); } catch (err) { console.error(err); }
    });
  }

  function toast(text) {
    const el = document.getElementById('toast');
    if (!el) return;
    el.textContent = text;
    el.classList.add('show');
    clearTimeout(toast.t);
    toast.t = setTimeout(() => el.classList.remove('show'), 2800);
  }

  function dayKey() {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }

  function formatWait(ms) {
    const total = Math.ceil(ms / 1000);
    const m = Math.floor(total / 60);
    const s = total % 60;
    return `${m}:${String(s).padStart(2, '0')}`;
  }

  function cooldownLeft(gameId) {
    return Math.max(0, (Number(state.gameCooldowns[gameId]) || 0) - Date.now());
  }

  function stopWatching() {
    if (unsubscribe) { unsubscribe(); unsubscribe = null; }
  }

  function watch() {
    if (!state.discordId) return;
    stopWatching();
    unsubscribe = db.collection('users').doc(state.discordId).onSnapshot((doc) => {
      const d = doc.data() || {};
      state.points = Number(d.points) || 0;
      state.minecraftName = d.minecraftName || '';
      state.gameCooldowns = d.gameCooldowns || {};
      state.tasksDone = d.tasksDone || {};
      emit();
    }, () => toast('Could not load your points. Check the Firestore rules.'));
    emit();
  }

  // Sign-in is required before Firestore allows reads and writes
  auth.onAuthStateChanged((u) => {
    if (!u) {
      auth.signInAnonymously().catch(() => toast('Could not connect. Refresh the page.'));
      return;
    }
    watch();
  });

  // Pick up a login or logout made on the store page in another tab
  window.addEventListener('focus', () => {
    const id = localStorage.getItem(SESSION_KEY);
    if (id === state.discordId) return;
    state.discordId = id;
    if (id) {
      watch();
    } else {
      stopWatching();
      Object.assign(state, { points: 0, minecraftName: '', gameCooldowns: {}, tasksDone: {} });
      emit();
    }
  });

  // Play a game. pick() returns an outcome object { points, ... } and is called once, inside the transaction.
  async function playGame(gameId, pick) {
    if (!state.discordId) return { ok: false, reason: 'LOGIN' };
    const ref = db.collection('users').doc(state.discordId);
    let result = { ok: false, reason: 'ERROR' };

    await db.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      const d = snap.data() || {};
      const cooldowns = d.gameCooldowns || {};
      const waitMs = (Number(cooldowns[gameId]) || 0) - Date.now();
      if (waitMs > 0) { result = { ok: false, reason: 'COOLDOWN', waitMs }; return; }

      const outcome = pick();
      tx.set(ref, {
        points: (Number(d.points) || 0) + outcome.points,
        gameCooldowns: { ...cooldowns, [gameId]: Date.now() + GAME_COOLDOWN_MS }
      }, { merge: true });
      result = { ok: true, outcome, earned: outcome.points };
    });

    return result;
  }

  // Claim a task. task: { id, points, daily, needsMinecraft, needsLogin }
  async function claimTask(task) {
    if (!state.discordId) return { ok: false, reason: 'LOGIN' };
    const ref = db.collection('users').doc(state.discordId);
    let result = { ok: false, reason: 'ERROR' };

    await db.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      const d = snap.data() || {};
      const done = (d.tasksDone || {})[task.id];
      if (task.daily ? done === dayKey() : Boolean(done)) { result = { ok: false, reason: 'DONE' }; return; }
      if (task.needsMinecraft && !d.minecraftName) { result = { ok: false, reason: 'NEEDS_MC' }; return; }

      tx.set(ref, {
        points: (Number(d.points) || 0) + task.points,
        tasksDone: { ...(d.tasksDone || {}), [task.id]: task.daily ? dayKey() : true }
      }, { merge: true });
      result = { ok: true, earned: task.points };
    });

    return result;
  }

  window.Blossom = {
    state,
    subscribe(fn) { listeners.push(fn); fn(state); },
    toast,
    dayKey,
    formatWait,
    cooldownLeft,
    GAME_COOLDOWN_MS,
    playGame,
    claimTask
  };
})();
