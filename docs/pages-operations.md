# GitHub Pages 发布与恢复

生产仓库为 wizardzxx-tech/chart。Settings → Pages → Source 保持 GitHub Actions，github-pages 环境只接受 main。不要再选择分支目录发布。无需另建 Pages 工作流。

## 发布

日、周、月、手动和代码更新共用 run_data_update.yml。生产组 chart-write-and-pages-production 在构建、交付及验收期间保持互斥。队列采用 queue: max，最多容纳 100 个等待项。旧代码提交或手动请求排队期间若 main 已变化，会被拒绝。定时任务从取得锁时的 main 开始工作。数据更新用普通非强推，发生推送冲突后以最新 main 重新执行。

仅维护发布代码时，提交消息包含 `[pages:build]` 可直接执行完整构建并跳过数据更新。也可在 Actions → Validate and publish healthcare database → Run workflow 选 main，勾选 rebuild_only，留空 rollback_run。正常人工数据更新仍使用 Manual data update。

每次生产交付核对当前 main、Pages build_type、清单摘要、tar 摘要、文件集合及内容。release.json 记录页面实际来源版本，常规更新可能是工作流写回数据后的提交。验收脚本与清单取相同提交。仅以成功的 online-verification 与生产资源回读判定成功。更新中发生新提交时，过期任务可能标红，应检查后续最新版本，避免重跑旧任务。

## 恢复

1. 选定已成功验收的 main 运行，确认 github-pages、pages-verification-manifest 与 online-verification 三件产物仍然有效。检查当前队列并暂停人工提交，避免后续正常任务立即替换恢复版本。
2. 在上述现有发布工作流选择 main，输入 rollback_run 为目标成功运行的十进制 ID。恢复优先于构建，不改写数据、Git 历史或定时设置。只接受本仓库 main 祖先及已通过验收的产物，拒绝分支发布、过期文件或不一致摘要。
3. 核对 job 日志中的 main 和恢复源提交。验收脚本按原始发布提交检出，逐项回读清单。迁移前运行 49239290542 的旧产物无 release.json，按已固定的 tar 摘要和完整文件清单验证。旧产物保留期只有一天，新产物请求保留 30 天，实际到期时间以 Actions 为准。
4. 修正 main 上的根因，执行 rebuild_only 或正常更新回到最新生产。若已过保留期，使用离线备份复核正式修复，或从已验证提交创建正向修复提交重新构建。离线备份不能通过失效的运行 ID 自动恢复。禁止强制回退 main。

排错优先查看 Pages source、部署环境、主分支与快照 SHA、构建与浏览器报告。若 Pages 正处于未完成的发布中，等待既有工作流自带的延时复核，避免同时手动发布。
