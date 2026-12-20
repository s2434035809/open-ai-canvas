package app

import (
	"fmt"

	"yingce/backend/internal/model"
	"yingce/backend/internal/repository"
)

func cloudAgentOutputViolation(text string, callCount int) string {
	if len(text) > cloudAgentMaxOutputBytes {
		return fmt.Sprintf("正文 %d 字节，超过单步 %d 字节上限", len(text), cloudAgentMaxOutputBytes)
	}
	if callCount > cloudAgentMaxToolCalls {
		return fmt.Sprintf("一次发起了 %d 个工具调用，超过单步 %d 个上限", callCount, cloudAgentMaxToolCalls)
	}
	return ""
}

func (s *Service) correctCloudAgentOutput(run *model.CloudAgentExecution, state *cloudAgentRuntime, violation string) error {
	return s.repo.MutateCloudAgent(run.UserID, run.ID, run.Revision, func(current *model.CloudAgentExecution, _ *repository.Repository) error {
		state.Canonical.Messages = append(state.Canonical.Messages, cloudAgentRuntimeMessage(cloudAgentRuntimeContext{
			Kind: cloudAgentContextInvalidOutput, Detail: violation,
			MaxOutputBytes: cloudAgentMaxOutputBytes, MaxToolCalls: cloudAgentMaxToolCalls,
		}))
		state.ActiveTaskID = ""
		state.Calls = nil
		state.CallIndex = 0
		return cloudAgentSave(current, state)
	})
}

func cloudAgentTruncatedToolArguments(task *model.Task) bool {
	if task == nil {
		return false
	}
	return agentModelTaskReason(task) == agentModelFailureArguments
}

func cloudAgentOutputLimitExceeded(task *model.Task) bool {
	diagnostic := taskExecutionDiagnostic(task)
	return diagnostic != nil && diagnostic.AgentToolStream != nil && diagnostic.AgentToolStream.Failure == agentToolStreamOutputLimit
}

const cloudAgentEmptyOutputLimitDetail = "上一轮思考内容耗尽了单步输出上限，尚未产出正文或工具调用；请大幅精简思考过程，直接发出关键工具调用或简明答复，大块写入可分步完成"

func cloudAgentEmptyOutputContext(task *model.Task) cloudAgentRuntimeContext {
	context := cloudAgentRuntimeContext{Kind: cloudAgentContextEmptyOutput}
	if cloudAgentOutputLimitExceeded(task) {
		context.Detail = cloudAgentEmptyOutputLimitDetail
	}
	return context
}

const cloudAgentTruncatedOutputLimitDetail = "上游报告已达到本步输出长度上限，工具调用批次未完成；当前重试已关闭深度思考以释放输出预算，请直接发出精简后的工具调用，单次写入内容过长时请拆分为多次小批量调用（如先建节点再分批写入分镜行）"

func cloudAgentTruncatedArgumentsContext(task *model.Task) cloudAgentRuntimeContext {
	context := cloudAgentRuntimeContext{Kind: cloudAgentContextTruncatedArguments}
	if cloudAgentOutputLimitExceeded(task) {
		context.Detail = cloudAgentTruncatedOutputLimitDetail
	}
	return context
}

func (s *Service) correctCloudAgentTruncatedCalls(run *model.CloudAgentExecution, state *cloudAgentRuntime, tasks ...*model.Task) error {
	var task *model.Task
	if len(tasks) > 0 {
		task = tasks[0]
	}
	return s.repo.MutateCloudAgent(run.UserID, run.ID, run.Revision, func(current *model.CloudAgentExecution, _ *repository.Repository) error {
		state.Canonical.Messages = append(state.Canonical.Messages, cloudAgentRuntimeMessage(cloudAgentTruncatedArgumentsContext(task)))
		if cloudAgentOutputLimitExceeded(task) {
			state.ForceThinkingOff = true
			state.BoostStepOutputBudget = true
		}
		state.ActiveTaskID = ""
		state.Calls = nil
		state.CallIndex = 0
		return cloudAgentSave(current, state)
	})
}
