package handler

import (
	"bytes"
	"errors"
	"image"
	"image/color"
	"image/draw"
	"image/jpeg"
	"io"
	"net/http"

	"github.com/gin-gonic/gin"

	// 资源可能以 PNG/WebP 存储；注册解码器供 image.Decode 使用。
	_ "image/png"
)

// convertibleSourceSize 限制转码读取的原件大小，与电商导出的字节中转上限保持一致。
const (
	convertibleSourceSize = int64(32 * 1024 * 1024)
	convertibleMaxPixels  = int64(40_000_000)
	convertibleMaxEdge    = 16_384
)

// imageTranscodeSlots 限制同时进行的位图全量解码转码并发，防止多张大图并发耗尽主 API 内存预算。
var imageTranscodeSlots = make(chan struct{}, 4)

// imageTranscodeEligible 判断原件是否值得转码：仅 PNG/WebP 位图、大小在限制内。
func imageTranscodeEligible(mimeType string, size int64, targetFormat string) bool {
	if size <= 0 || size > convertibleSourceSize {
		return false
	}
	if targetFormat != "jpeg" {
		// Go 标准库没有 WebP 编码器；webp 目标由前端在可读字节时自行转码。
		return false
	}
	return mimeType == "image/png" || mimeType == "image/webp"
}

// transcodeImageToJPEG 把 PNG/WebP 图片字节转码为 JPEG（透明像素铺白底）。
// 先通过 DecodeConfig 检查宽高与像素总量再解码，防止解压炸弹造成 OOM。
func transcodeImageToJPEG(body io.Reader) ([]byte, error) {
	limited := io.LimitReader(body, convertibleSourceSize+1)
	var header bytes.Buffer
	cfg, _, err := image.DecodeConfig(io.TeeReader(limited, &header))
	if err != nil {
		return nil, err
	}
	if cfg.Width <= 0 || cfg.Height <= 0 || cfg.Width > convertibleMaxEdge || cfg.Height > convertibleMaxEdge || int64(cfg.Width)*int64(cfg.Height) > convertibleMaxPixels {
		return nil, errors.New("image dimensions exceed transcode pixel budget")
	}
	source, _, err := image.Decode(io.MultiReader(&header, limited))
	if err != nil {
		return nil, err
	}
	bounds := source.Bounds()
	// jpeg 没有透明通道，先铺白底再叠加原图，避免透明像素变成黑底。
	canvas := image.NewRGBA(bounds)
	draw.Draw(canvas, bounds, image.NewUniform(color.White), image.Point{}, draw.Src)
	draw.Draw(canvas, bounds, source, bounds.Min, draw.Over)
	var buffer bytes.Buffer
	if err := jpeg.Encode(&buffer, canvas, &jpeg.Options{Quality: 92}); err != nil {
		return nil, err
	}
	return buffer.Bytes(), nil
}

// tryServeImageTranscoded 按目标格式转码并直接输出；转码不可行、超预算或并发满时返回 false，
// 由调用方回落到原交付链路（CDN/origin 重定向或原格式流）。
func tryServeImageTranscoded(c *gin.Context, body io.Reader, mimeType string, size int64, targetFormat string) bool {
	if !imageTranscodeEligible(mimeType, size, targetFormat) {
		return false
	}
	select {
	case imageTranscodeSlots <- struct{}{}:
		defer func() { <-imageTranscodeSlots }()
	default:
		return false
	}
	converted, err := transcodeImageToJPEG(body)
	if err != nil {
		return false
	}
	c.Header("Cache-Control", "private, no-store")
	c.Header("X-Content-Type-Options", "nosniff")
	c.Data(http.StatusOK, "image/jpeg", converted)
	return true
}
