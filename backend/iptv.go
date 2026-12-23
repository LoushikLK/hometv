package backend

import (
	"bufio"
	"bytes"
	"compress/gzip"
	"context"
	"crypto/sha1"
	"encoding/hex"
	"encoding/json"
	"encoding/xml"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strings"
	"sync"
	"time"
)

// DefaultIPTVPlaylistURL is the default iptv-org global M3U playlist.
const DefaultIPTVPlaylistURL = "https://iptv-org.github.io/iptv/index.m3u"

// DefaultIPTVEPGURL is the default community-maintained compressed XMLTV EPG guide.
const DefaultIPTVEPGURL = "https://iptv-epg.org/files/epg-in.xml.gz"

// DefaultIPTVChannelsAPI provides optional enriched channel metadata.
const DefaultIPTVChannelsAPI = "https://iptv-org.github.io/api/channels.json"

// IPTVProgramme describes one scheduled TV programme from XMLTV EPG data.
type IPTVProgramme struct {
	ChannelID string `json:"channelId"`
	Title     string `json:"title"`
	Desc      string `json:"desc,omitempty"`
	Category  string `json:"category,omitempty"`
	StartMs   int64  `json:"startMs"`
	StopMs    int64  `json:"stopMs"`
}

// IPTVChannel represents one live stream channel with optional EPG timing.
type IPTVChannel struct {
	ID       string         `json:"id"`
	TvgID    string         `json:"tvgId,omitempty"`
	Name     string         `json:"name"`
	Logo     string         `json:"logo,omitempty"`
	Group    string         `json:"group"`
	Country  string         `json:"country,omitempty"`
	Network  string         `json:"network,omitempty"`
	URL      string         `json:"url"`
	Favorite bool           `json:"favorite"`
	Now      *IPTVProgramme `json:"now,omitempty"`
	Next     *IPTVProgramme `json:"next,omitempty"`
}

// IPTVGroup summarizes a channel category with its count.
type IPTVGroup struct {
	Name  string `json:"name"`
	Count int    `json:"count"`
}

// IPTVStatus reports cache/EPG load health.
type IPTVStatus struct {
	PlaylistURL   string `json:"playlistUrl"`
	EPGURL        string `json:"epgUrl"`
	TotalChannels int    `json:"totalChannels"`
	TotalGroups   int    `json:"totalGroups"`
	EPGChannels   int    `json:"epgChannels"`
	FavoriteCount int    `json:"favoriteCount"`
	LastUpdatedMs int64  `json:"lastUpdatedMs"`
	Loaded        bool   `json:"loaded"`
	Error         string `json:"error,omitempty"`
}

// IPTVPage returns a fast paginated slice of channels for smooth TV rendering.
type IPTVPage struct {
	Channels   []IPTVChannel `json:"channels"`
	TotalCount int           `json:"totalCount"`
	Offset     int           `json:"offset"`
	Limit      int           `json:"limit"`
	HasMore    bool          `json:"hasMore"`
}

type iptvMetaRecord struct {
	ID      string `json:"id"`
	Country string `json:"country"`
	Network string `json:"network"`
}

// IPTVManager fetches, caches, parses, and queries M3U playlists and XMLTV EPG schedules.
type IPTVManager struct {
	mu            sync.RWMutex
	config        *ConfigManager
	cacheDir      string
	httpClient    *http.Client
	channels      []IPTVChannel
	epgByChannel  map[string][]IPTVProgramme
	metaByTvgID   map[string]iptvMetaRecord
	lastUpdatedMs int64
	lastErr       string
}

// NewIPTVManager creates an IPTVManager backed by ConfigManager and disk cache.
func NewIPTVManager(cfg *ConfigManager) *IPTVManager {
	baseDir, err := os.UserConfigDir()
	if err != nil {
		baseDir = os.TempDir()
	}
	return &IPTVManager{
		config:       cfg,
		cacheDir:     filepath.Join(baseDir, "hometv", "iptv"),
		httpClient:   &http.Client{Timeout: 25 * time.Second},
		epgByChannel: map[string][]IPTVProgramme{},
		metaByTvgID:  map[string]iptvMetaRecord{},
	}
}

func (m *IPTVManager) getSettings() IPTVSettings {
	if m.config != nil {
		if s, err := m.config.Load(); err == nil {
			if s.IPTV.PlaylistURL == "" {
				s.IPTV.PlaylistURL = DefaultIPTVPlaylistURL
			}
			if s.IPTV.EPGURL == "" {
				s.IPTV.EPGURL = DefaultIPTVEPGURL
			}
			return s.IPTV
		}
	}
	return IPTVSettings{
		PlaylistURL: DefaultIPTVPlaylistURL,
		EPGURL:      DefaultIPTVEPGURL,
		FavoriteIDs: []string{},
	}
}

func (m *IPTVManager) favoriteSet() map[string]bool {
	s := m.getSettings()
	set := make(map[string]bool, len(s.FavoriteIDs))
	for _, id := range s.FavoriteIDs {
		set[id] = true
	}
	return set
}

// Status returns current playlist and EPG status without blocking on network.
func (m *IPTVManager) Status() IPTVStatus {
	s := m.getSettings()
	m.mu.RLock()
	defer m.mu.RUnlock()
	groups := make(map[string]bool)
	for _, c := range m.channels {
		groups[c.Group] = true
	}
	return IPTVStatus{
		PlaylistURL:   s.PlaylistURL,
		EPGURL:        s.EPGURL,
		TotalChannels: len(m.channels),
		TotalGroups:   len(groups),
		EPGChannels:   len(m.epgByChannel),
		FavoriteCount: len(s.FavoriteIDs),
		LastUpdatedMs: m.lastUpdatedMs,
		Loaded:        len(m.channels) > 0,
		Error:         m.lastErr,
	}
}

// SaveSettings updates playlist URL and optional XMLTV EPG URL.
func (m *IPTVManager) SaveSettings(playlistURL, epgURL string) (IPTVSettings, error) {
	if m.config == nil {
		return IPTVSettings{}, errors.New("config manager unavailable")
	}
	playlistURL = strings.TrimSpace(playlistURL)
	if playlistURL == "" {
		playlistURL = DefaultIPTVPlaylistURL
	}
	if _, err := ValidateURL(playlistURL); err != nil {
		return IPTVSettings{}, fmt.Errorf("invalid playlist URL: %w", err)
	}
	epgURL = strings.TrimSpace(epgURL)
	if epgURL != "" {
		if _, err := ValidateURL(epgURL); err != nil {
			return IPTVSettings{}, fmt.Errorf("invalid EPG URL: %w", err)
		}
	}

	settings, err := m.config.Load()
	if err != nil {
		return IPTVSettings{}, err
	}
	settings.IPTV.PlaylistURL = playlistURL
	settings.IPTV.EPGURL = epgURL
	saved, err := m.config.Save(settings)
	if err != nil {
		return IPTVSettings{}, err
	}
	return saved.IPTV, nil
}

// ToggleFavorite adds or removes a channel ID from persistent favorites.
func (m *IPTVManager) ToggleFavorite(channelID string) (bool, error) {
	if m.config == nil {
		return false, errors.New("config manager unavailable")
	}
	settings, err := m.config.Load()
	if err != nil {
		return false, err
	}
	found := false
	next := make([]string, 0, len(settings.IPTV.FavoriteIDs)+1)
	for _, id := range settings.IPTV.FavoriteIDs {
		if id == channelID {
			found = true
			continue
		}
		next = append(next, id)
	}
	nowFav := !found
	if nowFav {
		next = append(next, channelID)
	}
	settings.IPTV.FavoriteIDs = next
	if _, err := m.config.Save(settings); err != nil {
		return false, err
	}
	return nowFav, nil
}

// Refresh loads playlist (cache-first unless force=true), optional channels.json metadata, and optional XMLTV EPG.
func (m *IPTVManager) Refresh(force bool) (IPTVStatus, error) {
	s := m.getSettings()
	if err := os.MkdirAll(m.cacheDir, 0o700); err != nil {
		return m.Status(), err
	}

	m3uPath := filepath.Join(m.cacheDir, "playlist.m3u")
	m3uData, err := m.loadWithCache(s.PlaylistURL, m3uPath, 6*time.Hour, force)
	if err != nil {
		m.mu.Lock()
		m.lastErr = err.Error()
		m.mu.Unlock()
		return m.Status(), err
	}

	channels := ParseM3U(string(m3uData))

	// Optional enriched metadata from iptv-org API (non-fatal if offline)
	metaPath := filepath.Join(m.cacheDir, "channels.json")
	if metaBytes, err := m.loadWithCache(DefaultIPTVChannelsAPI, metaPath, 24*time.Hour, force); err == nil {
		metaMap := parseChannelsMetaJSON(metaBytes)
		if len(metaMap) > 0 {
			for i := range channels {
				if rec, ok := metaMap[channels[i].TvgID]; ok {
					channels[i].Country = rec.Country
					channels[i].Network = rec.Network
				}
			}
			m.mu.Lock()
			m.metaByTvgID = metaMap
			m.mu.Unlock()
		}
	}

	// Optional XMLTV EPG programme timing
	epgMap := map[string][]IPTVProgramme{}
	if s.EPGURL != "" {
		epgPath := filepath.Join(m.cacheDir, "epg.xml")
		if epgBytes, err := m.loadWithCache(s.EPGURL, epgPath, 3*time.Hour, force); err == nil {
			epgMap = ParseXMLTV(epgBytes)
		}
	}

	m.mu.Lock()
	m.channels = channels
	if len(epgMap) > 0 {
		m.epgByChannel = epgMap
	}
	m.lastUpdatedMs = time.Now().UnixMilli()
	m.lastErr = ""
	m.mu.Unlock()

	return m.Status(), nil
}

func (m *IPTVManager) loadWithCache(rawURL, cachePath string, ttl time.Duration, force bool) ([]byte, error) {
	if !force {
		if fi, err := os.Stat(cachePath); err == nil && time.Since(fi.ModTime()) < ttl && fi.Size() > 0 {
			if data, err := os.ReadFile(cachePath); err == nil {
				return data, nil
			}
		}
	}

	ctx, cancel := context.WithTimeout(context.Background(), 25*time.Second)
	defer cancel()
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, rawURL, nil)
	if err != nil {
		return nil, err
	}
	req.Header.Set("User-Agent", "HomeTVOS/1.0")

	resp, err := m.httpClient.Do(req)
	if err != nil {
		// Fall back to stale cache if offline
		if data, rErr := os.ReadFile(cachePath); rErr == nil && len(data) > 0 {
			return data, nil
		}
		return nil, err
	}
	defer resp.Body.Close()

	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		if data, rErr := os.ReadFile(cachePath); rErr == nil && len(data) > 0 {
			return data, nil
		}
		return nil, fmt.Errorf("HTTP %d fetching %s", resp.StatusCode, rawURL)
	}

	// Cap read at 64MB for safety on low-RAM TV devices
	data, err := io.ReadAll(io.LimitReader(resp.Body, 64*1024*1024))
	if err != nil {
		return nil, err
	}
	tmp := cachePath + ".tmp"
	if err := os.WriteFile(tmp, data, 0o600); err == nil {
		_ = os.Rename(tmp, cachePath)
	}
	return data, nil
}

// GetGroups returns sorted category groups with counts.
func (m *IPTVManager) GetGroups() []IPTVGroup {
	favs := m.favoriteSet()
	m.mu.RLock()
	defer m.mu.RUnlock()

	counts := map[string]int{}
	favCount := 0
	for _, c := range m.channels {
		g := c.Group
		if g == "" {
			g = "General"
		}
		counts[g]++
		if favs[c.ID] {
			favCount++
		}
	}

	priority := map[string]int{
		"News": 1, "Movies": 2, "Sports": 3, "Entertainment": 4,
		"Music": 5, "Kids": 6, "Documentary": 7, "General": 8,
	}

	groups := make([]IPTVGroup, 0, len(counts)+2)
	groups = append(groups, IPTVGroup{Name: "All", Count: len(m.channels)})
	groups = append(groups, IPTVGroup{Name: "Favorites", Count: favCount})

	rest := make([]IPTVGroup, 0, len(counts))
	for name, cnt := range counts {
		rest = append(rest, IPTVGroup{Name: name, Count: cnt})
	}
	sort.Slice(rest, func(i, j int) bool {
		pi := priority[rest[i].Name]
		pj := priority[rest[j].Name]
		if pi != 0 || pj != 0 {
			if pi == 0 {
				return false
			}
			if pj == 0 {
				return true
			}
			return pi < pj
		}
		return rest[i].Name < rest[j].Name
	})

	return append(groups, rest...)
}

// QueryChannels filters and paginates channels, attaching live Now/Next EPG timing.
func (m *IPTVManager) QueryChannels(group, query string, offset, limit int) IPTVPage {
	if limit <= 0 || limit > 200 {
		limit = 48
	}
	if offset < 0 {
		offset = 0
	}
	q := strings.ToLower(strings.TrimSpace(query))
	favs := m.favoriteSet()
	nowMs := time.Now().UnixMilli()

	m.mu.RLock()
	defer m.mu.RUnlock()

	filtered := make([]IPTVChannel, 0, 64)
	for _, c := range m.channels {
		isFav := favs[c.ID]
		if group == "Favorites" && !isFav {
			continue
		}
		if group != "" && group != "All" && group != "Favorites" && !strings.EqualFold(c.Group, group) {
			continue
		}
		if q != "" {
			hay := strings.ToLower(c.Name + " " + c.Group + " " + c.Country + " " + c.Network)
			if !strings.Contains(hay, q) {
				continue
			}
		}
		cp := c
		cp.Favorite = isFav
		filtered = append(filtered, cp)
	}

	total := len(filtered)
	if offset >= total {
		return IPTVPage{Channels: []IPTVChannel{}, TotalCount: total, Offset: offset, Limit: limit, HasMore: false}
	}
	end := offset + limit
	if end > total {
		end = total
	}
	page := filtered[offset:end]
	for i := range page {
		page[i].Now, page[i].Next = lookupNowNext(m.epgByChannel[page[i].TvgID], nowMs)
	}
	return IPTVPage{
		Channels:   page,
		TotalCount: total,
		Offset:     offset,
		Limit:      limit,
		HasMore:    end < total,
	}
}

// GetChannelEPG returns upcoming programmes for a specific channel ID.
func (m *IPTVManager) GetChannelEPG(tvgID string, limit int) []IPTVProgramme {
	if limit <= 0 {
		limit = 12
	}
	nowMs := time.Now().UnixMilli()
	m.mu.RLock()
	progs := m.epgByChannel[tvgID]
	m.mu.RUnlock()

	out := make([]IPTVProgramme, 0, limit)
	for _, p := range progs {
		if p.StopMs > nowMs {
			out = append(out, p)
			if len(out) >= limit {
				break
			}
		}
	}
	return out
}

func lookupNowNext(progs []IPTVProgramme, nowMs int64) (now, next *IPTVProgramme) {
	if len(progs) == 0 {
		return nil, nil
	}
	for i := range progs {
		p := &progs[i]
		if p.StartMs <= nowMs && p.StopMs > nowMs {
			cp := *p
			now = &cp
			if i+1 < len(progs) {
				np := progs[i+1]
				next = &np
			}
			return now, next
		}
		if p.StartMs > nowMs {
			cp := *p
			return nil, &cp
		}
	}
	return nil, nil
}

var attrRe = regexp.MustCompile(`([a-zA-Z0-9_-]+)="([^"]*)"`)

// ParseM3U parses an extended M3U playlist into IPTVChannel entries.
func ParseM3U(content string) []IPTVChannel {
	scanner := bufio.NewScanner(strings.NewReader(content))
	// Handle very long #EXTINF lines
	scanner.Buffer(make([]byte, 0, 64*1024), 1024*1024)

	var channels []IPTVChannel
	var pending *IPTVChannel

	for scanner.Scan() {
		line := strings.TrimSpace(scanner.Text())
		if line == "" {
			continue
		}
		if strings.HasPrefix(line, "#EXTINF:") {
			attrs := map[string]string{}
			for _, m := range attrRe.FindAllStringSubmatch(line, -1) {
				attrs[strings.ToLower(m[1])] = m[2]
			}
			name := attrs["tvg-name"]
			if comma := strings.LastIndex(line, ","); comma != -1 {
				tail := strings.TrimSpace(line[comma+1:])
				if tail != "" {
					name = tail
				}
			}
			if name == "" {
				name = "Unknown Channel"
			}
			group := strings.TrimSpace(attrs["group-title"])
			if group == "" {
				group = "General"
			}
			// Take primary group if semicolon-separated
			if semi := strings.Index(group, ";"); semi != -1 {
				group = strings.TrimSpace(group[:semi])
			}
			pending = &IPTVChannel{
				TvgID: strings.TrimSpace(attrs["tvg-id"]),
				Name:  name,
				Logo:  strings.TrimSpace(attrs["tvg-logo"]),
				Group: group,
			}
			continue
		}
		if strings.HasPrefix(line, "#") {
			continue
		}
		if pending != nil && (strings.HasPrefix(line, "http://") || strings.HasPrefix(line, "https://")) {
			pending.URL = line
			sum := sha1.Sum([]byte(pending.TvgID + "|" + pending.URL))
			pending.ID = hex.EncodeToString(sum[:8])
			channels = append(channels, *pending)
			pending = nil
		}
	}
	return channels
}

func parseChannelsMetaJSON(raw []byte) map[string]iptvMetaRecord {
	var list []iptvMetaRecord
	if err := json.Unmarshal(raw, &list); err != nil {
		return nil
	}
	out := make(map[string]iptvMetaRecord, len(list))
	for _, r := range list {
		if r.ID != "" {
			out[r.ID] = r
		}
	}
	return out
}

type xmltvDoc struct {
	Programmes []struct {
		Start    string `xml:"start,attr"`
		Stop     string `xml:"stop,attr"`
		Channel  string `xml:"channel,attr"`
		Title    string `xml:"title"`
		Desc     string `xml:"desc"`
		Category string `xml:"category"`
	} `xml:"programme"`
}

// ParseXMLTV parses standard or gzip-compressed (.xml.gz) XMLTV programme schedules grouped by channel ID.
func ParseXMLTV(raw []byte) map[string][]IPTVProgramme {
	// Transparently decompress gzip magic bytes (0x1f 0x8b) for .xml.gz EPG guides.
	if len(raw) >= 2 && raw[0] == 0x1f && raw[1] == 0x8b {
		gz, err := gzip.NewReader(bytes.NewReader(raw))
		if err != nil {
			return map[string][]IPTVProgramme{}
		}
		defer gz.Close()
		decompressed, err := io.ReadAll(io.LimitReader(gz, 128*1024*1024))
		if err != nil {
			return map[string][]IPTVProgramme{}
		}
		raw = decompressed
	}

	var doc xmltvDoc
	if err := xml.Unmarshal(raw, &doc); err != nil {
		return map[string][]IPTVProgramme{}
	}
	out := make(map[string][]IPTVProgramme)
	for _, p := range doc.Programmes {
		startMs, ok1 := parseXMLTVTime(p.Start)
		stopMs, ok2 := parseXMLTVTime(p.Stop)
		if !ok1 || !ok2 || p.Channel == "" || p.Title == "" {
			continue
		}
		out[p.Channel] = append(out[p.Channel], IPTVProgramme{
			ChannelID: p.Channel,
			Title:     strings.TrimSpace(p.Title),
			Desc:      strings.TrimSpace(p.Desc),
			Category:  strings.TrimSpace(p.Category),
			StartMs:   startMs,
			StopMs:    stopMs,
		})
	}
	for ch := range out {
		sort.Slice(out[ch], func(i, j int) bool {
			return out[ch][i].StartMs < out[ch][j].StartMs
		})
	}
	return out
}

func parseXMLTVTime(raw string) (int64, bool) {
	s := strings.TrimSpace(raw)
	if len(s) < 14 {
		return 0, false
	}
	layouts := []string{
		"20060102150405 -0700",
		"20060102150405 -07:00",
		"20060102150405",
	}
	for _, layout := range layouts {
		if t, err := time.Parse(layout, s); err == nil {
			return t.UnixMilli(), true
		}
	}
	return 0, false
}
