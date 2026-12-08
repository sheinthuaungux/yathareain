import { createServer } from 'node:http';
import { readFile, writeFile, rename, mkdir, unlink } from 'node:fs/promises';
import { join, extname, normalize, sep } from 'node:path';
import { randomUUID, timingSafeEqual, createHash } from 'node:crypto';

const PORT = Number(process.env.PORT) || 3000;
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'yathareain';

const ROOT = import.meta.dirname;
const PUBLIC_DIR = join(ROOT, 'public');
const UPLOAD_DIR = join(PUBLIC_DIR, 'uploads');
const PRODUCTS_FILE = join(ROOT, 'data', 'products.json');
const CATEGORIES_FILE = join(ROOT, 'data', 'categories.json');
const BRANDS_FILE = join(ROOT, 'data', 'brands.json');
const MAX_BODY_BYTES = 8 * 1024 * 1024;

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
};

// SVG uploads are rejected because they can carry scripts.
const UPLOAD_TYPES = {
  'image/png': '.png',
  'image/jpeg': '.jpg',
  'image/webp': '.webp',
  'image/gif': '.gif',
};

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

// ---------- Data store ----------

let writeQueue = Promise.resolve();

async function readJson(file) {
  try {
    return JSON.parse(await readFile(file, 'utf8'));
  } catch (error) {
    if (error.code === 'ENOENT') return [];
    throw error;
  }
}

function saveJson(file, data) {
  const task = writeQueue.then(async () => {
    const tmp = `${file}.tmp`;
    await writeFile(tmp, JSON.stringify(data, null, 2) + '\n');
    await rename(tmp, file);
  });
  writeQueue = task.catch(() => {});
  return task;
}

const readProducts = () => readJson(PRODUCTS_FILE);
const saveProducts = (products) => saveJson(PRODUCTS_FILE, products);
// Simple named lists that products link to by id.
const GROUPS = {
  categories: { file: CATEGORIES_FILE, label: 'Category', productField: 'categoryId' },
  brands: { file: BRANDS_FILE, label: 'Brand', productField: 'brandId' },
};

function cleanText(value, field, { required = false, max = 160 } = {}) {
  const text = typeof value === 'string' ? value.trim() : '';
  if (required && !text) throw new HttpError(400, `${field} is required`);
  if (text.length > max) throw new HttpError(400, `${field} must be ${max} characters or fewer`);
  return text;
}

function cleanPrice(value) {
  if (value === '' || value === null || value === undefined) return null;
  const price = Number(value);
  if (!Number.isFinite(price) || price < 0) throw new HttpError(400, 'Price must be a positive number');
  return Math.round(price * 100) / 100;
}

async function saveUploadedImage(dataUrl) {
  const match = /^data:(image\/[a-z+]+);base64,(.+)$/i.exec(dataUrl || '');
  if (!match) throw new HttpError(400, 'Image must be a PNG, JPG, WEBP or GIF file');
  const ext = UPLOAD_TYPES[match[1].toLowerCase()];
  if (!ext) throw new HttpError(400, 'Image must be a PNG, JPG, WEBP or GIF file');

  await mkdir(UPLOAD_DIR, { recursive: true });
  const fileName = `${randomUUID()}${ext}`;
  await writeFile(join(UPLOAD_DIR, fileName), Buffer.from(match[2], 'base64'));
  return `/uploads/${fileName}`;
}

async function deleteUploadedImage(imagePath) {
  if (!imagePath?.startsWith('/uploads/')) return;
  const file = safePublicPath(imagePath);
  if (file) await unlink(file).catch(() => {});
}

async function cleanGroupId(group, value) {
  if (!value) return null;
  const items = await readJson(group.file);
  if (!items.some((item) => item.id === value)) {
    throw new HttpError(400, `That ${group.label.toLowerCase()} no longer exists`);
  }
  return value;
}

async function buildProduct(input, existing = {}) {
  const product = {
    id: existing.id || randomUUID(),
    brandId: await cleanGroupId(GROUPS.brands, input.brandId),
    name: cleanText(input.name, 'Name', { required: true }),
    variant: cleanText(input.variant, 'Variant / weight'),
    categoryId: await cleanGroupId(GROUPS.categories, input.categoryId),
    price: cleanPrice(input.price),
    inStock: input.inStock !== false,
    image: existing.image || '/images/placeholders/no-image.svg',
    createdAt: existing.createdAt || new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
  if (input.imageData) product.image = await saveUploadedImage(input.imageData);
  return product;
}

// ---------- HTTP helpers ----------

function sendJson(res, status, body) {
  res.writeHead(status, { 'Content-Type': MIME_TYPES['.json'], 'Cache-Control': 'no-store' });
  res.end(body === undefined ? '' : JSON.stringify(body));
}

async function readJsonBody(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_BODY_BYTES) throw new HttpError(413, 'Upload is too large (max 8 MB)');
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
  } catch {
    throw new HttpError(400, 'Invalid JSON body');
  }
}

function digest(value) {
  return createHash('sha256').update(String(value)).digest();
}

function requireAdmin(req) {
  const given = req.headers['x-admin-password'] || '';
  if (!timingSafeEqual(digest(given), digest(ADMIN_PASSWORD))) {
    throw new HttpError(401, 'Wrong admin password');
  }
}

function safePublicPath(urlPath) {
  const decoded = decodeURIComponent(urlPath);
  const file = normalize(join(PUBLIC_DIR, decoded));
  return file.startsWith(PUBLIC_DIR + sep) ? file : null;
}

// ---------- Routes ----------

async function handleApi(req, res, pathname) {
  if (pathname === '/api/products' && req.method === 'GET') {
    return sendJson(res, 200, { products: await readProducts() });
  }

  if (pathname === '/api/login' && req.method === 'POST') {
    requireAdmin(req);
    return sendJson(res, 204);
  }

  if (pathname === '/api/products' && req.method === 'POST') {
    requireAdmin(req);
    const products = await readProducts();
    const product = await buildProduct(await readJsonBody(req));
    products.push(product);
    await saveProducts(products);
    return sendJson(res, 201, { product });
  }

  const match = /^\/api\/products\/([\w-]+)$/.exec(pathname);
  if (match && (req.method === 'PUT' || req.method === 'DELETE')) {
    requireAdmin(req);
    const products = await readProducts();
    const index = products.findIndex((p) => p.id === match[1]);
    if (index === -1) throw new HttpError(404, 'Product not found');
    const existing = products[index];

    if (req.method === 'DELETE') {
      products.splice(index, 1);
      await saveProducts(products);
      await deleteUploadedImage(existing.image);
      return sendJson(res, 204);
    }

    const product = await buildProduct(await readJsonBody(req), existing);
    products[index] = product;
    await saveProducts(products);
    if (product.image !== existing.image) await deleteUploadedImage(existing.image);
    return sendJson(res, 200, { product });
  }

  const groupMatch = /^\/api\/(categories|brands)(?:\/([\w-]+))?$/.exec(pathname);
  if (groupMatch) return handleGroup(req, res, groupMatch[1], groupMatch[2]);

  throw new HttpError(404, 'Not found');
}

async function handleGroup(req, res, key, id) {
  const group = GROUPS[key];
  const items = await readJson(group.file);

  if (!id && req.method === 'GET') {
    return sendJson(res, 200, { [key]: items });
  }

  requireAdmin(req);

  const readName = async () => {
    const name = cleanText((await readJsonBody(req)).name, `${group.label} name`, { required: true, max: 60 });
    const duplicate = items.find((item) => item.id !== id && item.name.toLowerCase() === name.toLowerCase());
    if (duplicate) throw new HttpError(409, `${group.label} "${duplicate.name}" already exists`);
    return name;
  };

  if (!id && req.method === 'POST') {
    const now = new Date().toISOString();
    const item = { id: randomUUID(), name: await readName(), createdAt: now, updatedAt: now };
    items.push(item);
    await saveJson(group.file, items);
    return sendJson(res, 201, { item });
  }

  const index = id ? items.findIndex((item) => item.id === id) : -1;
  if (index === -1) throw new HttpError(404, `${group.label} not found`);

  if (req.method === 'PUT') {
    items[index] = { ...items[index], name: await readName(), updatedAt: new Date().toISOString() };
    await saveJson(group.file, items);
    return sendJson(res, 200, { item: items[index] });
  }

  if (req.method === 'DELETE') {
    items.splice(index, 1);
    await saveJson(group.file, items);

    // Products keep existing; they just lose the link to the deleted item.
    const products = await readProducts();
    let cleared = 0;
    for (const product of products) {
      if (product[group.productField] === id) {
        product[group.productField] = null;
        cleared += 1;
      }
    }
    if (cleared) await saveProducts(products);
    return sendJson(res, 200, { clearedProducts: cleared });
  }

  throw new HttpError(405, 'Method not allowed');
}

async function handleStatic(req, res, pathname) {
  if (req.method !== 'GET' && req.method !== 'HEAD') throw new HttpError(405, 'Method not allowed');

  const aliases = { '/': '/index.html', '/admin': '/admin.html' };
  const file = safePublicPath(aliases[pathname] || pathname);
  if (!file) throw new HttpError(404, 'Not found');

  let body;
  try {
    body = await readFile(file);
  } catch {
    throw new HttpError(404, 'Not found');
  }
  res.writeHead(200, {
    'Content-Type': MIME_TYPES[extname(file).toLowerCase()] || 'application/octet-stream',
    'Cache-Control': 'no-cache',
  });
  res.end(req.method === 'HEAD' ? undefined : body);
}

const server = createServer(async (req, res) => {
  const { pathname } = new URL(req.url, 'http://localhost');
  try {
    if (pathname.startsWith('/api/')) await handleApi(req, res, pathname);
    else await handleStatic(req, res, pathname);
  } catch (error) {
    const status = error.status || 500;
    if (status === 500) console.error(error);
    if (pathname.startsWith('/api/')) sendJson(res, status, { error: status === 500 ? 'Server error' : error.message });
    else {
      res.writeHead(status, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end(status === 404 ? 'Not found' : 'Server error');
    }
  }
});

server.listen(PORT, () => {
  console.log(`Yathar Eain store:  http://localhost:${PORT}`);
  console.log(`Product admin:      http://localhost:${PORT}/admin`);
  if (!process.env.ADMIN_PASSWORD) console.log('Admin password: "yathareain" (set ADMIN_PASSWORD to change it)');
});
