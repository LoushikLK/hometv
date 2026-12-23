# HomeTV Content Discovery & TMDB Integration

## Architecture Overview

```text
TV Frontend (TypeScript + Vite + Liquid Glass)
        |
        v  (Wails v3 bindings)
Wails Go Backend (backend/tmdb_service.go)
        |
        +---- Local SQLite Database (discovery.db)
        |       api_cache, homepage_cache, media_cache,
        |       genre_cache, provider_cache, image_cache
        |
        +---- Local Image Cache (<config-dir>/hometv/cache/images/)
        |       posters/, backdrops/, logos/, providers/, profiles/
        |       Served offline via loopback MediaServer (/tmdb-image)
        |
        +---- Background Sync Manager (stale-while-revalidate)
        |
        v  (HTTP GET, no TMDB API key in client)
Remote Stateless TMDB Proxy (tmdb-proxy/)
        |
        v
TMDB v3 API
```

### Key Architectural Rule
The remote proxy (`tmdb-proxy/`) is **strictly stateless**:
- No database, no metadata persistence, no image caching, no user watch history.
- Forwards allowlisted read-only TMDB endpoints and returns `Cache-Control: no-store`.
- Protects `TMDB_READ_ACCESS_TOKEN` / `TMDB_API_KEY` on the server.

All persistence, daily hero selection (`homepage:hero:YYYY-MM-DD`), genre/provider discovery caching, and artwork storage happen locally in the HomeTV application.

## Default Cache TTLs
| Data | Default TTL |
|---|---|
| Hero banner selection | 24 hours (keyed per local calendar day) |
| Trending data | 6 hours |
| Popular / Top Rated / Lists | 12 hours |
| Genre lists | 30 days |
| Genre discovery results | 12 hours |
| OTT provider lists | 7 days |
| OTT discovery results | 12 hours |
| Movie / TV details | 7 days |
| Recommendations / Similar | 3 days |
| Search results | 24 hours |
| Cached images | 30 days (with LRU eviction) |

## Configuration
Open **Settings → Content Discovery** in HomeTV to configure:
- **TMDB Proxy Base URL** (e.g. `https://your-tmdb-proxy.example.com`)
- **Region** (default: `IN` for India)
- **Language** (default: `en-US`)
- **Manual Refresh** and live **Local SQLite Cache** statistics

Settings are persisted in `<config-dir>/hometv/config.json` under the `discovery` object.

## Deploying the Stateless Proxy
See [tmdb-proxy/README.md](../tmdb-proxy/README.md) for local run, test, and Docker deployment instructions.
