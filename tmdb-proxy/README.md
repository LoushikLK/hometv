# HomeTV Stateless TMDB Proxy

A minimal, zero-dependency, **strictly stateless** Go HTTP proxy for the HomeTV OS desktop/TV application.

## Architectural Guarantees
- **No database**
- **No movie/TV metadata persistence**
- **No server-side response caching (`Cache-Control: no-store`)**
- **No image storage or proxying**
- **No user-specific state or watch history**

All persistent metadata, daily hero selections, genre/provider lists, and image caches live strictly in the local HomeTV Wails application.

## Run Locally
```bash
export TMDB_READ_ACCESS_TOKEN="your_tmdb_read_token"
go run .
```

## Run Tests
```bash
go test -v ./...
```

## Deploy with Docker
```bash
docker build -t hometv-tmdb-proxy .
docker run -p 8080:8080 -e TMDB_READ_ACCESS_TOKEN="your_tmdb_read_token" hometv-tmdb-proxy
```

## Endpoints
- `GET /healthz` — health check
- `GET /api/tmdb/{path}` — forwards allowlisted read-only TMDB v3 endpoints (`/trending/...`, `/movie/...`, `/tv/...`, `/genre/...`, `/discover/...`, `/watch/providers/...`, `/search/...`, `/configuration`)
