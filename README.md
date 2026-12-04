# Logbook UC

Parameter Change & Downtime Logger for Ultium Cells PKG (Packaging) line at the UC1-Lordstown plant. Engineers fill the form on phones, data lands in a Cloudflare D1 SQLite database, optional Teams notifications fire, and a copyable Kakao text message is generated for chat visibility.

The PKG form (`index.html`) has a third tab, **파손 부품 / Damaged Parts**, for the Equipment Tech team: 발생일자, Section > Unit (> A/C), Assy, 축, 교체부품명 / model, 품번, 메이커, 수량, 발생 호기, 탈거 호기 (optional, can't equal 발생 호기), 비고. It saves to the `damaged_parts` table. The LnS form has no such tab.

`viewer.html` shows all three lists from `/rows`, one quarter at a time (quarter tabs along the bottom, from the earliest entry to today; a new quarter's tab appears by itself). Its Excel buttons (the list on screen, for the quarter on screen or the whole year) build the file in the browser, with the same columns the old export had. The Worker never builds it for the viewer: on the Workers free plan a request gets 10 ms of CPU, and the full `/export` rebuild measured ~800 ms. `/export` still works for old bookmarks.

## Architecture

```
Engineer phone (Kakao announcement link)
   ↓
GitHub Pages (static frontend)
   ↓ POST JSON
Cloudflare Worker (free serverless)
   ├──→ Cloudflare D1 SQLite database
   └──→ Microsoft Teams Webhook (optional)

viewer.html → Worker /rows?list=...&from=&to= → one quarter as JSON → Excel built in the browser
(old bookmarks) → Worker /export → full XLSX rebuild
```

## Setup

See [worker/README.md](worker/README.md) for backend setup. Once the Worker is deployed, paste its URL into `config.js` as `apiUrl`, push to GitHub, enable Pages.

## Updating Dropdowns

Edit `config.js`, commit, push. GitHub Pages auto-redeploys in ~1 minute.

## Known Limitations

- KakaoTalk notification is manual paste (no native API for non-business accounts)
- Public GitHub hosting — keep the security banner; do not enter proprietary parameter values until migrated to internal infra
- Cloudflare Workers free tier: 100k requests/day, 10 ms CPU per request (the old full `/export` rebuild is well past that; the viewer no longer uses it)
- D1 free tier: 5GB storage
