---
description: "dsh 的角色系统，自由掌控每一个会话：全方位可视化自定义角色卡片（AGENTS.md / 模型 / 工具 / 技能 / MCP）；新建会话、团队 Lead 创建成员都来自预定义的角色卡片；自带极简群聊，成员消息一目了然。"
kind: "package-reference"
---

# dsh-agent-team-roles

[English](README.en.md) · 中文

给 dsh 的 agent team 定义一套**角色卡片**：每张卡片是一枚独立可选的 agent preset（文档里简称「角色」），
再加两个会话页签：「角色」配置页与「群聊」；新建会话、团队 Lead 创建成员都从角色卡片出发，整套按那张卡片来。
只延伸官方接口，不改 dsh 一个字节。

![新建会话：先选成员（角色），整套按该角色配置创建](https://raw.githubusercontent.com/StarSpacePX/dsh-agent-team-roles/main/docs/screenshots/new-session.png)

![会话页签「群聊」：成员状态、角色依赖图、全员消息](https://raw.githubusercontent.com/StarSpacePX/dsh-agent-team-roles/main/docs/screenshots/chat.png)

![角色配置页：能力行开关、按角色指定模型](https://raw.githubusercontent.com/StarSpacePX/dsh-agent-team-roles/main/docs/screenshots/roles.png)

## 它能做什么

| 能力 | 一句话 |
| --- | --- |
| 角色即 preset | 每个角色注册成一枚独立 preset，与内置的 `standard` / `cordis` / `ptc` / `minimal` 并列 |
| 开关式配置面板 | 过滤、只看被改过的行、整类三态开关、分类折叠；一次手势合并成一条批量请求 |
| 只引用，不新增 | 角色的能力行来自部署**当前**的预设，角色只改已有行，不凭空造行 |
| 角色独立 AGENTS.md | 角色目录那份顶替全局提示词，项目链照旧加载；插件页独立开关控制用拷贝加载器还是官方行 |
| 技能按角色隐藏 | 默认全量可见，名单里的技能在成员自己的作用域覆盖成不可见（技能注册表只并集，白名单做不到） |
| 模型按角色选用 | 每个角色可单独指定 provider / 模型 / 推理强度；留空跟随模板 |
| MCP 开关 | 关掉 = 该角色的 agent 看不到那台 MCP 服务器的工具（可见性过滤，不是再起连接） |
| 启用团队与成员绑定 | `set-team` 打开团队运行时，`bindMembers` 把新建成员绑到同名角色 |
| 会话页签「群聊」 | 不切会话聚合全员消息流，只读投影，不依赖任何外部数据库 |
| `@成员` 派发 | Lead 看到全部成员，`@名字` 直接投递；任务板变化会唤醒 Lead |
| 新建会话选成员 | 点新建先弹成员候选（角色配置里的成员 + 「默认」）；选中的角色把预设、模型、技能、MCP 与工具开关、角色 `AGENTS.md` 整套带进新会话；第三个子插件独立开关 |

## 安装

```powershell
dsh plugin --profile web add github:StarSpacePX/dsh-agent-team-roles
```

然后**重启 dsh**。宿主侧的新代码只在新进程里存在，热加载只覆盖客户端侧。

这条命令会把插件装进 profile 并**自动补进 `dsh.profile.bundles`**（不需要手工编辑 profile 的
`package.json`）。⚠️ 用 git 地址安装时，pnpm 默认阻止安装期构建脚本，报错里会打印要写进
`<DSH_HOME>/profiles/web/pnpm-workspace.yaml` 的 `allowBuilds` 条目，照抄后重跑即可。

本地开发时可以直接装目录：

```powershell
dsh plugin --profile web add link:D:/path/to/dsh-agent-team-roles
```

装完确认：`GET /state` 里有没有 `team` 段 —— 有就说明宿主侧是新代码。

## 快速开始

1. 会话页签栏打开「**角色**」页。
2. 最上面打开「**启用当前会话 teams**」——它会同时选上团队组合包并打开成员绑定。
   两步都会如实回报「已生效」或「已保存，重启 dsh 后生效」。
3. 「新建角色」：它默认以部署当前的预设为底，在能力行表里开关工具 / MCP，在技能页签按角色隐藏技能。角色 id 默认带 `team-` 前缀。
4. 把这个 preset 选给一个成员；之后在「群聊」页签看全员消息流。
5. 点「新建会话」→ 弹成员候选：选一个角色，新会话整套按该角色配置创建；选「使用默认」走官方原样，取消则不建。

## 配置

写在 profile 的 `cordis.patch.yml` 的 `config:` 段里：

| 键 | 默认 | 说明 |
| --- | --- | --- |
| `dir` | `null` | 角色数据目录；留空 = `<DSH_HOME>/agent-team-roles` |
| `prefix` | `"team-"` | 新建角色时 preset id 的前缀，避免与内置 preset 撞名 |
| `bindMembers` | `false` | 强制打开成员绑定；**改了要重启 dsh** |
| `home` | `null` | dsh 数据根目录；一般留空，走 `DSH_HOME` 或 `~/.dsh` |

```yaml
# <DSH_HOME>/profiles/web/cordis.patch.yml
config:
  prefix: team-
  bindMembers: false
```

细读：[配置项](docs/配置项.md)。

## 数据与卸载

- 数据全部在 `<DSH_HOME>/agent-team-roles/`：`roles.json` 索引 + 每个角色一个 `<id>/role.json` 与 `<id>/AGENTS.md`。
- 插件**不改** dsh 包、不改 shipped preset、不改 `~/.dsh/settings.yaml`。
- **卸载插件不会删数据。** 彻底清干净：卸插件 → 重启 dsh → 手动删掉 `agent-team-roles/` 目录。
- 备份就是拷这个目录；恢复就是把目录放回去再重启。

## 文档

全部说明在 [`docs/`](docs/README.md)，索引见那篇。最常看的三篇：
[配置项](docs/配置项.md) · [启用与成员绑定](docs/启用与成员绑定.md) · [日志](docs/日志.md)。

## 开发

下面的命令只在克隆仓库开发时可用（npm 包里不含 `tests/`）。

```powershell
npm test              # 全量测试
npm run test:drift    # 只跑产物一致性检查
npm run build:client  # 改了 src/client/** 后重建 lib/client.js
npm run accept:live   # 真机验收探针
```

## 许可

[MIT](LICENSE)。
