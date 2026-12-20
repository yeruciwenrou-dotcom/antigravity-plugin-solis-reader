# Voices and setup

[Home](../README.md) · [简体中文](VOICES.zh-CN.md) · [Privacy](PRIVACY.md) · [No sound?](HELP.md#no-sound)

**On your device** — Use an installed voice without an API key. Select **Preferences → Local → Preview Voice** to hear it.

**In the cloud** — Choose a provider and use your own API key to read chats aloud. We recommend [Google Gemini’s Aoede](#gemini) for English and [Bailian’s Lingxin](#bailian) for Mandarin. You can also use [OpenAI, ElevenLabs or a compatible service](#openai-and-other-providers).

Select a voice to hear a six-second sample in your browser. No API key needed.

<p align="center"><a href="https://yeruciwenrou-dotcom.github.io/antigravity-plugin-solis-reader/voice-en.html"><img src="../docs/media/Voice-en.en.svg" width="312" alt="Play English · Aoede by Google Gemini, 6 seconds"></a> <a href="https://yeruciwenrou-dotcom.github.io/antigravity-plugin-solis-reader/voice-zh.html"><img src="../docs/media/Voice-zh.en.svg" width="312" alt="Play Mandarin · Lingxin by Bailian, 6 seconds"></a></p>

Click the voice name at the bottom of the reader to change voices, or the speed to adjust the pace. To hear the clips again, open **Preferences → Listen to demo voices**.

Your agent can open settings and help you choose a voice or speed. Enter your key in Preferences and keep it out of chat.

## Before you use a cloud voice

The reader sends text directly to your chosen provider and may send the next passage ahead of time for smooth playback. **Preview Voice** sends a sample sentence. Your provider may charge for both previews and narration.

If you use a custom endpoint, check who operates it before entering a key. Preview your voice before choosing **Save Settings**. [How text is handled](PRIVACY.md#when-a-network-service-is-involved)

## Gemini

**Use your Google AI credits to listen to replies**

Google AI Pro and Ultra members can use monthly developer credits for Gemini narration. **Pro includes US$10 a month, Ultra 5x US$40 and Ultra 20x US$100.** These credits are separate from your Antigravity usage allowance.

1. **Claim your credits.** Sign in to [Google Developer Program benefits](https://me.developers.google.com/benefits) with your subscription account. Link your developer profile and claim the Google Cloud credit. Family sharing doesn’t extend this benefit to other members. [Check eligibility and amounts](https://developers.google.com/profile/help/benefits)
2. **Match the billing account.** Check your project in [AI Studio billing](https://aistudio.google.com/billing). Apply the credit to that project’s billing account. You can’t transfer credits once applied. Select **Always use this billing account** if you want future credits applied automatically.
3. **Check your balance.** On [Prepay](https://aistudio.google.com/docs/billing#cloud-credits-prepay), you must fund the account first and keep a positive prepaid balance. Eligible credits are used first. Further usage may cost money, so check your auto-reload settings.

**Set up narration**

If you don’t have a subscription, your project may qualify for the [free tier](https://aistudio.google.com/docs/pricing#gemini-3.8-flash-tts).

1. Enter your API key in **Preferences → Gemini**. Need a key? Create one in [AI Studio](https://aistudio.google.com/apikey). To use credits, select the project you checked above.
2. Choose `gemini-3.8-flash-tts` and **Aoede**. Select **Late Night** for the style in the demo. Click **Preview Voice**. [Voices and models](https://aistudio.google.com/docs/speech-generation)
3. Check usage and choose **Save Settings**. Return to **Read**, select a reply and press **Play**.

## Bailian

For the Mandarin demo, choose **Bailian** and use a [Beijing API key](https://bailian.console.aliyun.com/cn-beijing/model/settings/api-key) with `https://dashscope.aliyuncs.com`. Use `qwen-audio-3.1-tts-flash` and [Lingxin](https://help.aliyun.com/zh/model-studio/qwen-audio-tts-voice-list) (`longanlingxin_v3.1`). Preview before saving.

[Check free quota](https://bailian.console.aliyun.com/cn-beijing/costing-balance/free-quota) for that model and region. Eligible new users in the Beijing region may see a one-time allowance of 1 million tokens valid for 90 days. Check the expiry date and whether your model offers a stop-at-quota switch. [Pricing](https://help.aliyun.com/zh/model-studio/model-pricing) · [Quota rules](https://help.aliyun.com/zh/model-studio/new-free-quota) · [中文步骤](VOICES.zh-CN.md#百炼)

## OpenAI and other providers

**OpenAI** — select the official **OpenAI Realtime** preset and try **Marin**. Eligible ChatGPT Pro and Business owners can [check subscription credits](https://developers.openai.com/api/docs/guides/chatgpt-api-credits) and [API credit grants](https://platform.openai.com/settings/organization/billing/credit-grants). Use a key for the linked organization. External servers have separate billing.

**ElevenLabs** uses its own key. A compatible server such as Kokoro-FastAPI or MLX-Audio must run separately and provide `/v1/audio/speech`. Verify the host, port, model and key requirements. A local server can forward requests.

## Enter and store your API key

The reader stores keys you enter in Preferences as plain text on the computer running Solis Reader. You can also set an environment variable before starting Antigravity. Saved keys take precedence. Environment variables apply only to the corresponding official service. Restart Antigravity after changing them. [How keys are stored](PRIVACY.md#local-files)

| Service | Environment variable |
| --- | --- |
| Gemini | `GEMINI_API_KEY` takes priority over `GOOGLE_API_KEY` |
| Bailian | `DASHSCOPE_API_KEY` |
| OpenAI | `OPENAI_API_KEY` |
| ElevenLabs | `ELEVENLABS_API_KEY` |

Keep keys out of shell history and screenshots. You control custom endpoints and automatic reading in Preferences.
