function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (char) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  })[char]);
}

function formatPrice(price) {
  if (price === null || price === undefined) return '';
  return `฿${Number(price).toLocaleString('en-US', { maximumFractionDigits: 2 })}`;
}

async function fetchCatalog() {
  const responses = await Promise.all(['products', 'categories', 'brands'].map((key) => fetch(`/api/${key}`)));
  if (responses.some((res) => !res.ok)) throw new Error('Could not load products');
  const [{ products }, { categories }, { brands }] = await Promise.all(responses.map((res) => res.json()));
  return { products, categories, brands };
}

function nameOf(items, id) {
  return items.find((item) => item.id === id)?.name || '';
}

function fullProductName(product, brands) {
  return [nameOf(brands, product.brandId), product.name].filter(Boolean).join(' ');
}
