# Shelf

A small site for the albums I keep — cover, rating, favourite tracks, review.

Live: https://guuuuuya.github.io/Shelf/

## How it works

- The site is plain HTML/CSS/JS on GitHub Pages. No build step, no dependencies.
- Every album lives in [`albums.json`](albums.json). That file is the whole database.
- Searching for an album uses the free iTunes Search API (JSONP) to pull in the cover, artist, release year and genre.
- Saving an album commits `albums.json` to this repo through the GitHub Contents API.

## Saving changes (one-time token)

Anyone can read the shelf. Editing needs a token stored in your own browser.

1. Open [Fine-grained personal access tokens → New](https://github.com/settings/personal-access-tokens/new).
2. Name it `Shelf`, set **Repository access** to *Only select repositories* → `Shelf`.
3. Under **Permissions → Repository permissions**, set **Contents** to **Read and write**. Nothing else is needed.
4. Generate, copy the `github_pat_…` value.
5. On the site: **Settings → GitHub token → paste → Save token**.

The token stays in `localStorage` on that browser only — it is never written to the repo.

## Recovering / moving data

- **Settings → Download JSON backup** gives you a snapshot.
- `albums.json` in git history is the real backup; `git log albums.json` has every version.

## Running locally

```sh
python -m http.server 8080
# open http://localhost:8080
```

Locally the site falls back to `Guuuuuya/Shelf` for the repo; change it under **Settings → Repo details** if you fork this.

## Album shape

```json
{
  "id": "uuid",
  "coverUrl": "https://…/600x600bb.jpg",
  "artist": "Frank Ocean",
  "album": "Blonde",
  "year": "2016",
  "genre": "R&B/Soul",
  "rating": 5,
  "favoriteTracks": ["Nikes", "Self Control"],
  "review": "…",
  "addedAt": "2026-11-30T12:00:00.000Z",
  "updatedAt": "2026-11-30T12:00:00.000Z"
}
```
