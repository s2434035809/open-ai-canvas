package protocol

import (
	"encoding/json"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func applicationTestManifest() Manifest {
	return Manifest{
		APIVersion:  "yingce.plugin/v1",
		Metadata:    Metadata{ID: "independent-studio", Name: "Independent Studio", Version: "1.0.0", Enabled: true, Installable: true},
		Application: &ManifestApplication{Entry: "independent-entry"},
		Surfaces:    []string{"fullscreen"},
		Runtime:     ManifestRuntime{Web: "declarative"},
	}
}

func applicationTestManifestJSON(t *testing.T, manifest Manifest) []byte {
	t.Helper()
	data, err := json.Marshal(manifest)
	if err != nil {
		t.Fatal(err)
	}
	return data
}

func TestApplicationManifestRoundTrip(t *testing.T) {
	manifest := applicationTestManifest()
	data := applicationTestManifestJSON(t, manifest)
	if !strings.Contains(string(data), `"application":{"entry":"independent-entry"}`) {
		t.Fatalf("application entry missing from serialized manifest: %s", data)
	}
	var decoded Manifest
	if err := json.Unmarshal(data, &decoded); err != nil {
		t.Fatal(err)
	}
	if decoded.Application == nil || decoded.Application.Entry != manifest.Application.Entry || decoded.Metadata.ID != manifest.Metadata.ID || !decoded.Metadata.Enabled || !decoded.Metadata.Installable {
		t.Fatalf("round-tripped manifest = %#v", decoded)
	}
	if err := ValidateManifest(decoded); err != nil {
		t.Fatal(err)
	}
	if err := json.Unmarshal([]byte(`{"apiVersion":"yingce.plugin/v1","id":"protocol-only","name":"Protocol Only","version":"1.0.0","contributes":{"commands":[{"id":"open","label":"Open"}]}}`), &decoded); err != nil {
		t.Fatal(err)
	}
	if decoded.Application != nil {
		t.Fatal("unmarshaling a protocol manifest retained the previous application entry")
	}
	if strings.Contains(string(applicationTestManifestJSON(t, decoded)), `"application"`) {
		t.Fatal("protocol-only manifests must omit application")
	}
}

func TestApplicationManifestValidation(t *testing.T) {
	// The protocol contract deliberately permits other host entries. The host,
	// rather than the shared package parser, owns its application allowlist.
	if err := ValidateManifest(applicationTestManifest()); err != nil {
		t.Fatalf("independent application entry was rejected: %v", err)
	}
	cases := []struct {
		name   string
		mutate func(*Manifest)
	}{
		{"missing id", func(m *Manifest) { m.Metadata.ID = "" }},
		{"missing name", func(m *Manifest) { m.Metadata.Name = "" }},
		{"missing version", func(m *Manifest) { m.Metadata.Version = "" }},
		{"unsupported API", func(m *Manifest) { m.APIVersion = "yingce.plugin/v99" }},
		{"missing application entry", func(m *Manifest) { m.Application.Entry = "" }},
		{"invalid application entry", func(m *Manifest) { m.Application.Entry = "https://example.test/app" }},
		{"missing fullscreen", func(m *Manifest) { m.Surfaces = nil }},
		{"other surface", func(m *Manifest) { m.Surfaces = []string{"canvas"} }},
		{"extra surface", func(m *Manifest) { m.Surfaces = []string{"fullscreen", "canvas"} }},
		{"duplicate surface", func(m *Manifest) { m.Surfaces = []string{"fullscreen", "fullscreen"} }},
		{"web entry", func(m *Manifest) { m.Entry = "web/entry.js" }},
		{"blank web entry", func(m *Manifest) { m.Entry = " " }},
		{"missing web runtime", func(m *Manifest) { m.Runtime.Web = "" }},
		{"sandbox web runtime", func(m *Manifest) { m.Runtime.Web = "sandbox" }},
		{"worker web runtime", func(m *Manifest) { m.Runtime.Web = "worker" }},
		{"backend runtime", func(m *Manifest) { m.Runtime.Backend = "declarative" }},
		{"host runtime", func(m *Manifest) { m.Runtime.Backend = "host:openai" }},
		{"backend entry", func(m *Manifest) { m.Runtime.BackendEntry = "backend/provider" }},
		{"permission", func(m *Manifest) { m.Permissions = []string{"network"} }},
		{"configuration", func(m *Manifest) { m.Configuration.Fields = []ManifestField{{Name: "key", Type: "string"}} }},
		{"providers", func(m *Manifest) { m.Contributes.Providers = []ManifestProvider{{ID: "provider", Label: "Provider"}} }},
		{"SMS providers", func(m *Manifest) { m.Contributes.SMSProviders = []ManifestSMSProvider{{ID: "sms", Label: "SMS"}} }},
		{"payment providers", func(m *Manifest) { m.Contributes.PaymentProviders = []ManifestPaymentProvider{{ID: "payment"}} }},
		{"workflows", func(m *Manifest) { m.Contributes.Workflows = []ManifestWorkflow{{}} }},
		{"canvas nodes", func(m *Manifest) { m.Contributes.CanvasNodes = []ManifestCanvasNode{{}} }},
		{"transforms", func(m *Manifest) { m.Contributes.Transforms = []ManifestTransform{{}} }},
		{"commands", func(m *Manifest) { m.Contributes.Commands = []ManifestCommand{{}} }},
		{"asset sources", func(m *Manifest) { m.Contributes.AssetSources = []string{"assets"} }},
		{"usage observers", func(m *Manifest) { m.Contributes.UsageObservers = []string{"usage"} }},
		{"AI capabilities", func(m *Manifest) { m.Contributes.AICapabilities = []string{"image"} }},
		{"agents", func(m *Manifest) { m.Contributes.Agents = []string{"agent"} }},
		{"import export", func(m *Manifest) { m.Contributes.ImportExport = []string{"export"} }},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			manifest := applicationTestManifest()
			tc.mutate(&manifest)
			if err := ValidateManifest(manifest); err == nil {
				t.Fatal("invalid application contract was accepted")
			}
		})
	}
}

func TestApplicationManifestDoesNotRegisterProvider(t *testing.T) {
	data := applicationTestManifestJSON(t, applicationTestManifest())
	adapters, err := LoadInstalledProviders(data, func(string) (Adapter, bool) {
		t.Fatal("application entry attempted to resolve a provider execution engine")
		return nil, false
	})
	if err != nil || len(adapters) != 0 {
		t.Fatalf("application adapters = %#v, error = %v", adapters, err)
	}
	if _, err := LoadInstalledPlugin(data, nil); err == nil {
		t.Fatal("application accepted as an executable provider")
	}
	if _, err := LoadManifest(data); err == nil {
		t.Fatal("application accepted as a declarative provider")
	}
}

func TestApplicationPackageRequiresManifestOnly(t *testing.T) {
	manifest := applicationTestManifestJSON(t, applicationTestManifest())
	parsers := []struct {
		name  string
		parse func([]byte) error
	}{
		{"full", func(data []byte) error { _, err := ParsePluginPackage(data); return err }},
		{"inspect", func(data []byte) error { _, err := InspectPluginPackage(data); return err }},
		{"selected", func(data []byte) error { _, err := ParsePluginPackageFiles(data, nil); return err }},
	}
	for _, parser := range parsers {
		t.Run(parser.name, func(t *testing.T) {
			if err := parser.parse(zipPluginPackage(t, map[string][]byte{"manifest.json": manifest})); err != nil {
				t.Fatalf("manifest-only application was rejected: %v", err)
			}
			for _, name := range []string{"web/entry.js", "backend/provider", "assets/image.png", "docs/interface.md", "README.md", "LICENSE", "__MACOSX/._manifest.json", "docs/.DS_Store", "docs/"} {
				t.Run(name, func(t *testing.T) {
					var extra []byte
					if !strings.HasSuffix(name, "/") {
						extra = []byte("extra payload")
					}
					if err := parser.parse(zipPluginPackage(t, map[string][]byte{"manifest.json": manifest, name: extra})); err == nil {
						t.Fatal("application package with an extra archive entry was accepted")
					}
				})
			}
		})
	}
}

func TestDesignStudioApplicationPackageArtifact(t *testing.T) {
	// Optional generated artifacts live outside the auto-loaded provider catalog.
	// The generic protocol contract above is tested even when dist is absent.
	root := filepath.Join("..", "..", "..", "dist", "creative-plugins")
	entries, err := os.ReadDir(root)
	if os.IsNotExist(err) {
		t.Skip("generated design studio package is not present")
	}
	if err != nil {
		t.Fatal(err)
	}
	const id = "design-studio"
	const file = id + ".yingce-plugin"
	for _, entry := range entries {
		if strings.HasSuffix(entry.Name(), ".yingce-plugin") && entry.Name() != file {
			t.Fatalf("unexpected application package artifact: %s", entry.Name())
		}
	}
	data, err := os.ReadFile(filepath.Join(root, file))
	if err != nil {
		t.Fatal(err)
	}
	pkg, err := ParsePluginPackage(data)
	if err != nil {
		t.Fatal(err)
	}
	if pkg.Manifest.Metadata.ID != id || pkg.Manifest.Metadata.Name != "设计工作台" || pkg.Manifest.Application == nil || pkg.Manifest.Application.Entry != id || len(pkg.Files) != 1 {
		t.Fatalf("unexpected application package: %#v", pkg)
	}
	adapters, err := LoadInstalledProviders(pkg.ManifestRaw, nil)
	if err != nil || len(adapters) != 0 {
		t.Fatalf("application registered providers: %#v, %v", adapters, err)
	}
}
