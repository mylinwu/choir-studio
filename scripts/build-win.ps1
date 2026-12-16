param([switch]$Offline)
$ErrorActionPreference='Stop'
Set-Location "$PSScriptRoot/../apps/desktop"
npm ci --no-audit --no-fund
if($LASTEXITCODE){throw "依赖安装失败"}
npm test
if($LASTEXITCODE){throw "前端测试失败"}
cargo test --release --manifest-path src-tauri/Cargo.toml
if($LASTEXITCODE){throw "原生测试失败"}
if($Offline){npm run desktop -- build --bundles nsis --config src-tauri/offline.json}
else{npm run desktop -- build --bundles nsis}
if($LASTEXITCODE){throw "构建失败"}
Get-FileHash src-tauri/target/release/bundle/nsis/*.exe
