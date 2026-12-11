# 验证记录

日期：2026-12-11。环境：Windows、Node.js v24.15.0、Windows PowerShell 5.1。

## 自动验证

- `npm install --ignore-scripts`：安装成功，安装时 npm audit 报告 0 个已知漏洞。
- `npm run check`：JavaScript 语法检查通过。
- `npm test`：20 项测试全部通过，包括文件读写、权限边界、审批生命周期、中文输出、进程超时／取消和真实 HTTP MCP 客户端调用。
- `npm run setup`：初始化只读配置、工作区和本机随机凭据。
- 启动本机服务后执行 `npm run smoke`：通过 stdio 适配器发现 13 个工具，成功读取权限和列出工作区；链路为 stdio → 带凭据 HTTP → 本机服务。

## 页面检查

- 使用浏览器检查控制台布局和未认证状态；页面明确提示通过本机启动器打开认证面板。
- 浏览器未记录 JavaScript error。
- 管理接口的鉴权、跨 Origin、Host 校验，以及管理员批准操作的 HTTP 流程由自动测试覆盖。

## 未验证的外部步骤

- 未安装或运行官方 tunnel-client；隧道脚本依据官方当前文档编写。
- 未在用户 Platform 账户创建 Tunnel、关联 ChatGPT 工作区或配置 runtime key。
- 未在 ChatGPT 网页账户安装自定义 MCP 插件或进行云端到本机的实际调用。
- 不把本机测试结果视为 ChatGPT 账户接入成功。

接入步骤见 README.md 第 3 节。需要账户支持自定义 MCP 和 Secure MCP Tunnel。
