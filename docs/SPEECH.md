# 日语朗读

听写、专项练习和听写中心共用 `src/data/japanese-player.ts`。“日语语音”可选：

- 系统日语语音：浏览器 `speechSynthesis` 列出的日语语音（本机优先）。
- 内置离线日语引擎：`src/tts/` 在 Web Worker 中运行 piper-plus（VITS + OpenJTalk 音素化）和 ONNX Runtime Web，用 Web Audio 播放。系统没有日语语音时默认选它。
- 系统默认（可能不是日语）：以 `ja-JP` 交给系统默认引擎。

选择保存在 `localStorage` 的 `kotoba-voice-choice`。

## 离线引擎

播放优先用 `<audio>` 播放 16 位 WAV（点击时先用静音片段解锁），失败时退回 Web Audio；合成结果按峰值放大到约 0.9（最多 8 倍），前加 0.5 秒、后加 0.25 秒静音以免安卓吞掉开头。离线引擎固定正常语速（`length_scale` 1.4），选中时隐藏语速滑块。“语音诊断”的“测试离线发音”显示每一步结果。

首次播放时下载引擎（约 82 MB，压缩传输约 23 MB）和声音模型（约 38 MB），由 Service Worker 的 `kotoba-tts-engine` 缓存保存，之后断网也能朗读。这些文件不进入预缓存，不影响普通用户的首次安装。

声音模型 `public/tts/css10-ja/` 来自 HuggingFace `ayousanz/piper-plus-css10-ja-6lang`，锁定修订和 SHA-256 见 [NOTICE](../public/tts/NOTICE.txt)。升级 piper-plus 时先确认模型格式兼容，并重跑 `tests/e2e/speech.spec.ts`（真实合成与断网播放）。
