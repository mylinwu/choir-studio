# Choir Studio · 诗班练习助手

0.2.0 内部测试版，默认离线使用。详见 [新版本指南和限制](docs/14-兼容性迭代与验收.md)、[使用手册](docs/13-用户使用手册.md)、[构建说明](docs/10-跨平台构建与发布.md)。

## 开发

Windows 需要 Node 22.18+、Rust stable、MSVC C++ 工具和 Python 3.11+。依赖版本以锁文件为准。运行时由构建机下载，用户电脑无需开发环境。macOS 使用对应系统工具链，尚未完成实际验证。

1. 在根目录执行 python scripts/prepare-engine.py。macOS Intel 在脚本后加 x86_64。资源保存到 .artifacts/omr。
2. 进入 apps/desktop，执行 npm ci，再执行 npm run desktop -- dev。浏览器调试使用 npm run dev。
3. npm test 和 cargo test --release --manifest-path src-tauri/Cargo.toml。语料准备见文档 09。缺失本地乐谱时真实样本回归不计为通过。
4. 运行 npm run build 后执行 node portable.mjs 生成单文件网页。端到端脚本从桌面应用目录运行，CHROME 指向测试用 Chromium。工作区需预建 .artifacts/test，ONE 和 TWO 指向可合法使用的两份旧样本。
5. Windows 安装包用 scripts/build-win.ps1，Mac 双架构脚本用 bash scripts/build-mac.sh。装好当前版本构建产物后执行 python scripts/package-release.py 打包及计算 SHA-256。

## 文件管理

- 正式代码在 apps/desktop。tests/reference 仅保存回归数据，prototypes 是历史算法归档。
- 个人谱面和示例工程不入库。resources/examples 可本地存放 .choir 示例，手动导入即可。
- 调试日志、试听文件、截图和开发用引擎放 .artifacts，发布件放 release/0.2.0。旧版独立保留。
- 保留 main 的 v0.1.0 基线，0.2.0 在 feature/0.2.0-score-compatibility 开发。仅本地 Git。
