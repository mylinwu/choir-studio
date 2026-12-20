"""准备离线 Android 识谱需要的固定版本权重。"""
from __future__ import annotations

import argparse
import hashlib
import shutil
import tempfile
import time
import urllib.request
import zipfile
from pathlib import Path, PurePosixPath

ROOT = Path(__file__).resolve().parent.parent
MODELS_DIR = ROOT / '.artifacts' / 'homr-models'
BASE = 'https://github.com/liebharc/homr/releases/download/onnx_checkpoints'
MODELS = (
    ('segnet', 'segnet_308-3296ccd40960f90ca6ab9c035cca945675d30a0f', '6ed36640db4ef5d223098b6d5efe4eda97c66b24a2c72faab8a018c749003a8d'),
    ('encoder', 'encoder_pytorch_model_617-b37c78a93962ecd3b4d64c17c1e4e9452e695497', '5d3e126bf82659119f043d02e175049fb6caee258d10722655baa2e5dbbc0101'),
    ('decoder', 'decoder_pytorch_model_617-b37c78a93962ecd3b4d64c17c1e4e9452e695497', 'a9ec701ded132e720807b1d0910bc6ee0677cba1c2807a4d4c82cdf5ba48c691'),
    ('pieces', 'staff_pieces_h1-165e413e0edb2d8d2486e2bface8f345e6641ec9', '24c77f647cb0f8f01480089c2f43648c7aead76e75d0ab26667445f3e2fd3f65'),
    ('relations', 'staff_relations_pdmx2-cc40992a36690003f7ed2bebe197016f19242fa6', '893336b40287303b335b3c9ff9c678316e6f00d95e87973fe12cd0e4d0b2a582'),
)


def digest(path: Path) -> str:
    with path.open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def download(name: str, archive: Path) -> None:
    for attempt in range(3):
        try:
            with urllib.request.urlopen(f'{BASE}/{name}.zip', timeout=60) as src, archive.open('wb') as dst:
                shutil.copyfileobj(src, dst)
            return
        except OSError:
            if attempt == 2:
                raise
            time.sleep(2 ** attempt)


def prepare(cache: Path | None = None) -> None:
    MODELS_DIR.mkdir(parents=True, exist_ok=True)
    for alias, name, checksum in MODELS:
        target = MODELS_DIR / f'{alias}.onnx'
        if target.is_file() and digest(target) == checksum:
            continue
        print(f'准备 homr 模型 {alias}', flush=True)
        with tempfile.TemporaryDirectory(dir=MODELS_DIR.parent) as temp:
            folder = Path(temp)
            model = folder / target.name
            cached = next(cache.rglob(f'{name}.onnx'), None) if cache else None
            if cached and digest(cached) == checksum:
                shutil.copyfile(cached, model)
            else:
                archive = folder / 'model.zip'
                download(name, archive)
                with zipfile.ZipFile(archive) as source:
                    entry = next((p for p in source.namelist() if PurePosixPath(p).name == f'{name}.onnx'), None)
                    if not entry:
                        raise RuntimeError(f'homr 模型归档缺少 {name}.onnx')
                    with source.open(entry) as src, model.open('wb') as dst:
                        shutil.copyfileobj(src, dst)
            if digest(model) != checksum:
                raise RuntimeError(f'homr 模型校验失败：{name}')
            model.replace(target)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--cache', type=Path, help='可选的现有 homr 权重目录')
    prepare(parser.parse_args().cache)
