# dsh-myMonitor

DSH 插件：在 DSH web 配置文件的输入区停靠栏中显示四个系统资源环（显存、内存、CPU、磁盘）。

[![ci](https://github.com/ShelMX/dsh-myMonitor/actions/workflows/ci.yml/badge.svg)](https://github.com/ShelMX/dsh-myMonitor/actions/workflows/ci.yml)
[![release](https://img.shields.io/github/v/release/ShelMX/dsh-myMonitor)](https://github.com/ShelMX/dsh-myMonitor/releases)
[![license](https://img.shields.io/badge/license-MIT%20%2F%20CC%20BY%204.0-blue)](LICENSE)

[Русский](README.md) · [English](README.en.md) · 中文

## 目录

- [状态与支持平台](#状态与支持平台)
- [功能](#功能)
- [截图或示意图](#截图或示意图)
- [安装](#安装)
- [配置](#配置)
- [依赖](#依赖)
- [安全](#安全)
- [开发](#开发)
- [发布](#发布)
- [限制](#限制)
- [许可证](#许可证)

## 状态与支持平台

| 参数 | 值 |
|---|---|
| 状态 | 进行中：等待所有者验收，尚未完成视觉确认 |
| 操作系统 | Ubuntu 24.04（已验证）；macOS —— 预期可用，未验证 |
| DSH | ≥ 0.2.2-rc.5，配置文件 `web` |
| 运行时 | Node ≥ 24.9.0（DSH 的 `engines` 要求） |
| 数据 | 无：没有数据库和外部存储，快照保存在宿主内存中 |
| 端口 | 没有自有端口：路由由 DSH 网络服务器提供 |

## 功能

| 功能 | 说明 | 限制 |
|---|---|---|
| 停靠栏中的四个环 | `conversation.composer.dock` 插槽中的 V·R·C·D 行；顺序固定 | 不可用的指标显示灰色「—」，其余环不会移动 |
| 宿主端指标采集 | 每秒一次：`/proc/stat`、`/proc/meminfo`、`/proc/loadavg`、`/proc/self/mountinfo` + `statfs`；显存通过 `nvidia-smi` | 频率由 `intervalMs` 设定（250–60000 毫秒） |
| 颜色区间 | 绿色 < 75%，黄色 75–94.9%，红色 ≥ 95% | 区间固定 |
| 点击打开详情面板 | 按指标显示：占用率、繁忙核心数、平均负载、挂载点列表 | 同时只有一个面板；Esc、点击外部或再次点击可关闭 |
| 数据过期提示 | 数据超过 5 个周期时环变暗；连续 3 次抓取失败标记为断开 | 阈值在客户端中硬编码 |
| 免改代码的配置 | 周期、繁忙核心阈值、磁盘刷新频率、文件系统排除、各指标开关 | 值写在配置文件的插件行中 |
| `nvidia-smi` 的稳健轮询 | 2 秒超时、不重叠；3 次失败后暂停 60 秒；缺少二进制时暂停 5 分钟 | 没有 NVIDIA GPU 时 V 环保持灰色 |

## 截图或示意图

![DSH 输入区停靠栏中的 V、R、C、D 四个环，以及点击打开的详情面板](docs/assets/rings.svg)

## 安装

```bash
git clone https://github.com/ShelMX/dsh-myMonitor.git
cd dsh-myMonitor
./install.sh            # 将捆绑包添加到 web 配置文件
./scripts/verify.sh     # 预期输出：verify: OK
```

安装后请重启配置文件（`dsh --profile web`），并在输入区停靠栏中检查环行。
完整协议见 [`AGENTS.en.md`](AGENTS.en.md)；参数见 [`docs/CONFIG.md`](docs/CONFIG.md)。

## 配置

值写在 `cordis.patch.yml` 的捆绑包行或配置文件覆盖中。

| 参数 | 默认值 | 含义 |
|---|---|---|
| `intervalMs` | `1000` | 所有指标的采样周期，250–60000 毫秒 |
| `coreBusyThresholdPct` | `50` | 核心利用率 ≥ 阈值即计为繁忙，0–100 |
| `diskRefreshMs` | `30000` | `statfs` 缓存有效期，5000–600000 毫秒 |
| `excludeFilesystems` | `[]` | 内置伪文件系统集合之外要排除的文件系统类型 |
| `metrics.cpu/ram/vram/disk` | `true` | 各指标的开关 |

含取值范围的完整列表见 [`docs/CONFIG.md`](docs/CONFIG.md)。

## 依赖

| 名称 | 用途 | 链接 | 版本 | 许可证 | 是否必需 |
|---|---|---|---|---|---|
| DeepSeek Harness | 宿主：网络服务器、插槽、locale、连接鉴权 | `https://github.com/deepseek-ai/deepseek-harness` | ≥ 0.2.2-rc.5 | MIT | 必需 |
| Node.js | 宿主插件的运行时 | `https://nodejs.org/` | ≥ 24.9.0 | MIT | 必需（经由 DSH） |
| `nvidia-smi` | 显存指标（随 NVIDIA 驱动安装） | `https://www.nvidia.com/` | — | 专有 | 可选：没有它时 V 环为灰色 |

## 安全

- 插件不持有秘密：它不读取也不存储任何内容；仓库中没有秘密，CI 运行 `scripts/repo_secret_scan.py`。
- `/mymonitor/snapshot` 路由由 DSH 网络服务器提供，并受 DSH 连接鉴权（`requestRejection`）保护；外部请求会被拒绝。
- 快照只包含聚合负载指标：没有进程名、文件内容、地址或个人数据。
- 路由只应答 GET，并带 `cache-control: no-store`。
- 漏洞请通过 [`SECURITY.en.md`](SECURITY.en.md) 报告，不要用公开 issue。

## 开发

```bash
node --test test/collector.test.mjs    # 18 个测试
./scripts/verify.sh                    # 语法 + 测试 + 秘密扫描
```

发布前检查 —— 项目的仓库设计规范（工作区，`docs/REPO-STANDARD.md`），§9。
架构见 [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md)，运维见 [`docs/OPERATIONS.md`](docs/OPERATIONS.md)。

## 发布

[`CHANGELOG.md`](CHANGELOG.md) 与 [Releases](https://github.com/ShelMX/dsh-myMonitor/releases)。

## 限制

- 仅已在 Ubuntu 24.04 的 `web` 配置文件上验证；macOS 与 desktop 配置文件预期可用但未验证。
- 显存需要 NVIDIA GPU 和 `PATH` 中的 `nvidia-smi`；没有它们时 V 环为灰色（原因在提示框中），其余指标照常工作。
- CPU 百分比需要第二个采样周期：第一秒显示「—」。
- 磁盘只覆盖实际挂载的文件系统（伪文件系统被过滤）；刷新频率不超过 `diskRefreshMs`，热插拔的挂载点在下次刷新时出现。
- 详情面板使用 CSS anchor positioning；浏览器不支持时通过 `position-try` 回退，否则面板出现在视口原点。
- 界面仅英文（`locale/en.json`）。

## 许可证

MIT（代码）/ [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)（文档）。
完整文本见 [`LICENSE`](LICENSE)。