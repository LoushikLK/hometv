package backend

import (
	"path/filepath"
	"testing"
)

func TestConfigSaveLoadAndValidate(t *testing.T) {
	tmpDir := t.TempDir()
	cfgPath := filepath.Join(tmpDir, "config.json")

	cm, err := NewConfigManager(cfgPath)
	if err != nil {
		t.Fatalf("NewConfigManager failed: %v", err)
	}

	// Missing file should return defaults cleanly
	defaults, err := cm.Load()
	if err != nil {
		t.Fatalf("Load defaults failed: %v", err)
	}
	if defaults.Display.SafeAreaPercent != 4 {
		t.Fatalf("expected default SafeAreaPercent=4, got %d", defaults.Display.SafeAreaPercent)
	}

	// Out-of-range SafeAreaPercent should be clamped on Save
	custom := defaults
	custom.Display.LowEffects = true
	custom.Display.SafeAreaPercent = 99
	custom.Personalization.ShowPlaceholderRows = false
	custom.RemoteKeyMap = map[string][]string{"back": {"Escape", ""}}

	saved, err := cm.Save(custom)
	if err != nil {
		t.Fatalf("Save failed: %v", err)
	}
	if saved.Display.SafeAreaPercent != 12 {
		t.Fatalf("expected SafeAreaPercent clamped to 12, got %d", saved.Display.SafeAreaPercent)
	}
	if len(saved.RemoteKeyMap["back"]) != 1 || saved.RemoteKeyMap["back"][0] != "Escape" {
		t.Fatalf("expected empty key entries to be stripped, got %v", saved.RemoteKeyMap["back"])
	}

	reloaded, err := cm.Load()
	if err != nil {
		t.Fatalf("Reload failed: %v", err)
	}
	if !reloaded.Display.LowEffects || reloaded.Personalization.ShowPlaceholderRows {
		t.Fatalf("reloaded settings mismatch: %+v", reloaded)
	}
}
