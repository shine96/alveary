# 路线图

按顺序做，代理接入排在最后。

## 1. 项目管理（已完成）

- [x] 本地数据存储，损坏时保留原文件
- [x] 新建、修改、删除、暂停项目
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
- [x] 热更新：只下载应用代码，只改界面时不用重启

## 3. 代理接入

- [x] 会话页：对话、确认操作、停下
- [x] 执行时遵守 Propolis 规则，并把 Bot 的操作写进审计
- [x] Claude Code（Claude Agent SDK），可以使用各厂商的模型
- [ ] 用各厂商的真实账号联调（目前只用模拟厂商测过）
- [x] 在应用里加密保存 API 密钥
- [x] 编排模式和蜂巢模式：多个 Bot 一起执行一件事
- [x] 输入框支持 skill、模型、思考程度和图片
- [ ] 蜂巢模式里由 Bot 发起决策和投票
- [x] 退出应用后保留对话，可以接着聊
- [ ] 会话页查看文件改动
- [ ] Codex（`codex app-server`）
- [ ] Pi（`pi --mode rpc`）
- [x] ACP：Kimi Code、Qwen Code、CodeBuddy Code、Qoder CLI、DeepSeek Harness、Hermes（试用）
- [ ] 用真实的 ACP 代理联调（目前只用模拟代理测过）
- [ ] 用自定义命令接入其他 ACP 代理
- [x] 内建各大模型厂商，magpie 等作为自定义供应商
- [ ] 显示 magpie 的额度
- [ ] Bot 自己把结论写进 Comb
- [ ] Bot 使用本机浏览器和桌面应用
