<div align="center">

<img src="apps/studio/public/logo.png" width="88" alt="Choir Studio 标志" />

# Choir Studio · 诗班练习助手

**把乐谱变成每个声部都能跟练的音频。**

为诗班与合唱团准备的本地练习工具：导入乐谱、校对声部、分部试听，再把练习音频交给团员。

![阶段：测试版](https://img.shields.io/badge/阶段-测试版-D69A42)
![Windows x64](https://img.shields.io/badge/Windows-10%20%2F%2011%20x64-607BC1)
![Android 调试版](https://img.shields.io/badge/Android-调试版-607BC1)
![本地离线](https://img.shields.io/badge/使用方式-本地离线-439D85)
![技术栈](https://img.shields.io/badge/技术栈-Tauri%202%20%2B%20Vue%203-555555)

[下载安装包](https://github.com/mylinwu/choir-studio/releases) · [使用手册](docs/13-用户使用手册.md) · [更新记录](CHANGELOG.md) · [反馈问题](https://github.com/mylinwu/choir-studio/issues)

</div>

## 从一份乐谱，到一套练习音频

排练前，指挥可以检查导入结果、调整声部与速度，批量导出练习包；团员可以独听自己的声部、突出该部，或关掉该部检验自己能否唱稳。

应用无需账号，曲库和工程保存在本机。首次启动曲库为空，请导入自己的乐谱。

![四声部练习界面：五线谱、声部控制和播放栏](docs/images/practice.png)

*截图使用专为演示生成的四声部练习谱，不包含个人曲库或第三方谱本。*

## 可以做什么

| 环节 | 功能 |
| --- | --- |
| 导入 | MusicXML / MXL、MIDI、PDF、图片和 `.choir` 工程；优先使用 MusicXML / MXL |
| 识谱 | 桌面版和 Android 均可离线识别简谱、五线谱图片及扫描 PDF。桌面版还支持多图排序和旋转后合并 |
| 校对 | 五线谱、原谱与音符视图；修改音高、时值和声部分配，支持撤销与重做 |
| 跟练 | 独奏、静音、逐音轨音色和音量、突出声部、缺部练习、速度调整、A / B 循环、预备一小节、可分享的练习段落与渐进跟练 |
| 导出 | 按全曲或选段生成 MP3 / WAV 练习包；四声部组合可生成 13 份，附加钢琴伴奏时可生成 27 份 |
| 保存 | 通过 `.choir` 保存和传递工程，可选择是否包含原谱；支持导出 MIDI |
| 诊断 | 设置中查看错误统计；桌面版可打开本地日志文件夹，方便反馈问题 |
| 手机 | Android 版（调试包）提供手机界面：跟练、校对、导出单份音频、保存 `.choir`、拍照识谱 |

![导出窗口：合唱、独立声部、突出声部和缺声部组合](docs/images/export.png)

> 识谱结果需要人工校对。图片质量、反复、延音、声部交叉等都可能影响结果；正式分发练习包前，请逐部抽听。当前能力与实测范围见 [兼容性与验收记录](docs/14-兼容性迭代与验收.md)。

## 下载与安装

前往 **[GitHub Releases](https://github.com/mylinwu/choir-studio/releases)**，展开对应版本的 **Assets**，按下表选择。若列表为空，表示尚无公开安装包；Release 草稿仅仓库维护者可见。

| 文件名后缀 | 适用场景 | 使用方法 |
| --- | --- | --- |
| `windows-x64-Setup.exe` | Windows 10 / 11 x64，常规安装 | 运行安装程序；缺少 WebView2 时需要联网下载 |
| `windows-x64-Offline.exe` | Windows 10 / 11 x64，需要离线安装 | 包含离线 WebView2 安装程序，体积较大 |
| `windows-x64-Portable.zip` | 已安装 WebView2，希望解压运行 | **完整解压**，运行 `ChoirStudio/ChoirStudio.exe`，保留旁边的 `Audiveris` 目录 |
| `Web.zip` | 希望使用离线网页 | 解压后用近期 Chrome 打开 `ChoirStudio-Offline.html`；无原生识谱引擎，曲库与桌面版分开 |
| `Source.zip` | 需要对应构建源码 | 本次构建的源码快照，不能作为安装包运行 |

版本号会出现在文件名中。GitHub 自动附带的 `Source code (zip)` / `Source code (tar.gz)` 是仓库源码，不是安装程序。下载后可使用随附 `SHA256SUMS.txt` 核对文件完整性。

**平台状态：**Windows x64 已有构建与应用冒烟测试。macOS 提供 Apple Silicon / Intel 构建入口，最低系统版本配置为 macOS 13，尚未完成 Mac 实机构建、签名、公证和安装验证。交付平台以每个 Release 的实际附件为准。

**Android：**可构建签名内测 APK。「导入」可拍照、从相册选图或选择扫描 PDF。构建与限制见 [Android 开发与构建](docs/17-Android开发与构建.md)。

**测试版说明：**当前安装包未签名，尚未完成全新设备安装与断网验收；请备份重要 `.choir` 工程。公开分发前的第三方授权事项见 [依赖与授权](docs/11-第三方依赖与授权.md)。

## 图片与扫描 PDF 识谱

在桌面版或 Android 的「导入」中选择「自动识别」。电子 PDF 优先读取谱面结构。遇到扫描 PDF 时，MuPDF 按页渲染灰度图，Dolce 将整份谱转换为 MusicXML，导入后可对照原谱逐声部试听。识别出错时，可手动指定「简谱」或「五线谱」重试。不同谱种请分开导入。

Dolce 识别出单声部简谱后，会按调号、拍型和旋律自动生成「钢琴和弦伴奏」，默认音量 40%。可以在声部面板静音、独奏或调节音量。桌面导出时勾选伴奏，Android 可选「仅伴奏」或「合唱含伴奏」。钢琴声道可选经典柱式、流动分解、阿尔贝蒂、宽距琶音、三连分解、往返分解、抒情长音和爵士切分。点当前风格可按旋律和拍号重配。部分小节会按旋律在中间换和弦。钢琴伴奏混响默认「自然」，可调整或关闭，播放与音频导出使用相同设置。播放时切换会重新合成并从当前位置续播。切换会替换手动修改的伴奏，可在当前工程内点「撤销切换」恢复。

Android 通过应用内「选择文件」可导入不超过 160 MB 的 PDF；超过 16 MB 时，工程只保存识谱预览页，请另外保留原 PDF。通过其他应用分享或「打开方式」发送的文件仍以 64 MB 为限。Dolce 每次最多处理 Android 12 页、桌面 40 页。五线谱可在桌面选择 Audiveris，Android 单张五线谱图片可选择 homr。识别结果请核对调号、八度点、节奏和每页首末小节。

## 五分钟开始练习

1. **导入一首歌。**打开「导入乐谱」，优先选择 MusicXML / MXL；也可导入 MIDI、PDF、图片或 `.choir` 工程。
2. **先听自己的声部。**按 `1`～`4` 切换女高、女低、男高、男低，按 `0` 恢复合唱，按空格播放或暂停。
3. **把难处放慢。**调整底部速度，在起点按 `A`、终点按 `B`，反复练习同一段。
4. **对照原谱校对。**检查音高、节奏、休止与声部分配；需要时使用「校对」和「分配」。
5. **导出或继续保存。**通过「导出」生成练习音频，通过「分享」保存 `.choir` 工程，便于下次继续或换电脑使用。

完整操作、工程备份和常见问题见 [用户使用手册](docs/13-用户使用手册.md)。

## 本地开发

前端使用 Vue 3、TypeScript 和 Vite，桌面端使用 Tauri 2 / Rust。Windows 开发环境需要 Node.js 22.18+、Python 3.11+、Rust stable、MSVC C++ 工具和 Windows SDK；依赖版本以锁文件为准。macOS 需要对应系统工具链和 Xcode 命令行工具。

在仓库根目录准备识谱运行时（首次需要联网）：

```bash
python scripts/prepare-engine.py
# macOS Intel 使用：python3 scripts/prepare-engine.py x86_64
```

启动桌面应用：

```bash
cd apps/studio
npm ci
npm run desktop -- dev
```

浏览器调试使用 `npm run dev`，浏览器模式不具备原生识谱与日志目录打开能力。在地址后加 `?mobile` 可以查看手机界面。

构建 Android 调试包（需要 JDK 21、Android SDK 与 NDK，详见 [文档 17](docs/17-Android开发与构建.md)）：

```bash
# 在 apps/studio 中执行
npx tauri android build --debug --apk --target x86_64 --target aarch64
```

```bash
# 在 apps/studio 中执行
npm test
npm run build
cargo test --release --locked --manifest-path src-tauri/Cargo.toml

# 生成开发用离线网页，输出到 .artifacts/web
node portable.mjs
```

## 构建与发布

在仓库根目录执行统一发布入口：

```bash
# 自动增加补丁版本，完成测试、构建、归档与校验
python scripts/release.py

# 只查看计划，不构建或修改版本
python scripts/release.py --dry-run

# 保留同平台最近三批；0 表示全部保留
python scripts/release.py --keep-releases 3
```

Windows 可使用 `./scripts/build-win.ps1`，Mac 在对应系统上使用 `bash scripts/build-mac.sh`。成品写入 `release/<版本>/<批次>/`；默认只保留同平台最新成功批次。统一入口已包含打包，不必再运行 `package-release.py`。

**本地打包与上传 GitHub 是两个步骤。**本地 `release/` 不入 Git；将通过校验的安装包作为 Release 附件上传，使用者才可以在 GitHub 下载。

- [构建参数、版本管理与清理规则](docs/10-跨平台构建与发布.md)
- [GitHub Release 发布步骤与职责](docs/16-GitHub发布指南.md)

## 项目结构与文档

```text
apps/studio/   桌面与 Android 共用的 Tauri 应用：前端（含手机界面）、Rust 原生代码与应用测试
engines/        识谱引擎版本与资源校验配置
resources/      音色资源与本地示例
scripts/        构建、发布与工作区整理工具
tests/         跨模块参考数据与发布工具测试
docs/          用户手册、设计文档、验收记录与发布指南
prototypes/    历史原型与算法归档
```

`.artifacts/` 保存本地运行时、缓存、日志和测试产物，`release/` 保存校验后的交付批次，两者均不入库。个人谱面与 `.choir` 工程也不入库。散落文件可用 `python scripts/organize-workspace.py` 预览整理，加 `--apply` 执行。

常用文档：[产品需求](docs/01-产品需求说明书.md) · [系统架构](docs/02-系统架构设计.md) · [工程格式](docs/08-工程文件格式.md) · [测试计划](docs/09-测试计划与验收标准.md) · [本地日志](docs/15-错误捕获与本地日志.md) · [Android 构建](docs/17-Android开发与构建.md)

## 反馈与参与

欢迎通过 [Issues](https://github.com/mylinwu/choir-studio/issues) 提交问题或建议。反馈时请附上应用版本、操作系统、复现步骤、预期结果与实际结果。桌面版可在「设置 → 故障诊断日志」打开日志文件夹。

提交谱面或日志前，请移除个人信息，并确认素材允许分享。涉及识谱问题时，清晰的原稿与出错小节更有助于定位。

## 第三方与授权

感谢 [Dolce](https://github.com/lodebar2026/dolce)、[PaddleOCR](https://github.com/PaddlePaddle/PaddleOCR)、[Audiveris](https://github.com/Audiveris/audiveris)、[MuPDF](https://mupdf.com/)、[OpenSheetMusicDisplay](https://github.com/opensheetmusicdisplay/opensheetmusicdisplay)、[Tauri](https://tauri.app/) 以及其他依赖项目。

钢琴采样来自 **Salamander Grand Piano / Alexander Holm**，采用 [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/)，应用使用了经裁切、转换与调整的采样。分发导出音频时请保留相应署名。

各第三方组件适用其自身许可。本仓库尚未声明统一的项目开源许可证，不能据此推定可按 MIT 等许可使用；公开分发所需的授权确认、源码提供与组件说明见 [第三方依赖与授权](docs/11-第三方依赖与授权.md)。
