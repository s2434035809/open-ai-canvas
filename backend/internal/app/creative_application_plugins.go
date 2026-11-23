package app

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"

	"yingce/backend/internal/protocol"
)

func isCreativeApplicationID(id string) bool {
	return id == PluginDesignStudio
}

// The package selects a host-owned application; it cannot introduce code or
// choose its own management privileges.
func validateCreativeApplication(manifest protocol.Manifest) error {
	if !isCreativeApplicationID(manifest.Metadata.ID) || manifest.Application == nil || manifest.Application.Entry != manifest.Metadata.ID {
		return errors.New("应用插件必须声明与宿主白名单 ID 相同的 application.entry")
	}
	return protocol.ValidateManifest(manifest)
}

func (c *pluginRuntime) validateCreativeApplicationRecord(record pluginRecord) error {
	var manifest protocol.Manifest
	if err := json.Unmarshal(record.Raw, &manifest); err != nil {
		return err
	}
	if err := validateCreativeApplication(manifest); err != nil {
		return err
	}
	if record.Source != PluginOriginUploaded || record.PackagePath == "" || record.PackageSHA256 == "" {
		return errors.New("应用插件尚未通过独立安装包安装")
	}
	path := filepath.Join(c.packageDir, filepath.Base(record.PackagePath))
	info, err := os.Stat(path)
	if err != nil {
		return fmt.Errorf("应用插件包不可读取：%w", err)
	}
	if !info.Mode().IsRegular() || info.Size() > protocol.PluginPackageMaxBytes {
		return errors.New("应用插件包文件无效")
	}
	data, err := os.ReadFile(path)
	if err != nil {
		return fmt.Errorf("读取应用插件包：%w", err)
	}
	if pluginHash(data) != record.PackageSHA256 {
		return errors.New("应用插件包完整性校验失败")
	}
	pkg, err := protocol.ParsePluginPackage(data)
	if err != nil {
		return err
	}
	// Enabled is host state and may differ from the original package after a
	// platform toggle; all other manifest fields must still match the package.
	pkg.Manifest.Metadata.Enabled = manifest.Metadata.Enabled
	packaged, err := json.Marshal(pkg.Manifest)
	if err != nil {
		return err
	}
	registered, err := json.Marshal(manifest)
	if err != nil {
		return err
	}
	if !bytes.Equal(packaged, registered) {
		return errors.New("应用插件注册声明与安装包不一致")
	}
	return nil
}
