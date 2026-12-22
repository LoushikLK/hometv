package backend

import "testing"

func TestPowerOperationsRequireConfirmation(t *testing.T) {
	if err := ShutdownSystem(false); err == nil {
		t.Fatal("ShutdownSystem(false) must fail without confirmation")
	}
	if err := RebootSystem(false); err == nil {
		t.Fatal("RebootSystem(false) must fail without confirmation")
	}
}

func TestGetSystemStatus(t *testing.T) {
	st := GetSystemStatus()
	if st.Hostname == "" {
		t.Error("expected non-empty hostname")
	}
	if st.OS == "" {
		t.Error("expected non-empty OS string")
	}
}
