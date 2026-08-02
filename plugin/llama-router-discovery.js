// llama-router-discovery.js
// Auto-discovers models from a local OpenAI-compatible gateway (e.g. llama.cpp
// router mode) and injects them into opencode's provider config.
//
// Repo: https://github.com/<you>/opencode-model-discovery
//
// Why a plugin?
//   opencode has no native model auto-discovery for custom providers (as of
//   1.18.11): an empty/absent `models` map causes the provider to be silently
//   dropped. The plugin API's `provider.models` hook only fires for providers
//   already present in opencode's models.dev catalog, so it cannot be used for
//   a custom gateway. The `config` hook, however, runs *before* opencode reads
//   cfg.provider and CAN inject the provider plus a freshly discovered model
//   list on every startup.
//
// Behavior:
//   - Fetches GET {gateway}/models and builds a model map keyed by model ID.
//   - For llama.cpp router mode, parses `--ctx-size` from each model's
//     status.args so the context limit matches the preset on disk.
//   - Merges with your existing opencode.json provider entry: config-defined
//     models (names/limits) win; discovered models fill in the gaps.
//   - If the gateway is unreachable, leaves the config untouched so opencode
//     still shows whatever static models are configured.

const GATEWAY = "http://127.0.0.1:8080/v1"
const DEFAULT_OUTPUT = 32768

// Optional friendly display names keyed by gateway model ID. Entries here
// override the raw ID in the model picker; unlisted models use their ID.
const MODEL_NAMES = {
  "Qwen3.6-27B-NVFP4-pi-tune": "Qwen3.6 27B (NVFP4 pi-tune, MTP)",
  "Qwen3.6-35B-A3B-UD-Q4_K_XL_MTP": "Qwen3.6 35B A3B (UD-Q4_K_XL, MTP)",
  "Gemma-4-26B-A4B-it-QAT": "Gemma 4 26B A4B it (QAT)",
  "Gemma-3-27B-it-abliterated": "Gemma 3 27B it (abliterated, vision)",
}

export const LlamaRouterDiscovery = async () => {
  return {
    config: async (config) => {
      config.provider = config.provider ?? {}

      let discovered = {}
      try {
        const res = await fetch(`${GATEWAY}/models`, {
          signal: AbortSignal.timeout(5000),
        })
        if (res.ok) {
          const { data } = await res.json()
          for (const m of data ?? []) {
            const context = ctxSizeFromArgs(m.status?.args)
            discovered[m.id] = {
              name: MODEL_NAMES[m.id] ?? m.id,
              ...(context ? { limit: { context, output: DEFAULT_OUTPUT } } : {}),
            }
          }
        }
      } catch {
        // gateway unreachable — leave config untouched
      }
      if (Object.keys(discovered).length === 0) return

      const existing = config.provider["llama-local"] ?? {}
      config.provider["llama-local"] = {
        name: existing.name ?? "llama.cpp (local)",
        npm: existing.npm ?? "@ai-sdk/openai-compatible",
        options: existing.options ?? { baseURL: GATEWAY },
        models: { ...discovered, ...existing.models },
      }
    },
  }
}

function ctxSizeFromArgs(args) {
  if (!Array.isArray(args)) return undefined
  const i = args.indexOf("--ctx-size")
  if (i === -1) return undefined
  const n = Number(args[i + 1])
  return Number.isFinite(n) && n > 0 ? n : undefined
}
