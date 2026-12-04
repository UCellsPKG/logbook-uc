# Logbook UC

Parameter Change & Downtime Logger for Ultium Cells PKG (Packaging) line at the UC1-Lordstown plant. Engineers fill the form on phones, data lands in a Cloudflare D1 SQLite database, optional Teams notifications fire, and a copyable Kakao text message is generated for chat visibility.

The PKG form (`index.html`) has a third tab, **파손 부품 / Damaged Parts**, for the Equipment Tech team: 발생일자, Section > Unit (> A/C), Assy, 축, 교체부품명 / model, 품번, 메이커, 수량, 발생 호기, 탈거 호기 (optional, can't equal 발생 호기), 비고. It saves to the `damaged_parts` table. The LnS form has no such tab.

`viewer.html` shows Parameter Changes and Downtime from `/export`, and Damaged Parts from `/rows`, one quarter at a time (quarter tabs along the bottom, a new quarter's tab appears by itself). Damaged Parts' Excel buttons (the quarter on screen, or the whole year) build the file in the browser. The Worker never builds it: on the Workers free plan a request gets 10 ms of CPU, and an xlsx build costs about 40 ms per 1,000 rows.

## Architecture

```
Engineer phone (Kakao announcement link)
   ↓
GitHub Pages (static frontend)
   ↓ POST JSON
Cloudflare Worker (free serverless)
   ├──→ Cloudflare D1 SQLite database
   └──→ Microsoft Teams Webhook (optional)

Manager → Worker /export?type=... → CSV → opens in Excel
viewer.html → Worker /rows?list=damaged_parts&from=&to= → one quarter as JSON
```

## Setup

See [worker/README.md](worker/README.md) for backend setup. Once the Worker is deployed, paste its URL into `config.js` as `apiUrl`, push to GitHub, enable Pages.

## Updating Dropdowns

Edit `config.js`, commit, push. GitHub Pages auto-redeploys in ~1 minute.

## Known Limitations

- KakaoTalk notification is manual paste (no native API for non-business accounts)
- Public GitHub hosting — keep the security banner; do not enter proprietary parameter values until migrated to internal infra
- Cloudflare Workers free tier: 100k requests/day, 10 ms CPU per request (the full `/export` rebuild is already well past that; see the viewer note above)
- D1 free tier: 5GB storage
