const PASSWORD_KEY = 'yathareain-admin-password';
const MAX_IMAGE_SIDE = 1200;
const DEFAULT_PREVIEW = '/images/placeholders/no-image.svg';

const VIEWS = {
  overview: { title: 'Overview', subtitle: 'A quick look at your store' },
  products: { title: 'Products', subtitle: 'Add, edit and remove products' },
  categories: { title: 'Categories', subtitle: 'Group products for the store filters' },
  brands: { title: 'Brands', subtitle: 'Manage the brands your products belong to' },
};

// Named lists that products link to. Keys match the API paths and element id prefixes.
const GROUPS = {
  categories: { label: 'category', field: 'categoryId', noneLabel: 'Uncategorized', afterDelete: 'stay in the store but become uncategorized' },
  brands: { label: 'brand', field: 'brandId', noneLabel: 'No brand', afterDelete: 'stay in the store without a brand' },
};

const $ = (id) => document.getElementById(id);
const loginView = $('login-view');
const adminView = $('admin-view');
const dialog = $('product-dialog');
const form = $('product-form');
const preview = $('image-preview');
const fields = Object.fromEntries(
  ['brand', 'name', 'variant', 'category', 'price', 'inStock', 'image'].map((id) => [id, $(id)]),
);

const data = { products: [], categories: [], brands: [] };
const filters = { query: '', brand: 'all', category: 'all', stock: 'all' };
let editingId = null;
let pendingImageData = null;
let renaming = null; // { key, id } of the category/brand row being renamed

function getPassword() {
  return sessionStorage.getItem(PASSWORD_KEY) || '';
}

async function api(path, { method = 'GET', body } = {}) {
  const res = await fetch(path, {
    method,
    headers: { 'Content-Type': 'application/json', 'X-Admin-Password': getPassword() },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (res.status === 401) {
    logout('Session expired. Please log in again.');
    throw new Error('Wrong admin password');
  }
  if (!res.ok) {
    const result = await res.json().catch(() => ({}));
    throw new Error(result.error || `Request failed (${res.status})`);
  }
  return res.status === 204 ? null : res.json();
}

function setMessage(el, text, type = '') {
  el.textContent = text;
  el.className = `message${type ? ` is-${type}` : ''}`;
}

let toastTimer;
function toast(text, type = 'success') {
  const el = $('toast');
  el.textContent = text;
  el.className = `toast${type === 'error' ? ' is-error' : ''}`;
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.hidden = true; }, 3000);
}

function formatDate(iso) {
  return new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
}

const countLinked = (key, id) => data.products.filter((p) => p[GROUPS[key].field] === id).length;
const displayName = (product) => fullProductName(product, data.brands);

// ---------- Auth ----------

function showAdmin() {
  loginView.hidden = true;
  adminView.hidden = false;
  route();
  loadData();
}

function logout(message = '') {
  sessionStorage.removeItem(PASSWORD_KEY);
  if (dialog.open) dialog.close();
  adminView.hidden = true;
  loginView.hidden = false;
  setMessage($('login-message'), message, message ? 'error' : '');
}

$('login-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  sessionStorage.setItem(PASSWORD_KEY, $('password').value);
  try {
    await api('/api/login', { method: 'POST' });
    $('password').value = '';
    showAdmin();
  } catch (error) {
    setMessage($('login-message'), error.message, 'error');
  }
});

$('logout').addEventListener('click', () => logout());

// ---------- Navigation ----------

function currentView() {
  const view = location.hash.slice(1);
  return VIEWS[view] ? view : 'overview';
}

function route() {
  const view = currentView();
  document.querySelectorAll('[data-page]').forEach((section) => {
    section.hidden = section.dataset.page !== view;
  });
  document.querySelectorAll('.nav-link[data-view]').forEach((link) => {
    const active = link.dataset.view === view;
    link.classList.toggle('is-active', active);
    if (active) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  });
  $('page-title').textContent = VIEWS[view].title;
  $('page-subtitle').textContent = VIEWS[view].subtitle;
  $('new-product-btn').hidden = Boolean(GROUPS[view]);
  adminView.classList.remove('sidebar-open');
}

window.addEventListener('hashchange', route);
$('menu-toggle').addEventListener('click', () => adminView.classList.add('sidebar-open'));
$('sidebar-backdrop').addEventListener('click', () => adminView.classList.remove('sidebar-open'));

// ---------- Data ----------

async function loadData() {
  try {
    Object.assign(data, await fetchCatalog());
    renderAll();
  } catch (error) {
    toast(error.message, 'error');
  }
}

function renderAll() {
  renderStats();
  renderRecent();
  renderBreakdown();
  renderSelects();
  renderProductRows();
  Object.keys(GROUPS).forEach(renderGroupRows);
}

function renderStats() {
  const inStock = data.products.filter((p) => p.inStock).length;
  $('stat-total').textContent = data.products.length;
  $('stat-in').textContent = inStock;
  $('stat-out').textContent = data.products.length - inStock;
  $('stat-categories').textContent = data.categories.length;
  $('stat-brands').textContent = data.brands.length;
  $('nav-product-count').textContent = data.products.length;
  $('nav-categories-count').textContent = data.categories.length;
  $('nav-brands-count').textContent = data.brands.length;
}

function renderRecent() {
  const recent = [...data.products].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).slice(0, 5);
  $('recent-list').innerHTML = recent.length
    ? recent.map((p) => `
      <li>
        <img class="thumb" src="${escapeHtml(p.image)}" alt="">
        <div class="grow">
          <strong>${escapeHtml(displayName(p))}</strong>
          <span class="sub">${escapeHtml(nameOf(data.categories, p.categoryId) || 'Uncategorized')} · ${escapeHtml(formatPrice(p.price))}</span>
        </div>
        <time datetime="${escapeHtml(p.updatedAt)}">${escapeHtml(formatDate(p.updatedAt))}</time>
      </li>`).join('')
    : '<li class="list-empty">No products yet.</li>';
}

function renderBreakdown() {
  const rows = data.categories.map((c) => ({ name: c.name, count: countLinked('categories', c.id) }));
  const uncategorized = countLinked('categories', null);
  if (uncategorized) rows.push({ name: 'Uncategorized', count: uncategorized });
  const max = Math.max(1, ...rows.map((r) => r.count));

  $('category-breakdown').innerHTML = rows.length
    ? rows.map((r) => `
      <li>
        <div class="bar-row"><span>${escapeHtml(r.name)}</span><span>${r.count}</span></div>
        <div class="bar"><span style="width:${(r.count / max) * 100}%"></span></div>
      </li>`).join('')
    : '<li class="list-empty">No categories yet.</li>';
}

function fillSelect(select, items, { first, last = '' }) {
  const previous = select.value;
  const options = items.map((item) => `<option value="${escapeHtml(item.id)}">${escapeHtml(item.name)}</option>`).join('');
  select.innerHTML = `${first}${options}${last}`;
  const stillThere = [...select.options].some((o) => o.value === previous);
  select.value = stillThere ? previous : select.options[0].value;
}

function renderSelects() {
  fillSelect(fields.brand, data.brands, { first: '<option value="">— No brand —</option>' });
  fillSelect(fields.category, data.categories, { first: '<option value="">— No category —</option>' });
  fillSelect($('filter-brand'), data.brands, {
    first: '<option value="all">All brands</option>',
    last: '<option value="none">No brand</option>',
  });
  fillSelect($('filter-category'), data.categories, {
    first: '<option value="all">All categories</option>',
    last: '<option value="none">Uncategorized</option>',
  });
  filters.brand = $('filter-brand').value;
  filters.category = $('filter-category').value;
}

// ---------- Products table ----------

function matchesGroupFilter(value, filter) {
  if (filter === 'all') return true;
  if (filter === 'none') return !value;
  return value === filter;
}

function renderProductRows() {
  const query = filters.query.trim().toLowerCase();
  const rows = data.products.filter((p) => {
    if (!matchesGroupFilter(p.brandId, filters.brand)) return false;
    if (!matchesGroupFilter(p.categoryId, filters.category)) return false;
    if (filters.stock === 'in' && !p.inStock) return false;
    if (filters.stock === 'out' && p.inStock) return false;
    const text = `${displayName(p)} ${p.variant} ${nameOf(data.categories, p.categoryId)}`.toLowerCase();
    return !query || text.includes(query);
  });

  const orMuted = (text, fallback) => (text ? escapeHtml(text) : `<span class="muted">${fallback}</span>`);

  $('product-rows').innerHTML = rows.map((p) => `
    <tr>
      <td>
        <div class="cell-product">
          <img class="thumb" src="${escapeHtml(p.image)}" alt="">
          <div>
            <strong>${escapeHtml(p.name)}</strong>
            ${p.variant ? `<span class="sub">${escapeHtml(p.variant)}</span>` : ''}
          </div>
        </div>
      </td>
      <td>${orMuted(nameOf(data.brands, p.brandId), '—')}</td>
      <td>${orMuted(nameOf(data.categories, p.categoryId), 'Uncategorized')}</td>
      <td class="num">${orMuted(formatPrice(p.price), '—')}</td>
      <td>
        <button class="badge status-toggle${p.inStock ? '' : ' is-out'}" type="button" data-action="toggle-stock" data-id="${escapeHtml(p.id)}" title="Click to mark as ${p.inStock ? 'out of stock' : 'in stock'}">
          ${p.inStock ? 'In stock' : 'Out of stock'}
        </button>
      </td>
      <td class="actions-col">
        <button class="btn btn-outline btn-sm" type="button" data-action="edit" data-id="${escapeHtml(p.id)}">Edit</button>
        <button class="btn btn-danger btn-sm" type="button" data-action="delete" data-id="${escapeHtml(p.id)}">Delete</button>
      </td>
    </tr>`).join('');

  const empty = $('product-empty');
  empty.hidden = rows.length > 0;
  empty.textContent = data.products.length ? 'No products match your filters.' : 'No products yet. Click "Add product" to create one.';
}

$('product-search').addEventListener('input', (event) => {
  filters.query = event.target.value;
  renderProductRows();
});

for (const key of ['brand', 'category', 'stock']) {
  $(`filter-${key}`).addEventListener('change', (event) => {
    filters[key] = event.target.value;
    renderProductRows();
  });
}

$('product-rows').addEventListener('click', async (event) => {
  const button = event.target.closest('button[data-action]');
  if (!button) return;
  const product = data.products.find((p) => p.id === button.dataset.id);
  if (!product) return;

  const { action } = button.dataset;
  if (action === 'edit') {
    openProductDialog(product);
    return;
  }

  const label = displayName(product);
  try {
    if (action === 'toggle-stock') {
      const { brandId, name, variant, categoryId, price } = product;
      await api(`/api/products/${encodeURIComponent(product.id)}`, {
        method: 'PUT',
        body: { brandId, name, variant, categoryId, price, inStock: !product.inStock },
      });
      toast(`"${label}" marked as ${product.inStock ? 'out of stock' : 'in stock'}.`);
    } else if (action === 'delete') {
      if (!confirm(`Delete "${label}"? This cannot be undone.`)) return;
      await api(`/api/products/${encodeURIComponent(product.id)}`, { method: 'DELETE' });
      toast(`Deleted "${label}".`);
    }
    await loadData();
  } catch (error) {
    toast(error.message, 'error');
  }
});

// ---------- Categories & brands ----------

function renderGroupRows(key) {
  const items = data[key];
  $(`${key}-rows`).innerHTML = items.map((item) => {
    const id = escapeHtml(item.id);
    const count = countLinked(key, item.id);
    if (renaming?.key === key && renaming.id === item.id) {
      return `
        <tr class="is-editing">
          <td><input class="control row-input" type="text" maxlength="60" value="${escapeHtml(item.name)}" data-id="${id}" aria-label="New name"></td>
          <td class="num">${count}</td>
          <td class="actions-col">
            <button class="btn btn-sm" type="button" data-action="save" data-id="${id}">Save</button>
            <button class="btn btn-outline btn-sm" type="button" data-action="cancel" data-id="${id}">Cancel</button>
          </td>
        </tr>`;
    }
    return `
      <tr>
        <td>${escapeHtml(item.name)}</td>
        <td class="num">${count}</td>
        <td class="actions-col">
          <button class="btn btn-outline btn-sm" type="button" data-action="rename" data-id="${id}">Edit</button>
          <button class="btn btn-danger btn-sm" type="button" data-action="delete" data-id="${id}">Delete</button>
        </td>
      </tr>`;
  }).join('');
  $(`${key}-empty`).hidden = items.length > 0;

  const input = $(`${key}-rows`).querySelector('.row-input');
  if (input) {
    input.focus();
    input.select();
  }
}

async function saveRename(key, id, name) {
  const group = GROUPS[key];
  const item = data[key].find((i) => i.id === id);
  if (!item) return;
  if (!name.trim() || name.trim() === item.name) {
    renaming = null;
    renderGroupRows(key);
    return;
  }
  try {
    await api(`/api/${key}/${encodeURIComponent(id)}`, { method: 'PUT', body: { name } });
    renaming = null;
    toast(`Renamed ${group.label} to "${name.trim()}".`);
    await loadData();
  } catch (error) {
    toast(error.message, 'error');
  }
}

async function deleteGroupItem(key, item) {
  const group = GROUPS[key];
  const count = countLinked(key, item.id);
  const warning = count
    ? `\n\n${count} product${count > 1 ? 's' : ''} will ${group.afterDelete}.`
    : '';
  if (!confirm(`Delete ${group.label} "${item.name}"?${warning}`)) return;

  try {
    await api(`/api/${key}/${encodeURIComponent(item.id)}`, { method: 'DELETE' });
    toast(`Deleted ${group.label} "${item.name}".`);
    await loadData();
  } catch (error) {
    toast(error.message, 'error');
  }
}

for (const key of Object.keys(GROUPS)) {
  const group = GROUPS[key];

  $(`${key}-form`).addEventListener('submit', async (event) => {
    event.preventDefault();
    const input = $(`${key}-name`);
    const name = input.value.trim();
    if (!name) return;
    try {
      await api(`/api/${key}`, { method: 'POST', body: { name } });
      input.value = '';
      toast(`Added ${group.label} "${name}".`);
      await loadData();
    } catch (error) {
      toast(error.message, 'error');
    }
  });

  const rows = $(`${key}-rows`);

  rows.addEventListener('click', (event) => {
    const button = event.target.closest('button[data-action]');
    if (!button) return;
    const { action, id } = button.dataset;
    const item = data[key].find((i) => i.id === id);
    if (!item) return;

    if (action === 'rename') {
      renaming = { key, id };
      renderGroupRows(key);
    } else if (action === 'cancel') {
      renaming = null;
      renderGroupRows(key);
    } else if (action === 'save') {
      saveRename(key, id, rows.querySelector('.row-input').value);
    } else if (action === 'delete') {
      deleteGroupItem(key, item);
    }
  });

  rows.addEventListener('keydown', (event) => {
    if (!event.target.classList.contains('row-input')) return;
    if (event.key === 'Enter') {
      event.preventDefault();
      saveRename(key, event.target.dataset.id, event.target.value);
    } else if (event.key === 'Escape') {
      renaming = null;
      renderGroupRows(key);
    }
  });
}

// ---------- Product drawer ----------

function openProductDialog(product = null) {
  form.reset();
  editingId = product?.id || null;
  pendingImageData = null;
  setMessage($('form-message'), '');

  fields.brand.value = product?.brandId || '';
  fields.name.value = product?.name || '';
  fields.variant.value = product?.variant || '';
  fields.category.value = product?.categoryId || '';
  fields.price.value = product?.price ?? '';
  fields.inStock.checked = product ? product.inStock : true;
  preview.src = product?.image || DEFAULT_PREVIEW;

  $('form-title').textContent = product ? 'Edit product' : 'Add product';
  $('save-btn').textContent = product ? 'Save changes' : 'Add product';
  dialog.showModal();
  fields.name.focus();
}

$('new-product-btn').addEventListener('click', () => openProductDialog());
$('close-dialog').addEventListener('click', () => dialog.close());
$('cancel-btn').addEventListener('click', () => dialog.close());

dialog.addEventListener('click', (event) => {
  if (event.target === dialog) dialog.close();
});

function readAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new Error('Could not read that image file'));
    reader.readAsDataURL(file);
  });
}

function resizeImage(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      const scale = Math.min(1, MAX_IMAGE_SIDE / Math.max(img.width, img.height));
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(img.width * scale);
      canvas.height = Math.round(img.height * scale);
      canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
      // WEBP keeps transparency; browsers without WEBP encoding fall back to PNG.
      resolve(canvas.toDataURL('image/webp', 0.9));
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Could not read that image file'));
    };
    img.src = url;
  });
}

fields.image.addEventListener('change', async () => {
  const file = fields.image.files[0];
  if (!file) return;
  try {
    pendingImageData = file.type === 'image/gif' ? await readAsDataUrl(file) : await resizeImage(file);
    preview.src = pendingImageData;
  } catch (error) {
    pendingImageData = null;
    fields.image.value = '';
    setMessage($('form-message'), error.message, 'error');
  }
});

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  if (!fields.name.value.trim()) {
    setMessage($('form-message'), 'Product name is required.', 'error');
    fields.name.focus();
    return;
  }

  const body = {
    brandId: fields.brand.value,
    name: fields.name.value,
    variant: fields.variant.value,
    categoryId: fields.category.value,
    price: fields.price.value,
    inStock: fields.inStock.checked,
    imageData: pendingImageData,
  };

  const saveBtn = $('save-btn');
  saveBtn.disabled = true;
  try {
    if (editingId) {
      await api(`/api/products/${encodeURIComponent(editingId)}`, { method: 'PUT', body });
    } else {
      await api('/api/products', { method: 'POST', body });
    }
    toast(editingId ? 'Changes saved.' : 'Product added.');
    dialog.close();
    await loadData();
  } catch (error) {
    setMessage($('form-message'), error.message, 'error');
  } finally {
    saveBtn.disabled = false;
  }
});

if (getPassword()) {
  api('/api/login', { method: 'POST' }).then(showAdmin).catch(() => {});
}
