"""统一发布入口：自动升版、构建、校验、归档和受限清理。Python 3.11+。"""
from __future__ import annotations

import argparse
from contextlib import contextmanager
from datetime import datetime, timezone
import hashlib
import json
import os
from pathlib import Path
import platform
import re
import shutil
import subprocess
import sys
import tomllib
import zipfile

ROOT = Path(__file__).resolve().parents[1]
APP_DIR = 'apps/studio'
VERSION_RE = re.compile(r'\d+\.\d+\.\d+')
SCHEMA = 'choir-studio-release-v1'
VERSION_FILES = ('package.json', 'package-lock.json', 'src-tauri/tauri.conf.json',
                 'src-tauri/Cargo.toml', 'src-tauri/Cargo.lock')


def read_json(path):
    return json.loads(path.read_text(encoding='utf-8-sig'))


def write_json(path, value):
    path.write_text(json.dumps(value, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')


def run(args, cwd=ROOT, env=None):
    args = [str(a) for a in args]
    print('执行：' + ' '.join(args), flush=True)
    subprocess.run(args, cwd=cwd, env=env, check=True)


def git(*args, root=ROOT):
    return subprocess.check_output(['git', *args], cwd=root).decode('utf-8').strip()


def digest(path):
    with path.open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def current_version(root):
    app = root / APP_DIR
    versions = [read_json(app / 'package.json')['version'],
                read_json(app / 'src-tauri/tauri.conf.json')['version'],
                tomllib.loads((app / 'src-tauri/Cargo.toml').read_text(encoding='utf-8'))['package']['version']]
    npm_lock = read_json(app / 'package-lock.json')
    versions.extend([npm_lock['version'], npm_lock['packages']['']['version']])
    cargo_lock = tomllib.loads((app / 'src-tauri/Cargo.lock').read_text(encoding='utf-8'))
    versions.extend(p['version'] for p in cargo_lock['package'] if p['name'] == 'choir-studio' and 'source' not in p)
    if len(set(versions)) != 1 or not VERSION_RE.fullmatch(versions[0]):
        raise RuntimeError('版本配置不一致，请先核对 package、Tauri、Cargo 及锁文件：' + str(versions))
    return versions[0]


def next_version(current, bump='patch', explicit=None):
    parts = [int(p) for p in current.split('.')]
    if explicit:
        if not VERSION_RE.fullmatch(explicit) or tuple(map(int, explicit.split('.'))) <= tuple(parts):
            raise ValueError('--version 必须是大于当前版本的三段版本号')
        return explicit
    index = {'major': 0, 'minor': 1, 'patch': 2}[bump]
    parts[index] += 1
    parts[index + 1:] = [0] * (2 - index)
    return '.'.join(map(str, parts))


def set_version(root, version):
    """仅替换应用自己的版本，保留配置格式与第三方依赖版本。"""
    app = root / APP_DIR
    for name in VERSION_FILES:
        path = app / name
        text = path.read_bytes().decode('utf-8')
        if path.suffix == '.json':
            limit = 2 if path.name == 'package-lock.json' else 1
            text, count = re.subn(r'("version"\s*:\s*")[^"]+(")',
                                 lambda m: m[1] + version + m[2], text, count=limit)
            if count != limit:
                raise RuntimeError('无法更新版本：' + str(path))
        elif path.name == 'Cargo.toml':
            text, count = re.subn(r'(?m)^(version\s*=\s*")[^"]+(")',
                                 lambda m: m[1] + version + m[2], text, count=1)
            if count != 1:
                raise RuntimeError('Cargo.toml 缺少版本')
        else:
            text, count = re.subn(r'(\[\[package\]\]\s*name = "choir-studio"\s*version = ")[^"]+(")',
                                 lambda m: m[1] + version + m[2], text, count=1)
            if count != 1:
                raise RuntimeError('Cargo.lock 缺少应用版本')
        path.write_bytes(text.encode('utf-8'))


def inside(path, parent):
    """删除前校验绝对路径、父目录和 Windows junction/symlink。"""
    parent = parent.resolve()
    absolute = path.absolute()
    resolved = path.resolve()
    if resolved == parent or not resolved.is_relative_to(parent):
        raise RuntimeError('拒绝操作范围外的路径：' + str(path))
    for node in [absolute, *absolute.parents]:
        if node == parent:
            break
        if node.is_symlink() or (hasattr(node, 'is_junction') and node.is_junction()):
            raise RuntimeError('拒绝操作链接或 junction：' + str(node))
        if node.exists() and getattr(node.stat(), 'st_file_attributes', 0) & 0x400:
            raise RuntimeError('拒绝操作重解析点：' + str(node))
    return resolved


def remove_generated(path, parent):
    target = inside(path, parent)
    if target.is_dir():
        for base, dirs, files in os.walk(target, followlinks=False):
            for name in dirs + files:
                inside(Path(base) / name, parent)
        shutil.rmtree(target)
    elif target.exists():
        target.unlink()
    print('已清理：' + str(path), flush=True)


@contextmanager
def release_lock(root):
    artifacts = root / '.artifacts'
    artifacts.mkdir(exist_ok=True)
    path = artifacts / 'release.lock'
    try:
        fd = os.open(path, os.O_CREAT | os.O_EXCL | os.O_WRONLY)
    except FileExistsError:
        raise RuntimeError('已有发布任务或遗留锁：.artifacts/release.lock；确认没有构建任务后再移除锁')
    try:
        with os.fdopen(fd, 'w', encoding='utf-8') as stream:
            stream.write(str(os.getpid()))
        yield
    finally:
        path.unlink()


def source_files(root):
    raw = subprocess.check_output(['git', 'ls-files', '-z', '--cached', '--others', '--exclude-standard'], cwd=root)
    files = sorted({root / p.decode('utf-8') for p in raw.split(b'\0') if p})
    excluded = {'.git', '.artifacts', 'release', 'node_modules', 'target', 'dist', '__pycache__'}
    return [p for p in files if p.is_file() and not p.is_symlink()
            and not excluded.intersection(p.relative_to(root).parts)
            and p.suffix.lower() not in {'.choir', '.mid', '.log'}]


def source_hash(root):
    hashes = [(p.relative_to(root).as_posix(), digest(p)) for p in source_files(root)]
    return hashlib.sha256(json.dumps(hashes, ensure_ascii=False).encode('utf-8')).hexdigest()


def archive(path, files, base):
    path.parent.mkdir(exist_ok=True, parents=True)
    with zipfile.ZipFile(path, 'w', zipfile.ZIP_DEFLATED, compresslevel=5) as z:
        for file in sorted(files):
            if file.is_symlink():
                raise RuntimeError('压缩输入含链接：' + str(file))
            if file.is_file():
                z.write(file, file.relative_to(base).as_posix())
    with zipfile.ZipFile(path) as z:
        bad = z.testzip()
        if bad:
            raise RuntimeError('ZIP 校验失败：' + bad)


def notices(root, dest):
    dest.mkdir(exist_ok=True, parents=True)
    for prefix in ('11-', '13-', '14-'):
        source = next((root / 'docs').glob(prefix + '*.md'))
        shutil.copyfile(source, dest / source.name)
    app = root / APP_DIR
    shutil.copyfile(app / 'node_modules/mupdf/LICENSE', dest / 'AGPL-3.0.txt')
    rows = ['来源\t名称\t版本\t许可声明（含间接和可选依赖）']
    texts = []

    def record(kind, name, version, license, folder):
        rows.append('\t'.join((kind, name, version, str(license or '待查'))))
        if not folder or not folder.is_dir():
            return
        for p in sorted(folder.iterdir()):
            if p.is_file() and p.name.lower().startswith(('license', 'licence', 'notice', 'copying')) and p.stat().st_size < 500000:
                texts.append(f'\n---- {name} {version} / {p.name} ----\n' + p.read_text(encoding='utf-8', errors='replace'))

    for key, pkg in read_json(app / 'package-lock.json')['packages'].items():
        if key and not pkg.get('dev'):
            record('npm', key.split('node_modules/')[-1], pkg['version'], pkg.get('license'), app / key)
    registry = Path(os.environ.get('CARGO_HOME', Path.home() / '.cargo')) / 'registry/src'
    for pkg in tomllib.loads((app / 'src-tauri/Cargo.lock').read_text(encoding='utf-8'))['package']:
        if not pkg.get('source'):
            continue
        folder = next(registry.glob('*/' + pkg['name'] + '-' + pkg['version']), None)
        license = tomllib.loads((folder / 'Cargo.toml').read_text(encoding='utf-8'))['package'].get('license') if folder else None
        record('cargo', pkg['name'], pkg['version'], license, folder)
    for notice in sorted((root / 'engines/scan').glob('*.txt')):
        texts.append(f'\n---- Dolce / {notice.name} ----\n' + notice.read_text(encoding='utf-8'))
    for name, content in [('依赖.tsv', '\n'.join(rows)), ('第三方声明.txt', '\n'.join(texts))]:
        (dest / name).write_text(content, encoding='utf-8-sig')
    write_json(dest / '识谱引擎来源.json', read_json(root / 'engines/audiveris/manifest.json'))


def one_file(folder, pattern):
    files = list(folder.glob(pattern))
    if len(files) != 1 or not files[0].is_file():
        raise RuntimeError(f'预期一个当前构建文件，实际找到 {len(files)} 个：{folder / pattern}')
    return files[0]


def build(root, stage, version, args):
    app = root / APP_DIR
    npm = shutil.which('npm.cmd' if sys.platform == 'win32' else 'npm')
    if not npm:
        raise RuntimeError('未找到 npm')
    run([sys.executable, '-m', 'unittest', 'discover', '-s', 'tests/tooling'], cwd=root)
    run([npm, 'ci', '--no-audit', '--no-fund'], cwd=app)
    run([npm, 'test'], cwd=app)
    results = {'frontend': 'passed', 'native': 'not-run', 'installer_device_test': 'not-run', 'signed': False}
    if args.platform != 'web':
        run([sys.executable, root / 'scripts/prepare-engine.py', platform.machine()], cwd=root)
        run(['cargo', 'test', '--release', '--locked', '--manifest-path', 'src-tauri/Cargo.toml'], cwd=app)
        results['native'] = 'passed'
    run([npm, 'run', 'build'], cwd=app)
    work = stage / 'work'
    work.mkdir()
    web = work / 'ChoirStudio' / 'ChoirStudio-Offline.html'
    run(['node', 'portable.mjs', web], cwd=app)
    info = work / '说明'
    notices(root, info)
    shutil.copytree(info, web.parent / '说明')
    readme = f'''Choir Studio {version} · 内部测试版
Windows：完整解压 Portable.zip 后，运行 ChoirStudio/ChoirStudio.exe，并保留 Audiveris 子目录。
Setup：缺少 WebView2 时需要联网下载；Offline：包含离线 WebView2 安装程序。
便携版需要系统已安装 WebView2。网页使用近期 Chrome 打开 ChoirStudio-Offline.html。
当前包未签名，未在全新设备上完成安装及断网验收。请保留自己的 .choir 工程备份。
'''
    (stage / '使用说明.txt').write_text(readme, encoding='utf-8-sig')
    shutil.copyfile(stage / '使用说明.txt', web.parent / '使用说明.txt')
    archive(stage / 'Web' / f'ChoirStudio-{version}-Web.zip', web.parent.rglob('*'), work)
    if args.platform == 'windows':
        dest = stage / 'Windows-x64'
        dest.mkdir()
        bundle = app / 'src-tauri/target/release/bundle/nsis'
        variants = ['Setup', 'Offline'] if args.windows_bundles == 'all' else [args.windows_bundles.title()]
        for variant in variants:
            pattern = f'*_{version}_x64-setup.exe'
            for old in bundle.glob(pattern):
                remove_generated(old, app / 'src-tauri/target')
            command = [npm, 'run', 'desktop', '--', 'build', '--bundles', 'nsis']
            if variant == 'Offline':
                command += ['--config', 'src-tauri/offline.json']
            run(command, cwd=app)
            shutil.copyfile(one_file(bundle, pattern), dest / f'ChoirStudio-{version}-windows-x64-{variant}.exe')
        portable = work / 'portable/ChoirStudio'
        portable.mkdir(parents=True)
        shutil.copyfile(app / 'src-tauri/target/release/choir-studio.exe', portable / 'ChoirStudio.exe')
        runtime = root / '.artifacts/omr/Audiveris'
        for required in ('Audiveris.exe', 'tessdata/eng.traineddata', 'tessdata/chi_sim.traineddata'):
            if not (runtime / required).is_file():
                raise RuntimeError('便携版缺少识谱运行时：' + required)
        shutil.copytree(runtime, portable / 'Audiveris')
        shutil.copytree(info, portable / '说明')
        shutil.copyfile(stage / '使用说明.txt', portable / '使用说明.txt')
        (portable / '版本信息.txt').write_text(version + '\n' + git('rev-parse', 'HEAD', root=root) + '\n', encoding='utf-8-sig')
        run(['node', 'tests/e2e/release-smoke.mjs'], cwd=app,
            env={**os.environ, 'CHOIR_BINARY': str(portable / 'ChoirStudio.exe'),
                 'CHOIR_WEB': str(web), 'CHOIR_VERSION': version})
        results['portable_smoke'] = 'passed'
        results['web_offline_smoke'] = 'passed'
        archive(dest / f'ChoirStudio-{version}-windows-x64-Portable.zip', portable.rglob('*'), portable.parent)
    elif args.platform == 'macos':
        arches = ['arm64', 'x86_64'] if args.mac_arches == 'both' else [args.mac_arches]
        env = {**os.environ, 'MACOSX_DEPLOYMENT_TARGET': '13.0'}
        for arch in arches:
            target = ('aarch64' if arch == 'arm64' else 'x86_64') + '-apple-darwin'
            run(['rustup', 'target', 'add', target])
            run([sys.executable, root / 'scripts/prepare-engine.py', arch])
            bundle = app / 'src-tauri/target' / target / 'release/bundle/dmg'
            for old in bundle.glob(f'*_{version}_*.dmg'):
                remove_generated(old, app / 'src-tauri/target')
            run([npm, 'run', 'desktop', '--', 'build', '--target', target, '--bundles', 'dmg'], cwd=app, env=env)
            dest = stage / ('macOS-' + arch)
            dest.mkdir()
            shutil.copyfile(one_file(bundle, f'*_{version}_*.dmg'), dest / f'ChoirStudio-{version}-macos-{arch}.dmg')
    remove_generated(work, root / '.artifacts/staging')
    return results


def finalize(stage, manifest):
    files = sorted(p for p in stage.rglob('*') if p.is_file())
    manifest['files'] = [{'path': p.relative_to(stage).as_posix(), 'bytes': p.stat().st_size, 'sha256': digest(p)} for p in files]
    write_json(stage / 'manifest.json', manifest)
    files.append(stage / 'manifest.json')
    (stage / 'SHA256SUMS.txt').write_text(''.join(f'{digest(p)}  {p.relative_to(stage).as_posix()}\n' for p in files), encoding='utf-8')
    verify(stage)


def verify(folder):
    manifest = read_json(folder / 'manifest.json')
    if manifest.get('schema') != SCHEMA:
        raise RuntimeError('未知发布清单格式')
    expected = {r['path']: r['sha256'] for r in manifest['files']}
    if len(expected) != len(manifest['files']):
        raise RuntimeError('清单存在重复路径')
    listed = {}
    for line in (folder / 'SHA256SUMS.txt').read_text(encoding='utf-8').splitlines():
        checksum, name = line.split('  ', 1)
        if name in listed:
            raise RuntimeError('校验清单存在重复路径')
        path = inside(folder / name, folder)
        if not path.is_file() or digest(path) != checksum:
            raise RuntimeError('发布文件校验失败：' + name)
        listed[name] = checksum
    if listed != {**expected, 'manifest.json': digest(folder / 'manifest.json')}:
        raise RuntimeError('manifest 与 SHA256SUMS 不一致')
    actual = {p.relative_to(folder).as_posix() for p in folder.rglob('*') if p.is_file()}
    if actual != set(listed) | {'SHA256SUMS.txt'}:
        raise RuntimeError('发布目录存在未列入清单的文件')
    return manifest


def prune_releases(root, current, keep):
    """同平台保留最近 N 批；0 全保留。未知目录和示例不自动删除。"""
    if keep == 0:
        return
    releases = root / 'release'
    group = verify(current)['platform']
    candidates = []
    for path in releases.glob('*/*/manifest.json'):
        folder = path.parent
        inside(folder, releases)
        try:
            data = verify(folder)
        except (OSError, ValueError, KeyError, RuntimeError):
            continue
        if data.get('platform') == group:
            candidates.append((data['created_at'], folder))
    older = [p for _, p in sorted(candidates, key=lambda x: x[0], reverse=True) if p != current]
    for folder in older[max(keep - 1, 0):]:
        remove_generated(folder, releases)
        if not any(folder.parent.iterdir()):
            folder.parent.rmdir()
    # 首次迁移只处理已知旧 Windows 布局；根目录示例与未知文件保留。
    if group == 'windows' and keep == 1:
        for parent in [releases, *(p for p in releases.iterdir() if p.is_dir() and VERSION_RE.fullmatch(p.name))]:
            legacy_windows = parent / 'Windows'
            if legacy_windows.is_dir():
                remove_generated(legacy_windows, releases)
            for file in parent.glob('ChoirStudio-*'):
                if file.is_file() and (file.name == 'ChoirStudio-Offline.html' or
                        re.fullmatch(r'ChoirStudio-\d+\.\d+\.\d+-(?:Source|Web)\.zip', file.name)):
                    remove_generated(file, releases)
            for name in ('说明', 'SHA256SUMS.txt'):
                path = parent / name
                if path.exists():
                    remove_generated(path, releases)
            if parent != releases and not any(parent.iterdir()):
                parent.rmdir()


def parser():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('--platform', choices=['auto', 'windows', 'macos', 'web'], default='auto')
    p.add_argument('--bump', choices=['patch', 'minor', 'major'], default='patch')
    p.add_argument('--version', help='指定大于当前值的版本号，替代自动递增')
    p.add_argument('--keep-releases', type=int, default=1, help='同平台保留批次数，默认 1；0 全保留')
    p.add_argument('--windows-bundles', choices=['all', 'setup', 'offline'], default='all')
    p.add_argument('--mac-arches', choices=['both', 'arm64', 'x86_64'], default='both')
    p.add_argument('--dry-run', action='store_true', help='只显示计划，不改版本、不构建、不清理')
    p.add_argument('--verify', type=Path, help='仅验证已有发布目录，不升版')
    return p


def main(argv=None, root=ROOT):
    args = parser().parse_args(argv)
    if args.verify:
        data = verify(args.verify.resolve())
        print('校验通过：' + data['version'])
        return
    if args.keep_releases < 0:
        raise ValueError('--keep-releases 不能小于 0')
    if args.platform == 'auto':
        args.platform = {'win32': 'windows', 'darwin': 'macos'}.get(sys.platform, 'web')
    if args.platform == 'windows' and sys.platform != 'win32' or args.platform == 'macos' and sys.platform != 'darwin':
        raise RuntimeError('桌面安装包必须在对应操作系统上构建')
    old_version = current_version(root)
    version = next_version(old_version, args.bump, args.version)
    revision = git('rev-parse', 'HEAD', root=root)
    now = datetime.now(timezone.utc)
    build_id = now.astimezone().strftime('%Y%m%d-%H%M%S') + '-' + revision[:7] + '-' + args.platform
    destination = root / 'release' / version / build_id
    print(f'发布计划：{old_version} → {version}；平台 {args.platform}；保留 {args.keep_releases or "全部"} 批；输出 {destination}', flush=True)
    if args.dry_run:
        return
    with release_lock(root):
        if current_version(root) != old_version:
            raise RuntimeError('等待期间版本发生变化，请重新执行')
        stage = root / '.artifacts/staging' / build_id
        if destination.exists():
            raise RuntimeError('发布目录已存在，拒绝覆盖')
        stage.mkdir(parents=True, exist_ok=False)
        originals = {root / APP_DIR / n: (root / APP_DIR / n).read_bytes() for n in VERSION_FILES}
        applied = {}
        try:
            set_version(root, version)
            applied = {p: p.read_bytes() for p in originals}
            source_digest = source_hash(root)
            archive(stage / 'Source' / f'ChoirStudio-{version}-Source.zip', source_files(root), root)
            status = git('status', '--porcelain', root=root)
            checks = build(root, stage, version, args)
            if source_hash(root) != source_digest:
                raise RuntimeError('构建期间源码发生变化，已停止发布，请重新构建')
            finalize(stage, {'schema': SCHEMA, 'version': version, 'previous_version': old_version,
                             'build_id': build_id, 'platform': args.platform, 'created_at': now.isoformat(),
                             'revision': revision, 'working_tree_dirty': bool(status), 'working_tree_status': status,
                             'source_snapshot_sha256': source_digest,
                             'engine': read_json(root / 'engines/audiveris/manifest.json'), 'validation': checks})
            destination.parent.mkdir(exist_ok=True, parents=True)
            stage.rename(destination)
        except BaseException:
            for path, content in originals.items():
                if not applied or path.read_bytes() == applied[path]:
                    path.write_bytes(content)
            if stage.exists():
                remove_generated(stage, root / '.artifacts/staging')
            raise
        print('发布完成：' + str(destination), flush=True)
        # 发布已成功；清理失败时保留新版本与新产物。
        prune_releases(root, destination, args.keep_releases)
        if args.keep_releases:
            target = root / APP_DIR / 'src-tauri/target'
            for pattern in ('release/bundle/nsis/*.exe', '*/release/bundle/dmg/*.dmg'):
                for path in target.glob(pattern):
                    if f'_{version}_' not in path.name:
                        remove_generated(path, target)


if __name__ == '__main__':
    main()
