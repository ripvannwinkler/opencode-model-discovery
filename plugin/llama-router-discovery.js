// llama-router-discovery.js
// Auto-discovers models from local OpenAI-compatible gateways and injects them
// into opencode's provider config.
//
// Repo: https://github.com/<you>/opencode-model-discovery
//
// Why a plugin?
//   opencode has no native model auto-discovery for custom providers (as of
//   1.18.11): an empty/absent `models` map causes the provider to be silently
//   dropped. The plugin API's `provider.models` hook only fires for providers
//   already present in opencode's models.dev catalog, so it cannot be used for
//   a custom gateway. The `config` hook, however, runs *before* opencode reads
//   cfg.provider and CAN inject the provider plus freshly discovered model
//   lists on every startup.
//
// Behavior:
//   - For every gateway in GATEWAYS, fetches GET {baseURL}/models and builds a
//     model map keyed by model ID.
//   - Context size is parsed per gateway strategy:
//       "llamacpp-args"   llama.cpp router mode — --ctx-size in status.args
//       "context-window"  generic OpenAI-compatible — context_window field
//   - API keys are read from the provider's config options.apiKey (or the
//     optional apiKeyEnv environment variable). Keys are never hardcoded.
//   - Merges with existing opencode.json provider entries: config-defined
//     models (names/limits) win; discovered models fill in the gaps.
//   - If a gateway is unreachable, its config entry is left untouched.

const DEFAULT_OUTPUT = 32768

// Optional friendly display names keyed by gateway model ID. Entries here
// override the raw ID in the model picker; unlisted models use their ID.
const MODEL_NAMES = {
  "Qwen3.6-27B-NVFP4-pi-tune": "Qwen3.6 27B (NVFP4 pi-tune, MTP)",
  "Qwen3.6-35B-A3B-UD-Q4_K_XL_MTP": "Qwen3.6 35B A3B (UD-Q4_K_XL, MTP)",
  "Gemma-4-26B-A4B-it-QAT": "Gemma 4 26B A4B it (QAT)",
  "Gemma-3-27B-it-abliterated": "Gemma 3 27B it (abliterated, vision)",
}

// One entry per local gateway. `context` selects how context size is parsed
// from that gateway's /v1/models response.
const GATEWAYS = [
  {
    providerID: "llama-local",
    name: "llama.cpp (local)",
    baseURL: "http://127.0.0.1:8080/v1",
    context: "llamacpp-args",
  },
  {
    providerID: "local-router",
    name: "Local Router",
    baseURL: "http://127.0.0.1:3625/v1",
    context: "context-window",
    // env var fallback when options.apiKey isn't set in opencode.json
    apiKeyEnv: "LOCAL_ROUTER_API_KEY",
  },
]

export const LlamaRouterDiscovery = async () => {
  return {
    config: async (config) => {
      config.provider = config.provider ?? {}

      for (const gw of GATEWAYS) {
        const existing = config.provider[gw.providerID] ?? {}
        const apiKey = existing.options?.apiKey ?? (gw.apiKeyEnv ? process.env[gw.apiKeyEnv] : undefined)

        let discovered = {}
        try {
          const res = await fetch(`${gw.baseURL}/models`, {
            headers: apiKey ? { Authorization: `Bearer ${apiKey}` } : {},
            signal: AbortSignal.timeout(5000),
          })
          if (res.ok) {
            const { data } = await res.json()
            for (const m of data ?? []) {
              const context =
                gw.context === "context-window" ? windowFromModel(m) : ctxSizeFromArgs(m.status?.args)
              discovered[m.id] = {
                name: MODEL_NAMES[m.id] ?? m.id,
                ...(context ? { limit: { context, output: DEFAULT_OUTPUT } } : {}),
              }
            }
          }
        } catch {
          // gateway unreachable — leave config untouched
        }
        if (Object.keys(discovered).length === 0) continue

        config.provider[gw.providerID] = {
          name: existing.name ?? gw.name,
          npm: existing.npm ?? "@ai-sdk/openai-compatible",
          options: existing.options ?? { baseURL: gw.baseURL },
          models: { ...discovered, ...existing.models },
        }
      }
    },
  }
}

// llama.cpp router mode: --ctx-size in the per-model status.args array.
function ctxSizeFromArgs(args) {
  if (!Array.isArray(args)) return undefined
  const i = args.indexOf("--ctx-size")
  if (i === -1) return undefined
  const n = Number(args[i + 1])
  return Number.isFinite(n) && n > 0 ? n : undefined
}

// Generic OpenAI-compatible: the context_window field (0 means unknown).
function windowFromModel(m) {
  const n = Number(m.context_window)
  return Number.isFinite(n) && n > 0 ? n : undefined
}
