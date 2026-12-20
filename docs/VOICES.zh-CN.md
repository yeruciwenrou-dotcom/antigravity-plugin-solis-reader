# 声音与设置

[首页](../README.zh-CN.md) · [English](VOICES.md) · [隐私与权限](PRIVACY.zh-CN.md) · [听不到声音](HELP.zh-CN.md#没有声音)

**本机语音**　直接用电脑上已安装的语音，无需密钥。在「声音与偏好 → 本机」点「独立试听」。

**云端语音**　用自己的 API 密钥朗读对话。中文推荐[百炼的龙安灵心](#百炼)，英文推荐 [Google Gemini 的 Aoede](#gemini)。也可以选 [OpenAI、ElevenLabs 或兼容服务](#其他声音)。

点下方卡片，在浏览器中试听。每段约 6 秒，无需密钥。

<p align="center"><a href="https://yeruciwenrou-dotcom.github.io/antigravity-plugin-solis-reader/voice-zh.html"><img src="../docs/media/Voice-zh.zh-CN.svg" width="312" alt="试听中文 · 阿里云百炼龙安灵心，约 6 秒"></a> <a href="https://yeruciwenrou-dotcom.github.io/antigravity-plugin-solis-reader/voice-en.html"><img src="../docs/media/Voice-en.zh-CN.svg" width="312" alt="试听英文 · Google Gemini Aoede，约 6 秒"></a></p>

点阅读器底部的音色名称可换声音，点倍速数字可调语速。想重听这两段录音，打开「声音与偏好 → 试听演示音色」。

智能体可以打开设置页、帮你选音色和调语速。密钥请自己填在设置页，别发到对话里。

## 使用云端语音前

朗读时，插件把文字直接发给你选的语音服务商。为了连续播放，可能提前发送下一段。点「独立试听」时，发送的是示例句。云端试听和朗读都可能收费。

如果你填了自定义地址，请先核对服务运营方。输入密钥、试听确认后，再点「保存设置」。[了解数据如何处理](PRIVACY.zh-CN.md#哪些操作会用到网络)

## 百炼

中文演示用的是百炼的龙安灵心。

1. **先查额度。** 在[北京地域免费额度](https://bailian.console.aliyun.com/cn-beijing/costing-balance/free-quota)里搜索 `qwen-audio-3.1-tts-flash`。符合条件的新用户在华北 2（北京）可获 **100 万 Token** 试用额度。有效期 90 天，从开通百炼或模型发布两者中较晚的日期起算。余额与到期日看控制台。[模型价格](https://help.aliyun.com/zh/model-studio/model-pricing)
2. **只想试用，先看「免费额度用完即停」。** 如果该模型提供这个开关，开启并确认生效。否则超额或到期后仍可能收费。[试用规则](https://help.aliyun.com/zh/model-studio/new-free-quota)
3. 打开[北京地域密钥管理](https://bailian.console.aliyun.com/cn-beijing/model/settings/api-key)，把密钥填在「声音与偏好 → 百炼」。对照下表，点「独立试听」。听完先检查一次用量，满意再点「保存设置」。

| 项目 | 北京地域示例 |
| --- | --- |
| 服务地址 | `https://dashscope.aliyuncs.com` |
| 模型 | `qwen-audio-3.1-tts-flash` |
| 音色 | [龙安灵心](https://help.aliyun.com/zh/model-studio/qwen-audio-tts-voice-list) · `longanlingxin_v3.1` |

使用其他地域时，先确认模型可用，再使用[对应地域的地址和密钥](https://help.aliyun.com/zh/model-studio/get-api-key)。

## Gemini

**用会员额度听 Gemini 朗读**

每月可领取的开发者额度按订阅档位计算。**Google AI Pro 10 美元，Ultra 5x 40 美元，Ultra 20x 100 美元。** 这笔额度与 Antigravity 的使用点数分开计算。

1. **领取额度。** 用订阅账号打开 [Google 开发者权益](https://me.developers.google.com/benefits)，关联开发者资料，领取 Google Cloud 额度。这项权益仅限订阅人，不能通过家庭组共享。[查看资格与额度](https://developers.google.com/profile/help/benefits)
2. **选对结算账号。** 先在 [AI Studio 账单页](https://aistudio.google.com/billing)核对项目，再把额度应用到该项目的结算账号。额度一旦到账就无法转移。想让后续额度自动到账，可勾选 **Always use this billing account**。
3. **留意预付余额。** 使用 [Prepay 预付方案](https://aistudio.google.com/docs/billing#cloud-credits-prepay)时，须先充值并保持预付余额大于零。Google 会先用赠额抵扣符合条件的费用。赠额用完后可能收费，请检查自动充值设置。

**设置朗读**

没有会员也可以查看项目是否支持[免费层](https://aistudio.google.com/docs/pricing#gemini-3.8-flash-tts)。

1. 在「声音与偏好 → Gemini」填入 API 密钥。还没有密钥？在 [AI Studio](https://aistudio.google.com/apikey) 中选择项目并创建密钥。要用会员额度，请选刚才核对过的项目。
2. 选 `gemini-3.8-flash-tts` 和 **Aoede**，点「独立试听」。喜欢演示片里的语气，可以选「深夜轻缓」。[音色和模型](https://aistudio.google.com/docs/speech-generation)
3. 试听后查看用量，点「保存设置」。回到「阅读」，选一条回复，点播放。

## 其他声音

**OpenAI** 可选官方 Realtime 预设，试试 Marin。符合条件的 ChatGPT Pro 或 Business 所有者可查[会员领取条件](https://developers.openai.com/api/docs/guides/chatgpt-api-credits)和 [API 赠额](https://platform.openai.com/settings/organization/billing/credit-grants)，使用所关联组织的密钥。第三方服务另行计费。

**ElevenLabs** 需要自己的密钥。连接 Kokoro-FastAPI、MLX-Audio 等兼容服务时，需要另行启动支持 `/v1/audio/speech` 的服务。先核对主机、端口、模型和密钥要求。本地服务也可能继续转发请求。

## API 密钥的填写与保存

面板保存的密钥会以明文写入运行插件的电脑。也可以在启动插件的进程环境中提供下列变量。已有的面板密钥优先。环境变量中的密钥只用于相应的官方服务。更改进程环境后请重新打开客户端。[密钥存在哪里](PRIVACY.zh-CN.md#本机文件)

| 服务 | 环境变量 |
| --- | --- |
| 百炼 | `DASHSCOPE_API_KEY` |
| Gemini | 优先使用 `GEMINI_API_KEY`，也支持 `GOOGLE_API_KEY` |
| OpenAI | `OPENAI_API_KEY` |
| ElevenLabs | `ELEVENLABS_API_KEY` |

请勿把密钥放在命令历史或截图里。自定义服务地址和自动跟播由你在面板里设置。
