package app

import (
	"bytes"
	"encoding/json"
	"os"
	"path/filepath"
	"testing"
	"time"

	"yingce/backend/internal/model"
	"yingce/backend/internal/protocol"
	"yingce/backend/internal/repository"

	"gorm.io/driver/sqlite"
	"gorm.io/gorm"
)

var retiredCreativeApplicationTestIDs = []string{
	"creative-art", "creative-chat", "creative-audio", "creative-commerce",
	"creative-upscale", "creative-tv", "creative-layers",
}

func creativeApplicationPackageTestService(t *testing.T) (*Service, *model.User, *model.User, *model.User) {
	t.Helper()
	db, err := gorm.Open(sqlite.Open("file:"+newID()+"?mode=memory&cache=shared"), &gorm.Config{})
	if err != nil {
		t.Fatal(err)
	}
	if err := db.AutoMigrate(&model.PluginPlatformState{}, &model.UserPluginState{}, &model.AdminAuditEvent{}); err != nil {
		t.Fatal(err)
	}
	sqlDB, err := db.DB()
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = sqlDB.Close() })
	center, err := newPluginRuntime(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	return &Service{repo: repository.New(db), pluginRuntime: center},
		&model.User{ID: "creative-package-admin", Role: model.UserRoleAdmin},
		&model.User{ID: "creative-package-user", Role: model.UserRoleUser},
		&model.User{ID: "creative-package-other", Role: model.UserRoleUser}
}

func creativeApplicationPackageTestManifest(id, version string) protocol.Manifest {
	return protocol.Manifest{
		APIVersion: "yingce.plugin/v1",
		Metadata: protocol.Metadata{
			ID: id, Name: id, Version: version, Enabled: true, Installable: true,
		},
		Application: &protocol.ManifestApplication{Entry: id},
		Runtime:     protocol.ManifestRuntime{Web: "declarative"},
		Surfaces:    []string{"fullscreen"},
	}
}

func creativeApplicationPackageTestBytes(t *testing.T, manifest protocol.Manifest) []byte {
	t.Helper()
	raw, err := json.Marshal(manifest)
	if err != nil {
		t.Fatal(err)
	}
	return testPluginPackage(t, raw)
}

func creativeApplicationPackageTestState(t *testing.T, svc *Service, user *model.User, id string) PluginStateView {
	t.Helper()
	state, err := svc.pluginStateForUser(user, id, svc.Plugins())
	if err != nil {
		t.Fatal(err)
	}
	return state
}

func TestCreativeApplicationPackagesRequireInstallationDespiteOldEnabledState(t *testing.T) {
	svc, admin, user, _ := creativeApplicationPackageTestService(t)
	const id = PluginDesignStudio
	now := time.Now()
	if err := svc.repo.SavePluginPlatformState(&model.PluginPlatformState{
		PluginID: id, Available: true, UpdatedBy: admin.ID, CreatedAt: now, UpdatedAt: now,
	}); err != nil {
		t.Fatal(err)
	}
	if err := svc.repo.SaveUserPluginState(&model.UserPluginState{
		ID: newID(), UserID: user.ID, PluginID: id, Enabled: true, CreatedAt: now, UpdatedAt: now,
	}); err != nil {
		t.Fatal(err)
	}
	if _, exists := runtimePluginByID(svc.Plugins(), id); exists {
		t.Fatal("uninstalled creative application was registered by the host")
	}
	state := creativeApplicationPackageTestState(t, svc, user, id)
	if state.PlatformAvailable || state.EffectiveEnabled || state.CanToggle || state.BlockedReason == "" {
		t.Fatalf("uninstalled application inherited old enabled state: %#v", state)
	}
	if err := svc.RequirePluginForUser(user.ID, id); err == nil {
		t.Fatal("uninstalled creative application accepted a user request")
	}
	if _, err := svc.SetUserPluginEnabled(user, id, true); err == nil {
		t.Fatal("user activated an uninstalled creative application")
	}
}

func TestCreativeApplicationPackageLifecycle(t *testing.T) {
	svc, admin, user, other := creativeApplicationPackageTestService(t)
	const id = PluginDesignStudio
	pkg := creativeApplicationPackageTestBytes(t, creativeApplicationPackageTestManifest(id, "0.1.0"))
	if _, err := svc.InstallPluginForAdmin(user, pkg, id+".yingce-plugin"); err == nil {
		t.Fatal("ordinary user installed an application package")
	}
	installed, err := svc.InstallPluginForAdmin(admin, pkg, id+".yingce-plugin")
	if err != nil {
		t.Fatal(err)
	}
	policy := installed.Management
	if installed.Source != PluginOriginUploaded || installed.Status != "enabled" || !installed.Manifest.Trusted ||
		installed.Manifest.Application == nil || installed.Manifest.Application.Entry != id ||
		policy.Origin != PluginOriginUploaded || policy.Kind != PluginKindApplication ||
		policy.ActivationScope != PluginScopeUser || policy.ConfigurationScope != PluginConfigurationNone {
		t.Fatalf("installed application contract = %#v", installed)
	}
	initial := creativeApplicationPackageTestState(t, svc, user, id)
	if !initial.PlatformAvailable || initial.UserEnabled || initial.UserConfigured || initial.EffectiveEnabled || !initial.CanToggle || initial.CanConfigure {
		t.Fatalf("initial application state = %#v", initial)
	}
	if err := svc.RequirePluginForUser(user.ID, id); err == nil {
		t.Fatal("newly installed application was enabled for the user")
	}
	enabled, err := svc.SetUserPluginEnabled(user, id, true)
	if err != nil || !enabled.UserConfigured || !enabled.UserEnabled || !enabled.EffectiveEnabled {
		t.Fatalf("personal enable = %#v, error = %v", enabled, err)
	}
	if err := svc.RequirePluginForUser(user.ID, id); err != nil {
		t.Fatalf("enabled application rejected: %v", err)
	}
	if err := svc.RequirePluginForUser(other.ID, id); err == nil {
		t.Fatal("another user inherited a personal activation")
	}
	if _, err := svc.SetUserPluginEnabled(user, id, false); err != nil {
		t.Fatal(err)
	}
	if err := svc.RequirePluginForUser(user.ID, id); err == nil {
		t.Fatal("personally disabled application accepted a request")
	}
	if _, err := svc.SetUserPluginEnabled(user, id, true); err != nil {
		t.Fatal(err)
	}
	if _, err := svc.SetPluginPlatformAvailability(user, id, false); err == nil {
		t.Fatal("ordinary user changed platform availability")
	}
	disabled, err := svc.SetPluginPlatformAvailability(admin, id, false)
	if err != nil || disabled.PlatformAvailable || disabled.EffectiveEnabled || disabled.EnabledUserCount != 1 {
		t.Fatalf("platform disable = %#v, error = %v", disabled, err)
	}
	if err := svc.RequirePluginForUser(user.ID, id); err == nil {
		t.Fatal("platform-disabled application accepted a request")
	}
	if _, err := svc.SetPluginPlatformAvailability(admin, id, true); err != nil {
		t.Fatal(err)
	}
	if err := svc.RequirePluginForUser(user.ID, id); err != nil {
		t.Fatalf("restored application lost personal activation: %v", err)
	}
	if err := svc.UninstallPluginForAdmin(user, id); err == nil {
		t.Fatal("ordinary user uninstalled an application package")
	}
	if err := svc.UninstallPluginForAdmin(admin, id); err != nil {
		t.Fatal(err)
	}
	if _, exists := runtimePluginByID(svc.Plugins(), id); exists {
		t.Fatal("uninstalled application remains in the runtime list")
	}
	if state, err := svc.repo.PluginPlatformState(id); err != nil || state != nil {
		t.Fatalf("platform state after uninstall = %#v, error = %v", state, err)
	}
	if state, err := svc.repo.UserPluginState(user.ID, id); err != nil || state != nil {
		t.Fatalf("personal state after uninstall = %#v, error = %v", state, err)
	}
	if err := svc.RequirePluginForUser(user.ID, id); err == nil {
		t.Fatal("uninstalled application accepted a request")
	}
	if _, err := svc.InstallPluginForAdmin(admin, pkg, id+".yingce-plugin"); err != nil {
		t.Fatal(err)
	}
	reinstalled := creativeApplicationPackageTestState(t, svc, user, id)
	if !reinstalled.PlatformAvailable || reinstalled.UserEnabled || reinstalled.UserConfigured || reinstalled.EffectiveEnabled {
		t.Fatalf("reinstalled application inherited the removed personal activation: %#v", reinstalled)
	}
}

func TestCreativeApplicationPackageUpgradePreservesPlatformAndUserChoices(t *testing.T) {
	for _, tc := range []struct {
		name              string
		platformAvailable bool
		userEnabled       bool
	}{
		{"both enabled", true, true},
		{"user disabled", true, false},
		{"platform disabled", false, true},
		{"both disabled", false, false},
	} {
		t.Run(tc.name, func(t *testing.T) {
			svc, admin, user, _ := creativeApplicationPackageTestService(t)
			const id = PluginDesignStudio
			if _, err := svc.InstallPluginForAdmin(admin, creativeApplicationPackageTestBytes(t, creativeApplicationPackageTestManifest(id, "0.1.0")), id+".yingce-plugin"); err != nil {
				t.Fatal(err)
			}
			if _, err := svc.SetUserPluginEnabled(user, id, tc.userEnabled); err != nil {
				t.Fatal(err)
			}
			if _, err := svc.SetPluginPlatformAvailability(admin, id, tc.platformAvailable); err != nil {
				t.Fatal(err)
			}
			upgraded, err := svc.InstallPluginForAdmin(admin, creativeApplicationPackageTestBytes(t, creativeApplicationPackageTestManifest(id, "0.2.0")), id+".yingce-plugin")
			if err != nil {
				t.Fatal(err)
			}
			if upgraded.Manifest.Version != "0.2.0" || (upgraded.Status == "enabled") != tc.platformAvailable {
				t.Fatalf("upgrade version/status = %#v", upgraded)
			}
			check := func() {
				t.Helper()
				state := creativeApplicationPackageTestState(t, svc, user, id)
				if state.PlatformAvailable != tc.platformAvailable || state.UserEnabled != tc.userEnabled || !state.UserConfigured ||
					state.EffectiveEnabled != (tc.platformAvailable && tc.userEnabled) {
					t.Fatalf("upgrade changed saved choices: %#v", state)
				}
			}
			check()
			restarted, err := newPluginRuntime(filepath.Dir(svc.pluginRuntime.registryPath))
			if err != nil {
				t.Fatal(err)
			}
			svc.pluginRuntime = restarted
			check()
		})
	}
}

func TestCreativeApplicationPackageSameHashReinstallPreservesPlatformAndUserChoices(t *testing.T) {
	for _, tc := range []struct {
		name              string
		platformAvailable bool
		userEnabled       bool
	}{
		{"both enabled", true, true},
		{"user disabled", true, false},
		{"platform disabled", false, true},
		{"both disabled", false, false},
	} {
		t.Run(tc.name, func(t *testing.T) {
			svc, admin, user, _ := creativeApplicationPackageTestService(t)
			const id = PluginDesignStudio
			pkg := creativeApplicationPackageTestBytes(t, creativeApplicationPackageTestManifest(id, "0.1.0"))
			if _, err := svc.InstallPluginForAdmin(admin, pkg, id+".yingce-plugin"); err != nil {
				t.Fatal(err)
			}
			if _, err := svc.SetUserPluginEnabled(user, id, tc.userEnabled); err != nil {
				t.Fatal(err)
			}
			if _, err := svc.SetPluginPlatformAvailability(admin, id, tc.platformAvailable); err != nil {
				t.Fatal(err)
			}
			center := svc.pluginRuntime
			center.mu.RLock()
			original := center.plugins[id]
			center.mu.RUnlock()
			reinstalled, err := svc.InstallPluginForAdmin(admin, pkg, "same-package.yingce-plugin")
			if err != nil {
				t.Fatal(err)
			}
			if (reinstalled.Status == "enabled") != tc.platformAvailable {
				t.Fatalf("same-hash reinstall status = %#v", reinstalled)
			}
			state := creativeApplicationPackageTestState(t, svc, user, id)
			if state.PlatformAvailable != tc.platformAvailable || state.UserEnabled != tc.userEnabled || !state.UserConfigured ||
				state.EffectiveEnabled != (tc.platformAvailable && tc.userEnabled) {
				t.Fatalf("same-hash reinstall changed saved choices: %#v", state)
			}
			stored, err := center.readRegistry()
			if err != nil {
				t.Fatal(err)
			}
			var count int
			for _, record := range stored {
				if record.ID == id {
					count++
					if record.PackagePath != original.PackagePath || record.PackageSHA256 != original.PackageSHA256 || !record.InstalledAt.Equal(original.InstalledAt) {
						t.Fatalf("same-hash reinstall replaced package identity: %#v", record)
					}
				}
			}
			if count != 1 {
				t.Fatalf("same-hash reinstall created %d registry entries", count)
			}
			actual, err := os.ReadFile(filepath.Join(center.packageDir, filepath.Base(original.PackagePath)))
			if err != nil || !bytes.Equal(actual, pkg) {
				t.Fatalf("same-hash package changed or disappeared: %v", err)
			}
		})
	}
}

func TestCreativeApplicationPackageSameHashRegistryFailurePreservesInstalledPackage(t *testing.T) {
	svc, admin, user, _ := creativeApplicationPackageTestService(t)
	const id = PluginDesignStudio
	pkg := creativeApplicationPackageTestBytes(t, creativeApplicationPackageTestManifest(id, "0.1.0"))
	if _, err := svc.InstallPluginForAdmin(admin, pkg, id+".yingce-plugin"); err != nil {
		t.Fatal(err)
	}
	if _, err := svc.SetUserPluginEnabled(user, id, true); err != nil {
		t.Fatal(err)
	}
	center := svc.pluginRuntime
	center.mu.RLock()
	record := center.plugins[id]
	center.mu.RUnlock()
	registryPath := center.registryPath
	originalRegistry, err := os.ReadFile(registryPath)
	if err != nil {
		t.Fatal(err)
	}
	// An existing directory produces a deterministic registry error on every OS,
	// without depending on chmod behavior for privileged test runners.
	center.registryPath = t.TempDir()
	t.Cleanup(func() { center.registryPath = registryPath })
	if _, err := svc.InstallPluginForAdmin(admin, pkg, id+".yingce-plugin"); err == nil {
		t.Fatal("same-hash reinstall accepted an unreadable registry")
	}
	actual, err := os.ReadFile(filepath.Join(center.packageDir, filepath.Base(record.PackagePath)))
	if err != nil || !bytes.Equal(actual, pkg) {
		t.Fatalf("failed same-hash reinstall removed or modified the installed package: %v", err)
	}
	actualRegistry, err := os.ReadFile(registryPath)
	if err != nil || !bytes.Equal(actualRegistry, originalRegistry) {
		t.Fatalf("failed same-hash reinstall modified the original registry: %v", err)
	}
	center.registryPath = registryPath
	if err := center.reload(); err != nil {
		t.Fatal(err)
	}
	if err := svc.RequirePluginForUser(user.ID, id); err != nil {
		t.Fatalf("failed same-hash reinstall broke the previously installed application: %v", err)
	}
}

func TestCreativeApplicationPackageMissingOrTamperedFailsClosed(t *testing.T) {
	for _, mode := range []string{"missing package", "modified package", "modified registered manifest"} {
		t.Run(mode, func(t *testing.T) {
			svc, admin, user, _ := creativeApplicationPackageTestService(t)
			const id = PluginDesignStudio
			if _, err := svc.InstallPluginForAdmin(admin, creativeApplicationPackageTestBytes(t, creativeApplicationPackageTestManifest(id, "0.1.0")), id+".yingce-plugin"); err != nil {
				t.Fatal(err)
			}
			if _, err := svc.SetUserPluginEnabled(user, id, true); err != nil {
				t.Fatal(err)
			}
			if err := svc.RequirePluginForUser(user.ID, id); err != nil {
				t.Fatal(err)
			}
			center := svc.pluginRuntime
			center.mu.RLock()
			record := center.plugins[id]
			center.mu.RUnlock()
			packagePath := filepath.Join(center.packageDir, filepath.Base(record.PackagePath))
			switch mode {
			case "missing package":
				if err := os.Remove(packagePath); err != nil {
					t.Fatal(err)
				}
			case "modified package":
				if err := os.WriteFile(packagePath, []byte("corrupted application package"), 0o600); err != nil {
					t.Fatal(err)
				}
			case "modified registered manifest":
				stored, err := center.readRegistry()
				if err != nil {
					t.Fatal(err)
				}
				for index := range stored {
					if stored[index].ID == id {
						manifest := creativeApplicationPackageTestManifest(id, "0.1.0")
						manifest.Metadata.Name = "Registry does not match installed package"
						stored[index].Raw, err = json.Marshal(manifest)
						if err != nil {
							t.Fatal(err)
						}
					}
				}
				if err := center.writeRegistry(stored); err != nil {
					t.Fatal(err)
				}
				if err := center.reload(); err != nil {
					t.Fatal(err)
				}
			}
			check := func() {
				t.Helper()
				plugin, exists := runtimePluginByID(svc.Plugins(), id)
				if !exists || plugin.Status != "invalid" || plugin.Error == "" || plugin.Manifest.Trusted {
					t.Fatalf("damaged package runtime = %#v, exists = %v", plugin, exists)
				}
				state := creativeApplicationPackageTestState(t, svc, user, id)
				if state.PlatformAvailable || state.EffectiveEnabled || state.CanToggle || state.BlockedReason == "" {
					t.Fatalf("damaged package used saved enabled state: %#v", state)
				}
				if err := svc.RequirePluginForUser(user.ID, id); err == nil {
					t.Fatal("damaged package accepted a user request")
				}
				if _, err := svc.SetUserPluginEnabled(user, id, true); err == nil {
					t.Fatal("user reactivated a damaged package")
				}
			}
			check()
			restarted, err := newPluginRuntime(filepath.Dir(center.registryPath))
			if err != nil {
				t.Fatal(err)
			}
			svc.pluginRuntime = restarted
			check()
		})
	}
}

func TestCreativeApplicationPackageRejectsUnknownOrMismatchedHostEntry(t *testing.T) {
	for _, tc := range []struct {
		name     string
		manifest protocol.Manifest
	}{
		{"unknown application", creativeApplicationPackageTestManifest("unrecognized-studio", "0.1.0")},
		{"reserved noncreative application", creativeApplicationPackageTestManifest(PluginPromptOptimizer, "0.1.0")},
		{"mismatched entry", func() protocol.Manifest {
			manifest := creativeApplicationPackageTestManifest(PluginDesignStudio, "0.1.0")
			manifest.Application.Entry = "unrecognized-studio"
			return manifest
		}()},
	} {
		t.Run(tc.name, func(t *testing.T) {
			svc, admin, _, _ := creativeApplicationPackageTestService(t)
			if _, err := svc.InstallPluginForAdmin(admin, creativeApplicationPackageTestBytes(t, tc.manifest), "invalid.yingce-plugin"); err == nil {
				t.Fatal("application package selected an unauthorized host entry")
			}
			if _, exists := runtimePluginByID(svc.Plugins(), tc.manifest.Metadata.ID); exists {
				t.Fatal("rejected application package was persisted")
			}
		})
	}
}

func TestRetiredCreativeApplicationsAreUnavailable(t *testing.T) {
	svc, admin, user, _ := creativeApplicationPackageTestService(t)
	center := svc.pluginRuntime
	stored, err := center.readRegistry()
	if err != nil {
		t.Fatal(err)
	}
	for _, id := range retiredCreativeApplicationTestIDs {
		t.Run(id, func(t *testing.T) {
			manifest := creativeApplicationPackageTestManifest(id, "0.1.0")
			pkg := creativeApplicationPackageTestBytes(t, manifest)
			filename := id + ".yingce-plugin"
			if _, err := svc.InstallPluginForAdmin(admin, pkg, filename); err == nil {
				t.Fatal("retired application installed")
			}
			// Reproduce an installed package left on disk by the old plugin center.
			raw, err := json.Marshal(manifest)
			if err != nil {
				t.Fatal(err)
			}
			hash := pluginHash(pkg)
			packagePath := hash + ".yingce-plugin"
			if err := os.WriteFile(filepath.Join(center.packageDir, packagePath), pkg, 0o600); err != nil {
				t.Fatal(err)
			}
			stored = append(stored, pluginRegistryRecord{
				ID: id, Raw: raw, Source: PluginOriginUploaded, FileName: filename,
				PackagePath: packagePath, PackageSHA256: hash,
			})
		})
	}
	if err := center.writeRegistry(stored); err != nil {
		t.Fatal(err)
	}
	restarted, err := newPluginRuntime(filepath.Dir(center.registryPath))
	if err != nil {
		t.Fatal(err)
	}
	svc.pluginRuntime = restarted
	plugins, err := svc.PluginsForUser(admin)
	if err != nil {
		t.Fatal(err)
	}
	states, err := svc.PluginStatesForUser(user)
	if err != nil {
		t.Fatal(err)
	}
	for _, id := range retiredCreativeApplicationTestIDs {
		if _, exists := runtimePluginByID(plugins, id); exists {
			t.Errorf("retired application %s present in plugin catalog", id)
		}
		if _, exists := states[id]; exists {
			t.Errorf("retired application %s present in user plugin states", id)
		}
	}
}
