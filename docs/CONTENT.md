# Fantasy 内容与迁移

所有 Fantasy 工作统一在本仓库进行。MediaPlatform 只保留迁移说明，不再用作内容来源或输出目录。

## 保存位置

| 材料 | 位置 | Git |
| --- | --- | --- |
| 网站程序、工具、技能、说明、数据库结构 | 现有源码及 `skills/`、`docs/` | 保存 |
| 公开每日简报正文 | 网站 D1 `daily_briefings` | 不保存 |
| 公开 Word 和每日 PNG 封面 | 网站 R2 `BUCKET`，经受保护接口上传 | 不保存 |
| 新稿、数据、来源、核验、私人日报 | 本地 `content/daily/<北京时间日期>/` | 忽略 |
| 原 MediaPlatform 全部 Fantasy 资料 | 本地 `content/media-platform/` | 忽略 |
| 原站点每日封面备份 | 本地 `content/site-covers/` | 忽略 |

本地目录是研究与私人材料的保留副本，网站仅保存明确的公开稿及其附件。不要把私人日报或用户阵容批量上传公开接口。Git 克隆不包含被忽略的内容；更换电脑需另拷贝 `content/` 或从网站下载已发布材料。

代码内既有图表、历史工具的展示数据与必需公共图形继续随程序发布；这不作为新的每日内容归档方式。测试夹具仅用于回归验证。

## 2026-11-07 迁移

迁入四个项目：`Yahoo-Fantasy-2026-27`、`nba-fantasy-daily`、`nba-preseason-cards`、`yahoo-fantasy-publish-board`；三组原始资料：`Yahoo-Fantasy-2026-27`、`nba-fantasy-daily`、`nba-preseason`；七篇正式文章和75个配图/元数据文件。共7,714个原 Git 资料文件、1,830,590,259字节，全部迁移前后逐文件 SHA-256 一致；本地未追踪的生成物也随原目录迁入。

保留原 `projects/`、`posts/`、`raw/` 结构，不改写原始历史内容。完整清单见 `content/media-platform/migration-manifest.json`，原知识库索引见 `content/media-platform/INDEX-before-migration.md`。四项相关技能已迁到本项目 `skills/`，个人技能入口同步。NBA 球员播客是独立专题，留在 MediaPlatform。

后续优先使用新的路径约定；旧归档中的本机绝对路径、发布限制和执行回执是历史记录，不作为今天的工作指令。旧 HTML 工具或脚本需要运行时，传入迁移后的目录，不在原位置重建资料。网站工具的迁入脚本默认从本地归档读取。

## 发布与回读

2026-11-07 用户已约定：此项目后续定稿的公开每日内容默认保存到网站，同时上传匹配的公开 Word 和已有封面；无需每次重问发布许可。明确只要草稿或仅本地时遵从。此约定不创建新定时任务，私人版不公开。

按 `docs/BRIEFINGS.md` 使用 `briefing:publish`。正文写数据库，Word 与封面写文件存储；日常内容更新不需要提交、push 或重新部署程序。Word 按当前标题和正文的 SHA-256 关联版本，正文改变后隐藏旧版下载，待新文件上传后恢复。

历史导入使用 `scripts/import-briefings.mjs` 和明确审阅的本地清单。脚本逐篇回读，保留已存在且不同的线上正文，只把正文一致的 Word 绑定到该篇；不存在时才导入公开稿。结果写入忽略目录中的回执。不得从私人 `YYYY-MM-DD.md` 自动推断公开版本。

## Git 体积

MediaPlatform 已移除当前版本的 Fantasy 资料并增加忽略规则。本项目也忽略 `content/`、`posts/`、`raw/`、`reports/`、Word/PDF与每日封面，只提交代码、技能和说明。移除当前文件不会删除旧提交中的大文件；本次没有重写历史或强制推送。历史瘦身需另外备份、协调其他克隆并单独操作。
