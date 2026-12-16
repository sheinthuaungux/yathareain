const ALL = 'all';
const state = { products: [], categories: [], brands: [], brand: ALL, query: '' };

const grid = document.getElementById('product-grid');
const search = document.getElementById('search');
const brandFilter = document.getElementById('brand-filter');
const brandField = brandFilter.closest('.field-brand');

document.getElementById('year').textContent = new Date().getFullYear();

function syncBrandFieldState() {
  brandField?.classList.toggle('is-all', state.brand === ALL);
}

function renderBrandOptions() {
  const usedBrandIds = new Set(state.products.map((p) => p.brandId).filter(Boolean));
  const brands = state.brands
    .filter((b) => usedBrandIds.has(b.id))
    .slice()
    .sort((a, b) => a.name.localeCompare(b.name, 'my'));

  brandFilter.innerHTML = [
    `<option value="${ALL}">All brands</option>`,
    ...brands.map((b) => `<option value="${escapeHtml(b.id)}">${escapeHtml(b.name)}</option>`),
  ].join('');

  brandFilter.value = state.brand;
  syncBrandFieldState();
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
    const inBrand = state.brand === ALL || p.brandId === state.brand;
    const text = `${fullProductName(p, state.brands)} ${p.variant} ${nameOf(state.categories, p.categoryId)}`.toLowerCase();
    return inBrand && (!query || text.includes(query));
  });

  grid.innerHTML = visible.length
    ? visible.map(productCard).join('')
    : '<p class="empty-state">No products found.</p>';
}

brandFilter.addEventListener('change', () => {
  state.brand = brandFilter.value || ALL;
  syncBrandFieldState();
  renderProducts();
});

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
    renderBrandOptions();
    renderProducts();
  } catch (error) {
    console.error(error);
    grid.innerHTML = '<p class="empty-state">Could not load products. Please try again later.</p>';
  }
}

loadProducts();
