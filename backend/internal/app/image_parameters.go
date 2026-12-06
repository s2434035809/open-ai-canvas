package app

import (
	"encoding/json"
	"fmt"
	"log"
	"slices"
	"strconv"
	"strings"

	"yingce/backend/internal/model"
	"yingce/backend/internal/protocol"
)

func resolveImageCapabilityParameters(image *ImageCapabilityConfig, definitions []protocol.ImageParameter, model, create string) error {
	// Model-scoped common defaults must not create disabled controls on older
	// models. Explicitly saved common controls still own their capability bounds.
	applicable := make([]protocol.ImageParameter, 0, len(definitions))
	for _, definition := range definitions {
		_, common := protocol.CommonImageParameter(definition.Name)
		configured := false
		for _, field := range image.Parameters {
			configured = configured || field.Name == definition.Name
		}
		if !common || definition.AppliesTo(model) || configured {
			applicable = append(applicable, definition)
		}
	}
	definitions = applicable
	// Preserve the established legacy quality-as-resolution conversion before
	// supplementing generic fields; explicit parameter schemas are untouched.
	if image.Parameters == nil && !image.Resolution.Supported && image.Quality.Supported && len(image.Quality.Values) > 0 {
		hasQuality := false
		for _, field := range definitions {
			hasQuality = hasQuality || field.Name == "quality"
		}
		if !hasQuality {
			for _, field := range definitions {
				if field.Name != "imageResolution" {
					continue
				}
				valid := true
				for _, value := range image.Quality.Values {
					_, accepted := legacyImageResolutionForQuality(field, value)
					valid = valid && accepted
				}
				initial, accepted := legacyImageResolutionForQuality(field, image.Quality.Default)
				if valid && accepted {
					image.Resolution = ImageResolutionConfig{
						Supported: true,
						Values:    legacyImageResolutionValuesForDefinition(field, image.Quality.Values),
						Default:   initial,
					}
					image.Quality = ImageQualityConfig{Default: "auto", Values: []string{}}
				}
			}
		}
	}
	definitions = append([]protocol.ImageParameter(nil), definitions...)
	targetEncoding := protocol.StandardImageSizeEncoding(create)
	for i := range definitions {
		if definitions[i].Name == "size" && definitions[i].Encoding == "" {
			definitions[i].Encoding = targetEncoding
		}
	}
	for _, name := range []string{"size", "imageResolution", "quality", "count", "transparentBackground"} {
		found := false
		for _, definition := range definitions {
			found = found || definition.Name == name
		}
		if found {
			continue
		}
		configured := false
		for _, field := range image.Parameters {
			configured = configured || field.Name == name
		}
		legacyEnabled := (name == "size" && image.Size.Parameter != "none") || (name == "imageResolution" && image.Resolution.Supported) || (name == "quality" && image.Quality.Supported) || (name == "count" && image.MaxOutputs > 1) || (name == "transparentBackground" && image.TransparentBackground.Supported)
		if !configured && (image.Parameters != nil || !legacyEnabled) {
			continue
		}
		field, _ := protocol.CommonImageParameter(name)
		if name == "size" {
			field.Encoding = "ratio"
			if image.Size.Parameter == "size" {
				field.Encoding = "pixels"
			}
			if targetEncoding != "" {
				field.Encoding = targetEncoding
			}
		}
		definitions = append(definitions, field)
	}
	configured := slices.Clip(image.Parameters)
	if configured != nil && len(image.Resolution.Values) > 0 {
		declared := false
		for _, field := range configured {
			declared = declared || field.Name == "imageResolution"
		}
		if !declared {
			values := make([]any, 0, len(image.Resolution.Values))
			for _, value := range image.Resolution.Values {
				values = append(values, value)
			}
			enabled := image.Resolution.Supported
			configured = append(configured, protocol.ImageParameter{Name: "imageResolution", Enabled: &enabled, Values: values, Default: image.Resolution.Default})
		}
	}
	if configured == nil {
		// Import existing declarations once. A resolution-only plugin may import
		// old quality tiers only when every value is explicitly in its contract.
		hasQuality := false
		for _, p := range definitions {
			if p.Name == "quality" && p.AppliesTo(model) {
				hasQuality = true
			}
		}
		for _, definition := range definitions {
			_, common := protocol.CommonImageParameter(definition.Name)
			if !definition.AppliesTo(model) && !common {
				continue
			}
			p := definition
			enabled := p.IsEnabled()
			var values []string
			var initial string
			switch p.Name {
			case "size":
				enabled = image.Size.Parameter != "none"
				values, initial = image.Size.Values, image.Size.Default
				values = legacyImageSizeValuesForDefinition(p, image.Size.Presets, values)
				initial = legacyImageDefaultForDefinition(p, image.Size.Presets, initial)
			case "imageResolution":
				enabled = image.Resolution.Supported
				values, initial = image.Resolution.Values, image.Resolution.Default
				if !enabled && !hasQuality && image.Quality.Supported {
					values = legacyImageResolutionValuesForDefinition(p, image.Quality.Values)
					initial = legacyImageResolutionDefaultForDefinition(p, image.Quality.Default)
					if len(values) > 0 {
						enabled = true
					}
				}
			case "quality":
				enabled, values, initial = image.Quality.Supported, image.Quality.Values, image.Quality.Default
			case "transparentBackground":
				enabled, p.Default = image.TransparentBackground.Supported, image.TransparentBackground.Default
			case "count":
				// A legacy snapshot may omit maxOutputs entirely. Zero means
				// "not configured" and must inherit the plugin ceiling instead
				// of shrinking it to an invalid 0..0 range.
				if image.MaxOutputs > 0 {
					maximum := float64(image.MaxOutputs)
					p.Max = &maximum
				}
			}
			if len(values) > 0 {
				p.Values = nil
				for _, value := range values {
					if common || definition.Accepts(value) {
						p.Values = append(p.Values, value)
					}
				}
				if len(p.Values) == 0 {
					enabled = false
				} else if p.Accepts(initial) {
					p.Default = initial
				} else {
					p.Default = p.Values[0]
				}
			} else if len(definition.Values) > 0 {
				// A legacy snapshot may have no explicit enum for this parameter
				// (for example only size presets and quality tiers). Leave it
				// unset so ResolveImageParameters inherits the plugin enum instead
				// of publishing an enabled parameter with no allowed values.
				p.Values = nil
				if strings.TrimSpace(initial) != "" && p.Accepts(initial) {
					p.Default = initial
				}
			}
			p.Enabled = &enabled
			configured = append(configured, p)
		}
	}
	parameters, err := protocol.ResolveImageParameters(definitions, configured, model)
	if err != nil {
		return BadAuthRequest("图片参数配置无效：" + err.Error())
	}
	image.Parameters = parameters
	return nil
}

func legacyImageSizeValuesForDefinition(definition protocol.ImageParameter, presets []ImageSizePreset, values []string) []string {
	result := make([]string, 0, len(values))
	seen := map[string]bool{}
	for _, value := range values {
		value = strings.TrimSpace(value)
		if value == "" {
			continue
		}
		candidate := value
		if !definition.Accepts(candidate) {
			candidate = legacyImageRatioForSize(presets, value)
			if candidate == "" || !definition.Accepts(candidate) {
				continue
			}
		}
		if !seen[candidate] {
			seen[candidate] = true
			result = append(result, candidate)
		}
	}
	return result
}

func legacyImageDefaultForDefinition(definition protocol.ImageParameter, presets []ImageSizePreset, value string) string {
	value = strings.TrimSpace(value)
	if definition.Accepts(value) {
		return value
	}
	if ratio := legacyImageRatioForSize(presets, value); ratio != "" && definition.Accepts(ratio) {
		return ratio
	}
	if value == "" || strings.EqualFold(value, "auto") || strings.EqualFold(value, "any") {
		if fallback, ok := definition.Default.(string); ok && definition.Accepts(fallback) {
			return fallback
		}
	}
	return value
}

func legacyImageRatioForSize(presets []ImageSizePreset, value string) string {
	value = strings.TrimSpace(value)
	if value == "" {
		return ""
	}
	for _, preset := range presets {
		if strings.EqualFold(strings.TrimSpace(preset.Size), value) || strings.EqualFold(strings.TrimSpace(preset.Ratio), value) {
			return strings.TrimSpace(preset.Ratio)
		}
	}
	return ""
}

func legacyImageResolutionValuesForDefinition(definition protocol.ImageParameter, values []string) []string {
	result := make([]string, 0, len(values))
	seen := map[string]bool{}
	for _, value := range values {
		candidate, ok := legacyImageResolutionForQuality(definition, value)
		if !ok || seen[candidate] {
			continue
		}
		seen[candidate] = true
		result = append(result, candidate)
	}
	return result
}

func legacyImageResolutionDefaultForDefinition(definition protocol.ImageParameter, value string) string {
	if candidate, ok := legacyImageResolutionForQuality(definition, value); ok {
		return candidate
	}
	if fallback, ok := definition.Default.(string); ok {
		return fallback
	}
	return value
}

func legacyImageResolutionForQuality(definition protocol.ImageParameter, value string) (string, bool) {
	value = strings.ToLower(strings.TrimSpace(value))
	switch value {
	case "", "auto", "any":
		if fallback, ok := definition.Default.(string); ok && definition.Accepts(fallback) {
			return fallback, true
		}
		return "", false
	case "low", "1k":
		value = "1k"
	case "medium", "2k":
		value = "2k"
	case "high", "4k":
		value = "4k"
	}
	if !definition.Accepts(value) {
		return value, false
	}
	return fmt.Sprint(definition.CanonicalValue(value)), true
}

// normalizeImagePriceSelector translates legacy image price conditions to the
// active plugin contract. Stored tiers remain untouched; every read, quote and
// billing path uses the same selector shape.
func normalizeImagePriceSelector(parameters []protocol.ImageParameter, selector map[string]string) map[string]string {
	if len(selector) == 0 {
		return selector
	}
	enabled := map[string]protocol.ImageParameter{}
	for _, p := range parameters {
		if p.IsEnabled() {
			enabled[p.Name] = p
		}
	}
	resolution, hasResolution := enabled["imageResolution"]
	if !hasResolution || !resolution.Pricing {
		return selector
	}
	result := make(map[string]string, len(selector))
	for key, value := range selector {
		result[key] = value
	}
	_, hasQuality := enabled["quality"]
	_, hasResolutionField := enabled["resolution"]
	for _, legacyKey := range []string{"quality", "resolution"} {
		if legacyKey == "quality" && hasQuality || legacyKey == "resolution" && hasResolutionField {
			continue
		}
		value, exists := result[legacyKey]
		if !exists {
			continue
		}
		value = strings.ToLower(strings.TrimSpace(value))
		if value == "auto" || value == "any" {
			value = "*"
		}
		if value != "*" {
			mapped, ok := legacyImageResolutionForQuality(resolution, value)
			if !ok {
				continue
			}
			value = mapped
		}
		if existing, exists := result["imageResolution"]; !exists || existing == "" || existing == "*" {
			result["imageResolution"] = value
		}
		delete(result, legacyKey)
	}
	return result
}

// Legacy structs are an execution projection, never a second editable source.
func projectImageParameters(image *ImageCapabilityConfig) error {
	if err := protocol.ValidateImageParameters(image.Parameters); err != nil {
		return BadAuthRequest(err.Error())
	}
	image.Quality = ImageQualityConfig{Default: "auto", Values: []string{}}
	image.Resolution = ImageResolutionConfig{Default: "auto", Values: []string{}}
	image.TransparentBackground = VideoBooleanConfig{}
	image.ResolutionUsesQuality = false
	previousMaxOutputs := image.MaxOutputs
	image.MaxOutputs = 1
	sizeEnabled := false
	for _, p := range image.Parameters {
		if !p.IsEnabled() {
			continue
		}
		values := make([]string, 0, len(p.Values))
		for _, value := range p.Values {
			values = append(values, fmt.Sprint(value))
		}
		initial := "auto"
		if p.Default != nil {
			initial = fmt.Sprint(p.Default)
		} else if len(values) > 0 {
			initial = values[0]
		}
		switch p.Name {
		case "size":
			sizeEnabled = true
			image.Size.Parameter = "aspect_ratio"
			pixelValues := false
			for _, value := range values {
				pixelValues = pixelValues || strings.Contains(value, "x")
			}
			if p.Encoding == "pixels" || pixelValues {
				image.Size.Parameter = "size"
				for _, value := range values {
					if strings.Contains(value, ":") {
						image.Size.Parameter = "aspect_ratio"
						break
					}
				}
			}
			image.Size.Values, image.Size.Default = values, initial
			image.Size.AllowCustom = len(p.Values) == 0
		case "imageResolution":
			image.Resolution = ImageResolutionConfig{Supported: true, Values: values, Default: initial}
		case "quality":
			image.Quality = ImageQualityConfig{Supported: true, Values: values, Default: initial}
		case "transparentBackground":
			image.TransparentBackground = VideoBooleanConfig{Supported: true, Default: p.Default == true}
		case "count":
			if p.Max != nil {
				image.MaxOutputs = int(*p.Max)
			} else if previousMaxOutputs > 0 {
				image.MaxOutputs = previousMaxOutputs
			}
		}
	}
	if !sizeEnabled {
		image.Size = ImageSizeConfig{Parameter: "none", Default: "auto", Values: []string{}}
	}
	if sizeEnabled {
		presets := make([]ImageSizePreset, 0, len(image.Size.Presets))
		for _, preset := range image.Size.Presets {
			value := preset.Ratio
			if image.Size.Parameter == "size" {
				value = preset.Size
			}
			if (image.Size.AllowCustom || containsCapabilityString(image.Size.Values, value)) && (!image.Resolution.Supported || len(image.Resolution.Values) == 0 || containsCapabilityString(image.Resolution.Values, preset.Tier)) {
				presets = append(presets, preset)
			}
		}
		image.Size.Presets = presets
	}
	return nil
}

func publicImageParameters(parameters []protocol.ImageParameter) []protocol.ImageParameter {
	result := make([]protocol.ImageParameter, 0, len(parameters))
	for _, p := range parameters {
		p.Binding, p.Models = "", nil
		p.Encoding = ""
		result = append(result, p)
	}
	return result
}

// Disabled resolution keeps its presets for editing; execution uses one explicit
// default group. Multiple groups without a default must not pick by array order.
func singleImageSizeTier(image *ImageCapabilityConfig) (string, bool) {
	if image.Size.DefaultTier != "" {
		return image.Size.DefaultTier, true
	}
	for _, field := range image.Parameters {
		if field.Name == "imageResolution" && field.Default != nil && field.Default != "auto" {
			return fmt.Sprint(field.Default), true
		}
	}
	for _, preset := range image.Size.Presets {
		if preset.Size == image.Size.Default {
			return preset.Tier, true
		}
	}
	if len(image.Size.Presets) == 0 {
		return "", true
	}
	tier := image.Size.Presets[0].Tier
	for _, preset := range image.Size.Presets {
		if preset.Tier != tier {
			return "", false
		}
	}
	return tier, true
}

func activeImageSizePresets(image *ImageCapabilityConfig) []ImageSizePreset {
	if image.Parameters == nil || image.Resolution.Supported {
		return image.Size.Presets
	}
	declaresResolution := false
	for _, field := range image.Parameters {
		declaresResolution = declaresResolution || field.Name == "imageResolution"
	}
	// A model with only exact pixel sizes has no independent resolution switch.
	// Preserve every configured pixel group; only an explicitly disabled field
	// selects one default group.
	if !declaresResolution && image.Size.Parameter == "size" {
		return image.Size.Presets
	}
	tier, ok := singleImageSizeTier(image)
	if !ok {
		return nil
	}
	result := make([]ImageSizePreset, 0, len(image.Size.Presets))
	for _, preset := range image.Size.Presets {
		if preset.Tier == tier {
			result = append(result, preset)
		}
	}
	return result
}

func imageParameterConstraints(parameters []protocol.ImageParameter) map[string]OptionConstraint {
	result := map[string]OptionConstraint{}
	for _, p := range parameters {
		if !p.IsEnabled() {
			continue
		}
		constraint := OptionConstraint{Values: p.Values, Min: p.Min, Max: p.Max, Step: p.Step}
		if len(p.Values) > 0 {
			constraint.Min, constraint.Max, constraint.Step = nil, nil, nil
		}
		if len(p.Values) == 0 && p.Type == "boolean" {
			constraint.Values = []any{false, true}
		}
		if len(p.Values) == 0 && p.Type == "string" {
			constraint.Values = []any{"*"}
		}
		if len(p.Values) == 0 && (p.Type == "number" || p.Type == "integer") && (p.Min == nil || p.Max == nil) {
			constraint = OptionConstraint{Values: []any{"*"}}
		}
		result[p.Name] = constraint
	}
	return result
}

func imageParameterDefaults(parameters []protocol.ImageParameter) map[string]any {
	result := map[string]any{}
	for _, p := range parameters {
		if p.IsEnabled() && p.Default != nil {
			// 默认值也按声明写法保存，与用户选择的取值保持一致。
			result[p.Name] = p.CanonicalValue(p.Default)
		}
	}
	return result
}

func imageParameterValue(p protocol.ImageParameter, value any) any {
	text, ok := value.(string)
	if !ok || p.Type == "string" {
		return value
	}
	switch p.Type {
	case "boolean":
		if v, err := strconv.ParseBool(text); err == nil {
			return v
		}
	case "number", "integer":
		if v, err := strconv.ParseFloat(text, 64); err == nil {
			return v
		}
	}
	return value
}

func imageParameterUnsupportedMessage(p protocol.ImageParameter) string {
	message := "图片参数超出支持范围：" + p.Label
	if len(p.Values) > 0 {
		values := make([]string, 0, min(len(p.Values), 12))
		for _, value := range p.Values[:min(len(p.Values), 12)] {
			values = append(values, fmt.Sprint(value))
		}
		message += "；支持值：" + strings.Join(values, "、")
		if len(p.Values) > len(values) {
			message += "等"
		}
	} else if p.Min != nil || p.Max != nil {
		message += fmt.Sprintf("；范围：%s-%s", formatImageParameterBound(p.Min), formatImageParameterBound(p.Max))
	}
	if p.Default != nil {
		message += "；默认值：" + fmt.Sprint(p.Default)
	}
	if p.Binding == "aspectRatio" && p.Encoding == "pixels" {
		message += "；若使用比例，按 model_list 的 imageSize.presets 选择对应像素尺寸"
	}
	return message
}

func formatImageParameterBound(value *float64) string {
	if value == nil {
		return "不限"
	}
	return strconv.FormatFloat(*value, 'f', -1, 64)
}

func imageParameterAdmissionError(field, issue, message string) error {
	return imageParameterAdmissionErrorWithAllowed(field, issue, message, nil)
}

func imageParameterAdmissionErrorWithAllowed(field, issue, message string, allowedValues any) error {
	details := map[string]any{
		"field":   field,
		"issue":   issue,
		"message": message,
	}
	if allowedValues != nil {
		details["allowedValues"] = allowedValues
	}
	return NewModelError(ErrCodeModelCapabilityNotSupported, message).WithDetails(details)
}

func imageParameterAllowedValues(p protocol.ImageParameter) any {
	if len(p.Values) > 0 {
		return append([]any(nil), p.Values...)
	}
	if p.Min != nil || p.Max != nil {
		allowed := map[string]any{}
		if p.Min != nil {
			allowed["min"] = *p.Min
		}
		if p.Max != nil {
			allowed["max"] = *p.Max
		}
		return allowed
	}
	return nil
}

func resolveImageParameterValues(parameters []protocol.ImageParameter, values map[string]any) (map[string]any, error) {
	allowed := map[string]protocol.ImageParameter{}
	result := imageParameterDefaults(parameters)
	for _, p := range parameters {
		if p.IsEnabled() {
			allowed[p.Name] = p
		}
	}
	for name, value := range values {
		p, ok := allowed[name]
		if !ok {
			return nil, imageParameterAdmissionError(name, "unsupported_value", "当前图片模型未启用参数："+name)
		}
		value = imageParameterValue(p, value)
		if !p.Accepts(value) {
			return nil, imageParameterAdmissionErrorWithAllowed(p.Name, "unsupported_value", imageParameterUnsupportedMessage(p), imageParameterAllowedValues(p))
		}
		// 校验通过后回填声明写法（2k → 2K），下游只接受声明值。
		value = p.CanonicalValue(value)
		if value != nil && value != "" {
			result[name] = value
		}
	}
	for _, p := range parameters {
		if p.IsEnabled() && p.Required && (result[p.Name] == nil || result[p.Name] == "") {
			return nil, imageParameterAdmissionError(p.Name, "required", "请填写图片参数："+p.Label)
		}
	}
	return result, nil
}

func validateImageParameterPriceSelector(parameters []protocol.ImageParameter, selector map[string]string) error {
	// Publish canonical values only after the entire selector is valid. The
	// caller owns this map and must observe the same values used for pricing.
	normalized := make(map[string]string, len(selector))
	for name, value := range selector {
		normalized[name] = value
	}
	normalized = normalizeImagePriceSelector(parameters, normalized)
	allowed := map[string]protocol.ImageParameter{}
	for _, p := range parameters {
		if p.IsEnabled() && p.Pricing {
			allowed[p.Name] = p
		}
	}
	for name, value := range normalized {
		if name == "operation" {
			if value != "text_to_image" && value != "image_to_image" && value != "" && value != "*" {
				return BadAuthRequest("图片价格生成方式无效")
			}
			continue
		}
		p, ok := allowed[name]
		if !ok {
			return BadAuthRequest("当前图片模型未声明此计价参数：" + name)
		}
		if value == "" || value == "*" {
			continue
		}
		if !p.Accepts(imageParameterValue(p, value)) {
			return BadAuthRequest("价格档参数不在支持范围内：" + p.Label)
		}
		// 价格档同样按声明写法匹配，避免大小写不同导致命中不了价格。
		normalized[name] = fmt.Sprint(p.CanonicalValue(imageParameterValue(p, value)))
	}
	clear(selector)
	for name, value := range normalized {
		selector[name] = value
	}
	return nil
}

func declaredImageParameterValues(config map[string]any, parameters []protocol.ImageParameter) map[string]any {
	values := map[string]any{}
	for _, p := range parameters {
		if !p.IsEnabled() {
			continue
		}
		if value, exists := config[p.Name]; exists && value != nil && strings.TrimSpace(fmt.Sprint(value)) != "" {
			values[p.Name] = value
		}
	}
	if extras, ok := config["imageParameters"].(map[string]any); ok {
		for name, value := range extras {
			values[name] = value
		}
	}
	if encoded, ok := config["imageParameters"].(string); ok && encoded != "" {
		var extras map[string]any
		if json.Unmarshal([]byte(encoded), &extras) == nil {
			for name, value := range extras {
				values[name] = value
			}
		} else {
			values["invalidImageParameters"] = encoded
		}
	}
	return values
}

// Admission and worker execution use the same validated values. Core fields are
// only a transport projection; unknown or disabled extension values fail here.
func applyImageParameterValues(config *providerConfig, profile *ImageCapabilityConfig) error {
	if profile == nil || profile.Parameters == nil {
		return nil
	}
	values := declaredImageParameterValues(map[string]any{
		"size": config.Size, "imageResolution": config.ImageResolution, "quality": config.Quality,
		"count": config.Count, "transparentBackground": config.TransparentBackground, "imageParameters": config.ImageParameters,
	}, profile.Parameters)
	for _, field := range profile.Parameters {
		if field.Name == "size" && !field.Accepts(values["size"]) {
			size, resolution := fmt.Sprint(values["size"]), config.ImageResolution
			if pixels := resolveImageTaskSize(profile, config.InterfaceType, size, resolution); field.Encoding == "pixels" && field.Accepts(pixels) {
				values["size"] = pixels
			} else if ratio := imageSizeRatioForDeclaredPreset(profile, size, resolution); ratio != "" && field.Accepts(ratio) {
				values["size"] = ratio
			} else if !profile.Resolution.Supported && field.Encoding == "pixels" {
				if pixels := imageParameterPixelsForRatio(field, size); pixels != "" {
					values["size"] = pixels
				}
			}
		}
	}
	resolved, err := resolveImageParameterValues(profile.Parameters, values)
	if err != nil {
		return err
	}
	config.ImageParameters = resolved
	text := func(name string) string {
		if value, exists := resolved[name]; exists {
			return fmt.Sprint(value)
		}
		return ""
	}
	config.Size, config.ImageResolution, config.Quality = text("size"), text("imageResolution"), text("quality")
	config.Count, config.TransparentBackground = text("count"), text("transparentBackground")
	if imageSizePixelOutbound(profile, config.InterfaceType) {
		config.Size = resolveImageTaskSize(profile, config.InterfaceType, config.Size, config.ImageResolution)
		if strings.Contains(config.Size, ":") && !profile.Resolution.Supported {
			for _, field := range profile.Parameters {
				if field.Name == "size" && field.IsEnabled() {
					if pixels := imageParameterPixelsForRatio(field, config.Size); pixels != "" {
						config.Size, config.ImageParameters["size"] = pixels, pixels
					}
				}
			}
		}
		if strings.Contains(config.Size, ":") {
			return BadAuthRequest("当前比例与分辨率缺少明确的像素尺寸映射")
		}
		// Free pixel parameters must carry the encoded value to the adapter;
		// ratio enums retain their declared value for plugin validation.
		for _, field := range profile.Parameters {
			if field.Name == "size" && field.Accepts(config.Size) {
				config.ImageParameters["size"] = config.Size
			}
		}
	} else {
		for _, field := range profile.Parameters {
			if field.Name == "size" && field.IsEnabled() && field.Encoding == "ratio" && strings.Contains(config.Size, "x") {
				ratio := imageSizeRatioForDeclaredPreset(profile, config.Size, config.ImageResolution)
				if ratio == "" {
					return BadAuthRequest("当前像素尺寸缺少明确的比例映射")
				}
				config.Size = ratio
			}
		}
	}
	return nil
}

// Pixel-only models need no ratio preset table. Prefer their same-ratio default,
// otherwise the smallest declared size. Normal price/budget checks still apply.
func imageParameterPixelsForRatio(field protocol.ImageParameter, size string) string {
	if !strings.Contains(size, ":") {
		return ""
	}
	ratio := normalizeDeclaredImageRatio(size)
	best, bestArea := "", int64(0)
	for _, value := range field.Values {
		pixels := fmt.Sprint(value)
		w, h, ok := strings.Cut(strings.ToLower(pixels), "x")
		width, errW := strconv.ParseInt(w, 10, 32)
		height, errH := strconv.ParseInt(h, 10, 32)
		if !ok || errW != nil || errH != nil || width <= 0 || height <= 0 || normalizeDeclaredImageRatio(w+":"+h) != ratio {
			continue
		}
		if pixels == fmt.Sprint(field.Default) {
			return pixels
		}
		area := width * height
		if best == "" || area < bestArea {
			best, bestArea = pixels, area
		}
	}
	return best
}

func imagePriceSelectorForParameters(parameters []protocol.ImageParameter, intent ModelRequestIntent) map[string]string {
	selector := map[string]string{"operation": "text_to_image"}
	if intent.Inputs["image"] > 0 {
		selector["operation"] = "image_to_image"
	}
	for _, p := range parameters {
		if value, ok := intent.Options[p.Name]; ok && p.IsEnabled() && p.Pricing && value != nil {
			selector[p.Name] = fmt.Sprint(value)
		}
	}
	return selector
}

func imagePriceParametersForChannel(channelModel model.ChannelModel, specs ...CapabilitySpec) []protocol.ImageParameter {
	if len(specs) > 0 {
		return specs[0].ImageParameters
	}
	config, err := DecodeModelCapabilityConfig(channelModel.CapabilityConfigJSON)
	if err == nil && config != nil && config.Image != nil {
		return config.Image.Parameters
	}
	return nil
}

// Read projection follows live route declarations. Explicit omissions in a new
// frontend schema remain omissions; a legacy snapshot imports available fields
// once. The saved route graph and administrator restrictions remain untouched.
func effectiveImageParameterSpec(spec CapabilitySpec, routes []CapabilitySpec) CapabilitySpec {
	if spec.Capability != "image" {
		return spec
	}
	sources := map[string]protocol.ImageParameter{}
	conflicts := map[string]bool{}
	order := []string{}
	for _, route := range routes {
		for _, p := range route.ImageParameters {
			if !p.IsEnabled() {
				continue
			}
			previous, exists := sources[p.Name]
			if !exists {
				sources[p.Name] = p
				order = append(order, p.Name)
				continue
			}
			if previous.Type != p.Type {
				conflicts[p.Name] = true
				continue
			}
			previous.Pricing = previous.Pricing && p.Pricing
			if len(previous.Values) > 0 && len(p.Values) > 0 {
				for _, candidate := range p.Values {
					found := false
					for _, value := range previous.Values {
						found = found || protocol.ImageParameterValuesEqual(candidate, value)
					}
					if !found {
						previous.Values = append(previous.Values, candidate)
					}
				}
			} else if p.Min != nil && p.Max != nil && previous.Min != nil && previous.Max != nil {
				minimum, maximum := min(*p.Min, *previous.Min), max(*p.Max, *previous.Max)
				candidate := OptionConstraint{Min: &minimum, Max: &maximum, Step: previous.Step}
				if optionConstraintCovered(candidate, p.Name, routes) {
					previous.Min, previous.Max = &minimum, &maximum
				}
			}
			sources[p.Name] = previous
		}
	}
	hasContract := false
	for _, route := range routes {
		hasContract = hasContract || route.ImageParameters != nil
	}
	if !hasContract {
		return spec
	}
	result := spec
	result.ImageParameters = []protocol.ImageParameter{}
	result.Options = map[string]OptionConstraint{}
	for _, name := range order {
		if conflicts[name] {
			log.Printf("image parameter omitted because route types conflict: %s", name)
			continue
		}
		p := sources[name]
		constraint, selected := spec.Options[name]
		if !selected {
			known := false
			for _, previous := range spec.ImageParameters {
				known = known || previous.Name == name
			}
			if known {
				disabled := false
				p.Enabled = &disabled
				result.ImageParameters = append(result.ImageParameters, p)
				continue
			}
		}
		if selected {
			if len(constraint.Values) > 0 && !isWildcardOptionConstraint(constraint) {
				values := []any{}
				for _, value := range constraint.Values {
					if p.Accepts(imageParameterValue(p, value)) {
						values = append(values, imageParameterValue(p, value))
					}
				}
				if len(values) == 0 {
					continue
				}
				p.Values = values
			}
			if constraint.Min != nil && (p.Min == nil || *constraint.Min > *p.Min) {
				p.Min = constraint.Min
			}
			if constraint.Max != nil && (p.Max == nil || *constraint.Max < *p.Max) {
				p.Max = constraint.Max
			}
			if constraint.Step != nil && (p.Step == nil || *constraint.Step >= *p.Step) {
				p.Step = constraint.Step
			}
			if p.Min != nil && p.Max != nil && *p.Min > *p.Max {
				continue
			}
		}
		if p.Default != nil && !p.Accepts(p.Default) {
			p.Default = nil
			if len(p.Values) > 0 {
				p.Default = p.Values[0]
			}
		}
		p.Binding, p.Models, p.Encoding = "", nil, ""
		result.ImageParameters = append(result.ImageParameters, p)
	}
	result.Options = imageParameterConstraints(result.ImageParameters)
	result.ImageSize = mergeCapabilityImageSize(routes)
	if _, ok := result.Options["size"]; !ok {
		result.ImageSize = nil
	}
	return result
}
