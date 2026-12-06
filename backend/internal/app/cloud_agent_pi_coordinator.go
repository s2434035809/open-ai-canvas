// Agent 协调器：负责启动/恢复 Agent 运行时进程，并通过 /model、/tool、/event
// 三个本地桥接把模型调用、工具执行和事件持久化交回 Go 业务层治理。
//
// 同一协调器的其余部分：
//   - cloud_agent_pi_request.go 组装运行时请求
//   - cloud_agent_pi_model.go   /model 桥：模型调用走平台文本任务
//   - cloud_agent_pi_bridge.go  /tool、/event 桥与消息转换

package app

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"log"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"gorm.io/gorm"
	"yingce/backend/internal/model"
	"yingce/backend/internal/repository"
)

// startCloudAgentPi 是唯一的生产入口
func (s *Service) startCloudAgentPi(userID, runID string) {
	if s == nil || s.disablePiRuntime || runID == "" {
		return
	}

	s.piRunnerMu.Lock()
	if s.piRunners == nil {
		s.piRunners = make(map[string]context.CancelFunc)
	}
	if s.piRunnersClosed {
		s.piRunnerMu.Unlock()
		return
	}

	// Recovery scans run periodically, and create/idempotency paths may also
	// request a start. A duplicate request must not cancel and restart the live
	// Pi session: both processes would then write the same run checkpoint and
	// session file concurrently.
	if _, exists := s.piRunners[runID]; exists {
		s.piRunnerMu.Unlock()
		return
	}

	ctx, cancel := context.WithCancel(context.Background())
	s.piRunners[runID] = cancel
	s.piRunnerWg.Add(1)
	s.piRunnerMu.Unlock()

	go func() {
		defer func() {
			s.piRunnerMu.Lock()
			delete(s.piRunners, runID)
			_, restart := s.piRunnerRestarts[runID]
			delete(s.piRunnerRestarts, runID)
			s.piRunnerMu.Unlock()
			// 先登记新会话再 Done，关闭流程等待时不会漏掉刚恢复的会话。
			if restart {
				s.startCloudAgentPi(userID, runID)
			}
			s.piRunnerWg.Done()
		}()

		run, err := s.repo.CloudAgent(userID, runID)
		if err == nil {
			if cloudAgentRunTerminal(run.Status) {
				// Terminal cleanup uses its durable CAS and cannot claim a model
				// execution lease, which only admits queued/running turns.
				err = s.finishCloudAgentCleanup(ctx, run)
			} else {
				err = s.runOwnedCloudAgent(ctx, userID, runID, func(owned context.Context) error { return s.runCloudAgentPiSession(owned, userID, runID) })
			}
		}
		if err != nil && !errors.Is(err, context.Canceled) && !errors.Is(err, repository.ErrCloudAgentOwnerLost) {
			log.Printf("[Agent] session failed run=%s: %v", runID, err)
		}
	}()
}

// resumeCloudAgentPi 用于审批后恢复运行。审批暂停的会话在中止后仍要刷新事件和
// 会话快照，用户很快批准时它可能还没退出；这时不能像普通重复启动那样丢弃，
// 而是登记一次重启，等旧会话退出后用已保存的恢复提示词继续。
func (s *Service) resumeCloudAgentPi(userID, runID string) {
	if s == nil || s.disablePiRuntime || runID == "" {
		return
	}
	s.piRunnerMu.Lock()
	if _, exists := s.piRunners[runID]; exists && !s.piRunnersClosed {
		if s.piRunnerRestarts == nil {
			s.piRunnerRestarts = make(map[string]struct{})
		}
		s.piRunnerRestarts[runID] = struct{}{}
		s.piRunnerMu.Unlock()
		return
	}
	s.piRunnerMu.Unlock()
	s.startCloudAgentPi(userID, runID)
}

// closeCloudAgentPiRunners cancels and joins every Pi session before the
// service's database and other dependencies are closed. Without the join, a
// test or graceful shutdown can close the repository while a child runtime is
// still persisting its final checkpoint.
func (s *Service) closeCloudAgentPiRunners() {
	if s == nil {
		return
	}

	s.piRunnerMu.Lock()
	if !s.piRunnersClosed {
		s.piRunnersClosed = true
	}
	cancels := make([]context.CancelFunc, 0, len(s.piRunners))
	for _, cancel := range s.piRunners {
		cancels = append(cancels, cancel)
	}
	s.piRunnerMu.Unlock()

	for _, cancel := range cancels {
		cancel()
	}
	s.piRunnerWg.Wait()
}

func (s *Service) startApprovedCloudAgentMediaWaiter(userID, runID, mediaTaskID string) {
	if s == nil || runID == "" {
		return
	}
	key := runID + ":" + mediaTaskID
	ctx, cancel := context.WithCancel(context.Background())

	s.approvedMediaMu.Lock()
	if s.approvedMediaClosed {
		s.approvedMediaMu.Unlock()
		cancel()
		return
	}
	if s.approvedMediaWaiters == nil {
		s.approvedMediaWaiters = make(map[string]context.CancelFunc)
	}
	if _, exists := s.approvedMediaWaiters[key]; exists {
		s.approvedMediaMu.Unlock()
		cancel()
		return
	}
	s.approvedMediaWaiters[key] = cancel
	s.approvedMediaWg.Add(1)
	s.approvedMediaMu.Unlock()

	go func() {
		defer func() {
			cancel()
			s.approvedMediaMu.Lock()
			delete(s.approvedMediaWaiters, key)
			s.approvedMediaMu.Unlock()
			s.approvedMediaWg.Done()
		}()

		if err := s.runOwnedCloudAgent(ctx, userID, runID, func(owned context.Context) error {
			return s.finishApprovedCloudAgentMedia(owned, userID, runID, mediaTaskID)
		}); err != nil && !errors.Is(err, context.Canceled) && !errors.Is(err, repository.ErrCloudAgentOwnerLost) {
			log.Printf("[Agent] approved media resume failed run=%s: %v", runID, err)
		} else if err == nil && ctx.Err() == nil {
			s.resumeCloudAgentPi(userID, runID)
		}
	}()
}

func (s *Service) closeApprovedCloudAgentMediaWaiters() {
	if s == nil {
		return
	}
	s.approvedMediaMu.Lock()
	s.approvedMediaClosed = true
	cancels := make([]context.CancelFunc, 0, len(s.approvedMediaWaiters))
	for _, cancel := range s.approvedMediaWaiters {
		cancels = append(cancels, cancel)
	}
	s.approvedMediaMu.Unlock()

	for _, cancel := range cancels {
		cancel()
	}
	s.approvedMediaWg.Wait()
}

func (s *Service) failPiRunner(runID, userID string, cause error, fences ...*model.CloudAgentFence) {
	if s == nil || s.repo == nil {
		return
	}
	for attempt := 0; attempt < 4; attempt++ {
		run, err := s.repo.CloudAgent(userID, runID)
		if err != nil {
			return
		}
		cloudAgentBindFence(run, fences)
		err = s.repo.MutateCloudAgentRun(run, func(current *model.CloudAgentExecution, _ *repository.Repository) error {
			if cloudAgentRunTerminal(current.Status) {
				return nil
			}
			current.Status = "failed"
			current.CleanupPending = true
			current.FailureMessage = cause.Error()
			state, decodeErr := cloudAgentDecode(current)
			if decodeErr == nil {
				state.LastError = cause.Error()
				cloudAgentDropInterjections(runID, "本轮已结束", &state)
				message := cloudAgentSafeToolError(cause)
				if cloudAgentSafeUserMessage(cause.Error()) {
					message = cause.Error()
				}
				payload := map[string]any{"text": message, "error": message, "reason": "pi_runtime_failed"}
				if agentModelErrorReason(cause) == agentModelFailureSubmission {
					payload["text"], payload["error"] = cause.Error(), cause.Error()
					payload["reason"], payload["taskId"] = string(agentModelFailureSubmission), state.ActiveTaskID
				}
				state.event(runID, "run_failed", payload)
				return cloudAgentSave(current, &state)
			}
			return nil
		})
		if agentStorageCapacityError(err) {
			err = s.repo.MarkCloudAgentFailed(userID, runID, run.Revision, cause.Error())
		}
		if !errors.Is(err, repository.ErrCreationConflict) {
			if err != nil {
				log.Printf("[Agent] failure checkpoint unavailable run=%s: %v", runID, err)
			}
			return
		}
	}
}

// cloudAgentRunAwaitingApproval 报告运行此刻是否停在等待审批：审批卡片仍在，
// 当前整轮不能被判失败。审批准入阶段（advanceCloudAgentTool）自身的错误仍向上抛，
// 由既有失败语义收场；这里只兜住"运行已进入等待、拒绝新模型步"这一类并发冲突。
func (s *Service) cloudAgentRunAwaitingApproval(userID, runID string) bool {
	if s == nil || s.repo == nil {
		return false
	}
	run, err := s.repo.CloudAgent(userID, runID)
	if err != nil {
		return false
	}
	if run.Status != "waiting_approval" {
		return false
	}
	state, err := cloudAgentDecode(run)
	return err == nil && state.Approval != nil
}

func (s *Service) stopCloudAgentPi(runID string) {
	s.piRunnerMu.Lock()
	cancel := s.piRunners[runID]
	s.piRunnerMu.Unlock()
	if cancel != nil {
		cancel()
	}
}

func (s *Service) recoverCloudAgentPiRunners() {
	if s == nil || s.repo == nil {
		return
	}

	cursor := ""
	for {
		runs, err := s.repo.ActiveCloudAgentsAfter(cursor, 50)
		if err != nil {
			log.Printf("[Agent] recovery scan failed: %v", err)
			return
		}

		for _, run := range runs {
			cursor = run.ID
			if run.Status == "waiting_user" {
				state, decodeErr := cloudAgentDecode(&run)
				if decodeErr == nil && cloudAgentPageObservationExpired(&run, &state, time.Now()) {
					if expireErr := s.expireCloudAgentPageObservation(&run, &state); expireErr != nil && !errors.Is(expireErr, repository.ErrCreationConflict) {
						log.Printf("[Agent] page observation timeout run=%s: %v", run.ID, expireErr)
					}
				}
				continue
			}
			if cloudAgentRunTerminal(run.Status) {
				// Cleanup is resumable after HTTP cancellation times out or a worker
				// exits. The terminal branch never starts a model/session again.
				if run.CleanupPending {
					s.startCloudAgentPi(run.UserID, run.ID)
				}
				continue
			}
			// 跳过等待状态
			if run.Status == "waiting_approval" || run.Status == "waiting_user" {
				continue
			}
			// 批准后的媒体任务仍在生成。进程重启后内存 waiter 已经消失，这里按
			// 持久化的任务 ID 重建；不能同时再启动一轮模型步骤。
			state, decodeErr := cloudAgentDecode(&run)
			if decodeErr == nil && len(state.RetryReplay) > 0 {
				s.startCloudAgentPi(run.UserID, run.ID)
				continue
			}
			if decodeErr == nil && cloudAgentMediaPending(&state) {
				s.startApprovedCloudAgentMediaWaiter(run.UserID, run.ID, state.MediaTaskID)
				continue
			}
			// 批次执行器同理：按持久化的批次状态重新挂上，不另起模型步骤。
			if decodeErr == nil && cloudAgentMediaBatchActive(&state) {
				s.startCloudAgentMediaBatchRunner(run.UserID, run.ID)
				continue
			}
			s.startCloudAgentPi(run.UserID, run.ID)
		}

		if len(runs) < 50 {
			return
		}
	}
}

// runCloudAgentPiSession 核心会话管理
func (s *Service) runCloudAgentPiSession(ctx context.Context, userID, runID string) error {
	// Terminal cleanup must also work when the runtime/input cannot be decoded.
	run, err := s.repo.CloudAgent(userID, runID)
	if err != nil {
		return fmt.Errorf("load run: %w", err)
	}
	if cloudAgentRunTerminal(run.Status) {
		return s.finishCloudAgentCleanup(ctx, run)
	}
	task, state, err := s.cloudAgentTask(userID, runID)
	if err != nil {
		return fmt.Errorf("load task: %w", err)
	}

	runtimeState, err := cloudAgentDecodeForExecution(run)
	if err != nil {
		return fmt.Errorf("decode state: %w", err)
	}
	if len(runtimeState.RetryReplay) > 0 {
		return s.runCloudAgentCreationReplay(ctx, userID, runID)
	}
	if err := s.RequireSkillAccess(userID); err != nil {
		return err
	}

	// 已批准的调用还没执行：只能由审批收尾执行一次，执行后它会带着结果恢复运行。
	// 这里开一轮模型会用原始提示词重跑用户请求，并和收尾争写检查点（见
	// cloud_agent_approval_followup.go）。决定请求还在处理时只退出，否则接手收尾。
	if cloudAgentApprovedCallPending(run, &runtimeState, "") {
		s.startCloudAgentApprovalFollowUp(userID, runID, runtimeState.Approval.ID)
		return nil
	}

	// 2. 解析输入
	input := map[string]any{}
	if err := json.Unmarshal([]byte(task.InputJSON), &input); err != nil {
		return fmt.Errorf("parse input: %w", err)
	}

	canonical := stateCanonicalFromInput(input)
	if len(canonical.Messages) == 0 {
		return fmt.Errorf("no initial messages")
	}

	// 3. 确定模型
	modelID := firstNonEmpty(state.Request.ChannelModelKey, state.Request.Model)
	if modelID == "" {
		return fmt.Errorf("no model specified")
	}

	// 4. 准备会话文件
	sessionJSONL, _ := input["piSessionJSONL"].(string)
	// ownSession 表示快照是本轮自己落库的，而不是续轮沿用的上一轮会话。
	ownSession := false
	if saved, sessionErr := s.repo.CloudAgentPiSession(userID, runID); sessionErr == nil && saved != nil && saved.SessionJSONL != "" {
		sessionJSONL = saved.SessionJSONL
		ownSession = true
	} else if sessionErr != nil && !errors.Is(sessionErr, gorm.ErrRecordNotFound) {
		return fmt.Errorf("load session: %w", sessionErr)
	}

	if err := s.RequireSkillAccess(userID); err != nil {
		return err
	}

	// 崩溃恢复：最后答案已写进会话快照、运行却没来得及标记完成。这一回合已经结束，
	// 直接收尾；再启动运行时会对同一提示词再调用一次模型、多扣一次费。
	// 例外：完成闸写下的插话续跑与待办催办提示词（completeCloudAgentPiRun）晚于快照里的
	// 最终回答，必须真正跑出去——清空收尾会让已标记送达的插话或催办永远到不了模型。
	// 只有确认快照的最后一轮正是当前提示词时才允许收尾，避免把未落地的续跑当成已完成。
	if ownSession && !cloudAgentPiResumePromptDeliversInterjection(&runtimeState) && !cloudAgentPiResumePromptNudgesPlan(&runtimeState) && cloudAgentPiTurnSettled(sessionJSONL, &runtimeState) && cloudAgentPiCheckpointMatchesPrompt(sessionJSONL, runID, firstNonEmpty(runtimeState.PiTurnID, runID), firstNonEmpty(runtimeState.PiResumePrompt, state.Request.Prompt)) {
		if runtimeState.PiResumePrompt != "" {
			if err := s.saveCloudAgentPiResumePrompt(userID, runID, "", cloudAgentFence(ctx)); err != nil {
				return err
			}
		}
		return s.completeCloudAgentPiRun(userID, runID, 0, cloudAgentFence(ctx))
	}

	// 5. 构建完整的 Pi 请求（核心重构）
	request, err := s.buildEnhancedPiRequest(ctx, EnhancedPiRequestParams{
		UserID:       userID,
		RunID:        runID,
		CanvasID:     state.Request.CanvasID,
		Prompt:       state.Request.Prompt,
		SystemPrompt: canonical.SystemPrompt,
		ModelID:      modelID,
		RuntimeState: &runtimeState,
		Canonical:    &canonical,
		SessionJSONL: sessionJSONL,
	})
	if err != nil {
		return fmt.Errorf("build request: %w", err)
	}

	// 6. 如果是恢复会话，使用恢复提示词
	if len(sessionJSONL) > 0 {
		request.Prompt = firstNonEmpty(runtimeState.PiResumePrompt, state.Request.Prompt)
	}
	request.TurnID = firstNonEmpty(runtimeState.PiTurnID, runID)
	if !ownSession && state.Request.Surface == "creation" && runtimeState.ParentID != "" {
		parent, err := s.repo.CloudAgent(userID, runtimeState.ParentID)
		if err != nil {
			return err
		}
		if parent.Status == "rejected" && parent.SessionID == state.Request.SessionID {
			// The child may close the rejected parent's native tool calls with
			// truthful control results, but cannot execute any of those calls.
			request.RejectedParentRunID = parent.ID
		}
		if parent.Status == "cancelled" && !parent.CleanupPending && parent.SessionID == state.Request.SessionID {
			request.CancelledParentRunID = parent.ID
		}
		if parent.Status == "failed" && !parent.CleanupPending && parent.SessionID == state.Request.SessionID {
			request.FailedParentRunID = parent.ID
		}
	}
	request.ResumeFromCheckpoint = ownSession && cloudAgentPiCheckpointMatchesPrompt(sessionJSONL, runID, request.TurnID, request.Prompt)
	if !request.ResumeFromCheckpoint && runtimeState.PiResumePrompt == "" && runtimeState.Step > 0 && cloudAgentFence(ctx) != nil {
		return NewAppError(409, "旧运行缺少可证明的模型步骤检查点，需要核对任务记录；未重新提交")
	}

	// 7. 运行 Pi 会话
	var pausedForApproval atomic.Bool
	// bridgeFailure 记录本进程真正回给运行时的桥接错误。等待审批期间只能覆盖
	// 「审批拒绝并发模型步」这一类受控暂停，不能用持久化的等待状态吞掉无关的
	// 真实失败（例如非法的 model purpose），否则整轮会以成功收场、错误被静默。
	var bridgeFailure error
	var bridgeMu sync.Mutex
	recordBridgeError := func(err error) {
		if err == nil || errors.Is(err, errCloudAgentAwaitingApproval) {
			return
		}
		bridgeMu.Lock()
		if bridgeFailure == nil {
			bridgeFailure = err
		}
		bridgeMu.Unlock()
	}
	err = runCloudAgentPi(ctx, request, cloudAgentPiBridge{
		Model: func(callCtx context.Context, payload map[string]json.RawMessage) (any, error) {
			result, err := s.cloudAgentPiModel(context.WithValue(callCtx, cloudAgentOwnerContextKey{}, cloudAgentFence(ctx)), userID, runID, payload)
			if errors.Is(err, errCloudAgentAwaitingApproval) {
				pausedForApproval.Store(true)
				return map[string]any{"pause": true, "reason": "awaiting_approval"}, nil
			}
			recordBridgeError(err)
			return result, err
		},
		Tool: func(callCtx context.Context, payload map[string]json.RawMessage) (any, error) {
			result, err := s.cloudAgentPiTool(context.WithValue(callCtx, cloudAgentOwnerContextKey{}, cloudAgentFence(ctx)), userID, runID, payload)
			if paused, ok := result.(map[string]any); ok && paused["pause"] == true {
				pausedForApproval.Store(true)
			}
			if errors.Is(err, errCloudAgentAwaitingApproval) {
				return nil, err
			}
			recordBridgeError(err)
			return result, err
		},
		Event: func(callCtx context.Context, payload map[string]json.RawMessage) (any, error) {
			result, err := s.cloudAgentPiEvent(context.WithValue(callCtx, cloudAgentOwnerContextKey{}, cloudAgentFence(ctx)), userID, runID, payload)
			recordBridgeError(err)
			return result, err
		},
	})
	if err != nil {
		// The runtime can abort a prompt before the in-process pause flag is set
		// (for example when the SDK races into a second model request). The durable
		// run state is authoritative: an approval/user wait owns the next action
		// and must never be converted into a terminal runtime failure.
		//
		// 会话被恢复/重启起来、首个模型步就撞上待审批状态时也要走同一条路：
		// 此前的暂停发生在旧会话里，本进程的 pausedForApproval 从未置位，
		// 否则 /model 的「run is waiting for approval」会一路上抛成整轮 failed，
		// 用户看到的审批卡片随即失效（审批结论再也无人接管）。
		//
		// 但覆盖范围仅限「没有真实桥接错误」或「桥接错误就是审批暂停」：
		// 等待审批期间发生的无关失败必须原样上抛，不能被永久等待状态吞掉。
		bridgeMu.Lock()
		covered := bridgeFailure == nil || errors.Is(bridgeFailure, errCloudAgentAwaitingApproval)
		bridgeMu.Unlock()
		if !errors.Is(err, context.Canceled) && covered && (pausedForApproval.Load() || s.cloudAgentRunPausedForInput(userID, runID) || s.cloudAgentRunAwaitingApproval(userID, runID)) {
			log.Printf("[Agent] session error covered by pending approval/user wait run=%s: %v", runID, err)
			return nil
		}
		return err
	}

	// The same durable check covers a clean runtime exit after an asynchronous
	// abort, when the local atomic flag was not observed by this coordinator.
	if pausedForApproval.Load() || s.cloudAgentRunPausedForInput(userID, runID) {
		return nil
	}
	// ask_user can complete the run while the Pi process is flushing its final
	// native journal. The flush is now persisted; no further owner-gated update
	// or model continuation belongs to this terminal turn.
	latestRun, err := s.repo.CloudAgent(userID, runID)
	if err != nil {
		return err
	}
	if cloudAgentRunTerminal(latestRun.Status) {
		return nil
	}

	// 8. 清理恢复提示词
	if runtimeState.PiResumePrompt != "" {
		if err := s.saveCloudAgentPiResumePrompt(userID, runID, "", cloudAgentFence(ctx)); err != nil {
			return err
		}
	}

	// 压缩崩溃恢复可能只补完摘要，不应再生成一次答案；必须证明本轮原生快照已收尾。
	if request.ResumeFromCheckpoint {
		latest, err := s.repo.CloudAgent(userID, runID)
		if err != nil {
			return err
		}
		fresh, err := cloudAgentDecode(latest)
		if err != nil {
			return err
		}
		saved, err := s.repo.CloudAgentPiSession(userID, runID)
		if err == nil && cloudAgentPiTurnSettled(saved.SessionJSONL, &fresh) && cloudAgentPiCheckpointMatchesPrompt(saved.SessionJSONL, runID, request.TurnID, request.Prompt) {
			return s.completeCloudAgentPiRun(userID, runID, 0, cloudAgentFence(ctx))
		}
	}
	// 9. 完成运行
	return s.completeCloudAgentPiRun(userID, runID, runtimeState.PiAssistantResponses, cloudAgentFence(ctx))
}

func cloudAgentPiCheckpointMatchesPrompt(sessionJSONL, runID, turnID, prompt string) bool {
	hash := sha256.Sum256([]byte(prompt))
	lines := strings.Split(strings.TrimSpace(sessionJSONL), "\n")
	for i := len(lines) - 1; i >= 0; i-- {
		var entry struct {
			Type       string `json:"type"`
			CustomType string `json:"customType"`
			Data       struct {
				RunID        string `json:"runId"`
				TurnID       string `json:"turnId"`
				PromptSHA256 string `json:"promptSHA256"`
			} `json:"data"`
		}
		if json.Unmarshal([]byte(lines[i]), &entry) == nil && entry.Type == "custom" && entry.CustomType == "canvas-model-step" && entry.Data.RunID == runID {
			return entry.Data.TurnID == turnID && entry.Data.PromptSHA256 == hex.EncodeToString(hash[:])
		}
	}
	return false
}

func (s *Service) cloudAgentRunPausedForInput(userID, runID string) bool {
	if s == nil || s.repo == nil || userID == "" || runID == "" {
		return false
	}
	run, err := s.repo.CloudAgent(userID, runID)
	if err != nil {
		return false
	}
	return run.Status == "waiting_approval" || run.Status == "waiting_user"
}

// cloudAgentPiTurnSettled 判断本轮是否已在会话里完整结束：本轮已有成功的助手回复，
// 没有挂着的任务或审批，且会话最后一条消息是不带工具调用的正常结束回复。
// 只能用于本轮自己落库的快照：运行时的事件按顺序提交，助手回复计数增长之前，
// 含本轮用户提示的快照已经落库，所以最后一条完成回复一定属于本轮。
// 续轮沿用的上一轮会话最后一条也是完成回复，不能据此收尾。
func cloudAgentPiTurnSettled(sessionJSONL string, state *cloudAgentRuntime) bool {
	if sessionJSONL == "" || state == nil || state.PiAssistantResponses == 0 {
		return false
	}
	if state.ActiveTaskID != "" || cloudAgentMediaPending(state) || state.MediaTaskID != "" || state.Approval != nil || cloudAgentMediaBatchActive(state) {
		return false
	}
	lines := strings.Split(strings.TrimRight(sessionJSONL, "\n"), "\n")
	compactionSaved := false
	for i := len(lines) - 1; i >= 0; i-- {
		var entry struct {
			Type       string `json:"type"`
			CustomType string `json:"customType"`
			Data       struct {
				Purpose string `json:"purpose"`
			} `json:"data"`
			Message struct {
				Role       string `json:"role"`
				StopReason string `json:"stopReason"`
				Content    []struct {
					Type string `json:"type"`
				} `json:"content"`
			} `json:"message"`
		}
		if err := json.Unmarshal([]byte(lines[i]), &entry); err != nil {
			return false
		}
		if entry.Type == "compaction" {
			compactionSaved = true
		}
		if entry.Type == "custom" && entry.CustomType == "canvas-model-step" && entry.Data.Purpose == "compaction" && !compactionSaved {
			return false
		}
		if entry.Type != "message" {
			continue
		}
		if entry.Message.Role != "assistant" || entry.Message.StopReason != "stop" {
			return false
		}
		for _, block := range entry.Message.Content {
			if block.Type == "toolCall" {
				return false
			}
		}
		return true
	}
	return false
}

// completeCloudAgentPiRun 完成运行
func (s *Service) completeCloudAgentPiRun(userID, runID string, priorAssistantResponses int, fences ...*model.CloudAgentFence) error {
	for attempt := 0; attempt < 4; attempt++ {
		run, err := s.repo.CloudAgent(userID, runID)
		if err != nil {
			return err
		}

		// 检查终止状态
		if cloudAgentRunTerminal(run.Status) || run.Status == "waiting_approval" || run.Status == "waiting_user" {
			return nil
		}

		state, err := cloudAgentDecode(run)
		if err != nil {
			return err
		}

		// 检查是否有未完成的任务
		if state.ActiveTaskID != "" || cloudAgentMediaPending(&state) || state.MediaTaskID != "" || state.Approval != nil || cloudAgentMediaBatchActive(&state) || len(state.CreationPendingImages) > 0 {
			return nil
		}
		if state.CommerceBatch != nil {
			// A final sentence cannot close a set still generating or awaiting repair.
			cloudAgentBindFence(run, fences)
			err := s.repo.MutateCloudAgentRun(run, func(current *model.CloudAgentExecution, _ *repository.Repository) error {
				state.PiResumePrompt = cloudAgentCommerceRecoveryInstruction + " 本轮尚未统一收尾，先调用 commerce_plan_wait。"
				state.PiTurnID = fmt.Sprintf("%s:commerce:%d", runID, state.Step)
				return cloudAgentSave(current, &state)
			})
			if errors.Is(err, repository.ErrCreationConflict) {
				continue
			}
			if err != nil {
				return err
			}
			return errCloudAgentCommercePending
		}

		// 验证：必须有真实的助手响应（防止伪装完成）
		if state.PiAssistantResponses <= priorAssistantResponses {
			return fmt.Errorf("no new assistant response, refusing to mark as completed")
		}

		// 原子更新状态与成功记忆候选。
		interjectionResumed := false
		planResumed := false
		cloudAgentBindFence(run, fences)
		err = s.repo.MutateCloudAgent(userID, runID, run.Revision, func(current *model.CloudAgentExecution, txRepo *repository.Repository) error {
			if cloudAgentRunTerminal(current.Status) || current.Status == "waiting_approval" || current.Status == "waiting_user" {
				return nil
			}

			if len(state.PendingInterjections) > 0 {
				if limits, e := s.cloudAgentStepLimits(); e == nil {
					state.StepLimits = limits
				}
				if !cloudAgentStepBudgetExhausted(&state) {
					state.PiResumePrompt = cloudAgentPiInterjectionResumePrompt(runID, &state)
					state.PiTurnID = fmt.Sprintf("%s:interjection:%d", runID, state.Step)
					interjectionResumed = true
					return cloudAgentSave(current, &state)
				}
				cloudAgentDropInterjections(runID, "本轮已达到模型调用上限", &state)
			}

			// 模型只回正文就停下、清单仍有未完成项（例如回复“准备提交生成…”却没发出调用）：
			// 与旧执行循环相同，用 pending_plan 催办一次，由模型执行、更新清单或说明阻塞。
			if pending := cloudAgentPendingPlanItems(state.Plan); len(pending) > 0 && !state.ActionNudged && !cloudAgentStepBudgetExhausted(&state) {
				state.ActionNudged = true
				state.PiResumePrompt = cloudAgentPiPlanNudgePrompt(&state, pending[0])
				planResumed = true
				return cloudAgentSave(current, &state)
			}

			if state.Request.ActionContract.RequiredTool != "" && !cloudAgentActionContractSatisfied(&state) && !state.RequiredActionNudged && !cloudAgentStepBudgetExhausted(&state) {
				state.RequiredActionNudged = true
				state.PiResumePrompt = cloudAgentPiRequiredActionNudge(&state)
				planResumed = true
				return cloudAgentSave(current, &state)
			}
			if state.Request.ActionContract.RequiredTool != "" && !cloudAgentActionContractSatisfied(&state) {
				current.Status = "failed"
				current.FailureMessage = "用户要求的实际操作尚未完成，Agent 未获得真实成功回执"
				state.event(runID, "run_failed", map[string]any{"text": current.FailureMessage, "reason": "required_action_not_completed"})
				return cloudAgentSave(current, &state)
			}

			current.Status = "completed"
			state.event(runID, "run_completed", map[string]any{
				"text":      "Agent 已完成",
				"timestamp": time.Now().Unix(),
			})

			return cloudAgentSave(current, &state)
		})

		if !errors.Is(err, repository.ErrCreationConflict) {
			if err != nil {
				return err
			}
			// 插话续跑要在同一个持有者上下文里继续出队送达，交给 owner 循环。
			if interjectionResumed {
				return errCloudAgentInterjectionPending
			}
			// 计划催办是独立的一次续跑：登记重启，让运行时带着催办提示词重新拉起。
			if planResumed {
				s.resumeCloudAgentPi(userID, runID)
			}
			return nil
		}
	}

	return repository.ErrCreationConflict
}

var errCloudAgentInterjectionPending = errors.New("pending interjection continuation")
