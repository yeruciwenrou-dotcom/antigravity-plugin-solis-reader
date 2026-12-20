# 安装 Solis Reader

[首页](../README.zh-CN.md) · [English](INSTALL.md) · [朗读对话](GUIDE.zh-CN.md) · [常见问题](HELP.zh-CN.md)

在 **macOS、Windows 或 Linux** 电脑上安装。需要支持 MCP Apps 的 Antigravity 桌面端和 Python 3.10 或更高版本。装好后也可以[用手机浏览器远程连接](#用手机浏览器远程连接)。

## 让智能体帮你安装和设置

把下面这段话复制给 Antigravity 里的智能体。

```text
请按下面的指南检查环境、安装 Solis Reader，保留已有设置。
确认插件能启动后，帮我打开试听页。若当前对话还找不到插件工具，告诉我如何重载或新开对话，无需重复安装。不要朗读我的对话。
https://github.com/yeruciwenrou-dotcom/antigravity-plugin-solis-reader/blob/main/skills/solis-reader/SKILL.md
```

智能体需要访问源码和这台电脑。如果已经下载了源码，解压后把上面的网址换成 [SKILL.md](../skills/solis-reader/SKILL.md) 在电脑上的完整路径。授权时，请核对要执行的操作。

装好后可以直接[试听和朗读回复](#试听和朗读回复)。本机朗读和两段内置录音都无需密钥。用云端语音读对话时，请先[设置 API 密钥](VOICES.zh-CN.md)。[让智能体帮你选声音](GUIDE.zh-CN.md#用智能体设置语音和查用法)

## 手动安装

如果终端能运行 `agy`，且客户端能找到 3.10 或更高版本的 `python3`，可以用一条命令安装。Windows 上惯用 `py` 或 `python` 时，可以直接[从源码安装](#从源码安装)。

### 用命令安装

在终端里运行 [Antigravity 的安装命令](https://antigravity.google/docs/plugins/)。

```sh
agy plugin install https://github.com/yeruciwenrou-dotcom/antigravity-plugin-solis-reader
```

运行 `agy plugin list`，确认 `solis-reader` 已启用。再打开插件，检查面板能否显示并[播放一段录音](#试听和朗读回复)。如有需要，重新打开 Antigravity。已在列表中但打不开，见[启动排查](HELP.zh-CN.md#找不到插件或回复)。

### 从源码安装

打开[仓库首页](https://github.com/yeruciwenrou-dotcom/antigravity-plugin-solis-reader)，点 **Code → Download ZIP**。如需已发布的指定版本，到[版本页](https://github.com/yeruciwenrou-dotcom/antigravity-plugin-solis-reader/releases)下载对应的 **Source code (zip)**。解压，在同时含有 `plugin.json` 和 `tools/` 的目录打开终端。下面的命令会重建面板，按当前用户安装，并跳过旧版配置、密钥和笔记的导入。

**macOS 或 Linux**

```sh
python3 tools/install.py --check
python3 tools/install.py --no-migrate
```

**Windows** · PowerShell 或命令提示符

```powershell
py -3 tools/install.py --check
py -3 tools/install.py --no-migrate
```

若 Windows 上使用 `python`，把两行中的 `py -3` 都换成 `python`。第一行只检查环境和源码。遇到旧版 Python 时，会尝试查找已安装的兼容版本。检查通过再执行第二行。安装器会记住解释器的位置，请选一个长期保留的 Python。基本使用无需另装 Python 包。

更新时，安装器会备份旧版并显示备份位置。新版启动失败时会尝试恢复旧版。

安装器会替换 `~/.gemini/config/plugins/solis-reader` 中的程序目录，对当前用户的各个工作区生效。自行改过的源码请另存。如需导入旧版数据，去掉 `--no-migrate`。安装器会尝试导入旧版设置、密钥、书签、笔记和缓存。已有的数据类别会跳过。安装完成后重新打开 Antigravity。

## 试听和朗读回复

1. 从左侧栏打开 **Solis Reader**，也可以在对话里选「⋯ → 插件 → Solis Reader」。首次打开会显示「选个声音，听听看」。以后可从「声音与偏好 → 试听演示音色」回到这里。
2. 点播放试听。要用云端音色朗读自己的对话，点它右侧的「设置」，按[语音指南](VOICES.zh-CN.md)配置并保存。
3. 点「打开阅读器」，在「阅读」里选好要听的回复，点播放。想让它自动读出新回复，可以打开[自动跟播](GUIDE.zh-CN.md#朗读对话)。

本机没有可用语音时，可以先默读、赏景，或设置云端声音。云端朗读的文字直达所选服务商，可能产生费用。

在 macOS 上，选择「自动随语言」可按正文语言选用已安装的婷婷或 Samantha，也可以手动指定系统音色。Windows 通过 Windows PowerShell 和 System.Speech 朗读，需要装好相应语言的语音。Linux 需要 eSpeak NG 及语音数据。详见[各平台声音排查](HELP.zh-CN.md#没有声音)。

## 用手机浏览器远程连接

Solis Reader 装在电脑上，手机通过 [Antigravity Remote Control](https://antigravity.google/docs/remote-control/) 访问。手机上无需另装插件。

1. 在电脑上的 Antigravity 打开「设置 → 应用」，开启 **Enable Remote Control**。保持电脑联网、唤醒，Antigravity 保持运行。
2. 用手机浏览器打开 [Antigravity 远程控制台](https://antigravity.google.com/)，登录电脑端用的 Google 账号，选中这台电脑。
3. 打开对话，选择 **Solis Reader**。在「阅读」里选要看的回复。赏景时轻点画面可唤回控件。

远程入口取决于账号和组织设置。笔记、导出文件和后台播放仍由电脑处理。[听不到声音](HELP.zh-CN.md#没有声音)

## 更新与卸载

- 更新前先点「全部停止」，妥善备份重要笔记、手绘和设置。沿用原安装方式。从源码更新时，用新版压缩包重复安装步骤。若提示重复安装，先查清现有版本的位置。
- 用命令行安装的版本，可用 `agy plugin disable solis-reader` 停用，或用 `agy plugin uninstall solis-reader` 卸载。手动安装的版本可在退出 Antigravity 后，仅将已安装的 **solis-reader** 程序文件夹移出插件目录，重开客户端核对列表。
- 请另行检查[数据目录、导出与镜像](PRIVACY.zh-CN.md#本机文件)。卸载后它们可能仍然保留。不再用的密钥可到服务商处撤销。
