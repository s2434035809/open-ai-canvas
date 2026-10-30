package main

import (
	"fmt"
	"strings"
	"testing"
)

func TestCheckWorkspaceClean(t *testing.T) {
	t.Run("干净工作区放行", func(t *testing.T) {
		if err := checkWorkspaceClean("", ""); err != nil {
			t.Fatalf("clean workspace should pass: %v", err)
		}
		if err := checkWorkspaceClean("\n", ""); err != nil {
			t.Fatalf("blank status should pass: %v", err)
		}
	})

	t.Run("未提交改动拒绝并列出文件", func(t *testing.T) {
		status := " M web/src/App.tsx\n?? web/src/new-file.ts"
		err := checkWorkspaceClean(status, "")
		if err == nil {
			t.Fatal("dirty workspace should be rejected")
		}
		message := err.Error()
		if !strings.Contains(message, "2 项未提交改动") {
			t.Fatalf("missing change count: %s", message)
		}
		if !strings.Contains(message, "web/src/App.tsx") || !strings.Contains(message, "web/src/new-file.ts") {
			t.Fatalf("missing blocked files: %s", message)
		}
	})

	t.Run("未完成合并优先拒绝", func(t *testing.T) {
		err := checkWorkspaceClean("", "0123456789abcdef")
		if err == nil {
			t.Fatal("pending merge should be rejected")
		}
		if !strings.Contains(err.Error(), "MERGE_HEAD 0123456") {
			t.Fatalf("unexpected merge message: %s", err.Error())
		}
	})

	t.Run("大量改动只展示前八项", func(t *testing.T) {
		lines := make([]string, 0, 10)
		for index := 0; index < 10; index++ {
			lines = append(lines, fmt.Sprintf(" M file-%d.ts", index))
		}
		err := checkWorkspaceClean(strings.Join(lines, "\n"), "")
		if err == nil {
			t.Fatal("dirty workspace should be rejected")
		}
		message := err.Error()
		for index := 0; index < 8; index++ {
			if !strings.Contains(message, fmt.Sprintf("file-%d.ts", index)) {
				t.Fatalf("missing first eight files: %s", message)
			}
		}
		if strings.Contains(message, "file-8.ts") || !strings.Contains(message, "另有 2 项") {
			t.Fatalf("should truncate after eight files: %s", message)
		}
	})
}
