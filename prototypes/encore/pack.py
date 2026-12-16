import pathlib,zipfile,subprocess
p=pathlib.Path('试听')
for f in p.glob('*.mp3'):
 tmp=f.with_suffix('.tmp.mp3')
 subprocess.run(['ffmpeg','-v','error','-y','-i',str(f),'-c','copy','-metadata','title='+f.stem,'-metadata','comment=Sampled and retuned Salamander Grand Piano by Alexander Holm, CC BY 3.0 https://creativecommons.org/licenses/by/3.0/ https://github.com/Tonejs/audio/tree/master/salamander',str(tmp)],check=True)
 tmp.replace(f)
subprocess.run(['py','verify.py'],check=True)
with zipfile.ZipFile('186-SATB.zip','w') as z:
 for f in p.iterdir():z.write(f,f.name)
with zipfile.ZipFile('186-SATB.zip') as z: print(z.namelist());assert z.testzip()==None and len(z.namelist())==6
