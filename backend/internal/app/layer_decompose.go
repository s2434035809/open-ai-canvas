package app

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"os"
	"strings"
	"time"

	"yingce/backend/internal/model"
	"yingce/backend/internal/outbound"
)

const (
	falDefaultQueueBaseURL   = "https://queue.fal.run"
	falDefaultLayeredModel   = "fal-ai/qwen-image-layered"
	falDecomposePollTimeout  = 110 * time.Second
	falDecomposePollInterval = 1800 * time.Millisecond
	falLayerDownloadMaxBytes = 25 << 20 // 25 MiB per layer
	falImageInputMaxBytes    = 20 << 20 // 20 MiB input data URL
)

var allowedFalDecomposeModels = map[string]bool{
	"fal-ai/qwen-image-layered":                true,
	"fal-ai/bria/rmbg/2.0":                     true,
	"fal-ai/seedream-v5.5/layer-decomposition": true,
}

type LayerDecomposeCapabilities struct {
	FalConfigured       bool     `json:"falConfigured"`
	FalChannelName      string   `json:"falChannelName,omitempty"`
	FalModels           []string `json:"falModels"`
	WavespeedConfigured bool     `json:"wavespeedConfigured"`
}

type LayerDecomposeRequest struct {
	ImageDataURL string `json:"imageDataUrl"`
	Model        string `json:"model"`
	Prompt       string `json:"prompt"`
	NumLayers    int    `json:"numLayers"`
	FalAPIKey    string `json:"falApiKey,omitempty"`
	FalBaseURL   string `json:"falBaseUrl,omitempty"`
}

type DecomposedLayerImage struct {
	Name        string `json:"name"`
	DataURL     string `json:"dataUrl"`
	Width       int    `json:"width,omitempty"`
	Height      int    `json:"height,omitempty"`
	ContentType string `json:"contentType"`
}

type LayerDecomposeResult struct {
	Provider string                 `json:"provider"`
	Model    string                 `json:"model"`
	Layers   []DecomposedLayerImage `json:"layers"`
}

func isFalChannelCandidate(ch model.ModelChannel) bool {
	base := strings.ToLower(strings.TrimSpace(ch.BaseURL))
	cat := strings.ToLower(strings.TrimSpace(ch.CatalogProviderID))
	name := strings.ToLower(strings.TrimSpace(ch.Name))
	return strings.Contains(base, "fal.run") || strings.Contains(base, "fal.ai") || strings.Contains(cat, "fal") || strings.Contains(name, "fal")
}

func isWavespeedChannelCandidate(ch model.ModelChannel) bool {
	base := strings.ToLower(strings.TrimSpace(ch.BaseURL))
	cat := strings.ToLower(strings.TrimSpace(ch.CatalogProviderID))
	name := strings.ToLower(strings.TrimSpace(ch.Name))
	return strings.Contains(base, "wavespeed.ai") || strings.Contains(cat, "wavespeed") || strings.Contains(cat, "image-tools") || strings.Contains(name, "wavespeed")
}

// GetLayerDecomposeCapabilities 返回服务端已就绪的专用拆层渠道状态（绝不泄露密钥）。
func (s *Service) GetLayerDecomposeCapabilities(ctx context.Context) (*LayerDecomposeCapabilities, error) {
	_ = ctx
	caps := &LayerDecomposeCapabilities{
		FalModels: []string{
			"fal-ai/qwen-image-layered",
			"fal-ai/seedream-v5.5/layer-decomposition",
		},
	}

	if envKey := mediaFirstNonEmpty(os.Getenv("FAL_KEY"), os.Getenv("CANVAS_FAL_API_KEY")); envKey != "" {
		caps.FalConfigured = true
		caps.FalChannelName = "服务端 FAL_KEY"
	}

	if s != nil && s.repo != nil {
		if channels, err := s.repo.SystemChannels(false); err == nil {
			for _, ch := range channels {
				if isWavespeedChannelCandidate(ch) && strings.TrimSpace(ch.APIKey) != "" {
					caps.WavespeedConfigured = true
				}
				if !caps.FalConfigured && isFalChannelCandidate(ch) && strings.TrimSpace(ch.APIKey) != "" {
					caps.FalConfigured = true
					caps.FalChannelName = mediaFirstNonEmpty(ch.Name, "Fal 系统渠道")
				}
			}
		}
	}

	return caps, nil
}

func (s *Service) resolveFalDecomposeCredentials(req LayerDecomposeRequest) (apiKey string, baseURL string, err error) {
	baseURL = strings.TrimRight(strings.TrimSpace(req.FalBaseURL), "/")
	apiKey = strings.TrimSpace(req.FalAPIKey)

	if apiKey == "" && s != nil && s.repo != nil {
		if channels, listErr := s.repo.SystemChannels(false); listErr == nil {
			for _, ch := range channels {
				if !isFalChannelCandidate(ch) || strings.TrimSpace(ch.APIKey) == "" {
					continue
				}
				copied := ch
				if decErr := s.decryptSystemChannelSecrets(&copied); decErr != nil {
					continue
				}
				if strings.TrimSpace(copied.APIKey) != "" {
					apiKey = strings.TrimSpace(copied.APIKey)
					if baseURL == "" && strings.Contains(strings.ToLower(copied.BaseURL), "fal.run") {
						baseURL = strings.TrimRight(strings.TrimSpace(copied.BaseURL), "/")
					}
					break
				}
			}
		}
	}

	if apiKey == "" {
		apiKey = mediaFirstNonEmpty(os.Getenv("FAL_KEY"), os.Getenv("CANVAS_FAL_API_KEY"))
	}
	if apiKey == "" {
		return "", "", NewAppError(http.StatusBadRequest, "未检测到可用的 Fal API Key：请在「设置 → 模型渠道」配置 Fal 渠道，或在卡片中填入 Fal Key")
	}

	if baseURL == "" {
		baseURL = falDefaultQueueBaseURL
	}
	parsedBase, err := outbound.ValidateOutboundURL(baseURL)
	if err != nil {
		return "", "", NewAppError(http.StatusBadRequest, fmt.Sprintf("Fal 服务地址无效：%v", err))
	}
	return apiKey, strings.TrimRight(parsedBase.String(), "/"), nil
}

func normalizeFalDecomposeModel(raw string) (string, error) {
	modelID := strings.TrimSpace(raw)
	if modelID == "" {
		return falDefaultLayeredModel, nil
	}
	if !allowedFalDecomposeModels[modelID] {
		return "", NewAppError(http.StatusBadRequest, fmt.Sprintf("不支持的 Fal 拆层模型：%s", modelID))
	}
	return modelID, nil
}

// DecomposeImageLayersFal 通过 Fal Queue 原生 RGBA 拆层接口（如 fal-ai/qwen-image-layered）将图片拆解为像素对齐的透明图层。
func (s *Service) DecomposeImageLayersFal(ctx context.Context, req LayerDecomposeRequest) (*LayerDecomposeResult, error) {
	imageInput := strings.TrimSpace(req.ImageDataURL)
	if imageInput == "" {
		return nil, NewAppError(http.StatusBadRequest, "请先提供待拆解的图片")
	}
	if len(imageInput) > falImageInputMaxBytes {
		return nil, NewAppError(http.StatusRequestEntityTooLarge, "输入图片体积过大，请控制在 15MB 以内")
	}
	if !strings.HasPrefix(imageInput, "data:image/") {
		if _, err := outbound.ValidateOutboundURL(imageInput); err != nil {
			return nil, NewAppError(http.StatusBadRequest, fmt.Sprintf("输入图片地址无效：%v", err))
		}
	}

	modelID, err := normalizeFalDecomposeModel(req.Model)
	if err != nil {
		return nil, err
	}
	apiKey, baseURL, err := s.resolveFalDecomposeCredentials(req)
	if err != nil {
		return nil, err
	}

	numLayers := req.NumLayers
	if numLayers < 2 || numLayers > 8 {
		numLayers = 4
	}

	payload := map[string]any{
		"image_url":             imageInput,
		"output_format":         "png",
		"enable_safety_checker": false,
	}
	if modelID == "fal-ai/qwen-image-layered" || modelID == "fal-ai/seedream-v5.5/layer-decomposition" {
		payload["num_layers"] = numLayers
	}
	if p := strings.TrimSpace(req.Prompt); p != "" {
		payload["prompt"] = p
	}

	client := outbound.ModelMediaHTTPClient(30 * time.Second)
	return executeFalLayeredDecompose(ctx, client, baseURL, apiKey, modelID, payload)
}

func executeFalLayeredDecompose(ctx context.Context, client *http.Client, baseURL string, apiKey string, modelID string, payload map[string]any) (*LayerDecomposeResult, error) {
	rawBody, err := json.Marshal(payload)
	if err != nil {
		return nil, NewAppError(http.StatusInternalServerError, "序列化拆层请求失败")
	}

	submitURL := strings.TrimRight(baseURL, "/") + "/" + strings.TrimLeft(modelID, "/")
	submitReq, err := http.NewRequestWithContext(ctx, http.MethodPost, submitURL, bytes.NewReader(rawBody))
	if err != nil {
		return nil, NewAppError(http.StatusBadRequest, "构造 Fal 请求失败")
	}
	submitReq.Header.Set("Authorization", "Key "+apiKey)
	submitReq.Header.Set("Content-Type", "application/json")
	submitReq.Header.Set("Accept", "application/json")

	submitResp, err := client.Do(submitReq)
	if err != nil {
		return nil, NewAppError(http.StatusBadGateway, fmt.Sprintf("提交 Fal 拆层任务失败：%v", err))
	}
	defer submitResp.Body.Close()

	submitBytes, err := io.ReadAll(io.LimitReader(submitResp.Body, 4<<20))
	if err != nil {
		return nil, NewAppError(http.StatusBadGateway, "读取 Fal 响应失败")
	}
	if submitResp.StatusCode < 200 || submitResp.StatusCode >= 300 {
		return nil, NewAppError(http.StatusBadGateway, fmt.Sprintf("Fal 接口返回 HTTP %d：%s", submitResp.StatusCode, truncateFalError(submitBytes)))
	}

	// 支持同步直返结果（fal.run）或异步队列响应（queue.fal.run）
	var parsed struct {
		RequestID   string `json:"request_id"`
		Status      string `json:"status"`
		StatusURL   string `json:"status_url"`
		ResponseURL string `json:"response_url"`
		Images      []struct {
			URL         string `json:"url"`
			Width       int    `json:"width"`
			Height      int    `json:"height"`
			ContentType string `json:"content_type"`
			FileName    string `json:"file_name"`
		} `json:"images"`
		Image *struct {
			URL         string `json:"url"`
			Width       int    `json:"width"`
			Height      int    `json:"height"`
			ContentType string `json:"content_type"`
		} `json:"image"`
	}
	if err := json.Unmarshal(submitBytes, &parsed); err != nil {
		return nil, NewAppError(http.StatusBadGateway, "解析 Fal 拆层响应失败")
	}

	var rawImages []struct {
		URL         string
		Width       int
		Height      int
		ContentType string
		FileName    string
	}

	if len(parsed.Images) > 0 {
		for _, img := range parsed.Images {
			rawImages = append(rawImages, struct {
				URL         string
				Width       int
				Height      int
				ContentType string
				FileName    string
			}{URL: img.URL, Width: img.Width, Height: img.Height, ContentType: img.ContentType, FileName: img.FileName})
		}
	} else if parsed.Image != nil && parsed.Image.URL != "" {
		rawImages = append(rawImages, struct {
			URL         string
			Width       int
			Height      int
			ContentType string
			FileName    string
		}{URL: parsed.Image.URL, Width: parsed.Image.Width, Height: parsed.Image.Height, ContentType: parsed.Image.ContentType})
	} else {
		statusURL := strings.TrimSpace(parsed.StatusURL)
		responseURL := strings.TrimSpace(parsed.ResponseURL)
		if statusURL == "" && parsed.RequestID != "" {
			statusURL = strings.TrimRight(baseURL, "/") + "/" + strings.TrimLeft(modelID, "/") + "/requests/" + parsed.RequestID + "/status"
		}
		if responseURL == "" && parsed.RequestID != "" {
			responseURL = strings.TrimRight(baseURL, "/") + "/" + strings.TrimLeft(modelID, "/") + "/requests/" + parsed.RequestID
		}
		if statusURL == "" || responseURL == "" {
			return nil, NewAppError(http.StatusBadGateway, "Fal 未返回任务轮询地址或图层结果")
		}
		if _, err := outbound.ValidateOutboundURL(statusURL); err != nil {
			return nil, NewAppError(http.StatusBadGateway, fmt.Sprintf("Fal 状态轮询地址不受信任：%v", err))
		}
		if _, err := outbound.ValidateOutboundURL(responseURL); err != nil {
			return nil, NewAppError(http.StatusBadGateway, fmt.Sprintf("Fal 结果地址不受信任：%v", err))
		}

		pollCtx, cancel := context.WithTimeout(ctx, falDecomposePollTimeout)
		defer cancel()
		ticker := time.NewTicker(falDecomposePollInterval)
		defer ticker.Stop()

		for {
			select {
			case <-pollCtx.Done():
				return nil, NewAppError(http.StatusGatewayTimeout, "等待 Fal 拆层结果超时，请稍后重试")
			case <-ticker.C:
			}

			sReq, reqErr := http.NewRequestWithContext(pollCtx, http.MethodGet, statusURL, nil)
			if reqErr != nil {
				return nil, NewAppError(http.StatusBadGateway, "构造 Fal 轮询请求失败")
			}
			sReq.Header.Set("Authorization", "Key "+apiKey)
			sReq.Header.Set("Accept", "application/json")
			sResp, doErr := client.Do(sReq)
			if doErr != nil {
				continue
			}
			sBody, _ := io.ReadAll(io.LimitReader(sResp.Body, 1<<20))
			_ = sResp.Body.Close()

			var statusPayload struct {
				Status string `json:"status"`
				Error  string `json:"error"`
			}
			if err := json.Unmarshal(sBody, &statusPayload); err != nil {
				continue
			}
			upper := strings.ToUpper(strings.TrimSpace(statusPayload.Status))
			if upper == "COMPLETED" || upper == "SUCCEEDED" {
				break
			}
			if upper == "FAILED" || upper == "CANCELLED" || upper == "ERROR" {
				return nil, NewAppError(http.StatusBadGateway, fmt.Sprintf("Fal 拆层任务失败：%s", mediaFirstNonEmpty(statusPayload.Error, upper)))
			}
		}

		rReq, err := http.NewRequestWithContext(ctx, http.MethodGet, responseURL, nil)
		if err != nil {
			return nil, NewAppError(http.StatusBadGateway, "构造 Fal 结果拉取请求失败")
		}
		rReq.Header.Set("Authorization", "Key "+apiKey)
		rReq.Header.Set("Accept", "application/json")
		rResp, err := client.Do(rReq)
		if err != nil {
			return nil, NewAppError(http.StatusBadGateway, fmt.Sprintf("拉取 Fal 拆层结果失败：%v", err))
		}
		rBody, err := io.ReadAll(io.LimitReader(rResp.Body, 8<<20))
		_ = rResp.Body.Close()
		if err != nil || rResp.StatusCode < 200 || rResp.StatusCode >= 300 {
			return nil, NewAppError(http.StatusBadGateway, fmt.Sprintf("Fal 结果接口返回 HTTP %d：%s", rResp.StatusCode, truncateFalError(rBody)))
		}

		var finalResp struct {
			Images []struct {
				URL         string `json:"url"`
				Width       int    `json:"width"`
				Height      int    `json:"height"`
				ContentType string `json:"content_type"`
				FileName    string `json:"file_name"`
			} `json:"images"`
			Image *struct {
				URL         string `json:"url"`
				Width       int    `json:"width"`
				Height      int    `json:"height"`
				ContentType string `json:"content_type"`
			} `json:"image"`
		}
		if err := json.Unmarshal(rBody, &finalResp); err != nil {
			return nil, NewAppError(http.StatusBadGateway, "解析 Fal 图层结果 JSON 失败")
		}
		for _, img := range finalResp.Images {
			rawImages = append(rawImages, struct {
				URL         string
				Width       int
				Height      int
				ContentType string
				FileName    string
			}{URL: img.URL, Width: img.Width, Height: img.Height, ContentType: img.ContentType, FileName: img.FileName})
		}
		if len(rawImages) == 0 && finalResp.Image != nil && finalResp.Image.URL != "" {
			rawImages = append(rawImages, struct {
				URL         string
				Width       int
				Height      int
				ContentType string
				FileName    string
			}{URL: finalResp.Image.URL, Width: finalResp.Image.Width, Height: finalResp.Image.Height, ContentType: finalResp.Image.ContentType})
		}
	}

	if len(rawImages) == 0 {
		return nil, NewAppError(http.StatusBadGateway, "Fal 拆层未返回任何图层图片")
	}

	layers := make([]DecomposedLayerImage, 0, len(rawImages))
	for i, img := range rawImages {
		if strings.TrimSpace(img.URL) == "" {
			continue
		}
		if _, err := outbound.ValidateOutboundURL(img.URL); err != nil {
			return nil, NewAppError(http.StatusBadGateway, fmt.Sprintf("第 %d 层图片地址不受信任：%v", i+1, err))
		}
		dReq, err := http.NewRequestWithContext(ctx, http.MethodGet, img.URL, nil)
		if err != nil {
			return nil, NewAppError(http.StatusBadGateway, "下载图层失败")
		}
		dResp, err := client.Do(dReq)
		if err != nil {
			return nil, NewAppError(http.StatusBadGateway, fmt.Sprintf("下载第 %d 层 PNG 失败：%v", i+1, err))
		}
		layerBytes, readErr := io.ReadAll(io.LimitReader(dResp.Body, falLayerDownloadMaxBytes))
		_ = dResp.Body.Close()
		if readErr != nil || dResp.StatusCode < 200 || dResp.StatusCode >= 300 || len(layerBytes) == 0 {
			return nil, NewAppError(http.StatusBadGateway, fmt.Sprintf("第 %d 层图片下载异常（HTTP %d）", i+1, dResp.StatusCode))
		}
		mimeType := normalizeMime(mediaFirstNonEmpty(img.ContentType, dResp.Header.Get("Content-Type"), "image/png"))
		if !strings.HasPrefix(mimeType, "image/") {
			mimeType = "image/png"
		}
		layerName := fmt.Sprintf("图层 %d", i+1)
		if i == 0 {
			layerName = "背景层"
		} else if i == len(rawImages)-1 {
			layerName = "前景主体层"
		}
		layers = append(layers, DecomposedLayerImage{
			Name:        layerName,
			DataURL:     "data:" + mimeType + ";base64," + base64.StdEncoding.EncodeToString(layerBytes),
			Width:       img.Width,
			Height:      img.Height,
			ContentType: mimeType,
		})
	}

	if len(layers) == 0 {
		return nil, NewAppError(http.StatusBadGateway, "未能成功读取 Fal 返回的图层数据")
	}

	return &LayerDecomposeResult{
		Provider: "fal-layered",
		Model:    modelID,
		Layers:   layers,
	}, nil
}

func truncateFalError(body []byte) string {
	text := strings.TrimSpace(string(body))
	if len(text) > 220 {
		return text[:220] + "..."
	}
	return text
}
