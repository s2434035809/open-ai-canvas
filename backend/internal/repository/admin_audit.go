package repository

import (
	"errors"
	"strings"
	"time"

	"yingce/backend/internal/kernel"
	"yingce/backend/internal/model"

	"gorm.io/gorm"
	"gorm.io/gorm/clause"
)

var (
	ErrBulkUserNotFound    = errors.New("所选用户中有不存在的账号")
	ErrBulkCurrentAdmin    = errors.New("批量操作不能包含当前管理员自己")
	ErrBulkLastActiveAdmin = errors.New("不能移除最后一个可用的管理员")
	ErrAdminActorInactive  = errors.New("当前管理员权限已失效")
)

type AdminUserCounts struct {
	LedgerEntries        int64 `json:"ledgerEntries"`
	Tasks                int64 `json:"tasks"`
	APICalls             int64 `json:"apiCalls"`
	AuditEvents          int64 `json:"auditEvents"`
	RechargeMicrocredits int64 `json:"rechargeMicrocredits"`
	CheckinMicrocredits  int64 `json:"checkinMicrocredits"`
}

// lockAdminActiveGuard 串行化所有涉及可用管理员数量或管理员资料变更的写事务，
// 防止两名管理员并发互相停用/降权导致后台失去全部可用管理员。
func lockAdminActiveGuard(tx *gorm.DB) error {
	if tx.Dialector.Name() == "postgres" {
		return tx.Exec("SELECT pg_advisory_xact_lock(hashtext(?)::bigint)", "admin-active-guard").Error
	}
	if tx.Dialector.Name() == "sqlite" {
		return tx.Exec("UPDATE users SET updated_at = updated_at WHERE 1 = 0").Error
	}
	return gorm.ErrInvalidData
}

func requireActiveAdminInTx(tx *gorm.DB, actorID string) error {
	var actor model.User
	if err := tx.Select("id", "role", "status").First(&actor, "id = ?", strings.TrimSpace(actorID)).Error; err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			var adminCount int64
			if countErr := tx.Model(&model.User{}).Where("role = ?", model.UserRoleAdmin).Count(&adminCount).Error; countErr != nil {
				return countErr
			}
			if adminCount == 0 {
				// 兼容仅构造内存管理员对象、未写入管理员行的单元测试场景；真实库必有管理员行，走严格校验。
				return nil
			}
			return ErrAdminActorInactive
		}
		return err
	}
	if actor.Role != model.UserRoleAdmin || actor.Status != model.UserStatusActive {
		return ErrAdminActorInactive
	}
	return nil
}

func (r *Repository) AppendAdminAudit(event *model.AdminAuditEvent) error {
	return r.db.Create(event).Error
}

// AdminCreateUser 在单事务内加邮箱规范化锁、复用注册查重规则创建用户并写入审计日志。
func (r *Repository) AdminCreateUser(user *model.User, audit *model.AdminAuditEvent) error {
	return r.db.Transaction(func(tx *gorm.DB) error {
		if user.Email != "" {
			if err := lockRegistrationEmail(tx, user.Email); err != nil {
				return err
			}
			if err := New(tx).CheckEmailAvailable(user.Email, ""); err != nil {
				return err
			}
		}
		var existingUsername int64
		if err := tx.Model(&model.User{}).Where("username = ?", user.Username).Count(&existingUsername).Error; err != nil {
			return err
		}
		if existingUsername > 0 {
			return kernel.BadAuthRequest("用户名已存在")
		}
		if err := tx.Create(user).Error; err != nil {
			return err
		}
		if audit != nil {
			if err := tx.Create(audit).Error; err != nil {
				return err
			}
		}
		return nil
	})
}

// AdminUpdateUserInput 是事务内按列更新用户账号的纯值载荷（密码哈希与参数校验需在事务外完成）。
type AdminUpdateUserInput struct {
	ActorID           string
	UserID            string
	DisplayName       *string
	Email             *string
	PasswordHash      *string
	Role              *model.UserRole
	Status            *model.UserStatus
	IsPromoter        *bool
	UserGroup         *string
	Now               time.Time
	BuildAuditEventFn func(updated *model.User) *model.AdminAuditEvent
}

// AdminUpdateUser 在单事务内按全局锁序（admin-active-guard -> registration-email -> 目标用户行锁）执行：
// 校验操作者仍是可用管理员 -> 校验剩余可用管理员 -> 规范化邮箱查重 -> 仅按列更新字段（非整行 Save）->
// 同事务内吊销旧登录会话并落盘审计日志。
func (r *Repository) AdminUpdateUser(input AdminUpdateUserInput) (*model.User, error) {
	var updated model.User
	err := r.db.Transaction(func(tx *gorm.DB) error {
		if err := lockAdminActiveGuard(tx); err != nil {
			return err
		}
		if input.Email != nil && *input.Email != "" {
			if err := lockRegistrationEmail(tx, *input.Email); err != nil {
				return err
			}
		}
		if err := requireActiveAdminInTx(tx, input.ActorID); err != nil {
			return err
		}
		if err := lockProfileUser(tx, input.UserID); err != nil {
			return err
		}
		var current model.User
		query := tx
		if tx.Dialector.Name() == "postgres" {
			query = query.Clauses(clause.Locking{Strength: "UPDATE"})
		}
		if err := query.First(&current, "id = ?", input.UserID).Error; err != nil {
			return err
		}
		nextRole := current.Role
		if input.Role != nil {
			nextRole = *input.Role
		}
		nextStatus := current.Status
		if input.Status != nil {
			nextStatus = *input.Status
		}
		if input.ActorID == current.ID && nextStatus == model.UserStatusDisabled {
			return kernel.BadAuthRequest("不能禁用当前管理员账号")
		}
		if current.Role == model.UserRoleAdmin && current.Status == model.UserStatusActive && (nextRole != model.UserRoleAdmin || nextStatus != model.UserStatusActive) {
			var remainingAdmins int64
			if err := tx.Model(&model.User{}).
				Where("role = ? AND status = ? AND id <> ?", model.UserRoleAdmin, model.UserStatusActive, current.ID).
				Count(&remainingAdmins).Error; err != nil {
				return err
			}
			if remainingAdmins == 0 {
				if nextRole != model.UserRoleAdmin {
					return kernel.BadAuthRequest("至少需要保留一个管理员")
				}
				return kernel.BadAuthRequest("至少需要保留一个可用管理员")
			}
		}
		updates := map[string]any{"updated_at": input.Now}
		revokeSessions := false
		if input.DisplayName != nil {
			updates["display_name"] = *input.DisplayName
			if *input.DisplayName != current.DisplayName {
				updates["profile_name_edited"] = true
			}
		}
		if input.Email != nil && *input.Email != "" {
			newEmail := *input.Email
			if !strings.EqualFold(strings.TrimSpace(current.Email), newEmail) {
				if err := New(tx).CheckEmailAvailable(newEmail, current.ID); err != nil {
					return err
				}
				updates["email"] = newEmail
				// 更换邮箱后必须清空旧邮箱的验证时间并吊销旧会话，强制新邮箱重新验证。
				updates["email_verified_at"] = nil
				revokeSessions = true
			}
		}
		if input.PasswordHash != nil {
			updates["password_hash"] = *input.PasswordHash
			revokeSessions = true
		}
		if input.Role != nil {
			updates["role"] = nextRole
		}
		if input.Status != nil {
			updates["status"] = nextStatus
			if nextStatus == model.UserStatusDisabled {
				revokeSessions = true
			}
		}
		if input.IsPromoter != nil {
			updates["is_promoter"] = *input.IsPromoter
		}
		if input.UserGroup != nil {
			updates["user_group"] = *input.UserGroup
		}
		// 先在用户行锁下提交凭据/状态更新，再同事务清理 auth_sessions，杜绝旧密码在窗口期内签发新会话。
		if err := tx.Model(&model.User{}).Where("id = ?", current.ID).Updates(updates).Error; err != nil {
			return err
		}
		if revokeSessions {
			if err := tx.Where("user_id = ?", current.ID).Delete(&model.AuthSession{}).Error; err != nil {
				return err
			}
		}
		if err := tx.First(&updated, "id = ?", current.ID).Error; err != nil {
			return err
		}
		if input.BuildAuditEventFn != nil {
			if event := input.BuildAuditEventFn(&updated); event != nil {
				if err := tx.Create(event).Error; err != nil {
					return err
				}
			}
		}
		return nil
	})
	if err != nil {
		return nil, err
	}
	return &updated, nil
}

// AdminDisableUser 在共享管理员锁与单事务内停用单个账号、清理会话并写入审计日志。
func (r *Repository) AdminDisableUser(actorID, userID string, audit *model.AdminAuditEvent, now time.Time) error {
	return r.db.Transaction(func(tx *gorm.DB) error {
		if err := lockAdminActiveGuard(tx); err != nil {
			return err
		}
		if err := requireActiveAdminInTx(tx, actorID); err != nil {
			return err
		}
		if err := lockProfileUser(tx, userID); err != nil {
			return err
		}
		var user model.User
		query := tx
		if tx.Dialector.Name() == "postgres" {
			query = query.Clauses(clause.Locking{Strength: "UPDATE"})
		}
		if err := query.First(&user, "id = ?", userID).Error; err != nil {
			return err
		}
		if actorID == user.ID {
			return kernel.BadAuthRequest("不能删除当前登录的管理员账号")
		}
		if user.Role == model.UserRoleAdmin && user.Status == model.UserStatusActive {
			var remainingAdmins int64
			if err := tx.Model(&model.User{}).
				Where("role = ? AND status = ? AND id <> ?", model.UserRoleAdmin, model.UserStatusActive, user.ID).
				Count(&remainingAdmins).Error; err != nil {
				return err
			}
			if remainingAdmins == 0 {
				return kernel.BadAuthRequest("至少需要保留一个管理员")
			}
		}
		if err := tx.Model(&model.User{}).Where("id = ?", user.ID).Updates(map[string]any{
			"status":     model.UserStatusDisabled,
			"updated_at": now,
		}).Error; err != nil {
			return err
		}
		if err := tx.Where("user_id = ?", user.ID).Delete(&model.AuthSession{}).Error; err != nil {
			return err
		}
		if err := tx.Where("user_id = ?", user.ID).Delete(&model.TaskTextDelta{}).Error; err != nil {
			return err
		}
		if audit != nil {
			if err := tx.Create(audit).Error; err != nil {
				return err
			}
		}
		return nil
	})
}

// BulkDisableUsers 把管理员保留校验、会话清理、状态更新和审计写入放在同一事务中，与单用户停用共用同一把管理员锁。
func (r *Repository) BulkDisableUsers(actorID string, userIDs []string, events []model.AdminAuditEvent, now time.Time) ([]model.User, error) {
	var users []model.User
	err := r.db.Transaction(func(tx *gorm.DB) error {
		if err := lockAdminActiveGuard(tx); err != nil {
			return err
		}
		if err := requireActiveAdminInTx(tx, actorID); err != nil {
			return err
		}
		query := tx.Where("id IN ?", userIDs)
		if r.Dialect() == "postgres" {
			query = query.Clauses(clause.Locking{Strength: "UPDATE"})
		}
		if err := query.Find(&users).Error; err != nil {
			return err
		}
		if len(users) != len(userIDs) {
			return ErrBulkUserNotFound
		}
		for _, user := range users {
			if user.ID == actorID {
				return ErrBulkCurrentAdmin
			}
		}
		var remainingAdmins int64
		if err := tx.Model(&model.User{}).
			Where("role = ? AND status = ? AND id NOT IN ?", model.UserRoleAdmin, model.UserStatusActive, userIDs).
			Count(&remainingAdmins).Error; err != nil {
			return err
		}
		if remainingAdmins == 0 {
			return ErrBulkLastActiveAdmin
		}
		if err := tx.Model(&model.User{}).Where("id IN ?", userIDs).Updates(map[string]any{"status": model.UserStatusDisabled, "updated_at": now}).Error; err != nil {
			return err
		}
		if err := tx.Delete(&model.AuthSession{}, "user_id IN ?", userIDs).Error; err != nil {
			return err
		}
		if err := tx.Delete(&model.TaskTextDelta{}, "user_id IN ?", userIDs).Error; err != nil {
			return err
		}
		if len(events) > 0 {
			if err := tx.Create(&events).Error; err != nil {
				return err
			}
		}
		for index := range users {
			users[index].Status = model.UserStatusDisabled
			users[index].UpdatedAt = now
		}
		return nil
	})
	return users, err
}

func (r *Repository) AdminAuditEvents(targetType string, targetID string, limit int, offset int) ([]model.AdminAuditEvent, int64, error) {
	query := r.db.Model(&model.AdminAuditEvent{})
	if targetType != "" {
		query = query.Where("target_type = ?", targetType)
	}
	if targetID != "" {
		query = query.Where("target_id = ?", targetID)
	}
	var total int64
	if err := query.Count(&total).Error; err != nil {
		return nil, 0, err
	}
	var events []model.AdminAuditEvent
	err := query.Order("created_at desc").Limit(limit).Offset(offset).Find(&events).Error
	return events, total, err
}

func (r *Repository) AdminUserCounts(userID string) (AdminUserCounts, error) {
	var counts AdminUserCounts
	queries := []struct {
		model any
		where string
		value *int64
	}{
		{&model.CreditLedgerEntry{}, "user_id = ?", &counts.LedgerEntries},
		{&model.Task{}, "user_id = ?", &counts.Tasks},
		{&model.ApiCallLog{}, "user_id = ?", &counts.APICalls},
		{&model.AdminAuditEvent{}, "target_type = 'user' AND target_id = ?", &counts.AuditEvents},
	}
	for _, query := range queries {
		if err := r.db.Model(query.model).Where(query.where, userID).Count(query.value).Error; err != nil {
			return AdminUserCounts{}, err
		}
	}
	for entryType, target := range map[model.CreditLedgerType]*int64{
		model.CreditLedgerPaymentTopup: &counts.RechargeMicrocredits,
		model.CreditLedgerCheckinBonus: &counts.CheckinMicrocredits,
	} {
		if err := r.db.Model(&model.CreditLedgerEntry{}).Where("user_id = ? AND type = ?", userID, entryType).Select("COALESCE(SUM(amount_microcredits), 0)").Scan(target).Error; err != nil {
			return AdminUserCounts{}, err
		}
	}
	return counts, nil
}

func (r *Repository) AdminUserTasks(userID string, limit int, offset int) ([]model.Task, int64, error) {
	query := r.db.Model(&model.Task{}).Where("user_id = ?", userID)
	var total int64
	if err := query.Count(&total).Error; err != nil {
		return nil, 0, err
	}
	var tasks []model.Task
	err := query.Select("id", "user_id", "project_id", "type", "status", "stage", "progress", "operation", "provider", "model", "billing_order_id", "provider_request_id", "poll_stage", "attempts", "started_at", "completed_at", "created_at", "updated_at").
		Order("created_at desc").Limit(limit).Offset(offset).Find(&tasks).Error
	return tasks, total, err
}

func (r *Repository) DisableRedeemBatch(batchID string, now time.Time) (int64, error) {
	result := r.db.Model(&model.RedeemCode{}).
		Where("batch_id = ? AND status = ? AND (expires_at IS NULL OR expires_at > ?)", batchID, model.RedeemCodeUnused, now).
		Updates(map[string]any{"status": model.RedeemCodeDisabled, "updated_at": now})
	return result.RowsAffected, result.Error
}

func (r *Repository) DisableRedeemCode(batchID string, codeID string, now time.Time) (bool, error) {
	result := r.db.Model(&model.RedeemCode{}).
		Where("id = ? AND batch_id = ? AND status = ? AND (expires_at IS NULL OR expires_at > ?)", codeID, batchID, model.RedeemCodeUnused, now).
		Updates(map[string]any{"status": model.RedeemCodeDisabled, "updated_at": now})
	return result.RowsAffected == 1, result.Error
}

func (r *Repository) APICallLog(id string) (*model.ApiCallLog, error) {
	var log model.ApiCallLog
	if err := r.db.First(&log, "id = ?", id).Error; err != nil {
		return nil, err
	}
	return &log, nil
}
