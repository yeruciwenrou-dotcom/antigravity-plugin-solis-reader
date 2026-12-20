# Install Solis Reader

[Home](../README.md) · [简体中文](INSTALL.zh-CN.md) · [Read a reply](GUIDE.md) · [Troubleshooting](HELP.md)

Install on **macOS, Windows or Linux**. You’ll need the Antigravity desktop app with MCP Apps and Python 3.10 or later. Once it’s installed, you can [connect from your phone](#connect-from-your-phone).

## Install and set up with your agent

Copy this request into Antigravity.

```text
Use this guide to check my system and install Solis Reader. Keep my settings.
Verify that it starts, then open the voice samples. If the tools aren’t available in this chat yet, tell me how to reload the plugin or start a new chat. Don’t reinstall it or read my chats aloud.
https://github.com/yeruciwenrou-dotcom/antigravity-plugin-solis-reader/blob/main/skills/solis-reader/SKILL.md
```

Your agent needs access to the source and your computer. Already have the source archive? Unzip it and replace the URL in the request with the full local path to [SKILL.md](../skills/solis-reader/SKILL.md). Review any permission prompts.

Once installed, [try a voice and play a reply](#test-a-voice-and-play-a-reply). System voices and both recordings work without a key. To read your own replies with a cloud voice, [add your API key](VOICES.md). Your [agent can help you choose a voice](GUIDE.md#voice-setup-and-help-from-your-agent).

## Manual installation

You can install with one command if your terminal can run `agy` and Antigravity can find a compatible `python3`. On Windows, if you usually run `py` or `python`, [install from source](#from-source).

### From the command line

Run the [Antigravity install command](https://antigravity.google/docs/plugins/) in a terminal.

```sh
agy plugin install https://github.com/yeruciwenrou-dotcom/antigravity-plugin-solis-reader
```

Confirm that `solis-reader` is enabled in `agy plugin list`. Reopen Antigravity if needed, then open the panel and [play a recording](#test-a-voice-and-play-a-reply). If it is listed but will not open, [check startup](HELP.md#missing-plugin-or-empty-reader) before installing again.

### From source

Open the [repository](https://github.com/yeruciwenrou-dotcom/antigravity-plugin-solis-reader) and choose **Code → Download ZIP**. For a specific published version, use **Source code (zip)** on the [Releases page](https://github.com/yeruciwenrou-dotcom/antigravity-plugin-solis-reader/releases). Unzip it. Open a terminal inside the folder that contains both `plugin.json` and `tools/`. The commands below rebuild the panel, install it for this user and skip importing legacy settings, keys and notes.

**macOS or Linux**

```sh
python3 tools/install.py --check
python3 tools/install.py --no-migrate
```

**Windows** · PowerShell or Command Prompt

```powershell
py -3 tools/install.py --check
py -3 tools/install.py --no-migrate
```

If you use `python` on Windows, replace `py -3` in both commands with `python`. The first command checks the source and looks for a compatible Python without installing anything. Only run the second command after it passes. The installer records the interpreter path. Keep that Python installation available. The reader needs no extra Python packages for basic use.

The installer checks that the plugin starts. On updates, it backs up the previous version and prints the backup location. If the new version fails to start, it tries to restore the backup.

The installer replaces the program in `~/.gemini/config/plugins/solis-reader` across your workspaces. Save any local edits elsewhere first. To import settings, keys, bookmarks, notes and audio from an earlier version, omit `--no-migrate`. The installer skips categories you already have. Reopen Antigravity after installation.

## Test a voice and play a reply

1. Open **Solis Reader** in the sidebar or choose **⋯ → Plugins → Solis Reader** in a chat. New users see **Choose a voice**. Return any time from **Preferences → Listen to demo voices**.
2. Play a sample. To read your own chats with a cloud voice, click **Set up** beside it and [configure the provider](VOICES.md).
3. Choose **Open reader**, select a reply in **Read** and press **Play**. To hear new replies as they arrive, turn on [auto-read](GUIDE.md#play-a-reply).

If no system voice is available, you can read silently, explore scenes or set up a cloud voice. Cloud narration sends text directly to your chosen provider and may incur charges.

On macOS, **Auto by language** picks Samantha for English and Tingting for Mandarin when installed. You can also choose a system voice yourself. On Windows, install speech voices for the languages you need. The local engine uses Windows PowerShell and System.Speech. On Linux, install eSpeak NG and its voice data. See [platform tips](HELP.md#no-sound).

## Connect from your phone

Solis Reader runs on your computer. Use [Antigravity Remote Control](https://antigravity.google/docs/remote-control/) in your phone’s browser. No mobile app or plugin is required.

1. On your computer, open **Settings → Application** in Antigravity and turn on **Enable Remote Control**. Leave Antigravity running and keep the computer awake and online.
2. Open the [Remote Control dashboard](https://antigravity.google.com/) in your phone’s browser. Sign in with the same Google account and select your computer.
3. Open a chat, choose **Solis Reader** and select a reply in **Read**. In **Scenic**, tap the artwork to bring back the controls.

Availability depends on your account and organization settings. Your computer still handles notes, exports and background playback. [No sound?](HELP.md#no-sound)

## Updates and removal

- Choose **Stop all** and back up your notes, sketches and settings. Update using the same method you used to install. For a source installation, repeat the steps above with the new archive. If Antigravity reports a duplicate, check where the current copy is installed.
- For a CLI-managed installation, use `agy plugin disable solis-reader` to turn it off or `agy plugin uninstall solis-reader` to remove it. For a manual installation, close Antigravity and move only the installed **solis-reader** program folder outside the plugins directory. Reopen the app and check the list.
- Review the separate [data directory, exports and mirrors](PRIVACY.md#local-files). Removing the program may leave them in place. Retire unused API keys with the provider.
