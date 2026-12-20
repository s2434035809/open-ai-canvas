package app

import (
	"context"
	"encoding/json"
	"errors"
	"math/rand/v2"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"time"

	"gorm.io/gorm"

	"yingce/backend/internal/model"
	"yingce/backend/internal/protocol"
	"yingce/backend/internal/repository"
)

// Recovery is keyed by the task, not a second generation or billing order.
type mediaCheckpoint struct {
	Mode           string                `json:"mode"`
	Items          []mediaCheckpointItem `json:"items"`
	StartedAt      time.Time             `json:"startedAt"`
	Attempts       int                   `json:"attempts"`
	ManualAttempts int                   `json:"manualAttempts"`
	LastManualAt   time.Time             `json:"lastManualAt"`
	// ProviderConfig 保留结果下载所需的渠道快照。任务完成时 input_json 会清洗
	// config，若检查点不保存它，重启或后台保存只能拿空配置直连，临时链接一过
	// 期就永久丢失。整个检查点由 encryptSettingSecret 加密存储。
	ProviderConfig *mediaDownloadConfig `json:"providerConfig,omitempty"`
	// RefundedBilling 是管理员恢复已退款订单时的计费决定：charge 补扣，waive 免除。
	// 为空时，已退款订单交付成功后也不会自动补扣。
	RefundedBilling string `json:"refundedBilling,omitempty"`
}

// mediaDownloadConfig 是下载上游结果所需的最小渠道配置，不含生成参数。
type mediaDownloadConfig struct {
	ChannelID       string           `json:"channelId,omitempty"`
	ChannelModelKey string           `json:"channelModelKey,omitempty"`
	Model           string           `json:"model,omitempty"`
	APIFormat       string           `json:"apiFormat,omitempty"`
	InterfaceType   string           `json:"interfaceType,omitempty"`
	BaseURL         string           `json:"baseUrl,omitempty"`
	APIKey          string           `json:"apiKey,omitempty"`
	SecretKey       string           `json:"secretKey,omitempty"`
	Headers         []OutboundHeader `json:"headers,omitempty"`
}

func mediaDownloadConfigFromProvider(config providerConfig) *mediaDownloadConfig {
	if !mediaDownloadConfigPresent(config) {
		return nil
	}
	return &mediaDownloadConfig{
		ChannelID:       config.ChannelID,
		ChannelModelKey: config.ChannelModelKey,
		Model:           config.Model,
		APIFormat:       config.APIFormat,
		InterfaceType:   config.InterfaceType,
		BaseURL:         config.BaseURL,
		APIKey:          config.APIKey,
		SecretKey:       config.SecretKey,
		Headers:         config.Headers,
	}
}

func (config *mediaDownloadConfig) providerConfig() providerConfig {
	if config == nil {
		return providerConfig{}
	}
	return providerConfig{
		ChannelID:       config.ChannelID,
		ChannelModelKey: config.ChannelModelKey,
		Model:           config.Model,
		APIFormat:       config.APIFormat,
		InterfaceType:   config.InterfaceType,
		BaseURL:         config.BaseURL,
		APIKey:          config.APIKey,
		SecretKey:       config.SecretKey,
		Headers:         config.Headers,
	}
}

func mediaDownloadConfigPresent(config providerConfig) bool {
	return strings.TrimSpace(config.ChannelID) != "" || strings.TrimSpace(config.BaseURL) != ""
}

const (
	refundedBillingCharge = "charge"
	refundedBillingWaive  = "waive"
)

type mediaCheckpointItem struct {
	Reference  protocol.MediaReference `json:"reference"`
	TempName   string                  `json:"tempName,omitempty"`
	MIMEType   string                  `json:"mimeType,omitempty"`
	ResourceID string                  `json:"resourceId,omitempty"`
}

type mediaRecoveryError struct {
	stage     string
	retryable bool
	cause     error
}
type mediaExecutionTaskKey struct{}

func (e *mediaRecoveryError) Error() string {
	var expired mediaResultExpiredError
	if errors.As(e.cause, &expired) {
		return expired.Error()
	}
	return "作品已生成，但保存未完成：" + mediaStageLabel(e.stage)
}
func (e *mediaRecoveryError) Unwrap() error { return e.cause }

var mediaRecoverySlots = make(chan struct{}, 2)
var mediaRecoveryDelays = []time.Duration{15 * time.Second, time.Minute, 3 * time.Minute, 10 * time.Minute}

func mediaCheckpointItemLimit(mode string) int {
	if mode == "image" {
		return 128
	}
	return 32
}

func mediaStageLabel(stage string) string {
	switch stage {
	case "download":
		return "下载结果失败"
	case "upload":
		return "上传 OSS 失败"
	case "local_save":
		return "保存本地文件失败"
	case "register":
		return "登记作品失败"
	case "local_fallback":
		return "本地兜底保存失败"
	case "offload":
		return "同步对象存储失败"
	default:
		return "记录恢复信息失败"
	}
}

func (s *Service) decodeMediaCheckpoint(task *model.Task) (*mediaCheckpoint, error) {
	plain, err := s.decryptSettingSecret(task.MediaRecoveryJSON)
	if err != nil {
		return nil, err
	}
	var checkpoint mediaCheckpoint
	if err := json.Unmarshal([]byte(plain), &checkpoint); err != nil {
		return nil, err
	}
	if len(checkpoint.Items) == 0 || len(checkpoint.Items) > mediaCheckpointItemLimit(checkpoint.Mode) || (checkpoint.Mode != "image" && checkpoint.Mode != "video" && checkpoint.Mode != "audio") {
		return nil, errors.New("作品恢复信息无效")
	}
	return &checkpoint, nil
}

func (s *Service) saveMediaCheckpoint(task *model.Task, checkpoint *mediaCheckpoint, stage string) error {
	data, err := json.Marshal(checkpoint)
	if err != nil {
		return err
	}
	encoded, err := s.encryptSettingSecret(string(data))
	if err != nil {
		return err
	}
	return s.repo.SaveTaskMediaCheckpoint(task, encoded, stage)
}

func recoverProtocolMedia(ctx context.Context, config providerConfig, mode string, references []protocol.MediaReference) (map[string]interface{}, bool, error) {
	metadata, ok := ctx.Value(providerAnalyticsKey{}).(providerAnalyticsContext)
	if !ok || metadata.Service == nil || metadata.TaskID == "" {
		return nil, false, nil
	}
	s := metadata.Service
	executing, ok := ctx.Value(mediaExecutionTaskKey{}).(model.Task)
	if !ok {
		return nil, false, nil
	}
	task := &executing
	var err error
	// Manual video queries retain their existing recovery lease and completion path.
	if task.Status != model.TaskStatusRunning {
		return nil, false, nil
	}
	if len(references) == 0 || len(references) > mediaCheckpointItemLimit(mode) {
		return nil, true, &mediaRecoveryError{stage: "checkpoint", cause: errors.New("生成结果数量超过恢复限制")}
	}
	if task.MediaRecoveryJSON != "" {
		result, err := s.resumeTaskMedia(ctx, task)
		return result, true, err
	}
	if !mediaDownloadConfigPresent(config) {
		resolved, resolveErr := s.resolveTaskMediaConfig(task)
		if resolveErr != nil {
			return nil, true, &mediaRecoveryError{stage: "checkpoint", cause: resolveErr}
		}
		config = resolved
	}
	checkpoint := &mediaCheckpoint{Mode: mode, StartedAt: time.Now()}
	checkpoint.ProviderConfig = mediaDownloadConfigFromProvider(config)
	for _, reference := range references {
		if len(reference.URL) > 16_384 {
			return nil, true, &mediaRecoveryError{stage: "checkpoint", cause: errors.New("上游媒体地址过长")}
		}
		item := mediaCheckpointItem{Reference: protocol.MediaReference{URL: reference.URL, MIMEType: reference.MIMEType, Name: reference.Name, Order: reference.Order, Metadata: reference.Metadata}}
		// Inline bytes are staged, never stored as a large base64 DB checkpoint.
		if reference.DataURL != "" && (mode != "image" || reference.URL == "") {
			mimeType, data, decodeErr := decodeProviderDataURL(reference.DataURL)
			if decodeErr != nil {
				return nil, true, &mediaRecoveryError{stage: "checkpoint", cause: decodeErr}
			}
			policy, policyErr := s.RuntimePolicy()
			if policyErr != nil {
				return nil, true, &mediaRecoveryError{stage: "checkpoint", cause: policyErr}
			}
			if int64(len(data)) > min(megabytes(policy.Resource.GeneratedFileMB), mediaStagingBudget) || !strings.HasPrefix(mimeType, mode+"/") {
				return nil, true, &mediaRecoveryError{stage: "checkpoint", cause: errors.New("生成文件类型或大小不符合限制")}
			}
			item.TempName, err = s.stageInlineMedia(data)
			if err != nil {
				return nil, true, &mediaRecoveryError{stage: "checkpoint", cause: err}
			}
			item.MIMEType = mimeType
			item.Reference.DataURL = ""
		}
		checkpoint.Items = append(checkpoint.Items, item)
	}
	if err := s.saveMediaCheckpoint(task, checkpoint, "download"); err != nil {
		return nil, true, &mediaRecoveryError{stage: "checkpoint", cause: err}
	}
	result, err := s.materializeTaskMedia(ctx, task, config, checkpoint)
	return result, true, err
}

func (s *Service) resumeTaskMedia(ctx context.Context, task *model.Task) (map[string]interface{}, error) {
	checkpoint, err := s.decodeMediaCheckpoint(task)
	if err != nil {
		return nil, &mediaRecoveryError{stage: "checkpoint", cause: err}
	}
	raw, err := s.decryptTaskInputJSON(task.InputJSON)
	if err != nil {
		return nil, &mediaRecoveryError{stage: "checkpoint", cause: err}
	}
	var input canvasGenerationInput
	if strings.TrimSpace(raw) != "" {
		if err := json.Unmarshal([]byte(raw), &input); err != nil && checkpoint.ProviderConfig == nil {
			return nil, &mediaRecoveryError{stage: "checkpoint", cause: err}
		}
	}
	config := s.checkpointMediaConfig(checkpoint)
	if !mediaDownloadConfigPresent(config) {
		config, err = s.resolveTaskMediaConfig(task)
		if err != nil {
			return nil, &mediaRecoveryError{stage: "checkpoint", cause: err}
		}
	}
	return s.materializeTaskMedia(withProviderAnalytics(ctx, s, *task), task, config, checkpoint)
}

// resolveTaskMediaConfig 恢复结果下载配置：优先任务输入中的渠道，其次检查点，
// 最后从 create 请求日志回溯渠道。任务完成后 input_json 已清洗 config，
// 只有后两条路径能避免空配置直连。
func (s *Service) resolveTaskMediaConfig(task *model.Task) (providerConfig, error) {
	raw, err := s.decryptTaskInputJSON(task.InputJSON)
	if err != nil {
		return providerConfig{}, err
	}
	var input canvasGenerationInput
	if strings.TrimSpace(raw) != "" {
		if err := json.Unmarshal([]byte(raw), &input); err != nil {
			return providerConfig{}, err
		}
	}
	if mediaDownloadConfigPresent(input.Config) {
		resolved, err := s.resolveProviderConfig(input.Config, task)
		if err != nil {
			return providerConfig{}, err
		}
		return resolved, nil
	}
	if task.MediaRecoveryJSON != "" {
		if checkpoint, err := s.decodeMediaCheckpoint(task); err == nil {
			if config := s.checkpointMediaConfig(checkpoint, task); mediaDownloadConfigPresent(config) {
				return config, nil
			}
		}
	}
	call, err := s.repo.CreateAPICallForTask(task.ID)
	if err != nil {
		return providerConfig{}, err
	}
	if strings.TrimSpace(call.ChannelID) == "" {
		// 没有系统渠道的任务本来就可能返回公开直链，允许直连下载。
		return providerConfig{}, nil
	}
	config := providerConfig{ChannelID: call.ChannelID, Model: firstNonEmpty(call.Model, task.Model), APIFormat: call.APIFormat}
	resolved, err := s.resolveProviderConfig(config, task)
	if err != nil {
		return providerConfig{}, err
	}
	return resolved, nil
}

// checkpointMediaConfig 优先用渠道当前配置刷新凭据；渠道已停用时退回加密快照，
// 已生成的作品仍应能完成保存。
func (s *Service) checkpointMediaConfig(checkpoint *mediaCheckpoint, tasks ...*model.Task) providerConfig {
	if checkpoint == nil || checkpoint.ProviderConfig == nil {
		return providerConfig{}
	}
	snapshot := checkpoint.ProviderConfig.providerConfig()
	if !mediaDownloadConfigPresent(snapshot) {
		return providerConfig{}
	}
	var task *model.Task
	if len(tasks) > 0 {
		task = tasks[0]
	}
	if resolved, err := s.resolveProviderConfig(snapshot, task); err == nil {
		return resolved
	}
	return snapshot
}

func (s *Service) materializeTaskMedia(ctx context.Context, task *model.Task, config providerConfig, checkpoint *mediaCheckpoint) (result map[string]interface{}, err error) {
	defer func() {
		var failure *mediaRecoveryError
		if err != nil && !errors.As(err, &failure) {
			err = &mediaRecoveryError{stage: task.MediaStage, cause: err}
		}
	}()
	hasStorageSlot := false
	defer func() {
		if hasStorageSlot {
			<-mediaRecoverySlots
		}
	}()
	if _, err := s.mediaTaskProject(task); err != nil {
		return nil, &mediaRecoveryError{stage: "register", cause: err}
	}
	items := make([]interface{}, 0, len(checkpoint.Items))
	for index := range checkpoint.Items {
		item := &checkpoint.Items[index]
		if err := ctx.Err(); err != nil {
			return nil, &mediaRecoveryError{stage: task.MediaStage, retryable: true, cause: err}
		}
		resource, err := s.resourceForUploadKey(task.UserID, mediaUploadKey(task.ID, index))
		if err != nil {
			return nil, &mediaRecoveryError{stage: "register", retryable: true, cause: err}
		}
		if resource == nil && checkpoint.Mode == "image" && item.Reference.URL != "" && item.TempName == "" {
			resource, err = s.registerGeneratedURL(task, index, item.Reference)
			if err != nil {
				return nil, &mediaRecoveryError{stage: "register", cause: err}
			}
		}
		if resource == nil || resource.Status != model.ResourceStatusReady {
			if !hasStorageSlot {
				select {
				case mediaRecoverySlots <- struct{}{}:
					hasStorageSlot = true
				default:
					return nil, &mediaRecoveryError{stage: task.MediaStage, retryable: true, cause: errMediaRecoveryBusy}
				}
			}
			path := s.mediaTempPath(item.TempName)
			info, statErr := os.Lstat(path)
			if path == "" || statErr != nil || !info.Mode().IsRegular() {
				if item.Reference.URL == "" {
					return nil, &mediaRecoveryError{stage: "download", cause: errors.New("暂存结果已过期且上游没有可重新下载的地址")}
				}
				if mediaDownloadConfigPresent(config) {
					resolved, resolveErr := s.resolveProviderConfig(config, task)
					if resolveErr != nil {
						// 渠道已停用或改配置时，继续使用检查点中生成时的加密快照。
						_ = s.log(task.UserID, task.ID, "warn", "渠道配置已变化，使用生成时的下载配置保存作品", "")
					} else {
						config = resolved
					}
				}
				checkpoint.ProviderConfig = mediaDownloadConfigFromProvider(config)
				if err := s.saveMediaCheckpoint(task, checkpoint, "download"); err != nil {
					return nil, err
				}
				config, err = s.resolveProviderConfig(config, task)
				if err != nil {
					return nil, &mediaRecoveryError{stage: "download", cause: err}
				}
				item.TempName, item.MIMEType, err = s.downloadCheckpointMedia(ctx, config, item.Reference.URL, checkpoint.Mode, task.ProviderRequestID)
				if err != nil {
					return nil, &mediaRecoveryError{stage: "download", retryable: retryableMediaRecovery(err), cause: err}
				}
				path = s.mediaTempPath(item.TempName)
				if err := s.saveMediaCheckpoint(task, checkpoint, "download"); err != nil {
					return nil, err
				}
			}
			stage := "local_save"
			_, _, oss, settingErr := s.activeResourceOSSSetting(task.UserID)
			if settingErr != nil {
				return nil, &mediaRecoveryError{stage: "upload", cause: settingErr}
			}
			if oss || (resource != nil && resource.Provider != "local") {
				stage = "upload"
			}
			if err := s.saveMediaCheckpoint(task, checkpoint, stage); err != nil {
				return nil, err
			}
			started := time.Now()
			var fallbackCause error
			resource, fallbackCause, err = s.storeTaskMediaFile(task, index, path, item.MIMEType, checkpoint.Mode, resource)
			if fallbackCause != nil {
				// 直传失败已由本地兜底接住：分别记录失败的上传和成功的兜底保存。
				s.logMediaStage(*task, stage, started, fallbackCause)
				s.logMediaStage(*task, "local_fallback", started, nil)
			} else {
				s.logMediaStage(*task, stage, started, err)
			}
			if err != nil {
				return nil, &mediaRecoveryError{stage: stage, retryable: retryableMediaRecovery(err), cause: err}
			}
		}
		if resource.SourceTaskID == "" {
			resource.SourceTaskID = task.ID
			if err := s.repo.SetGeneratedResourceSourceTask(task.UserID, resource.ID, task.ID); err != nil {
				return nil, err
			}
		}
		item.ResourceID = resource.ID
		stagedName := item.TempName
		// The durable resource is now the recovery source. Persist that fact
		// before deleting the staging copy so a crash cannot lose the only path.
		item.TempName = ""
		if err := s.saveMediaCheckpoint(task, checkpoint, "register"); err != nil {
			return nil, err
		}
		if path := s.mediaTempPath(stagedName); path != "" {
			if removeErr := os.Remove(path); removeErr != nil && !os.IsNotExist(removeErr) {
				_ = s.log(task.UserID, task.ID, "warn", "清理作品暂存文件失败", "")
			}
		}
		url := resourceFileURL(resource.ID)
		output := map[string]interface{}{"dataUrl": url, "url": url, "resourceId": resource.ID, "storageKey": "resource:" + resource.ID, "mimeType": resource.MimeType, "bytes": resource.Size, "width": resource.Width, "height": resource.Height, "durationMs": resource.DurationMs, "transferPending": resource.TransferPending}
		if len(item.Reference.Metadata) > 0 {
			output["metadata"] = item.Reference.Metadata
		}
		if item.Reference.Name != "" {
			output["name"] = item.Reference.Name
		}
		items = append(items, output)
	}
	result = map[string]interface{}{"mode": checkpoint.Mode}
	if checkpoint.Mode == "image" {
		result["images"] = items
	} else if checkpoint.Mode == "audio" {
		result["audios"] = items
		// Keep the legacy singular field for clients that render one audio result.
		result["audio"] = items[0]
	} else {
		result[checkpoint.Mode] = items[0]
	}
	return result, nil
}

var errMediaRecoveryBusy = errors.New("作品保存并发已满")

// mediaStageExpired 表示作品只剩上游临时地址且已失效（404/410）或暂存文件也没了：
// 重新保存不可能成功，任务转为普通生成失败，界面给“重新生成”而不是一直“重新保存”。
const mediaStageExpired = "expired"

const mediaResultExpiredMessage = "生成结果已过期，无法重新保存，请重新生成这张"

var videoContentTaskID = regexp.MustCompile(`^[A-Za-z0-9_-]+$`)

func (s *Service) downloadCheckpointMedia(ctx context.Context, config providerConfig, rawURL, mode, id string) (string, string, error) {
	name, mime, err := s.downloadTaskMedia(ctx, config, rawURL, mode)
	var upstream providerHTTPError
	if mode != "video" || config.InterfaceType != "newapi-channel-2" || !errors.As(err, &upstream) ||
		(upstream.StatusCode != http.StatusUnauthorized && upstream.StatusCode != http.StatusForbidden) {
		return name, mime, err
	}

	// 部分 New API 节点返回另一个域名的受保护内容接口。仅重建本任务的标准路径，
	// 让原渠道处理鉴权，不把渠道请求头转发给外域，也不改写签名链接。
	u, parseErr := url.Parse(rawURL)
	path := "/v1/videos/" + id + "/content"
	if parseErr != nil || !videoContentTaskID.MatchString(id) || u.Host == "" || u.User != nil ||
		u.EscapedPath() != path || u.RawQuery != "" || u.ForceQuery || u.Fragment != "" || sameProviderOrigin(config.BaseURL, rawURL) {
		return "", "", err
	}
	name, mime, retryErr := s.downloadTaskMedia(ctx, config, path, mode)
	if mediaDownloadExpired(retryErr) {
		// 原渠道可能没有这个接口，不能据此丢弃仍可恢复的外域地址。
		return "", "", err
	}
	return name, mime, retryErr
}

func mediaDownloadExpired(err error) bool {
	var upstream providerHTTPError
	return errors.As(err, &upstream) && (upstream.StatusCode == 404 || upstream.StatusCode == 410)
}

func retryableMediaRecovery(err error) bool {
	if errors.Is(err, errMediaStagingFull) {
		return true
	}
	// 作品暂停、租约轮换等会取消 worker context；上游已出图时必须重试下载，不能当成不可恢复失败。
	// 用户主动取消时任务状态已是 cancelled，handleMediaRecoveryFailure 会因状态冲突退出，不会误重试。
	if errors.Is(err, context.Canceled) || errors.Is(err, context.DeadlineExceeded) || retryableProtocolMediaDownload(err) {
		return true
	}
	// 对象存储的 503 / 限流 / 超时由各家 SDK 的错误类型表达，不是 providerHTTPError。
	if classifyStorageError(err).Transient {
		return true
	}
	var upstream providerHTTPError
	return errors.As(err, &upstream) && (upstream.StatusCode == 429 || upstream.StatusCode == 408 || upstream.StatusCode >= 500)
}

// Called before the generic execution failure path, so result delivery cannot be
// mistaken for model failure or trigger a second generation.
func (s *Service) handleMediaRecoveryFailure(task *model.Task, cause error) error {
	latest, err := s.repo.Task(task.ID)
	if err != nil {
		return err
	}
	if latest.Status != model.TaskStatusRunning || latest.LeaseOwner != task.LeaseOwner {
		return repository.ErrTaskStateConflict
	}
	task.MediaRecoveryJSON, task.MediaStage = latest.MediaRecoveryJSON, latest.MediaStage
	var failure *mediaRecoveryError
	if !errors.As(cause, &failure) {
		failure = &mediaRecoveryError{stage: task.MediaStage, retryable: true, cause: cause}
	}
	var expired mediaResultExpiredError
	if errors.As(cause, &expired) {
		// 上游结果链接已失效，检查点中的地址不可能再下载成功。清空检查点后再落终态，
		// 让“重新保存”入口消失，只保留重新生成。
		s.cleanupMediaCheckpointFiles(task)
		if task.MediaRecoveryJSON != "" {
			if err := s.repo.ClearTaskMediaCheckpoint(task, task.MediaStage); err != nil {
				return err
			}
		}
		return s.terminalCoordinator().handleResultPersistenceFailureError(task, failure)
	}
	if task.MediaRecoveryJSON != "" {
		checkpoint, decodeErr := s.decodeMediaCheckpoint(task)
		if decodeErr != nil {
			return decodeErr
		}
		if errors.Is(cause, errMediaRecoveryBusy) && time.Since(checkpoint.StartedAt) < 20*time.Minute {
			return s.repo.DeferRunningTaskForProviderPoll(task.ID, task.LeaseOwner, "作品已生成，等待保存", 5*time.Second)
		}
		if failure.retryable && checkpoint.Attempts < len(mediaRecoveryDelays) && time.Since(checkpoint.StartedAt) < 20*time.Minute {
			delay := mediaRecoveryDelays[checkpoint.Attempts] + time.Duration(rand.IntN(5_000))*time.Millisecond
			var upstream providerHTTPError
			if errors.As(cause, &upstream) {
				delay = max(delay, min(upstream.RetryAfter, 10*time.Minute))
			}
			checkpoint.Attempts++
			if err := s.saveMediaCheckpoint(task, checkpoint, failure.stage); err != nil {
				return err
			}
			return s.repo.DeferRunningTaskForProviderPoll(task.ID, task.LeaseOwner, "作品已生成，保存遇到问题，正在自动恢复", delay)
		}
		if err := s.saveMediaCheckpoint(task, checkpoint, failure.stage); err != nil {
			return err
		}
	}
	// Billing belongs to the original generation. A delivery failure cannot refund
	// or submit it again implicitly; the existing reconciliation path is retained.
	return s.terminalCoordinator().handleResultPersistenceFailureError(task, failure)
}

func (s *Service) RecoverTaskMedia(userID, id string) (*model.Task, error) {
	if s.IsDraining() {
		return nil, BadAuthRequest("服务正在维护，请稍后重试保存")
	}
	task, err := s.repo.TaskForUser(userID, strings.TrimSpace(id))
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return nil, NotFound("任务不存在")
	}
	if err != nil {
		return nil, err
	}
	if task.MediaRecoveryJSON == "" {
		return nil, BadAuthRequest("该任务没有可恢复的作品，请先核对上游结果")
	}
	if task.Status == model.TaskStatusRunning || task.Status == model.TaskStatusQueued || task.Status == model.TaskStatusSucceeded {
		return taskForOutput(*task), nil
	}
	if task.Status != model.TaskStatusFailed {
		return nil, BadAuthRequest("仅保存失败的作品可以恢复")
	}
	if _, err := s.mediaTaskProject(task); err != nil {
		return nil, err
	}
	if err := s.taskBilling().CheckRetryEligibility(task.BillingOrderID); err != nil && !errors.Is(err, errTaskBillingReview) {
		return nil, err
	}
	// Never silently restore a refunded order (the old video recovery does that).
	if task.BillingOrderID != "" {
		order, err := s.repo.BillingOrder(task.BillingOrderID)
		if err != nil {
			return nil, err
		}
		if order.UserID != task.UserID || order.TaskID != task.ID {
			return nil, BadAuthRequest("任务与计费订单归属不一致")
		}
		if order.Status == model.BillingStatusRefunded {
			return nil, BadAuthRequest("原任务已退款，请联系管理员处理作品，不会自动重新扣费")
		}
	}
	checkpoint, err := s.decodeMediaCheckpoint(task)
	if err != nil {
		return nil, err
	}
	if checkpoint.ManualAttempts >= 3 {
		return nil, BadAuthRequest("已达到重试保存上限，请联系管理员核对渠道结果")
	}
	if time.Since(checkpoint.LastManualAt) < time.Minute {
		return nil, BadAuthRequest("请稍后再试，重试保存间隔至少一分钟")
	}
	checkpoint.ManualAttempts++
	checkpoint.LastManualAt = time.Now()
	// Manual recovery is one attempt, not another full automatic retry budget.
	checkpoint.Attempts = len(mediaRecoveryDelays)
	data, err := json.Marshal(checkpoint)
	if err != nil {
		return nil, err
	}
	encrypted, err := s.encryptSettingSecret(string(data))
	if err != nil {
		return nil, err
	}
	if err := s.repo.RequeueTaskMediaRecovery(task, encrypted); err != nil {
		if errors.Is(err, repository.ErrTaskStateConflict) {
			if latest, readErr := s.repo.TaskForUser(userID, task.ID); readErr == nil && (latest.Status == model.TaskStatusQueued || latest.Status == model.TaskStatusRunning || latest.Status == model.TaskStatusSucceeded) {
				return taskForOutput(*latest), nil
			}
		}
		return nil, err
	}
	next, err := s.repo.TaskForUser(userID, task.ID)
	if err != nil {
		return nil, err
	}
	return taskForOutput(*next), nil
}

// AdminRecoverTaskMedia 由管理员把“作品已生成但保存失败”的任务重新排队保存。
// 与用户重试不同：不受手动次数限制，重新给满自动重试窗口，并且可以处理已退款订单。
// 订单已退款时必须明确选择补扣（charge）或免除（waive）。
func (s *Service) AdminRecoverTaskMedia(actor *model.User, logID string, refundedBilling string) (result *model.Task, returnErr error) {
	if err := s.RequireAdmin(actor); err != nil {
		return nil, err
	}
	if s.IsDraining() {
		return nil, BadAuthRequest("服务正在维护，请稍后重试")
	}
	log, err := s.repo.APICallLog(strings.TrimSpace(logID))
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return nil, NotFound("请求日志不存在")
	}
	if err != nil {
		return nil, err
	}
	if strings.TrimSpace(log.TaskID) == "" {
		return nil, BadAuthRequest("该请求没有关联任务")
	}
	task, err := s.repo.Task(log.TaskID)
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return nil, NotFound("任务不存在")
	}
	if err != nil {
		return nil, err
	}
	if task.UserID != log.UserID {
		return nil, BadAuthRequest("请求与任务归属不一致")
	}
	billingStatus := ""
	refundedBilling = strings.TrimSpace(refundedBilling)
	defer func() {
		outcome := "requeued"
		if returnErr != nil {
			outcome = "failed"
		}
		_ = s.appendAdminAudit(actor, "api_log.recover_task_media", "api_call_log", log.ID, "人工恢复作品保存", map[string]any{
			"apiCallLogId": log.ID, "taskId": task.ID, "billingOrderId": task.BillingOrderID, "billingStatus": billingStatus,
			"refundedBilling": refundedBilling, "outcome": outcome, "error": errorString(returnErr),
		})
	}()
	if task.MediaRecoveryJSON == "" {
		return nil, BadAuthRequest("该任务没有作品恢复信息，请改用查询上游或 URL 转存")
	}
	if task.Status == model.TaskStatusQueued || task.Status == model.TaskStatusRunning || task.Status == model.TaskStatusSucceeded {
		return taskForOutput(*task), nil
	}
	if task.Status != model.TaskStatusFailed {
		return nil, BadAuthRequest("仅保存失败的作品可以恢复")
	}
	if task.BillingOrderID != "" {
		order, err := s.repo.BillingOrder(task.BillingOrderID)
		if err != nil {
			return nil, err
		}
		if order.UserID != task.UserID || order.TaskID != task.ID {
			return nil, BadAuthRequest("任务与计费订单归属不一致")
		}
		billingStatus = string(order.Status)
		if order.Status == model.BillingStatusRefunded {
			if refundedBilling != refundedBillingCharge && refundedBilling != refundedBillingWaive {
				return nil, BadAuthRequest("原订单已退款，请选择恢复后补扣或免除扣费")
			}
		} else {
			refundedBilling = ""
		}
	} else {
		refundedBilling = ""
	}
	checkpoint, err := s.decodeMediaCheckpoint(task)
	if err != nil {
		return nil, err
	}
	// 管理员恢复给一次完整的自动重试窗口；存储仍不可用时由本地兜底接住。
	checkpoint.Attempts, checkpoint.StartedAt, checkpoint.RefundedBilling = 0, time.Now(), refundedBilling
	data, err := json.Marshal(checkpoint)
	if err != nil {
		return nil, err
	}
	encrypted, err := s.encryptSettingSecret(string(data))
	if err != nil {
		return nil, err
	}
	if err := s.repo.RequeueTaskMediaRecovery(task, encrypted); err != nil {
		if errors.Is(err, repository.ErrTaskStateConflict) {
			return nil, &AuthError{Status: 409, Message: "任务状态已变化，请刷新后重试"}
		}
		return nil, err
	}
	next, err := s.repo.Task(task.ID)
	if err != nil {
		return nil, err
	}
	return taskForOutput(*next), nil
}

func (s *Service) logMediaStage(task model.Task, stage string, started time.Time, err error) {
	status := model.ApiCallStatusSucceeded
	code, message := "", ""
	if err != nil {
		status = model.ApiCallStatusFailed
		code = "media_" + stage + "_failed"
		message = mediaStageLabel(stage)
		// 只附加存储服务返回的错误码和状态码，不写对象路径、URL 或凭据。
		if label := classifyStorageError(err).Label(); label != "" {
			message += "（存储返回 " + label + "）"
		} else if errors.Is(err, errStorageCircuitOpen) {
			message += "（存储熔断中，未直传）"
		}
	}
	if logErr := s.LogAPICall(model.ApiCallLog{UserID: task.UserID, TaskID: task.ID, BillingOrderID: task.BillingOrderID, ProviderRequestID: task.ProviderRequestID, Source: "backend-task", Capability: capabilityFromTaskType(task.Type), Model: task.Model, RequestKind: stage, Method: "INTERNAL", Path: "task/media/" + stage, Status: status, ErrorCode: code, Error: message, DurationMs: time.Since(started).Milliseconds()}); logErr != nil {
		_ = s.log(task.UserID, task.ID, "error", "记录作品保存阶段失败", logErr.Error())
	}
}

func (s *Service) mediaTempPath(name string) string {
	if !strings.HasPrefix(name, "result-") || filepath.Base(name) != name || strings.ContainsAny(name, `/\\`) {
		return ""
	}
	return filepath.Join(s.dataDir, "media-staging", name)
}

func (c *taskTerminalCoordinator) handleResultPersistenceFailureError(task *model.Task, err error) error {
	_, failure := c.handleResultPersistenceFailure(task, err)
	return failure
}

func (s *Service) finishTaskMediaRecovery(task *model.Task, result map[string]interface{}, err error) error {
	if err != nil {
		return s.handleMediaRecoveryFailure(task, err)
	}
	started := time.Now()
	if _, err = s.finalizeCharacterTurnaroundTask(*task, result); err == nil {
		var encoded []byte
		encoded, err = json.Marshal(result)
		if err == nil {
			err = s.saveTaskCompletionWithinStorageQuota(task, encoded, nil, false)
		}
	}
	s.logMediaStage(*task, "register", started, err)
	if err != nil {
		return s.handleMediaRecoveryFailure(task, &mediaRecoveryError{stage: "register", cause: err})
	}
	settle := s.refundedMediaSettlement(task)
	s.cleanupMediaCheckpointFiles(task)
	return s.terminalCoordinator().handleSuccessWithSettlement(task, settle)
}

// refundedMediaSettlement 处理“订单已退款、作品后来交付成功”的结算。未退款订单返回
// nil，走常规结算。已退款订单只按管理员的决定补扣或免除，绝不静默重新扣费。
func (s *Service) refundedMediaSettlement(task *model.Task) func() error {
	if task.BillingOrderID == "" {
		return nil
	}
	order, err := s.repo.BillingOrder(task.BillingOrderID)
	if err != nil {
		// 读不到订单时交给常规结算报错，进入待核对并记录日志。
		return nil
	}
	if order.Status != model.BillingStatusRefunded {
		return nil
	}
	action := ""
	if checkpoint, err := s.decodeMediaCheckpoint(task); err == nil {
		action = checkpoint.RefundedBilling
	}
	return func() error {
		switch action {
		case refundedBillingCharge:
			if err := s.settleRecoveredBilling(task, task.ProviderRequestID); err != nil {
				return err
			}
			_ = s.log(task.UserID, task.ID, "info", "作品已恢复，管理员确认补扣原订单", "")
		case refundedBillingWaive:
			_ = s.log(task.UserID, task.ID, "info", "作品已恢复，管理员确认免除扣费", "")
		default:
			_ = s.log(task.UserID, task.ID, "warn", "作品已交付，但订单此前已退款，未自动补扣", "")
		}
		return nil
	}
}
