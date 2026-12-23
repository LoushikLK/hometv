package backend

import (
	"bytes"
	"compress/gzip"
	"testing"
	"time"
)

func TestParseM3U(t *testing.T) {
	sample := `#EXTM3U
#EXTINF:-1 tvg-id="BBCNews.uk" tvg-logo="https://example.com/bbc.png" group-title="News;World",BBC News
https://example.com/streams/bbc.m3u8
#EXTINF:-1 tvg-id="NASA.us" group-title="Documentary",NASA TV
https://example.com/streams/nasa.m3u8
#EXTINF:-1,NoGroup Channel
https://example.com/streams/nogroup.m3u8
`
	channels := ParseM3U(sample)
	if len(channels) != 3 {
		t.Fatalf("expected 3 channels, got %d", len(channels))
	}
	if channels[0].Name != "BBC News" || channels[0].TvgID != "BBCNews.uk" || channels[0].Group != "News" {
		t.Fatalf("unexpected first channel: %+v", channels[0])
	}
	if channels[2].Group != "General" {
		t.Fatalf("expected default group General, got %q", channels[2].Group)
	}
}

func TestParseXMLTVAndNowNext(t *testing.T) {
	xmlData := []byte(`<?xml version="1.0" encoding="UTF-8"?>
<tv>
  <programme start="20261222150000 +0000" stop="20261222160000 +0000" channel="BBCNews.uk">
    <title>World News</title>
    <desc>Global headlines</desc>
    <category>News</category>
  </programme>
  <programme start="20261222160000 +0000" stop="20261222170000 +0000" channel="BBCNews.uk">
    <title>Tech Today</title>
  </programme>
</tv>`)

	epg := ParseXMLTV(xmlData)
	progs := epg["BBCNews.uk"]
	if len(progs) != 2 {
		t.Fatalf("expected 2 programmes, got %d", len(progs))
	}

	at := time.Date(2026, 12, 22, 15, 30, 0, 0, time.UTC).UnixMilli()
	now, next := lookupNowNext(progs, at)
	if now == nil || now.Title != "World News" {
		t.Fatalf("expected World News now, got %+v", now)
	}
	if next == nil || next.Title != "Tech Today" {
		t.Fatalf("expected Tech Today next, got %+v", next)
	}

	// Verify gzipped (.xml.gz) XMLTV support
	var buf bytes.Buffer
	gz := gzip.NewWriter(&buf)
	_, _ = gz.Write(xmlData)
	_ = gz.Close()

	gzEPG := ParseXMLTV(buf.Bytes())
	if len(gzEPG["BBCNews.uk"]) != 2 {
		t.Fatalf("expected 2 programmes from gzipped XMLTV, got %d", len(gzEPG["BBCNews.uk"]))
	}
}
