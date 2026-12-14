package database

import (
	"fmt"

	"gorm.io/gorm"
	"yingce/backend/internal/model"
)

// MigrateVideoReplicationAndClip creates the video replication and shop clip tables
// idempotently without modifying the shared schema_migrations ledger.
func MigrateVideoReplicationAndClip(db *gorm.DB) error {
	if db == nil {
		return nil
	}
	return db.Transaction(func(tx *gorm.DB) error {
		if tx.Dialector.Name() == "postgres" {
			for _, q := range []string{"SET LOCAL lock_timeout='3s'", "SET LOCAL statement_timeout='30s'"} {
				if err := tx.Exec(q).Error; err != nil {
					return err
				}
			}
			if err := tx.Exec("SELECT pg_advisory_xact_lock(?)", postgresSchemaMigrationLockID).Error; err != nil {
				return err
			}
		}
		models := []any{
			&model.VideoReplicationProject{},
			&model.VideoReplicationAsset{},
			&model.VideoReplicationShotRun{},
			&model.VideoReplicationOutput{},
			&model.ShopClipProject{},
			&model.ShopClipResource{},
			&model.ShopClipAttempt{},
		}
		if err := tx.AutoMigrate(models...); err != nil {
			return fmt.Errorf("migrate video replication & shop clip schema: %w", err)
		}
		return nil
	})
}
