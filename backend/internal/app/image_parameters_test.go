package app

import (
	"context"
	"encoding/json"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"yingce/backend/internal/model"
	"yingce/backend/internal/protocol"
)

func imageParameterTestAdapter(t *testing.T, packageID, providerID string) protocol.Adapter {
	t.Helper()
	data, err := os.ReadFile(filepath.Join("..", "..", "..", "plugin-packages", packageID+".yingce-plugin"))
	if err != nil {
		t.Fatal(err)
	}
	pkg, err := protocol.ParsePluginPackage(data)
	if err != nil {
		t.Fatal(err)
	}
	adapters, err := protocol.LoadInstalledProviders(pkg.ManifestRaw, nil)
	if err != nil {
		t.Fatal(err)
	}
	for _, a := range adapters {
		if a.Metadata().ID == providerID {
			return a
		}
	}
	t.Fatal("provider missing")
	return nil
}

// 插件声明大写档位时，小写输入也应通过，并在服务端与价格档里回填声明写法。
func TestImageParameterResolutionCanonicalizesDeclaredCasing(t *testing.T) {
	parameters := []protocol.ImageParameter{{Name: "imageResolution", Label: "分辨率", Type: "string", Values: []any{"1K", "2K", "4K"}, Default: "1K", Pricing: true}}
	resolved, err := resolveImageParameterValues(parameters, map[string]any{"imageResolution": "2k"})
	if err != nil {
		t.Fatal(err)
	}
	if resolved["imageResolution"] != "2K" {
		t.Fatalf("resolved value = %#v, want declared 2K", resolved["imageResolution"])
	}
	config := providerConfig{ImageResolution: "4k"}
	if err := applyImageParameterValues(&config, &ImageCapabilityConfig{Parameters: parameters}); err != nil {
		t.Fatal(err)
	}
	if config.ImageResolution != "4K" || config.ImageParameters["imageResolution"] != "4K" {
		t.Fatalf("outbound config kept lowercase: %+v", config)
	}
	selector := map[string]string{"imageResolution": "2k"}
	if err := validateImageParameterPriceSelector(parameters, selector); err != nil {
		t.Fatal(err)
	}
	if selector["imageResolution"] != "2K" {
		t.Fatalf("price selector kept lowercase: %v", selector)
	}
}

func TestImageParameterPriceSelectorValidationPublishesOnlyValidCanonicalValues(t *testing.T) {
	parameters := []protocol.ImageParameter{{Name: "imageResolution", Label: "分辨率", Type: "string", Values: []any{"1K", "2K", "4K"}, Default: "1K", Pricing: true}}
	selector := map[string]string{"quality": "medium", "operation": "invalid"}
	if err := validateImageParameterPriceSelector(parameters, selector); err == nil {
		t.Fatal("invalid operation was accepted")
	}
	if len(selector) != 2 || selector["quality"] != "medium" || selector["operation"] != "invalid" {
		t.Fatalf("rejected selector was partially rewritten: %#v", selector)
	}
	selector["operation"] = "text_to_image"
	if err := validateImageParameterPriceSelector(parameters, selector); err != nil {
		t.Fatal(err)
	}
	if len(selector) != 2 || selector["quality"] != "" || selector["imageResolution"] != "2K" || selector["operation"] != "text_to_image" {
		t.Fatalf("accepted legacy selector was not published canonically: %#v", selector)
	}
}

func TestImageParameterRatioUsesDeclaredPixelPreset(t *testing.T) {
	profile := DefaultModelCapabilityConfigForModel("openai-image", "GPT Image 2.5")
	profile.Image.Parameters = []protocol.ImageParameter{{
		Name: "size", Label: "画幅 / 尺寸", Type: "string",
		Values: []any{"auto", "1824x1024", "1024x1824", "1024x1024"}, Default: "1824x1024",
		Binding: "aspectRatio", Encoding: "pixels", Pricing: true,
	}}
	profile.Image.Size = ImageSizeConfig{
		Parameter: "size", Values: []string{"auto", "1824x1024", "1024x1824", "1024x1024"}, Default: "1824x1024",
		Presets: []ImageSizePreset{
			{Tier: "1k", Ratio: "16:9", Size: "1824x1024"},
			{Tier: "1k", Ratio: "9:16", Size: "1024x1824"},
			{Tier: "1k", Ratio: "1:1", Size: "1024x1024"},
		},
	}
	if got := imageSizeValueForDeclaredPreset(profile.Image, "16:9", ""); got != "1824x1024" {
		t.Fatalf("ratio was not encoded by the declared preset: %q", got)
	}
	if got := imageSizeValueForDeclaredPreset(profile.Image, "1024x1824", ""); got != "1024x1824" {
		t.Fatalf("pixel preset was not preserved: %q", got)
	}
	values := map[string]any{"size": imageSizeValueForDeclaredPreset(profile.Image, "16:9", "")}
	if _, err := resolveImageParameterValues(profile.Image.Parameters, values); err != nil {
		t.Fatalf("encoded preset was rejected by image parameter admission: %v", err)
	}
	if _, err := resolveImageParameterValues(profile.Image.Parameters, map[string]any{"size": "16:9"}); err == nil || !strings.Contains(err.Error(), "支持值") || !strings.Contains(err.Error(), "imageSize.presets") {
		t.Fatalf("unsupported ratio error lacks actionable correction guidance: %v", err)
	}
}

// MODEL_000356 的旧快照：尺寸字段保存像素值，质量字段保存 auto/low/medium/high。
// 新版 Gemini 插件改为 ratio + imageResolution，读时必须归一化，不能把模型隔离出目录。
const legacyGeminiNanoBananaCapabilityJSON = `{"version":1,"image":{"references":{"promptMaxChars":32000,"maxImages":16,"maxImageBytes":31457280,"maskSupported":false},"size":{"parameter":"size","values":["auto","2048x2048","1664x2496","2496x1664","1728x2304","2304x1728","1536x2752","2752x1536","3136x1344","2880x2880","2336x3504","3504x2336","2448x3264","3264x2448","2160x3840","3840x2160","3808x1632","1024x1024","1824x1024","1024x1824","1360x1024","1024x1360","1536x1024","1024x1536","1024x1280","1280x1024","2048x878"],"default":"auto","allowCustom":false,"presets":[{"tier":"2k","ratio":"1:1","size":"2048x2048","width":2048,"height":2048},{"tier":"2k","ratio":"2:3","size":"1664x2496","width":1664,"height":2496},{"tier":"2k","ratio":"3:2","size":"2496x1664","width":2496,"height":1664},{"tier":"2k","ratio":"3:4","size":"1728x2304","width":1728,"height":2304},{"tier":"2k","ratio":"4:3","size":"2304x1728","width":2304,"height":1728},{"tier":"2k","ratio":"9:16","size":"1536x2752","width":1536,"height":2752},{"tier":"2k","ratio":"16:9","size":"2752x1536","width":2752,"height":1536},{"tier":"2k","ratio":"21:9","size":"3136x1344","width":3136,"height":1344},{"tier":"4k","ratio":"1:1","size":"2880x2880","width":2880,"height":2880},{"tier":"4k","ratio":"2:3","size":"2336x3504","width":2336,"height":3504},{"tier":"4k","ratio":"3:2","size":"3504x2336","width":3504,"height":2336},{"tier":"4k","ratio":"3:4","size":"2448x3264","width":2448,"height":3264},{"tier":"4k","ratio":"4:3","size":"3264x2448","width":3264,"height":2448},{"tier":"4k","ratio":"9:16","size":"2160x3840","width":2160,"height":3840},{"tier":"4k","ratio":"16:9","size":"3840x2160","width":3840,"height":2160},{"tier":"4k","ratio":"21:9","size":"3808x1632","width":3808,"height":1632},{"tier":"1k","ratio":"1:1","size":"1024x1024","width":1024,"height":1024},{"tier":"1k","ratio":"16:9","size":"1824x1024","width":1824,"height":1024},{"tier":"1k","ratio":"9:16","size":"1024x1824","width":1024,"height":1824},{"tier":"1k","ratio":"4:3","size":"1360x1024","width":1360,"height":1024},{"tier":"1k","ratio":"3:4","size":"1024x1360","width":1024,"height":1360},{"tier":"1k","ratio":"3:2","size":"1536x1024","width":1536,"height":1024},{"tier":"1k","ratio":"2:3","size":"1024x1536","width":1024,"height":1536},{"tier":"1k","ratio":"4:5","size":"1024x1280","width":1024,"height":1280},{"tier":"1k","ratio":"5:4","size":"1280x1024","width":1280,"height":1024},{"tier":"1k","ratio":"21:9","size":"2048x878","width":2048,"height":878}]},"quality":{"supported":true,"values":["auto","low","medium","high"],"default":"auto"},"transparentBackground":{"supported":false,"default":false},"responseFormat":{"supported":false},"outputFormat":{"supported":false,"maxOutputs":4}}}`

func TestLegacyPixelImageConfigMigratesToRatioAndResolution(t *testing.T) {
	a := imageParameterTestAdapter(t, "google-gemini-image", "gemini-image")
	registry, err := protocol.NewRegistry(a)
	if err != nil {
		t.Fatal(err)
	}
	legacy, err := DecodeModelCapabilityConfig(legacyGeminiNanoBananaCapabilityJSON)
	if err != nil {
		t.Fatal(err)
	}
	resolved, err := NormalizeModelCapabilityConfigForModel("image", "gemini-image", "gemini-nano-banana-2.1", legacy, registry)
	if err != nil {
		t.Fatalf("legacy Gemini capability was rejected: %v", err)
	}
	if resolved.Image.Size.Default != "1:1" {
		t.Fatalf("size default = %q, want 1:1", resolved.Image.Size.Default)
	}
	for _, value := range resolved.Image.Size.Values {
		if strings.Contains(value, "x") {
			t.Fatalf("pixel size leaked into ratio contract: %q", value)
		}
	}
	if !resolved.Image.Resolution.Supported || resolved.Image.Resolution.Default != "1k" || len(resolved.Image.Resolution.Values) != 3 {
		t.Fatalf("resolution contract = %#v", resolved.Image.Resolution)
	}
	if resolved.Image.Quality.Supported {
		t.Fatalf("legacy quality must become resolution, got quality: %#v", resolved.Image.Quality)
	}
	if len(resolved.Image.Size.Presets) != 26 {
		t.Fatalf("size presets were lost: %d", len(resolved.Image.Size.Presets))
	}
	for _, p := range resolved.Image.Parameters {
		if p.Name == "size" && p.Default != "1:1" {
			t.Fatalf("parameter size default = %#v", p.Default)
		}
	}
}

func TestLegacyImageQualityPriceTierMatchesImageResolution(t *testing.T) {
	parameters := []protocol.ImageParameter{
		{Name: "size", Label: "画幅比例", Type: "string", Values: []any{"1:1", "16:9"}, Default: "1:1", Binding: "aspectRatio", Encoding: "ratio"},
		{Name: "imageResolution", Label: "分辨率", Type: "string", Values: []any{"1k", "2k", "4k"}, Default: "1k", Pricing: true, Binding: "resolution"},
	}
	for _, tc := range []struct{ legacy, want string }{{"1k", "1k"}, {"2k", "2k"}, {"4k", "4k"}, {"low", "1k"}, {"medium", "2k"}, {"high", "4k"}} {
		selector := normalizeImagePriceSelector(parameters, map[string]string{"operation": "text_to_image", "quality": tc.legacy})
		if selector["imageResolution"] != tc.want || selector["quality"] != "" {
			t.Fatalf("legacy %s selector = %#v", tc.legacy, selector)
		}
		if err := validateImageParameterPriceSelector(parameters, map[string]string{"quality": tc.legacy}); err != nil {
			t.Fatalf("legacy %s selector rejected: %v", tc.legacy, err)
		}
	}
	tier := newSelectionPriceTier("tier-1k", `{"quality":"1k"}`, "gemini-nano-banana-2.1", "fixed_request")
	cm := model.ChannelModel{Capability: "image", Protocol: model.ChannelInterfaceGeminiImage, PriceTiers: []model.ChannelModelPriceTier{tier}}
	intent := ModelRequestIntent{Capability: "image", Options: map[string]any{"imageResolution": "1k", "size": "1:1"}}
	spec := CapabilitySpec{Capability: "image", ImageParameters: parameters, Options: map[string]OptionConstraint{
		"size": {Values: []any{"1:1", "16:9"}}, "imageResolution": {Values: []any{"1k", "2k", "4k"}},
	}}
	if matched := channelModelPriceTierForIntent(cm, intent, spec); matched == nil || matched.ID != "tier-1k" {
		t.Fatalf("legacy quality tier did not match imageResolution intent: %#v", matched)
	}
}

// 真实故障形态：MODEL_000356 保存旧像素尺寸与 quality 价格档，升级后插件改为
// ratio + imageResolution。目录发布必须保留可用性，默认参数与旧档位也必须能结算。
func TestLegacyNanoBananaChannelStaysAvailableAndQuotable(t *testing.T) {
	tiers := []model.ChannelModelPriceTier{
		newSelectionPriceTier("PTIER_000273", `{"quality":"1k"}`, "gemini-nano-banana-2.1", "fixed_request"),
		newSelectionPriceTier("PTIER_000274", `{"quality":"2k"}`, "gemini-nano-banana-2.1", "fixed_request"),
		newSelectionPriceTier("PTIER_000275", `{"quality":"4k"}`, "gemini-nano-banana-2.1", "fixed_request"),
	}
	tiers[0].UnitPriceMicrocredits = 70000
	tiers[1].UnitPriceMicrocredits = 70000
	tiers[2].UnitPriceMicrocredits = 80000
	cm := model.ChannelModel{
		ID:                   "MODEL_000356",
		ModelKey:             "gemini-nano-banana-2.1",
		ProviderModelKey:     "gemini-nano-banana-2.1",
		DisplayName:          "Nano Banana",
		Capability:           "image",
		Protocol:             model.ChannelInterfaceGeminiImage,
		Enabled:              true,
		PriceConfigured:      true,
		CapabilityConfigJSON: legacyGeminiNanoBananaCapabilityJSON,
		PriceTiers:           tiers,
	}

	publicModel, err := (&Service{}).sanitizeChannelModel(&cm)
	if err != nil {
		t.Fatalf("旧 Nano Banana 配置被目录拒绝：%v", err)
	}
	if !publicModel.Available {
		t.Fatalf("存在可结算价格档时模型应可用，公开档位=%#v", publicModel.PriceTiers)
	}
	if len(publicModel.PriceTiers) != 3 {
		t.Fatalf("公开价格档数量 = %d，期望 3", len(publicModel.PriceTiers))
	}
	for _, tier := range publicModel.PriceTiers {
		if tier.Selector["quality"] != "" {
			t.Fatalf("旧 quality 选择器泄漏到公开契约：%#v", tier.Selector)
		}
		if tier.Selector["imageResolution"] == "" {
			t.Fatalf("价格档未投影为 imageResolution：%#v", tier.Selector)
		}
		if tier.ID == "PTIER_000273" && (tier.Selector["imageResolution"] != "1k" || tier.UnitPriceMicrocredits != 70000) {
			t.Fatalf("1k 档投影错误：%#v", tier)
		}
	}
	if publicModel.DefaultOptions["imageResolution"] != "1k" || publicModel.DefaultOptions["size"] != "1:1" {
		t.Fatalf("默认参数 = %#v，期望 imageResolution=1k、size=1:1", publicModel.DefaultOptions)
	}

	adapter := imageParameterTestAdapter(t, "google-gemini-image", "gemini-image")
	registry, err := protocol.NewRegistry(adapter)
	if err != nil {
		t.Fatal(err)
	}
	spec, err := channelModelCapabilitySpec(cm, registry)
	if err != nil {
		t.Fatalf("解析渠道能力失败：%v", err)
	}
	intent := ModelRequestIntent{Capability: "image", Options: map[string]any{"imageResolution": "1k", "size": "1:1"}}
	if match := MatchCapability(spec, intent); !match.Matched {
		t.Fatalf("页面实际提交参数未命中能力合同：%v", match.Reasons)
	}
	matched := channelModelPriceTierForIntent(cm, intent, spec)
	if matched == nil || matched.ID != "PTIER_000273" || matched.UnitPriceMicrocredits != 70000 {
		t.Fatalf("页面实际提交参数未命中 1k 价格档：%#v", matched)
	}
}

func TestImageParametersResolutionOnlyAndLogicalReconciliation(t *testing.T) {
	a := imageParameterTestAdapter(t, "google-gemini-image", "gemini-image")
	registry, err := protocol.NewRegistry(a)
	if err != nil {
		t.Fatal(err)
	}
	config := DefaultModelCapabilityConfigForModel("gemini-image", "arbitrary-model")
	config.Image.Quality = ImageQualityConfig{Supported: true, Values: []string{"2k"}, Default: "2k"}
	config.Image.Size.Presets = nil
	resolved, err := NormalizeModelCapabilityConfigForModel("image", "gemini-image", "arbitrary-model", config, registry)
	if err != nil {
		t.Fatal(err)
	}
	if resolved.Image.Quality.Supported || !resolved.Image.Resolution.Supported || resolved.Image.Resolution.Default != "2k" {
		t.Fatalf("resolution contract = %#v", resolved.Image)
	}
	route, err := CapabilitySpecFromModelCapabilityConfig(resolved, "image")
	if err != nil {
		t.Fatal(err)
	}
	old := CapabilitySpec{Version: 1, Capability: "image", Options: map[string]OptionConstraint{"quality": {Values: []any{"2k"}}}}
	current := capabilitySpecWithRoutePresets(old, []CapabilitySpec{route})
	if _, exists := current.Options["quality"]; exists {
		t.Fatal("stale quality leaked into public model")
	}
	if _, exists := current.Options["imageResolution"]; !exists {
		t.Fatal("resolution lost")
	}
	defaults, err := decodeLogicalDefaults(`{"quality":"2k"}`, current)
	if err != nil || defaults["imageResolution"] != "2k" || defaults["quality"] != nil {
		t.Fatalf("defaults = %#v, err=%v", defaults, err)
	}
}

func TestImageParametersAdmissionPricingAndProviderUseSameValues(t *testing.T) {
	minimum, maximum := 0.0, 100.0
	parameters := []protocol.ImageParameter{
		{Name: "imageResolution", Label: "Resolution", Type: "string", Values: []any{"small", "large"}, Default: "small", Pricing: true, Binding: "resolution"},
		{Name: "novelAmount", Label: "Novel amount", Type: "number", Min: &minimum, Max: &maximum, Default: 0, Binding: "providerOptions.example.amount"},
		{Name: "rawMode", Label: "Raw mode", Type: "boolean", Default: false, Binding: "providerOptions.example.raw"},
	}
	profile := DefaultModelCapabilityConfigForModel("example", "model")
	profile.Image.Parameters = parameters
	profile.Image.Size = ImageSizeConfig{Parameter: "none", Default: "auto"}
	if err := projectImageParameters(profile.Image); err != nil {
		t.Fatal(err)
	}
	spec, err := CapabilitySpecFromModelCapabilityConfig(profile, "image")
	if err != nil {
		t.Fatal(err)
	}
	intent := ModelRequestIntent{Capability: "image", Options: map[string]any{"imageResolution": "large", "novelAmount": float64(0), "rawMode": false}}
	if match := MatchCapability(spec, intent); !match.Matched {
		t.Fatal(match.Reasons)
	}
	for _, invalid := range []map[string]any{{"novelAmount": 101}, {"quality": "4k"}, {"rawMode": 0}} {
		if _, err := resolveImageParameterValues(parameters, invalid); err == nil {
			t.Fatalf("invalid values accepted: %#v", invalid)
		}
	}
	if err := validateImageParameterPriceSelector(parameters, map[string]string{"novelAmount": "1"}); err == nil {
		t.Fatal("nonpricing parameter accepted for billing")
	}
	if err := validateImageParameterPriceSelector(parameters, map[string]string{"imageResolution": "large"}); err != nil {
		t.Fatal(err)
	}
	raw, _ := json.Marshal(profile)
	cm := model.ChannelModel{Capability: "image", Protocol: "example", CapabilityConfigJSON: string(raw), PriceTiers: []model.ChannelModelPriceTier{newSelectionPriceTier("large", `{"imageResolution":"large"}`, "model", "fixed_request")}}
	if tier := channelModelPriceTierForIntent(cm, intent); tier == nil || tier.ID != "large" {
		t.Fatal("typed intent failed price matching")
	}
	request := protocolRequestFromInput(canvasGenerationInput{Mode: "image", Config: providerConfig{Model: "model", InterfaceType: "example", ImageParameters: intent.Options}, Metadata: map[string]any{"providerOptions": map[string]any{"example": map[string]any{"amount": 999}}}})
	request, err = protocol.ApplyImageParameters(request, parameters)
	if err != nil {
		t.Fatal(err)
	}
	if request.Resolution != "large" || request.ProviderOptions["example"]["amount"] != float64(0) || request.ProviderOptions["example"]["raw"] != false {
		t.Fatalf("provider request drifted: %#v", request)
	}
}

func TestImageParametersPublicIntentDoesNotOverwriteEncodedPixelSize(t *testing.T) {
	adapter := imageParameterTestAdapter(t, "openai-images", "openai-image")
	request := protocolRequestFromInput(canvasGenerationInput{Mode: "image", Config: providerConfig{
		Model: "arbitrary-model", InterfaceType: "openai-image", Size: "2496x1664", ImageResolution: "2k", Quality: "max",
		ImageParameters: map[string]any{"size": "3:2", "imageResolution": "2k", "quality": "max"},
	}})
	spec, err := adapter.BuildCreate(context.Background(), protocol.RequestContext{Request: request})
	if err != nil {
		t.Fatal(err)
	}
	body, ok := spec.Body.(map[string]any)
	if !ok {
		encoded, _ := json.Marshal(spec.Body)
		_ = json.Unmarshal(encoded, &body)
	}
	if body["size"] != "2496x1664" || body["quality"] != "max" || body["resolution"] != nil {
		t.Fatalf("encoded request = %#v", body)
	}
}

func TestImageParametersLegacyChannelUsesLiveContractForRouteAndBilling(t *testing.T) {
	profile := DefaultModelCapabilityConfigForModel("gemini-image", "opaque-model")
	profile.Image.Quality = ImageQualityConfig{Supported: true, Values: []string{"2k"}, Default: "2k"}
	profile.Image.Resolution = ImageResolutionConfig{}
	svc, db, _, channelModel := createSystemChannelSelectionFixture(t, "image", model.ChannelInterfaceGeminiImage, profile, []model.ChannelModelPriceTier{
		newSelectionPriceTier("resolution", `{"imageResolution":"2k"}`, "opaque-model", "fixed_request"),
	})
	if err := db.AutoMigrate(&model.SystemSetting{}); err != nil {
		t.Fatal(err)
	}
	stored, err := svc.repo.ChannelModel(channelModel.ID)
	if err != nil {
		t.Fatal(err)
	}
	spec, err := channelModelCapabilitySpec(*stored, svc.protocolRegistry())
	if err != nil {
		t.Fatal(err)
	}
	if imagePriceParametersForChannel(*stored) != nil {
		t.Fatal("fixture must retain legacy persisted config")
	}
	svc.routeCatalogTTL = time.Hour
	svc.routeCatalog = &routeCatalogSnapshot{LoadedAt: time.Now(), Models: map[string]cachedLogicalModel{
		"logical": {Model: model.LogicalModel{ID: "logical", Capability: "image", PricePolicy: "channel"}, ProductSpec: spec, Defaults: imageParameterDefaults(spec.ImageParameters), Routes: []cachedLogicalRoute{
			{Route: model.LogicalModelRoute{ID: "route", Enabled: true, Weight: 1}, CapabilitySpec: spec, ChannelModel: *stored},
		}},
	}}
	routed, err := svc.ResolveLogicalModel(nil, "logical", ModelRequestIntent{Capability: "image", Options: map[string]any{"imageResolution": "2k"}})
	if err != nil {
		t.Fatal(err)
	}
	input := applyRoutedProviderSelection(map[string]any{"mode": "image", "config": map[string]any{"quality": "stale", "transparentBackground": "true"}}, routed)
	if err := svc.ValidateTaskCapability(input); err != nil {
		t.Fatal(err)
	}
	config := input["config"].(map[string]any)
	parameters := config["imageParameters"].(map[string]any)
	if parameters["imageResolution"] != "2k" || parameters["quality"] != nil || config["quality"] != "" {
		t.Fatalf("execution projection = %#v", config)
	}
	tier, err := svc.channelModelPriceTierForBilling(*stored, "resolution", "image", routed.Intent)
	if err != nil || tier == nil || tier.ID != routed.PriceTier.ID {
		t.Fatalf("billing projection = %#v, %v", tier, err)
	}
	quote, err := svc.QuoteLogicalModel(testGroupUserID(svc), "logical", ModelRequestIntent{Capability: "image", Options: map[string]any{"imageResolution": "2k"}})
	if err != nil || quote == nil || quote.AmountMicrocredits != tier.UnitPriceMicrocredits {
		t.Fatalf("quote drift: %#v, %v", quote, err)
	}
	if _, err := svc.channelModelPriceTierForBilling(*stored, "resolution", "image", ModelRequestIntent{Capability: "image", Options: map[string]any{"imageResolution": "4k"}}); err == nil {
		t.Fatal("mismatched billing parameters accepted")
	}
}

func TestImageParametersCustomChannelRejectsForgedOrOutOfRangeValues(t *testing.T) {
	profile := DefaultModelCapabilityConfigForModel("gemini-image", "opaque-model")
	enabled, minimum, maximum := true, 0.0, 2.0
	profile.Image.Parameters = []protocol.ImageParameter{{Name: "temperature", Enabled: &enabled, Min: &minimum, Max: &maximum}}
	svc := &Service{}
	for _, values := range []map[string]any{{"temperature": 3}, {"providerSecret": "value"}, {"temperature": []any{1}}} {
		input := map[string]any{"mode": "image", "config": map[string]any{"interfaceType": "gemini-image", "model": "opaque-model", "capabilityConfig": profile, "imageParameters": values}}
		if err := svc.ValidateTaskCapability(input); err == nil {
			t.Fatalf("invalid values accepted: %#v", values)
		}
	}
}

func TestImageParametersDeclaredResolutionNamesAndPixelsAreNotFixedTiers(t *testing.T) {
	profile := DefaultModelCapabilityConfigForModel("opaque-provider", "opaque-model")
	profile.Image.Parameters = []protocol.ImageParameter{
		{Name: "size", Label: "Frame", Type: "string", Values: []any{"2:1"}, Default: "2:1", Binding: "aspectRatio", Encoding: "pixels"},
		{Name: "imageResolution", Label: "Resolution", Type: "string", Values: []any{"panorama"}, Default: "panorama", Binding: "resolution"},
	}
	profile.Image.Size.Presets = []ImageSizePreset{{Tier: "panorama", Ratio: "2:1", Width: 8192, Height: 4096, Size: "8192x4096"}}
	if err := projectImageParameters(profile.Image); err != nil {
		t.Fatal(err)
	}
	if err := validateImageCapabilityConfig(profile.Image); err != nil {
		t.Fatal(err)
	}
	config := providerConfig{InterfaceType: "opaque-provider", ImageParameters: map[string]any{"size": "2:1", "imageResolution": "panorama"}}
	if err := applyImageParameterValues(&config, profile.Image); err != nil {
		t.Fatal(err)
	}
	if config.Size != "8192x4096" || config.ImageParameters["size"] != "2:1" {
		t.Fatalf("pixel mapping = %#v", config)
	}
}

func TestImageParametersSaveDifferentRatiosPerResolution(t *testing.T) {
	profile := DefaultModelCapabilityConfigForModel("opaque-provider", "opaque-model")
	profile.Image.Parameters = []protocol.ImageParameter{
		{Name: "size", Label: "Frame", Type: "string", Values: []any{"1:1", "16:9"}, Default: "1:1", Binding: "aspectRatio", Encoding: "pixels"},
		{Name: "imageResolution", Label: "Resolution", Type: "string", Values: []any{"1k", "2k"}, Default: "1k", Binding: "resolution"},
	}
	profile.Image.Size.Presets = []ImageSizePreset{
		{Tier: "1k", Ratio: "1:1", Width: 1024, Height: 1024, Size: "1024x1024"},
		{Tier: "2k", Ratio: "16:9", Width: 2560, Height: 1440, Size: "2560x1440"},
	}
	if err := projectImageParameters(profile.Image); err != nil {
		t.Fatal(err)
	}
	if err := validateImageSizePresetRequirement("image", "opaque-provider", profile); err != nil {
		t.Fatal(err)
	}
	if err := validateImagePresetSelection(profile.Image, "2k", "1:1"); err == nil {
		t.Fatal("unsupported combination accepted")
	}
	if got := resolveImageTaskSize(profile.Image, "opaque-provider", "16:9", "2k"); got != "2560x1440" {
		t.Fatal(got)
	}
	profile.Image.Size.Presets = profile.Image.Size.Presets[:1]
	if err := validateImageSizePresetRequirement("image", "opaque-provider", profile); err == nil {
		t.Fatal("unmapped ratio accepted")
	}
}

func TestImageParametersFreePixelEncodingReachesAdapterParameters(t *testing.T) {
	profile := DefaultModelCapabilityConfigForModel("opaque-provider", "opaque-model")
	profile.Image.Parameters = []protocol.ImageParameter{{Name: "size", Label: "Size", Type: "string", Default: "1024x1024", Binding: "aspectRatio", Encoding: "pixels"}}
	profile.Image.Size.Presets = []ImageSizePreset{{Tier: "1k", Ratio: "16:9", Width: 1824, Height: 1024, Size: "1824x1024"}}
	if err := projectImageParameters(profile.Image); err != nil {
		t.Fatal(err)
	}
	config := providerConfig{InterfaceType: "opaque-provider", Size: "1824x1024", ImageParameters: map[string]any{"size": "16:9"}}
	if err := applyImageParameterValues(&config, profile.Image); err != nil {
		t.Fatal(err)
	}
	if config.Size != "1824x1024" || config.ImageParameters["size"] != config.Size {
		t.Fatalf("adapter parameters differ from encoded size: %#v", config)
	}
}

func TestImageParametersUnboundedQualityUsesDeclaredContract(t *testing.T) {
	profile := DefaultModelCapabilityConfigForModel("opaque-provider", "opaque-model")
	profile.Image.Parameters = []protocol.ImageParameter{{Name: "quality", Label: "Quality", Type: "string", Default: "custom", Binding: "quality"}}
	if err := projectImageParameters(profile.Image); err != nil {
		t.Fatal(err)
	}
	input := canvasGenerationInput{Config: providerConfig{Quality: "custom", ImageParameters: map[string]any{"quality": "custom"}}}
	if err := validateImageTask(profile.Image, input); err != nil {
		t.Fatalf("unbounded quality rejected: %v", err)
	}
	profile.Image.Parameters[0].Values = []any{"standard"}
	if err := validateImageTask(profile.Image, input); err == nil {
		t.Fatal("declared quality restrictions ignored")
	}
}

func TestImageParametersPixelSelectionKeepsExactSizeWithoutResolution(t *testing.T) {
	profile := DefaultModelCapabilityConfigForModel("opaque-provider", "opaque-model")
	profile.Image.Parameters = []protocol.ImageParameter{{Name: "size", Label: "Size", Type: "string", Values: []any{"1024x1024", "2048x2048"}, Default: "1024x1024", Binding: "aspectRatio", Encoding: "pixels"}}
	profile.Image.Size.Presets = []ImageSizePreset{{Tier: "1k", Ratio: "1:1", Width: 1024, Height: 1024, Size: "1024x1024"}, {Tier: "2k", Ratio: "1:1", Width: 2048, Height: 2048, Size: "2048x2048"}}
	if err := projectImageParameters(profile.Image); err != nil {
		t.Fatal(err)
	}
	spec, err := CapabilitySpecFromModelCapabilityConfig(profile, "image")
	if err != nil || spec.ImageSize == nil || len(spec.ImageSize.Presets) != 2 {
		t.Fatalf("pixel-only public projection lost configured groups: %#v %v", spec.ImageSize, err)
	}
	config := providerConfig{InterfaceType: "opaque-provider", Size: "2048x2048", ImageParameters: map[string]any{"size": "2048x2048"}}
	if err := applyImageParameterValues(&config, profile.Image); err != nil {
		t.Fatal(err)
	}
	if config.Size != "2048x2048" || config.ImageResolution != "" || config.Quality != "" {
		t.Fatalf("unexpected encoding: %#v", config)
	}
}

func TestImageParametersMixedSizesWithoutResolution(t *testing.T) {
	for _, size := range []string{"1:1", "1024x1024", "2048x2048"} {
		t.Run(size, func(t *testing.T) {
			profile := DefaultModelCapabilityConfigForModel("opaque-provider", "opaque-model").Image
			profile.Parameters = []protocol.ImageParameter{
				{Name: "size", Label: "Size", Type: "string", Values: []any{"1:1", "1024x1024", "2048x2048"}, Default: "1:1", Binding: "aspectRatio", Encoding: "pixels"},
				{Name: "quality", Label: "Quality", Type: "string", Values: []any{"auto", "high"}, Default: "auto", Binding: "quality"},
			}
			profile.Size.DefaultTier = "1k"
			profile.Size.Presets = []ImageSizePreset{{Tier: "1k", Ratio: "1:1", Size: "1024x1024", Width: 1024, Height: 1024}, {Tier: "2k", Ratio: "1:1", Size: "2048x2048", Width: 2048, Height: 2048}}
			if err := projectImageParameters(profile); err != nil {
				t.Fatal(err)
			}
			input := canvasGenerationInput{Config: providerConfig{Size: size, Quality: "high"}}
			if err := validateImageTaskWithResolvedSize(map[string]any{}, &input, profile); err != nil {
				t.Fatal(err)
			}
			want := size
			if size == "1:1" {
				want = "1024x1024"
			}
			if input.Config.Size != want || input.Config.Quality != "high" || input.Config.ImageResolution != "" {
				t.Fatalf("wrong outbound: %#v", input.Config)
			}
			// Worker revalidation must preserve the admitted pixels and billing inputs.
			if err := validateImageTaskWithResolvedSize(map[string]any{}, &input, profile); err != nil {
				t.Fatal(err)
			}
			if input.Config.Size != want {
				t.Fatal(input.Config.Size)
			}
		})
	}
}

func TestImageParametersRatioUsesDeclaredPixels(t *testing.T) {
	for _, tc := range []struct{ ratio, initial, want string }{
		{"1:1", "2048x2048", "2048x2048"},
		{"1:1", "1536x1024", "1024x1024"},
		{"2:2", "2048x2048", "2048x2048"},
		{"16:9", "1024x1024", ""},
	} {
		t.Run(tc.ratio+tc.initial, func(t *testing.T) {
			profile := DefaultModelCapabilityConfigForModel("opaque-provider", "opaque-model").Image
			profile.Parameters = []protocol.ImageParameter{{Name: "size", Label: "Size", Type: "string", Values: []any{"2048x2048", "1536x1024", "1024x1024"}, Default: tc.initial, Binding: "aspectRatio", Encoding: "pixels"}}
			profile.Size.Presets = nil
			if err := projectImageParameters(profile); err != nil {
				t.Fatal(err)
			}
			input := canvasGenerationInput{Config: providerConfig{Size: tc.ratio}}
			err := validateImageTaskWithResolvedSize(map[string]any{}, &input, profile)
			if tc.want == "" {
				if err == nil {
					t.Fatal("unsupported ratio silently changed")
				}
				return
			}
			if err != nil {
				t.Fatal(err)
			}
			if input.Config.Size != tc.want || input.Config.ImageParameters["size"] != tc.want {
				t.Fatalf("wrong selection: %#v", input.Config)
			}
		})
	}
}

func TestImageParametersMixedSizesWithoutPresets(t *testing.T) {
	profile := DefaultModelCapabilityConfigForModel("opaque-provider", "opaque-model").Image
	profile.Parameters = []protocol.ImageParameter{{Name: "size", Label: "Size", Type: "string", Values: []any{"1:1", "1024x1024", "2048x2048"}, Default: "1:1", Binding: "aspectRatio", Encoding: "pixels"}}
	profile.Size.Presets = nil
	if err := projectImageParameters(profile); err != nil {
		t.Fatal(err)
	}
	input := canvasGenerationInput{Config: providerConfig{Size: "1:1"}}
	if err := validateImageTaskWithResolvedSize(map[string]any{}, &input, profile); err != nil {
		t.Fatal(err)
	}
	if input.Config.Size != "1024x1024" || input.Config.ImageParameters["size"] != "1024x1024" {
		t.Fatalf("wrong outbound and quote selection: %#v", input.Config)
	}
}

func TestImageParametersExplicitResolutionStillRestrictsPixels(t *testing.T) {
	profile := DefaultModelCapabilityConfigForModel("opaque-provider", "opaque-model").Image
	profile.Parameters = []protocol.ImageParameter{
		{Name: "size", Label: "Size", Type: "string", Values: []any{"1:1", "1024x1024", "2048x2048"}, Default: "1:1", Binding: "aspectRatio", Encoding: "pixels"},
		{Name: "imageResolution", Label: "Resolution", Type: "string", Values: []any{"1k", "2k"}, Default: "1k", Binding: "resolution"},
	}
	profile.Size.Presets = []ImageSizePreset{{Tier: "1k", Ratio: "1:1", Size: "1024x1024", Width: 1024, Height: 1024}, {Tier: "2k", Ratio: "1:1", Size: "2048x2048", Width: 2048, Height: 2048}}
	if err := projectImageParameters(profile); err != nil {
		t.Fatal(err)
	}
	input := canvasGenerationInput{Config: providerConfig{Size: "2048x2048", ImageResolution: "1k"}}
	if err := validateImageTaskWithResolvedSize(map[string]any{}, &input, profile); err == nil {
		t.Fatal("2k pixels admitted with 1k billing tier")
	}
}

func TestImageParametersDisabledResolutionUsesDefaultAndPreservesGroups(t *testing.T) {
	profile := DefaultModelCapabilityConfigForModel("opaque-provider", "opaque-model")
	disabled := false
	profile.Image.Parameters = []protocol.ImageParameter{
		{Name: "size", Label: "Frame", Type: "string", Values: []any{"1:1"}, Default: "1:1", Binding: "aspectRatio", Encoding: "pixels"},
		{Name: "imageResolution", Label: "Resolution", Type: "string", Values: []any{"1k", "2k"}, Default: "2k", Binding: "resolution", Enabled: &disabled},
	}
	profile.Image.Size.DefaultTier = "2k"
	profile.Image.Size.Presets = []ImageSizePreset{{Tier: "1k", Ratio: "1:1", Width: 1024, Height: 1024, Size: "1024x1024"}, {Tier: "2k", Ratio: "1:1", Width: 2048, Height: 2048, Size: "2048x2048"}}
	encoded, err := json.Marshal(profile)
	if err != nil {
		t.Fatal(err)
	}
	var reopened ModelCapabilityConfig
	if err := json.Unmarshal(encoded, &reopened); err != nil {
		t.Fatal(err)
	}
	if err := projectImageParameters(reopened.Image); err != nil {
		t.Fatal(err)
	}
	if err := validateImageSizePresetRequirement("image", "opaque-provider", &reopened); err != nil {
		t.Fatal(err)
	}
	config := providerConfig{InterfaceType: "opaque-provider", Size: "1:1"}
	if err := applyImageParameterValues(&config, reopened.Image); err != nil {
		t.Fatal(err)
	}
	if config.Size != "2048x2048" || config.ImageResolution != "" {
		t.Fatalf("disabled resolution changed output: %#v", config)
	}
	if len(reopened.Image.Size.Presets) != 2 || len(activeImageSizePresets(reopened.Image)) != 1 {
		t.Fatal("stored and active presets not separated")
	}
	reopened.Image.Parameters[1].Enabled = nil
	if err := projectImageParameters(reopened.Image); err != nil {
		t.Fatal(err)
	}
	if len(activeImageSizePresets(reopened.Image)) != 2 {
		t.Fatal("enabling lost presets")
	}
}

func TestImageParametersDisabledResolutionRejectsAmbiguousPixels(t *testing.T) {
	profile := DefaultModelCapabilityConfigForModel("opaque-provider", "opaque-model")
	profile.Image.Parameters = []protocol.ImageParameter{{Name: "size", Label: "Frame", Type: "string", Values: []any{"1:1"}, Default: "1:1", Binding: "aspectRatio", Encoding: "pixels"}}
	profile.Image.Size.Presets = []ImageSizePreset{{Tier: "1k", Ratio: "1:1", Width: 1024, Height: 1024, Size: "1024x1024"}, {Tier: "2k", Ratio: "1:1", Width: 2048, Height: 2048, Size: "2048x2048"}}
	if err := projectImageParameters(profile.Image); err != nil {
		t.Fatal(err)
	}
	if err := validateImageSizePresetRequirement("image", "opaque-provider", profile); err == nil {
		t.Fatal("ambiguous pixels accepted")
	}
	config := providerConfig{InterfaceType: "opaque-provider", Size: "1:1"}
	if err := applyImageParameterValues(&config, profile.Image); err == nil {
		t.Fatal("runtime selected first preset")
	}
}
