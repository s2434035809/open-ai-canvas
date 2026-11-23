package app

import (
	"errors"
	"net/http"
	"testing"

	"yingce/backend/internal/model"
	"yingce/backend/internal/platform"
)

func storyboardInputs(shots []model.DramaShot) []DramaStoryboardShotInput {
	inputs := make([]DramaStoryboardShotInput, 0, len(shots))
	for _, shot := range shots {
		inputs = append(inputs, DramaStoryboardShotInput{
			ID: shot.ID, Scene: shot.Scene, SceneCastID: shot.SceneCastID,
			CastIDs: decodeStringList(shot.CastIDsJSON), LookCastIDs: decodeStringList(shot.LookCastIDsJSON), PropIDs: decodeStringList(shot.PropIDsJSON),
			Speaker: shot.Speaker, Dialogue: shot.Dialogue, Action: shot.Action, ShotSize: shot.ShotSize, Camera: shot.Camera,
			ImagePrompt: shot.ImagePrompt, VideoPrompt: shot.VideoPrompt, SourceQuote: shot.SourceQuote,
			SegmentTitle: shot.SegmentTitle, DurationSeconds: float64(shot.DurationMs) / 1000,
		})
	}
	return inputs
}

func TestSaveDramaStoryboardCreatesFromEmptyAndDoesNotGenerate(t *testing.T) {
	svc, fake := newDramaTestService(t)
	svc.coordinator = platform.NewCoordinatorWithRedis(nil, t.Name())
	db, err := fake.db.DB()
	if err != nil {
		t.Fatal(err)
	}
	// 单连接也必须可完成：能力路由不能在写事务里占用第二条连接。
	db.SetMaxOpenConns(1)
	summary, err := svc.CreateDrama("usr-drama", CreateDramaRequest{
		Name: "工作台空白分镜", SourceFormat: "script", Settings: DramaSettings{Models: fakeDramaModels, MediaMode: DramaMediaManual},
		Chapters: []DramaChapterInput{{Title: "第一集", Text: "角色推开门，走进房间。"}},
	})
	if err != nil || len(summary.Episodes) != 1 {
		t.Fatalf("create: %+v %v", summary, err)
	}
	episode := summary.Episodes[0]
	inputs := []DramaStoryboardShotInput{{Scene: "室内", Action: "推门", DurationSeconds: 4}, {Scene: "室内", Action: "走近桌边", DurationSeconds: 6}}
	detail, err := svc.SaveDramaStoryboard("usr-drama", summary.Project.ID, episode.ID, SaveDramaStoryboardRequest{ExpectedRevision: &episode.Revision, Shots: inputs})
	if err != nil {
		t.Fatal(err)
	}
	if len(detail.Shots) != 2 || len(detail.Segments) != 2 || detail.Episode.DurationMs != 10000 || detail.Episode.Revision <= episode.Revision {
		t.Fatalf("saved: %+v", detail)
	}
	for _, segment := range detail.Segments {
		if segment.PromptStatus != model.DramaMediaStale || segment.VideoStatus != model.DramaMediaStale {
			t.Fatalf("manual slots must wait for explicit generation: %+v", segment)
		}
	}
	shots, err := svc.repo.DramaShots(episode.ID)
	if err != nil {
		t.Fatal(err)
	}
	unchanged, err := svc.SaveDramaStoryboard("usr-drama", summary.Project.ID, episode.ID, SaveDramaStoryboardRequest{ExpectedRevision: &detail.Episode.Revision, Shots: storyboardInputs(shots)})
	if err != nil || unchanged.Episode.Revision != detail.Episode.Revision {
		t.Fatalf("unchanged save must preserve revision: %+v %v", unchanged, err)
	}
	runDramaTicks(t, svc, summary.Project.ID, 3)
	if len(fake.requests) != 0 {
		t.Fatalf("saving must not submit paid work: %+v", fake.requests)
	}
	empty, err := svc.SaveDramaStoryboard("usr-drama", summary.Project.ID, episode.ID, SaveDramaStoryboardRequest{ExpectedRevision: &detail.Episode.Revision, Shots: []DramaStoryboardShotInput{}})
	if err != nil || len(empty.Shots) != 0 || len(empty.Segments) != 0 || empty.Episode.ShotCount != 0 || empty.Episode.DurationMs != 0 {
		t.Fatalf("clear: %+v %v", empty, err)
	}
}

func TestSaveDramaStoryboardReordersWithoutReplacingMediaIdentity(t *testing.T) {
	svc, fake := newDramaTestService(t)
	svc.coordinator = platform.NewCoordinatorWithRedis(nil, t.Name())
	summary := createTestDrama(t, svc, DramaReviewAuto)
	projectID := summary.Project.ID
	runDramaTicks(t, svc, projectID, 24)
	summary, err := svc.DramaSummary("usr-drama", projectID)
	if err != nil {
		t.Fatal(err)
	}
	episode := summary.Episodes[0]
	shots, _ := svc.repo.DramaShots(episode.ID)
	segments, _ := svc.repo.DramaSegments(episode.ID)
	if len(segments) != 2 || len(shots) != 2 {
		t.Fatalf("need two produced segments: %+v", segments)
	}
	inputs := storyboardInputs([]model.DramaShot{shots[1], shots[0]})
	var takesBefore int64
	fake.db.Model(&model.DramaTake{}).Where("project_id = ?", projectID).Count(&takesBefore)
	detail, err := svc.SaveDramaStoryboard("usr-drama", projectID, episode.ID, SaveDramaStoryboardRequest{ExpectedRevision: &episode.Revision, Shots: inputs})
	if err != nil {
		t.Fatal(err)
	}
	updated, _ := svc.repo.DramaSegments(episode.ID)
	if detail.Shots[0].ID != shots[1].ID || updated[0].ID != segments[1].ID || updated[1].ID != segments[0].ID || updated[0].VideoResourceID != segments[1].VideoResourceID || updated[1].VideoResourceID != segments[0].VideoResourceID {
		t.Fatalf("reorder must preserve media identity: %+v", updated)
	}
	for _, segment := range updated {
		if segment.VideoStatus != model.DramaMediaStale {
			t.Fatalf("reordered continuity must go stale: %+v", segment)
		}
	}
	var takesAfter int64
	fake.db.Model(&model.DramaTake{}).Where("project_id = ?", projectID).Count(&takesAfter)
	if takesBefore != takesAfter || !detail.Episode.FinalStale || detail.Episode.MediaReleased {
		t.Fatalf("history must remain and final must be marked stale: %+v", detail.Episode)
	}
	paidBefore := len(fake.requests)
	runDramaTicks(t, svc, projectID, 3)
	if len(fake.requests) != paidBefore {
		t.Fatal("reorder silently submitted paid generation")
	}
	_, err = svc.SaveDramaStoryboard("usr-drama", projectID, episode.ID, SaveDramaStoryboardRequest{ExpectedRevision: &episode.Revision, Shots: inputs})
	var conflict *AppError
	if !errors.As(err, &conflict) || conflict.Status != http.StatusConflict {
		t.Fatalf("stale revision must conflict: %v", err)
	}
	if _, err := svc.SaveDramaStoryboard("other", projectID, episode.ID, SaveDramaStoryboardRequest{ExpectedRevision: &detail.Episode.Revision, Shots: inputs}); err == nil {
		t.Fatal("another user must not edit the shared short-drama data")
	}
}

func TestSaveDramaStoryboardRejectsInvalidReferencesAndInterleavingAtomically(t *testing.T) {
	svc, fake := newDramaTestService(t)
	svc.coordinator = platform.NewCoordinatorWithRedis(nil, t.Name())
	summary := createTestDrama(t, svc, DramaReviewAuto)
	runDramaTicks(t, svc, summary.Project.ID, 24)
	summary, _ = svc.DramaSummary("usr-drama", summary.Project.ID)
	episode := summary.Episodes[0]
	shots, _ := svc.repo.DramaShots(episode.ID)
	before := storyboardInputs(shots)
	for _, scenario := range []struct {
		name string
		edit func([]DramaStoryboardShotInput) []DramaStoryboardShotInput
	}{
		{"unknown shot", func(in []DramaStoryboardShotInput) []DramaStoryboardShotInput { in[0].ID = "foreign-shot"; return in }},
		{"duplicate shot", func(in []DramaStoryboardShotInput) []DramaStoryboardShotInput { return append(in, in[0]) }},
		{"foreign cast", func(in []DramaStoryboardShotInput) []DramaStoryboardShotInput {
			in[0].CastIDs = []string{"foreign-cast"}
			return in
		}},
		{"wrong scene kind", func(in []DramaStoryboardShotInput) []DramaStoryboardShotInput {
			in[0].SceneCastID = in[0].CastIDs[0]
			return in
		}},
		{"zero duration", func(in []DramaStoryboardShotInput) []DramaStoryboardShotInput { in[0].DurationSeconds = 0; return in }},
		{"model duration", func(in []DramaStoryboardShotInput) []DramaStoryboardShotInput { in[0].DurationSeconds = 11; return in }},
		{"interleaved segment", func(in []DramaStoryboardShotInput) []DramaStoryboardShotInput {
			clone := shots[0]
			clone.ID, clone.Position = newID(), 2
			if err := fake.db.Create(&clone).Error; err != nil {
				t.Fatal(err)
			}
			return append(in, storyboardInputs([]model.DramaShot{clone})[0])
		}},
	} {
		t.Run(scenario.name, func(t *testing.T) {
			inputs := scenario.edit(append([]DramaStoryboardShotInput{}, before...))
			if _, err := svc.SaveDramaStoryboard("usr-drama", summary.Project.ID, episode.ID, SaveDramaStoryboardRequest{ExpectedRevision: &episode.Revision, Shots: inputs}); err == nil {
				t.Fatal("invalid whole-table save must fail")
			}
			current, err := svc.repo.DramaEpisode(summary.Project.ID, episode.ID)
			if err != nil || current.Revision != episode.Revision {
				t.Fatalf("failed validation changed revision: %+v %v", current, err)
			}
			unchanged, _ := svc.repo.DramaShot(summary.Project.ID, shots[0].ID)
			if *unchanged != shots[0] {
				t.Fatal("failed validation changed a shot")
			}
		})
	}
}
