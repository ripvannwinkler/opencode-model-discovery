# opencode-model-discovery

Auto-discover models from a local OpenAI-compatible API gateway (e.g. a
[llama.cpp](https://github.com/ggerganov/llama.cpp) server running in router
mode, LiteLLM, vLLM, LM Studio, …) and inject them into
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
plugin regenerates it:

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
    }
  }
}
```

See `opencode.example.json`. Any models you *do* define manually are preserved
and take precedence over discovered ones (useful for pinning names/limits).

## Verify

```sh
opencode models llama-local
```

You should see every model currently exposed by the gateway, with context
limits matching the server presets (parsed from each model's `--ctx-size`).

## Customize

| Setting | Location |
|---|---|
| Gateway URL | `GATEWAY` constant at the top of the plugin |
| Default output token limit | `DEFAULT_OUTPUT` constant (32768) |
| Provider ID | `config.provider["llama-local"]` key in the plugin |

## How it works

1. On startup, opencode initializes plugins before reading `cfg.provider`.
2. The plugin's `config` hook fetches `GET {GATEWAY}/models`.
3. For llama.cpp router mode, `--ctx-size` is parsed from each model's
   `status.args` so `limit.context` matches the preset.
4. The provider entry is merged into the config (`{ ...discovered,
   ...existing.models }` — existing models win).
5. If the gateway is unreachable, the config is left untouched and opencode
   falls back to whatever static models are configured.

## Troubleshooting

- `Provider not found: llama-local` → the plugin isn't loading. Check the
  filename/location and that the module exports `LlamaRouterDiscovery`.
- No models listed but the gateway is up → confirm `curl
  http://127.0.0.1:8080/v1/models` returns a JSON `data` array.
