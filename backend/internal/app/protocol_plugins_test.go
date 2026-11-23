package app

import (
	"encoding/json"
	"testing"

	"yingce/backend/internal/protocol"
)

func TestPluginManifestViewSerializesMissingPermissionsAsEmptyArray(t *testing.T) {
	manifest := []byte(`{"apiVersion":"yingce.plugin/v1","id":"creative-art","name":"创作插件","version":"1.0.0","contributes":{}}`)
	view := pluginManifestView(manifest, protocol.Metadata{ID: "creative-art", Name: "创作插件", Version: "1.0.0"}, "uploaded")

	if view.Permissions == nil {
		t.Fatal("permissions must be an empty array, not nil")
	}
	encoded, err := json.Marshal(view)
	if err != nil {
		t.Fatal(err)
	}
	var payload map[string]json.RawMessage
	if err := json.Unmarshal(encoded, &payload); err != nil {
		t.Fatal(err)
	}
	if got := string(payload["permissions"]); got != "[]" {
		t.Fatalf("permissions JSON = %s, want []", got)
	}
}
