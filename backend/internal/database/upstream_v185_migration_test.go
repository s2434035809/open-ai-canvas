package database

import (
	"path/filepath"
	"reflect"
	"strings"
	"testing"
	"time"

	"yingce/backend/internal/model"

	"gorm.io/gorm"
)

func openV185MigrationTestDB(t *testing.T) *gorm.DB {
	t.Helper()
	db, err := Open(Config{Driver: "sqlite", DSN: filepath.Join(t.TempDir(), "upgrade.db")})
	if err != nil {
		t.Fatal(err)
	}
	connection, err := db.DB()
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = connection.Close() })
	if err := db.AutoMigrate(&schemaMigration{}); err != nil {
		t.Fatal(err)
	}
	return db
}

func readV185MigrationLedger(t *testing.T, db *gorm.DB) []schemaMigration {
	t.Helper()
	var records []schemaMigration
	if err := db.Order("version").Find(&records).Error; err != nil {
		t.Fatal(err)
	}
	return records
}

func requireV185SchemaReady(t *testing.T, db *gorm.DB) {
	t.Helper()
	status, err := ReadSchemaStatus(db)
	wantYingce := int64(len(yingceSchemaMigrations))
	if err != nil || !status.Ready || status.Current != CurrentSchemaVersion || status.Expected != CurrentSchemaVersion || status.YingceCurrent != wantYingce || status.YingceExpected != wantYingce {
		t.Fatalf("merged schema not ready: %+v err=%v", status, err)
	}
	if err := RequireSchemaVersion(db); err != nil {
		t.Fatal(err)
	}
}

func TestV185UpgradePreservesDeployedDev91LedgerAndData(t *testing.T) {
	db := openV185MigrationTestDB(t)
	stamp := time.Date(2026, 11, 6, 12, 0, 0, 0, time.UTC)
	for _, item := range schemaMigrations {
		if item.version > 91 {
			break
		}
		if err := item.apply(db); err != nil {
			t.Fatalf("seed dev v%d: %v", item.version, err)
		}
		if err := db.Create(&schemaMigration{Version: item.version, Name: item.name, Checksum: item.checksum, AppliedAt: stamp}).Error; err != nil {
			t.Fatal(err)
		}
	}
	before := readV185MigrationLedger(t, db)
	// The current baseline model registry includes newer tables. Remove them to
	// exercise the incremental upgrade that an already deployed dev v91 needs.
	newTables := []any{
		&model.EmailLog{}, &model.UserNotificationSetting{}, &model.EcommerceRound{},
		&model.ChannelWebsite{}, &model.ChannelCatalogSnapshot{}, &model.ChannelProtocolSelection{},
		&model.SiteTrafficEvent{}, &model.MCPServerTemplate{}, &model.MCPConnection{},
		&model.MCPConnectionGrant{}, &model.MCPStorageUsage{}, &model.MCPToolExecution{},
		&model.CreationConversation{}, &model.CreationConversationMessage{}, &model.CreationConversationResource{},
		&model.AgentStorageUsage{}, &model.OfficialAsset{}, &model.OfficialAssetImport{}, &model.OfficialAssetRecommendation{},
	}
	if err := db.Migrator().DropTable(newTables...); err != nil {
		t.Fatal(err)
	}
	for _, change := range []struct {
		entity any
		fields []string
	}{
		{&model.ModelChannel{}, []string{"WebsiteID"}},
		{&model.DramaProduction{}, []string{"DraftJSON"}},
		{&model.OAuthState{}, []string{"Purpose", "ClientID", "ProfileJSON"}},
		{&model.ChannelModelPriceTier{}, []string{"ImagePricing", "CostImagePricing"}},
		{&model.LogicalModel{}, []string{"ImagePricing"}},
		{&model.BillingOrder{}, []string{"ImagePricing", "CostImagePricing", "ImageUsage", "ImageInputImages", "ImageMaxOutputImages"}},
	} {
		for _, field := range change.fields {
			if err := db.Migrator().DropColumn(change.entity, field); err != nil {
				t.Fatalf("restore dev v91 %T.%s: %v", change.entity, field, err)
			}
		}
	}
	design := model.DesignDocument{ID: "dev-design", UserID: "dev-user", Title: "保留设计稿", Revision: 7, DocJSON: `{"pages":[{"id":"page-1"}]}`}
	preferences := model.CreationPreferences{UserID: "dev-user", ValueJSON: `{"style":"custom"}`, UpdatedAt: stamp}
	session := model.AgentSession{ID: "dev-session", UserID: "dev-user", Title: "首页对话", Surface: "home", Revision: 3, CheckpointJSON: `{"phase":"done"}`}
	receipt := model.CloudAgentReceipt{RunID: "dev-run", Kind: "tool", OperationKey: "saved", UserID: "dev-user", Name: "save", Status: "completed", InputSHA256: "digest", Content: "existing receipt"}
	for _, row := range []any{&design, &preferences, &session, &receipt} {
		if err := db.Create(row).Error; err != nil {
			t.Fatal(err)
		}
		if err := db.First(row).Error; err != nil {
			t.Fatal(err)
		}
	}
	for range 2 {
		if err := MigrateSchema(db); err != nil {
			t.Fatalf("upgrade deployed dev v91: %v", err)
		}
	}
	after := readV185MigrationLedger(t, db)
	if len(after) != int(CurrentSchemaVersion) || !reflect.DeepEqual(before, after[:len(before)]) {
		t.Fatal("upgrade changed deployed dev migration identities or timestamps")
	}
	for _, entity := range newTables {
		if !db.Migrator().HasTable(entity) {
			t.Fatalf("new migration did not create %T", entity)
		}
	}
	for _, row := range []any{&design, &preferences, &session, &receipt} {
		actual := reflect.New(reflect.TypeOf(row).Elem()).Interface()
		if err := db.First(actual).Error; err != nil {
			t.Fatal(err)
		}
		if !reflect.DeepEqual(row, actual) {
			t.Fatalf("upgrade changed dev business data %T", row)
		}
	}
	requireV185SchemaReady(t, db)
}

func TestV185UpgradeNormalizesFullUpstream105LedgerWithoutReapplying(t *testing.T) {
	db := openV185MigrationTestDB(t)
	stamp := time.Date(2026, 11, 16, 12, 0, 0, 0, time.UTC)
	for _, item := range schemaMigrations {
		// These three identities belong exclusively to the dev deployment.
		if item.version == 44 || item.version == 60 || item.version == 61 {
			continue
		}
		if err := item.apply(db); err != nil {
			t.Fatalf("seed upstream %s: %v", item.name, err)
		}
		version := item.version
		if version >= 62 {
			version -= 2
		}
		if err := db.Create(&schemaMigration{Version: version, Name: item.name, Checksum: item.checksum, AppliedAt: stamp}).Error; err != nil {
			t.Fatal(err)
		}
	}
	if err := db.AutoMigrate(&yingceSchemaMigration{}); err != nil {
		t.Fatal(err)
	}
	for _, item := range yingceSchemaMigrations {
		if err := item.apply(db); err != nil {
			t.Fatal(err)
		}
		if err := db.Create(&yingceSchemaMigration{Version: item.version, Name: item.name, Checksum: item.checksum, AppliedAt: stamp}).Error; err != nil {
			t.Fatal(err)
		}
	}
	if err := db.Migrator().DropTable(&model.DesignDocument{}, &model.CreationPreferences{}, &model.AgentSession{}, &model.CloudAgentReceipt{}); err != nil {
		t.Fatal(err)
	}
	before := readV185MigrationLedger(t, db)
	var officialBefore []yingceSchemaMigration
	if err := db.Order("version").Find(&officialBefore).Error; err != nil {
		t.Fatal(err)
	}
	// A configured MCP connection proves the already applied tenant-boundary
	// migration is not rerun during renumbering (it would disable the row).
	connection := model.MCPConnection{ID: "upstream-connection", UserID: "user", Scope: "user", Name: "Configured", Enabled: true, Revision: 9, AllowedToolsJSON: `["read"]`}
	if err := db.Create(&connection).Error; err != nil {
		t.Fatal(err)
	}
	if err := db.First(&connection, "id = ?", connection.ID).Error; err != nil {
		t.Fatal(err)
	}
	for range 2 {
		if err := MigrateSchema(db); err != nil {
			t.Fatalf("normalize upstream v105: %v", err)
		}
	}
	for _, previous := range before {
		if previous.Version >= 60 {
			previous.Version += 2
		}
		var actual schemaMigration
		if err := db.First(&actual, "version = ?", previous.Version).Error; err != nil {
			t.Fatal(err)
		}
		if !reflect.DeepEqual(previous, actual) {
			t.Fatalf("upstream ledger identity/timestamp changed: before=%+v after=%+v", previous, actual)
		}
	}
	var officialAfter []yingceSchemaMigration
	if err := db.Order("version").Find(&officialAfter).Error; err != nil {
		t.Fatal(err)
	}
	if !reflect.DeepEqual(officialBefore, officialAfter) {
		t.Fatal("upstream official migration ledger changed")
	}
	var stored model.MCPConnection
	if err := db.First(&stored, "id = ?", connection.ID).Error; err != nil || !reflect.DeepEqual(connection, stored) {
		t.Fatalf("already applied upstream migration reran: err=%v", err)
	}
	for _, entity := range []any{&model.DesignDocument{}, &model.CreationPreferences{}, &model.AgentSession{}, &model.CloudAgentReceipt{}} {
		if !db.Migrator().HasTable(entity) {
			t.Fatalf("missing dev table after upstream upgrade: %T", entity)
		}
	}
	requireV185SchemaReady(t, db)
}

func TestV185LedgerNormalizationRejectsConflictsAtomically(t *testing.T) {
	for _, scenario := range []string{"checksum", "occupied-target"} {
		t.Run(scenario, func(t *testing.T) {
			db := openV185MigrationTestDB(t)
			stamp := time.Date(2026, 11, 16, 12, 0, 0, 0, time.UTC)
			rows := []schemaMigration{
				{Version: 104, Name: "agent_storage_limits", Checksum: "sha256:agent-storage-limits-v104", AppliedAt: stamp},
				{Version: 105, Name: "image_usage_billing", Checksum: "sha256:image-usage-billing-v105", AppliedAt: stamp},
			}
			wantError := "校验和"
			if scenario == "checksum" {
				rows[0].Checksum = "wrong"
			} else {
				rows = append(rows, schemaMigration{Version: 106, Name: "foreign_migration", Checksum: "foreign", AppliedAt: stamp})
				wantError = "占用"
			}
			if err := db.Create(&rows).Error; err != nil {
				t.Fatal(err)
			}
			before := readV185MigrationLedger(t, db)
			if err := MigrateSchema(db); err == nil || !strings.Contains(err.Error(), wantError) {
				t.Fatalf("conflicting upstream ledger accepted: %v", err)
			}
			if after := readV185MigrationLedger(t, db); !reflect.DeepEqual(before, after) {
				t.Fatal("failure partially renumbered the upstream ledger")
			}
		})
	}
}
