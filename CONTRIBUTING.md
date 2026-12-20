# Contributing to Solis Reader

[Readme](README.md) · [简体中文](#参与维护) · [Security](SECURITY.md) · [Credits](THIRD_PARTY_NOTICES.md)

[Open an issue](https://github.com/yeruciwenrou-dotcom/antigravity-plugin-solis-reader/issues) and tell us where you got stuck. We welcome pull requests for anything from a clearer sentence in the guide to support for a new voice.

For larger changes, open an issue first. For bugs, include the steps to reproduce the problem with sample text. For interface changes, show the sidebar and wide view before and after. Remove personal details, credentials and file paths.

## Check a change

Start in a clean checkout with Python 3.10+, Node.js 24 and the Antigravity CLI. Use an isolated profile. The panel is built from `ui/`. Rebuild it before running the checks. Where needed, replace `python3` with `py -3` on Windows.

```sh
python3 -B tools/build_app.py
python3 -B tools/verify_release.py
python3 -B tools/check_desktop.py
node --test tests/*.test.js
agy plugin validate --strict .
```

Check the affected flow in English and Chinese. For reading changes, try one system voice and a silent draft. For notes, check precise selection, a sketch and an unsent draft. For ambience, check mute, window changes and **Stop all**. Summarize what you tested and what remains to check. Cloud previews send the sample to the provider and may cost money.

## Documentation and media

Keep localized pages and screenshots in sync. Check relative links and headings, dark mode, keyboard navigation and a narrow screen. Keep the video transcript and both caption formats with the demo. Include authorship, source, changes and redistribution terms for media. See [MIT code](LICENSE), [asset terms](docs/ASSETS_LICENSE.md) and [third-party notices](THIRD_PARTY_NOTICES.md).

## 参与维护

[开个 Issue](https://github.com/yeruciwenrou-dotcom/antigravity-plugin-solis-reader/issues)，告诉我们你在哪一步卡住了。改顺一句说明，调个快捷键，或是接上你喜欢的语音服务，都欢迎提 PR。

大改动先开个 Issue 讨论。反馈问题时，用一段示例文字说明怎么复现。改了界面，请附上侧栏和宽屏的前后对比图，隐去私人对话、密钥、路径和账号资料。[安全问题私下报告](SECURITY.md)。

使用独立测试环境，在干净的源码目录中准备 Python 3.10 或更高版本、Node.js 24 与 Antigravity CLI。面板源码在 `ui/`。按上方命令重建再测试。Windows 可把 `python3` 换成 `py -3`。

在中英文界面各试一遍改动过的操作，核对相应文档。改朗读时，试试本机语音和静读。改笔记时，检查选句、手绘和对话草稿。改声景时，试试静音、切换窗口和「全部停止」。提交时写明测试结果和还没测到的部分。云端试听会把示例句发给服务商，可能收费。

文档还要检查相对链接、深色、键盘和窄屏。影片请保留文字版及两种字幕。新增素材请写明作者、来源、改动和分发条件。
