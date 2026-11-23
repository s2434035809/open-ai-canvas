package app

import "testing"

func TestGenerationPromptRequiredAllowsElevenLabsSTSAudioOnlyInput(t *testing.T) {
	input := canvasGenerationInput{
		Mode: "audio",
		Config: providerConfig{
			InterfaceType: "elevenlabs-sts",
		},
		ReferenceAudios: []providerMedia{{StorageKey: "resource:voice-sample"}},
	}
	if generationPromptRequired(input) {
		t.Fatal("ElevenLabs STS with a reference audio should allow an empty prompt")
	}
}

func TestGenerationPromptRequiredRejectsInvalidElevenLabsSTSAudioOnlyInput(t *testing.T) {
	for _, test := range []struct {
		name   string
		mutate func(*canvasGenerationInput)
	}{
		{
			name: "missing reference audio",
			mutate: func(input *canvasGenerationInput) {
				input.ReferenceAudios = nil
			},
		},
		{
			name: "blank reference audio",
			mutate: func(input *canvasGenerationInput) {
				input.ReferenceAudios = []providerMedia{{Name: "empty.mp3"}}
			},
		},
		{
			name: "wrong audio protocol",
			mutate: func(input *canvasGenerationInput) {
				input.Config.InterfaceType = "elevenlabs-tts"
			},
		},
	} {
		t.Run(test.name, func(t *testing.T) {
			input := canvasGenerationInput{
				Mode: "audio",
				Config: providerConfig{
					InterfaceType: "elevenlabs-sts",
				},
				ReferenceAudios: []providerMedia{{URL: "https://example.test/voice.mp3"}},
			}
			test.mutate(&input)
			if !generationPromptRequired(input) {
				t.Fatal("empty prompt should be rejected for invalid STS input")
			}
		})
	}
}

func TestGenerationPromptRequiredKeepsTextRequirementForOtherAudio(t *testing.T) {
	input := canvasGenerationInput{
		Mode: "audio",
		Config: providerConfig{
			InterfaceType: "openai-audio",
		},
		ReferenceAudios: []providerMedia{{URL: "https://example.test/voice.mp3"}},
	}
	if !generationPromptRequired(input) {
		t.Fatal("ordinary TTS must retain the nonempty prompt requirement")
	}
}
