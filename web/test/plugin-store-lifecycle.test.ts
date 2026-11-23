import { afterEach, expect, test } from "bun:test";

import { DESIGN_STUDIO_PLUGIN_ID } from "../src/lib/plugins/design-studio-registry";
import type { PluginManifest } from "../src/lib/plugins/plugin-types";
import type { PluginState } from "../src/services/api/plugins";
import { usePluginStore } from "../src/stores/use-plugin-store";

const initialState = usePluginStore.getState();

afterEach(() => {
    usePluginStore.setState(initialState);
});

function manifest(id: string): PluginManifest {
    return {
        apiVersion: "yingce.plugin/v1",
        id,
        name: id,
        version: "1.0.0",
        description: "Application lifecycle fixture",
        permissions: [],
        contributes: {},
    };
}

function enabledState(pluginId: string): PluginState {
    return {
        pluginId,
        platformAvailable: true,
        userEnabled: true,
        userConfigured: true,
        effectiveEnabled: true,
        canToggle: true,
        canConfigure: false,
    };
}

test("uninstall clears the removed installation and admission state without touching other plugins", () => {
    const otherPluginId = "eagle-asset-connector";
    const store = usePluginStore.getState();
    store.ensurePlugin(manifest(DESIGN_STUDIO_PLUGIN_ID));
    store.ensurePlugin(manifest(otherPluginId));
    store.setEnabled(DESIGN_STUDIO_PLUGIN_ID, true);
    store.setEnabled(otherPluginId, true);
    store.setRuntimeStatuses({ [DESIGN_STUDIO_PLUGIN_ID]: "enabled", [otherPluginId]: "enabled" });
    store.setPluginStates({ [DESIGN_STUDIO_PLUGIN_ID]: enabledState(DESIGN_STUDIO_PLUGIN_ID), [otherPluginId]: enabledState(otherPluginId) });

    store.removePlugin(DESIGN_STUDIO_PLUGIN_ID);

    const removed = usePluginStore.getState();
    expect(removed.installations.some((plugin) => plugin.manifest.id === DESIGN_STUDIO_PLUGIN_ID)).toBe(false);
    expect(removed.runtimeStatuses[DESIGN_STUDIO_PLUGIN_ID]).toBeUndefined();
    expect(removed.pluginStates[DESIGN_STUDIO_PLUGIN_ID]).toBeUndefined();
    expect(removed.installations.find((plugin) => plugin.manifest.id === otherPluginId)?.enabled).toBe(true);
    expect(removed.runtimeStatuses[otherPluginId]).toBe("enabled");
    expect(removed.pluginStates[otherPluginId]?.effectiveEnabled).toBe(true);

    removed.ensurePlugin(manifest(DESIGN_STUDIO_PLUGIN_ID));
    expect(usePluginStore.getState().installations.find((plugin) => plugin.manifest.id === DESIGN_STUDIO_PLUGIN_ID)?.enabled).toBe(false);
    expect(usePluginStore.getState().pluginStates[DESIGN_STUDIO_PLUGIN_ID]).toBeUndefined();
});
