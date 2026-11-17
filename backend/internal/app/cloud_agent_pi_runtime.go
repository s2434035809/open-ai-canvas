package app

import (
	"context"
	"encoding/json"
	"os"
	"strings"

	agentruntime "yingce/backend/internal/agent/runtime"
	"yingce/backend/internal/agent/yingceagent"
)

// These aliases keep the app coordinator's request shape stable while the
// process lifecycle and loopback bridge live in internal/agent/runtime.
type cloudAgentPiBridge = agentruntime.Bridge

type cloudAgentPiProcessRequest struct {
	ResumeFromCheckpoint bool             `json:"resumeFromCheckpoint,omitempty"`
	TurnID               string           `json:"turnId,omitempty"`
	BridgeURL            string           `json:"bridgeURL"`
	BridgeToken          string           `json:"bridgeToken"`
	SessionJSONL         string           `json:"sessionJSONL,omitempty"`
	RejectedParentRunID  string           `json:"rejectedParentRunId,omitempty"`
	CancelledParentRunID string           `json:"cancelledParentRunId,omitempty"`
	FailedParentRunID    string           `json:"failedParentRunId,omitempty"`
	BootstrapMessages    []map[string]any `json:"bootstrapMessages,omitempty"`
	TurnContext          string           `json:"turnContext,omitempty"`
	SessionId            string           `json:"sessionId,omitempty"`
	UserId               string           `json:"userId,omitempty"`
	CanvasId             string           `json:"canvasId,omitempty"`
	RunId                string           `json:"runId,omitempty"`
	Prompt               string           `json:"prompt"`
	SystemPrompt         string           `json:"systemPrompt"`
	EnabledSkills        []map[string]any `json:"enabledSkills,omitempty"`
	Profile              map[string]any   `json:"profile,omitempty"`
	Memory               map[string]any   `json:"memory,omitempty"`
	Canvas               map[string]any   `json:"canvas,omitempty"`
	Features             map[string]any   `json:"features,omitempty"`
	Tools                []map[string]any `json:"tools"`
	Compaction           map[string]any   `json:"compaction,omitempty"`
	Permissions          map[string]any   `json:"permissions,omitempty"`
	Model                map[string]any   `json:"model"`
}

func runCloudAgentPi(ctx context.Context, request cloudAgentPiProcessRequest, bridge cloudAgentPiBridge) error {
	if err := validatePiRequestBudget(request); err != nil {
		return err
	}
	// Serialize domain context at the process boundary. The process transport
	// carries those documents verbatim and does not own their business schema.
	encoded, err := json.Marshal(request)
	if err != nil {
		return err
	}
	var runtimeRequest agentruntime.ProcessRequest
	if err := json.Unmarshal(encoded, &runtimeRequest); err != nil {
		return err
	}
	if endpoint := strings.TrimSpace(os.Getenv("YINGCE_AGENT_URL")); endpoint != "" {
		return yingceagent.Run(ctx, endpoint, os.Getenv("YINGCE_AGENT_TOKEN"), os.Getenv("YINGCE_AGENT_BRIDGE_HOST"), runtimeRequest, agentruntime.Bridge(bridge))
	}
	return agentruntime.Run(ctx, runtimeRequest, agentruntime.Bridge(bridge))
}
