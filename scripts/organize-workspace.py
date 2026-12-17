"""预览或归位已有本地材料；不删除谱面、素材或源码。"""
import argparse
from pathlib import Path

from release import ROOT, inside


def plan(root):
    artifacts = root / '.artifacts'
    moves = []
    if artifacts.exists():
        for path in artifacts.iterdir():
            if path.is_file() and path.suffix in {'.log', '.err'}:
                moves.append((path, artifacts / 'logs/legacy-root' / path.name))
            elif path.name in {'pre-clean.zip', 'pre-clean.txt'}:
                moves.append((path, artifacts / 'backups/initial' / path.name))
            elif path.name in {'legacy', 'package-windows-current.py'}:
                moves.append((path, artifacts / 'archive' / path.name))
            elif path.name in {'check-image', 'omr-photo', 'omr-Ws-hand-mes', 'the-solid-rock', 'Ws-hand-mes', 'photo.png'}:
                moves.append((path, artifacts / 'test/recognition-legacy' / path.name))
    old_examples = root / 'release/示例'
    if old_examples.exists():
        moves.append((old_examples, root / 'resources/examples/legacy-release'))
    return moves


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--apply', action='store_true', help='执行移动，默认只预览')
    args = parser.parse_args()
    moves = plan(ROOT)
    for source, destination in moves:
        inside(source, ROOT)
        inside(destination, ROOT)
        if destination.exists():
            raise RuntimeError('目标已存在，拒绝覆盖：' + str(destination))
        if source.is_dir():
            for path in source.rglob('*'):
                inside(path, ROOT)
        print(f'{source.relative_to(ROOT)} → {destination.relative_to(ROOT)}')
    if args.apply:
        for source, destination in moves:
            destination.parent.mkdir(parents=True, exist_ok=True)
            source.rename(destination)
        empty_logs = ROOT / 'logs'
        if empty_logs.is_dir() and not any(empty_logs.iterdir()):
            inside(empty_logs, ROOT)
            empty_logs.rmdir()
        print(f'已归位 {len(moves)} 项；空日志目录已清理。')
    else:
        print(f'预览 {len(moves)} 项；添加 --apply 执行。')


if __name__ == '__main__':
    main()
