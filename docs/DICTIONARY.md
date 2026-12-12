# 离线日语词典

本地词典使用 JMdict 常用英语版，含 22,680 个上游条目和 49,742 个查找词形，数据日期 2026-12-07。著作权归 Electronic Dictionary Research and Development Group，数据遵守 CC BY-SA 4.0。本站对英语义项、表记和读音按原条目限制生成查询分片。JMdict 不为本产品背书。[署名和许可](../public/dictionary/NOTICE.txt)

应用依据汉字或读音返回多个候选，由用户确认词义和读音。浏览器 Intl.Segmenter 提供词边界，源句保留在收件箱，基础词边界不推断原形。英语义项独立显示，中日文释义可手动填入或用已有 AI JSON 流程补充。

PWA 首次在线安装时缓存词典分片。打开整理页只读取命中的分片。已有 IndexedDB 不需要因词典更新迁移。备份保存用户确认过的义项与词典条目编号，而非字典文件。

## 重建

下载 [指定上游版本](https://github.com/scriptin/jmdict-simplified/releases/tag/3.6.2%2B20261208010459) 的 jmdict-eng-common JSON ZIP，运行 `python scripts/build-dictionary.py <archive>`。脚本校验 SHA-256，再生成 32 个分片。升级数据时同时核验数据日期、许可证与查询格式。

## 活用原形分析

整理页的「原形分析」使用 Kuromoji 0.1.2 和 IPADIC，在 Web Worker 中提取动词、形容词及其他实词候选。活用词会同时展示源句形式和原形；只有源句形式等于原形时才沿用分词器读音，其他读音由 JMdict 候选或人工填写。原文保存在收件箱及知识遇见记录。

首次使用按需加载约 17 MB。由 Service Worker 接管后，成功缓存的整套形态资源可离线使用。构建脚本从锁定版本复制资源与 Apache/IPADIC 许可，调整字典文件后缀以兼容会自动解压 .gz 的静态服务器。应用内可查看许可。
