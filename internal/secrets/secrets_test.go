package secrets

import "testing"

func TestSealOpen(t *testing.T) {
	box, err := NewBox(GenerateKey())
	if err != nil {
		t.Fatal(err)
	}
	ct, err := box.Seal([]byte("hunter2"), []byte("env/A"))
	if err != nil {
		t.Fatal(err)
	}
	pt, err := box.Open(ct, []byte("env/A"))
	if err != nil || string(pt) != "hunter2" {
		t.Fatalf("roundtrip failed: %q %v", pt, err)
	}
	if _, err := box.Open(ct, []byte("env/B")); err == nil {
		t.Fatal("expected AAD mismatch to fail")
	}
}

func TestBadKey(t *testing.T) {
	if _, err := NewBox("c2hvcnQ="); err == nil {
		t.Fatal("expected short key to be rejected")
	}
}
