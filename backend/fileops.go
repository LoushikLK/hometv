package backend

import (
	"errors"
	"fmt"
	"io"
	"io/fs"
	"mime"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"sort"
	"strings"
	"time"
)

// FileCategory classifies entries for filtering, icons, and player routing.
const (
	CatFolder   = "folder"
	CatVideo    = "video"
	CatAudio    = "audio"
	CatImage    = "image"
	CatSubtitle = "subtitle"
	CatText     = "text"
	CatArchive  = "archive"
	CatOther    = "other"
)

// Conflict policy constants for Copy/Move operations.
const (
	ConflictRename    = "rename"
	ConflictOverwrite = "overwrite"
	ConflictSkip      = "skip"
)

// FileEntry describes one file or folder in a directory listing.
type FileEntry struct {
	Name     string `json:"name"`
	Path     string `json:"path"`
	IsDir    bool   `json:"isDir"`
	Size     int64  `json:"size"`
	ModTime  int64  `json:"modTime"` // Unix milliseconds
	Ext      string `json:"ext"`
	MimeType string `json:"mimeType"`
	Category string `json:"category"`
	IsHidden bool   `json:"isHidden"`
	ReadOnly bool   `json:"readOnly"`
}

// Breadcrumb represents one segment in the directory path bar.
type Breadcrumb struct {
	Name string `json:"name"`
	Path string `json:"path"`
}

// DirListing is returned when browsing a directory.
type DirListing struct {
	Path        string       `json:"path"`
	ParentPath  string       `json:"parentPath"`
	Breadcrumbs []Breadcrumb `json:"breadcrumbs"`
	Entries     []FileEntry  `json:"entries"`
	TotalCount  int          `json:"totalCount"`
	ReadOnly    bool         `json:"readOnly"`
}

// SubtitleTrack describes a discovered sidecar subtitle file for a video.
type SubtitleTrack struct {
	Label string `json:"label"`
	Lang  string `json:"lang"`
	Path  string `json:"path"`
	Ext   string `json:"ext"`
}

// EntryDetails holds extended metadata for the Properties modal.
type EntryDetails struct {
	Entry     FileEntry       `json:"entry"`
	ItemCount int             `json:"itemCount,omitempty"`
	Subtitles []SubtitleTrack `json:"subtitles,omitempty"`
	Perm      string          `json:"perm"`
}

// FileOpProgress is emitted via Wails events during long copy/move operations.
type FileOpProgress struct {
	Op      string `json:"op"`
	Current string `json:"current"`
	Done    int    `json:"done"`
	Total   int    `json:"total"`
	Percent int    `json:"percent"`
	Error   string `json:"error,omitempty"`
}

// FileOpResult summarizes the outcome of a copy/move/delete batch.
type FileOpResult struct {
	Affected int      `json:"affected"`
	Skipped  int      `json:"skipped"`
	Errors   []string `json:"errors,omitempty"`
	LastPath string   `json:"lastPath,omitempty"`
}

// FileManager executes validated, safe file operations inside allowed source roots.
type FileManager struct {
	allowedRootsFunc func() []string
	onProgress       func(FileOpProgress)
}

// NewFileManager creates a FileManager with a root allowlist provider.
func NewFileManager(rootsFn func() []string, onProgress func(FileOpProgress)) *FileManager {
	return &FileManager{
		allowedRootsFunc: rootsFn,
		onProgress:       onProgress,
	}
}

var protectedSystemRoots = []string{
	"/bin", "/boot", "/dev", "/etc", "/lib", "/lib64",
	"/proc", "/sbin", "/sys", "/usr", "/var/run", "/System", "/Library",
}

func isWithinRoot(target, root string) bool {
	target = filepath.Clean(target)
	root = filepath.Clean(root)
	if target == root {
		return true
	}
	if root == string(filepath.Separator) {
		return strings.HasPrefix(target, string(filepath.Separator))
	}
	return strings.HasPrefix(target, root+string(filepath.Separator))
}

func isProtectedSystemPath(p string) bool {
	clean := filepath.Clean(p)
	if clean == string(filepath.Separator) {
		return true
	}
	for _, r := range protectedSystemRoots {
		if isWithinRoot(clean, r) {
			return true
		}
	}
	return false
}

// ValidatePath resolves and checks that p lies within an allowed source root.
func (fm *FileManager) ValidatePath(rawPath string, forWrite bool) (string, error) {
	if strings.TrimSpace(rawPath) == "" {
		return "", errors.New("path cannot be empty")
	}
	abs, err := filepath.Abs(filepath.Clean(rawPath))
	if err != nil {
		return "", err
	}
	resolved := abs
	if r, err := filepath.EvalSymlinks(abs); err == nil {
		resolved = r
	} else {
		// For not-yet-existing paths (mkdir/copy target), check parent symlink
		parent := filepath.Dir(abs)
		if rp, err2 := filepath.EvalSymlinks(parent); err2 == nil {
			resolved = filepath.Join(rp, filepath.Base(abs))
		}
	}

	if forWrite && isProtectedSystemPath(resolved) {
		return "", fmt.Errorf("write operations are blocked in protected system directory %q", resolved)
	}

	if fm.allowedRootsFunc != nil {
		roots := fm.allowedRootsFunc()
		allowed := false
		for _, root := range roots {
			rClean := filepath.Clean(root)
			if rEval, err := filepath.EvalSymlinks(rClean); err == nil {
				rClean = rEval
			}
			if isWithinRoot(resolved, rClean) {
				allowed = true
				break
			}
		}
		if !allowed {
			return "", fmt.Errorf("path %q is outside registered media sources", rawPath)
		}
	}
	return resolved, nil
}

// ClassifyExtension maps a file extension to a HomeTV media category.
func ClassifyExtension(ext string) string {
	switch strings.ToLower(ext) {
	case ".mp4", ".mkv", ".webm", ".avi", ".mov", ".m4v", ".ts", ".m2ts", ".mpg", ".mpeg", ".wmv", ".flv", ".ogv":
		return CatVideo
	case ".mp3", ".flac", ".wav", ".ogg", ".opus", ".m4a", ".aac", ".wma", ".alac", ".aiff":
		return CatAudio
	case ".jpg", ".jpeg", ".png", ".webp", ".gif", ".bmp", ".svg", ".avif", ".heic":
		return CatImage
	case ".srt", ".vtt", ".ass", ".ssa", ".sub":
		return CatSubtitle
	case ".txt", ".nfo", ".md", ".json", ".log", ".csv", ".xml", ".ini", ".cfg", ".yaml", ".yml":
		return CatText
	case ".zip", ".tar", ".gz", ".bz2", ".xz", ".7z", ".rar", ".iso":
		return CatArchive
	default:
		return CatOther
	}
}

func guessMime(name, ext string) string {
	switch strings.ToLower(ext) {
	case ".mp4", ".m4v":
		return "video/mp4"
	case ".webm":
		return "video/webm"
	case ".mkv":
		return "video/x-matroska"
	case ".mov":
		return "video/quicktime"
	case ".avi":
		return "video/x-msvideo"
	case ".mp3":
		return "audio/mpeg"
	case ".flac":
		return "audio/flac"
	case ".wav":
		return "audio/wav"
	case ".m4a", ".aac":
		return "audio/mp4"
	case ".ogg", ".opus":
		return "audio/ogg"
	case ".jpg", ".jpeg":
		return "image/jpeg"
	case ".png":
		return "image/png"
	case ".webp":
		return "image/webp"
	case ".gif":
		return "image/gif"
	case ".svg":
		return "image/svg+xml"
	case ".vtt":
		return "text/vtt; charset=utf-8"
	case ".srt":
		return "application/x-subrip; charset=utf-8"
	}
	if m := mime.TypeByExtension(ext); m != "" {
		return m
	}
	return "application/octet-stream"
}

func buildBreadcrumbs(dir string) []Breadcrumb {
	clean := filepath.Clean(dir)
	var crumbs []Breadcrumb
	cur := clean
	for {
		name := filepath.Base(cur)
		if cur == string(filepath.Separator) || name == string(filepath.Separator) || name == "." {
			crumbs = append(crumbs, Breadcrumb{Name: "/", Path: string(filepath.Separator)})
			break
		}
		crumbs = append(crumbs, Breadcrumb{Name: name, Path: cur})
		parent := filepath.Dir(cur)
		if parent == cur {
			break
		}
		cur = parent
	}
	// Reverse so root is first
	for i, j := 0, len(crumbs)-1; i < j; i, j = i+1, j-1 {
		crumbs[i], crumbs[j] = crumbs[j], crumbs[i]
	}
	return crumbs
}

// ListDirectory lists a directory with sorting, hidden filtering, and category filtering.
func (fm *FileManager) ListDirectory(rawPath string, showHidden bool, sortBy, sortDir, category string) (DirListing, error) {
	dir, err := fm.ValidatePath(rawPath, false)
	if err != nil {
		return DirListing{}, err
	}
	info, err := os.Stat(dir)
	if err != nil {
		return DirListing{}, err
	}
	if !info.IsDir() {
		return DirListing{}, errors.New("path is not a directory")
	}

	dirEntries, err := os.ReadDir(dir)
	if err != nil {
		return DirListing{}, err
	}

	entries := make([]FileEntry, 0, len(dirEntries))
	for _, de := range dirEntries {
		name := de.Name()
		isHidden := strings.HasPrefix(name, ".")
		if isHidden && !showHidden {
			continue
		}
		fullPath := filepath.Join(dir, name)
		fi, err := de.Info()
		if err != nil {
			continue
		}
		isDir := fi.IsDir()
		// Follow symlink to check if target is directory
		if fi.Mode()&os.ModeSymlink != 0 {
			if targetInfo, err := os.Stat(fullPath); err == nil {
				isDir = targetInfo.IsDir()
				fi = targetInfo
			}
		}
		ext := ""
		cat := CatFolder
		mt := "inode/directory"
		size := fi.Size()
		if !isDir {
			ext = strings.ToLower(filepath.Ext(name))
			cat = ClassifyExtension(ext)
			mt = guessMime(name, ext)
		} else {
			size = 0
		}

		if category != "" && category != "all" && !isDir && cat != category {
			continue
		}
		if category == CatFolder && !isDir {
			continue
		}

		entries = append(entries, FileEntry{
			Name:     name,
			Path:     fullPath,
			IsDir:    isDir,
			Size:     size,
			ModTime:  fi.ModTime().UnixMilli(),
			Ext:      ext,
			MimeType: mt,
			Category: cat,
			IsHidden: isHidden,
			ReadOnly: fi.Mode().Perm()&0o200 == 0 || isProtectedSystemPath(fullPath),
		})
	}

	desc := strings.ToLower(sortDir) == "desc"
	sort.Slice(entries, func(i, j int) bool {
		// Folders always stay grouped before files for TV ergonomics
		if entries[i].IsDir != entries[j].IsDir {
			return entries[i].IsDir
		}
		var less bool
		switch strings.ToLower(sortBy) {
		case "date":
			less = entries[i].ModTime < entries[j].ModTime
		case "size":
			less = entries[i].Size < entries[j].Size
		case "type":
			if entries[i].Category != entries[j].Category {
				less = entries[i].Category < entries[j].Category
			} else {
				less = strings.ToLower(entries[i].Name) < strings.ToLower(entries[j].Name)
			}
		default:
			less = strings.ToLower(entries[i].Name) < strings.ToLower(entries[j].Name)
		}
		if desc {
			return !less
		}
		return less
	})

	parent := filepath.Dir(dir)
	if parent == dir {
		parent = ""
	}
	return DirListing{
		Path:        dir,
		ParentPath:  parent,
		Breadcrumbs: buildBreadcrumbs(dir),
		Entries:     entries,
		TotalCount:  len(entries),
		ReadOnly:    isProtectedSystemPath(dir),
	}, nil
}

// CreateFolder creates a new subdirectory inside parentPath.
func (fm *FileManager) CreateFolder(parentPath, name string) (string, error) {
	parent, err := fm.ValidatePath(parentPath, true)
	if err != nil {
		return "", err
	}
	name = strings.TrimSpace(name)
	if name == "" || name == "." || name == ".." || strings.ContainsAny(name, `/\`) {
		return "", errors.New("invalid folder name")
	}
	target := filepath.Join(parent, name)
	if _, err := os.Stat(target); err == nil {
		return "", fmt.Errorf("%q already exists", name)
	}
	if err := os.Mkdir(target, 0o755); err != nil {
		return "", err
	}
	return target, nil
}

// RenameEntry renames a file or directory within its parent folder.
func (fm *FileManager) RenameEntry(rawPath, newName string) (string, error) {
	src, err := fm.ValidatePath(rawPath, true)
	if err != nil {
		return "", err
	}
	newName = strings.TrimSpace(newName)
	if newName == "" || newName == "." || newName == ".." || strings.ContainsAny(newName, `/\`) {
		return "", errors.New("invalid name")
	}
	dst := filepath.Join(filepath.Dir(src), newName)
	if src == dst {
		return dst, nil
	}
	if _, err := os.Stat(dst); err == nil {
		return "", fmt.Errorf("%q already exists", newName)
	}
	if err := os.Rename(src, dst); err != nil {
		return "", err
	}
	return dst, nil
}

// FindSidecarSubtitles discovers .vtt/.srt/.ass subtitle files matching a video filename.
func (fm *FileManager) FindSidecarSubtitles(rawVideoPath string) []SubtitleTrack {
	videoPath, err := fm.ValidatePath(rawVideoPath, false)
	if err != nil {
		return nil
	}
	dir := filepath.Dir(videoPath)
	base := strings.TrimSuffix(filepath.Base(videoPath), filepath.Ext(videoPath))
	baseLower := strings.ToLower(base)

	items, err := os.ReadDir(dir)
	if err != nil {
		return nil
	}
	var subs []SubtitleTrack
	for _, it := range items {
		if it.IsDir() {
			continue
		}
		name := it.Name()
		ext := strings.ToLower(filepath.Ext(name))
		if ext != ".vtt" && ext != ".srt" {
			continue
		}
		stem := strings.ToLower(strings.TrimSuffix(name, ext))
		if stem == baseLower || strings.HasPrefix(stem, baseLower+".") || strings.HasPrefix(stem, baseLower+"_") || strings.HasPrefix(stem, baseLower+"-") {
			lang := strings.TrimPrefix(stem, baseLower)
			lang = strings.TrimLeft(lang, "._- ")
			label := "Subtitle"
			if lang != "" {
				label = strings.ToUpper(lang[:1]) + lang[1:]
			} else {
				label = "Default"
			}
			subs = append(subs, SubtitleTrack{
				Label: fmt.Sprintf("%s (%s)", label, strings.TrimPrefix(ext, ".")),
				Lang:  lang,
				Path:  filepath.Join(dir, name),
				Ext:   ext,
			})
		}
	}
	return subs
}

// GetEntryDetails returns extended metadata for an entry.
func (fm *FileManager) GetEntryDetails(rawPath string) (EntryDetails, error) {
	p, err := fm.ValidatePath(rawPath, false)
	if err != nil {
		return EntryDetails{}, err
	}
	fi, err := os.Stat(p)
	if err != nil {
		return EntryDetails{}, err
	}
	ext := ""
	cat := CatFolder
	mt := "inode/directory"
	size := fi.Size()
	if !fi.IsDir() {
		ext = strings.ToLower(filepath.Ext(p))
		cat = ClassifyExtension(ext)
		mt = guessMime(fi.Name(), ext)
	}
	entry := FileEntry{
		Name:     fi.Name(),
		Path:     p,
		IsDir:    fi.IsDir(),
		Size:     size,
		ModTime:  fi.ModTime().UnixMilli(),
		Ext:      ext,
		MimeType: mt,
		Category: cat,
		IsHidden: strings.HasPrefix(fi.Name(), "."),
		ReadOnly: fi.Mode().Perm()&0o200 == 0 || isProtectedSystemPath(p),
	}
	details := EntryDetails{
		Entry: entry,
		Perm:  fi.Mode().Perm().String(),
	}
	if fi.IsDir() {
		if list, err := os.ReadDir(p); err == nil {
			details.ItemCount = len(list)
		}
	} else if cat == CatVideo {
		details.Subtitles = fm.FindSidecarSubtitles(p)
	}
	return details, nil
}

// ReadTextPreview reads a bounded slice of a text/nfo/md/srt file for remote-friendly preview.
func (fm *FileManager) ReadTextPreview(rawPath string, maxBytes int64) (string, error) {
	p, err := fm.ValidatePath(rawPath, false)
	if err != nil {
		return "", err
	}
	if maxBytes <= 0 || maxBytes > 512*1024 {
		maxBytes = 256 * 1024
	}
	f, err := os.Open(p)
	if err != nil {
		return "", err
	}
	defer f.Close()
	data, err := io.ReadAll(io.LimitReader(f, maxBytes))
	if err != nil {
		return "", err
	}
	return string(data), nil
}

func uniqueDestPath(dstDir, name string) string {
	candidate := filepath.Join(dstDir, name)
	if _, err := os.Stat(candidate); os.IsNotExist(err) {
		return candidate
	}
	ext := filepath.Ext(name)
	stem := strings.TrimSuffix(name, ext)
	for i := 1; i < 1000; i++ {
		tryPath := filepath.Join(dstDir, fmt.Sprintf("%s (%d)%s", stem, i, ext))
		if _, err := os.Stat(tryPath); os.IsNotExist(err) {
			return tryPath
		}
	}
	return filepath.Join(dstDir, fmt.Sprintf("%s_%d%s", stem, time.Now().Unix(), ext))
}

func (fm *FileManager) emitProgress(op, current string, done, total int, errMsg string) {
	if fm.onProgress == nil {
		return
	}
	pct := 100
	if total > 0 {
		pct = (done * 100) / total
	}
	fm.onProgress(FileOpProgress{
		Op:      op,
		Current: current,
		Done:    done,
		Total:   total,
		Percent: pct,
		Error:   errMsg,
	})
}

// CopyEntries copies files or folders into dstDir using the requested conflict policy.
func (fm *FileManager) CopyEntries(srcPaths []string, dstDir, conflictPolicy string) FileOpResult {
	res := FileOpResult{}
	dst, err := fm.ValidatePath(dstDir, true)
	if err != nil {
		res.Errors = append(res.Errors, err.Error())
		return res
	}
	if conflictPolicy == "" {
		conflictPolicy = ConflictRename
	}

	total := len(srcPaths)
	for i, sp := range srcPaths {
		src, err := fm.ValidatePath(sp, false)
		if err != nil {
			res.Errors = append(res.Errors, err.Error())
			continue
		}
		name := filepath.Base(src)
		fm.emitProgress("copy", name, i, total, "")

		target := filepath.Join(dst, name)
		if isWithinRoot(dst, src) && src != dst {
			res.Errors = append(res.Errors, fmt.Sprintf("cannot copy folder %q into itself", name))
			continue
		}
		if _, err := os.Stat(target); err == nil {
			switch conflictPolicy {
			case ConflictSkip:
				res.Skipped++
				continue
			case ConflictRename:
				target = uniqueDestPath(dst, name)
			case ConflictOverwrite:
				if err := os.RemoveAll(target); err != nil {
					res.Errors = append(res.Errors, err.Error())
					continue
				}
			}
		}

		if err := copyRecursive(src, target); err != nil {
			res.Errors = append(res.Errors, fmt.Sprintf("%s: %v", name, err))
			continue
		}
		res.Affected++
		res.LastPath = target
	}
	fm.emitProgress("copy", "", total, total, "")
	return res
}

func copyRecursive(src, dst string) error {
	info, err := os.Stat(src)
	if err != nil {
		return err
	}
	if info.IsDir() {
		if err := os.MkdirAll(dst, info.Mode().Perm()); err != nil {
			return err
		}
		return filepath.WalkDir(src, func(p string, d fs.DirEntry, walkErr error) error {
			if walkErr != nil {
				return walkErr
			}
			rel, err := filepath.Rel(src, p)
			if err != nil || rel == "." {
				return nil
			}
			target := filepath.Join(dst, rel)
			if d.IsDir() {
				di, err := d.Info()
				mode := os.FileMode(0o755)
				if err == nil {
					mode = di.Mode().Perm()
				}
				return os.MkdirAll(target, mode)
			}
			return copyFile(p, target)
		})
	}
	return copyFile(src, dst)
}

func copyFile(src, dst string) error {
	in, err := os.Open(src)
	if err != nil {
		return err
	}
	defer in.Close()

	info, err := in.Stat()
	if err != nil {
		return err
	}
	out, err := os.OpenFile(dst, os.O_CREATE|os.O_WRONLY|os.O_TRUNC, info.Mode().Perm())
	if err != nil {
		return err
	}
	if _, err := io.Copy(out, in); err != nil {
		out.Close()
		return err
	}
	return out.Close()
}

// MoveEntries moves files or folders into dstDir (falls back to copy+remove across filesystems).
func (fm *FileManager) MoveEntries(srcPaths []string, dstDir, conflictPolicy string) FileOpResult {
	res := FileOpResult{}
	dst, err := fm.ValidatePath(dstDir, true)
	if err != nil {
		res.Errors = append(res.Errors, err.Error())
		return res
	}
	if conflictPolicy == "" {
		conflictPolicy = ConflictRename
	}

	total := len(srcPaths)
	for i, sp := range srcPaths {
		src, err := fm.ValidatePath(sp, true)
		if err != nil {
			res.Errors = append(res.Errors, err.Error())
			continue
		}
		name := filepath.Base(src)
		fm.emitProgress("move", name, i, total, "")

		target := filepath.Join(dst, name)
		if src == target {
			res.Skipped++
			continue
		}
		if isWithinRoot(dst, src) {
			res.Errors = append(res.Errors, fmt.Sprintf("cannot move folder %q into itself", name))
			continue
		}
		if _, err := os.Stat(target); err == nil {
			switch conflictPolicy {
			case ConflictSkip:
				res.Skipped++
				continue
			case ConflictRename:
				target = uniqueDestPath(dst, name)
			case ConflictOverwrite:
				if err := os.RemoveAll(target); err != nil {
					res.Errors = append(res.Errors, err.Error())
					continue
				}
			}
		}

		if err := os.Rename(src, target); err != nil {
			// Cross-device move fallback
			if copyErr := copyRecursive(src, target); copyErr != nil {
				res.Errors = append(res.Errors, fmt.Sprintf("%s: %v", name, copyErr))
				continue
			}
			if remErr := os.RemoveAll(src); remErr != nil {
				res.Errors = append(res.Errors, fmt.Sprintf("%s cleanup: %v", name, remErr))
			}
		}
		res.Affected++
		res.LastPath = target
	}
	fm.emitProgress("move", "", total, total, "")
	return res
}

// DeleteEntries moves items to OS Trash by default, or permanently deletes when permanent is true.
func (fm *FileManager) DeleteEntries(paths []string, permanent, confirmed bool) FileOpResult {
	res := FileOpResult{}
	if !confirmed {
		res.Errors = append(res.Errors, "delete requires explicit user confirmation")
		return res
	}

	total := len(paths)
	for i, raw := range paths {
		p, err := fm.ValidatePath(raw, true)
		if err != nil {
			res.Errors = append(res.Errors, err.Error())
			continue
		}
		fm.emitProgress("delete", filepath.Base(p), i, total, "")
		if permanent {
			err = os.RemoveAll(p)
		} else {
			err = moveToTrash(p)
		}
		if err != nil {
			res.Errors = append(res.Errors, fmt.Sprintf("%s: %v", filepath.Base(p), err))
			continue
		}
		res.Affected++
	}
	fm.emitProgress("delete", "", total, total, "")
	return res
}

func moveToTrash(p string) error {
	if runtime.GOOS == "linux" {
		if gio, err := exec.LookPath("gio"); err == nil {
			if err := exec.Command(gio, "trash", p).Run(); err == nil {
				return nil
			}
		}
		// XDG Trash fallback
		home, err := os.UserHomeDir()
		if err == nil {
			trashFiles := filepath.Join(home, ".local", "share", "Trash", "files")
			if err := os.MkdirAll(trashFiles, 0o700); err == nil {
				dst := uniqueDestPath(trashFiles, filepath.Base(p))
				if err := os.Rename(p, dst); err == nil {
					return nil
				}
			}
		}
	} else if runtime.GOOS == "darwin" {
		home, err := os.UserHomeDir()
		if err == nil {
			trashDir := filepath.Join(home, ".Trash")
			if err := os.MkdirAll(trashDir, 0o700); err == nil {
				dst := uniqueDestPath(trashDir, filepath.Base(p))
				if err := os.Rename(p, dst); err == nil {
					return nil
				}
			}
		}
	}
	return errors.New("OS Trash unavailable; use permanent delete to remove this item")
}
