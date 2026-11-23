package app

import (
	"context"
	"testing"

	"yingce/backend/internal/model"
	"yingce/backend/internal/platform"
)

func manualComposeFixture(t *testing.T) (*Service, *fakeDramaBackend, string, string, []model.DramaSegment) {
	t.Helper()
	svc, fake := newDramaTestService(t)
	svc.coordinator = platform.NewCoordinatorWithRedis(nil, t.Name())
	summary, err := svc.CreateDrama("usr-drama", CreateDramaRequest{
		Name: "手工合成", SourceFormat: "script", Settings: DramaSettings{Models: fakeDramaModels, MediaMode: DramaMediaManual},
		Chapters: []DramaChapterInput{{Title: "第一集", Text: "角色推门，走到桌边。"}},
	})
	if err != nil || len(summary.Episodes) != 1 {
		t.Fatalf("create: %+v %v", summary, err)
	}
	projectID, episode := summary.Project.ID, summary.Episodes[0]
	_, err = svc.SaveDramaStoryboard("usr-drama", projectID, episode.ID, SaveDramaStoryboardRequest{
		ExpectedRevision: &episode.Revision,
		Shots:            []DramaStoryboardShotInput{{Scene: "室内", Action: "推门", DurationSeconds: 4}, {Scene: "室内", Action: "走到桌边", DurationSeconds: 6}},
	})
	if err != nil {
		t.Fatal(err)
	}
	segments, err := svc.repo.DramaSegments(episode.ID)
	if err != nil || len(segments) != 2 {
		t.Fatalf("segments: %+v %v", segments, err)
	}
	for i := range segments {
		resourceID := fake.resource("usr-drama", "video", "video/mp4")
		duration := int64(4100 + i*2000)
		if err := fake.db.Model(&model.Resource{}).Where("id = ?", resourceID).Update("duration_ms", duration).Error; err != nil {
			t.Fatal(err)
		}
		if _, err := svc.repo.UpdateDramaSegmentRevision(segments[i].ID, segments[i].Revision, map[string]any{
			"video_status": model.DramaMediaReady, "video_resource_id": resourceID, "video_seconds": 10,
		}); err != nil {
			t.Fatal(err)
		}
		segments[i].VideoResourceID = resourceID
	}
	return svc, fake, projectID, episode.ID, segments
}

func TestDramaManualComposeKeepsProductionStatusRenderOnly(t *testing.T) {
	for _, status := range []string{model.DramaStatusDraft, model.DramaStatusPaused, model.DramaStatusCompleted} {
		t.Run(status, func(t *testing.T) {
			svc, fake, projectID, episodeID, segments := manualComposeFixture(t)
			production, err := svc.repo.DramaProduction(projectID)
			if err != nil {
				t.Fatal(err)
			}
			settings := parseDramaSettings(production.SettingsJSON)
			settings.Models = DramaModels{}
			settingsJSON := encodeDramaSettings(settings)
			if err := svc.repo.UpdateDramaProduction(projectID, map[string]any{
				"status": status, "pause_reason": "保留制作状态", "budget_microcredits": 1,
				"settings_json": settingsJSON, "draft_json": `{"source":"保留剧本草稿"}`,
			}); err != nil {
				t.Fatal(err)
			}
			seedDramaBillingOrder(t, fake.db, projectID, "manual-held", model.BillingOrder{AmountMicrocredits: 100, Status: model.BillingStatusReserved})
			for _, kind := range []string{model.DramaJobBible, model.DramaJobPlan, model.DramaJobCastExtract, model.DramaJobCastImage, model.DramaJobScript, model.DramaJobSegmentPrompt, model.DramaJobSegmentVideo} {
				if err := svc.repo.CreateDramaJobs([]model.DramaJob{{ID: newID(), ProjectID: projectID, EpisodeID: episodeID, ShotID: segments[0].ID, Kind: kind, Status: model.DramaJobQueued, Priority: dramaPriorityBible}}); err != nil {
					t.Fatal(err)
				}
			}
			composed, err := svc.ComposeDramaEpisode("usr-drama", projectID, episodeID)
			if err != nil {
				t.Fatal(err)
			}
			repeated, err := svc.ComposeDramaEpisode("usr-drama", projectID, episodeID)
			if err != nil || repeated.Episode.Revision != composed.Episode.Revision {
				t.Fatalf("compose must be idempotent while pending: %+v %v", repeated.Episode, err)
			}
			// 必须经实际 selector 和项目租约推进，不能只直接调用单项目 tick。
			for range 4 {
				svc.tickDramaProductions(context.Background())
			}
			current, err := svc.repo.DramaProduction(projectID)
			if err != nil || current.Status != status || current.PauseReason != "保留制作状态" || current.SettingsJSON != settingsJSON || current.DraftJSON != `{"source":"保留剧本草稿"}` {
				t.Fatalf("manual render changed production: %+v %v", current, err)
			}
			detail, err := svc.DramaEpisodeDetail("usr-drama", projectID, episodeID)
			if err != nil || detail.Episode.Stage != model.DramaEpisodeDone || detail.Episode.FinalResourceID == "" || detail.Episode.FinalStale || detail.Episode.DurationMs != 10200 {
				t.Fatalf("manual render did not finish: %+v %v", detail.Episode, err)
			}
			if len(fake.requests) != 1 || fake.requests[0].Type != model.TaskTypeTimelineRender || len(fake.renders) != 1 {
				t.Fatalf("manual compose must dispatch exactly one local render: %+v %v", fake.requests, fake.byKind)
			}
			for i, clip := range fake.renders[0].Clips {
				if clip.DirectMedia == nil || clip.DirectMedia.ID != segments[i].VideoResourceID || clip.DurationMs != int64(4100+i*2000) {
					t.Fatalf("must compose adopted videos in order with measured duration: %+v", clip)
				}
			}
			pending, err := svc.repo.DramaJobsByStatus(projectID, model.DramaJobQueued)
			if err != nil || len(pending) != 7 {
				t.Fatalf("paid jobs must remain queued: %+v %v", pending, err)
			}
		})
	}
}

func TestDramaManualComposeFailureNeedsExplicitRetry(t *testing.T) {
	svc, fake, projectID, episodeID, _ := manualComposeFixture(t)
	fake.fail = func(req CreateTaskRequest) bool { return req.Type == model.TaskTypeTimelineRender }
	if _, err := svc.ComposeDramaEpisode("usr-drama", projectID, episodeID); err != nil {
		t.Fatal(err)
	}
	svc.tickDramaProductions(context.Background())
	episode, err := svc.repo.DramaEpisode(projectID, episodeID)
	if err != nil || episode.Error == "" {
		t.Fatalf("render error must be visible: %+v %v", episode, err)
	}
	for range 3 {
		svc.tickDramaProductions(context.Background())
	}
	jobs, err := svc.repo.DramaJobsByStatus(projectID, model.DramaJobFailed)
	if err != nil || len(jobs) != 1 || jobs[0].Kind != model.DramaJobRender {
		t.Fatalf("failure must not continuously requeue: %+v %v", jobs, err)
	}
	fake.fail = nil
	if _, err := svc.ComposeDramaEpisode("usr-drama", projectID, episodeID); err != nil {
		t.Fatal(err)
	}
	for range 3 {
		svc.tickDramaProductions(context.Background())
	}
	episode, err = svc.repo.DramaEpisode(projectID, episodeID)
	if err != nil || episode.Stage != model.DramaEpisodeDone || episode.Error != "" || fake.byKind["render"] != 1 {
		t.Fatalf("explicit retry must finish: %+v %v %v", episode, fake.byKind, err)
	}
}

func TestDramaManualComposeRequiresAllAdoptedVideos(t *testing.T) {
	svc, fake, projectID, episodeID, segments := manualComposeFixture(t)
	if err := fake.db.Model(&model.DramaSegment{}).Where("id = ?", segments[1].ID).Update("video_status", model.DramaMediaStale).Error; err != nil {
		t.Fatal(err)
	}
	if _, err := svc.ComposeDramaEpisode("usr-drama", projectID, episodeID); err == nil {
		t.Fatal("must reject an unadopted/stale video")
	}
	svc.tickDramaProductions(context.Background())
	if len(fake.requests) != 0 {
		t.Fatal("invalid compose must not schedule any task")
	}
}

func TestDramaManualCompletedEditingDoesNotReopenPipeline(t *testing.T) {
	svc, fake, projectID, episodeID, segments := manualComposeFixture(t)
	if err := svc.repo.UpdateDramaProduction(projectID, map[string]any{"status": model.DramaStatusCompleted}); err != nil {
		t.Fatal(err)
	}
	shots, err := svc.repo.DramaShots(episodeID)
	if err != nil {
		t.Fatal(err)
	}
	action := "重新编辑推门动作"
	if _, err := svc.UpdateDramaShot("usr-drama", projectID, shots[0].ID, UpdateDramaShotRequest{Action: &action}); err != nil {
		t.Fatal(err)
	}
	resourceID := fake.resource("usr-drama", "video", "video/mp4")
	if err := fake.db.Model(&model.Resource{}).Where("id = ?", resourceID).Update("duration_ms", 5000).Error; err != nil {
		t.Fatal(err)
	}
	if _, err := svc.adoptDramaSegmentVideoDeferred("usr-drama", projectID, episodeID, segments[0].SegmentIndex, AdoptDramaSegmentVideoRequest{ResourceID: resourceID}); err != nil {
		t.Fatal(err)
	}
	runDramaTicks(t, svc, projectID, 3)
	production, err := svc.repo.DramaProduction(projectID)
	if err != nil || production.Status != model.DramaStatusCompleted || len(fake.requests) != 0 {
		t.Fatalf("editing/adopting manual media reopened AI: %+v %v %v", production, fake.byKind, err)
	}
}

func TestDramaReopenPreservesManualStateAndAutomaticBehavior(t *testing.T) {
	for _, mode := range []string{DramaMediaManual, DramaMediaAuto} {
		for _, status := range []string{model.DramaStatusDraft, model.DramaStatusPaused, model.DramaStatusCompleted, model.DramaStatusRunning} {
			t.Run(mode+"/"+status, func(t *testing.T) {
				svc, _, projectID, _, _ := manualComposeFixture(t)
				production, err := svc.repo.DramaProduction(projectID)
				if err != nil {
					t.Fatal(err)
				}
				settings := parseDramaSettings(production.SettingsJSON)
				settings.MediaMode = mode
				if err := svc.repo.UpdateDramaProduction(projectID, map[string]any{"status": status, "settings_json": encodeDramaSettings(settings)}); err != nil {
					t.Fatal(err)
				}
				production, _ = svc.repo.DramaProduction(projectID)
				if err := svc.reopenDrama(production); err != nil {
					t.Fatal(err)
				}
				production, err = svc.repo.DramaProduction(projectID)
				want := status
				if mode == DramaMediaAuto && status == model.DramaStatusCompleted {
					want = model.DramaStatusRunning
				}
				if err != nil || production.Status != want {
					t.Fatalf("reopen: want %s got %+v %v", want, production, err)
				}
			})
		}
	}
}

func TestDramaManualRenderWaitDoesNotRequirePipelineResume(t *testing.T) {
	svc, _, projectID, episodeID, _ := manualComposeFixture(t)
	production, err := svc.repo.DramaProduction(projectID)
	if err != nil {
		t.Fatal(err)
	}
	jobs := []model.DramaJob{
		{ID: newID(), ProjectID: projectID, EpisodeID: episodeID, Status: model.DramaJobQueued, Kind: model.DramaJobRender},
		{ID: newID(), ProjectID: projectID, EpisodeID: episodeID, Status: model.DramaJobQueued, Kind: model.DramaJobScript},
	}
	if err := svc.repo.CreateDramaJobs(jobs); err != nil {
		t.Fatal(err)
	}
	wait, err := svc.dramaDispatchWaits(production)
	if err != nil {
		t.Fatal(err)
	}
	if got := wait(DramaJobView{ID: jobs[0].ID, Kind: jobs[0].Kind, Status: jobs[0].Status}); got != "" {
		t.Fatalf("local render must be dispatchable while draft: %s", got)
	}
	if got := wait(DramaJobView{ID: jobs[1].ID, Kind: jobs[1].Kind, Status: jobs[1].Status}); got == "" {
		t.Fatal("paid work must still wait for explicit resume")
	}
}
