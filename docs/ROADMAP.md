# 路线图

按顺序做，代理接入排在最后。

## 1. 蜂巢管理（已完成）

- [x] 本地数据存储，损坏时保留原文件
- [x] 新建、修改、删除、暂停蜂巢
- [x] Bees：添加、编辑、移除 Bot，内建角色模板
- [x] Waggle：消息筛选、详情和留言
- [x] Comb：记忆的添加、编辑、停用、删除和搜索
- [x] Quorum：发起决策，批准、附条件批准、否决、撤回
- [x] Propolis：权限规则、停下所有 Bot、审计记录和 CSV 导出
- [x] Computer：macOS 授权状态和项目文件夹
- [x] ⌘K 搜索

## 2. 发布准备

- [ ] 选择开源许可证
- [x] 应用图标、macOS 和 Windows 安装包，由 GitHub Actions 发布
- [ ] 代码签名和 macOS 公证（需要开发者证书）
- [ ] 在真实的 Windows 电脑上完整测试
- [x] 自动更新：后台下载，重启或退出时安装

## 3. 代理接入

- [x] 会话页：对话、确认操作、停下
- [x] 执行时遵守 Propolis 规则，并把 Bot 的操作写进审计
- [x] Claude Code（Claude Agent SDK），可以经由 magpie 请求模型
- [ ] 用真实账号和真实 magpie 联调 Claude Code（目前只用模拟模型测过）
- [ ] 在应用里安全保存 API 密钥（从访达启动时读不到环境变量）
- [ ] 会话页查看文件改动，关闭应用后保留对话
- [ ] Codex（`codex app-server`）
- [ ] Pi（`pi --mode rpc`）
- [ ] ACP，以及用自定义命令接入外置 Bot
- [ ] 从 magpie 的模型列表里选择，显示额度
- [ ] 派新工作：拆分、分派、投票，Bot 自己写 Waggle 和 Comb
- [ ] Bot 使用本机浏览器和桌面应用
