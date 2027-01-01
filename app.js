// Blossom Store logic. Firebase is set up in firebase-init.js (loaded first).

// ---------- Settings ----------
const DISCORD_URL = 'https://discord.gg/YOUR-INVITE';
const KEY_LIFETIME_MS = 10 * 60 * 1000;     // link keys expire after 10 minutes
const SESSION_KEY = 'blossom-discord-id';   // remembers the logged-in Discord ID in this browser
const CATEGORY_ORDER = ['Ranks', 'Roles', 'Kits', 'Loot', 'Others'];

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
let currentTab = 'All';
let searchQuery = '';        // text typed in the search bar

const HIDDEN = ['Ranks', 'Roles', 'Loot'];   // not sold on the store page (ranks are on Account)
const shopItems = () => allItems().filter(i => !HIDDEN.includes(i.category));
let pick = null;             // option chosen in the popup
document.head.append(Object.assign(document.createElement('script'), { src: 'ui.js' }));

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
els.heroLogin?.addEventListener('click', openLogin);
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
      const category = String(d.category || '').trim() || 'Others';
      (grouped[category] = grouped[category] || []).push({
        id: doc.id,
        name: d.name || doc.id,
        category,
        tag: d.tag || category,
        price: Number(d.price) || 0,
        desc: d.desc || '',
        image: d.image || '',
        option: d.option || null,   // { type: 'slider' | 'choices', ... }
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
els.mcSave?.addEventListener('click', async () => {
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
  if (!item.option && deliveredIds().includes(item.id)) return showToast('You already own this item.');
  if (!item.option && pendingIds().includes(item.id)) return showToast('This item is already pending delivery.');
  if (item.delivery === 'minecraft' && !state.minecraftName) {
    showToast('Save your Minecraft username on the Account page first.');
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
  renderOptions(item);
  detail.modal.hidden = false;
}

function renderOptions(item) {
  let box = $('detailExtra');
  if (!box) {
    box = Object.assign(document.createElement('div'), { id: 'detailExtra' });
    detail.desc.after(box);
    detail.modal.firstElementChild.classList.add('premium');
  }
  box.innerHTML = item.image ? `<img src="${esc(item.image)}" alt="">` : '';
  pick = null;
  const o = item.option;
  const choose = (label, price) => {
    pick = { label, price };
    detail.price.textContent = `${price} pts`;
  };
  if (o && o.type === 'slider') {
    box.insertAdjacentHTML('beforeend', `<label>${esc(o.label)}: <b></b><input type="range" min="${Number(o.min)}" max="${Number(o.max)}" step="${Number(o.step)}"></label>`);
    const range = box.querySelector('input');
    range.value = o.min;
    range.oninput = () => {
      box.querySelector('b').textContent = range.value;
      choose(`${o.label}: ${range.value}`, item.price * Number(range.value));
    };
    range.oninput();
  } else if (o && o.type === 'choices') {
    const row = box.appendChild(Object.assign(document.createElement('div'), { className: 'chips' }));
    o.choices.forEach((c) => {
      const b = row.appendChild(Object.assign(document.createElement('button'), { type: 'button', textContent: c.label }));
      b.onclick = () => {
        row.querySelectorAll('button').forEach(x => x.classList.toggle('on', x === b));
        choose(c.label, Number(c.price));
      };
    });
    if (row.firstChild) row.firstChild.click();
  }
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
  els.logoutBtn.hidden = !loggedIn;
  if (els.mcBox) els.mcBox.hidden = !loggedIn;
  if (els.mcInput && document.activeElement !== els.mcInput) els.mcInput.value = state.minecraftName || '';
}

function categoryList() {
  return CATEGORY_ORDER.concat(Object.keys(CATALOG).filter(c => !CATEGORY_ORDER.includes(c)))
    .filter(c => !HIDDEN.includes(c));
}

function renderTabs() {
  const categories = ['All'].concat(categoryList());
  if (!categories.includes(currentTab)) currentTab = categories[0];

  els.tabs.innerHTML = '';
  categories.forEach((cat) => {
    const count = cat === 'All' ? shopItems().length : (CATALOG[cat] || []).length;
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'tab' + (cat === currentTab ? ' active' : '');
    b.innerHTML = `${esc(cat)} <span class="count">${count}</span>`;
    b.addEventListener('click', () => selectTab(cat));
    els.tabs.appendChild(b);
  });
}

function renderGrid() {
  const tabItems = currentTab === 'All' ? shopItems() : (CATALOG[currentTab] || []);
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
    card.className = 'card';

    let priceHtml;
    let action;

    if (item.type === 'game') {
      priceHtml = `<div class="price">${MINI_GAME_MIN}-${MINI_GAME_MAX}<small> pts</small></div>`;
      action = `<button class="btn btn-primary btn-sm" type="button">${discordId ? 'Play' : 'Log in'}</button>`;
    } else {
      priceHtml = `<div class="price">${item.price}<small> pts</small></div>`;
      if (!item.option && delivered.includes(item.id)) {
        action = '<span class="owned">Owned</span>';
      } else if (!item.option && pending.includes(item.id)) {
        action = '<span class="pending-tag">Pending</span>';
      } else {
        action = `<button class="btn btn-primary btn-sm" type="button">${discordId ? 'Buy' : 'Log in'}</button>`;
      }
    }

    card.innerHTML = `
      <div class="card-thumb" ${item.image ? `style="background-image:url('${esc(item.image)}')"` : ''}><span>${esc(item.tag)}</span></div>
      <div class="card-body">
        <h3>${esc(item.name)}</h3>
        <p>${esc(item.desc)}</p>
        <div class="card-foot">
          ${priceHtml}
          ${action}
        </div>
      </div>`;

    // Clicking the card (not its button) shows the full description
    card.addEventListener('click', (e) => {
      if (e.target.closest('button')) return;
      openDetail(item);
    });

    const btn = card.querySelector('button');
    if (btn) {
      btn.addEventListener('click', () => {
        openDetail(item);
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
  els.statItems.textContent = shopItems().length;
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
  const item = detailItem && (pick
    ? { ...detailItem, name: `${detailItem.name} (${pick.label})`, price: pick.price, delivery: 'minecraft' }
    : detailItem);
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
