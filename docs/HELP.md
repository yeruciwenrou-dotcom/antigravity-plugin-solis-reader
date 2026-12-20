# Troubleshooting

[Home](../README.md) · [简体中文](HELP.zh-CN.md) · [Install](INSTALL.md) · [Guide](GUIDE.md) · [Voice setup](VOICES.md)

## No sound

Play an offline clip in **Preferences → Listen to demo voices**. If you hear it, try the selected voice next.

1. If you see an illustration, choose **Read**. Check the selected reply, output device and volume. In a remote session, check the computer running the plugin too.
2. In **Preferences**, select **Local** and use **Preview Voice**. If the test succeeds but you hear nothing, check whether the system is muted or audio is going to headphones or another device.
3. If local works but a cloud voice fails, check [cloud access](#cloud-access). If speech works but rain is silent, choose **Scenic → Mix**, check the scene volume, then press **Play**.

**macOS** — in the desktop app, select another system voice in the same language and click **Preview Voice**.

**Windows** — local narration uses Windows PowerShell and System.Speech. Check that the needed language voice is installed. Background playback handles WAV and MP3. Some drivers support normal speed only.

**Linux** — install eSpeak NG and voice data. For Mandarin look for `cmn` in `espeak-ng --voices`. Background playback without an active panel can use mpv or ffplay. At normal speed, paplay or aplay can also play WAV audio. Desktop audio access is needed.

## Missing plugin or empty reader

**The plugin is listed but won’t open.** Check that Antigravity can find the Python you used to install it. To test a user-wide installation, run `python3 tools/install.py --verify` from the matching source folder (`py -3 tools/install.py --verify` on Windows). This starts the plugin with a temporary profile. For a workspace installation, open the plugin in that workspace. To check audio, use **Preview Voice**.

- **No plugin** — confirm the computer, active workspace, plugin list and Python version. Reopen the host after installation. If the interpreter moved or `python3` is missing, see [install from source](INSTALL.md#from-source).
- **Wrong or missing reply** — let the answer finish, check the conversation title, choose **Follow** or pick a reply. If there is no saved reply, try a short sample in **Paste Text → Read silently** to check the panel.
- **A different language** — choose **Preferences → Interface Language** and save. The spoken language also depends on the voice you selected.

## Cloud access

- **401 or 403** — confirm the provider, project, endpoint and key region. For Bailian, `AllocationQuota.FreeTierOnly` can mean that the free-quota limit stopped usage. Check the balance before changing that setting.
- **429 or quota warning** — switch to a system voice while you check rate limits, credits and billing. Your provider may charge for another preview or for generating missing passages.
- **Asked for the key again** — check the service address. A key for one endpoint may not be used at another. Never paste credentials into an issue or chat.

## Notes and sketches

**Only Copy Notes appears.** Open the reader in the original chat’s sidebar to add your notes to a draft, or paste the copied text into the chat.

**A note or drawing is missing.** Check **Notes → Draft**, remove search filters, and inspect completed notes. Choose **View sketch** on the original computer. If you switch computers, bring the image file along. [How drafts work](GUIDE.md#review)

## Stop sound in other windows

Choose **Stop all** in any connected reader and wait for confirmation. If the host only muted this view, use **Retry stop**. A hidden tab may still be loaded. To silence clicks and page turns while keeping the rain, set **Preferences → Interface Sounds** to **0%**. To keep a reply from starting on its own, turn off **Auto-read new replies**.

## Storage and feedback

Cap or clear the audio cache in Preferences. Regenerating clips can cost money. Check the export and mirror folders separately. For missing custom pictures, use a dedicated folder on the plugin computer and put the images at its top level.

When [reporting a bug](../CONTRIBUTING.md), include the versions, view and voice provider, with a short example that reproduces the problem. [Report security issues privately](../SECURITY.md).
