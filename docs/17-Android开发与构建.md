# Android 开发与构建

Android 版与桌面版共用 `apps/studio` 这一个 Tauri 2 应用。启动时前端调用 Rust 的 `capabilities` 命令，得到 `{ mobile, omr, logFolder }`，据此挂载桌面界面（`App.vue`）或手机界面（`mobile/MobileApp.vue`）。算法、曲库、播放与导出代码两端共用。

当前只交付 **Android 调试包**，不接入 `scripts/release.py`，没有签名与应用商店发布流程，也没有 iOS 版本。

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

在 `apps/studio` 中执行：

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
| 识谱引擎 | 内置 Audiveris | 不包含，APK 内无 Audiveris |
| 导入 | MusicXML、MXL、MIDI、电子版 PDF、图片、`.choir` | 除图片与扫描件外相同 |
| 导出 | 批量 ZIP 与单文件 | 每次一份 MP3 或 WAV，不做批量 |
| 保存 | 系统对话框 | 系统「另存为」对话框 |
| 日志 | 可打开日志文件夹 | 照常记录，不能打开文件夹 |
| 界面 | 三栏 | 竖屏单栏、底部面板，返回键逐层关闭面板再回曲库 |

手机端收到图片或没有矢量内容的 PDF 时，提示用户在电脑版导入并校对，再通过「分享」保存 `.choir` 传到手机。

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
- 导入图片与无矢量乐谱的 PDF：显示友好提示。PDF 先经过 MuPDF 解析线程，应用日志记录「矢量谱结构不明确」，说明 MuPDF WASM 在 WebView 内可运行。
- 深色模式跟随系统。

## 已知限制

- **未在真机验证。**aarch64 的 APK 已成功构建，但模拟器是 x86_64，没有运行过 arm64 代码。
- **没有验证真实的电子版乐谱 PDF。**仓库内没有这类样本，Android 上只验证了 PDF 解析链路可运行。
- **刚保存的文件可能暂时无法被选择导入。**在模拟器上，应用另存出的文件在系统文档选择器里显示为 0 B，立刻导入会读到空内容。同样内容的文件经 adb 推入后导入正常，所以内容本身没有问题。应用现在会提示“读到的文件是空的”。真机上是否出现，尚未验证。
- 切到后台后，Web Audio 播放可能被系统暂停，目前没有前台服务。
- 不处理从其他应用直接打开 `.choir` 文件（Android 意图），需用应用内的导入按钮选择文件。
- 没有批量导出。长曲在内存紧张的设备上导出可能失败。
- MuPDF 使用 AGPL 授权，公开发布 Android 版前需要按文档 11 复核授权与源码提供方式。
