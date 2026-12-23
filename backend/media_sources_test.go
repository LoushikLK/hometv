package backend

import (
	"io"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestFileManagerCRUDAndGuards(t *testing.T) {
	root := t.TempDir()
	outside := t.TempDir()
	outsideFile := filepath.Join(outside, "secret.txt")
	if err := os.WriteFile(outsideFile, []byte("secret"), 0o600); err != nil {
		t.Fatal(err)
	}

	fm := NewFileManager(func() []string { return []string{root} }, nil)

	// Block path outside allowed roots
	if _, err := fm.ValidatePath(outsideFile, false); err == nil {
		t.Fatal("expected error for path outside allowed root")
	}

	// Block protected system path writes
	if _, err := fm.ValidatePath("/etc/passwd", true); err == nil {
		t.Fatal("expected error for write to protected system path")
	}

	// CreateFolder
	sub, err := fm.CreateFolder(root, "Movies")
	if err != nil {
		t.Fatalf("CreateFolder failed: %v", err)
	}
	if _, err := os.Stat(sub); err != nil {
		t.Fatalf("created folder missing: %v", err)
	}

	// Write a sample video + sidecar subtitle
	vidPath := filepath.Join(sub, "Orbit.mp4")
	if err := os.WriteFile(vidPath, []byte("0123456789abcdef"), 0o644); err != nil {
		t.Fatal(err)
	}
	srtPath := filepath.Join(sub, "Orbit.en.srt")
	if err := os.WriteFile(srtPath, []byte("1\n00:00:00,000 --> 00:00:02,000\nHello\n"), 0o644); err != nil {
		t.Fatal(err)
	}

	// ListDirectory
	listing, err := fm.ListDirectory(sub, false, "name", "asc", "all")
	if err != nil {
		t.Fatalf("ListDirectory failed: %v", err)
	}
	if listing.TotalCount != 2 {
		t.Fatalf("expected 2 entries, got %d", listing.TotalCount)
	}

	// Filter by video
	vidListing, err := fm.ListDirectory(sub, false, "name", "asc", CatVideo)
	if err != nil || vidListing.TotalCount != 1 {
		t.Fatalf("expected 1 video entry, got %d (err=%v)", vidListing.TotalCount, err)
	}

	// Sidecar subtitle discovery
	subs := fm.FindSidecarSubtitles(vidPath)
	if len(subs) != 1 || !strings.Contains(subs[0].Label, "En") {
		t.Fatalf("expected 1 en subtitle, got %+v", subs)
	}

	// Copy with rename conflict policy
	copyRes := fm.CopyEntries([]string{vidPath}, sub, ConflictRename)
	if copyRes.Affected != 1 || len(copyRes.Errors) > 0 {
		t.Fatalf("CopyEntries failed: %+v", copyRes)
	}
	if !strings.Contains(copyRes.LastPath, "(1)") {
		t.Fatalf("expected renamed copy path, got %s", copyRes.LastPath)
	}

	// Rename
	renamed, err := fm.RenameEntry(copyRes.LastPath, "Orbit_Copy.mp4")
	if err != nil {
		t.Fatalf("RenameEntry failed: %v", err)
	}

	// Permanent Delete requires confirmation
	noConfirm := fm.DeleteEntries([]string{renamed}, true, false)
	if len(noConfirm.Errors) == 0 {
		t.Fatal("expected error when delete is unconfirmed")
	}

	delRes := fm.DeleteEntries([]string{renamed}, true, true)
	if delRes.Affected != 1 || len(delRes.Errors) > 0 {
		t.Fatalf("DeleteEntries failed: %+v", delRes)
	}
}

func TestMediaServerRangeAndAuth(t *testing.T) {
	root := t.TempDir()
	sample := filepath.Join(root, "clip.mp4")
	payload := "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ"
	if err := os.WriteFile(sample, []byte(payload), 0o644); err != nil {
		t.Fatal(err)
	}
	srt := filepath.Join(root, "clip.srt")
	if err := os.WriteFile(srt, []byte("1\r\n00:00:01,500 --> 00:00:03,250\r\nHi!\r\n"), 0o644); err != nil {
		t.Fatal(err)
	}

	fm := NewFileManager(func() []string { return []string{root} }, nil)
	ms, err := NewMediaServer(fm)
	if err != nil {
		t.Fatal(err)
	}

	// Reject bad token
	badReq := httptest.NewRequest(http.MethodGet, "/media?token=wrong&path="+url.QueryEscape(sample), nil)
	badRec := httptest.NewRecorder()
	ms.handleMedia(badRec, badReq)
	if badRec.Code != http.StatusForbidden {
		t.Fatalf("expected 403 for bad token, got %d", badRec.Code)
	}

	// Range request (bytes=0-9)
	q := url.Values{}
	q.Set("token", ms.Info().Token)
	q.Set("path", sample)
	rangeReq := httptest.NewRequest(http.MethodGet, "/media?"+q.Encode(), nil)
	rangeReq.Header.Set("Range", "bytes=0-9")
	rangeRec := httptest.NewRecorder()
	ms.handleMedia(rangeRec, rangeReq)
	body, _ := io.ReadAll(rangeRec.Result().Body)
	if rangeRec.Code != http.StatusPartialContent {
		t.Fatalf("expected 206 Partial Content, got %d", rangeRec.Code)
	}
	if string(body) != "0123456789" {
		t.Fatalf("unexpected range body: %q", string(body))
	}

	// SRT -> VTT conversion
	sq := url.Values{}
	sq.Set("token", ms.Info().Token)
	sq.Set("path", srt)
	subReq := httptest.NewRequest(http.MethodGet, "/subtitle?"+sq.Encode(), nil)
	subRec := httptest.NewRecorder()
	ms.handleSubtitle(subRec, subReq)
	vtt, _ := io.ReadAll(subRec.Result().Body)
	if !strings.HasPrefix(string(vtt), "WEBVTT") || !strings.Contains(string(vtt), "00:00:01.500 --> 00:00:03.250") {
		t.Fatalf("invalid converted VTT: %q", string(vtt))
	}
}

func TestParseLSBLKJSON(t *testing.T) {
	raw := []byte(`{
		"blockdevices": [
			{"name":"sda","mountpoint":null,"fstype":null,"size":500107862016,"rm":false,"ro":false,"type":"disk","children":[
				{"name":"sda1","label":"EFI","mountpoint":"/boot/efi","fstype":"vfat","size":536870912,"rm":false,"ro":false,"type":"part"},
				{"name":"sda2","label":"","mountpoint":"/","fstype":"ext4","size":499570991104,"rm":false,"ro":false,"type":"part"}
			]},
			{"name":"sdb","label":"MoviesUSB","mountpoint":"/media/tv/MoviesUSB","fstype":"exfat","size":2000398934016,"rm":true,"ro":false,"type":"disk"}
		]
	}`)

	sources, err := parseLSBLKJSON(raw)
	if err != nil {
		t.Fatalf("parseLSBLKJSON failed: %v", err)
	}
	if len(sources) != 1 {
		t.Fatalf("expected 1 source (excluding /boot/efi and core root /), got %d: %+v", len(sources), sources)
	}
	if sources[0].Name != "MoviesUSB" || sources[0].Kind != SourceKindUSB || !sources[0].Removable {
		t.Fatalf("unexpected usb source: %+v", sources[0])
	}
}

func TestThumbnailEndpointAndFolderCover(t *testing.T) {
	root := t.TempDir()
	albumDir := filepath.Join(root, "Vacation")
	if err := os.MkdirAll(albumDir, 0o755); err != nil {
		t.Fatal(err)
	}
	// Tiny valid SVG image
	svg := `<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16"><rect width="16" height="16" fill="#21c8a8"/></svg>`
	imgPath := filepath.Join(albumDir, "sunset.svg")
	if err := os.WriteFile(imgPath, []byte(svg), 0o644); err != nil {
		t.Fatal(err)
	}
	// Tiny PNG sidecar poster for video & cover for folder
	png1x1 := []byte{
		0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
		0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
		0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01,
		0x08, 0x02, 0x00, 0x00, 0x00, 0x90, 0x77, 0x53,
		0xde, 0x00, 0x00, 0x00, 0x0c, 0x49, 0x44, 0x41,
		0x54, 0x08, 0xd7, 0x63, 0xf8, 0xcf, 0xc0, 0x00,
		0x00, 0x00, 0x03, 0x00, 0x01, 0x00, 0x18, 0xdd,
		0x8d, 0xb4, 0x00, 0x00, 0x00, 0x00, 0x49, 0x45,
		0x4e, 0x44, 0xae, 0x42, 0x60, 0x82,
	}
	coverPath := filepath.Join(albumDir, "cover.png")
	if err := os.WriteFile(coverPath, png1x1, 0o644); err != nil {
		t.Fatal(err)
	}
	vidPath := filepath.Join(albumDir, "clip.mp4")
	if err := os.WriteFile(vidPath, []byte("not-real-mp4"), 0o644); err != nil {
		t.Fatal(err)
	}
	vidPoster := filepath.Join(albumDir, "clip.png")
	if err := os.WriteFile(vidPoster, png1x1, 0o644); err != nil {
		t.Fatal(err)
	}

	fm := NewFileManager(func() []string { return []string{root} }, nil)
	ms, err := NewMediaServer(fm)
	if err != nil {
		t.Fatal(err)
	}
	ms.thumbs = NewThumbCache(t.TempDir())

	// 1. Direct SVG thumbnail
	q := url.Values{"token": {ms.Info().Token}, "path": {imgPath}}
	req := httptest.NewRequest(http.MethodGet, "/thumb?"+q.Encode(), nil)
	rec := httptest.NewRecorder()
	ms.handleThumb(rec, req)
	if rec.Code != http.StatusOK || !strings.Contains(rec.Header().Get("Content-Type"), "image/svg") {
		t.Fatalf("expected 200 svg thumb, got %d (%s)", rec.Code, rec.Header().Get("Content-Type"))
	}

	// 2. Folder cover thumbnail
	fq := url.Values{"token": {ms.Info().Token}, "path": {albumDir}}
	freq := httptest.NewRequest(http.MethodGet, "/thumb?"+fq.Encode(), nil)
	frec := httptest.NewRecorder()
	ms.handleThumb(frec, freq)
	if frec.Code != http.StatusOK || frec.Header().Get("Content-Type") != "image/png" {
		t.Fatalf("expected 200 png folder cover thumb, got %d (%s)", frec.Code, frec.Header().Get("Content-Type"))
	}

	// 3. Video sidecar poster thumbnail
	vq := url.Values{"token": {ms.Info().Token}, "path": {vidPath}}
	vreq := httptest.NewRequest(http.MethodGet, "/thumb?"+vq.Encode(), nil)
	vrec := httptest.NewRecorder()
	ms.handleThumb(vrec, vreq)
	if vrec.Code != http.StatusOK || vrec.Header().Get("Content-Type") != "image/png" {
		t.Fatalf("expected 200 png video sidecar thumb, got %d (%s)", vrec.Code, vrec.Header().Get("Content-Type"))
	}

	// 4. Reject unauthorized request
	breq := httptest.NewRequest(http.MethodGet, "/thumb?token=bad&path="+url.QueryEscape(imgPath), nil)
	brec := httptest.NewRecorder()
	ms.handleThumb(brec, breq)
	if brec.Code != http.StatusForbidden {
		t.Fatalf("expected 403 for bad token, got %d", brec.Code)
	}
}

func TestIndexLocalMediaCustomSource(t *testing.T) {
	cfgDir := t.TempDir()
	cfg, err := NewConfigManager(filepath.Join(cfgDir, "settings.json"))
	if err != nil {
		t.Fatal(err)
	}
	sm := NewSourceManager(cfg)

	mediaRoot := t.TempDir()
	photosDir := filepath.Join(mediaRoot, "Trip2026")
	musicDir := filepath.Join(mediaRoot, "Soundtracks")
	if err := os.MkdirAll(photosDir, 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.MkdirAll(musicDir, 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(photosDir, "beach.jpg"), []byte("jpg"), 0o644); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(musicDir, "Ocean_Theme.mp3"), []byte("mp3"), 0o644); err != nil {
		t.Fatal(err)
	}
	if _, err := sm.AddCustomSource("Test Media", SourceKindCustom, mediaRoot, false); err != nil {
		t.Fatal(err)
	}

	imgIdx := sm.IndexLocalMedia(CatImage)
	foundPhoto := false
	for _, it := range imgIdx.Items {
		if it.Name == "beach.jpg" && it.FolderName == "Trip2026" {
			foundPhoto = true
			break
		}
	}
	if !foundPhoto {
		t.Fatalf("expected indexed beach.jpg in Trip2026, got %+v", imgIdx.Items)
	}

	audIdx := sm.IndexLocalMedia(CatAudio)
	foundAudio := false
	for _, it := range audIdx.Items {
		if it.Name == "Ocean_Theme.mp3" && it.Title == "Ocean Theme" && it.FolderName == "Soundtracks" {
			foundAudio = true
			break
		}
	}
	if !foundAudio {
		t.Fatalf("expected indexed Ocean_Theme.mp3 in Soundtracks, got %+v", audIdx.Items)
	}
}
