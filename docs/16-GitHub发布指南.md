# GitHub Release 发布指南

本指南将本地构建与 GitHub 下载连接起来。项目仓库为 [mylinwu/choir-studio](https://github.com/mylinwu/choir-studio)。

## 下载与可见性

安装包需作为附件上传到 [Releases](https://github.com/mylinwu/choir-studio/releases)，并公开发布，使用者才能下载。提交源码、本地打包、创建 Git 标签都不会自动上传安装包。

草稿仅维护者可见；公开测试版本应标记 Pre-release。README 指向 Releases 列表，可显示测试版本，不依赖仅指向正式版本的 `/releases/latest`。GitHub 自动附带的 Source code 是标签源码，项目额外生成的 Source.zip 是参与该批构建的工作区源码快照。

## 发布前检查

1. 核对 [第三方依赖与授权](11-第三方依赖与授权.md)。现有文档记录了 MuPDF / Audiveris、编码器和采样等公开分发待确认事项，仓库尚未声明统一项目许可证，许可与商业授权选择需要维护者决定。
2. 核对验证范围。当前 Windows 包未签名，尚未完成全新设备安装与断网验收；Mac 不能在没有实际 DMG 时列为可下载平台。
3. 检查源码与附件是否包含个人谱本、工程、凭据或不适合公开的材料。

## 构建并验证

```powershell
# 仓库根目录；会自动增加补丁版本
python scripts/release.py

# 验证已有批次，不会升版或重新构建；替换为实际目录
python scripts/release.py --verify release/0.2.1/20261217-102030-16daaed-windows
```

上传已有成品时不要再次构建，否则会生成新版本。同一 Release 的安装包、源码包、manifest 与 SHA-256 清单应来自同一批次。

统一脚本支持带工作区修改构建，此时 manifest 的 revision 是构建前的基线提交，未必包含实际构建的所有改动。应将源码 ZIP 与目标提交比对后确定标签目标，保留原始 manifest，不改写构建记录。

## 上传为草稿

GitHub CLI 需要已登录并拥有仓库写权限。用 `gh auth status` 检查；未登录时，账号持有人完成 `gh auth login` 的浏览器认证。

以下为 0.2.1 Windows 示例。在根目录执行，先将 UTF-8 发布说明放入 `$notesPath`，并将 `$releaseCommit` 替换为与该批源码匹配、已推送的完整提交 SHA。

```powershell
$batchPath = 'release/0.2.1/20261217-102030-16daaed-windows'
$notesPath = '.artifacts/github-release-v0.2.1.md'
$releaseCommit = '<与该批源码匹配的完整提交 SHA>'

python scripts/release.py --verify $batchPath
if ($LASTEXITCODE) { throw '校验失败，停止上传' }

gh release create v0.2.1 --repo mylinwu/choir-studio --target $releaseCommit --draft --prerelease --title 'Choir Studio 0.2.1 · 测试版' --notes-file $notesPath
if ($LASTEXITCODE) { throw '创建草稿失败，停止上传' }

$assetPaths = @(Get-ChildItem -LiteralPath $batchPath -Recurse -File | Where-Object { $_.Name -ne '使用说明.txt' } | ForEach-Object { $_.FullName })
# GitHub 会规范化附件名，中文名可能变成 default.txt；上传时使用英文文件名
$usagePath = '.artifacts/Usage-0.2.1.txt'
Copy-Item -LiteralPath "$batchPath/使用说明.txt" -Destination $usagePath
$assetPaths += $usagePath
gh release upload v0.2.1 @assetPaths --repo mylinwu/choir-studio
if ($LASTEXITCODE) { throw '附件上传失败，请检查草稿' }

gh release view v0.2.1 --repo mylinwu/choir-studio --json url,isDraft,isPrerelease,assets
```

附件包括 Setup、Offline、Portable、Web、Source、Usage、manifest 与 SHA256SUMS。GitHub 附件列表为平铺形式，当前批次文件名互不冲突；校验清单的相对路径仍指本地批次目录。验证下载件时按清单恢复 Windows-x64、Web、Source 目录，并将 Usage-0.2.1.txt 还原为使用说明.txt，或按对应文件逐一比对 SHA-256。

网络中断后先检查已上传附件，仅重传缺失或不完整的文件。不要未经核对就覆盖其他版本附件。上传失败不影响本地成品。

## 公开发布

确认附件、说明以及公开分发条件后，在网页打开草稿并选择 Publish release；也可执行：

```powershell
gh release edit v0.2.1 --repo mylinwu/choir-studio --draft=false --prerelease --latest=false
```

该操作会向仓库访问者公开全部附件。发布后检查 Releases 页面、README 下载入口及实际下载链接。测试版保留 Pre-release 标识。

GitHub 当前要求单个附件小于 2 GiB，见 [Release 说明](https://docs.github.com/en/repositories/releasing-projects-on-github/about-releases)。草稿和发布操作见 [官方发布文档](https://docs.github.com/en/repositories/releasing-projects-on-github/managing-releases-in-a-repository)。

## 助手与维护者的分工

助手可以修改 README、准备截图、构建与校验、整理说明、创建 Release、上传附件并核对结果。本机已有有效 GitHub 登录和写权限时，这些步骤无需维护者手工点击。

账号登录、双重验证和未授权的组织权限审批需要账号持有人操作。项目许可与商业授权选择需要维护者决定。正式签名包所需的 Windows 代码签名证书、Apple Developer 账号及签名、公证凭据需维护者提供或授权配置；普通 GitHub Release 附件上传本身不要求购买这些证书。

当前采用本地构建后上传方式，尚未配置推送标签后自动构建的 GitHub Actions。以后接入 CI 时应复用现有测试与校验。
