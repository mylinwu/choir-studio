# Android 开发与构建

Android 版与桌面版共用 `apps/studio` 这一个 Tauri 2 应用。启动时前端调用 Rust 的 `capabilities` 命令，得到 `{ mobile, omr, imageOmr, logFolder }`，据此选择界面和可用的导入入口。曲库、播放与导出代码两端共用。

Android 交付带固定签名的 **release APK**，由 `scripts/build-android.py` 构建，不属于 `scripts/release.py` 的桌面发布批次；没有应用商店发布流程，也没有 iOS 版本。

## 环境要求

| 项目 | 要求 |
| --- | --- |
| JDK | 21，设置 `JAVA_HOME`（例如 `C:\Program Files\Java\jdk-21`） |
| Android SDK | 设置 `ANDROID_HOME`；需要 platform-tools、build-tools 与 platforms;android-36 |
| NDK | r27c（27.2.12479018），设置 `NDK_HOME=<Sdk>\ndk\27.2.12479018` |
| Rust 目标 | `rustup target add aarch64-linux-android armv7-linux-androideabi i686-linux-android x86_64-linux-android` |
| 其他 | 与桌面版相同的 Node.js、Rust 工具链 |

`gen/android/app/build.gradle.kts` 的 `compileSdk` 与 `targetSdk` 固定为 36，与上表 SDK 一致。重新执行 `tauri android init` 会按 Tauri 模板覆盖它，需再改回已安装的版本。

## 常用命令

首次编译 Android 调试包或调试应用前，在仓库根目录执行 `python scripts/prepare_homr.py` 准备固定版本的 homr 模型。已有上游权重时可以用 `--cache <目录>` 校验并复用。发布脚本会自动执行权重准备。

然后在 `apps/studio` 中执行：

```powershell
npm ci
# 调试 APK：x86_64 供模拟器，aarch64 供真机
npx tauri android build --debug --apk --target x86_64 --target aarch64
# 等价脚本（默认编译全部四种架构，耗时更长、体积更大）
npm run android:build
# 连接设备或模拟器进行热更新开发
npm run android:dev
```

产物位于 `src-tauri/gen/android/app/build/outputs/apk/universal/debug/app-universal-debug.apk`。调试包没有精简符号：仅 x86_64 约 152 MB，x86_64 加 aarch64 约 295 MB。

Tauri 的 Gradle 插件通过 `npm run -- tauri ...` 调用命令行，所以 `package.json` 必须保留 `tauri` 脚本。`desktop` 脚本继续保留，与原桌面命令兼容。

安装与启动：

```powershell
adb install -r <apk 路径>
adb shell am start -n studio.choir.app/.MainActivity
```

## 与桌面版的差异

| 项目 | 桌面版 | Android 版 |
| --- | --- | --- |
| 应用标识 | `studio.choir.desktop` | `studio.choir.app`（`tauri.android.conf.json`） |
| 识谱引擎 | Dolce、Audiveris | Dolce、homr，模型打入 APK，安装后可离线使用 |
| 导入 | MusicXML、MXL、MIDI、电子及扫描 PDF、图片、`.choir` | MusicXML、MXL、MIDI、电子及扫描 PDF、简谱及五线谱图片、`.choir` |
| 导出 | 批量 ZIP 与单文件 | 每次一份 MP3 或 WAV，不做批量 |
| 保存 | 系统对话框 | 系统「另存为」对话框 |
| 日志 | 可打开日志文件夹 | 照常记录，不能打开文件夹 |
| 界面 | 三栏 | 竖屏单栏、底部面板，返回键逐层关闭面板再回曲库 |

## 手机端拍照识谱

1. 在曲库点「导入」，选「拍照识谱」或「从相册选图」。使用一张完整的印刷简谱或五线谱，镜头尽量正对纸面。
2. 识别成功后自动打开练习页。点击一个声部按钮可独奏，点「原谱」能看拍下的谱面，点「校对」可以核对识出的音符。
3. 双谱表各有两个明确的 MusicXML 声部时，按谱表顺序和声部编号映射为 SATB，保留同音、交叉和独立时值。四声部命名可继续在应用中调整。

Android 的「五线谱」照片模式包含五个固定版本的 homr 模型，由 `src-tauri/src/mobile_homr.rs` 在后台调用 Partsong 的原生 homr 移植，转换出 MusicXML 后交给现有导入器。扫描 PDF 和简谱使用 Dolce 与内嵌的 PP-OCR 模型，按页渲染后整份识别。扫描 PDF 每次最多 12 页。[调研与样本对照](18-手机端图片识谱调研.md) · [引擎与权重署名](../engines/homr/NOTICE.txt)

## 代码位置

- Rust：`src-tauri/src/lib.rs`（`run()` 与 `capabilities`）、`main.rs`（桌面入口，只调用 `run()`）。
- SQLite：桌面端链接系统库，Android 端用 `libsqlite3-sys` 的 `bundled` 特性随应用编译，调用代码与 `roundtrip` 测试不变。
- 前端：`src/platform/`（平台判断与提示文案）、`src/composables/`（桌面与手机共用的编辑、偏好逻辑）、`src/mobile/`（手机界面）。
- 浏览器调试：`npm run build` 后用 `vite preview` 打开，地址加 `?mobile` 可以在浏览器里看到手机界面。

## 在中国大陆构建的注意事项

`gradle-wrapper.properties` 指向官方的 `services.gradle.org`。若握手失败，可以把 `gradle-9.9.2-bin.zip` 从镜像下载后放入 `%USERPROFILE%\.gradle\wrapper\dists\gradle-9.9.2-bin\<哈希目录>\`（目录在首次失败时自动创建），Wrapper 会直接使用，不必修改仓库文件。Google Maven 偶尔出现 TLS 握手中断，重试通常可以恢复，已下载的部分会被缓存。

## 已验证范围

在 Android 模拟器（Medium_Phone_API_36.0，x86_64，Android 16）上用调试 APK 验证：

- 应用启动，进入手机界面；SQLite 曲库可写，强制停止并重启后歌曲仍在。
- 通过系统文件选择器导入 `.choir`、MusicXML（MXL）；原谱与五线谱正常显示。
- 播放有声（系统出现本应用的音频流），时间与小节跟随；点声部按钮可独奏；「速度与循环」面板可用，返回键先关闭面板，再回到曲库。混音面板和 A/B 循环只在浏览器的手机视图里测过，没有在设备上逐项操作。
- 校对：点击音符、修改、应用、撤销、重做。
- 导出一份 MP3：保存对话框带正确文件名，文件为有效的 MPEG-1 Layer 3，约 1.35 MB。
- 保存 `.choir`：文件是有效的 zip，用 adb 推回设备后可重新导入。
- 导入无矢量乐谱的 PDF：显示桌面识谱提示。PDF 先经过 MuPDF 解析线程，应用日志记录「矢量谱结构不明确」，说明 MuPDF WASM 在 WebView 内可运行。
- 深色模式跟随系统。

## 已知限制

- **未在真机验证。**aarch64 的 APK 已成功构建，但模拟器是 x86_64，没有运行过 arm64 代码。
- **没有验证真实的电子版乐谱 PDF。**仓库内没有这类样本，Android 上只验证了 PDF 解析链路可运行。
- **刚保存的文件可能暂时无法被选择导入。**在模拟器上，应用另存出的文件在系统文档选择器里显示为 0 B，立刻导入会读到空内容。同样内容的文件经 adb 推入后导入正常，所以内容本身没有问题。应用现在会提示“读到的文件是空的”。真机上是否出现，尚未验证。
- 切到后台后，Web Audio 播放可能被系统暂停，目前没有前台服务。
- 支持从微信等应用用「打开方式」或分享打开 PDF、XML、MusicXML：`MainActivity` 把文件复制到 `cache/incoming`，前端经 `take_incoming` 命令取走并自动导入。尚未在真机验证，且不处理 `.choir` 文件。

- 没有批量导出。长曲在内存紧张的设备上导出可能失败。
- MuPDF 使用 AGPL 授权，公开发布 Android 版前需要按文档 11 复核授权与源码提供方式。

## 打包 release 包

```powershell
python scripts/build-android.py                  # 升补丁版本，只编 aarch64（真机）
python scripts/build-android.py --targets aarch64 x86_64   # 加 x86_64，供模拟器验证
python scripts/build-android.py --dry-run        # 只做预检，不改版本
python scripts/build-android.py --bump none --force --skip-tests   # 同版本重打
```

也可以在 `apps/studio` 执行 `npm run android:release`。脚本按顺序做：

1. **预检**：JDK、SDK、NDK、Rust 目标、`keystore.properties` 是否完整、密钥库能否打开，以及密钥指纹是否等于 `scripts/android-signing.json` 里固定的值。任何一项不满足都在改动版本号之前停止，因此不会产出未签名的包，也不会用错密钥。
2. **升版**：与 `release.py` 共用同一批版本文件；之后任何一步失败都会回退版本号。
3. **前端测试**（`--skip-tests` 可跳过）、**构建**（`tauri android build --apk --ci`，完整日志在 `.artifacts/android-build.log`，结束后列出不在已知无害清单里的警告）。
4. **验包**：`apksigner` 校验签名且证书指纹等于固定值，`aapt2` 核对包名、版本名和 ABI。
5. **归档**到 `release/<版本>/android/`：APK、`SHA256SUMS.txt`、`build-info.json`；默认只保留最近一个版本的 android 目录（`--keep-releases`）。

### 稳定签名

- 密钥库在仓库外：`%USERPROFILE%\.choir-studio\release.jks`，别名 `choir`。口令和路径写在被 git 忽略的 `src-tauri/gen/android/keystore.properties`（`storeFile`、`storePassword`、`keyAlias`、`keyPassword`）。
- 证书 SHA-256 指纹固定在仓库的 `scripts/android-signing.json`。换密钥会让已安装的应用无法升级，所以指纹不符时脚本直接拒绝构建；确实要换密钥必须有意识地修改这个文件。
- debug 包与 release 包使用同一把密钥，可以互相覆盖安装，不必先卸载。
- **备份密钥库和口令**到仓库以外的安全位置。丢失后只能换新密钥，所有用户需要卸载重装。

### 为什么比以前快

之前每次构建 `choir-studio` 这个 Rust crate 会编译两次（Tauri 命令行一次，Gradle 又调用一次），每次 60 到 90 秒。原因是 build script 监听了不存在的 `src-tauri/capabilities` 目录，Cargo 对不存在的监听路径永远判为过期。现在目录里放了 `.gitkeep`，Gradle 那一次只需约 1 秒。`gradle.properties` 另外开启了并行与构建缓存，把 Gradle 内存提到 4 GB。

实测（aarch64，本机）：旧流程约 240 秒，现在约 100 秒。没有源码改动时，Tauri 重新生成前端产物（`dist`）会使 Cargo 重编译一次，约 90 秒，这是预期行为。

### 构建日志里的已知警告

以下警告已确认无害，不需要处理：包名以 `.app` 结尾的提示（改包名会让已安装的应用无法升级）、Windows 未开启开发者模式导致符号链接改为复制、AGP 与 Java 8 的弃用提示（已在 `gradle.properties` 里隐藏）、Vite 的分块体积提示。重新执行 `tauri android init` 会覆盖 `gen/android` 下的这些配置，需要照本节重新加上。
