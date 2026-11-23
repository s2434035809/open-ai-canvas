package app

// Design Studio uses the host queue after its installation and user activation are verified.
func (s *Service) requireCreativePluginTask(userID, taskType string, input map[string]any) error {
	metadata, _ := input["metadata"].(map[string]any)
	if stringValue(metadata["pluginId"]) != PluginDesignStudio {
		return nil
	}
	if err := s.RequirePluginForUser(userID, PluginDesignStudio); err != nil {
		return err
	}
	mode := stringValue(input["mode"])
	switch mode {
	case "text", "image", "video", "audio":
		if taskType == "canvas_"+mode {
			return nil
		}
	}
	return BadAuthRequest("设计工作台插件与生成任务类型不匹配")
}
