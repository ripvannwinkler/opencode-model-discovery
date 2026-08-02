# opencode-model-discovery

Auto-discover models from one or more local OpenAI-compatible API gateways
(e.g. a [llama.cpp](https://github.com/ggerganov/llama.cpp) server running in
router mode, LiteLLM, vLLM, LM Studio, …) and inject them into
[opencode](https://opencode.ai) at startup — no hand-maintained model list.

Verified against opencode **1.18.11**.

## Why a plugin?

opencode has **no native model auto-discovery for custom providers**:

- An empty/absent `models` map on a custom provider causes the provider to be
  silently dropped (`Provider not found`) — opencode never calls the gateway's
  `/v1/models` endpoint for you.
- The plugin API's `provider.models` hook only fires for providers that are
  already in opencode's models.dev catalog, so it cannot help a custom local
  gateway.
- The plugin `config` hook, however, runs **before** opencode reads
  `cfg.provider`. It can fetch `GET {gateway}/models`, build the model list,
  and inject the provider + models into the config. This is what this plugin
  does, on every startup.

## Install

Make the plugin available in your global plugin directory. A **symlink** keeps
the installed plugin in sync with this repo (git pull → next startup):

```powershell
# symlink (elevated PowerShell, or with Windows Developer Mode enabled)
New-Item -ItemType SymbolicLink `
  -Path "$env:USERPROFILE\.config\opencode\plugins\llama-router-discovery.js" `
  -Target "<path-to-repo>\plugin\llama-router-discovery.js"
```

or simply copy it (works without admin, but can drift from the repo):

```powershell
Copy-Item plugin/llama-router-discovery.js "$env:USERPROFILE\.config\opencode\plugins\"
```

Use `.opencode/plugins/` inside a project instead to scope the plugin to that
project.

## Configure

Your `opencode.json` keeps the provider — just drop the `models` block, the
plugin regenerates it. Gateways that require a key get it via `options.apiKey`
(also used by opencode itself for the provider's requests):

```json
{
  "$schema": "https://opencode.ai/config.json",
  "provider": {
    "llama-local": {
      "name": "llama.cpp (local)",
      "npm": "@ai-sdk/openai-compatible",
      "options": {
        "baseURL": "http://127.0.0.1:8080/v1"
      }
    },
    "local-router": {
      "name": "Local Router",
      "npm": "@ai-sdk/openai-compatible",
      "options": {
        "baseURL": "http://127.0.0.1:3625/v1",
        "apiKey": "sk-your-local-router-key"
      }
    }
  }
}
```

See `opencode.example.json`. Any models you *do* define manually are preserved
and take precedence over discovered ones (useful for pinning names/limits).
To hide a discovered model, use the provider's `blacklist` in opencode.json.

## Verify

```sh
opencode models llama-local
opencode models local-router
```

You should see every model currently exposed by each gateway, with context
limits parsed per gateway strategy (see below).

## Customize

Edit the `GATEWAYS` array at the top of the plugin — one entry per gateway:

| Setting | Meaning |
|---|---|
| `providerID` | opencode provider ID (`config.provider[...]` key) |
| `name` | display name used when the provider isn't in opencode.json yet |
| `baseURL` | gateway base URL, e.g. `http://127.0.0.1:3625/v1` |
| `context` | context-size parser: `"llamacpp-args"` or `"context-window"` |
| `apiKeyEnv` | optional env var fallback when `options.apiKey` isn't set |

Other constants: `MODEL_NAMES` (friendly picker names keyed by model ID) and
`DEFAULT_OUTPUT` (default output token limit, 32768). API keys are never
hardcoded — they come from `options.apiKey` in your config or `apiKeyEnv`.

## How it works

1. On startup, opencode initializes plugins before reading `cfg.provider`.
2. For each gateway, the plugin's `config` hook fetches `GET {baseURL}/models`
   (with a `Bearer` token when a key is configured).
3. Context size is parsed per gateway strategy:
   - `"llamacpp-args"` — llama.cpp router mode: `--ctx-size` from each
     model's `status.args`, matching the preset on disk.
   - `"context-window"` — generic OpenAI-compatible: the `context_window`
     field (values of 0 are treated as unknown and omitted).
4. Each provider entry is merged into the config (`{ ...discovered,
   ...existing.models }` — existing models win).
5. If a gateway is unreachable, its config entry is left untouched and
   opencode falls back to whatever static models are configured.

## Troubleshooting

- `Provider not found: <id>` → the plugin isn't loading. Check the
  filename/location and that the module exports `LlamaRouterDiscovery`.
- No models listed but the gateway is up → confirm `curl -H "Authorization:
  Bearer <key>" http://127.0.0.1:3625/v1/models` returns a JSON `data` array.
- Gateway requires a key but models aren't discovered → set `options.apiKey`
  in opencode.json (or the gateway's `apiKeyEnv` variable).
