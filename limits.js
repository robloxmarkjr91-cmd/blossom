// Play limit: each game can be played 5 times, then resets 24 hours after the first of those plays.
// Uses firebase-init.js and shared.js (load this file after them).
// Saved on the user record as: gamePlays.{gameId} = { count, start }
(() => {
  const LIMIT = 5;
  const WINDOW_MS = 24 * 60 * 60 * 1000;
  let plays = {};
  let loaded = false;
  let watched = null;
  let stop = null;

  // Keep the play counts of the logged-in user up to date
  function watch() {
    const id = window.Blossom.state.discordId || null;
    if (id && !auth.currentUser) return;   // wait for sign-in
    if (id === watched) return;
    if (stop) stop();
    stop = null;
    plays = {};
    loaded = false;
    watched = id;
    if (!id) return;
    stop = db.collection('users').doc(id).onSnapshot((doc) => {
      plays = (doc.data() || {}).gamePlays || {};
      loaded = true;
    }, () => window.Blossom.toast('Could not load your plays. Please refresh.'));
  }

  // The current 24-hour window. An old window counts as unused.
  const current = (entry) => entry && Date.now() - entry.start < WINDOW_MS ? entry : { count: 0, start: 0 };

  function status(gameId) {
    watch();
    const e = current(plays[gameId]);
    return {
      loaded,
      left: Math.max(0, LIMIT - e.count),
      resetMs: e.start ? Math.max(0, e.start + WINDOW_MS - Date.now()) : 0
    };
  }

  // usePlay: counts one play. points: added to the balance. Both are saved together.
  async function record(gameId, { usePlay = false, points = 0 }) {
    const id = window.Blossom.state.discordId;
    if (!id) return { ok: false, reason: 'LOGIN' };
    const ref = db.collection('users').doc(id);
    try {
      return await db.runTransaction(async (tx) => {
        const d = (await tx.get(ref)).data() || {};
        const update = {};
        if (usePlay) {
          const e = current((d.gamePlays || {})[gameId]);
          if (e.count >= LIMIT) return { ok: false, reason: 'LIMIT', resetMs: e.start + WINDOW_MS - Date.now() };
          update.gamePlays = { [gameId]: { count: e.count + 1, start: e.start || Date.now() } };
        }
        if (points) update.points = (Number(d.points) || 0) + points;
        tx.set(ref, update, { merge: true });
        return { ok: true };
      });
    } catch (err) {
      console.error(err);
      return { ok: false, reason: 'ERROR' };
    }
  }

  function format(ms) {
    const mins = Math.max(1, Math.ceil(ms / 60000));
    return mins >= 60 ? `${Math.floor(mins / 60)}h ${mins % 60}m` : `${mins}m`;
  }

  window.Limits = { LIMIT, status, record, format };
})();
