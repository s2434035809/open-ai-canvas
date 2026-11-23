package repository

import (
	"time"

	"gorm.io/gorm"
	"yingce/backend/internal/model"
)

type DramaStoryboardEdit struct {
	Shots           []model.DramaShot
	Segments        []model.DramaSegment
	ChangedSegments map[string]bool
}

// SaveDramaStoryboard 在 WithDramaEpisodeRevision 的事务中调用；镜头、段号及下游失效一起提交。
func (r *Repository) SaveDramaStoryboard(episode model.DramaEpisode, edit DramaStoryboardEdit) error {
	if len(edit.ChangedSegments) == 0 {
		return nil
	}
	shotIDs, segmentIDs := []string{}, []string{}
	for _, shot := range edit.Shots {
		shotIDs = append(shotIDs, shot.ID)
	}
	for _, segment := range edit.Segments {
		segmentIDs = append(segmentIDs, segment.ID)
	}
	shots := r.db.Where("episode_id = ?", episode.ID)
	if len(shotIDs) > 0 {
		shots = shots.Where("id NOT IN ?", shotIDs)
	}
	if err := shots.Delete(&model.DramaShot{}).Error; err != nil {
		return err
	}
	segments := r.db.Where("episode_id = ?", episode.ID)
	if len(segmentIDs) > 0 {
		segments = segments.Where("id NOT IN ?", segmentIDs)
	}
	if err := segments.Delete(&model.DramaSegment{}).Error; err != nil {
		return err
	}
	// 唯一段号先移入负区间，交换段顺序时不会碰撞；媒体版本仍挂在原段 ID 上。
	if err := r.db.Model(&model.DramaSegment{}).Where("episode_id = ?", episode.ID).UpdateColumn("segment_index", gorm.Expr("-segment_index - 1")).Error; err != nil {
		return err
	}
	for _, segment := range edit.Segments {
		if err := r.db.Save(&segment).Error; err != nil {
			return err
		}
	}
	var duration int64
	for _, shot := range edit.Shots {
		duration += shot.DurationMs
		if err := r.db.Save(&shot).Error; err != nil {
			return err
		}
	}
	for _, segment := range edit.Segments {
		if !edit.ChangedSegments[segment.ID] {
			continue
		}
		if err := invalidateDramaSegment(r.db, segment, map[string]any{"prompt_status": model.DramaMediaStale, "prompt_error": "", "video_prompt_override": "", "video_status": model.DramaMediaStale, "video_error": ""}, true); err != nil {
			return err
		}
	}
	now := time.Now()
	if err := r.db.Model(&model.DramaJob{}).Where("episode_id = ? AND status = ?", episode.ID, model.DramaJobQueued).
		Updates(map[string]any{"status": model.DramaJobCanceled, "updated_at": now}).Error; err != nil {
		return err
	}
	return r.UpdateDramaEpisodeUser(episode.ID, map[string]any{
		"shot_count": len(edit.Shots), "duration_ms": duration, "stage": model.DramaEpisodeReview,
		"approved": false, "media_released": false, "final_stale": true, "error": "",
	})
}
