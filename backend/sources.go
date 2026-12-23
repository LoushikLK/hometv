package backend

import (
	"bufio"
	"context"
	"crypto/sha1"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"sort"
	"strings"
	"syscall"
	"time"
)

// SourceKind categorizes a media source in HomeTV OS.
const (
	SourceKindPartition  = "partition"
	SourceKindUSB        = "usb"
	SourceKindUserFolder = "user_folder"
	SourceKindCustom     = "custom"
	SourceKindSMB        = "smb"
	SourceKindNFS        = "nfs"
	SourceKindNAS        = "nas"
	SourceKindJellyfin   = "jellyfin"
	SourceKindPlex       = "plex"
)

// MediaSource represents any browsable or configured storage/media source.
type MediaSource struct {
	ID         string `json:"id"`
	Name       string `json:"name"`
	Kind       string `json:"kind"`
	Path       string `json:"path"`
	MountPoint string `json:"mountPoint,omitempty"`
	Filesystem string `json:"filesystem,omitempty"`
	Device     string `json:"device,omitempty"`
	TotalBytes uint64 `json:"totalBytes"`
	UsedBytes  uint64 `json:"usedBytes"`
	FreeBytes  uint64 `json:"freeBytes"`
	Removable  bool   `json:"removable"`
	ReadOnly   bool   `json:"readOnly"`
	Connected  bool   `json:"connected"`
	Pinned     bool   `json:"pinned"`
	ItemCount  int    `json:"itemCount,omitempty"`
	Group      string `json:"group"` // "user", "storage", "network"
}

// SourceManager discovers partitions, user folders, and manages saved custom/network sources.
type SourceManager struct {
	config *ConfigManager
}

// NewSourceManager creates a SourceManager backed by ConfigManager for saved sources.
func NewSourceManager(cfg *ConfigManager) *SourceManager {
	return &SourceManager{config: cfg}
}

func makeSourceID(prefix, target string) string {
	sum := sha1.Sum([]byte(prefix + ":" + target))
	return prefix + "-" + hex.EncodeToString(sum[:6])
}

// ListSources returns all available user folders, mounted partitions/USB drives, and saved custom/network sources.
func (sm *SourceManager) ListSources() []MediaSource {
	sources := make([]MediaSource, 0, 16)
	seenPaths := map[string]bool{}

	// 1. User Folders
	for _, s := range detectUserFolders() {
		sources = append(sources, s)
		seenPaths[filepath.Clean(s.Path)] = true
	}

	// 2. Partitions & Removable USB drives
	for _, s := range detectStorageSources() {
		sources = append(sources, s)
		if s.Path != "" {
			seenPaths[filepath.Clean(s.Path)] = true
		}
	}

	// 3. Saved custom folders & network/media server profiles
	if sm.config != nil {
		if settings, err := sm.config.Load(); err == nil {
			for _, cs := range settings.CustomSources {
				group := "network"
				if cs.Kind == SourceKindCustom || cs.Kind == SourceKindUserFolder {
					group = "user"
				}
				connected := false
				var total, used, free uint64
				isLocalPath := strings.HasPrefix(cs.Path, "/") || filepath.IsAbs(cs.Path)
				if isLocalPath {
					if info, err := os.Stat(cs.Path); err == nil && info.IsDir() {
						connected = true
						total, used, free = readFSUsage(cs.Path)
					}
				} else if strings.HasPrefix(cs.Path, "http://") || strings.HasPrefix(cs.Path, "https://") {
					connected = true // Profile registered; connectivity checked lazily
				}
				sources = append(sources, MediaSource{
					ID:         cs.ID,
					Name:       cs.Name,
					Kind:       cs.Kind,
					Path:       cs.Path,
					MountPoint: cs.Path,
					TotalBytes: total,
					UsedBytes:  used,
					FreeBytes:  free,
					ReadOnly:   cs.ReadOnly,
					Connected:  connected,
					Pinned:     cs.Pinned,
					Group:      group,
				})
			}
		}
	}

	return sources
}

// AllowedRoots returns all absolute local filesystem paths registered as browsable sources.
func (sm *SourceManager) AllowedRoots() []string {
	sources := sm.ListSources()
	roots := make([]string, 0, len(sources))
	seen := map[string]bool{}
	for _, s := range sources {
		if s.Path == "" || !filepath.IsAbs(s.Path) {
			continue
		}
		clean := filepath.Clean(s.Path)
		if !seen[clean] {
			seen[clean] = true
			roots = append(roots, clean)
		}
	}
	return roots
}

// AddCustomSource saves a custom local folder or network/server source definition.
func (sm *SourceManager) AddCustomSource(name, kind, rawPath string, readOnly bool) (MediaSource, error) {
	if sm.config == nil {
		return MediaSource{}, errors.New("config manager unavailable")
	}
	name = strings.TrimSpace(name)
	kind = strings.TrimSpace(strings.ToLower(kind))
	rawPath = strings.TrimSpace(rawPath)
	if name == "" {
		return MediaSource{}, errors.New("source name cannot be empty")
	}
	if rawPath == "" {
		return MediaSource{}, errors.New("source path or URL cannot be empty")
	}

	switch kind {
	case SourceKindCustom, SourceKindSMB, SourceKindNFS, SourceKindNAS, SourceKindJellyfin, SourceKindPlex:
	default:
		return MediaSource{}, fmt.Errorf("unsupported source kind: %s", kind)
	}

	if kind == SourceKindCustom {
		cleaned := filepath.Clean(rawPath)
		info, err := os.Stat(cleaned)
		if err != nil {
			return MediaSource{}, fmt.Errorf("folder not accessible: %w", err)
		}
		if !info.IsDir() {
			return MediaSource{}, errors.New("custom source path must be a directory")
		}
		rawPath = cleaned
	}

	settings, err := sm.config.Load()
	if err != nil {
		return MediaSource{}, err
	}

	id := makeSourceID(kind, rawPath)
	saved := SavedSource{
		ID:       id,
		Name:     name,
		Kind:     kind,
		Path:     rawPath,
		Pinned:   true,
		ReadOnly: readOnly,
	}

	replaced := false
	for i := range settings.CustomSources {
		if settings.CustomSources[i].ID == id {
			settings.CustomSources[i] = saved
			replaced = true
			break
		}
	}
	if !replaced {
		settings.CustomSources = append(settings.CustomSources, saved)
	}

	if _, err := sm.config.Save(settings); err != nil {
		return MediaSource{}, err
	}

	group := "network"
	if kind == SourceKindCustom {
		group = "user"
	}
	var total, used, free uint64
	connected := false
	if filepath.IsAbs(rawPath) {
		if info, err := os.Stat(rawPath); err == nil && info.IsDir() {
			connected = true
			total, used, free = readFSUsage(rawPath)
		}
	}
	return MediaSource{
		ID:         id,
		Name:       name,
		Kind:       kind,
		Path:       rawPath,
		MountPoint: rawPath,
		TotalBytes: total,
		UsedBytes:  used,
		FreeBytes:  free,
		ReadOnly:   readOnly,
		Connected:  connected,
		Pinned:     true,
		Group:      group,
	}, nil
}

// RemoveCustomSource deletes a saved custom/network source definition (never deletes files on disk).
func (sm *SourceManager) RemoveCustomSource(id string) error {
	if sm.config == nil {
		return errors.New("config manager unavailable")
	}
	settings, err := sm.config.Load()
	if err != nil {
		return err
	}
	next := make([]SavedSource, 0, len(settings.CustomSources))
	found := false
	for _, cs := range settings.CustomSources {
		if cs.ID == id {
			found = true
			continue
		}
		next = append(next, cs)
	}
	if !found {
		return errors.New("custom source not found")
	}
	settings.CustomSources = next
	_, err = sm.config.Save(settings)
	return err
}

// UnmountSource safely unmounts a removable drive when explicitly confirmed.
func (sm *SourceManager) UnmountSource(sourceID string, confirmed bool) error {
	if !confirmed {
		return errors.New("unmount requires explicit user confirmation")
	}
	var target *MediaSource
	for _, s := range sm.ListSources() {
		if s.ID == sourceID {
			cp := s
			target = &cp
			break
		}
	}
	if target == nil {
		return errors.New("source not found")
	}
	if !target.Removable {
		return errors.New("only removable drives can be ejected from HomeTV")
	}

	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()

	if runtime.GOOS == "linux" {
		if target.Device != "" {
			if udisks, err := exec.LookPath("udisksctl"); err == nil {
				out, err := exec.CommandContext(ctx, udisks, "unmount", "-b", target.Device).CombinedOutput()
				if err != nil {
					return fmt.Errorf("failed to eject drive: %s", strings.TrimSpace(string(out)))
				}
				return nil
			}
		}
		if umount, err := exec.LookPath("umount"); err == nil && target.MountPoint != "" {
			out, err := exec.CommandContext(ctx, umount, target.MountPoint).CombinedOutput()
			if err != nil {
				return fmt.Errorf("failed to unmount %s: %s", target.MountPoint, strings.TrimSpace(string(out)))
			}
			return nil
		}
		return errors.New("no unmount utility (udisksctl/umount) available")
	}

	if runtime.GOOS == "darwin" {
		if diskutil, err := exec.LookPath("diskutil"); err == nil && target.MountPoint != "" {
			out, err := exec.CommandContext(ctx, diskutil, "unmount", target.MountPoint).CombinedOutput()
			if err != nil {
				return fmt.Errorf("failed to unmount %s: %s", target.MountPoint, strings.TrimSpace(string(out)))
			}
			return nil
		}
	}

	return errors.New("unmount not supported on this platform")
}

func detectUserFolders() []MediaSource {
	home, err := os.UserHomeDir()
	if err != nil || home == "" {
		return nil
	}

	// Candidate folders in remote-friendly order
	type candidate struct {
		name string
		rel  string
		xdg  string
	}
	candidates := []candidate{
		{name: "Home", rel: ""},
		{name: "Videos", rel: "Videos", xdg: "XDG_VIDEOS_DIR"},
		{name: "Movies", rel: "Movies"},
		{name: "Music", rel: "Music", xdg: "XDG_MUSIC_DIR"},
		{name: "Pictures", rel: "Pictures", xdg: "XDG_PICTURES_DIR"},
		{name: "Downloads", rel: "Downloads", xdg: "XDG_DOWNLOAD_DIR"},
		{name: "Documents", rel: "Documents", xdg: "XDG_DOCUMENTS_DIR"},
		{name: "Desktop", rel: "Desktop", xdg: "XDG_DESKTOP_DIR"},
	}

	xdgMap := readXDGUserDirs(home)
	seen := map[string]bool{}
	out := make([]MediaSource, 0, len(candidates))

	for _, c := range candidates {
		var p string
		if c.xdg != "" && xdgMap[c.xdg] != "" {
			p = xdgMap[c.xdg]
		} else if c.rel == "" {
			p = home
		} else {
			p = filepath.Join(home, c.rel)
		}
		p = filepath.Clean(p)
		if seen[p] {
			continue
		}
		info, err := os.Stat(p)
		if err != nil || !info.IsDir() {
			continue
		}
		seen[p] = true
		total, used, free := readFSUsage(p)
		out = append(out, MediaSource{
			ID:         makeSourceID("user", p),
			Name:       c.name,
			Kind:       SourceKindUserFolder,
			Path:       p,
			MountPoint: p,
			TotalBytes: total,
			UsedBytes:  used,
			FreeBytes:  free,
			Connected:  true,
			Pinned:     c.rel == "" || c.rel == "Videos" || c.rel == "Movies" || c.rel == "Music" || c.rel == "Pictures",
			Group:      "user",
		})
	}
	return out
}

func readXDGUserDirs(home string) map[string]string {
	result := map[string]string{}
	cfgPath := filepath.Join(home, ".config", "user-dirs.dirs")
	f, err := os.Open(cfgPath)
	if err != nil {
		return result
	}
	defer f.Close()

	scanner := bufio.NewScanner(f)
	for scanner.Scan() {
		line := strings.TrimSpace(scanner.Text())
		if line == "" || strings.HasPrefix(line, "#") {
			continue
		}
		parts := strings.SplitN(line, "=", 2)
		if len(parts) != 2 {
			continue
		}
		key := strings.TrimSpace(parts[0])
		val := strings.Trim(strings.TrimSpace(parts[1]), "\"")
		val = strings.ReplaceAll(val, "$HOME", home)
		if filepath.IsAbs(val) {
			result[key] = val
		}
	}
	return result
}

func detectStorageSources() []MediaSource {
	switch runtime.GOOS {
	case "linux":
		return detectLinuxStorage()
	case "darwin":
		return detectDarwinStorage()
	default:
		return nil
	}
}

type lsblkOutput struct {
	BlockDevices []lsblkDevice `json:"blockdevices"`
}

type lsblkDevice struct {
	Name       string        `json:"name"`
	Label      string        `json:"label"`
	MountPoint string        `json:"mountpoint"`
	FSType     string        `json:"fstype"`
	Size       uint64        `json:"size"`
	RM         bool          `json:"rm"`
	RO         bool          `json:"ro"`
	Type       string        `json:"type"`
	Children   []lsblkDevice `json:"children"`
}

func parseLSBLKJSON(raw []byte) ([]MediaSource, error) {
	var parsed lsblkOutput
	if err := json.Unmarshal(raw, &parsed); err != nil {
		return nil, err
	}

	var out []MediaSource
	var walk func(devs []lsblkDevice, parentRM bool)
	walk = func(devs []lsblkDevice, parentRM bool) {
		for _, d := range devs {
			rm := d.RM || parentRM
			mp := strings.TrimSpace(d.MountPoint)
			if mp != "" && !isIgnoredMount(mp, d.FSType) {
				name := strings.TrimSpace(d.Label)
				if name == "" {
					if mp == "/" {
						name = "System Drive"
					} else {
						name = filepath.Base(mp)
					}
				}
				kind := SourceKindPartition
				if rm || strings.HasPrefix(mp, "/media/") || strings.HasPrefix(mp, "/run/media/") {
					kind = SourceKindUSB
				}
				devPath := d.Name
				if !strings.HasPrefix(devPath, "/dev/") && devPath != "" {
					devPath = "/dev/" + devPath
				}
				out = append(out, MediaSource{
					ID:         makeSourceID(kind, mp),
					Name:       name,
					Kind:       kind,
					Path:       mp,
					MountPoint: mp,
					Filesystem: d.FSType,
					Device:     devPath,
					TotalBytes: d.Size,
					Removable:  rm,
					ReadOnly:   d.RO,
					Connected:  true,
					Group:      "storage",
				})
			}
			if len(d.Children) > 0 {
				walk(d.Children, rm)
			}
		}
	}
	walk(parsed.BlockDevices, false)
	return out, nil
}

func isIgnoredMount(mp, fsType string) bool {
	mp = filepath.Clean(mp)
	if mp == "[SWAP]" || mp == "/" || mp == "/home" || mp == "/var" || mp == "/usr" || mp == "/opt" || mp == "/srv" || mp == "/tmp" || mp == "/etc" || mp == "/root" || mp == "/efi" || mp == "/recovery" {
		return true
	}
	if strings.HasPrefix(mp, "/boot") || strings.HasPrefix(mp, "/snap/") || strings.HasPrefix(mp, "/proc") || strings.HasPrefix(mp, "/sys") || strings.HasPrefix(mp, "/dev") || strings.HasPrefix(mp, "/var/") {
		return true
	}
	switch strings.ToLower(fsType) {
	case "squashfs", "tmpfs", "devtmpfs", "proc", "sysfs", "cgroup", "cgroup2", "overlay", "swap", "vfat-efi":
		return true
	}
	return false
}

func detectLinuxStorage() []MediaSource {
	var sources []MediaSource
	if lsblk, err := exec.LookPath("lsblk"); err == nil {
		ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
		defer cancel()
		out, err := exec.CommandContext(ctx, lsblk, "-J", "-b", "-o", "NAME,LABEL,MOUNTPOINT,FSTYPE,SIZE,RM,RO,TYPE").Output()
		if err == nil {
			if parsed, err := parseLSBLKJSON(out); err == nil {
				for i := range parsed {
					total, used, free := readFSUsage(parsed[i].MountPoint)
					if total > 0 {
						parsed[i].TotalBytes = total
						parsed[i].UsedBytes = used
						parsed[i].FreeBytes = free
					}
				}
				sources = parsed
			}
		}
	}

	if len(sources) == 0 {
		sources = detectLinuxMountsFallback()
	}

	sort.Slice(sources, func(i, j int) bool {
		if sources[i].Removable != sources[j].Removable {
			return sources[i].Removable
		}
		return sources[i].Name < sources[j].Name
	})
	return sources
}

func detectLinuxMountsFallback() []MediaSource {
	f, err := os.Open("/proc/mounts")
	if err != nil {
		return nil
	}
	defer f.Close()

	var out []MediaSource
	seen := map[string]bool{}
	scanner := bufio.NewScanner(f)
	for scanner.Scan() {
		fields := strings.Fields(scanner.Text())
		if len(fields) < 3 {
			continue
		}
		dev, mp, fsType := fields[0], fields[1], fields[2]
		if !strings.HasPrefix(dev, "/dev/") || isIgnoredMount(mp, fsType) || seen[mp] {
			continue
		}
		seen[mp] = true
		total, used, free := readFSUsage(mp)
		kind := SourceKindPartition
		rm := strings.HasPrefix(mp, "/media/") || strings.HasPrefix(mp, "/run/media/")
		if rm {
			kind = SourceKindUSB
		}
		name := filepath.Base(mp)
		if mp == "/" {
			name = "System Drive"
		}
		out = append(out, MediaSource{
			ID:         makeSourceID(kind, mp),
			Name:       name,
			Kind:       kind,
			Path:       mp,
			MountPoint: mp,
			Filesystem: fsType,
			Device:     dev,
			TotalBytes: total,
			UsedBytes:  used,
			FreeBytes:  free,
			Removable:  rm,
			Connected:  true,
			Group:      "storage",
		})
	}
	return out
}

func isIgnoredDarwinVolume(name, mp string, rootDev uint64, hasRootDev bool) bool {
	switch strings.ToLower(name) {
	case "recovery", "preboot", "vm", "update", "xarts", "iscpreboot", "hardware", "macintosh hd", "macintosh hd - data":
		return true
	}
	if target, err := os.Readlink(mp); err == nil && filepath.Clean(target) == "/" {
		return true
	}
	if hasRootDev {
		var stat syscall.Statfs_t
		if err := syscall.Statfs(mp, &stat); err == nil {
			var fi syscall.Stat_t
			if err := syscall.Stat(mp, &fi); err == nil && uint64(fi.Dev) == rootDev {
				return true
			}
		}
	}
	return false
}

func detectDarwinStorage() []MediaSource {
	entries, err := os.ReadDir("/Volumes")
	if err != nil {
		return nil
	}
	var rootDev uint64
	hasRootDev := false
	var rootStat syscall.Stat_t
	if err := syscall.Stat("/", &rootStat); err == nil {
		rootDev = uint64(rootStat.Dev)
		hasRootDev = true
	}
	out := make([]MediaSource, 0, len(entries))
	for _, e := range entries {
		mp := filepath.Join("/Volumes", e.Name())
		if isIgnoredDarwinVolume(e.Name(), mp, rootDev, hasRootDev) {
			continue
		}
		info, err := os.Stat(mp)
		if err != nil || !info.IsDir() {
			continue
		}
		total, used, free := readFSUsage(mp)
		out = append(out, MediaSource{
			ID:         makeSourceID(SourceKindUSB, mp),
			Name:       e.Name(),
			Kind:       SourceKindUSB,
			Path:       mp,
			MountPoint: mp,
			TotalBytes: total,
			UsedBytes:  used,
			FreeBytes:  free,
			Removable:  true,
			Connected:  true,
			Group:      "storage",
		})
	}
	return out
}

func readFSUsage(path string) (total, used, free uint64) {
	var stat syscall.Statfs_t
	if err := syscall.Statfs(path, &stat); err != nil {
		return 0, 0, 0
	}
	bsize := uint64(stat.Bsize)
	total = stat.Blocks * bsize
	free = stat.Bavail * bsize
	if total >= free {
		used = total - free
	}
	return total, used, free
}
