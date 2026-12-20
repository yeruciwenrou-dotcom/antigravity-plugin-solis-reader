# What happens to your text?

[Home](../README.md) · [简体中文](PRIVACY.zh-CN.md) · [Voice setup](VOICES.md) · [Help](HELP.md)

**To read a private document with a system voice**, select **Preferences → Local**, turn off **Auto-read new replies** and save. Your computer generates the audio. Antigravity and its agents still handle the chat under their own data policies.

## What the plugin can access

Solis Reader runs a Python service on your computer. It reads saved Antigravity chats to show past replies, retrieves notes and manages audio. Antigravity tells the plugin which chat is active when a session starts, before a model call and when the agent stops. On a shared or remote computer, others with access to these files can also read them.

You can use Solis Reader without a separate account or permission to use the microphone, record the screen or control other apps. Solis Reader has no ads or usage tracking.

## When a network service is involved

When you use a cloud voice, Solis Reader sends text directly to your chosen provider, who may charge for usage.

| Action | What happens |
| --- | --- |
| Play a built-in recording | The bundled clip plays locally. No text is sent to a speech provider. |
| Preview a cloud voice in provider settings | The selected endpoint receives a sample and the synthesis settings. |
| Play, auto-read or fill missing audio for export | The provider receives the text and voice settings. The reader may send the next passage ahead of time. Requests already sent may incur charges even if you pause. |
| Replay cached audio | A matching clip can play locally. Changing the voice or missing clips may require a new request. |
| Use a custom endpoint | The configured server receives the request and may forward it. Check the address and operator. |
| Open a benefits link | Your browser opens the provider’s site, where you can check your balance or claim credits. |

Google Gemini, Alibaba Cloud Model Studio, OpenAI and ElevenLabs each use your own API key. Before reading sensitive text aloud, check your provider’s data terms and rates. For example, [Gemini API data policies](https://aistudio.google.com/docs/terms) vary by service and region.

## Sharing

- Uncheck **Also add to chat** before you **Save** to keep the note on your computer. An authorized agent can retrieve notes. **Draft** shows notes for the current reply. **All** can include other chats.
- When you choose **Add to chat**, Antigravity receives a draft that can include the quote, nearby text, comment, chat title and a local path to a sketch. You can edit the draft before sending it. **Copy Notes** uses the clipboard. A clipboard manager can keep a copy.
- Sketches are local PNG files. Check the preview first. A local path can reveal your username. An agent needs file access on that computer to open the image. Deleting the note removes the corresponding local PNG. Copies already shared may remain.

## Local files

Antigravity sets the data folder in `PLUGIN_DATA`. On desktop, it’s usually `~/.gemini/antigravity/plugin_data/solis-reader/`. Check the folder on your computer before you back up or delete files.

- **Keys and preferences** — keys saved in the panel are **plain text** in `config.json`. On macOS and Linux, the plugin gives only the file owner read and write access. For official services, you can [set an environment variable](VOICES.md#enter-and-store-your-api-key) instead. Keep configuration files, environment details and backups private.
- **History and notes** — bookmarks, current-session references, notes and internal Markdown copies can identify a chat. The sketches live in `notes_markdown/sketches/`. An optional external Markdown mirror records that a sketch exists. The image stays with the local notebook.
- **Conversation index and diagnostics** — `conv_index_cache.json` can contain paths, chat IDs and text from the first prompt. Hook errors may leave local paths in `hook_debug.log`. Keep both files private.
- **Audio** — cached passages use disk space. The default is uncapped. In Preferences you can limit or clear the cache. Exports, mirrors, backups and files outside the plugin directory are managed separately.
- **Optional folders** — restrict the gallery and music folders to content you want the plugin to open. A shared or cloud-synced folder follows its own sharing rules.

You can ask your agent to change voices, check cache usage or clear cached audio. Your provider may charge to generate the same audio again. Set custom endpoints, listening mode and auto-read in the panel.

After [uninstalling](INSTALL.md#updates-and-removal), check which personal files you want to keep or remove. [Report security issues privately](../SECURITY.md).
