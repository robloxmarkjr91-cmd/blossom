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
