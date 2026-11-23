package app

import (
	"errors"
	"fmt"
	"math"
	"net/http"
	"strings"
	"time"
	"unicode/utf8"

	"yingce/backend/internal/model"
	"yingce/backend/internal/production"
	"yingce/backend/internal/repository"
)

type SaveDramaStoryboardRequest struct {
	ExpectedRevision *int64                     `json:"expectedRevision"`
	Shots            []DramaStoryboardShotInput `json:"shots"`
}

type DramaStoryboardShotInput struct {
	ID              string   `json:"id"`
	Scene           string   `json:"scene"`
	SceneCastID     string   `json:"sceneCastId"`
	CastIDs         []string `json:"castIds"`
	LookCastIDs     []string `json:"lookCastIds"`
	PropIDs         []string `json:"propIds"`
	Speaker         string   `json:"speaker"`
	Dialogue        string   `json:"dialogue"`
	Action          string   `json:"action"`
	ShotSize        string   `json:"shotSize"`
	Camera          string   `json:"camera"`
	ImagePrompt     string   `json:"imagePrompt"`
	VideoPrompt     string   `json:"videoPrompt"`
	DurationSeconds float64  `json:"durationSeconds"`
	SourceQuote     string   `json:"sourceQuote"`
	SegmentTitle    string   `json:"segmentTitle"`
}

// SaveDramaStoryboard 与完整项目页共用镜头和剧情段，不另建一份工作台分镜。
// 既有剧情段保持身份；保存只更新意图，所有新建或变更媒体等待用户明确生成。
func (s *Service) SaveDramaStoryboard(userID, projectID, episodeID string, req SaveDramaStoryboardRequest) (DramaEpisodeDetail, error) {
	project, p, err := s.dramaForUser(userID, projectID)
	if err != nil {
		return DramaEpisodeDetail{}, err
	}
	if req.ExpectedRevision == nil || *req.ExpectedRevision < 1 {
		return DramaEpisodeDetail{}, BadAuthRequest("请提供当前集版本后保存分镜")
	}
	if req.Shots == nil || len(req.Shots) > production.MaxScriptShots {
		return DramaEpisodeDetail{}, BadAuthRequest(fmt.Sprintf("请提供分镜列表，单集最多 %d 个镜头", production.MaxScriptShots))
	}
	release, err := s.lockDramaSchedule(project.ID)
	if err != nil {
		return DramaEpisodeDetail{}, err
	}
	defer release()
	episode, err := s.repo.DramaEpisode(project.ID, episodeID)
	if err != nil {
		return DramaEpisodeDetail{}, dramaLookupError(err)
	}
	if episode.Revision != *req.ExpectedRevision {
		return DramaEpisodeDetail{}, NewAppError(http.StatusConflict, "本集分镜已被修改，请重新读取后再保存")
	}
	oldShots, err := s.repo.DramaShots(episode.ID)
	if err != nil {
		return DramaEpisodeDetail{}, err
	}
	oldSegments, err := s.repo.DramaSegments(episode.ID)
	if err != nil {
		return DramaEpisodeDetail{}, err
	}
	casts, err := s.repo.DramaCasts(project.ID)
	if err != nil {
		return DramaEpisodeDetail{}, err
	}
	// 能力路由可能读取同一连接池，先完成校验再取得事务写锁。
	// 提交时仍原子比较版本，任何并发镜头修改都会让本次保存失败。
	edit, err := s.prepareDramaStoryboard(project.ID, episode.ID, p, oldShots, oldSegments, casts, req.Shots)
	if err != nil {
		return DramaEpisodeDetail{}, err
	}
	err = s.repo.WithDramaEpisodeRevision(project.ID, episodeID, *req.ExpectedRevision, func(repo *repository.Repository) error {
		return repo.SaveDramaStoryboard(*episode, edit)
	})
	if errors.Is(err, repository.ErrDramaEpisodeRevisionConflict) {
		return DramaEpisodeDetail{}, NewAppError(http.StatusConflict, "本集分镜已被修改，请重新读取后再保存")
	}
	if err != nil {
		return DramaEpisodeDetail{}, err
	}
	return s.DramaEpisodeDetail(userID, project.ID, episodeID)
}

func (s *Service) prepareDramaStoryboard(projectID, episodeID string, p *model.DramaProduction, oldShots []model.DramaShot, oldSegments []model.DramaSegment, casts []model.DramaCast, inputs []DramaStoryboardShotInput) (repository.DramaStoryboardEdit, error) {
	edit := repository.DramaStoryboardEdit{ChangedSegments: map[string]bool{}}
	byID := make(map[string]model.DramaShot, len(oldShots))
	for _, shot := range oldShots {
		byID[shot.ID] = shot
	}
	segmentsByIndex := make(map[int]model.DramaSegment, len(oldSegments))
	for _, segment := range oldSegments {
		segmentsByIndex[segment.SegmentIndex] = segment
	}
	castByID := make(map[string]model.DramaCast, len(casts))
	for _, cast := range casts {
		castByID[cast.ID] = cast
	}
	seen, closed := map[string]bool{}, map[string]bool{}
	lastGroup := ""
	now := time.Now()
	for index, input := range inputs {
		id := strings.TrimSpace(input.ID)
		shot, exists := byID[id]
		if id != "" && (!exists || seen[id]) {
			return edit, BadAuthRequest("镜头不存在、重复或不属于当前集")
		}
		seen[id] = true
		group := "new:" + itoa(index)
		var segment model.DramaSegment
		if exists {
			var ok bool
			segment, ok = segmentsByIndex[shot.SegmentIndex]
			if !ok {
				return edit, NewAppError(http.StatusConflict, "剧情段已变化，请重新读取本集")
			}
			group = segment.ID
		} else {
			shot = model.DramaShot{ID: newID(), ProjectID: projectID, EpisodeID: episodeID, Transition: production.TransitionCut, CastIDsJSON: "[]", LookCastIDsJSON: "[]", PropIDsJSON: "[]", CreatedAt: now}
			segment = model.DramaSegment{ID: newID(), ProjectID: projectID, EpisodeID: episodeID, PromptStatus: model.DramaMediaStale, VideoStatus: model.DramaMediaStale, Revision: 1, CreatedAt: now, UpdatedAt: now}
		}
		if group != lastGroup {
			if closed[group] {
				return edit, BadAuthRequest("同一剧情段的镜头需保持相邻；可段内排序或整段移动")
			}
			closed[group] = true
			segment.SegmentIndex = len(edit.Segments)
			edit.Segments = append(edit.Segments, segment)
			lastGroup = group
		}
		previous := shot
		shot.Position, shot.SegmentIndex = index, len(edit.Segments)-1
		for _, field := range []struct {
			target *string
			value  string
			limit  int
		}{
			{&shot.Scene, input.Scene, 120}, {&shot.Speaker, input.Speaker, 60}, {&shot.Dialogue, input.Dialogue, dramaMaxDialogueRunes},
			{&shot.Action, input.Action, 1000}, {&shot.ShotSize, input.ShotSize, 30}, {&shot.Camera, input.Camera, 60},
			{&shot.ImagePrompt, input.ImagePrompt, 2000}, {&shot.VideoPrompt, input.VideoPrompt, 2000},
			{&shot.SourceQuote, input.SourceQuote, 300}, {&shot.SegmentTitle, input.SegmentTitle, 120},
		} {
			value := strings.TrimSpace(field.value)
			if utf8.RuneCountInString(value) > field.limit {
				return edit, BadAuthRequest(fmt.Sprintf("第 %d 镜内容过长", index+1))
			}
			*field.target = value
		}
		if math.IsNaN(input.DurationSeconds) || math.IsInf(input.DurationSeconds, 0) || input.DurationSeconds < 1 || input.DurationSeconds > production.MaxStoryboardShotSeconds {
			return edit, BadAuthRequest(fmt.Sprintf("第 %d 镜时长需为 1–%d 秒", index+1, production.MaxStoryboardShotSeconds))
		}
		shot.DurationMs = int64(math.Round(input.DurationSeconds * 1000))
		shot.SceneCastID = strings.TrimSpace(input.SceneCastID)
		if shot.SceneCastID != "" {
			if cast, ok := castByID[shot.SceneCastID]; !ok || cast.Kind != "scene" || cast.ParentID != "" {
				return edit, BadAuthRequest("场景设定不存在或不属于当前作品")
			}
		}
		for _, reference := range []struct {
			ids    []string
			target *string
			kind   string
			look   bool
		}{{input.CastIDs, &shot.CastIDsJSON, "character", false}, {input.LookCastIDs, &shot.LookCastIDsJSON, "character", true}, {input.PropIDs, &shot.PropIDsJSON, "prop", false}} {
			if reference.ids == nil {
				continue
			}
			ids := make([]string, 0, len(reference.ids))
			unique := map[string]bool{}
			for _, value := range reference.ids {
				refID := strings.TrimSpace(value)
				cast, ok := castByID[refID]
				if !ok || cast.Kind != reference.kind || (cast.ParentID != "") != reference.look || unique[refID] {
					return edit, BadAuthRequest("镜头引用的角色、造型或道具无效")
				}
				unique[refID] = true
				ids = append(ids, refID)
			}
			*reference.target = encodeStringList(ids)
		}
		for _, lookID := range decodeStringList(shot.LookCastIDsJSON) {
			look := castByID[lookID]
			found := false
			for _, castID := range decodeStringList(shot.CastIDsJSON) {
				found = found || castID == look.ParentID
			}
			if !found {
				return edit, BadAuthRequest("镜头造型必须属于本镜出场角色")
			}
		}
		if !exists || shot != previous {
			shot.UpdatedAt = now
			edit.ChangedSegments[edit.Segments[shot.SegmentIndex].ID] = true
		}
		edit.Shots = append(edit.Shots, shot)
	}
	for _, shot := range oldShots {
		if !seen[shot.ID] {
			if segment, ok := segmentsByIndex[shot.SegmentIndex]; ok {
				edit.ChangedSegments[segment.ID] = true
			}
		}
	}
	for _, segment := range edit.Segments {
		var duration int64
		for _, shot := range edit.Shots {
			if shot.SegmentIndex == segment.SegmentIndex {
				duration += shot.DurationMs
			}
		}
		choice := segmentVideoChoice(segment, parseDramaSettings(p.SettingsJSON).Models.Video)
		profile, err := s.dramaVideoProfile(choice)
		if err != nil {
			return edit, err
		}
		if duration > int64(profile.maxSeconds())*1000 {
			return edit, BadAuthRequest(fmt.Sprintf("第 %d 段合计 %.1f 秒，超过所选视频模型最长 %d 秒", segment.SegmentIndex+1, float64(duration)/1000, profile.maxSeconds()))
		}
	}
	return edit, nil
}
