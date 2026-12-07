export const CATEGORIES = [
  'Electronics & Tech',
  'Clothing & Apparel',
  'Shoes & Accessories',
  'Home & Living',
  'Kitchen & Dining',
  'Books & Media',
  'Beauty & Personal Care',
  'Sports & Outdoors',
  'Gaming & Hobbies',
  'Food & Drink',
  'Other',
];

const DOMAIN_HINTS = [
  { pattern: /(^|\.)(apple|bestbuy|newegg|bhphotovideo|microcenter|anker|sony|bose|logitech|keychron|frame\.work|dbrand|garmin)\./i, category: 'Electronics & Tech', score: 6 },
  { pattern: /(^|\.)(uniqlo|zara|hm|patagonia|everlane|madewell|jcrew|gap|lululemon|aritzia|cos|asos|abercrombie|carhartt)\./i, category: 'Clothing & Apparel', score: 6 },
  { pattern: /(^|\.)(nike|adidas|newbalance|allbirds|converse|vans|hoka|birkenstock|ray-ban|warbyparker|bellroy|peakdesign|fossil|seiko)\./i, category: 'Shoes & Accessories', score: 5 },
  { pattern: /(^|\.)(ikea|westelm|cb2|wayfair|potterybarn|article|muji|hay|dwr|parachutepome|brooklinen|casper|purple)\./i, category: 'Home & Living', score: 6 },
  { pattern: /(^|\.)(williams-sonoma|crateandbarrel|surlatable|lecreuset|lodgecastiron|fellowproducts|breville|oxo|stanley1913|yeti)\./i, category: 'Kitchen & Dining', score: 6 },
  { pattern: /(^|\.)(bookshop|goodreads|barnesandnoble|audible|powells|waterstones|discogs|bandcamp|criterion)\./i, category: 'Books & Media', score: 7 },
  { pattern: /(^|\.)(sephora|ulta|glossier|theordinary|aesop|cerave|kiehls|fentybeauty|dysonbeauty|lush)\./i, category: 'Beauty & Personal Care', score: 7 },
  { pattern: /(^|\.)(rei|backcountry|decathlon|mec|strava|specialized|trek|peloton|roguefitness|hydroflask)\./i, category: 'Sports & Outdoors', score: 6 },
  { pattern: /(^|\.)(steampowered|store\.steampowered|nintendo|playstation|xbox|itch\.io|lego|boardgamegeek|games-workshop|wizards|miniaturemarket)\./i, category: 'Gaming & Hobbies', score: 7 },
  { pattern: /(^|\.)(bluebottlecoffee|trade|nespresso|harney|goldbelly|traderjoes|wholefoodsmarket|vivino)\./i, category: 'Food & Drink', score: 6 },
];

const SCHEMA_TYPE_HINTS = {
  book: 'Books & Media',
  audiobook: 'Books & Media',
  musicalbum: 'Books & Media',
  movie: 'Books & Media',
  videogame: 'Gaming & Hobbies',
  game: 'Gaming & Hobbies',
};

const CATEGORY_KEYWORDS = {
  'Electronics & Tech': [
    'laptop', 'macbook', 'notebook', 'ipad', 'tablet', 'iphone', 'smartphone', 'phone', 'pixel',
    'headphones', 'earbuds', 'airpods', 'speaker', 'soundbar', 'turntable', 'amplifier', 'dac',
    'monitor', 'display', 'keyboard', 'mechanical keyboard', 'mouse', 'trackpad', 'webcam', 'microphone',
    'camera', 'lens', 'tripod', 'drone', 'gopro', 'ssd', 'hard drive', 'nas', 'router', 'wifi',
    'charger', 'power bank', 'usb-c', 'thunderbolt', 'dock', 'adapter', 'smartwatch', 'kindle', 'e-reader',
    'projector', 'tv', 'oled', 'gpu', 'graphics card', 'processor', 'cpu', 'motherboard', 'electronics',
    'bluetooth', 'wireless', 'noise cancelling', 'noise-cancelling',
  ],
  'Clothing & Apparel': [
    'shirt', 't-shirt', 'tee', 'blouse', 'sweater', 'cardigan', 'hoodie', 'sweatshirt', 'pullover',
    'jacket', 'coat', 'parka', 'trench', 'blazer', 'vest', 'fleece', 'windbreaker', 'raincoat',
    'pants', 'trousers', 'jeans', 'denim', 'chinos', 'shorts', 'leggings', 'joggers', 'sweatpants',
    'dress', 'skirt', 'jumpsuit', 'romper', 'suit', 'pajamas', 'robe', 'swimsuit', 'bikini',
    'underwear', 'socks', 'merino', 'cashmere', 'linen', 'apparel', 'clothing', 'menswear', 'womenswear',
  ],
  'Shoes & Accessories': [
    'sneakers', 'shoes', 'boots', 'loafers', 'sandals', 'slippers', 'heels', 'flats', 'clogs', 'running shoes',
    'backpack', 'tote', 'handbag', 'purse', 'crossbody', 'messenger bag', 'duffel', 'luggage', 'suitcase', 'carry-on',
    'wallet', 'cardholder', 'belt', 'sunglasses', 'eyeglasses', 'watch', 'chronograph', 'bracelet',
    'necklace', 'ring', 'earrings', 'jewelry', 'jewellery', 'beanie', 'cap', 'hat', 'scarf', 'gloves', 'umbrella',
  ],
  'Home & Living': [
    'sofa', 'couch', 'chair', 'armchair', 'desk', 'table', 'bookshelf', 'shelf', 'cabinet', 'dresser',
    'bed', 'mattress', 'pillow', 'duvet', 'comforter', 'blanket', 'throw', 'sheets', 'bedding', 'towel',
    'lamp', 'lighting', 'chandelier', 'sconce', 'rug', 'carpet', 'curtain', 'blinds', 'mirror', 'frame',
    'vase', 'planter', 'pot', 'candle', 'diffuser', 'clock', 'vacuum', 'air purifier', 'humidifier',
    'heater', 'fan', 'organizer', 'storage', 'basket', 'furniture', 'decor', 'home decor',
  ],
  'Kitchen & Dining': [
    'espresso', 'coffee maker', 'coffee grinder', 'kettle', 'pour over', 'french press', 'aeropress',
    'blender', 'food processor', 'mixer', 'stand mixer', 'toaster', 'air fryer', 'instant pot', 'slow cooker',
    'rice cooker', 'waffle maker', 'microwave', 'oven', 'cookware', 'skillet', 'frying pan', 'saucepan',
    'dutch oven', 'cast iron', 'wok', 'baking sheet', 'cutting board', 'chef knife', 'knife set',
    'plates', 'bowls', 'mug', 'tumbler', 'water bottle', 'glassware', 'wine glass', 'carafe',
    'utensils', 'spatula', 'flatware', 'silverware', 'kitchen', 'dining', 'cooktop',
  ],
  'Books & Media': [
    'book', 'hardcover', 'paperback', 'novel', 'biography', 'memoir', 'cookbook', 'anthology', 'textbook',
    'manga', 'graphic novel', 'comic', 'magazine', 'journal', 'notebook', 'vinyl', 'lp', 'record',
    'blu-ray', 'dvd', '4k uhd', 'audiobook', 'ebook', 'isbn', 'edition', 'author', 'bestseller',
  ],
  'Beauty & Personal Care': [
    'skincare', 'moisturizer', 'cleanser', 'serum', 'sunscreen', 'spf', 'toner', 'retinol', 'exfoliant',
    'face mask', 'lip balm', 'lipstick', 'mascara', 'foundation', 'concealer', 'blush', 'eyeshadow', 'makeup',
    'perfume', 'cologne', 'fragrance', 'eau de parfum', 'shampoo', 'conditioner', 'hair dryer', 'hair oil',
    'body wash', 'lotion', 'hand cream', 'deodorant', 'razor', 'shaver', 'toothbrush', 'grooming', 'cosmetics',
  ],
  'Sports & Outdoors': [
    'tent', 'sleeping bag', 'sleeping pad', 'camping', 'hiking', 'trekking', 'trail', 'climbing', 'carabiner',
    'bicycle', 'bike', 'cycling', 'helmet', 'kayak', 'paddleboard', 'surfboard', 'ski', 'snowboard',
    'skateboard', 'yoga mat', 'dumbbell', 'kettlebell', 'barbell', 'resistance band', 'treadmill',
    'tennis', 'pickleball', 'golf', 'basketball', 'soccer', 'football', 'baseball', 'running', 'fitness',
    'workout', 'gym', 'lantern', 'headlamp', 'cooler', 'outdoor',
  ],
  'Gaming & Hobbies': [
    'playstation', 'ps5', 'xbox', 'nintendo', 'switch', 'steam deck', 'console', 'controller', 'gamepad',
    'video game', 'board game', 'card game', 'tabletop', 'rpg', 'dungeons', 'puzzle', 'jigsaw', 'lego',
    'model kit', 'miniature', 'figurine', 'collectible', 'guitar', 'piano', 'synthesizer', 'ukulele',
    'ukelele', 'drum', 'paint', 'acrylic', 'watercolor', 'sketchbook', 'yarn', 'knitting', 'sewing',
    '3d printer', 'filament', 'craft', 'hobby', 'gaming',
  ],
  'Food & Drink': [
    'coffee beans', 'espresso beans', 'matcha', 'tea', 'loose leaf', 'chocolate', 'truffle', 'olive oil',
    'hot sauce', 'spices', 'seasoning', 'honey', 'maple syrup', 'jam', 'pasta', 'ramen', 'snacks',
    'protein powder', 'wine', 'whiskey', 'bourbon', 'gin', 'beer', 'sake', 'champagne', 'gourmet', 'pantry',
  ],
};

function escapeRegex(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

const COMPILED_KEYWORDS = Object.fromEntries(
  Object.entries(CATEGORY_KEYWORDS).map(([category, words]) => [
    category,
    words.map((word) => ({
      word,
      regex: new RegExp(`(?<![a-z0-9])${escapeRegex(word)}(?![a-z0-9])`, 'i'),
      weight: word.includes(' ') ? 2.2 : 1.3,
    })),
  ])
);

export function categorizeItem({ title = '', description = '', url = '', sourceDomain = '', schemaCategory = '', schemaType = '' }) {
  const scores = {};
  const matchedSignals = {};

  const addScore = (category, points, signal) => {
    if (!category || !CATEGORIES.includes(category)) return;
    scores[category] = (scores[category] || 0) + points;
    if (!matchedSignals[category]) matchedSignals[category] = [];
    if (signal && !matchedSignals[category].includes(signal)) {
      matchedSignals[category].push(signal);
    }
  };

  // 1. Schema.org @type hint
  if (schemaType) {
    const normalizedType = String(schemaType).toLowerCase().replace(/^https?:\/\/schema\.org\//, '');
    if (SCHEMA_TYPE_HINTS[normalizedType]) {
      addScore(SCHEMA_TYPE_HINTS[normalizedType], 8, `schema:${normalizedType}`);
    }
  }

  // 2. Domain hint
  let domain = sourceDomain;
  if (!domain && url) {
    try {
      domain = new URL(url).hostname;
    } catch {
      domain = '';
    }
  }
  for (const hint of DOMAIN_HINTS) {
    if (domain && hint.pattern.test(domain)) {
      addScore(hint.category, hint.score, `domain:${domain.replace(/^www\./, '')}`);
    }
  }

  // 3. Weighted keyword matching across fields
  let urlPath = '';
  if (url) {
    try {
      urlPath = decodeURIComponent(new URL(url).pathname).replace(/[-_/]+/g, ' ');
    } catch {
      urlPath = '';
    }
  }

  const fields = [
    { text: title, multiplier: 3.0 },
    { text: schemaCategory, multiplier: 3.0 },
    { text: urlPath, multiplier: 1.8 },
    { text: description, multiplier: 1.2 },
  ];

  for (const [category, patterns] of Object.entries(COMPILED_KEYWORDS)) {
    for (const { word, regex, weight } of patterns) {
      for (const { text, multiplier } of fields) {
        if (text && regex.test(text)) {
          addScore(category, weight * multiplier, word);
        }
      }
    }
  }

  const ranked = Object.entries(scores).sort((a, b) => b[1] - a[1]);
  if (ranked.length === 0 || ranked[0][1] < 1.5) {
    return {
      category: 'Other',
      confidence: 0,
      reason: 'No strong category signals detected',
      scores,
    };
  }

  const [topCategory, topScore] = ranked[0];
  const secondScore = ranked[1]?.[1] || 0;
  const confidence = Math.min(0.99, Number((topScore / (topScore + secondScore + 3)).toFixed(2)));
  const topSignals = (matchedSignals[topCategory] || []).slice(0, 3);

  return {
    category: topCategory,
    confidence,
    reason: topSignals.length ? `Matched ${topSignals.join(', ')}` : 'Auto-classified',
    scores,
  };
}
