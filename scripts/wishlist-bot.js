import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { categorizeItem, CATEGORIES } from '../public/categorizer.js';
import {
  fetchAndExtract,
  fetchImageBuffer,
  checkLinkStatus,
} from '../src/scraper.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DEFAULT_ROOT = path.resolve(__dirname, '..');

async function readWishlistFile(fullDataPath) {
  try {
    const raw = await fs.readFile(fullDataPath, 'utf8');
    const parsed = JSON.parse(raw);
    const items = Array.isArray(parsed) ? parsed : Array.isArray(parsed.items) ? parsed.items : [];
    return items;
  } catch (err) {
    if (err.code === 'ENOENT') return [];
    throw err;
  }
}

async function writeWishlistFile(fullDataPath, items) {
  await fs.mkdir(path.dirname(fullDataPath), { recursive: true });
  const payload = JSON.stringify(
    {
      version: 1,
      updatedAt: new Date().toISOString(),
      items,
    },
    null,
    2
  );
  await fs.writeFile(fullDataPath, `${payload}\n`, 'utf8');
}

export async function runWishlistBot({
  repoRoot = DEFAULT_ROOT,
  mode = 'enrich',
  retryFailed = false,
  dataPath = 'data/wishlist.json',
  imagesPrefix = 'images',
} = {}) {
  const fullDataPath = path.join(repoRoot, dataPath);
  const fullImagesDir = path.join(repoRoot, imagesPrefix);
  const items = await readWishlistFile(fullDataPath);

  if (items.length === 0) {
    return { mode, changed: false, processed: 0 };
  }

  let changed = false;
  let processed = 0;

  if (mode === 'enrich') {
    for (const item of items) {
      const isFailed =
        Boolean(item.enrichmentError) ||
        Boolean(item.titlePlaceholder) ||
        (!item.imagePath && (item.price === null || item.price === undefined) && !item.description);

      if (!item.needsEnrichment && !(retryFailed && isFailed)) continue;
      processed++;

      let extracted;
      try {
        extracted = await fetchAndExtract(item.url);
      } catch (err) {
        extracted = {
          ok: false,
          linkStatus: 'unknown',
          error: err.message,
        };
      }

      const now = new Date().toISOString();
      const domain = extracted.sourceDomain || item.sourceDomain || '';

      // Respect any manual title/description/price the user already typed
      const hasCustomTitle = item.title && item.title !== domain && item.title !== item.url && !item.titlePlaceholder;
      const title = hasCustomTitle ? item.title : (extracted.title || item.title || domain || item.url);
      const description = item.description ? item.description : (extracted.description || '');
      const price = item.price !== null && item.price !== undefined ? item.price : (extracted.price ?? null);
      const currency = item.price !== null && item.price !== undefined
        ? (item.currency || 'USD')
        : (extracted.currency || item.currency || 'USD');

      // Archive product image into repo if not already archived
      let imagePath = item.imagePath || null;
      const originalImageUrl = item.originalImageUrl || extracted.imageUrl || null;
      if (!imagePath && originalImageUrl) {
        const downloaded = await fetchImageBuffer(originalImageUrl);
        if (downloaded) {
          await fs.mkdir(fullImagesDir, { recursive: true });
          const filename = `${item.id}${downloaded.ext}`;
          await fs.writeFile(path.join(fullImagesDir, filename), downloaded.buffer);
          imagePath = `${imagesPrefix}/${filename}`;
        }
      }

      const autoCat = categorizeItem({
        title,
        description,
        url: item.url,
        sourceDomain: domain,
        schemaCategory: extracted.schemaCategory || '',
        schemaType: extracted.schemaType || '',
      });

      const keepManualCategory = item.manualCategory && CATEGORIES.includes(item.category);
      const category = keepManualCategory ? item.category : autoCat.category;

      item.title = title;
      item.titlePlaceholder = false;
      item.description = description;
      item.price = price;
      item.currency = currency;
      item.sourceDomain = domain;
      item.category = category;
      item.autoCategory = autoCat.category;
      item.categoryReason = autoCat.reason;
      item.imagePath = imagePath;
      item.originalImageUrl = originalImageUrl;
      item.linkStatus = extracted.linkStatus || item.linkStatus || 'unknown';
      item.lastCheckedAt = now;
      item.needsEnrichment = false;
      item.enrichmentError = extracted.ok ? null : (extracted.error || null);
      item.snapshotMeta = {
        ...(item.snapshotMeta || {}),
        fetchedAt: extracted.fetchedAt || now,
        archivedAt: now,
        statusCode: extracted.statusCode ?? null,
        finalUrl: extracted.finalUrl || item.url,
        brand: extracted.brand || '',
        schemaCategory: extracted.schemaCategory || '',
        schemaType: extracted.schemaType || '',
        breadcrumbs: extracted.breadcrumbs || [],
        imageArchived: Boolean(imagePath),
      };
      item.updatedAt = now;
      changed = true;
    }
  } else if (mode === 'check-links') {
    const now = new Date().toISOString();
    await Promise.all(
      items.map(async (item) => {
        processed++;
        const result = await checkLinkStatus(item.url);
        if (item.linkStatus !== result.linkStatus) {
          item.linkStatus = result.linkStatus;
          item.updatedAt = now;
          changed = true;
        }
        item.lastCheckedAt = now;
        changed = true;
      })
    );
  } else {
    throw new Error(`Unknown mode: ${mode}`);
  }

  if (changed) {
    await writeWishlistFile(fullDataPath, items);
  }

  return { mode, changed, processed };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === __filename;
if (isMain) {
  const modeIdx = process.argv.indexOf('--mode');
  const mode = modeIdx !== -1 && process.argv[modeIdx + 1] ? process.argv[modeIdx + 1] : (process.env.BOT_MODE || 'enrich');
  const retryFailed = process.argv.includes('--retry-failed');
  const result = await runWishlistBot({ mode, retryFailed });
  console.log(JSON.stringify(result));
}
