package app

import (
	"regexp"
	"strings"
)

var tryOnBatchPattern = regexp.MustCompile(`^tryon_[a-z-]+_[a-zA-Z0-9]+$`)

func (s *Service) RequireEcommerceTryOn(userID, function string) error {
	if strings.TrimSpace(userID) == "" {
		return Unauthorized("请先登录")
	}
	if _, known := ecommerceTryOnFunctionLabels[strings.TrimSpace(function)]; !known {
		return BadAuthRequest("换装功能无效")
	}
	return s.RequireFeature(FeatureEcommerce)
}

func tryOnFunctionFromBatchID(id string) string {
	id = strings.TrimSpace(id)
	if id == "" || len(id) > 64 || !tryOnBatchPattern.MatchString(id) {
		return ""
	}
	rest := strings.TrimPrefix(id, "tryon_")
	return rest[:strings.LastIndex(rest, "_")]
}
