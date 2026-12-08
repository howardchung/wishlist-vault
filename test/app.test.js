import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { categorizeItem } from '../public/categorizer.js';
import { createGitHubClient } from '../public/github-client.js';
import { extractMetadataFromHtml, parsePriceValue } from '../src/scraper.js';
import { runWishlistBot } from '../scripts/wishlist-bot.js';

// 1x1 transparent PNG
const TINY_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
  'base64'
);

test('categorizeItem classifies diverse item types automatically', () => {
  const cases = [
    {
      input: { title: 'Sony WH-1000XM5 Wireless Noise-Cancelling Headphones', url: 'https://sony.com/headphones' },
      expected: 'Electronics & Tech',
    },
    {
      input: { title: 'Fellow Stagg EKG Electric Pour-Over Kettle', description: 'Precision temperature gooseneck kettle for coffee', url: 'https://fellowproducts.com/products/stagg-ekg' },
      expected: 'Kitchen & Dining',
    },
    {
      input: { title: 'Merino Wool Crewneck Sweater', description: 'Soft knit sweater in navy', url: 'https://everlane.com/sweaters/merino' },
      expected: 'Clothing & Apparel',
    },
    {
      input: { title: 'Designing Data-Intensive Applications (Hardcover)', schemaType: 'Book', url: 'https://bookshop.org/p/books/ddia' },
      expected: 'Books & Media',
    },
    {
      input: { title: 'Nike Pegasus 41 Running Shoes', url: 'https://nike.com/t/pegasus-41' },
      expected: 'Shoes & Accessories',
    },
    {
      input: { title: 'Osprey Ultralight 2-Person Camping Tent', description: 'Lightweight backpacking and hiking tent', url: 'https://rei.com/product/tent' },
      expected: 'Sports & Outdoors',
    },
    {
      input: { title: 'The Ordinary Niacinamide 10% Skincare Serum', url: 'https://sephora.com/product/serum' },
      expected: 'Beauty & Personal Care',
    },
    {
      input: { title: 'Elden Ring Shadow of the Erdtree', schemaType: 'VideoGame', url: 'https://store.steampowered.com/app/1245620' },
      expected: 'Gaming & Hobbies',
    },
    {
      input: { title: 'Mid-Century Walnut Bookshelf & Floor Lamp', url: 'https://westelm.com/products/bookshelf' },
      expected: 'Home & Living',
    },
    {
      input: { title: 'Ceremonial Grade Uji Matcha Tea Tin', description: 'Single-origin Japanese green tea powder', url: 'https://example.com/matcha' },
      expected: 'Food & Drink',
    },
  ];

  for (const { input, expected } of cases) {
    const res = categorizeItem(input);
    assert.equal(res.category, expected, `Expected "${input.title}" -> ${expected}, got ${res.category}`);
    assert.ok(res.confidence > 0);
  }
});

test('parsePriceValue and extractMetadataFromHtml parse JSON-LD product pages', () => {
  assert.equal(parsePriceValue('$199.95'), 199.95);
  assert.equal(parsePriceValue('€ 1.299,50'), 1299.5);
  assert.equal(parsePriceValue(''), null);

  const html = `
    <html><head>
      <script type="application/ld+json">
        {"@type":"Product","name":"Breville Barista Express","description":"Espresso machine with burr grinder.","image":"/img/breville.png","offers":{"price":"699.95","priceCurrency":"USD"}}
      </script>
    </head><body></body></html>
  `;
  const meta = extractMetadataFromHtml(html, 'https://shop.example.com/breville');
  assert.equal(meta.title, 'Breville Barista Express');
  assert.equal(meta.price, 699.95);
  assert.equal(meta.currency, 'USD');
  assert.equal(meta.imageUrl, 'https://shop.example.com/img/breville.png');
});

test('PWA github-client reads/writes wishlist, archives private images, and dispatches workflow', async () => {
  const files = new Map();
  let shaCounter = 1;
  let dispatchedMode = null;
  const token = 'ghp_test_client_token';

  const mockGithub = http.createServer(async (req, res) => {
    if (req.headers.authorization !== `Bearer ${token}`) {
      res.writeHead(401, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ message: 'Bad credentials' }));
    }

    const reqUrl = new URL(req.url, 'http://127.0.0.1');
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const body = chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {};

    if (reqUrl.pathname === '/repos/octocat/wishlist' && req.method === 'GET') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ full_name: 'octocat/wishlist', private: true, default_branch: 'main' }));
    }

    if (reqUrl.pathname === '/repos/octocat/wishlist/actions/workflows/wishlist-bot.yml/dispatches' && req.method === 'POST') {
      dispatchedMode = body.inputs?.mode || null;
      res.writeHead(204);
      return res.end();
    }

    const prefix = '/repos/octocat/wishlist/contents/';
    if (reqUrl.pathname.startsWith(prefix)) {
      const filePath = decodeURIComponent(reqUrl.pathname.slice(prefix.length));
      if (req.method === 'GET') {
        const entry = files.get(filePath);
        if (!entry) {
          res.writeHead(404, { 'Content-Type': 'application/json' });
          return res.end(JSON.stringify({ message: 'Not Found' }));
        }
        if ((req.headers.accept || '').includes('application/vnd.github.raw')) {
          res.writeHead(200, { 'Content-Type': 'application/octet-stream' });
          return res.end(entry.buffer);
        }
        res.writeHead(200, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ path: filePath, sha: entry.sha, content: entry.buffer.toString('base64') }));
      }
      if (req.method === 'PUT') {
        const existing = files.get(filePath);
        if (existing && body.sha !== existing.sha) {
          res.writeHead(409, { 'Content-Type': 'application/json' });
          return res.end(JSON.stringify({ message: 'SHA mismatch' }));
        }
        const sha = `sha-${shaCounter++}`;
        files.set(filePath, { buffer: Buffer.from(body.content, 'base64'), sha });
        res.writeHead(existing ? 200 : 201, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ content: { path: filePath, sha } }));
      }
      if (req.method === 'DELETE') {
        const existing = files.get(filePath);
        if (!existing || body.sha !== existing.sha) {
          res.writeHead(409, { 'Content-Type': 'application/json' });
          return res.end(JSON.stringify({ message: 'SHA mismatch' }));
        }
        files.delete(filePath);
        res.writeHead(200, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ commit: { sha: `sha-${shaCounter++}` } }));
      }
    }

    res.writeHead(404);
    res.end();
  });

  await new Promise((r) => mockGithub.listen(0, '127.0.0.1', r));
  const apiBase = `http://127.0.0.1:${mockGithub.address().port}`;

  try {
    const client = createGitHubClient({ token, owner: 'octocat', repo: 'wishlist', branch: 'main', apiBase });
    const info = await client.verifyConnection();
    assert.equal(info.fullName, 'octocat/wishlist');
    assert.equal(info.private, true);

    const imgPath = await client.uploadImage('item-1', new Uint8Array(TINY_PNG), '.png');
    assert.equal(imgPath, 'images/item-1.png');

    await client.mutateItems(
      (items) => ({
        nextItems: [{ id: 'item-1', url: 'https://example.com/item', title: 'Test Item', imagePath: imgPath }, ...items],
        result: true,
      }),
      'Add item-1'
    );

    const loaded = await client.loadItems();
    assert.equal(loaded.length, 1);
    assert.equal(loaded[0].title, 'Test Item');

    const imgData = await client.fetchImageBytes(imgPath);
    assert.deepEqual(Buffer.from(imgData.bytes), TINY_PNG);

    await client.triggerWorkflow('check-links');
    assert.equal(dispatchedMode, 'check-links');

    await client.deleteImage(imgPath);
    assert.ok(!files.has(imgPath));
  } finally {
    await new Promise((r) => mockGithub.close(r));
  }
});

test('PWA github-client supports unauthenticated read-only mode on public repos', async () => {
  const sampleItems = [{ id: 'pub-1', url: 'https://example.com', title: 'Public Item', imagePath: 'images/pub-1.png' }];
  const payload = Buffer.from(JSON.stringify({ version: 1, items: sampleItems }), 'utf8').toString('base64');

  const mockPublicGithub = http.createServer((req, res) => {
    // Ensure no Authorization header is sent when token is omitted
    assert.equal(req.headers.authorization, undefined);
    const reqUrl = new URL(req.url, 'http://127.0.0.1');
    if (reqUrl.pathname === '/repos/octocat/public-wishlist') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ full_name: 'octocat/public-wishlist', private: false, default_branch: 'main' }));
    }
    if (reqUrl.pathname === '/repos/octocat/public-wishlist/contents/data/wishlist.json') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ sha: 'sha-pub-1', content: payload }));
    }
    res.writeHead(404);
    res.end();
  });

  await new Promise((r) => mockPublicGithub.listen(0, '127.0.0.1', r));
  const apiBase = `http://127.0.0.1:${mockPublicGithub.address().port}`;

  try {
    const client = createGitHubClient({ owner: 'octocat', repo: 'public-wishlist', branch: 'main', apiBase });
    assert.equal(client.canWrite, false);

    const info = await client.verifyConnection();
    assert.equal(info.private, false);
    assert.equal(info.canWrite, false);

    const items = await client.loadItems();
    assert.equal(items.length, 1);
    assert.equal(items[0].title, 'Public Item');
    assert.equal(
      client.getPublicImageUrl('images/pub-1.png'),
      'https://raw.githubusercontent.com/octocat/public-wishlist/main/images/pub-1.png'
    );
  } finally {
    await new Promise((r) => mockPublicGithub.close(r));
  }
});

test('GitHub Actions wishlist-bot enriches new links and preserves snapshots when listings are removed', async () => {
  process.env.ALLOW_LOCAL_FETCH = '1';
  const tmpRepo = await fs.mkdtemp(path.join(os.tmpdir(), 'wishlist-bot-test-'));

  let listingRemoved = false;
  const merchant = http.createServer((req, res) => {
    if (listingRemoved) {
      res.writeHead(410);
      return res.end('Gone');
    }
    if (req.url === '/product/keyboard') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      return res.end(`
        <html><head>
          <script type="application/ld+json">
            {"@type":"Product","name":"Keychron Q1 Pro Mechanical Keyboard","description":"Wireless CNC aluminum mechanical keyboard.","image":"/kb.png","offers":{"price":"199.00","priceCurrency":"USD"}}
          </script>
        </head><body></body></html>
      `);
    }
    if (req.url === '/kb.png') {
      res.writeHead(200, { 'Content-Type': 'image/png' });
      return res.end(TINY_PNG);
    }
    res.writeHead(404);
    res.end();
  });

  await new Promise((r) => merchant.listen(0, '127.0.0.1', r));
  const productUrl = `http://127.0.0.1:${merchant.address().port}/product/keyboard`;

  try {
    // 1. Simulate PWA committing a bare URL with needsEnrichment: true
    const dataFile = path.join(tmpRepo, 'data', 'wishlist.json');
    await fs.mkdir(path.dirname(dataFile), { recursive: true });
    await fs.writeFile(
      dataFile,
      JSON.stringify({
        version: 1,
        items: [
          {
            id: 'kb-1',
            url: productUrl,
            title: '127.0.0.1',
            titlePlaceholder: true,
            description: '',
            price: null,
            currency: 'USD',
            category: 'Other',
            needsEnrichment: true,
          },
        ],
      })
    );

    // 2. GitHub Action runs in enrich mode
    const enrichRes = await runWishlistBot({ repoRoot: tmpRepo, mode: 'enrich' });
    assert.equal(enrichRes.changed, true);
    assert.equal(enrichRes.processed, 1);

    let saved = JSON.parse(await fs.readFile(dataFile, 'utf8'));
    let item = saved.items[0];
    assert.equal(item.title, 'Keychron Q1 Pro Mechanical Keyboard');
    assert.equal(item.price, 199);
    assert.equal(item.category, 'Electronics & Tech');
    assert.equal(item.needsEnrichment, false);
    assert.equal(item.linkStatus, 'live');
    assert.equal(item.imagePath, 'images/kb-1.png');

    const savedImg = await fs.readFile(path.join(tmpRepo, item.imagePath));
    assert.deepEqual(savedImg, TINY_PNG);

    // 3. Original listing is removed (HTTP 410); GitHub Action runs check-links
    listingRemoved = true;
    const checkRes = await runWishlistBot({ repoRoot: tmpRepo, mode: 'check-links' });
    assert.equal(checkRes.changed, true);

    saved = JSON.parse(await fs.readFile(dataFile, 'utf8'));
    item = saved.items[0];
    assert.equal(item.linkStatus, 'removed');
    assert.equal(item.title, 'Keychron Q1 Pro Mechanical Keyboard');
    assert.equal(item.price, 199);
    assert.equal(item.description, 'Wireless CNC aluminum mechanical keyboard.');
    assert.equal(item.imagePath, 'images/kb-1.png');

    // 4. --retry-failed retries items that previously recorded an enrichmentError
    listingRemoved = false;
    await fs.writeFile(
      dataFile,
      JSON.stringify({
        version: 1,
        items: [
          {
            id: 'kb-retry',
            url: productUrl,
            title: '127.0.0.1',
            description: '',
            price: null,
            currency: 'USD',
            category: 'Other',
            needsEnrichment: false,
            enrichmentError: 'Site returned HTTP 503',
          },
        ],
      })
    );

    const skipRes = await runWishlistBot({ repoRoot: tmpRepo, mode: 'enrich', retryFailed: false });
    assert.equal(skipRes.processed, 0);

    const retryRes = await runWishlistBot({ repoRoot: tmpRepo, mode: 'enrich', retryFailed: true });
    assert.equal(retryRes.processed, 1);
    assert.equal(retryRes.changed, true);

    saved = JSON.parse(await fs.readFile(dataFile, 'utf8'));
    assert.equal(saved.items[0].title, 'Keychron Q1 Pro Mechanical Keyboard');
    assert.equal(saved.items[0].price, 199);
    assert.equal(saved.items[0].enrichmentError, null);
    assert.equal(saved.items[0].imagePath, 'images/kb-retry.png');
  } finally {
    await new Promise((r) => merchant.close(r));
    await fs.rm(tmpRepo, { recursive: true, force: true });
    delete process.env.ALLOW_LOCAL_FETCH;
  }
});
