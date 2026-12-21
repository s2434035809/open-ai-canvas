package app

import (
	"context"
	"testing"
)

func TestNormalizeFalDecomposeModel(t *testing.T) {
	got, err := normalizeFalDecomposeModel("")
	if err != nil || got != falDefaultLayeredModel {
		t.Fatalf("empty model = (%q, %v), want %q", got, err, falDefaultLayeredModel)
	}
	got, err = normalizeFalDecomposeModel("fal-ai/qwen-image-layered")
	if err != nil || got != "fal-ai/qwen-image-layered" {
		t.Fatalf("allowed model = (%q, %v)", got, err)
	}
	if _, err := normalizeFalDecomposeModel("evil/arbitrary-path"); err == nil {
		t.Fatal("expected unsupported model to fail validation")
	}
}

func TestGetLayerDecomposeCapabilitiesEnvDetection(t *testing.T) {
	t.Setenv("FAL_KEY", "test-fal-key-only")
	svc := &Service{}
	caps, err := svc.GetLayerDecomposeCapabilities(context.Background())
	if err != nil {
		t.Fatalf("GetLayerDecomposeCapabilities err = %v", err)
	}
	if !caps.FalConfigured {
		t.Fatal("expected FalConfigured=true when FAL_KEY is set")
	}
	if len(caps.FalModels) == 0 {
		t.Fatal("expected default FalModels list")
	}
}
