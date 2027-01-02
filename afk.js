// AFK area: 0.5 points per second while the page stays open and visible
(() => {
  const RATE = 0.5;
  const games = document.getElementById('games');
  games.insertAdjacentHTML('afterend', `
    <div class="panel-card afk"><h3>AFK area</h3>
      <p class="muted">Earn ${RATE} points per second. Keep this page open. Leaving ends the run and claims it.</p>
      <strong class="afk-total" id="afkTotal">0</strong><span class="muted" id="afkTime">00:00:00</span>
      <button type="button" class="btn btn-primary" id="afkBtn">Start AFK</button>
    </div>
    <div class="panel-card afk"><h3>AFK scoreboard</h3><ol class="board" id="board"></ol></div>`);
  const $ = (id) => document.getElementById(id);
  let run = null, timer = null, lock = null, busy = false;

  const seconds = () => Math.floor((Date.now() - run.t0) / 1000);
  const save = (v) => { try { v ? localStorage.setItem('afk', JSON.stringify(v)) : localStorage.removeItem('afk'); } catch (e) {} };
  const load = () => { try { return JSON.parse(localStorage.getItem('afk')); } catch (e) { return null; } };

  function tick() {
    const s = seconds();
    $('afkTotal').textContent = Math.floor(s * RATE);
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
        const won = Math.floor(valid * RATE);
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
    $('afkBtn').textContent = 'Start AFK';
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
