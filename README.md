# Wishlist Vault (Static PWA + Public GitHub Repo + GitHub Actions)

A zero-server, installable **Progressive Web App (PWA)** backed by a **public GitHub repository** (or private if you prefer) and **GitHub Actions**.

## Why a Public Repo Works Great Here
- **Free GitHub Pages Hosting**: Automatically deploys `public/` via `.github/workflows/deploy-pages.yml`.
- **Unlimited Free GitHub Actions**: Automatically fetches titles, descriptions, prices, archives product images into `images/`, and runs weekly link-rot checks.
- **Zero-Login Sharing**: Anyone visiting your GitHub Pages URL (`https://<owner>.github.io/<repo>/`) can browse your wishlist and view archived product photos immediately in read-only mode (no token required).
- **Edit From Any Device**: Click **Add Token to Edit** and paste a fine-grained Personal Access Token (stored only in your browser's `localStorage`) to add, edit, or delete items.

## Setup

1. Push this project to a **public** GitHub repository (e.g., `wishlist-vault`).
2. Enable GitHub Pages: go to **Settings → Pages → Source** and select **GitHub Actions**.
3. Open your live site at `https://<your-username>.github.io/<your-repo>/`—it auto-detects your repo automatically in read-only mode.
4. To add/edit items, create a **Fine-grained Personal Access Token** (GitHub → Settings → Developer settings → Personal access tokens → Fine-grained tokens):
   - **Repository access**: *Only select repositories* → your wishlist repo.
   - **Repository permissions**:
     - **Contents**: `Read and write` (required to add/edit/delete items & upload images)
     - **Actions**: `Read and write` (optional, enables the **Check Links** button in the PWA)
5. Click **Add Token to Edit** in the app and paste your token—or open the app with `#token=github_pat_...` (or `?token=github_pat_...`) in the URL.

## Running Locally (Retry Blocked Sites)

If a retailer blocks GitHub Actions' datacenter IPs, you can retry failed or incomplete items from your local machine:

```bash
git pull
npm run bot:retry   # or: node scripts/wishlist-bot.js --mode enrich --retry-failed
git add data/ images/ && git commit -m "chore(wishlist): local enrich" && git push
```

## Testing

```bash
npm test
```
