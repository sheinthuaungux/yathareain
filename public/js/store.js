const ALL = 'all';
const state = { products: [], categories: [], brands: [], category: ALL, query: '' };

const grid = document.getElementById('product-grid');
const chips = document.getElementById('category-chips');
const search = document.getElementById('search');

document.getElementById('year').textContent = new Date().getFullYear();

function renderChips() {
  if (!chips) return;
  const options = [{ id: ALL, name: 'All' }, ...state.categories];
  chips.innerHTML = options
    .map((c) => `<button type="button" class="chip" data-category="${escapeHtml(c.id)}" aria-pressed="${c.id === state.category}">${escapeHtml(c.name)}</button>`)
    .join('');
}

function productCard(product) {
  const out = !product.inStock;
  const brand = nameOf(state.brands, product.brandId);
  return `
    <article class="product-card${out ? ' is-out' : ''}">
      <div class="product-image">
        <img src="${escapeHtml(product.image)}" alt="${escapeHtml(fullProductName(product, state.brands))}" loading="lazy">
      </div>
      <div class="product-body">
        ${brand ? `<p class="product-brand">${escapeHtml(brand)}</p>` : ''}
        <h3 class="product-name">${escapeHtml(product.name)}</h3>
        ${product.variant ? `<p class="product-variant">${escapeHtml(product.variant)}</p>` : ''}
        <div class="product-meta">
          <span class="product-price">${escapeHtml(formatPrice(product.price))}</span>
          <span class="badge${out ? ' is-out' : ''}">${out ? 'Out of stock' : 'In stock'}</span>
        </div>
      </div>
    </article>`;
}

function renderProducts() {
  const query = state.query.trim().toLowerCase();
  const visible = state.products.filter((p) => {
    const inCategory = state.category === ALL || p.categoryId === state.category;
    const text = `${fullProductName(p, state.brands)} ${p.variant} ${nameOf(state.categories, p.categoryId)}`.toLowerCase();
    return inCategory && (!query || text.includes(query));
  });

  grid.innerHTML = visible.length
    ? visible.map(productCard).join('')
    : '<p class="empty-state">No products found.</p>';
}

if (chips) {
  chips.addEventListener('click', (event) => {
    const chip = event.target.closest('.chip');
    if (!chip) return;
    state.category = chip.dataset.category;
    renderChips();
    renderProducts();
  });
}

search.addEventListener('input', () => {
  state.query = search.value;
  renderProducts();
});

function loadProducts() {
  try {
    const catalog = getCatalog();
    state.products = catalog.products;
    state.categories = catalog.categories;
    state.brands = catalog.brands;
    renderChips();
    renderProducts();
  } catch (error) {
    console.error(error);
    grid.innerHTML = '<p class="empty-state">Could not load products. Please try again later.</p>';
  }
}

loadProducts();
