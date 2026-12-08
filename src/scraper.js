import net from 'node:net';

const USER_AGENT =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

const MAX_HTML_BYTES = 1_500_000;
const MAX_IMAGE_BYTES = 5_000_000;
const FETCH_TIMEOUT_MS = 10_000;

export function normalizeUrl(raw) {
  if (!raw || typeof raw !== 'string') {
    throw new Error('A valid URL is required');
  }
  let trimmed = raw.trim();
  if (!/^https?:\/\//i.test(trimmed)) {
    trimmed = `https://${trimmed}`;
  }
  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error('Invalid URL format');
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Only http and https URLs are supported');
  }
  return parsed.toString();
}

export function isBlockedHostname(hostname) {
  if (process.env.ALLOW_LOCAL_FETCH === '1') return false;
  const lower = hostname.toLowerCase();
  if (lower === 'localhost' || lower.endsWith('.local') || lower.endsWith('.internal')) {
    return true;
  }
  const ipVersion = net.isIP(lower);
  if (ipVersion === 4) {
    const parts = lower.split('.').map(Number);
    if (
      parts[0] === 10 ||
      parts[0] === 127 ||
      parts[0] === 0 ||
      (parts[0] === 169 && parts[1] === 254) ||
      (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) ||
      (parts[0] === 192 && parts[1] === 168)
    ) {
      return true;
    }
  }
  if (ipVersion === 6) {
    if (lower === '::1' || lower.startsWith('fc') || lower.startsWith('fd') || lower.startsWith('fe80')) {
      return true;
    }
  }
  return false;
}

export function decodeHtmlEntities(str) {
  if (!str) return '';
  return str
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(parseInt(dec, 10)))
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&apos;|&#39;/gi, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

function parseAttributes(tag) {
  const attrs = {};
  const regex = /([a-zA-Z0-9_:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/g;
  let match;
  while ((match = regex.exec(tag)) !== null) {
    attrs[match[1].toLowerCase()] = decodeHtmlEntities(match[2] ?? match[3] ?? match[4] ?? '');
  }
  return attrs;
}

export function parsePriceValue(raw) {
  if (raw === null || raw === undefined) return null;
  if (typeof raw === 'number' && Number.isFinite(raw) && raw >= 0) return raw;
  const text = String(raw).trim();
  if (!text) return null;

  // Handle European format like 1.299,99 vs US 1,299.99
  const cleaned = text.replace(/[^0-9.,]/g, '');
  if (!cleaned) return null;

  let normalized = cleaned;
  const lastComma = cleaned.lastIndexOf(',');
  const lastDot = cleaned.lastIndexOf('.');
  if (lastComma > lastDot && cleaned.length - lastComma <= 3) {
    normalized = cleaned.replace(/\./g, '').replace(',', '.');
  } else {
    normalized = cleaned.replace(/,/g, '');
  }

  const num = Number.parseFloat(normalized);
  if (!Number.isFinite(num) || num < 0 || num > 10_000_000) return null;
  return Math.round(num * 100) / 100;
}

function detectCurrency(text, fallback = 'USD') {
  if (!text) return fallback;
  const upper = String(text).toUpperCase();
  if (/^[A-Z]{3}$/.test(upper.trim())) return upper.trim();
  if (text.includes('€') || /\bEUR\b/i.test(text)) return 'EUR';
  if (text.includes('£') || /\bGBP\b/i.test(text)) return 'GBP';
  if (text.includes('¥') || /\bJPY\b/i.test(text)) return 'JPY';
  if (/\bCAD\b|CA\$|C\$/i.test(text)) return 'CAD';
  if (/\bAUD\b|AU\$|A\$/i.test(text)) return 'AUD';
  if (text.includes('$') || /\bUSD\b/i.test(text)) return 'USD';
  return fallback;
}

function extractJsonLdNodes(html) {
  const nodes = [];
  const regex = /<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  let match;
  while ((match = regex.exec(html)) !== null) {
    try {
      const parsed = JSON.parse(match[1].trim());
      const stack = Array.isArray(parsed) ? [...parsed] : [parsed];
      while (stack.length) {
        const item = stack.pop();
        if (!item || typeof item !== 'object') continue;
        nodes.push(item);
        if (Array.isArray(item['@graph'])) {
          stack.push(...item['@graph']);
        }
      }
    } catch {
      // Ignore malformed JSON-LD blocks
    }
  }
  return nodes;
}

function pickImageUrl(imageField) {
  if (!imageField) return null;
  if (typeof imageField === 'string') return imageField;
  if (Array.isArray(imageField)) {
    for (const entry of imageField) {
      const found = pickImageUrl(entry);
      if (found) return found;
    }
    return null;
  }
  if (typeof imageField === 'object') {
    return imageField.url || imageField.contentUrl || null;
  }
  return null;
}

export function extractMetadataFromHtml(html, pageUrl) {
  const parsedUrl = new URL(pageUrl);
  const sourceDomain = parsedUrl.hostname.replace(/^www\./, '');

  const meta = {};
  const metaRegex = /<meta\b[^>]*>/gi;
  let m;
  while ((m = metaRegex.exec(html)) !== null) {
    const attrs = parseAttributes(m[0]);
    const key = (attrs.property || attrs.name || attrs.itemprop || '').toLowerCase();
    if (key && attrs.content && !meta[key]) {
      meta[key] = attrs.content;
    }
  }

  const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const htmlTitle = titleMatch ? decodeHtmlEntities(titleMatch[1]) : '';

  // JSON-LD extraction
  const ldNodes = extractJsonLdNodes(html);
  let productNode = null;
  let breadcrumbs = [];

  for (const node of ldNodes) {
    const rawType = node['@type'];
    const types = Array.isArray(rawType) ? rawType : rawType ? [rawType] : [];
    const lowerTypes = types.map((t) => String(t).toLowerCase());

    if (
      !productNode &&
      lowerTypes.some((t) => ['product', 'book', 'videogame', 'individualproduct', 'offer'].includes(t))
    ) {
      productNode = node;
    }
    if (lowerTypes.includes('breadcrumblist') && Array.isArray(node.itemListElement)) {
      breadcrumbs = node.itemListElement
        .map((el) => el?.name || el?.item?.name)
        .filter(Boolean);
    }
  }

  let ldTitle = '';
  let ldDescription = '';
  let ldPrice = null;
  let ldCurrency = null;
  let ldImage = null;
  let ldCategory = '';
  let ldType = '';
  let ldBrand = '';

  if (productNode) {
    ldTitle = decodeHtmlEntities(productNode.name || '');
    ldDescription = decodeHtmlEntities(productNode.description || '');
    ldImage = pickImageUrl(productNode.image);
    ldType = Array.isArray(productNode['@type']) ? productNode['@type'][0] : productNode['@type'] || '';
    if (typeof productNode.category === 'string') {
      ldCategory = decodeHtmlEntities(productNode.category);
    }
    if (productNode.brand) {
      ldBrand = typeof productNode.brand === 'string'
        ? productNode.brand
        : productNode.brand.name || '';
    }

    const offers = productNode.offers
      ? Array.isArray(productNode.offers)
        ? productNode.offers
        : [productNode.offers]
      : productNode.price !== undefined
        ? [productNode]
        : [];

    for (const offer of offers) {
      if (!offer || typeof offer !== 'object') continue;
      const candidate = offer.price ?? offer.lowPrice ?? offer.priceSpecification?.price;
      const parsed = parsePriceValue(candidate);
      if (parsed !== null) {
        ldPrice = parsed;
        ldCurrency = detectCurrency(
          offer.priceCurrency || offer.priceSpecification?.priceCurrency || String(candidate),
          'USD'
        );
        break;
      }
    }
  }

  // Price fallback from meta tags or microdata
  let price = ldPrice;
  let currency = ldCurrency || 'USD';

  const metaPriceRaw =
    meta['product:price:amount'] ||
    meta['og:price:amount'] ||
    meta['price'] ||
    meta['twitter:data1'];
  if (price === null && metaPriceRaw) {
    const parsed = parsePriceValue(metaPriceRaw);
    if (parsed !== null) {
      price = parsed;
      currency = detectCurrency(
        meta['product:price:currency'] || meta['og:price:currency'] || meta['pricecurrency'] || metaPriceRaw,
        'USD'
      );
    }
  }

  // Microdata itemprop="price"
  if (price === null) {
    const microPrice = html.match(/itemprop=["']price["'][^>]*(?:content=["']([^"']+)["']|>([^<]+)<)/i);
    if (microPrice) {
      const raw = microPrice[1] || microPrice[2];
      const parsed = parsePriceValue(raw);
      if (parsed !== null) {
        price = parsed;
        const microCur = html.match(/itemprop=["']priceCurrency["'][^>]*content=["']([^"']+)["']/i);
        currency = detectCurrency(microCur?.[1] || raw, 'USD');
      }
    }
  }

  // Price fallback from __NEXT_DATA__ (common on Next.js storefronts)
  if (price === null) {
    const nextDataMatch = html.match(/<script[^>]+id=["']__NEXT_DATA__["'][^>]*>([\s\S]*?)<\/script>/i);
    if (nextDataMatch) {
      try {
        const nextJson = JSON.parse(nextDataMatch[1]);
        const pageProps = nextJson?.props?.pageProps || {};
        const candidates = [
          pageProps.product,
          pageProps.initialProduct,
          pageProps.productDetail,
          pageProps.data?.product,
          pageProps.serverSeoData?.commonInfo?.spuPriceInfo,
        ].filter(Boolean);

        for (const obj of candidates) {
          const rawVal = obj.salePrice ?? obj.discountPrice ?? obj.price ?? obj.minPrice;
          const parsed = parsePriceValue(rawVal);
          if (parsed !== null && parsed > 0) {
            price = parsed;
            currency = detectCurrency(obj.currency || obj.priceCurrency || String(rawVal), currency);
            break;
          }
        }
      } catch {
        // Ignore malformed __NEXT_DATA__
      }
    }
  }

  // Lightweight visible price fallback (skipping suggestions, related items, nav, and strikethrough prices)
  if (price === null) {
    const EXCLUDED_PRICE_CLASS =
      /suggest|recommend|related|similar|upsell|cross|nav|header|footer|menu|cart|old|compare|was|strike|original|msrp|list/i;
    const priceTagRegex =
      /class=["']([^"']*price[^"']*)["'][^>]*>\s*([\$€£¥]\s?\d{1,5}(?:[.,]\d{2,3})?(?:[.,]\d{2})?)/gi;
    let tagMatch;
    while ((tagMatch = priceTagRegex.exec(html)) !== null) {
      if (EXCLUDED_PRICE_CLASS.test(tagMatch[1])) continue;
      const parsed = parsePriceValue(tagMatch[2]);
      if (parsed !== null && parsed > 0) {
        price = parsed;
        currency = detectCurrency(tagMatch[2], 'USD');
        break;
      }
    }
  }

  const title =
    ldTitle ||
    meta['og:title'] ||
    meta['twitter:title'] ||
    htmlTitle ||
    sourceDomain;

  const description =
    ldDescription ||
    meta['og:description'] ||
    meta['description'] ||
    meta['twitter:description'] ||
    '';

  let rawImageUrl = ldImage || meta['og:image'] || meta['twitter:image'] || null;
  if (rawImageUrl) {
    try {
      rawImageUrl = new URL(rawImageUrl, pageUrl).toString();
    } catch {
      rawImageUrl = null;
    }
  }

  const schemaCategory = [ldCategory, ...breadcrumbs].filter(Boolean).join(' > ');

  return {
    title: title.slice(0, 240),
    description: description.slice(0, 1000),
    price,
    currency,
    imageUrl: rawImageUrl,
    sourceDomain,
    schemaCategory,
    schemaType: ldType,
    brand: ldBrand,
    breadcrumbs,
  };
}

export async function fetchAndExtract(rawUrl) {
  const url = normalizeUrl(rawUrl);
  const parsed = new URL(url);
  if (isBlockedHostname(parsed.hostname)) {
    throw new Error('Local or private network URLs are not permitted');
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);

  try {
    const res = await fetch(url, {
      signal: controller.signal,
      redirect: 'follow',
      headers: {
        'User-Agent': USER_AGENT,
        Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'Accept-Language': 'en-US,en;q=0.9',
      },
    });

    if (res.status === 404 || res.status === 410) {
      return {
        ok: false,
        statusCode: res.status,
        linkStatus: 'removed',
        url,
        sourceDomain: parsed.hostname.replace(/^www\./, ''),
        error: `Listing returned HTTP ${res.status}`,
      };
    }

    if (!res.ok) {
      return {
        ok: false,
        statusCode: res.status,
        linkStatus: 'unknown',
        url,
        sourceDomain: parsed.hostname.replace(/^www\./, ''),
        error: `Site returned HTTP ${res.status} (you can still fill in details manually)`,
      };
    }

    const contentType = res.headers.get('content-type') || '';
    if (!contentType.includes('text/html') && !contentType.includes('application/xhtml')) {
      return {
        ok: false,
        statusCode: res.status,
        linkStatus: 'live',
        url,
        sourceDomain: parsed.hostname.replace(/^www\./, ''),
        error: 'URL did not return an HTML product page (you can fill in details manually)',
      };
    }

    const text = (await res.text()).slice(0, MAX_HTML_BYTES);
    const extracted = extractMetadataFromHtml(text, res.url || url);

    return {
      ok: true,
      statusCode: res.status,
      linkStatus: 'live',
      url,
      finalUrl: res.url || url,
      fetchedAt: new Date().toISOString(),
      ...extracted,
    };
  } catch (err) {
    return {
      ok: false,
      statusCode: null,
      linkStatus: 'unknown',
      url,
      sourceDomain: parsed.hostname.replace(/^www\./, ''),
      error: err.name === 'AbortError'
        ? 'Request timed out (you can still save this item manually)'
        : `Could not fetch page: ${err.message}`,
    };
  } finally {
    clearTimeout(timeout);
  }
}

export async function fetchImageBuffer(imageUrl) {
  if (!imageUrl) return null;
  let parsed;
  try {
    parsed = new URL(imageUrl);
  } catch {
    return null;
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
  if (isBlockedHostname(parsed.hostname)) return null;

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);

  try {
    const res = await fetch(parsed.toString(), {
      signal: controller.signal,
      redirect: 'follow',
      headers: { 'User-Agent': USER_AGENT, Accept: 'image/*,*/*;q=0.8' },
    });
    if (!res.ok) return null;

    const contentType = (res.headers.get('content-type') || '').toLowerCase();
    if (!contentType.startsWith('image/')) return null;

    const arrayBuf = await res.arrayBuffer();
    if (arrayBuf.byteLength === 0 || arrayBuf.byteLength > MAX_IMAGE_BYTES) return null;

    let ext = '.jpg';
    if (contentType.includes('png')) ext = '.png';
    else if (contentType.includes('webp')) ext = '.webp';
    else if (contentType.includes('gif')) ext = '.gif';
    else if (contentType.includes('svg')) ext = '.svg';
    else if (contentType.includes('avif')) ext = '.avif';

    return {
      buffer: Buffer.from(arrayBuf),
      ext,
      contentType,
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

export async function checkLinkStatus(rawUrl) {
  let url;
  try {
    url = normalizeUrl(rawUrl);
  } catch {
    return { linkStatus: 'unknown', statusCode: null };
  }
  const parsed = new URL(url);
  if (isBlockedHostname(parsed.hostname)) {
    return { linkStatus: 'unknown', statusCode: null };
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);

  try {
    let res = await fetch(url, {
      method: 'HEAD',
      signal: controller.signal,
      redirect: 'follow',
      headers: { 'User-Agent': USER_AGENT },
    });

    if (res.status === 405 || res.status === 403 || res.status === 501) {
      res = await fetch(url, {
        method: 'GET',
        signal: controller.signal,
        redirect: 'follow',
        headers: { 'User-Agent': USER_AGENT, Accept: 'text/html,*/*;q=0.8' },
      });
    }

    if (res.status === 404 || res.status === 410) {
      return { linkStatus: 'removed', statusCode: res.status };
    }
    if (res.status >= 200 && res.status < 400) {
      return { linkStatus: 'live', statusCode: res.status };
    }
    return { linkStatus: 'unknown', statusCode: res.status };
  } catch {
    return { linkStatus: 'unknown', statusCode: null };
  } finally {
    clearTimeout(timeout);
  }
}
