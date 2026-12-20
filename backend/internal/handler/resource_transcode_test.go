package handler

import (
	"bytes"
	"encoding/binary"
	"hash/crc32"
	"image"
	"image/color"
	"image/png"
	"strings"
	"testing"
)

func pngChunk(kind string, data []byte) []byte {
	var buf bytes.Buffer
	_ = binary.Write(&buf, binary.BigEndian, uint32(len(data)))
	buf.WriteString(kind)
	buf.Write(data)
	crc := crc32.NewIEEE()
	_, _ = crc.Write([]byte(kind))
	_, _ = crc.Write(data)
	_ = binary.Write(&buf, binary.BigEndian, crc.Sum32())
	return buf.Bytes()
}

func TestTranscodeImageToJPEGRejectsOversizedPixelHeaderBeforeDecode(t *testing.T) {
	// 构造声明 20000x20000 的 PNG IHDR（仅几十字节，若不先 DecodeConfig 会分配数 GB 内存）。
	var pngData bytes.Buffer
	pngData.Write([]byte{137, 80, 78, 71, 13, 10, 26, 10})
	var ihdr bytes.Buffer
	_ = binary.Write(&ihdr, binary.BigEndian, uint32(20000))
	_ = binary.Write(&ihdr, binary.BigEndian, uint32(20000))
	ihdr.Write([]byte{8, 6, 0, 0, 0})
	pngData.Write(pngChunk("IHDR", ihdr.Bytes()))
	pngData.Write(pngChunk("IEND", nil))

	_, err := transcodeImageToJPEG(&pngData)
	if err == nil || !strings.Contains(err.Error(), "pixel budget") {
		t.Fatalf("expected pixel budget rejection before decode, got err=%v", err)
	}
}

func TestTranscodeImageToJPEGSucceedsForNormalPNG(t *testing.T) {
	img := image.NewRGBA(image.Rect(0, 0, 16, 16))
	img.Set(0, 0, color.RGBA{R: 255, G: 0, B: 0, A: 128})
	var encoded bytes.Buffer
	if err := png.Encode(&encoded, img); err != nil {
		t.Fatal(err)
	}
	out, err := transcodeImageToJPEG(&encoded)
	if err != nil || len(out) == 0 {
		t.Fatalf("normal png transcode failed: len=%d err=%v", len(out), err)
	}
}
