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

function getCatalog() {
  if (typeof CATALOG === 'undefined') throw new Error('Catalog not loaded');
  return CATALOG;
}

function nameOf(items, id) {
  return items.find((item) => item.id === id)?.name || '';
}

function fullProductName(product, brands) {
  return [nameOf(brands, product.brandId), product.name].filter(Boolean).join(' ');
}
