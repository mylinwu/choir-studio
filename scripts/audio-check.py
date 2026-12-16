from zipfile import ZipFile
from pathlib import Path
import numpy as np,subprocess as sp,sys
def read(data):
 return np.frombuffer(sp.check_output(['ffmpeg','-v','error','-i','pipe:0','-ac','1','-ar','44100','-f','f32le','-'],input=data),'<f4')
with ZipFile(sys.argv[1]) as z:
 assert not z.testzip()
 ns=[f for f in z.namelist() if f.endswith('.mp3')]
 assert len(ns) in (5,13)
 frames=set()
 for f in ns:
  a=read(z.read(f));frames.add(len(a))
  assert abs(a).max()<1 and abs(a).max()>.08
  if len(sys.argv)>2:
   assert abs(a[:int(44100*5.97)]).max()<.001
  else:
   for v,m in [('女高音',63),('女低音',60),('男高音',56),('男低音',44)]:
    if v in f and f.startswith('01'):
     x=a[4000:22000]
     mag=abs(np.fft.rfft(x*np.hanning(len(x)),2**19))
     hz=440*2**((m-69)/12)
     target=hz*2**19/44100
     l=int(.85*target)
     err=1200*np.log2((l+mag[l:int(1.15*target)].argmax())/target)
     print(v,round(err,2),'cents')
     assert abs(err)<12
 assert len(frames)==1
 print(len(ns),'files, samples',frames,'peak and sync OK')

