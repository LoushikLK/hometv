FROM golang:1.26-alpine AS builder
WORKDIR /app
COPY go.mod ./
COPY *.go ./
RUN CGO_ENABLED=0 GOOS=linux go build -o /tmdb-proxy .

FROM alpine:3.21
RUN apk add --no-cache ca-certificates
COPY --from=builder /tmdb-proxy /usr/local/bin/tmdb-proxy
EXPOSE 8080
USER nobody
ENTRYPOINT ["/usr/local/bin/tmdb-proxy"]
