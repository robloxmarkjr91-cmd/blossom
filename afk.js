// AFK area: 2 points per minute while the page stays open and visible
(() => {
  const PER_MIN = 2;
  const earned = (secs) => Math.floor(secs * PER_MIN / 60);
  const games = document.getElementById('games');
  games.insertAdjacentHTML('beforeend', `
    <article class="game-card coin">
      <div class="game-top">
        <div class="game-icon">AF</div>
        <div class="game-head"><h3>AFK Area</h3><p>Stay on this page to earn. Leaving claims your points.</p></div>
      </div>
      <div class="game-chips"><span class="chip">${PER_MIN} pts per minute</span><span class="chip">Unlimited</span></div>
      <div class="cooldown">
        <div class="cooldown-track"><span class="cooldown-fill" style="width:100%"></span></div>
        <div class="cooldown-text"><span>Time AFK</span><span id="afkTime">00:00:00</span></div>
      </div>
      <div class="game-foot">
        <div class="reward">Earned <b id="afkTotal">0</b></div>
        <button class="btn btn-primary btn-sm" id="afkBtn" type="button">Start</button>
      </div>
    </article>`);
  games.insertAdjacentHTML('afterend', `<div class="panel-card history"><h3>AFK scoreboard</h3><ol class="board" id="board"></ol></div>`);
  const $ = (id) => document.getElementById(id);
  let run = null, timer = null, lock = null, busy = false;

  const seconds = () => Math.floor((Date.now() - run.t0) / 1000);
  const save = (v) => { try { v ? localStorage.setItem('afk', JSON.stringify(v)) : localStorage.removeItem('afk'); } catch (e) {} };
  const load = () => { try { return JSON.parse(localStorage.getItem('afk')); } catch (e) { return null; } };

  function tick() {
    const s = seconds();
    $('afkTotal').textContent = earned(s);
    $('afkTime').textContent = new Date(s * 1000).toISOString().slice(11, 19);
    save({ id: run.id, secs: s });
  }

  // The saved start time stops the same run from being claimed twice
  async function claim({ id, secs }) {
    const ref = db.collection('users').doc(id);
    try {
      const points = await db.runTransaction(async (tx) => {
        const d = (await tx.get(ref)).data() || {};
        if (!d.afkStart) return 0;
        const valid = Math.max(0, Math.min(secs, Math.floor((Date.now() - d.afkStart) / 1000)));
        const won = earned(valid);
        tx.set(ref, { afkStart: 0, points: (Number(d.points) || 0) + won }, { merge: true });
        return won;
      });
      save(null);
      if (!points) return;
      window.celebrate?.('AFK area', points);
      window.Blossom.toast(`AFK: +${points} points!`);
      const score = db.collection('afk_scores').doc(id);
      await db.runTransaction(async (tx) => {
        const d = (await tx.get(score)).data() || {};
        tx.set(score, { name: window.Blossom.state.minecraftName || 'Player', total: (d.total || 0) + points, best: Math.max(d.best || 0, points) });
      });
      board();
    } catch (err) {
      console.error(err);
      window.Blossom.toast('Could not save the AFK run. Please refresh.');
    }
  }

  function stop() {
    if (!run) return;
    tick();
    clearInterval(timer);
    const done = { id: run.id, secs: seconds() };
    run = null;
    lock?.release().catch(() => {});
    $('afkBtn').textContent = 'Start';
    claim(done);
  }

  async function start() {
    const id = window.Blossom.state.discordId;
    if (!id) return window.Blossom.toast('Log in on the store page first.');
    if (busy) return;
    busy = true;
    try {
      await db.collection('users').doc(id).set({ afkStart: Date.now() }, { merge: true });
      run = { id, t0: Date.now() };
      timer = setInterval(tick, 1000);
      tick();
      $('afkBtn').textContent = 'Stop and claim';
      lock = await navigator.wakeLock?.request('screen').catch(() => null);   // keep the screen on
    } catch (err) { window.Blossom.toast('Could not start. Please try again.'); }
    busy = false;
  }

  function board() {
    db.collection('afk_scores').orderBy('total', 'desc').limit(10).get().then((snap) => {
      $('board').replaceChildren(...snap.docs.map((doc) => {
        const d = doc.data(), li = document.createElement('li');
        li.textContent = `${d.name}: ${d.total} pts (best run ${d.best})`;
        return li;
      }));
      if (snap.empty) $('board').textContent = 'No scores yet. Be the first!';
    }).catch(() => { $('board').textContent = 'Scoreboard unavailable.'; });
  }

  $('afkBtn').onclick = () => (run ? stop() : start());
  document.addEventListener('visibilitychange', () => { if (document.hidden) stop(); });
  window.addEventListener('pagehide', stop);
  auth.onAuthStateChanged((u) => {
    if (!u) return;
    board();
    const left = load();   // a run that was cut off when the page closed
    if (left && !run) claim(left);
  });
})();
