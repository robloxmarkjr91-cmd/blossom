// Blossom Store logic. Firebase is set up in firebase-init.js (loaded first).

// ---------- Settings ----------
const DISCORD_URL = 'https://discord.gg/YOUR-INVITE';
const KEY_LIFETIME_MS = 10 * 60 * 1000;     // link keys expire after 10 minutes
const SESSION_KEY = 'blossom-discord-id';   // remembers the logged-in Discord ID in this browser
const CATEGORY_ORDER = ['Kits', 'Others'];

// Mini games: each play gives a random number of points in this range
const MINI_GAME_MIN = 1;
const MINI_GAME_MAX = 20;
const MINI_GAME_COOLDOWN_MS = 10 * 60 * 1000;  // wait 10 minutes between plays (change as needed)

// ---------- State ----------
let discordId = null;
let state = { points: 0, owned: [], minecraftName: '', lastGamePlayedAt: 0 };  // from users/{discordId}
let orders = [];                                                              // orders where discordId == you
let unsubscribeUser = null;
let unsubscribeOrders = null;
let CATALOG = {};            // { category: [items] } loaded from Firestore 'products'
const rankMode = new URLSearchParams(location.search).get('view') === 'ranks';
let currentTab = 'All';
let searchQuery = '';        // text typed in the search bar

// ---------- Helpers ----------
const $ = (id) => document.getElementById(id);
const els = {
  tabs: $('tabs'), grid: $('grid'), catCount: $('catCount'), emptyShop: $('emptyShop'),
  points: $('points'), balanceBox: $('balanceBox'), loginBtn: $('loginBtn'), logoutBtn: $('logoutBtn'),
  heroLogin: $('heroLogin'), inv: $('inventory'), emptyInv: $('emptyInv'), toast: $('toast'),
  modal: $('loginModal'), closeModal: $('closeModal'), loginForm: $('loginForm'),
  keyInput: $('keyInput'), loginSubmit: $('loginSubmit'), loginMsg: $('loginMsg'),
  statItems: $('statItems'), statCats: $('statCats'), statOwned: $('statOwned'),
  mcBox: $('mcBox'), mcInput: $('mcInput'), mcSave: $('mcSave'), search: $('searchInput')
};

// Full-detail popup opened by clicking a product card
const detail = {
  modal: $('detailModal'), close: $('detailClose'), tag: $('detailTag'), name: $('detailName'),
  price: $('detailPrice'), desc: $('detailDesc'), action: $('detailAction')
};
let detailItem = null;

function esc(value) {
  return String(value).replace(/[&<>"']/g, c => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[c]));
}

function showToast(text) {
  els.toast.textContent = text;
  els.toast.classList.add('show');
  clearTimeout(showToast.t);
  showToast.t = setTimeout(() => els.toast.classList.remove('show'), 2800);
}

function allItems() {
  return Object.values(CATALOG).flat();
}

// Items the player owns: instant items plus Minecraft orders marked delivered
function deliveredIds() {
  const owned = Array.isArray(state.owned) ? state.owned : [];
  const delivered = orders.filter(o => o.status === 'delivered').map(o => o.itemId);
  return [...new Set([...owned, ...delivered])];
}

// Minecraft items bought but not delivered yet
function pendingIds() {
  return orders.filter(o => o.status === 'pending').map(o => o.itemId);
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
      if (d.type === 'game') return;  // mini games live on games.html
      const rawCategory = String(d.category || '').trim();
      const category = rawCategory === 'Kits' ? 'Kits' : 'Others';
      (grouped[category] = grouped[category] || []).push({
        id: doc.id, originalCategory, image: d.image || '', options: Array.isArray(d.options) ? d.options : [], control: d.control || 'none', image: d.image || '', options: Array.isArray(d.options) ? d.options : [], control: d.control || 'none', originalCategory: rawCategory,
        name: d.name || doc.id,
        category,
        tag: d.tag || category,
        price: Number(d.price) || 0,
        desc: d.desc || '',
        order: Number(d.order) || 0,
        // type: 'game' for mini games, otherwise a purchasable item
        type: d.type === 'game' ? 'game' : 'item',
        // delivery: 'minecraft' goes to Pending until you deliver it; 'instant' is added right away
        delivery: d.delivery === 'instant' ? 'instant' : 'minecraft'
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
    const requested = new URLSearchParams(location.search).get('item');
    if (rankMode && requested && !window.rankOpened) {
      const item = allItems().find(i => i.id === requested && i.originalCategory === 'Ranks');
      if (item) { window.rankOpened = true; openDetail(item); }
    }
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

  const userRef = db.collection('users').doc(id);
  userRef.get()
    .then((snap) => {
      if (!snap.exists) return userRef.set({ discordId: id, points: 0, owned: [] }, { merge: true });
    })
    .catch(() => {});

  if (unsubscribeUser) unsubscribeUser();
  unsubscribeUser = userRef.onSnapshot((doc) => {
    const d = doc.data() || {};
    state.points = Number(d.points) || 0;
    state.owned = Array.isArray(d.owned) ? d.owned : [];
    state.minecraftName = d.minecraftName || '';
    state.lastGamePlayedAt = Number(d.lastGamePlayedAt) || 0;
    renderAll();
  }, () => showToast('Could not load your points. Please refresh.'));

  if (unsubscribeOrders) unsubscribeOrders();
  unsubscribeOrders = db.collection('orders').where('discordId', '==', id).onSnapshot((snap) => {
    orders = snap.docs.map(d => ({ id: d.id, ...d.data() }));
    renderAll();
  }, () => showToast('Could not load your orders. Check the Firestore rules.'));

  renderAll();
}

function stopSession() {
  discordId = null;
  if (unsubscribeUser) { unsubscribeUser(); unsubscribeUser = null; }
  if (unsubscribeOrders) { unsubscribeOrders(); unsubscribeOrders = null; }
  state = { points: 0, owned: [], minecraftName: '', lastGamePlayedAt: 0 };
  orders = [];
  renderAll();
}

// ---------- Minecraft username ----------
els.mcSave.addEventListener('click', async () => {
  if (!discordId) return openLogin();
  const name = els.mcInput.value.trim();
  if (!/^[A-Za-z0-9_]{3,16}$/.test(name)) {
    showToast('Enter a valid Minecraft username (3 to 16 letters, numbers or _).');
    return;
  }
  try {
    await db.collection('users').doc(discordId).set({ minecraftName: name }, { merge: true });
    showToast('Minecraft username saved.');
  } catch (err) {
    console.error(err);
    showToast('Could not save your Minecraft username. Please try again.');
  }
});

// ---------- Buying ----------
// Minecraft items: deduct points and create a pending order for you to deliver.
// Instant items: deduct points and add the item to the player's owned list right away.
async function buy(item) {
  if (!discordId) return openLogin();
  if (deliveredIds().includes(item.id)) return showToast('You already own this item.');
  if (pendingIds().includes(item.id)) return showToast('This item is already pending delivery.');
  if (item.delivery === 'minecraft' && !state.minecraftName) {
    showToast('Enter your Minecraft username first.');
    els.mcInput.focus();
    return;
  }
  if (state.points < item.price) {
    return showToast(`Not enough points. You need ${item.price - state.points} more.`);
  }

  const userRef = db.collection('users').doc(discordId);
  const orderRef = db.collection('orders').doc();
  try {
    await db.runTransaction(async (tx) => {
      const snap = await tx.get(userRef);
      const points = Number((snap.data() || {}).points) || 0;
      if (points < item.price) throw new Error('POOR');

      if (item.delivery === 'minecraft') {
        tx.set(userRef, { points: points - item.price }, { merge: true });
        tx.set(orderRef, {
          discordId,
          itemId: item.id,
          itemName: item.name,
          category: item.category,
          price: item.price,
          minecraftName: state.minecraftName,
          status: 'pending',
          createdAt: FieldValue.serverTimestamp()
        });
      } else {
        tx.set(userRef, {
          points: points - item.price,
          owned: FieldValue.arrayUnion(item.id)
        }, { merge: true });
      }
    });

    if (item.delivery === 'minecraft') {
      showToast(`${item.name} ordered. It will be delivered to ${state.minecraftName}.`);
    } else {
      showToast(`Added ${item.name} to your inventory.`);
    }
  } catch (err) {
    if (err.message === 'POOR') {
      showToast('Not enough points. Check your balance and try again.');
    } else {
      console.error(err);
      showToast('Purchase failed. Please try again.');
    }
  }
}

// ---------- Mini games: random 1 to 20 points per play, with a cooldown ----------
async function playGame() {
  if (!discordId) return openLogin();

  const userRef = db.collection('users').doc(discordId);
  let earned = 0;
  let waitMs = 0;
  try {
    await db.runTransaction(async (tx) => {
      const snap = await tx.get(userRef);
      const d = snap.data() || {};
      const last = Number(d.lastGamePlayedAt) || 0;
      const remaining = last + MINI_GAME_COOLDOWN_MS - Date.now();
      if (remaining > 0) {
        waitMs = remaining;
        return;
      }
      earned = Math.floor(Math.random() * (MINI_GAME_MAX - MINI_GAME_MIN + 1)) + MINI_GAME_MIN;
      tx.set(userRef, {
        points: (Number(d.points) || 0) + earned,
        lastGamePlayedAt: Date.now()
      }, { merge: true });
    });

    if (waitMs > 0) {
      showToast(`Play again in ${Math.ceil(waitMs / 60000)} min.`);
    } else {
      showToast(`You earned ${earned} points!`);
    }
  } catch (err) {
    console.error(err);
    showToast('Could not play right now. Please try again.');
  }
}

// ---------- Product detail popup ----------
function openDetail(item) {
  detailItem = item;
  detail.tag.textContent = item.tag;
  detail.name.textContent = item.name;
  detail.price.textContent = item.type === 'game' ? `${MINI_GAME_MIN}-${MINI_GAME_MAX} pts` : `${item.price} pts`;
  detail.desc.textContent = item.desc || 'No description yet.';
  detail.action.textContent = item.type === 'game' ? (discordId ? 'Play' : 'Log in') : (discordId ? 'Buy' : 'Log in');
  const extra = document.getElementById('detailExtra');
  if (extra) {
    extra.replaceChildren();
    const img = document.createElement('img');
    if (item.image && /^(https?:|data:image\/)/i.test(item.image)) { img.src = item.image; img.alt = ''; img.className = 'product-image'; extra.append(img); }
    if (item.control === 'slider' && item.options.length) {
      const label = document.createElement('label'); label.textContent = 'Preview option';
      const range = document.createElement('input'); range.type = 'range'; range.min = 0; range.max = item.options.length - 1; range.value = 0;
      const value = document.createElement('span'); value.textContent = item.options[0];
      range.oninput = () => value.textContent = item.options[Number(range.value)];
      label.append(range, value); extra.append(label);
    } else if (item.control === 'buttons' && item.options.length) {
      const label = document.createElement('p'); label.textContent = 'Preview options'; extra.append(label);
      item.options.forEach(option => { const b = document.createElement('button'); b.type = 'button'; b.className = 'btn btn-ghost'; b.textContent = option; b.onclick = () => { extra.querySelectorAll('button').forEach(x => x.classList.remove('selected')); b.classList.add('selected'); }; extra.append(b); });
    }
  }
  const extra = document.getElementById('detailExtra');
  if (extra) {
    extra.replaceChildren();
    if (item.image && /^(https?:|data:image\/)/i.test(item.image)) {
      const img = document.createElement('img'); img.src = item.image; img.alt = ''; img.className = 'product-image'; extra.append(img);
    }
    if (item.control === 'slider' && item.options.length) {
      const label = document.createElement('label'); label.textContent = 'Preview option';
      const range = document.createElement('input'); range.type = 'range'; range.min = 0; range.max = item.options.length - 1; range.value = 0;
      const value = document.createElement('span'); value.textContent = item.options[0];
      range.oninput = () => value.textContent = item.options[Number(range.value)];
      label.append(range, value); extra.append(label);
    } else if (item.control === 'buttons' && item.options.length) {
      item.options.forEach(option => { const b = document.createElement('button'); b.type = 'button'; b.className = 'btn btn-ghost'; b.textContent = option; b.onclick = () => { extra.querySelectorAll('button').forEach(x => x.classList.remove('selected')); b.classList.add('selected'); }; extra.append(b); });
    }
  }
  detail.modal.hidden = false;
}

function closeDetail() {
  detail.modal.hidden = true;
  detailItem = null;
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
  els.heroLogin.hidden = loggedIn;
  els.logoutBtn.hidden = !loggedIn;
  els.mcBox.hidden = !loggedIn;
  if (document.activeElement !== els.mcInput) els.mcInput.value = state.minecraftName || '';
}

function categoryList() {
  return CATEGORY_ORDER.concat(Object.keys(CATALOG).filter(c => !CATEGORY_ORDER.includes(c)));
}

function renderTabs() {
  const categories = rankMode ? ['All'] : ['All'].concat(categoryList());
  if (!categories.includes(currentTab)) currentTab = categories[0];

  els.tabs.innerHTML = '';
  categories.forEach((cat) => {
    const visible = i => !['Ranks','Roles','Loot'].includes(i.originalCategory);
    const count = (cat === 'All' ? allItems() : (CATALOG[cat] || [])).filter(visible).length;
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'tab' + (cat === currentTab ? ' active' : '');
    b.innerHTML = `${esc(cat)} <span class="count">${count}</span>`;
    b.addEventListener('click', () => selectTab(cat));
    els.tabs.appendChild(b);
  });
}

function renderGrid() {
  const visible = i => !['Ranks','Roles','Loot'].includes(i.originalCategory);
  const tabItems = (currentTab === 'All' ? allItems() : (CATALOG[currentTab] || [])).filter(visible);
  const list = searchQuery
    ? tabItems.filter(i => [i.name, i.desc, i.tag, i.category].some(v => String(v).toLowerCase().includes(searchQuery)))
    : tabItems;
  const delivered = deliveredIds();
  const pending = pendingIds();
  els.catCount.textContent = `${currentTab}: ${list.length} item${list.length === 1 ? '' : 's'}`;

  els.grid.innerHTML = '';
  els.emptyShop.hidden = list.length > 0;
  els.emptyShop.textContent = searchQuery
    ? `No items match "${searchQuery}".`
    : `No ${currentTab.toLowerCase()} yet. Check back soon.`;

  list.forEach((item) => {
    const card = document.createElement('article');
    card.className = 'card product-card';

    let priceHtml;
    let action;

    if (item.type === 'game') {
      priceHtml = `<div class="price">${MINI_GAME_MIN}-${MINI_GAME_MAX}<small> pts</small></div>`;
      action = `<button class="btn btn-primary btn-sm" type="button">${discordId ? 'Play' : 'Log in'}</button>`;
    } else {
      priceHtml = `<div class="price">${item.price}<small> pts</small></div>`;
      if (delivered.includes(item.id)) {
        action = '<span class="owned">Owned</span>';
      } else if (pending.includes(item.id)) {
        action = '<span class="pending-tag">Pending</span>';
      } else {
        action = `<button class="btn btn-primary btn-sm" type="button">${discordId ? 'Buy' : 'Log in'}</button>`;
      }
    }

    card.innerHTML = `
      <div class="card-thumb"><span>${esc(item.tag)}</span></div>
      <div class="card-body">
        <h3>${esc(item.name)}</h3>
        <p>${esc(item.desc)}</p>
        <div class="card-foot">
          ${priceHtml}
          ${action}
        </div>
      </div>`;

    if (item.image && /^(https?:|data:image\/)/i.test(item.image)) {
      const img = document.createElement('img'); img.src = item.image; img.alt = ''; img.className = 'thumb-image'; card.querySelector('.card-thumb').prepend(img);
    }
    // Clicking the card (not its button) shows the full description
    card.addEventListener('click', (e) => {
      if (e.target.closest('button')) return;
      openDetail(item);
    });

    const btn = card.querySelector('button');
    if (btn) {
      btn.addEventListener('click', () => {
        if (!discordId) return openLogin();
        if (item.type === 'game') return playGame();
        buy(item);
      });
    }
    els.grid.appendChild(card);
  });
}

function renderInventory() {
  const all = allItems();
  const nameOf = (id) => {
    const item = all.find(i => i.id === id);
    return item ? item.name : id;
  };

  els.inv.innerHTML = '';
  const addRow = (name, label, cls) => {
    const li = document.createElement('li');
    li.innerHTML = `<span>${esc(name)}</span><span class="${cls}">${label}</span>`;
    els.inv.appendChild(li);
  };

  orders.filter(o => o.status === 'pending').forEach((o) => {
    addRow(o.itemName || o.itemId, 'Pending', 'pending-tag');
  });
  deliveredIds().forEach((id) => addRow(nameOf(id), 'Owned', 'owned'));

  const total = els.inv.children.length;
  els.emptyInv.hidden = total > 0;
  els.emptyInv.textContent = discordId
    ? 'Nothing yet. Buy something and it will show here.'
    : 'Log in to see your inventory.';
}

function renderStats() {
  els.statItems.textContent = allItems().length;
  els.statCats.textContent = categoryList().filter(c => (CATALOG[c] || []).length > 0).length;
  els.statOwned.textContent = deliveredIds().length;
}

function selectTab(cat) {
  currentTab = cat;
  renderTabs();
  renderGrid();
}

// ---------- Start ----------
document.querySelectorAll('.discord-nav').forEach((el) => { el.href = DISCORD_URL; });

detail.close.addEventListener('click', closeDetail);
detail.modal.addEventListener('click', (e) => { if (e.target === detail.modal) closeDetail(); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !detail.modal.hidden) closeDetail(); });
detail.action.addEventListener('click', () => {
  const item = detailItem;
  closeDetail();
  if (!item) return;
  if (!discordId) return openLogin();
  if (item.type === 'game') return playGame();
  buy(item);
});

if (els.search) {
  els.search.addEventListener('input', () => {
    searchQuery = els.search.value.trim().toLowerCase();
    renderGrid();
  });
}

const savedId = localStorage.getItem(SESSION_KEY);
if (savedId) startSession(savedId);
renderAll();
