"""在完成构建和应用回归的工作目录整理内部试用文件。"""
from pathlib import Path
import os, hashlib, zipfile, json, tomllib, shutil
root=Path(__file__).resolve().parents[1]
app=root/'apps/desktop'
out=root/'release'/'0.2.0'
out.mkdir(exist_ok=True,parents=True)
win=out/'Windows'
win.mkdir(exist_ok=True)
binary=app/'src-tauri/target/release'
if not (win/'ChoirStudio.exe').exists():shutil.copyfile(binary/'choir-studio.exe',win/'ChoirStudio.exe')
if not (win/'Audiveris').exists():shutil.copytree(binary/'Audiveris',win/'Audiveris')
if not (win/'Audiveris'/'tessdata'/'eng.traineddata').exists():raise RuntimeError('缺少 OCR 语言数据')
if subprocess.run(['git','status','--porcelain'],cwd=root,capture_output=True).stdout.strip():raise RuntimeError('请先提交源码更改')

doc=root/'docs'
info=out/'说明'
info.mkdir(exist_ok=True)
(info/'revision.txt').write_bytes(subprocess.check_output(['git','rev-parse','HEAD'],cwd=root))
for n in ['14','11','13']:
    shutil.copy(next(doc.glob(n+'-*.md')),info)
shutil.copyfile(app/'node_modules/mupdf/LICENSE',info/'AGPL-3.0.txt')
def write(path,s):
    path.write_text(s,encoding='utf-8-sig')
write(info/'版本说明.txt','''Choir Studio 0.2.0 · 内部试用
本地曲库、乐谱识别、分轨试听、校对与练习包制作。无需登录。
Windows 10/11 x64 解压便携包双击 ChoirStudio.exe。缺少 WebView2 且无网络请使用 Offline 安装程序。
离线网页请解压后用近期 Chrome 打开 HTML，及时备份 .choir 文件。macOS 尚待实机测试。
示例另存，便携版需完整解压并保留 Audiveris 子目录。仅供本次试用，公开发布前需核对谱本、采样与依赖许可并完成签名。
请先看 14 版本说明与 13 使用手册。谱面归属不明确时须人工校对。
源码见同目录发布资料中的 ChoirStudio-0.2.0-Source.zip。''')
rows=['来源\t名称\t版本\t许可声明（含间接和可选依赖）']
notices=[]
def record(kind,name,version,lic,folder):
    rows.append('\t'.join([kind,name,version,str(lic or '待查')]))
    if not folder:return
    for p in sorted(folder.iterdir()):
        if p.is_file() and p.name.lower().startswith(('license','licence','notice','copying')) and p.stat().st_size<500000:
            notices.append(f'\n---- {name} {version} / {p.name} ----\n'+p.read_text(encoding='utf8',errors='replace'))
for key,pkg in json.loads((app/'package-lock.json').read_text(encoding='utf8'))['packages'].items():
    if not key or pkg.get('dev'):continue
    folder=app/key
    record('npm',key.split('node_modules/')[-1],pkg['version'],pkg.get('license'),folder if folder.exists() else None)
registry=Path(os.getenv('CARGO_HOME',Path.home()/'.cargo'))/'registry/src'
for pkg in tomllib.loads((app/'src-tauri/Cargo.lock').read_text())['package']:
    if not pkg.get('source'):continue
    folder=next(registry.glob('*/'+pkg['name']+'-'+pkg['version']),None)
    lic=tomllib.loads((folder/'Cargo.toml').read_text(encoding='utf8'))['package'].get('license') if folder else None
    record('cargo',pkg['name'],pkg['version'],lic,folder)
write(info/'依赖.tsv','\n'.join(rows))
write(info/'第三方声明.txt','\n'.join(notices))
def archive(path,files,base):
    with zipfile.ZipFile(path,'w',compression=zipfile.ZIP_DEFLATED,compresslevel=5) as z:
        for f in sorted(set(files)):
            if f.is_file():z.write(f,f.relative_to(base))
    with zipfile.ZipFile(path) as z: assert z.testzip() is None
import subprocess
subprocess.run(['git','archive','--format=zip','--output',str(out/'ChoirStudio-0.2.0-Source.zip'),'HEAD'],cwd=root,check=True)
if not (win/'Audiveris/Audiveris.exe').is_file():raise RuntimeError('便携版缺少运行时')
archive(out/'ChoirStudio-0.2.0-Web.zip',[out/'ChoirStudio-Offline.html',*info.iterdir()],out)
archive(win/'ChoirStudio-0.2.0-x64-Portable.zip',[win/'ChoirStudio.exe',*(win/'Audiveris').rglob('*'),*info.iterdir()],out)
sums=out/'SHA256SUMS.txt'
with sums.open('w',encoding='utf-8') as fh:
    for p in sorted(out.rglob('*')):
        if p.is_file() and p!=sums and win/'Audiveris' not in p.parents:
            with p.open('rb') as f:h=hashlib.file_digest(f,'sha256').hexdigest()
            print(h,'',p.relative_to(out).as_posix(),file=fh)
print('完成',len(rows)-1,'项依赖',len(notices),'份声明')

