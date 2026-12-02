export interface LightroomPreset {
  name: string;
  // Keys and values come straight from the preset file; every reader validates (asNumber, Array.isArray).
  settings: Record<string, unknown>;
}
