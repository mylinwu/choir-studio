# Choir Studio · 诗班练习助手

内部测试版，默认离线使用。当前版本以 [应用配置](apps/desktop/package.json) 为准。详见 [新版本指南和限制](docs/14-兼容性迭代与验收.md)、[使用手册](docs/13-用户使用手册.md)、[构建说明](docs/10-跨平台构建与发布.md)。

## 开发

Windows 需要 Node 22.18+、Rust stable、MSVC C++ 工具和 Python 3.11+。依赖版本以锁文件为准。运行时由构建机下载，用户电脑无需开发环境。macOS 使用对应系统工具链，尚未完成实际验证。

1. 根目录执行 python scripts/prepare-engine.py，准备 .artifacts/omr。macOS Intel 添加 x86_64 参数。
2. 进入 apps/desktop，执行 npm ci，再执行 npm run desktop -- dev。浏览器调试使用 npm run dev。
3. 前端测试 npm test；原生测试 cargo test --release --locked --manifest-path src-tauri/Cargo.toml。语料见文档 09。
4. 开发离线网页执行 npm run build 和 node portable.mjs，结果在 .artifacts/web。E2E 从应用目录运行，CHROME、ONE、TWO 按测试需要指定。

## 打包

根目录执行 python scripts/release.py；Windows 也可用 ./scripts/build-win.ps1，Mac 使用 bash scripts/build-mac.sh。默认自动增加补丁版本，完整构建、检查并生成发布批次，成功后只保留同平台最新一批。

- python scripts/release.py --dry-run：只预览版本和路径。
- python scripts/release.py --keep-releases 3：保留同平台最近三批；0 表示全部保留。
- python scripts/release.py --platform web：仅发布网页和源码。
- python scripts/release.py --verify release/<版本>/<批次>：验证已有成品。

具体参数、失败回退和清理边界见 [构建说明](docs/10-跨平台构建与发布.md)。运行统一发布命令后，不必再手工运行 package-release.py。

## 文件管理

- apps/desktop：Vue、TypeScript、Rust 源码和应用测试；界面组件放 src/components，逐步按功能拆分。
- engines：第三方引擎的版本与校验配置，不保存开发运行时。
- resources：原始音色与本地示例；个人谱面、.choir 工程不入库。
- tests：跨模块语料和参考数据；tests/tooling 检查发布脚本安全性。
- prototypes：历史算法归档。
- scripts：可复用工具；release.py 是发布唯一实现。
- .artifacts：下载、开发运行时、staging 暂存、test 结果、logs 日志、backups 备份、archive 历史材料，均不入库。
- release：仅保存通过发布检查的交付批次，按版本、日期时间、提交和平台分层。

散落文件整理用 python scripts/organize-workspace.py 预览，加 --apply 执行。开发缓存的空间管理与发布包保留策略分别处理。
