package main

import (
	"strings"
	"testing"
)

func TestValidateTargetTablesAllowsBothMigrationLedgers(t *testing.T) {
	var tables []string
	for _, item := range migrations() {
		tables = append(tables, item.name)
	}
	tables = append(tables, "schema_migrations", "yingce_schema_migrations")
	if err := validateTargetTableNames(tables); err != nil {
		t.Fatalf("valid migrated target rejected: %v", err)
	}
	if err := validateTargetTableNames(append(tables, "unexpected_table")); err == nil || !strings.Contains(err.Error(), "unexpected_table") {
		t.Fatalf("unrelated table must remain rejected: %v", err)
	}
	var missingOfficial []string
	for _, table := range tables {
		if table != "official_asset_recommendations" {
			missingOfficial = append(missingOfficial, table)
		}
	}
	if err := validateTargetTableNames(missingOfficial); err == nil || !strings.Contains(err.Error(), "official_asset_recommendations") {
		t.Fatalf("missing official business table accepted: %v", err)
	}
}
