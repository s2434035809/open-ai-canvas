package handler

import (
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strings"
	"time"

	"yingce/backend/internal/service"

	"github.com/gin-gonic/gin"
)

const mediaToolsProxyMaxBytes = 128 << 20 // 128 MiB

// RegisterMediaToolsRoutes 注册「工具中心 · 媒体下载」公开链接解析与安全代理下载接口。
func RegisterMediaToolsRoutes(r *gin.RouterGroup, svc *service.Service) {
	r.POST("/media-tools/parse", func(c *gin.Context) {
		user, err := currentUser(c, svc)
		if err != nil {
			failService(c, err)
			return
		}
		if !enforceRateLimit(c, "media-tools-parse:"+user.ID, 30, time.Minute) {
			return
		}
		var req struct {
			URL string `json:"url"`
		}
		if err := c.ShouldBindJSON(&req); err != nil {
			fail(c, http.StatusBadRequest, fmt.Errorf("请求参数格式无效"))
			return
		}
		result, err := svc.ParsePublicMediaURL(c.Request.Context(), req.URL)
		if err != nil {
			failService(c, err)
			return
		}
		ok(c, result)
	})

	streamDownload := func(c *gin.Context, targetURL string, requestedFilename string, asAttachment bool) {
		user, err := currentUser(c, svc)
		if err != nil {
			failService(c, err)
			return
		}
		if !enforceRateLimit(c, "media-tools-proxy:"+user.ID, 40, time.Minute) {
			return
		}
		resp, safeFilename, err := svc.OpenPublicMediaStream(c.Request.Context(), targetURL, c.GetHeader("Range"))
		if err != nil {
			failService(c, err)
			return
		}
		defer resp.Body.Close()

		filename := safeFilename
		if trimmed := strings.TrimSpace(requestedFilename); trimmed != "" && !strings.ContainsAny(trimmed, "/\\\"\r\n") {
			filename = trimmed
		}
		if ct := strings.TrimSpace(resp.Header.Get("Content-Type")); ct != "" {
			c.Header("Content-Type", ct)
		} else {
			c.Header("Content-Type", "application/octet-stream")
		}
		for _, headerName := range []string{"Content-Length", "Content-Range", "Accept-Ranges"} {
			if val := resp.Header.Get(headerName); val != "" {
				c.Header(headerName, val)
			}
		}
		c.Header("Cache-Control", "private, max-age=300")
		c.Header("X-Content-Type-Options", "nosniff")
		if asAttachment {
			c.Header("Content-Disposition", fmt.Sprintf("attachment; filename*=UTF-8''%s", url.PathEscape(filename)))
		}
		c.Status(resp.StatusCode)
		_, _ = io.Copy(c.Writer, io.LimitReader(resp.Body, mediaToolsProxyMaxBytes))
	}

	r.GET("/media-tools/proxy", func(c *gin.Context) {
		streamDownload(c, c.Query("url"), c.Query("filename"), c.Query("download") == "1")
	})

	r.POST("/media-tools/download", func(c *gin.Context) {
		var req struct {
			URL      string `json:"url"`
			Filename string `json:"filename"`
		}
		if err := c.ShouldBindJSON(&req); err != nil {
			fail(c, http.StatusBadRequest, fmt.Errorf("请求参数格式无效"))
			return
		}
		streamDownload(c, req.URL, req.Filename, true)
	})

	r.GET("/media-tools/decompose-capabilities", func(c *gin.Context) {
		if _, err := currentUser(c, svc); err != nil {
			failService(c, err)
			return
		}
		caps, err := svc.GetLayerDecomposeCapabilities(c.Request.Context())
		if err != nil {
			failService(c, err)
			return
		}
		ok(c, caps)
	})

	r.POST("/media-tools/decompose-layers", func(c *gin.Context) {
		user, err := currentUser(c, svc)
		if err != nil {
			failService(c, err)
			return
		}
		if !enforceRateLimit(c, "media-tools-decompose:"+user.ID, 15, time.Minute) {
			return
		}
		var req service.LayerDecomposeRequest
		if err := c.ShouldBindJSON(&req); err != nil {
			fail(c, http.StatusBadRequest, fmt.Errorf("拆层请求参数格式无效"))
			return
		}
		result, err := svc.DecomposeImageLayersFal(c.Request.Context(), req)
		if err != nil {
			failService(c, err)
			return
		}
		ok(c, result)
	})
}
