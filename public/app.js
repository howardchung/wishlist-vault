import { CATEGORIES, categorizeItem } from './categorizer.js';
import { createGitHubClient } from './github-client.js';

const STORAGE_KEY = 'wishlist_vault_gh_config_v1';

const state = {
  client: null,
  config: null,
  allItems: [],
  activeCategory: 'All',
  search: '',
  statusFilter: 'all',
  sort: 'newest',
  stagedImage: null, // { bytes: Uint8Array, ext: string, previewUrl: string }
  stagedRemoteImageUrl: null,
  pendingShareData: null,
  dirtyCount: 0,
  pendingUploads: new Map(), // itemId -> { bytes: Uint8Array, ext: string, previewUrl: string }
  pendingImageDeletes: new Set(), // repoPath
  pendingNotes: [],
  pollTimer: null,
  pollAttempts: 0,
};

const els = {
  storageBadge: document.getElementById('storageBadge'),
  saveBar: document.getElementById('saveBar'),
  saveBarText: document.getElementById('saveBarText'),
  saveChangesBtn: document.getElementById('saveChangesBtn'),
  discardBtn: document.getElementById('discardBtn'),
  syncBtn: document.getElementById('syncBtn'),
  checkAllBtn: document.getElementById('checkAllBtn'),
  exportBtn: document.getElementById('exportBtn'),
  settingsBtn: document.getElementById('settingsBtn'),

  setupBanner: document.getElementById('setupBanner'),
  inlineSetupForm: document.getElementById('inlineSetupForm'),
  sOwner: document.getElementById('sOwner'),
  sRepo: document.getElementById('sRepo'),
  sBranch: document.getElementById('sBranch'),
  sToken: document.getElementById('sToken'),
  connectBtn: document.getElementById('connectBtn'),

  appMain: document.getElementById('appMain'),
  addSection: document.getElementById('addSection'),
  quickAddForm: document.getElementById('quickAddForm'),
  urlInput: document.getElementById('urlInput'),
  quickSaveBtn: document.getElementById('quickSaveBtn'),
  detailsToggleBtn: document.getElementById('detailsToggleBtn'),
  detailsForm: document.getElementById('detailsForm'),
  imageDropZone: document.getElementById('imageDropZone'),
  imageFileInput: document.getElementById('imageFileInput'),
  stagedImg: document.getElementById('stagedImg'),
  stagedImgPlaceholder: document.getElementById('stagedImgPlaceholder'),
  clearStagedImgBtn: document.getElementById('clearStagedImgBtn'),
  fTitle: document.getElementById('fTitle'),
  fPrice: document.getElementById('fPrice'),
  fCurrency: document.getElementById('fCurrency'),
  fDescription: document.getElementById('fDescription'),
  fCategory: document.getElementById('fCategory'),
  fNotes: document.getElementById('fNotes'),
  fAutoEnrich: document.getElementById('fAutoEnrich'),
  fRewardEligible: document.getElementById('fRewardEligible'),
  cancelDetailsBtn: document.getElementById('cancelDetailsBtn'),
  saveDetailsBtn: document.getElementById('saveDetailsBtn'),

  statTotal: document.getElementById('statTotal'),
  statValue: document.getElementById('statValue'),
  statPurchased: document.getElementById('statPurchased'),
  statRemoved: document.getElementById('statRemoved'),
  categoryPills: document.getElementById('categoryPills'),
  searchInput: document.getElementById('searchInput'),
  statusFilter: document.getElementById('statusFilter'),
  sortSelect: document.getElementById('sortSelect'),
  itemsGrid: document.getElementById('itemsGrid'),
  emptyState: document.getElementById('emptyState'),
  emptyTitle: document.getElementById('emptyTitle'),
  emptyMessage: document.getElementById('emptyMessage'),

  settingsModal: document.getElementById('settingsModal'),
  closeSettingsBtn: document.getElementById('closeSettingsBtn'),
  cancelSettingsBtn: document.getElementById('cancelSettingsBtn'),
  disconnectBtn: document.getElementById('disconnectBtn'),
  modalSetupForm: document.getElementById('modalSetupForm'),
  mOwner: document.getElementById('mOwner'),
  mRepo: document.getElementById('mRepo'),
  mBranch: document.getElementById('mBranch'),
  mToken: document.getElementById('mToken'),
  saveSettingsBtn: document.getElementById('saveSettingsBtn'),

  editModal: document.getElementById('editModal'),
  closeModalBtn: document.getElementById('closeModalBtn'),
  cancelEditBtn: document.getElementById('cancelEditBtn'),
  editForm: document.getElementById('editForm'),
  editId: document.getElementById('editId'),
  editTitle: document.getElementById('editTitle'),
  editPrice: document.getElementById('editPrice'),
  editCurrency: document.getElementById('editCurrency'),
  editStatus: document.getElementById('editStatus'),
  editCategory: document.getElementById('editCategory'),
  editDescription: document.getElementById('editDescription'),
  editNotes: document.getElementById('editNotes'),
  editRewardEligible: document.getElementById('editRewardEligible'),
  editSnapshotInfo: document.getElementById('editSnapshotInfo'),
  reCategorizeBtn: document.getElementById('reCategorizeBtn'),
  reEnrichBtn: document.getElementById('reEnrichBtn'),

  toast: document.getElementById('toast'),
};

let toastTimer = null;
function showToast(msg) {
  els.toast.textContent = msg;
  els.toast.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => els.toast.classList.add('hidden'), 3600);
}

function normalizeUrl(raw) {
  let trimmed = String(raw || '').trim();
  if (!trimmed) throw new Error('Please enter a product URL');
  if (!/^https?:\/\//i.test(trimmed)) trimmed = `https://${trimmed}`;
  const parsed = new URL(trimmed);
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Only http and https URLs are supported');
  }
  return parsed.toString();
}

function formatPrice(price, currency = 'USD') {
  if (price === null || price === undefined || Number.isNaN(Number(price))) return null;
  try {
    return new Intl.NumberFormat(undefined, {
      style: 'currency',
      currency: currency || 'USD',
      maximumFractionDigits: currency === 'JPY' ? 0 : 2,
    }).format(Number(price));
  } catch {
    return `${currency} ${Number(price).toFixed(2)}`;
  }
}

function formatDate(iso) {
  if (!iso) return '—';
  try {
    return new Date(iso).toLocaleDateString(undefined, {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    });
  } catch {
    return iso;
  }
}

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function populateCategorySelects() {
  const autoOption = '<option value="auto">Auto-detect</option>';
  const catOptions = CATEGORIES.map((c) => `<option value="${escapeHtml(c)}">${escapeHtml(c)}</option>`).join('');
  els.fCategory.innerHTML = autoOption + catOptions;
  els.editCategory.innerHTML = catOptions;
}

function computeStats(items) {
  const categories = {};
  const totalsByCurrency = {};
  let wantedCount = 0;
  let purchasedCount = 0;
  let removedCount = 0;

  for (const item of items) {
    categories[item.category] = (categories[item.category] || 0) + 1;
    if (item.status === 'purchased') purchasedCount++;
    else wantedCount++;
    if (item.linkStatus === 'removed') removedCount++;
    if (item.price !== null && item.price !== undefined && item.status !== 'purchased') {
      const cur = item.currency || 'USD';
      totalsByCurrency[cur] = (totalsByCurrency[cur] || 0) + Number(item.price);
    }
  }
  return { totalItems: items.length, wantedCount, purchasedCount, removedCount, categories, totalsByCurrency };
}

function getFilteredItems() {
  let list = state.allItems.slice();
  if (state.activeCategory !== 'All') {
    list = list.filter((i) => i.category === state.activeCategory);
  }
  if (state.statusFilter === 'wanted' || state.statusFilter === 'purchased') {
    list = list.filter((i) => i.status === state.statusFilter);
  } else if (state.statusFilter === 'reward') {
    list = list.filter((i) => Boolean(i.rewardEligible));
  } else if (state.statusFilter === 'removed') {
    list = list.filter((i) => i.linkStatus === 'removed');
  }
  if (state.search.trim()) {
    const q = state.search.trim().toLowerCase();
    list = list.filter((i) =>
      (i.title || '').toLowerCase().includes(q) ||
      (i.description || '').toLowerCase().includes(q) ||
      (i.notes || '').toLowerCase().includes(q) ||
      (i.sourceDomain || '').toLowerCase().includes(q) ||
      (i.category || '').toLowerCase().includes(q)
    );
  }

  list.sort((a, b) => {
    if (state.sort === 'oldest') return (a.createdAt || '').localeCompare(b.createdAt || '');
    if (state.sort === 'price_asc') {
      const aN = a.price === null || a.price === undefined;
      const bN = b.price === null || b.price === undefined;
      if (aN !== bN) return aN ? 1 : -1;
      return (a.price ?? 0) - (b.price ?? 0);
    }
    if (state.sort === 'price_desc') {
      const aN = a.price === null || a.price === undefined;
      const bN = b.price === null || b.price === undefined;
      if (aN !== bN) return aN ? 1 : -1;
      return (b.price ?? 0) - (a.price ?? 0);
    }
    if (state.sort === 'title') return (a.title || '').toLowerCase().localeCompare((b.title || '').toLowerCase());
    return (b.createdAt || '').localeCompare(a.createdAt || '');
  });

  return list;
}

function renderAll() {
  const stats = computeStats(state.allItems);
  els.statTotal.textContent = String(stats.totalItems);
  els.statPurchased.textContent = String(stats.purchasedCount);
  els.statRemoved.textContent = String(stats.removedCount);

  const currencies = Object.entries(stats.totalsByCurrency);
  els.statValue.textContent = currencies.length
    ? currencies.map(([cur, amt]) => formatPrice(amt, cur)).join(' + ')
    : '$0.00';

  const visibleCats = ['All', ...CATEGORIES.filter((c) => (stats.categories[c] || 0) > 0)];
  if (state.activeCategory !== 'All' && !visibleCats.includes(state.activeCategory)) {
    state.activeCategory = 'All';
  }
  els.categoryPills.innerHTML = visibleCats
    .map((cat) => {
      const count = cat === 'All' ? stats.totalItems : stats.categories[cat] || 0;
      const active = state.activeCategory === cat ? 'active' : '';
      return `
        <button class="pill ${active}" data-category="${escapeHtml(cat)}" role="tab" aria-selected="${active ? 'true' : 'false'}">
          <span>${escapeHtml(cat)}</span>
          <span class="pill-count">${count}</span>
        </button>
      `;
    })
    .join('');

  const items = getFilteredItems();
  if (items.length === 0) {
    els.itemsGrid.innerHTML = '';
    els.emptyState.classList.remove('hidden');
    const hasFilters = state.activeCategory !== 'All' || state.search.trim() || state.statusFilter !== 'all';
    els.emptyTitle.textContent = hasFilters ? 'No matching items' : 'Your vault is empty';
    els.emptyMessage.textContent = hasFilters
      ? 'Try clearing your search or switching category filters.'
      : 'Paste any product link above — GitHub Actions will automatically archive its description, price, and photo into your private repo and categorize it by type.';
    return;
  }

  els.emptyState.classList.add('hidden');
  els.itemsGrid.innerHTML = items
    .map((item) => {
      const priceText = formatPrice(item.price, item.currency);
      const statusPill = item.needsEnrichment
        ? `<span class="link-pill link-pill-enriching">Fetching via GitHub Action...</span>`
        : item.linkStatus === 'removed'
          ? `<span class="link-pill link-pill-removed" title="Original listing returned 404/Gone. Your saved snapshot is safe.">Listing removed · Snapshot preserved</span>`
          : item.linkStatus === 'live'
            ? `<span class="link-pill link-pill-live">Live</span>`
            : `<span class="link-pill link-pill-unknown">Archived</span>`;

      const localPreview = state.pendingUploads.get(item.id)?.previewUrl;
      const mediaHtml = localPreview
        ? `<img src="${escapeHtml(localPreview)}" alt="${escapeHtml(item.title)}" />`
        : item.imagePath
          ? `<img data-repo-image="${escapeHtml(item.imagePath)}" alt="${escapeHtml(item.title)}" class="hidden" /><div class="item-media-fallback"><span>Loading photo...</span></div>`
          : `<div class="item-media-fallback"><span>${escapeHtml(item.category)}</span></div>`;

      return `
        <article class="item-card ${item.status === 'purchased' ? 'is-purchased' : ''}" data-id="${escapeHtml(item.id)}">
          <div class="item-media">
            ${mediaHtml}
            <div class="item-badges">
              <span class="badge badge-category">${escapeHtml(item.category)}</span>
              <div class="item-badges-right">
                ${item.rewardEligible ? '<span class="badge badge-reward">★ Reward</span>' : ''}
                ${item.status === 'purchased' ? '<span class="badge badge-purchased">Purchased</span>' : ''}
              </div>
            </div>
          </div>

          <div class="item-body">
            <div class="item-top">
              <h3 class="item-title">${escapeHtml(item.title)}</h3>
              <span class="item-price ${priceText ? '' : 'no-price'}">${priceText ? escapeHtml(priceText) : 'No price'}</span>
            </div>

            ${item.description ? `<p class="item-description">${escapeHtml(item.description)}</p>` : ''}
            ${item.notes ? `<p class="item-notes">${escapeHtml(item.notes)}</p>` : ''}

            <div class="item-meta">
              <span>${escapeHtml(item.sourceDomain || 'Saved link')} · ${formatDate(item.createdAt)}</span>
              ${statusPill}
            </div>
          </div>

          <div class="item-actions">
            <div class="item-actions-group">
              <a class="icon-action" href="${escapeHtml(item.url)}" target="_blank" rel="noopener noreferrer">Open Link ↗</a>
            </div>
            ${
              state.client?.canWrite
                ? `<div class="item-actions-group">
                    <button class="icon-action ${item.rewardEligible ? 'is-active-reward' : ''}" data-action="toggle-reward" data-id="${escapeHtml(item.id)}" title="Toggle reward eligibility" aria-pressed="${item.rewardEligible ? 'true' : 'false'}">
                      ${item.rewardEligible ? '★ Reward' : '☆ Reward'}
                    </button>
                    <button class="icon-action" data-action="toggle-status" data-id="${escapeHtml(item.id)}">
                      ${item.status === 'purchased' ? 'Unmark' : 'Bought'}
                    </button>
                    <button class="icon-action" data-action="edit" data-id="${escapeHtml(item.id)}">Edit</button>
                    <button class="icon-action danger" data-action="delete" data-id="${escapeHtml(item.id)}">Delete</button>
                  </div>`
                : ''
            }
          </div>
        </article>
      `;
    })
    .join('');

  hydratePrivateImages();
}

async function hydratePrivateImages() {
  if (!state.client) return;
  const imgs = els.itemsGrid.querySelectorAll('img[data-repo-image]');
  for (const img of imgs) {
    const repoPath = img.dataset.repoImage;
    state.client
      .getImageObjectUrl(repoPath)
      .then((blobUrl) => {
        if (!blobUrl) return;
        img.src = blobUrl;
        img.classList.remove('hidden');
        const fallback = img.nextElementSibling;
        if (fallback && fallback.classList.contains('item-media-fallback')) {
          fallback.classList.add('hidden');
        }
      })
      .catch(() => {});
  }
}

function updateSaveButtonUI() {
  if (!state.client?.canWrite || state.dirtyCount === 0) {
    els.saveBar.classList.add('hidden');
    els.saveChangesBtn.disabled = true;
    els.saveChangesBtn.textContent = 'Save Changes';
    return;
  }
  els.saveBar.classList.remove('hidden');
  els.saveBarText.textContent =
    state.dirtyCount === 1 ? '1 unsaved change' : `${state.dirtyCount} unsaved changes`;
  els.saveChangesBtn.disabled = false;
  els.saveChangesBtn.textContent = 'Save Changes';
}

function markDirty(note) {
  state.dirtyCount++;
  if (note) state.pendingNotes.push(note);
  updateSaveButtonUI();
}

function clearPendingChanges() {
  for (const { previewUrl } of state.pendingUploads.values()) {
    try {
      URL.revokeObjectURL(previewUrl);
    } catch {
      // Ignore
    }
  }
  state.pendingUploads.clear();
  state.pendingImageDeletes.clear();
  state.pendingNotes = [];
  state.dirtyCount = 0;
  updateSaveButtonUI();
}

async function commitPendingChanges() {
  if (!state.client?.canWrite || state.dirtyCount === 0) return;
  els.saveChangesBtn.disabled = true;
  els.saveChangesBtn.textContent = 'Saving...';
  els.discardBtn.disabled = true;

  try {
    // 1. Upload any staged local images for items still in the list
    for (const [itemId, upload] of state.pendingUploads.entries()) {
      const target = state.allItems.find((i) => i.id === itemId);
      if (!target) continue;
      const repoPath = await state.client.uploadImage(itemId, upload.bytes, upload.ext);
      target.imagePath = repoPath;
      target.snapshotMeta = { ...(target.snapshotMeta || {}), imageArchived: true };
    }

    // 2. Commit all wishlist edits in a single commit
    const summary =
      state.pendingNotes.length === 1
        ? state.pendingNotes[0]
        : `Update wishlist (${state.dirtyCount} changes)`;
    await state.client.saveItems(state.allItems, summary);

    // 3. Delete any removed images from the repo
    for (const repoPath of state.pendingImageDeletes) {
      await state.client.deleteImage(repoPath);
    }

    const hasPendingEnrich = state.allItems.some((i) => i.needsEnrichment);
    clearPendingChanges();
    renderAll();

    if (hasPendingEnrich) {
      state.pollAttempts = 0;
      scheduleEnrichmentPoll();
      showToast('Saved to GitHub! GitHub Actions is fetching details & photos...');
    } else {
      showToast('All changes saved to GitHub');
    }
  } catch (err) {
    showToast(err.message);
    updateSaveButtonUI();
  } finally {
    els.discardBtn.disabled = false;
  }
}

function scheduleEnrichmentPoll() {
  clearTimeout(state.pollTimer);
  const hasPending = state.allItems.some((i) => i.needsEnrichment);
  if (!hasPending || state.dirtyCount > 0 || state.pollAttempts >= 15) {
    state.pollAttempts = 0;
    return;
  }
  state.pollTimer = setTimeout(async () => {
    state.pollAttempts++;
    try {
      const latest = await state.client.loadItems();
      state.allItems = latest;
      renderAll();
      if (latest.some((i) => i.needsEnrichment)) {
        scheduleEnrichmentPoll();
      } else {
        state.pollAttempts = 0;
        showToast('GitHub Action finished archiving item details!');
      }
    } catch {
      scheduleEnrichmentPoll();
    }
  }, 5000);
}

async function syncFromGitHub(silent = false) {
  if (!state.client) return;
  try {
    state.allItems = await state.client.loadItems();
    renderAll();
    if (state.allItems.some((i) => i.needsEnrichment)) {
      scheduleEnrichmentPoll();
    }
    if (!silent) {
      showToast(`Synced ${state.allItems.length} item${state.allItems.length === 1 ? '' : 's'} from GitHub`);
    }
  } catch (err) {
    showToast(err.message);
  }
}

function saveConfig(cfg) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(cfg));
}

function loadConfig() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

async function connectGitHub(cfg, btnEl) {
  if (btnEl) {
    btnEl.disabled = true;
    btnEl.textContent = 'Connecting...';
  }
  try {
    const client = createGitHubClient(cfg);
    const info = await client.verifyConnection();
    const finalConfig = {
      ...cfg,
      branch: cfg.branch || info.defaultBranch || 'main',
      isPrivate: info.private,
    };
    saveConfig(finalConfig);
    state.config = finalConfig;
    state.client = createGitHubClient(finalConfig);

    els.setupBanner.classList.add('hidden');
    els.settingsModal.classList.add('hidden');
    els.appMain.classList.remove('hidden');
    els.addSection.classList.toggle('hidden', !state.client.canWrite);
    els.storageBadge.textContent = state.client.canWrite
      ? `GitHub · ${finalConfig.owner}/${finalConfig.repo}`
      : `Read-only · ${finalConfig.owner}/${finalConfig.repo}`;
    els.storageBadge.classList.remove('hidden');
    els.storageBadge.classList.toggle('is-github', state.client.canWrite);
    els.syncBtn.classList.remove('hidden');
    els.checkAllBtn.classList.toggle('hidden', !state.client.canWrite);
    els.exportBtn.classList.remove('hidden');
    els.settingsBtn.textContent = state.client.canWrite ? 'Settings' : 'Add Token to Edit';
    clearPendingChanges();

    await syncFromGitHub(true);
    applyPendingShareData();
    showToast(
      state.client.canWrite
        ? `Connected to ${info.fullName}`
        : `Viewing ${info.fullName} (read-only)`
    );
  } catch (err) {
    showToast(err.message);
  } finally {
    if (btnEl) {
      btnEl.disabled = false;
      btnEl.textContent = btnEl === els.connectBtn ? 'Connect & Verify' : 'Save & Verify';
    }
  }
}

function showDisconnectedState() {
  clearTimeout(state.pollTimer);
  if (state.client) state.client.clearImageCache();
  state.client = null;
  state.config = null;
  state.allItems = [];
  els.appMain.classList.add('hidden');
  els.setupBanner.classList.remove('hidden');
  els.storageBadge.classList.add('hidden');
  clearPendingChanges();
  els.syncBtn.classList.add('hidden');
  els.checkAllBtn.classList.add('hidden');
  els.exportBtn.classList.add('hidden');
  els.settingsBtn.textContent = 'GitHub Setup';
}

// Image staging (paste or file upload)
async function stageImageFile(file) {
  if (!file || !file.type.startsWith('image/')) return;
  if (file.size > 5_000_000) {
    showToast('Image must be under 5 MB');
    return;
  }
  const buf = new Uint8Array(await file.arrayBuffer());
  let ext = '.png';
  if (file.type.includes('jpeg') || file.type.includes('jpg')) ext = '.jpg';
  else if (file.type.includes('webp')) ext = '.webp';
  else if (file.type.includes('gif')) ext = '.gif';

  if (state.stagedImage?.previewUrl) URL.revokeObjectURL(state.stagedImage.previewUrl);
  const previewUrl = URL.createObjectURL(file);
  state.stagedImage = { bytes: buf, ext, previewUrl };
  els.stagedImg.src = previewUrl;
  els.stagedImg.classList.remove('hidden');
  els.stagedImgPlaceholder.classList.add('hidden');
  els.clearStagedImgBtn.classList.remove('hidden');
}

function clearStagedImage() {
  if (state.stagedImage?.previewUrl) URL.revokeObjectURL(state.stagedImage.previewUrl);
  state.stagedImage = null;
  state.stagedRemoteImageUrl = null;
  els.stagedImg.classList.add('hidden');
  els.stagedImgPlaceholder.classList.remove('hidden');
  els.clearStagedImgBtn.classList.add('hidden');
  els.imageFileInput.value = '';
}

function readIncomingShareParams() {
  const params = new URLSearchParams(window.location.search);
  let addUrl = params.get('addUrl') || params.get('url') || '';
  const text = params.get('text') || '';
  if (!addUrl && text) {
    const match = text.match(/https?:\/\/[^\s]+/i);
    if (match) addUrl = match[0];
  }
  const title = params.get('title') || '';
  const price = params.get('price') || '';
  const currency = params.get('currency') || '';
  const description = params.get('description') || '';
  const imageUrl = params.get('imageUrl') || '';

  if (!addUrl && !title) return null;
  return { addUrl, title, price, currency, description, imageUrl };
}

function applyPendingShareData() {
  const incoming = state.pendingShareData;
  if (!incoming || !state.client?.canWrite) return;
  state.pendingShareData = null;

  if (incoming.addUrl) els.urlInput.value = incoming.addUrl;
  els.fTitle.value = incoming.title || '';
  els.fDescription.value = incoming.description || '';
  if (incoming.price) {
    const cleaned = String(incoming.price).replace(/[^0-9.]/g, '');
    if (cleaned) els.fPrice.value = cleaned;
  }
  if (incoming.currency && [...els.fCurrency.options].some((o) => o.value === incoming.currency.toUpperCase())) {
    els.fCurrency.value = incoming.currency.toUpperCase();
  }

  if (incoming.imageUrl && /^https?:\/\//i.test(incoming.imageUrl)) {
    state.stagedRemoteImageUrl = incoming.imageUrl;
    els.stagedImg.src = incoming.imageUrl;
    els.stagedImg.classList.remove('hidden');
    els.stagedImgPlaceholder.classList.add('hidden');
    els.clearStagedImgBtn.classList.remove('hidden');
  }

  const autoCat = categorizeItem({
    title: incoming.title || '',
    description: incoming.description || '',
    url: incoming.addUrl || '',
  });
  els.fCategory.value = autoCat.category !== 'Other' ? autoCat.category : 'auto';
  els.fAutoEnrich.checked = true;
  els.detailsForm.classList.remove('hidden');
  els.urlInput.scrollIntoView({ behavior: 'smooth', block: 'center' });
  showToast('Item details pre-filled — review and click Save to Vault');
}

function createWishlistItem({ url: rawUrl, title, description, price, currency, category, notes, autoEnrich, rewardEligible }) {
  const url = normalizeUrl(rawUrl);
  const domain = new URL(url).hostname.replace(/^www\./, '');
  const id = crypto.randomUUID();
  const now = new Date().toISOString();

  if (state.stagedImage) {
    state.pendingUploads.set(id, {
      bytes: state.stagedImage.bytes,
      ext: state.stagedImage.ext,
      previewUrl: state.stagedImage.previewUrl,
    });
    // Ownership of previewUrl transferred to pendingUploads
    state.stagedImage = null;
    els.stagedImg.classList.add('hidden');
    els.stagedImgPlaceholder.classList.remove('hidden');
    els.clearStagedImgBtn.classList.add('hidden');
    els.imageFileInput.value = '';
  }

  const autoCat = categorizeItem({
    title: title || '',
    description: description || '',
    url,
    sourceDomain: domain,
  });

  const isManualCat = category && category !== 'auto' && CATEGORIES.includes(category);
  const chosenCategory = isManualCat ? category : autoCat.category;
  const hasTitle = Boolean(title && title.trim());

  const remoteImageUrl = state.stagedRemoteImageUrl || null;
  if (remoteImageUrl) {
    state.stagedRemoteImageUrl = null;
    els.stagedImg.classList.add('hidden');
    els.stagedImgPlaceholder.classList.remove('hidden');
    els.clearStagedImgBtn.classList.add('hidden');
  }

  const newItem = {
    id,
    url,
    title: hasTitle ? title.trim() : domain,
    titlePlaceholder: !hasTitle,
    description: (description || '').trim(),
    price: price !== '' && price !== null && price !== undefined ? Number(price) : null,
    currency: currency || 'USD',
    category: chosenCategory,
    autoCategory: autoCat.category,
    manualCategory: isManualCat,
    categoryReason: autoCat.reason,
    imagePath: null,
    originalImageUrl: remoteImageUrl,
    sourceDomain: domain,
    status: 'wanted',
    rewardEligible: Boolean(rewardEligible),
    linkStatus: 'unknown',
    lastCheckedAt: now,
    needsEnrichment: Boolean(autoEnrich),
    snapshotMeta: {
      archivedAt: now,
      imageArchived: state.pendingUploads.has(id),
    },
    notes: (notes || '').trim(),
    createdAt: now,
    updatedAt: now,
  };

  state.allItems = [newItem, ...state.allItems];
  markDirty(`Add wishlist item: ${newItem.title.slice(0, 60)}`);
  renderAll();
  showToast('Added locally — click Save Changes to commit to GitHub');
}

// Event listeners
els.inlineSetupForm.addEventListener('submit', (e) => {
  e.preventDefault();
  connectGitHub(
    {
      owner: els.sOwner.value.trim(),
      repo: els.sRepo.value.trim(),
      branch: els.sBranch.value.trim() || 'main',
      token: els.sToken.value.trim(),
    },
    els.connectBtn
  );
});

els.settingsBtn.addEventListener('click', () => {
  if (!state.config) {
    els.sOwner.focus();
    return;
  }
  els.mOwner.value = state.config.owner || '';
  els.mRepo.value = state.config.repo || '';
  els.mBranch.value = state.config.branch || 'main';
  els.mToken.value = state.config.token || '';
  els.settingsModal.classList.remove('hidden');
});

els.closeSettingsBtn.addEventListener('click', () => els.settingsModal.classList.add('hidden'));
els.cancelSettingsBtn.addEventListener('click', () => els.settingsModal.classList.add('hidden'));
els.settingsModal.addEventListener('click', (e) => {
  if (e.target === els.settingsModal) els.settingsModal.classList.add('hidden');
});

els.modalSetupForm.addEventListener('submit', (e) => {
  e.preventDefault();
  connectGitHub(
    {
      owner: els.mOwner.value.trim(),
      repo: els.mRepo.value.trim(),
      branch: els.mBranch.value.trim() || 'main',
      token: els.mToken.value.trim(),
    },
    els.saveSettingsBtn
  );
});

els.disconnectBtn.addEventListener('click', () => {
  localStorage.removeItem(STORAGE_KEY);
  els.settingsModal.classList.add('hidden');
  showDisconnectedState();
  showToast('Disconnected from GitHub');
});

els.quickAddForm.addEventListener('submit', (e) => {
  e.preventDefault();
  const url = els.urlInput.value.trim();
  if (!url) return;
  try {
    createWishlistItem({ url, autoEnrich: true });
    els.urlInput.value = '';
  } catch (err) {
    showToast(err.message);
  }
});

els.detailsToggleBtn.addEventListener('click', () => {
  els.detailsForm.classList.toggle('hidden');
  if (!els.detailsForm.classList.contains('hidden')) {
    els.fTitle.focus();
  }
});

els.cancelDetailsBtn.addEventListener('click', () => {
  els.detailsForm.classList.add('hidden');
  els.detailsForm.reset();
  clearStagedImage();
});

els.imageDropZone.addEventListener('click', () => els.imageFileInput.click());
els.imageFileInput.addEventListener('change', (e) => {
  if (e.target.files?.[0]) stageImageFile(e.target.files[0]);
});
els.clearStagedImgBtn.addEventListener('click', clearStagedImage);

document.addEventListener('paste', (e) => {
  if (els.detailsForm.classList.contains('hidden')) return;
  const item = [...(e.clipboardData?.items || [])].find((i) => i.type.startsWith('image/'));
  if (item) {
    const file = item.getAsFile();
    if (file) stageImageFile(file);
  }
});

els.detailsForm.addEventListener('submit', (e) => {
  e.preventDefault();
  const url = els.urlInput.value.trim();
  if (!url) {
    showToast('Please paste a product URL in the box above first');
    els.urlInput.focus();
    return;
  }
  try {
    createWishlistItem({
      url,
      title: els.fTitle.value,
      description: els.fDescription.value,
      price: els.fPrice.value,
      currency: els.fCurrency.value,
      category: els.fCategory.value,
      notes: els.fNotes.value,
      autoEnrich: els.fAutoEnrich.checked,
      rewardEligible: els.fRewardEligible.checked,
    });
    els.urlInput.value = '';
    els.detailsForm.reset();
    els.fAutoEnrich.checked = true;
    els.detailsForm.classList.add('hidden');
  } catch (err) {
    showToast(err.message);
  }
});

els.saveChangesBtn.addEventListener('click', commitPendingChanges);

els.discardBtn.addEventListener('click', async () => {
  if (!confirm(`Discard ${state.dirtyCount} unsaved change${state.dirtyCount === 1 ? '' : 's'}?`)) return;
  clearPendingChanges();
  await syncFromGitHub(true);
  showToast('Discarded unsaved changes');
});

els.syncBtn.addEventListener('click', async () => {
  if (state.dirtyCount > 0) {
    if (!confirm(`You have ${state.dirtyCount} unsaved change(s). Syncing will discard them. Continue?`)) return;
    clearPendingChanges();
  }
  els.syncBtn.disabled = true;
  els.syncBtn.textContent = 'Syncing...';
  await syncFromGitHub(false);
  els.syncBtn.disabled = false;
  els.syncBtn.textContent = 'Sync';
});

els.checkAllBtn.addEventListener('click', async () => {
  els.checkAllBtn.disabled = true;
  els.checkAllBtn.textContent = 'Triggering...';
  try {
    await state.client.triggerWorkflow('check-links');
    showToast('Link-check GitHub Action triggered! Click Sync in ~20s for results.');
  } catch (err) {
    showToast(err.message);
  } finally {
    els.checkAllBtn.disabled = false;
    els.checkAllBtn.textContent = 'Check Links';
  }
});

els.exportBtn.addEventListener('click', () => {
  const payload = JSON.stringify(
    { exportedAt: new Date().toISOString(), count: state.allItems.length, items: state.allItems },
    null,
    2
  );
  const blob = new Blob([payload], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'wishlist-vault-backup.json';
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
});

els.categoryPills.addEventListener('click', (e) => {
  const btn = e.target.closest('[data-category]');
  if (!btn) return;
  state.activeCategory = btn.dataset.category;
  renderAll();
});

els.searchInput.addEventListener('input', () => {
  state.search = els.searchInput.value;
  renderAll();
});

els.statusFilter.addEventListener('change', () => {
  state.statusFilter = els.statusFilter.value;
  renderAll();
});

els.sortSelect.addEventListener('change', () => {
  state.sort = els.sortSelect.value;
  renderAll();
});

els.itemsGrid.addEventListener('click', (e) => {
  const btn = e.target.closest('[data-action]');
  if (!btn) return;
  const { action, id } = btn.dataset;
  const item = state.allItems.find((i) => i.id === id);
  if (!item) return;

  if (action === 'delete') {
    if (!confirm(`Remove "${item.title}" from your wishlist?`)) return;
    state.allItems = state.allItems.filter((i) => i.id !== id);
    if (state.pendingUploads.has(id)) {
      try {
        URL.revokeObjectURL(state.pendingUploads.get(id).previewUrl);
      } catch {
        // Ignore
      }
      state.pendingUploads.delete(id);
    }
    if (item.imagePath) state.pendingImageDeletes.add(item.imagePath);
    markDirty(`Remove wishlist item: ${item.title.slice(0, 60)}`);
    renderAll();
    showToast('Removed locally — click Save Changes to commit');
  } else if (action === 'toggle-reward') {
    const nextReward = !item.rewardEligible;
    state.allItems = state.allItems.map((i) =>
      i.id === id ? { ...i, rewardEligible: nextReward, updatedAt: new Date().toISOString() } : i
    );
    markDirty(`${nextReward ? 'Mark' : 'Unmark'} reward eligible: ${item.title.slice(0, 50)}`);
    renderAll();
  } else if (action === 'toggle-status') {
    const nextStatus = item.status === 'purchased' ? 'wanted' : 'purchased';
    state.allItems = state.allItems.map((i) =>
      i.id === id ? { ...i, status: nextStatus, updatedAt: new Date().toISOString() } : i
    );
    markDirty(`Mark wishlist item as ${nextStatus}: ${item.title.slice(0, 50)}`);
    renderAll();
  } else if (action === 'edit') {
    openEditModal(item);
  }
});

function openEditModal(item) {
  els.editId.value = item.id;
  els.editTitle.value = item.title || '';
  els.editPrice.value = item.price !== null && item.price !== undefined ? item.price : '';
  els.editCurrency.value = item.currency || 'USD';
  els.editStatus.value = item.status || 'wanted';
  els.editCategory.value = item.category || 'Other';
  els.editDescription.value = item.description || '';
  els.editNotes.value = item.notes || '';
  els.editRewardEligible.checked = Boolean(item.rewardEligible);

  els.editSnapshotInfo.innerHTML = `
    <div><strong>Original URL:</strong> <a href="${escapeHtml(item.url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(item.url)}</a></div>
    <div><strong>Saved on:</strong> ${formatDate(item.createdAt)}</div>
    <div><strong>Link Status:</strong> ${escapeHtml(item.linkStatus || 'unknown')} (checked ${formatDate(item.lastCheckedAt)})</div>
    <div><strong>Archived Image:</strong> ${item.imagePath ? escapeHtml(item.imagePath) : 'None'}</div>
    <div><strong>Auto-Categorization:</strong> ${escapeHtml(item.autoCategory || item.category)}${item.categoryReason ? ` (${escapeHtml(item.categoryReason)})` : ''}</div>
  `;
  els.editModal.classList.remove('hidden');
}

function closeEditModal() {
  els.editModal.classList.add('hidden');
}

els.closeModalBtn.addEventListener('click', closeEditModal);
els.cancelEditBtn.addEventListener('click', closeEditModal);
els.editModal.addEventListener('click', (e) => {
  if (e.target === els.editModal) closeEditModal();
});

els.reCategorizeBtn.addEventListener('click', () => {
  const item = state.allItems.find((i) => i.id === els.editId.value);
  const autoCat = categorizeItem({
    title: els.editTitle.value,
    description: els.editDescription.value,
    url: item?.url || '',
    sourceDomain: item?.sourceDomain || '',
    schemaCategory: item?.snapshotMeta?.schemaCategory || '',
    schemaType: item?.snapshotMeta?.schemaType || '',
  });
  els.editCategory.value = autoCat.category;
  showToast(`Suggested: ${autoCat.category} (${autoCat.reason})`);
});

els.reEnrichBtn.addEventListener('click', () => {
  const id = els.editId.value;
  if (!id) return;
  state.allItems = state.allItems.map((i) =>
    i.id === id ? { ...i, needsEnrichment: true, updatedAt: new Date().toISOString() } : i
  );
  markDirty(`Re-fetch metadata for item ${id}`);
  closeEditModal();
  renderAll();
  showToast('Queued re-fetch — click Save Changes to commit');
});

els.editForm.addEventListener('submit', (e) => {
  e.preventDefault();
  const id = els.editId.value;
  state.allItems = state.allItems.map((i) =>
    i.id === id
      ? {
          ...i,
          title: els.editTitle.value.trim() || i.title,
          titlePlaceholder: false,
          description: els.editDescription.value.trim(),
          price: els.editPrice.value === '' ? null : Number(els.editPrice.value),
          currency: els.editCurrency.value,
          category: els.editCategory.value,
          manualCategory: els.editCategory.value !== i.autoCategory,
          status: els.editStatus.value,
          rewardEligible: els.editRewardEligible.checked,
          notes: els.editNotes.value.trim(),
          updatedAt: new Date().toISOString(),
        }
      : i
  );
  markDirty(`Update wishlist item: ${els.editTitle.value.trim().slice(0, 60)}`);
  closeEditModal();
  renderAll();
  showToast('Updated locally — click Save Changes to commit');
});

window.addEventListener('beforeunload', (e) => {
  if (state.dirtyCount > 0) {
    e.preventDefault();
    e.returnValue = '';
  }
});

// Register PWA Service Worker
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('./sw.js').catch(() => {});
}

function detectRepoFromLocation() {
  const searchParams = new URLSearchParams(window.location.search);
  const hashRaw = window.location.hash.replace(/^#/, '');
  const hashParams = new URLSearchParams(hashRaw.includes('=') ? hashRaw : '');

  const urlToken = hashParams.get('token') || searchParams.get('token') || '';
  const qOwner = hashParams.get('owner') || searchParams.get('owner');
  const qRepo = hashParams.get('repo') || searchParams.get('repo');
  const qBranch = hashParams.get('branch') || searchParams.get('branch');

  let owner = qOwner;
  let repo = qRepo;
  let branch = qBranch || 'main';

  // Auto-detect when hosted on GitHub Pages (https://<owner>.github.io/<repo>/)
  if (!owner || !repo) {
    const hostMatch = window.location.hostname.match(/^([^.]+)\.github\.io$/i);
    if (hostMatch) {
      owner = owner || hostMatch[1];
      const pathParts = window.location.pathname.split('/').filter(Boolean);
      repo = repo || pathParts[0] || `${owner}.github.io`;
    }
  }

  if (owner && repo) {
    return { owner, repo, branch, token: urlToken };
  }
  if (urlToken) {
    return { token: urlToken };
  }
  return null;
}

// Boot
function init() {
  populateCategorySelects();
  state.pendingShareData = readIncomingShareParams();
  const saved = loadConfig();
  const detected = detectRepoFromLocation();

  if (detected?.token) {
    const merged = {
      owner: detected.owner || saved?.owner || '',
      repo: detected.repo || saved?.repo || '',
      branch: detected.branch || saved?.branch || 'main',
      token: detected.token,
    };
    if (merged.owner && merged.repo) {
      connectGitHub(merged);
      return;
    }
    els.sToken.value = detected.token;
  }

  if (saved?.owner && saved?.repo) {
    connectGitHub(saved);
    return;
  }
  if (detected?.owner && detected?.repo) {
    connectGitHub(detected);
    return;
  }
  showDisconnectedState();
}

init();
