const MIME_BY_EXT = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.avif': 'image/avif',
};

function bytesToBase64(bytes) {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function base64ToBytes(base64) {
  const cleaned = String(base64 || '').replace(/\s+/g, '');
  const binary = atob(cleaned);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function utf8ToBase64(str) {
  return bytesToBase64(new TextEncoder().encode(str));
}

function base64ToUtf8(base64) {
  return new TextDecoder().decode(base64ToBytes(base64));
}

function encodeRepoPath(repoPath) {
  return repoPath
    .split('/')
    .filter(Boolean)
    .map((seg) => encodeURIComponent(seg))
    .join('/');
}

export function createGitHubClient({
  token = '',
  owner,
  repo,
  branch = 'main',
  isPrivate = false,
  dataPath = 'data/wishlist.json',
  imagesPrefix = 'data/images',
  workflowFile = 'wishlist-bot.yml',
  apiBase = 'https://api.github.com',
}) {
  if (!owner || !repo) {
    throw new Error('GitHub owner and repo are required');
  }

  const base = apiBase.replace(/\/+$/, '');
  const encodedOwner = encodeURIComponent(owner);
  const encodedRepo = encodeURIComponent(repo);
  const canWrite = Boolean(token && token.trim());

  let cachedSha = null;
  let repoIsPrivate = Boolean(isPrivate);
  const imageBlobCache = new Map(); // repoPath -> { blobUrl, contentType }

  async function request(endpoint, { method = 'GET', body, accept = 'application/vnd.github+json', raw = false } = {}) {
    const headers = {
      Accept: accept,
      'X-GitHub-Api-Version': '2022-11-28',
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    };
    if (canWrite) {
      headers.Authorization = `Bearer ${token.trim()}`;
    }

    const res = await fetch(`${base}${endpoint}`, {
      method,
      headers,
      body: body ? JSON.stringify(body) : undefined,
    });

    if (raw) return res;

    const text = await res.text();
    let data = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      data = { message: text };
    }
    return { ok: res.ok, status: res.status, data };
  }

  async function verifyConnection() {
    const res = await request(`/repos/${encodedOwner}/${encodedRepo}`);
    if (!res.ok) {
      throw new Error(
        res.status === 401
          ? 'Invalid GitHub token'
          : res.status === 404
            ? `Repository ${owner}/${repo} not found (if private, add a token)`
            : `GitHub API error (${res.status}): ${res.data?.message || 'Unknown error'}`
      );
    }
    repoIsPrivate = Boolean(res.data.private);
    return {
      fullName: res.data.full_name,
      private: repoIsPrivate,
      defaultBranch: res.data.default_branch || branch,
      canWrite,
    };
  }

  async function loadItems() {
    const endpoint = `/repos/${encodedOwner}/${encodedRepo}/contents/${encodeRepoPath(dataPath)}?ref=${encodeURIComponent(branch)}&_=${Date.now()}`;
    const res = await request(endpoint);

    if (res.status === 404) {
      cachedSha = null;
      return [];
    }
    if (!res.ok) {
      throw new Error(`Failed to read wishlist (${res.status}): ${res.data?.message || 'Unknown error'}`);
    }

    cachedSha = res.data.sha || null;
    const text = base64ToUtf8(res.data.content || '');
    try {
      const parsed = JSON.parse(text);
      return Array.isArray(parsed) ? parsed : Array.isArray(parsed.items) ? parsed.items : [];
    } catch {
      return [];
    }
  }

  async function saveItems(items, commitMessage) {
    for (let attempt = 0; attempt < 2; attempt++) {
      if (attempt > 0) {
        // Re-fetch latest SHA before retry
        await loadItems();
      }
      const payload = JSON.stringify(
        {
          version: 1,
          updatedAt: new Date().toISOString(),
          items,
        },
        null,
        2
      );
      const endpoint = `/repos/${encodedOwner}/${encodedRepo}/contents/${encodeRepoPath(dataPath)}`;
      const res = await request(endpoint, {
        method: 'PUT',
        body: {
          message: commitMessage,
          content: utf8ToBase64(payload),
          branch,
          ...(cachedSha ? { sha: cachedSha } : {}),
        },
      });
      if (res.ok) {
        cachedSha = res.data?.content?.sha || null;
        return items;
      }
      if (res.status === 409 && attempt === 0) {
        continue;
      }
      throw new Error(`Failed to save wishlist (${res.status}): ${res.data?.message || 'Unknown error'}`);
    }
    throw new Error('Could not commit wishlist after conflict retry');
  }

  async function mutateItems(mutatorFn, commitMessage) {
    for (let attempt = 0; attempt < 2; attempt++) {
      const current = await loadItems();
      const { nextItems, result, skipCommit } = mutatorFn(current.map((item) => ({ ...item })));
      if (skipCommit) return { items: current, result };

      const payload = JSON.stringify(
        {
          version: 1,
          updatedAt: new Date().toISOString(),
          items: nextItems,
        },
        null,
        2
      );
      const endpoint = `/repos/${encodedOwner}/${encodedRepo}/contents/${encodeRepoPath(dataPath)}`;
      const res = await request(endpoint, {
        method: 'PUT',
        body: {
          message: commitMessage,
          content: utf8ToBase64(payload),
          branch,
          ...(cachedSha ? { sha: cachedSha } : {}),
        },
      });
      if (res.ok) {
        cachedSha = res.data?.content?.sha || null;
        return { items: nextItems, result };
      }
      if (res.status === 409 && attempt === 0) {
        continue;
      }
      throw new Error(`Failed to save wishlist (${res.status}): ${res.data?.message || 'Unknown error'}`);
    }
    throw new Error('Could not commit wishlist after conflict retry');
  }

  async function uploadImage(itemId, uint8Array, ext = '.png') {
    const safeExt = ext.startsWith('.') ? ext.toLowerCase() : `.${ext.toLowerCase()}`;
    const repoPath = `${imagesPrefix}/${itemId}${safeExt}`;
    const endpoint = `/repos/${encodedOwner}/${encodedRepo}/contents/${encodeRepoPath(repoPath)}`;

    const existing = await request(`${endpoint}?ref=${encodeURIComponent(branch)}`);
    const sha = existing.ok ? existing.data?.sha : undefined;

    const res = await request(endpoint, {
      method: 'PUT',
      body: {
        message: `Archive image for item ${itemId}`,
        content: bytesToBase64(uint8Array),
        branch,
        ...(sha ? { sha } : {}),
      },
    });
    if (!res.ok) {
      throw new Error(`Image upload failed (${res.status}): ${res.data?.message || 'Unknown error'}`);
    }
    return repoPath;
  }

  async function fetchImageBytes(repoPath) {
    const endpoint = `/repos/${encodedOwner}/${encodedRepo}/contents/${encodeRepoPath(repoPath)}?ref=${encodeURIComponent(branch)}`;
    const res = await request(endpoint, {
      accept: 'application/vnd.github.raw+json',
      raw: true,
    });
    if (!res.ok) return null;
    const arrayBuf = await res.arrayBuffer();
    const extMatch = repoPath.match(/\.[a-z0-9]+$/i);
    const ext = extMatch ? extMatch[0].toLowerCase() : '';
    const contentType = MIME_BY_EXT[ext] || res.headers.get('content-type') || 'application/octet-stream';
    return { bytes: new Uint8Array(arrayBuf), contentType };
  }

  function getPublicImageUrl(repoPath) {
    if (!repoPath) return null;
    return `https://raw.githubusercontent.com/${encodedOwner}/${encodedRepo}/${encodeURIComponent(branch)}/${encodeRepoPath(repoPath)}`;
  }

  async function getImageObjectUrl(repoPath) {
    if (!repoPath) return null;
    if (!repoIsPrivate && base === 'https://api.github.com') {
      return getPublicImageUrl(repoPath);
    }
    if (imageBlobCache.has(repoPath)) {
      return imageBlobCache.get(repoPath).blobUrl;
    }
    const fetched = await fetchImageBytes(repoPath);
    if (!fetched) return null;
    const blob = new Blob([fetched.bytes], { type: fetched.contentType });
    const blobUrl = URL.createObjectURL(blob);
    imageBlobCache.set(repoPath, { blobUrl, contentType: fetched.contentType });
    return blobUrl;
  }

  async function deleteImage(repoPath) {
    if (!repoPath) return;
    const cached = imageBlobCache.get(repoPath);
    if (cached) {
      try {
        URL.revokeObjectURL(cached.blobUrl);
      } catch {
        // Ignore in non-browser test environments
      }
      imageBlobCache.delete(repoPath);
    }

    const endpoint = `/repos/${encodedOwner}/${encodedRepo}/contents/${encodeRepoPath(repoPath)}`;
    const existing = await request(`${endpoint}?ref=${encodeURIComponent(branch)}`);
    if (!existing.ok || !existing.data?.sha) return;

    await request(endpoint, {
      method: 'DELETE',
      body: {
        message: `Remove archived image ${repoPath}`,
        sha: existing.data.sha,
        branch,
      },
    }).catch(() => {});
  }

  async function triggerWorkflow(mode = 'check-links') {
    const endpoint = `/repos/${encodedOwner}/${encodedRepo}/actions/workflows/${encodeURIComponent(workflowFile)}/dispatches`;
    const res = await request(endpoint, {
      method: 'POST',
      body: {
        ref: branch,
        inputs: { mode },
      },
    });
    if (res.status === 204 || res.ok) {
      return { ok: true };
    }
    if (res.status === 403) {
      throw new Error('Token needs "Actions: Read and write" permission to trigger link checks from the app.');
    }
    if (res.status === 404) {
      throw new Error(`Workflow .github/workflows/${workflowFile} not found in ${owner}/${repo}.`);
    }
    throw new Error(`Failed to trigger workflow (${res.status}): ${res.data?.message || 'Unknown error'}`);
  }

  function clearImageCache() {
    for (const { blobUrl } of imageBlobCache.values()) {
      try {
        URL.revokeObjectURL(blobUrl);
      } catch {
        // Ignore
      }
    }
    imageBlobCache.clear();
  }

  return {
    config: { owner, repo, branch, dataPath, imagesPrefix, workflowFile },
    canWrite,
    verifyConnection,
    loadItems,
    saveItems,
    mutateItems,
    uploadImage,
    fetchImageBytes,
    getPublicImageUrl,
    getImageObjectUrl,
    deleteImage,
    triggerWorkflow,
    clearImageCache,
  };
}
