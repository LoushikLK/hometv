package backend

import (
	"io/fs"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"time"
)

// IndexedFolder represents a discovered folder containing local photos or audio files.
type IndexedFolder struct {
	Name          string `json:"name"`
	Path          string `json:"path"`
	ItemCount     int    `json:"itemCount"`
	CoverPath     string `json:"coverPath,omitempty"`
	LatestModTime int64  `json:"latestModTime"`
}

// IndexedMediaItem represents a single indexed local photo or audio track.
type IndexedMediaItem struct {
	Name       string `json:"name"`
	Title      string `json:"title"`
	Path       string `json:"path"`
	FolderName string `json:"folderName"`
	FolderPath string `json:"folderPath"`
	Size       int64  `json:"size"`
	ModTime    int64  `json:"modTime"`
	Ext        string `json:"ext"`
	Category   string `json:"category"`
	CoverPath  string `json:"coverPath,omitempty"`
}

// LocalMediaIndex is returned when scanning local sources for Photos or Music.
type LocalMediaIndex struct {
	Kind       string             `json:"kind"` // "image" or "audio"
	Folders    []IndexedFolder    `json:"folders"`
	Items      []IndexedMediaItem `json:"items"`
	TotalCount int                `json:"totalCount"`
	ScannedAt  int64              `json:"scannedAt"`
}

var skippedIndexDirNames = map[string]bool{
	"node_modules": true,
	"library":      true,
	"applications": true,
	"__pycache__":  true,
	"venv":         true,
	"dist":         true,
	"build":        true,
	"target":       true,
	"cache":        true,
	"caches":       true,
	"snap":         true,
	"go":           true,
	"code":         true,
	"projects":     true,
}

func cleanDisplayTitle(filename string) string {
	stem := strings.TrimSuffix(filename, filepath.Ext(filename))
	stem = strings.ReplaceAll(stem, "_", " ")
	stem = strings.TrimSpace(stem)
	if stem == "" {
		return filename
	}
	return stem
}

// scanRootsForCategory selects fast, relevant user/custom/removable roots for Photos or Music indexing.
func (sm *SourceManager) scanRootsForCategory(category string) []string {
	home, _ := os.UserHomeDir()
	xdg := map[string]string{}
	if home != "" {
		xdg = readXDGUserDirs(home)
	}

	candidates := make([]string, 0, 12)
	addCandidate := func(p string) {
		p = strings.TrimSpace(p)
		if p == "" || !filepath.IsAbs(p) {
			return
		}
		candidates = append(candidates, filepath.Clean(p))
	}

	if category == CatImage {
		if v := xdg["XDG_PICTURES_DIR"]; v != "" {
			addCandidate(v)
		}
		if home != "" {
			addCandidate(filepath.Join(home, "Pictures"))
			addCandidate(filepath.Join(home, "Photos"))
			addCandidate(filepath.Join(home, "DCIM"))
			addCandidate(filepath.Join(home, "Desktop"))
			addCandidate(filepath.Join(home, "Downloads"))
			addCandidate(filepath.Join(home, "Documents"))
			// Include other top-level user folders in $HOME (skipping hidden/system/code dirs)
			if entries, err := os.ReadDir(home); err == nil {
				for _, e := range entries {
					if !e.IsDir() {
						continue
					}
					name := e.Name()
					if strings.HasPrefix(name, ".") || skippedIndexDirNames[strings.ToLower(name)] {
						continue
					}
					addCandidate(filepath.Join(home, name))
				}
			}
		}
		if v := xdg["XDG_DOWNLOAD_DIR"]; v != "" {
			addCandidate(v)
		}
	} else if category == CatAudio {
		if v := xdg["XDG_MUSIC_DIR"]; v != "" {
			addCandidate(v)
		}
		if home != "" {
			addCandidate(filepath.Join(home, "Music"))
			addCandidate(filepath.Join(home, "Downloads"))
			if entries, err := os.ReadDir(home); err == nil {
				for _, e := range entries {
					if !e.IsDir() {
						continue
					}
					name := e.Name()
					if strings.HasPrefix(name, ".") || skippedIndexDirNames[strings.ToLower(name)] {
						continue
					}
					addCandidate(filepath.Join(home, name))
				}
			}
		}
		if v := xdg["XDG_DOWNLOAD_DIR"]; v != "" {
			addCandidate(v)
		}
	}

	// Include user-configured custom folders and removable USB drives
	for _, s := range sm.ListSources() {
		if !s.Connected || s.Path == "" || !filepath.IsAbs(s.Path) {
			continue
		}
		if s.Kind == SourceKindCustom || s.Removable {
			addCandidate(s.Path)
		}
	}

	seen := map[string]bool{}
	roots := make([]string, 0, len(candidates))
	for _, p := range candidates {
		if seen[p] {
			continue
		}
		info, err := os.Stat(p)
		if err != nil || !info.IsDir() {
			continue
		}
		seen[p] = true
		roots = append(roots, p)
	}
	return roots
}

// IndexLocalMedia scans connected local user/custom/removable folders for images or audio files.
func (sm *SourceManager) IndexLocalMedia(category string) LocalMediaIndex {
	cat := strings.ToLower(strings.TrimSpace(category))
	if cat != CatAudio {
		cat = CatImage
	}

	roots := sm.scanRootsForCategory(cat)
	const maxItems = 10000
	const maxItemsPerFolder = 400
	const maxDepth = 8
	const maxReturnedItems = 2500

	items := make([]IndexedMediaItem, 0, 256)
	folderMap := map[string]*IndexedFolder{}
	folderItemCount := map[string]int{}
	folderCoverCache := map[string]string{}
	seenFiles := map[string]bool{}
	totalFound := 0

	for _, root := range roots {
		rootClean := filepath.Clean(root)
		_ = filepath.WalkDir(rootClean, func(p string, d fs.DirEntry, err error) error {
			if err != nil {
				return nil
			}
			if totalFound >= maxItems {
				return filepath.SkipAll
			}

			name := d.Name()
			if d.IsDir() {
				if p != rootClean {
					if strings.HasPrefix(name, ".") || skippedIndexDirNames[strings.ToLower(name)] {
						return filepath.SkipDir
					}
					rel, relErr := filepath.Rel(rootClean, p)
					if relErr == nil && strings.Count(rel, string(filepath.Separator)) >= maxDepth {
						return filepath.SkipDir
					}
				}
				return nil
			}

			if strings.HasPrefix(name, ".") {
				return nil
			}
			ext := strings.ToLower(filepath.Ext(name))
			if ClassifyExtension(ext) != cat {
				return nil
			}

			cleanPath := filepath.Clean(p)
			if seenFiles[cleanPath] {
				return nil
			}
			fi, infoErr := d.Info()
			if infoErr != nil || fi.IsDir() {
				return nil
			}
			seenFiles[cleanPath] = true

			dirPath := filepath.Dir(cleanPath)
			dirName := filepath.Base(dirPath)
			coverPath, cached := folderCoverCache[dirPath]
			if !cached {
				if cat == CatAudio {
					coverPath = findFolderCoverImage(dirPath, false)
				} else {
					coverPath = findFolderCoverImage(dirPath, true)
				}
				folderCoverCache[dirPath] = coverPath
			}

			itemCover := coverPath
			if cat == CatImage {
				itemCover = cleanPath
			}

			modMs := fi.ModTime().UnixMilli()
			totalFound++
			folderItemCount[dirPath]++

			if len(items) < maxReturnedItems && folderItemCount[dirPath] <= maxItemsPerFolder {
				items = append(items, IndexedMediaItem{
					Name:       name,
					Title:      cleanDisplayTitle(name),
					Path:       cleanPath,
					FolderName: dirName,
					FolderPath: dirPath,
					Size:       fi.Size(),
					ModTime:    modMs,
					Ext:        ext,
					Category:   cat,
					CoverPath:  itemCover,
				})
			}

			fld, ok := folderMap[dirPath]
			if !ok {
				fld = &IndexedFolder{
					Name:          dirName,
					Path:          dirPath,
					CoverPath:     coverPath,
					LatestModTime: modMs,
				}
				folderMap[dirPath] = fld
			}
			fld.ItemCount++
			if modMs > fld.LatestModTime {
				fld.LatestModTime = modMs
			}
			if fld.CoverPath == "" && cat == CatImage {
				fld.CoverPath = cleanPath
			}
			return nil
		})
	}

	sort.Slice(items, func(i, j int) bool {
		if items[i].ModTime != items[j].ModTime {
			return items[i].ModTime > items[j].ModTime
		}
		return strings.ToLower(items[i].Name) < strings.ToLower(items[j].Name)
	})

	folders := make([]IndexedFolder, 0, len(folderMap))
	for _, f := range folderMap {
		folders = append(folders, *f)
	}
	sort.Slice(folders, func(i, j int) bool {
		if folders[i].LatestModTime != folders[j].LatestModTime {
			return folders[i].LatestModTime > folders[j].LatestModTime
		}
		return strings.ToLower(folders[i].Name) < strings.ToLower(folders[j].Name)
	})

	return LocalMediaIndex{
		Kind:       cat,
		Folders:    folders,
		Items:      items,
		TotalCount: totalFound,
		ScannedAt:  time.Now().UnixMilli(),
	}
}
