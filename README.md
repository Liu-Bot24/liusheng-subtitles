<div align="center">

# 流声字幕 - 基于 ASR 与 LLM 的流媒体视频字幕生成与翻译

![Stars](https://img.shields.io/github/stars/Liu-Bot24/liusheng-subtitles?style=flat&label=Stars&cache=20260704) ![Forks](https://img.shields.io/github/forks/Liu-Bot24/liusheng-subtitles?style=flat&label=Forks&cache=20260704) ![Views 14d](https://github-stats.liu-qi.cn/api/badge/Liu-Bot24/liusheng-subtitles/views14d.svg?v=4) ![Clones 14d](https://github-stats.liu-qi.cn/api/badge/Liu-Bot24/liusheng-subtitles/clones14d.svg?v=4) ![Downloads](https://img.shields.io/github/downloads/Liu-Bot24/liusheng-subtitles/total?style=flat&label=Downloads&cache=20260704) ![Release](https://img.shields.io/github/v/release/Liu-Bot24/liusheng-subtitles?style=flat&label=Release&cache=20260704)

![流声字幕预览](docs/assets/github-preview.jpg)

Languages: [简体中文](README.md) · [English](README-en.md)

</div>

流声字幕是一款 Chrome 扩展，用来给网页视频生成字幕并翻译。适合没有字幕、字幕缺失，或需要把外语内容翻译成所选目标语言的流媒体影视、动漫、课程、访谈和直播回放。

打开视频页面后，流声字幕会在侧边栏中显示可处理的视频来源。用户选择识别服务和翻译模型后，就可以生成原文字幕、译文字幕或双语字幕，并把字幕显示到网页播放器上。

## 0.1.7 更新内容

- 字幕编辑更可靠：关闭再打开侧边栏后编辑仍在；读取任务字幕失败时会自动重试；重新翻译或重新识别后，旧编辑不会再覆盖新结果。
- 设置保存失败时，会说明哪些设置没有保存成功。
- 识别幻觉过滤更严格：识别服务没有返回质量数据时也会过滤，高置信度的重复幻觉句不再被放过。
- 翻译出错时提示更准确：账户、密钥、余额类错误不再被误报为内容审核。
- 视频来源列表在后台重启和页面刷新后保持完整；切换到其他页面后，不会再把上一页的字幕加载进来。
- B 站视频的分片不再被错误套用整页时长。
- 减少对网页的读取：X 和 B 站的接口只在你打开侧边栏的页面上查询，并限制每次读取网页数据的大小。
- 长字幕播放和导出 VTT/SRT 更快，上万条字幕时尤其明显。
- 更新隐私说明，使其与扩展的实际行为一致；补充内置 FFmpeg 的许可证与源码说明。

## 功能

- 自动发现当前网页中的视频来源。
- 支持浏览器中直接打开的本地视频文件。
- 生成原文字幕，并翻译成目标语言。
- 支持译文、原文、双语三种显示方式。
- 支持网页浮层字幕和侧边栏字幕列表。
- 支持逐条编辑译文、校正字幕时间轴，并删除错误字幕段。
- 支持导入 SRT、VTT、ASS/SSA 和包含原文或译文字幕的 JSON 文件。
- 支持导出 SRT 字幕。
- 支持本地字幕缓存，重新打开同一页面时可以直接加载已有字幕。
- 支持 OpenAI Whisper、Groq Whisper、xAI Grok、Fun-ASR 和自定义识别接口。
- 支持 OpenAI-compatible、Anthropic-compatible 等 LLM 翻译接口。

## 演示截图

![哔哩哔哩视频 / 配置界面](docs/assets/readme/bilibili-settings-demo.jpg)

*哔哩哔哩视频 / 配置界面*

![TED视频 / 主界面](docs/assets/readme/ted-task-demo.jpg)

*TED视频 / 主界面*

![X / 完整字幕](docs/assets/readme/x-full-subtitles-demo.jpg)

*X / 完整字幕*

![ニコニコ動画 / 全屏播放](docs/assets/readme/niconico-fullscreen-demo.jpg)

*ニコニコ動画 / 全屏播放*

## 安装

### 从 Chrome Web Store 安装

推荐直接从 Chrome Web Store 安装：

[安装流声字幕](https://chromewebstore.google.com/detail/ipcmkanhjahdpnacnjabkmlhggekkegm)

安装后打开网页视频页面，即可在浏览器侧边栏使用流声字幕。

### 从源码加载

1. 打开 Chrome 的 `chrome://extensions`。
2. 开启“开发者模式”。
3. 点击“加载已解压的扩展程序”。
4. 选择本仓库的 `extension/` 目录。

## 使用

1. 打开一个网页视频页面。
2. 打开流声字幕侧边栏。
3. 在“设置”里配置语音识别和翻译模型。
4. 在“任务与字幕”里选择视频来源和原音频语言。
5. 点击“开始抽取”，等待字幕生成。
6. 生成后可切换译文、原文或双语显示，也可以导出字幕文件。

如果任务中断，可以使用“继续”或“重试失败”。如果只想重新翻译，使用“重翻译字幕”；只有需要重新生成原文字幕时，才使用“重新 ASR”。

## 隐私

API 密钥、模型配置和字幕缓存保存在本机浏览器中。插件不会把网页视频、字幕缓存或 API 密钥发送给流声字幕开发者服务器。音频和字幕文本只会发送到用户自己配置的识别或翻译服务（使用 Fun-ASR 时，音频会上传到该服务分配的临时存储地址）；翻译时还会附带页面网址、标题、简介等信息作为上下文。字幕缓存会记录生成任务时的原始页面和媒体地址。

完整说明见 [隐私说明](docs/PRIVACY.md)。

## 说明

流声字幕只面向用户有权访问和处理的网页视频内容。请遵守内容版权、网站服务条款和平台政策。

部分加密、跨域受限或平台专用的视频来源可能无法处理。

## 开源致谢

感谢 [cat-catch](https://github.com/xifangczy/cat-catch) 的浏览器媒体嗅探实践。音频处理使用 [ffmpeg.wasm](https://github.com/ffmpegwasm/ffmpeg.wasm)。字幕时间和静音处理参考 faster-whisper、WhisperX、stable-ts 和 Speaches 的公开方案。

## 友情链接

- [LINUX DO](https://linux.do/) — 新的理想型社区

## 许可证

本项目使用 [MIT License](LICENSE) 开源。扩展内附带的第三方组件使用各自的许可证：其中的 FFmpeg（WebAssembly 版）按 GPL 第 2 版或更高版本授权，Mediabunny 按 MPL-2.0 授权。许可证全文和对应源码地址见 [第三方声明](extension/THIRD_PARTY_NOTICES.md)。
