package app

import (
	"encoding/json"
	"strings"
	"testing"

	"yingce/backend/internal/model"
	"yingce/backend/internal/repository"
)

func canvasMediaSettingsRun(t *testing.T, s *Service, args cloudAgentMediaArgs, settings *CloudAgentCreationMedia) (*model.CloudAgentExecution, cloudAgentRuntime) {
	t.Helper()
	req := agentTestRequest()
	req.PermissionMode = "request_approval"
	req.Budget.MaxGenerationTasks, req.Budget.MaxVideoSeconds = 2, 24
	req.MediaSettings = settings
	root, err := s.CreateCloudAgentRun("user", req, "")
	if err != nil {
		t.Fatal(err)
	}
	run, state := agentInterjectionState(t, s, root.ID)
	state.ActiveTaskID, state.Calls = "", []cloudAgentCall{agentMediaCall(args)}
	if err := s.repo.MutateCloudAgentRun(run, func(current *model.CloudAgentExecution, _ *repository.Repository) error {
		return cloudAgentSave(current, &state)
	}); err != nil {
		t.Fatal(err)
	}
	return agentInterjectionState(t, s, root.ID)
}

func TestCanvasMediaSettingsRequireBoundCanvasAndKeepAttachmentBoundary(t *testing.T) {
	for _, test := range []struct {
		name string
		edit func(*CloudAgentRequest)
		want string
	}{
		{name: "unbound", edit: func(req *CloudAgentRequest) { req.CanvasID, req.ContextScope = "", nil }, want: "媒体生成设置需要绑定画布"},
		{name: "creation attachment", edit: func(req *CloudAgentRequest) { req.AttachmentMode = "replace" }, want: "画布 Agent 不接受 creation 素材"},
	} {
		t.Run(test.name, func(t *testing.T) {
			req := agentTestRequest()
			req.MediaSettings = &CloudAgentCreationMedia{Video: &CloudAgentCreationMediaChoice{Selection: CloudAgentMediaModelSelection{ChannelID: "channel", ChannelModelKey: "seedance-test"}, ParameterMode: "auto"}}
			test.edit(&req)
			if err := validateCloudAgentRequest(&req); err == nil || !strings.Contains(err.Error(), test.want) {
				t.Fatalf("expected %q, got %v", test.want, err)
			}
		})
	}
}

func TestCanvasImageMediaSettingsReachTaskAdmission(t *testing.T) {
	for _, logical := range []bool{false, true} {
		t.Run(map[bool]string{false: "channel", true: "logical"}[logical], func(t *testing.T) {
			s, db, args := agentMediaFixture(t)
			imageModel := seedAgentLogicalImageModel(t, s, db)
			selection := CloudAgentMediaModelSelection{ChannelID: "agent-image-channel", ChannelModelKey: "gpt-image-2.5-sunburst"}
			if logical {
				selection = CloudAgentMediaModelSelection{LogicalModelID: imageModel.ID}
			}
			settings := &CloudAgentCreationMedia{Image: &CloudAgentCreationMediaChoice{Selection: selection, ParameterMode: "manual", Size: "2048x2048", ImageResolution: "2k", Quality: "high", Count: 4}}
			args.Mode, args.Duration, args.VideoGenerateAudio = "image", 0, nil
			args.ChannelModelKey, args.Size, args.Quality = "text-test", "model-invented-size", "model-invented-quality"
			args.ReferenceNodeIDs, args.SourceNodeID = nil, ""
			run, state := canvasMediaSettingsRun(t, s, args, settings)
			request, plan, err := s.prepareCloudAgentMedia(run, &state, state.Calls[0])
			if err != nil {
				t.Fatal(err)
			}
			request.creationPrepare = &creationTaskPreparation{}
			task, err := s.CreateTask("user", request)
			if err != nil {
				t.Fatal(err)
			}
			if err := s.applyCloudAgentResolvedMediaDefaults(&request, plan, task); err != nil {
				t.Fatal(err)
			}
			config := request.Input["config"].(map[string]any)
			if plan.Args.LogicalModelID != selection.LogicalModelID || plan.Args.Count != 4 || stringValue(config["count"]) != "4" || stringValue(config["size"]) != "2048x2048" || stringValue(config["imageResolution"]) != "2k" || stringValue(config["quality"]) != "high" {
				t.Fatalf("selected image parameters did not survive admission: args=%+v config=%#v", plan.Args, config)
			}
			if !logical && (plan.Args.ChannelID != selection.ChannelID || plan.Args.ChannelModelKey != selection.ChannelModelKey) {
				t.Fatalf("tool-selected model replaced the user's model: %+v", plan.Args)
			}
			var tasks int64
			db.Model(&model.Task{}).Where("type = ?", "canvas_image").Count(&tasks)
			if tasks != 0 {
				t.Fatal("dry admission submitted an image task before approval")
			}
		})
	}
}

func TestCanvasVideoMediaSettingsApplyModelAndManualParameters(t *testing.T) {
	for _, manual := range []bool{false, true} {
		t.Run(map[bool]string{false: "automatic parameters", true: "manual parameters"}[manual], func(t *testing.T) {
			s, _, args := agentMediaFixture(t)
			choice := &CloudAgentCreationMediaChoice{Selection: CloudAgentMediaModelSelection{ChannelID: "channel", ChannelModelKey: "seedance-test"}, ParameterMode: "auto"}
			if manual {
				choice.ParameterMode, choice.Size, choice.Quality, choice.DurationSeconds = "manual", "16:9", "1080p", 8
			}
			args.ChannelID, args.ChannelModelKey = "", ""
			args.Size, args.Quality, args.Duration = "9:16", "720p", 6
			run, state := canvasMediaSettingsRun(t, s, args, &CloudAgentCreationMedia{Video: choice})
			request, plan, err := s.prepareCloudAgentMedia(run, &state, state.Calls[0])
			if err != nil {
				t.Fatal(err)
			}
			wantSize, wantQuality, wantDuration := "9:16", "720p", "6"
			if manual {
				wantSize, wantQuality, wantDuration = "16:9", "1080p", "8"
			}
			config := request.Input["config"].(map[string]any)
			if plan.Args.ChannelID != "channel" || plan.Args.ChannelModelKey != "seedance-test" || stringValue(config["size"]) != wantSize || stringValue(config["vquality"]) != wantQuality || stringValue(config["videoSeconds"]) != wantDuration {
				t.Fatalf("video settings did not reach the task: args=%+v config=%#v", plan.Args, config)
			}
			request.creationPrepare = &creationTaskPreparation{}
			task, err := s.CreateTask("user", request)
			if err != nil {
				t.Fatal(err)
			}
			if err := s.applyCloudAgentResolvedMediaDefaults(&request, plan, task); err != nil {
				t.Fatal(err)
			}
		})
	}
}

func TestCanvasMediaSettingsDoNotOverrideEditedApproval(t *testing.T) {
	s, db, args := agentMediaFixture(t)
	choice := &CloudAgentCreationMediaChoice{Selection: CloudAgentMediaModelSelection{ChannelID: "channel", ChannelModelKey: "seedance-test"}, ParameterMode: "manual", Size: "9:16", Quality: "720p", DurationSeconds: 12}
	run, state := canvasMediaSettingsRun(t, s, args, &CloudAgentCreationMedia{Video: choice})
	if err := s.advanceCloudAgentTool(run, &state); err != nil {
		t.Fatal(err)
	}
	run, state = agentInterjectionState(t, s, run.ID)
	if state.Approval == nil {
		t.Fatalf("missing media approval: status=%s failure=%s", run.Status, run.FailureMessage)
	}
	approvalID := state.Approval.ID
	seconds, audio := 8, false
	settings := CloudAgentMediaSettings{ChannelID: "channel", ChannelModelKey: "seedance-test", Size: "16:9", Quality: "1080p", DurationSeconds: &seconds, VideoGenerateAudio: &audio}
	for i := 0; i < 2; i++ {
		if err := s.DecideCloudAgentApproval("user", run.ID, approvalID, "approve", "", &settings); err != nil {
			t.Fatal(err)
		}
	}
	if err := s.advanceCloudAgentByID("user", run.ID); err != nil {
		t.Fatal(err)
	}
	_, state = agentInterjectionState(t, s, run.ID)
	task, err := s.repo.TaskForUser("user", state.MediaTaskID)
	if err != nil {
		t.Fatal(err)
	}
	var input canvasGenerationInput
	if err := json.Unmarshal([]byte(task.InputJSON), &input); err != nil {
		t.Fatal(err)
	}
	if input.Config.Size != "16:9" || input.Config.VQuality != "1080p" || input.Config.VideoSeconds != "8" || input.Config.VideoGenerateAudio != "false" {
		t.Fatalf("homepage settings replaced the edited approval: %+v", input.Config)
	}
	var tasks int64
	db.Model(&model.Task{}).Where("type = ?", "canvas_video").Count(&tasks)
	if tasks != 1 {
		t.Fatalf("approval replay created %d video tasks", tasks)
	}
}
