package backend

import (
	"errors"
	"testing"
)

func TestValidateURL(t *testing.T) {
	valid := []string{
		"https://www.youtube.com/",
		"https://www.netflix.com/",
		"http://localhost:8080/kodi",
	}
	for _, u := range valid {
		if _, err := ValidateURL(u); err != nil {
			t.Errorf("expected valid URL %q, got error: %v", u, err)
		}
	}

	invalid := []string{
		"",
		"javascript:alert(1)",
		"file:///etc/passwd",
		"ftp://example.com/file",
		"https://",
		"not a url",
	}
	for _, u := range invalid {
		if _, err := ValidateURL(u); err == nil {
			t.Errorf("expected invalid URL %q to fail validation", u)
		}
	}
}

func TestAppAllowlistAndMissingBinaries(t *testing.T) {
	am := NewAppManager(nil)
	am.lookPathFunc = func(name string) (string, error) {
		return "", errors.New("not found")
	}

	apps := am.GetInstalledApps()
	if len(apps) < 6 {
		t.Fatalf("expected at least 6 allowlisted apps, got %d", len(apps))
	}

	// Non-allowlisted app must be rejected
	if err := am.LaunchApp("rm -rf /"); err == nil {
		t.Fatal("expected arbitrary command appID to be rejected")
	}

	// Missing Kodi must return a helpful error
	if err := am.LaunchKodi(); err == nil {
		t.Fatal("expected missing Kodi to return an error")
	}

	// Missing Chromium must return a helpful error
	if err := am.LaunchChromium("https://www.youtube.com/"); err == nil {
		t.Fatal("expected missing Chromium to return an error")
	}
}
