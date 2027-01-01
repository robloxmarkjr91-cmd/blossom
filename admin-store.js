// Store item manager (uses the admin login)
(() => {
  const app = firebase.app('admin'), db = app.firestore();
  const $ = (id) => document.getElementById(id);
  const form = $('itemForm'), f = form.elements;
  let editing = null, image = '', stop = null;

  const node = (tag, text, cls) => Object.assign(document.createElement(tag), { textContent: text, className: cls || '' });
  const showFields = () => form.querySelectorAll('fieldset').forEach((s) => { s.hidden = s.dataset.for !== f.type.value; });
  const showImage = () => { $('preview').hidden = !image; if (image) $('preview').src = image; };

  function edit(id, d = {}) {
    editing = id; image = d.image || '';
    form.reset();
    const o = d.option || {};
    f.name.value = d.name || ''; f.desc.value = d.desc || ''; f.price.value = d.price || 0;
    f.category.value = d.category || 'Others'; f.active.checked = d.active !== false;
    f.type.value = o.type || '';
    ['label', 'min', 'max', 'step'].forEach((k) => { if (o[k]) f[k].value = o[k]; });
    f.choices.value = (o.choices || []).map((c) => `${c.label} = ${c.price}`).join('\n');
    $('formTitle').textContent = id ? 'Edit item' : 'New item';
    $('formMsg').textContent = '';
    showFields(); showImage();
    $('editor').showModal();
  }

  // Shrink the picture so it fits inside the Firestore record
  f.file.onchange = async () => {
    try {
      const bmp = await createImageBitmap(f.file.files[0]);
      const k = Math.min(1, 800 / Math.max(bmp.width, bmp.height));
      const c = Object.assign(document.createElement('canvas'), { width: bmp.width * k, height: bmp.height * k });
      c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
      image = c.toDataURL('image/webp', .8);
      showImage();
    } catch (e) { $('formMsg').textContent = 'That file is not a picture.'; }
  };

  function readOption() {
    if (f.type.value === 'slider') {
      const [min, max, step] = [f.min, f.max, f.step].map((x) => Number(x.value));
      if (!(min > 0 && max > min && step > 0)) throw new Error('Highest must be above lowest, and all above 0.');
      return { type: 'slider', label: f.label.value.trim() || 'Amount', min, max, step };
    }
    if (f.type.value === 'choices') {
      const choices = f.choices.value.split('\n').filter((l) => l.trim()).map((l) => {
        const [label, price] = l.split('=').map((x) => x.trim());
        if (!label || !price || !(Number(price) >= 0)) throw new Error('Write each choice as Name = price.');
        return { label, price: Number(price) };
      });
      if (!choices.length) throw new Error('Add at least one choice.');
      return { type: 'choices', choices };
    }
    return null;
  }

  form.onsubmit = async (e) => {
    e.preventDefault();
    $('saveItem').disabled = true;
    try {
      const data = {
        name: f.name.value.trim(), desc: f.desc.value.trim(), category: f.category.value,
        tag: f.category.value, price: Number(f.price.value), active: f.active.checked,
        option: readOption(), image
      };
      const ref = editing ? db.collection('products').doc(editing) : db.collection('products').doc();
      await ref.set(editing ? data : { ...data, order: Date.now(), delivery: 'minecraft' }, { merge: true });
      $('editor').close();
    } catch (err) { $('formMsg').textContent = 'Not saved: ' + err.message; }
    $('saveItem').disabled = false;
  };

  function draw(snap) {
    $('shelf').replaceChildren(...snap.docs.map((doc) => {
      const d = doc.data(), card = node('article', '');
      if (d.image) card.append(Object.assign(node('img', ''), { src: d.image, alt: '' }));
      const edits = node('button', 'Edit', 'btn btn-ghost btn-sm');
      const del = node('button', 'Delete', 'btn btn-ghost btn-sm danger');
      edits.type = del.type = 'button';
      edits.onclick = () => edit(doc.id, d);
      del.onclick = () => {
        if (confirm(`Delete ${d.name}?`)) doc.ref.delete().catch((err) => alert('Not deleted: ' + err.message));
      };
      const row = node('div', '', 'actions');
      row.append(edits, del);
      card.append(node('h4', d.name || doc.id), node('p', `${d.category}, ${d.price} pts${d.active === false ? ', hidden' : ''}`, 'muted'), row);
      return card;
    }));
  }

  f.type.onchange = showFields;
  $('new').onclick = () => edit(null);
  $('close').onclick = () => $('editor').close();
  app.auth().onAuthStateChanged((u) => {
    if (stop) stop();
    stop = u ? db.collection('products').onSnapshot(draw, (err) => { $('shelf').textContent = 'Could not load items: ' + err.code; }) : null;
  });
})();
