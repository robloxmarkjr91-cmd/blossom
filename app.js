// Blossom Store logic. Firebase is set up in firebase-init.js (loaded first).

// ---------- Settings ----------
const DISCORD_URL = 'https://discord.gg/YOUR-INVITE';
const KEY_LIFETIME_MS = 10 * 60 * 1000;     // link keys expire after 10 minutes
const SESSION_KEY = 'blossom-discord-id';   // remembers the logged-in Discord ID in this browser
const CATEGORY_ORDER = ['Ranks', 'Roles', 'Kits', 'Loot', 'Others'];

// ---------- State ----------
let discordId = null;
let state = { points: 0, owned: [] };
let unsubscribeUser = null;
let CATALOG = {};            // { category: [items] } loaded from Firestore 'products'
let currentTab = 'Ranks';

// ---------- Helpers ----------
const $ = (id) => document.getElementById(id);
const els = {
  tabs: $('tabs'), grid: $('grid'), catCount: $('catCount'), emptyShop: $('emptyShop'),
  points: $('points'), balanceBox: $('balanceBox'), loginBtn: $('loginBtn'), logoutBtn: $('logoutBtn'),
  heroLogin: $('heroLogin'), inv: $('inventory'), emptyInv: $('emptyInv'), toast: $('toast'),
  modal: $('loginModal'), closeModal: $('closeModal'), loginForm: $('loginForm'),
  keyInput: $('keyInput'), loginSubmit: $('loginSubmit'), loginMsg: $('loginMsg'),
  statItems: $('statItems'), statCats: $('statCats'), statOwned: $('statOwned')
};

function esc(value) {
  return String(value).replace(/[&<>"']/g, c => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[c]));
}

function showToast(text) {
  els.toast.textContent = text;
  els.toast.classList.add('show');
  clearTimeout(showToast.t);
  showToast.t = setTimeout(() => els.toast.classList.remove('show'), 2400);
}

function allItems() {
  return Object.values(CATALOG).flat();
}

// ---------- Login popup ----------
function openLogin() {
  els.loginMsg.textContent = '';
  els.loginMsg.classList.remove('err');
  els.modal.hidden = false;
  setTimeout(() => els.keyInput.focus(), 50);
}

function closeLogin() {
  els.modal.hidden = true;
}

els.loginBtn.addEventListener('click', openLogin);
els.heroLogin.addEventListener('click', openLogin);
els.closeModal.addEventListener('click', closeLogin);
els.modal.addEventListener('click', (e) => { if (e.target === els.modal) closeLogin(); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !els.modal.hidden) closeLogin(); });

// ---------- Anonymous sign-in and catalog ----------
auth.onAuthStateChanged((user) => {
  if (user) {
    loadCatalog();
  } else {
    auth.signInAnonymously().catch(() => showToast('Could not connect. Refresh the page.'));
  }
});

async function loadCatalog() {
  try {
    const snap = await db.collection('products').where('active', '==', true).get();
    const grouped = {};
    snap.docs.forEach((doc) => {
      const d = doc.data();
      const category = String(d.category || '').trim() || 'Others';
      (grouped[category] = grouped[category] || []).push({
        id: doc.id,
        name: d.name || doc.id,
        tag: d.tag || category,
        price: Number(d.price) || 0,
        desc: d.desc || '',
        order: Number(d.order) || 0
      });
    });

    const next = {};
    const categories = CATEGORY_ORDER.concat(Object.keys(grouped).filter(c => !CATEGORY_ORDER.includes(c)));
    categories.forEach((c) => {
      if (grouped[c]) {
        next[c] = grouped[c].sort((a, b) => a.order - b.order || a.name.localeCompare(b.name));
      }
    });
    CATALOG = next;
    renderAll();
  } catch (err) {
    console.error(err);
    showToast('Could not load the store items. Check the Firestore rules.');
  }
}

// ---------- Linking with a /link key ----------
async function redeemKey(key) {
  const codeRef = db.collection('link_codes').doc(key);
  const snap = await codeRef.get();
  if (!snap.exists) {
    return { ok: false, message: 'That key is not valid. Type /link in Discord for a new one.' };
  }

  const data = snap.data();
  if (data.used) {
    return { ok: false, message: 'This key was already used. Type /link in Discord for a new one.' };
  }

  const created = data.createdAt && data.createdAt.toDate ? data.createdAt.toDate() : new Date(0);
  if (Date.now() - created.getTime() > KEY_LIFETIME_MS) {
    return { ok: false, message: 'This key expired. Type /link in Discord for a new one.' };
  }

  const id = String(data.discordId);
  const user = auth.currentUser;
  await db.runTransaction(async (tx) => {
    const fresh = await tx.get(codeRef);
    if (!fresh.exists || fresh.data().used) throw new Error('KEY_USED');
    tx.update(codeRef, { used: true, usedBy: user.uid, usedAt: FieldValue.serverTimestamp() });
    tx.set(db.collection('discord_links').doc(id), {
      websiteUserId: user.uid,
      linkedAt: FieldValue.serverTimestamp()
    }, { merge: true });
  });

  return { ok: true, discordId: id };
}

els.loginForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const key = els.keyInput.value.trim().toUpperCase();
  if (!key) return;

  els.loginMsg.classList.remove('err');
  els.loginMsg.textContent = 'Checking your key...';
  els.loginSubmit.disabled = true;

  try {
    if (!auth.currentUser) await auth.signInAnonymously();
    const result = await redeemKey(key);
    if (!result.ok) {
      els.loginMsg.classList.add('err');
      els.loginMsg.textContent = result.message;
      return;
    }
    localStorage.setItem(SESSION_KEY, result.discordId);
    els.keyInput.value = '';
    closeLogin();
    startSession(result.discordId);
    showToast('Logged in. Your points are ready.');
  } catch (err) {
    els.loginMsg.classList.add('err');
    els.loginMsg.textContent = err.message === 'KEY_USED'
      ? 'This key was just used. Type /link in Discord for a new one.'
      : 'Something went wrong. Please try again.';
  } finally {
    els.loginSubmit.disabled = false;
  }
});

els.logoutBtn.addEventListener('click', () => {
  localStorage.removeItem(SESSION_KEY);
  stopSession();
  showToast('You are logged out.');
});

// ---------- Session ----------
function startSession(id) {
  discordId = id;

  const userRef = db.collection('kaira_points').doc(id);
  userRef.get()
    .then((snap) => {
      if (!snap.exists) return userRef.set({ discordId: id, points: 0, owned: [] }, { merge: true });
    })
    .catch(() => {});

  if (unsubscribeUser) unsubscribeUser();
  unsubscribeUser = userRef.onSnapshot((doc) => {
    const d = doc.data() || {};
    state = {
      points: Number(d.points) || 0,
      owned: Array.isArray(d.owned) ? d.owned : []
    };
    renderAll();
  }, () => showToast('Could not load your points. Please refresh.'));

  renderAll();
}

function stopSession() {
  discordId = null;
  if (unsubscribeUser) { unsubscribeUser(); unsubscribeUser = null; }
  state = { points: 0, owned: [] };
  renderAll();
}

// ---------- Buying (transaction so points can't go negative or be spent twice) ----------
async function buy(item) {
  if (!discordId) return openLogin();

  const userRef = db.collection('kaira_points').doc(discordId);
  try {
    await db.runTransaction(async (tx) => {
      const snap = await tx.get(userRef);
      const d = snap.data() || {};
      const owned = Array.isArray(d.owned) ? d.owned : [];
      const points = Number(d.points) || 0;
      if (owned.includes(item.id)) throw new Error('OWNED');
      if (points < item.price) throw new Error('POOR');
      tx.set(userRef, { points: points - item.price, owned: [...owned, item.id] }, { merge: true });
    });
    showToast(`Added ${item.name} to your inventory.`);
  } catch (err) {
    if (err.message === 'POOR') {
      showToast(`Not enough points. You need ${Math.max(0, item.price - state.points)} more.`);
    } else if (err.message === 'OWNED') {
      showToast('You already own this item.');
    } else {
      console.error(err);
      showToast('Purchase failed. Please try again.');
    }
  }
}

// ---------- Rendering ----------
function renderAll() {
  renderAccount();
  renderTabs();
  renderGrid();
  renderInventory();
  renderStats();
}

function renderAccount() {
  const loggedIn = Boolean(discordId);
  els.points.textContent = state.points;
  els.balanceBox.hidden = !loggedIn;
  els.loginBtn.hidden = loggedIn;
  els.logoutBtn.hidden = !loggedIn;
}

function categoryList() {
  return CATEGORY_ORDER.concat(Object.keys(CATALOG).filter(c => !CATEGORY_ORDER.includes(c)));
}

function renderTabs() {
  const categories = categoryList();
  if (!categories.includes(currentTab)) currentTab = categories[0];

  els.tabs.innerHTML = '';
  categories.forEach((cat) => {
    const count = (CATALOG[cat] || []).length;
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'tab' + (cat === currentTab ? ' active' : '');
    b.innerHTML = `${esc(cat)} <span class="count">${count}</span>`;
    b.addEventListener('click', () => selectTab(cat));
    els.tabs.appendChild(b);
  });
}

function renderGrid() {
  const list = CATALOG[currentTab] || [];
  els.catCount.textContent = `${currentTab}: ${list.length} item${list.length === 1 ? '' : 's'}`;

  els.grid.innerHTML = '';
  els.emptyShop.hidden = list.length > 0;
  els.emptyShop.textContent = `No ${currentTab.toLowerCase()} yet. Check back soon.`;

  list.forEach((item) => {
    const owned = state.owned.includes(item.id);
    const card = document.createElement('article');
    card.className = 'card';
    card.innerHTML = `
      <div class="card-thumb"><span>${esc(item.tag)}</span></div>
      <div class="card-body">
        <h3>${esc(item.name)}</h3>
        <p>${esc(item.desc)}</p>
        <div class="card-foot">
          <div class="price">${item.price}<small> pts</small></div>
          ${owned
            ? '<span class="owned">Owned</span>'
            : `<button class="btn btn-primary btn-sm" type="button">${discordId ? 'Buy' : 'Log in'}</button>`}
        </div>
      </div>`;

    const btn = card.querySelector('button');
    if (btn) btn.addEventListener('click', () => (discordId ? buy(item) : openLogin()));
    els.grid.appendChild(card);
  });
}

function renderInventory() {
  const all = allItems();
  const items = state.owned.map(id => all.find(i => i.id === id)).filter(Boolean);

  els.inv.innerHTML = '';
  items.forEach((i) => {
    const li = document.createElement('li');
    li.innerHTML = `<span>${esc(i.name)}</span><span class="owned">Owned</span>`;
    els.inv.appendChild(li);
  });

  els.emptyInv.hidden = items.length > 0;
  els.emptyInv.textContent = discordId
    ? 'Nothing yet. Buy something and it will show here.'
    : 'Log in to see your inventory.';
}

function renderStats() {
  els.statItems.textContent = allItems().length;
  els.statCats.textContent = categoryList().filter(c => (CATALOG[c] || []).length > 0).length;
  els.statOwned.textContent = state.owned.length;
}

function selectTab(cat) {
  currentTab = cat;
  renderTabs();
  renderGrid();
}

// ---------- Start ----------
document.querySelectorAll('.discord-nav').forEach((el) => { el.href = DISCORD_URL; });

const savedId = localStorage.getItem(SESSION_KEY);
if (savedId) startSession(savedId);
renderAll();
