# Solis Reader user guide

[Home](../README.md) · [简体中文](GUIDE.zh-CN.md) · [Voices](VOICES.md) · [Install](INSTALL.md) · [Help](HELP.md)

[Listen](#play-a-reply) · [Mark up text](#highlights-notes-and-sketches) · [Collect edits](#review) · [Soundscapes](#scenic) · [Multiple windows](#control-playback-across-windows) · [Shortcuts and exports](#shortcuts-and-files)

## Play a reply

Open **⋯ → Plugins → Solis Reader** in a chat, or click **Solis Reader** in the sidebar. On your first visit, choose **Open reader** on the voice sample screen. In **Read**, select the conversation and reply, then press **Play**.

- **Pick an earlier reply.** Open the reply list at the bottom of the reader. If you switch chats and still see the previous one, click **Follow**.
- **Change the voice or speed.** Click the voice name to switch voices. Click the speed to cycle through playback rates. Reopen a reply to pick up where you left off.
- **Listen as replies arrive.** Click the voice name and turn on **Auto-read new replies**. It’s off by default. With a cloud voice, this sends text to your provider automatically and may incur charges. [Voice settings](VOICES.md)
- **Missed a line?** Press `←` to go back ten seconds. To replay something you marked earlier, press `N` and choose **Jump to Audio** on that note.

## Highlights, notes and sketches

**Keep listening as you mark a line.** Press `M` to highlight the current sentence. Select text first to mark just those words. When reading silently, click the bookmark at the end of a passage. On a touch screen, press and hold, then drag the selection handles.

**Marked the next sentence by mistake?** Open Notes and choose **+ Prev line** on the note to include the preceding sentence.

**Select a passage** and choose **Note** to write or **Draw** to sketch. Use **Add sketch** to include both in one note. Under **Revise**, you can flag a passage for a rewrite, a cut or a fact check.

**Save now and come back later.** Leave **Also add to chat** unchecked and choose **Save**. Notes and sketches stay on the computer running the plugin. Click the highlight later to add a comment, view a sketch or redraw it. Deleting a note also removes its local sketch.

## Review

**Bring several edits back to the same chat.** Press `N`, choose **Draft**, then **Add to chat**. Check any sketches against the quoted text. You can edit the draft in the original chat before sending it.

- **Draft** covers this reply, **Chat** includes other replies, and **All** can include other conversations. Clear the search box if a note is missing.
- The revision list shows open notes in reading order. Mark an item **Done** to leave it out. If you’ve only highlighted passages, you can share them as excerpts.
- **Only see Copy Notes?** Return to the sidebar in the original chat or paste the copied notes into the chat yourself.

Antigravity receives the notes when you add them to chat, before you send the message. Sketches are referenced by their local PNG paths. Your agent needs permission to open them on that computer. For a recipient on another computer, attach the images separately. [Sharing details](PRIVACY.md#sharing)

## Scenic

Press `V` to switch between **Read** and **Scenic**. Open **Scenic → Mix** to choose a soundscape. Background sound softens during speech. You can also play it on its own.

- **Mix sounds.** Use **Layer Mix** to add piano to the rain and adjust its volume separately. Set **Sleep Timer** to fade out after 15, 30 or 60 minutes.
- **Go back to the text.** Turn on **Subtitles** and tap the line over the artwork to return to that sentence in the reader.
- **Use your own art and music.** In **Preferences → Local Folders**, choose separate folders for images and music. Put JPG, PNG, WebP or GIF files directly inside the gallery folder. Save, then select **Use Local** in Scenic.
- **Open a story.** Look for **Story** in the Snow, Eons or Salt scenes to read *Winter Moonflower*, *The Next Train* or *Night Voyage Across the Salt Sea*. A narrow pane shows a single page. A wide view opens into a spread. Each language keeps its own place when local storage is available.

## Control playback across windows

**Can’t tell which window is playing?** Choose **Stop all** in any connected reader. This stops speech, music and soundscapes across connected windows and suspends auto-read. Choose **Retry stop** if a window hasn’t responded.

Turn on **Keep Playing** to keep listening as you switch windows. If you hide every reader, the soundscape may pause until you return. Each window keeps its own chat and draft.

## Shortcuts and files

Use shortcuts with focus in the reader, menus closed and the cursor outside text boxes. Space activates a focused button.

| Key | Read | Scenic |
| --- | --- | --- |
| `Space` | Play or pause | Control narration, or toggle ambience when idle |
| `←` / `→` | Back or forward ten seconds | Change artwork |
| `Shift` + `←` / `→` | Switch replies | — |
| `M` | Highlight selected text or the current sentence | Mark the spoken line |
| `N` | Open Notes | Return to Read and open Notes |
| `V` | Switch to Scenic | Switch to Read |

- **Listen to another document.** Choose **Read → Paste Text**, then **Read silently** or **Read Aloud**. Paste the same text into the same chat to recover your place.
- **Export audio.** Choose **Export Audio** in Notes. **Cached only** reuses existing clips. Filling in missing audio may cost money. The default folder is `~/Downloads/SolisReaderExports`. Mixed formats can produce a ZIP.
- **Keep a copy in Obsidian.** Set a **Notes Markdown Mirror Folder**. A mirrored note mentions its sketch. To back up the image too, keep the original local notebook and its PNG files.
- **Math and code.** The reader can simplify common formulas and skip code blocks. Check exact symbols and subscripts in the original.

When you [connect from your phone](INSTALL.md#connect-from-your-phone), notes and exports stay on your computer. Tap the artwork to bring back hidden controls. [Privacy](PRIVACY.md) · [Troubleshooting](HELP.md)

## Voice setup and help from your agent

Tell your agent what you need in Antigravity or type `/solis-reader`. It can open voice settings, help you pick a voice and speed, explain a feature or troubleshoot playback. Enter your own API key in Preferences.
