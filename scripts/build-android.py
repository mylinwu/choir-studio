"""Android 发布包：预检、升版、构建、验签、归档。Python 3.11+。

与 scripts/release.py 共用版本文件与发布锁，但不属于桌面发布批次。
"""
from __future__ import annotations

import argparse
import hashlib
import json
import os
import re
import shutil
import subprocess
import sys
import time
from datetime import datetime, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import release as rel  # noqa: E402
import prepare_homr  # noqa: E402

ROOT = rel.ROOT
APP = ROOT / rel.APP_DIR
ANDROID = APP / 'src-tauri/gen/android'
APK = ANDROID / 'app/build/outputs/apk/universal/release/app-universal-release.apk'
PIN = ROOT / 'scripts/android-signing.json'
PACKAGE = 'studio.choir.app'
ABI = {'aarch64': 'arm64-v8a', 'armv7': 'armeabi-v7a', 'i686': 'x86', 'x86_64': 'x86_64'}
SHORT = {'aarch64': 'arm64', 'armv7': 'armv7', 'i686': 'x86', 'x86_64': 'x86_64'}
# 已确认无害的警告；其余警告会在构建结束后列出，避免新问题被淹没。
HARMLESS = re.compile(
    r'symlink creation was denied|bundle identifier .* ends with|chunkSizeWarningLimit|'
    r'android\.sync\.suppressAgpWarnings|deprecated|obsolete|Deprecated Gradle|--warning-mode|'
    r'docs\.gradle\.org|Problems report|Chunk size|dynamic import|rolldown|"[^"]*" is imported',
    re.I)
ANSI = re.compile(r'\x1b\[[0-9;]*m')


def parse_properties(text):
    values = {}
    for line in text.splitlines():
        line = line.strip()
        if line and not line.startswith('#') and '=' in line:
            key, value = line.split('=', 1)
            values[key.strip()] = value.strip()
    return values


def normalize(fingerprint):
    return re.sub(r'[^0-9a-f]', '', fingerprint.lower())


def newest(folder, pattern):
    items = sorted(folder.glob(pattern), key=lambda p: [int(x) for x in re.findall(r'\d+', p.name)])
    return items[-1] if items else None


def find_tools():
    java = os.environ.get('JAVA_HOME')
    if not java or not (Path(java) / 'bin/keytool.exe').exists() and not (Path(java) / 'bin/keytool').exists():
        candidates = sorted(Path('C:/Program Files/Java').glob('jdk-*')) if sys.platform == 'win32' else []
        java = str(candidates[-1]) if candidates else None
    sdk = os.environ.get('ANDROID_HOME') or os.environ.get('ANDROID_SDK_ROOT')
    if not sdk and sys.platform == 'win32':
        sdk = str(Path(os.environ.get('LOCALAPPDATA', '')) / 'Android/Sdk')
    if not java or not Path(java).is_dir():
        raise RuntimeError('未找到 JDK 21，请设置 JAVA_HOME')
    if not sdk or not Path(sdk).is_dir():
        raise RuntimeError('未找到 Android SDK，请设置 ANDROID_HOME')
    sdk = Path(sdk)
    ndk = os.environ.get('NDK_HOME')
    if not ndk or not Path(ndk).is_dir():
        found = newest(sdk / 'ndk', '*') if (sdk / 'ndk').is_dir() else None
        ndk = str(found) if found else None
    if not ndk:
        raise RuntimeError('未找到 NDK，请设置 NDK_HOME（文档 17 要求 r27c）')
    build_tools = newest(sdk / 'build-tools', '[0-9]*')
    ext = '.bat' if sys.platform == 'win32' else ''
    exe = '.exe' if sys.platform == 'win32' else ''
    tools = {
        'java': java, 'sdk': str(sdk), 'ndk': ndk,
        'keytool': str(Path(java) / 'bin' / ('keytool' + exe)),
        'apksigner': str(build_tools / ('apksigner' + ext)) if build_tools else '',
        'aapt2': str(build_tools / ('aapt2' + exe)) if build_tools else '',
        'npm': shutil.which('npm.cmd' if sys.platform == 'win32' else 'npm'),
        'npx': shutil.which('npx.cmd' if sys.platform == 'win32' else 'npx'),
    }
    missing = [k for k, v in tools.items() if not v or (k in ('keytool', 'apksigner', 'aapt2') and not Path(v).exists())]
    if missing:
        raise RuntimeError('缺少构建工具：' + '、'.join(missing))
    return tools


def check_rust_targets(targets):
    installed = subprocess.check_output(['rustup', 'target', 'list', '--installed']).decode().split()
    missing = [t for t in targets if {'aarch64': 'aarch64-linux-android', 'armv7': 'armv7-linux-androideabi',
                                      'i686': 'i686-linux-android', 'x86_64': 'x86_64-linux-android'}[t] not in installed]
    if missing:
        raise RuntimeError('缺少 Rust 目标，请执行 rustup target add：' + '、'.join(missing))


def keystore_fingerprint(tools):
    """预检签名：配置完整、密钥库可打开、指纹与仓库固定值一致。口令只经环境变量传给 keytool。"""
    path = ANDROID / 'keystore.properties'
    if not path.is_file():
        raise RuntimeError('缺少 ' + str(path) + '：没有它 Gradle 会产出未签名的 release 包，不能发布')
    props = parse_properties(path.read_text(encoding='utf-8'))
    missing = [k for k in ('storeFile', 'storePassword', 'keyAlias', 'keyPassword') if not props.get(k)]
    if missing:
        raise RuntimeError('keystore.properties 缺少：' + '、'.join(missing))
    if not Path(props['storeFile']).is_file():
        raise RuntimeError('找不到密钥库：' + props['storeFile'])
    env = {**os.environ, 'CHOIR_STORE_PW': props['storePassword'], 'JAVA_TOOL_OPTIONS': '-Duser.language=en'}
    out = subprocess.run([tools['keytool'], '-list', '-v', '-keystore', props['storeFile'], '-alias', props['keyAlias'],
                          '-storepass:env', 'CHOIR_STORE_PW'], capture_output=True, env=env)
    text = (out.stdout + out.stderr).decode('utf-8', errors='replace')
    found = re.search(r'SHA-?256:\s*([0-9A-Fa-f:]{95})', text)
    if out.returncode or not found:
        raise RuntimeError('无法读取密钥库，请核对口令与别名')
    fingerprint = normalize(found[1])
    pinned = normalize(rel.read_json(PIN)['certificateSha256'])
    if fingerprint != pinned:
        raise RuntimeError('签名密钥与仓库固定的指纹不一致，拒绝构建：\n  当前 ' + fingerprint +
                           '\n  固定 ' + pinned + '\n换用其他密钥会使已安装的应用无法升级。')
    return fingerprint


def stamp(start):
    return f'[{time.monotonic() - start:6.1f}s] '


def build(tools, targets, version, log_path, start):
    env = {**os.environ, 'JAVA_HOME': tools['java'], 'ANDROID_HOME': tools['sdk'],
           'NDK_HOME': tools['ndk'], 'PATH': str(Path(tools['java']) / 'bin') + os.pathsep + os.environ['PATH']}
    command = [tools['npx'], 'tauri', 'android', 'build', '--apk', '--ci']
    for target in targets:
        command += ['--target', target]
    print(stamp(start) + '构建：' + ' '.join(command[1:]), flush=True)
    log_path.parent.mkdir(parents=True, exist_ok=True)
    with log_path.open('w', encoding='utf-8') as log:
        proc = subprocess.Popen(command, cwd=APP, env=env, stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
        for raw in proc.stdout:
            line = ANSI.sub('', raw.decode('utf-8', errors='replace')).rstrip()
            log.write(line + '\n')
            if re.search(r'Finished|BUILD|FAILED|error(\[|:)|Error ', line):
                print(stamp(start) + line[:200], flush=True)
        code = proc.wait()
    if code:
        tail = log_path.read_text(encoding='utf-8').splitlines()[-25:]
        raise RuntimeError('构建失败（退出码 %d），完整日志：%s\n%s' % (code, log_path, '\n'.join(tail)))
    warnings = sorted({l.strip() for l in log_path.read_text(encoding='utf-8').splitlines()
                       if re.match(r'\s*(warn(ing)?\b|WARNING)', l, re.I) and not HARMLESS.search(l)})
    if warnings:
        print('构建警告（未列入已知无害清单，请查看）：\n  ' + '\n  '.join(warnings[:15]))


def verify_apk(tools, apk, version, targets):
    signed = subprocess.run([tools['apksigner'], 'verify', '--print-certs', str(apk)], capture_output=True, text=True)
    cert = re.search(r'certificate SHA-256 digest:\s*([0-9a-f]+)', signed.stdout)
    if signed.returncode or not cert:
        raise RuntimeError('APK 签名校验失败：' + (signed.stdout + signed.stderr).strip()[:300])
    if normalize(cert[1]) != normalize(rel.read_json(PIN)['certificateSha256']):
        raise RuntimeError('APK 的签名证书与固定指纹不一致：' + cert[1])
    badging = subprocess.check_output([tools['aapt2'], 'dump', 'badging', str(apk)]).decode('utf-8', errors='replace')
    info = re.search(r"package: name='([^']+)' versionCode='(\d+)' versionName='([^']+)'", badging)
    if not info or info[1] != PACKAGE or info[3] != version:
        raise RuntimeError('APK 包名或版本与预期不符：' + str(info and info.groups()))
    abis = set(re.search(r'native-code:((?: \'[^\']+\')+)', badging)[1].replace("'", '').split())
    if abis != {ABI[t] for t in targets}:
        raise RuntimeError('APK 内的 ABI 与目标不符：' + str(sorted(abis)))
    return {'versionCode': int(info[2]), 'abis': sorted(abis), 'certificateSha256': normalize(cert[1])}


def archive(apk, version, targets, details, start):
    dest = ROOT / 'release' / version / 'android'
    dest.mkdir(parents=True, exist_ok=True)
    name = f"ChoirStudio-{version}-android-{'-'.join(SHORT[t] for t in targets)}.apk"
    shutil.copyfile(apk, dest / name)
    checksum = rel.digest(dest / name)
    (dest / 'SHA256SUMS.txt').write_text(f'{checksum}  {name}\n', encoding='ascii')
    rel.write_json(dest / 'build-info.json', {
        'version': version, 'file': name, 'bytes': (dest / name).stat().st_size, 'sha256': checksum,
        'revision': rel.git('rev-parse', 'HEAD', root=ROOT), 'created_at': datetime.now(timezone.utc).isoformat(),
        'seconds': round(time.monotonic() - start), **details})
    return dest / name, checksum


def prune(keep):
    """只清理旧版本的 android 目录；其余目录与其他平台批次不动。"""
    if keep == 0:
        return
    releases = ROOT / 'release'
    folders = sorted((p for p in releases.glob('*/android') if rel.VERSION_RE.fullmatch(p.parent.name)),
                     key=lambda p: tuple(map(int, p.parent.name.split('.'))), reverse=True)
    for folder in folders[keep:]:
        rel.remove_generated(folder, releases)
        if not any(folder.parent.iterdir()):
            folder.parent.rmdir()


def parser():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('--bump', choices=['patch', 'minor', 'major', 'none'], default='patch')
    p.add_argument('--version', help='指定大于当前值的版本号')
    p.add_argument('--targets', nargs='+', choices=list(ABI), default=['aarch64'],
                   help='默认只编 aarch64（真机）；模拟器加 x86_64')
    p.add_argument('--keep-releases', type=int, default=1, help='保留最近几个版本的 android 目录，0 为全保留')
    p.add_argument('--skip-tests', action='store_true', help='跳过前端测试')
    p.add_argument('--force', action='store_true', help='允许覆盖同版本的 android 产物（配合 --bump none）')
    p.add_argument('--dry-run', action='store_true', help='只做预检并显示计划')
    return p


def main(argv=None):
    args = parser().parse_args(argv)
    start = time.monotonic()
    tools = find_tools()
    check_rust_targets(args.targets)
    fingerprint = keystore_fingerprint(tools)
    old = rel.current_version(ROOT)
    version = old if args.bump == 'none' and not args.version else rel.next_version(old, args.bump if args.bump != 'none' else 'patch', args.version)
    dest = ROOT / 'release' / version / 'android'
    if dest.exists() and not args.force:
        raise RuntimeError('已存在 ' + str(dest) + '，请升版本，或用 --bump none --force 覆盖')
    print(stamp(start) + f'预检通过；签名指纹 {fingerprint[:16]}…；版本 {old} → {version}；目标 {",".join(args.targets)}', flush=True)
    if args.dry_run:
        return
    with rel.release_lock(ROOT):
        prepare_homr.prepare()
        originals = {APP / n: (APP / n).read_bytes() for n in rel.VERSION_FILES}
        done = False
        try:
            if version != old:
                rel.set_version(ROOT, version)
            if not args.skip_tests:
                rel.run([tools['npm'], 'test'], cwd=APP)
                print(stamp(start) + '前端测试通过', flush=True)
            if APK.exists():
                rel.remove_generated(APK, ANDROID / 'app/build')
            build(tools, args.targets, version, ROOT / '.artifacts/android-build.log', start)
            if not APK.is_file():
                raise RuntimeError('构建成功但没有找到 APK：' + str(APK))
            details = verify_apk(tools, APK, version, args.targets)
            print(stamp(start) + '签名、包名、版本与 ABI 校验通过', flush=True)
            final, checksum = archive(APK, version, args.targets, details, start)
            done = True
        finally:
            if not done and version != old:
                for path, content in originals.items():
                    path.write_bytes(content)
                print('构建未完成，已回退版本号到 ' + old, flush=True)
    prune(args.keep_releases)
    print(stamp(start) + f'完成：{final}\n  SHA-256 {checksum}\n  {final.stat().st_size / 1e6:.1f} MB', flush=True)


if __name__ == '__main__':
    try:
        main()
    except (RuntimeError, ValueError) as error:
        sys.exit('错误：' + str(error))
