"""下载及校验 Audiveris 私有运行时。仅构建机使用。"""
from pathlib import Path
import hashlib,json,shutil,subprocess,sys,urllib.request,tempfile
root=Path(__file__).resolve().parents[1]
lock=json.loads((root/'engines/audiveris/manifest.json').read_text(encoding='utf-8-sig'))
stage=root/'.artifacts'
downloads=stage/'downloads'
downloads.mkdir(exist_ok=True,parents=True)
v=lock['version']
def fetch(name,key,url):
 f=downloads/name
 if not f.exists():
  with urllib.request.urlopen(url,timeout=300) as r, f.with_suffix('.partial').open('wb') as w:shutil.copyfileobj(r,w)
  f.with_suffix('.partial').replace(f)
 with f.open('rb') as stream:
  if hashlib.file_digest(stream,'sha256').hexdigest()!=lock['hashes'][key]:raise RuntimeError('校验失败 '+name)
 return f
mac=sys.platform=='darwin'
if not mac and sys.platform!='win32':raise RuntimeError('请在 Windows 或 macOS 构建')
arch=sys.argv[1] if len(sys.argv)>1 else 'arm64'
key=f'macosx-{arch}.dmg' if mac else 'windows-x86_64.msi'
pkg=fetch(key if mac else 'gui.msi',key,f'https://github.com/Audiveris/audiveris/releases/download/{v}/Audiveris-{v}-{key}')
runtime=stage/'omr'/'Audiveris'
if mac:
 target=runtime
 target.mkdir(exist_ok=True,parents=True)
 if not (target/'Audiveris.app').exists() or not (target/'architecture').exists() or (target/'architecture').read_text()!=arch:
  with tempfile.TemporaryDirectory(dir=stage) as mount:
   subprocess.run(['hdiutil','attach','-readonly','-nobrowse','-mountpoint',mount,str(pkg)],check=True)
   try:
    # 先完整解包，再替换运行时；旧架构随临时目录清理，避免每次切换堆积 .app。
    with tempfile.TemporaryDirectory(dir=stage) as unpack:
     replacement=Path(unpack)/'Audiveris.app'
     subprocess.run(['ditto',str(Path(mount)/'Audiveris.app'),str(replacement)],check=True)
     if not (replacement/'Contents/MacOS/Audiveris').is_file():raise RuntimeError('新运行时缺少启动程序')
     old=target/'Audiveris.app'
     backup=Path(unpack)/'previous.app'
     if old.exists():
      if old.is_symlink() or old.resolve().parent!=target.resolve():raise RuntimeError('应用路径异常')
      old.rename(backup)
     try:replacement.rename(old)
     except BaseException:
      if backup.exists():backup.rename(old)
      raise
   finally:subprocess.run(['hdiutil','detach',mount],check=True)
 runtime=target
 (target/'architecture').write_text(arch)
elif not (runtime/'Audiveris.exe').is_file():
 subprocess.run(['msiexec.exe','/a',str(pkg),'/qn','TARGETDIR='+str(runtime.parent)],check=True,creationflags=subprocess.CREATE_NO_WINDOW)
if not (runtime/('Audiveris.app/Contents/MacOS/Audiveris' if mac else 'Audiveris.exe')).exists():raise RuntimeError('缺少启动程序')
(runtime/'tessdata').mkdir(exist_ok=True)
for lang in ['eng','chi_sim']:
 f=fetch(lang+'.full',lang,'https://raw.githubusercontent.com/tesseract-ocr/tessdata/main/'+lang+'.traineddata')
 shutil.copyfile(f,runtime/'tessdata'/(lang+'.traineddata'))
print('已准备',v,runtime)
