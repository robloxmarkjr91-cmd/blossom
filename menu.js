(() => {
 const nav = document.querySelector('.topbar .nav-links');
 if (!nav) return;
 const btn = document.createElement('button'); btn.type='button'; btn.className='menu-toggle btn btn-ghost'; btn.textContent='☰ Menu'; btn.setAttribute('aria-expanded','false');
 nav.before(btn);
 function set(open){ nav.classList.toggle('menu-open',open); btn.setAttribute('aria-expanded',String(open)); btn.textContent=open?'× Close':'☰ Menu'; }
 btn.onclick=()=>set(!nav.classList.contains('menu-open'));
 nav.addEventListener('click',e=>{if(e.target.closest('a'))set(false)});
 document.addEventListener('keydown',e=>{if(e.key==='Escape')set(false)});
 document.addEventListener('click',e=>{if(!nav.contains(e.target)&&!btn.contains(e.target))set(false)});
})();
