import urllib.request,concurrent.futures,pathlib
def get(s):
 p=pathlib.Path('../../resources/instruments/samples/'+s+'.mp3')
 if p.exists():return
 for base in ['https://tonejs.github.io/audio/salamander/','https://raw.githubusercontent.com/Tonejs/audio/master/salamander/','https://tonejs.github.io/audio/salamander/']:
  try:
   data=urllib.request.urlopen(base+p.name,timeout=10).read()
   if len(data)>20000:p.write_bytes(data);print(s,len(data));return
  except Exception:pass
with concurrent.futures.ThreadPoolExecutor(4) as pool:list(pool.map(get,'Fs2 A2 C3 Ds3 Fs3 A3 C4 Ds4 Fs4 A4 C5 Ds5'.split()))
