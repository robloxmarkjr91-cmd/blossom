// Open / close menu on every page
(() => {
  const bar = document.querySelector('.nav-inner'), nav = document.querySelector('.nav-links');
  if (!bar || !nav || bar.querySelector('.menu-btn')) return;
  const b = Object.assign(document.createElement('button'), { type: 'button', className: 'menu-btn', innerHTML: '<i></i><i></i>' });
  const set = (open) => { nav.classList.toggle('open', open); b.setAttribute('aria-expanded', open); };
  b.setAttribute('aria-label', 'Menu');
  set(false);
  b.onclick = () => set(!nav.classList.contains('open'));
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') set(false); });
  document.addEventListener('click', (e) => { if (!bar.contains(e.target)) set(false); });
  bar.append(b);
})();

// Confetti and recent wins (the history is kept on this device only)
(() => {
  const read = () => { try { return JSON.parse(localStorage.getItem('wins')) || []; } catch (e) { return []; } };
  const draw = () => {
    const list = document.getElementById('history');
    if (!list) return;
    const rows = read().map((w) => {
      const li = document.createElement('li');
      li.append(Object.assign(document.createElement('span'), { textContent: w.name }), Object.assign(document.createElement('b'), { textContent: `+${w.points}` }));
      return li;
    });
    list.replaceChildren(...rows);
    if (!rows.length) list.textContent = 'No wins yet. Play a game!';
  };
  window.celebrate = (name, points) => {
    if (!(points > 0)) return;
    try { localStorage.setItem('wins', JSON.stringify([{ name, points }, ...read()].slice(0, 5))); } catch (e) {}
    draw();
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    for (let i = 0; i < 40; i++) {
      const p = document.createElement('i');
      p.className = 'confetti';
      p.style.cssText = `left:${Math.random() * 100}vw;background:hsl(${Math.random() * 360} 90% 65%);animation-delay:${Math.random() * .4}s`;
      p.onanimationend = () => p.remove();
      document.body.append(p);
    }
  };
  draw();
})();

// Short point numbers: 50120 shows as 50.12k. Only the display changes, not saved values.
(() => {
  const AREAS = '#points, #heroPoints, #afkTotal, #detailPrice, .price, #board li, #history b, #ranks strong, #ranks button';
  const short = (n) => {
    const [size, unit] = n >= 1e9 ? [1e9, 'b'] : n >= 1e6 ? [1e6, 'm'] : [1e3, 'k'];
    return Math.floor(n / size * 100) / 100 + unit;   // rounds down, so a balance never looks bigger
  };
  const format = () => document.querySelectorAll(AREAS).forEach((el) => {
    const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    while (walk.nextNode()) {
      const node = walk.currentNode;
      const next = node.textContent.replace(/\b\d{4,}(?=\s*pts|\)|$)/g, (n) => short(Number(n)));
      if (next !== node.textContent) node.textContent = next;
    }
  });
  new MutationObserver(format).observe(document.body, { childList: true, subtree: true, characterData: true });
  format();
})();
