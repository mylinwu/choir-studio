import time
start=time.perf_counter()
import numpy as np,subprocess as sp,zipfile,hashlib
from parse import *
assert errors==0
assert sum(len(t) for t in tracks.values())-12==sum(k in dur for p in d for k,x,y in glyph(p))
# 人工对照弧线，标记后半音所在小节，避免将一字多音的圆滑线当成延音线。
ties={'S':[53,56,59,60,62,63,65,66,68],'A':[27,53,56,57],'T':[24,71,76,78],'B':[]}
marks={'S':[(66,6),(69,10),(75,6)],'A':[(67,8),(70,10),(74,8)],'T':[(67,8),(70,2),(74,8)],'B':[(67,8),(69,6),(74,8)]}
out=Path('试听');out.mkdir(exist_ok=True)
R=44100
def pos(t):
 return round(R*(min(t,1468)*.125+max(0,t-1468)*15/88))
size=pos(94*16)+R
voices={}
for v,tr in tracks.items():
 notes=[]
 for e in tr:
  if not e['m']:continue
  t=e['t']
  if not t%16 and e['bar'] in ties[v]:
   old=notes[-1]
   assert old['m']==e['m'] and old['end']==t
   old['end']+=e['length']
  else:
   gain=1.
   for (bar,offset),vol in zip([(33,12),(37,12)]+marks[v],[.47,1,1.17,1,1.17]):
    if t>=(bar-1)*16+offset:gain=vol
   notes.append(dict(t=t,end=t+e['length'],m=e['m'],gain=gain))
 assert len(notes)==sum(bool(e['m']) for e in tr)-len(ties[v])
 voices[v]=notes
Path('voices.json').write_text(json.dumps(voices))
parsed=time.perf_counter()
def read(p):
 return np.frombuffer(sp.check_output(['ffmpeg','-v','error','-i',str(p),'-ac','1','-ar',str(R),'-f','f32le','-']),'<f4')
def pitch(a,m):
 x=a[int(.022*R):int(.52*R):4].astype(float)
 n=32768
 f=np.abs(np.fft.rfft(x*np.hanning(len(x)),n))
 target=440*2**((m-69)/12)*4*n/R
 lo=int(target*.86)
 j=lo+np.argmax(f[lo:int(target*1.14)+1])
 l,p,r=np.log(f[j-1:j+2]+1e-9)
 return 1200*np.log2((j+.5*(l-r)/(l-2*p+r))/target)
bank={}
for n in range(42,76,3):
 a=read('../../resources/instruments/samples/'+['C','Ds','Fs','A'][n%12//3]+str(n//12-1)+'.mp3')
 a=a[max(0,np.argmax(abs(a)>.012*abs(a).max())-90):]
 bank[n]=a/np.sqrt(np.mean(a[:R//4]**2)),pitch(a,n)
cache={}
def tone(m,length,final):
 key=m,length,final
 if key in cache:return cache[key]
 n=min(75,3*round(m/3))
 if m in (55,56):n=57
 a,c=bank[n]
 rel=int(R*(.88 if final else .085))
 hold=length-(0 if final else min(int(.033*R),length//7))
 idx=np.arange(hold+rel)*2**((m-n-c/100)/12)
 assert idx[-1]<len(a)
 b=np.interp(idx,np.arange(int(idx[-1])+2),a[:int(idx[-1])+2])
 b[-rel:]*=np.linspace(1,0,rel)**3
 b[:64]*=np.linspace(0,1,64)
 cache[key]=b
 return b
paths={}
def save(v,name,a):
 p=out/('Hallelujah-'+name+'.mp3')
 paths[v]=p
 a*=.8/np.max(abs(a))
 sp.run(['ffmpeg','-y','-v','error','-f','f32le','-ar',str(R),'-ac','1','-i','-','-metadata','comment=Retuned Salamander Grand Piano samples by Alexander Holm CC BY 3.0 https://github.com/Tonejs/audio/tree/master/salamander','-b:a','192k',str(p)],input=a.tobytes(),check=True)
mix=np.zeros(size,dtype='f')
for (v,ns),name in zip(voices.items(),['女高音','女低音','男高音','男低音']):
 a=np.zeros_like(mix)
 for e in ns:
  s=pos(e['t'])
  b=tone(e['m'],pos(e['end'])-s,e['end']==1504)
  a[s:s+len(b)]+=b*e['gain']
 mix+=a
 save(v,v+'-'+name,a)
save('all','全声部',mix)
rendered=time.perf_counter()
for v,p in paths.items():
 a=read(p)
 assert len(a)==size and abs(a).max()<.99 and abs(a[:pos(48)-1000]).max()<.001
 if v=='all':continue
 stats=[]
 for e in voices[v]:
  s=pos(e['t']);x=a[s:pos(e['end'])]
  assert max(abs(x[:2000]))>.01
  stats.append((round(pitch(x,e['m']),2),e['m'],len(x)))
 print(v,len(stats),np.percentile([abs(t[0]) for t in stats],[50,95,100]),set(t for t in stats if abs(t[0])>15))
 for e in tracks[v]:
  if not e['m'] and e['length']>=2:assert abs(a[pos(e['t'])+4200:pos(e['t']+e['length'])-700]).max()<.002
verified=time.perf_counter()
with zipfile.ZipFile('Hallelujah-SATB.zip','w') as z:
 for f in out.iterdir():z.write(f,f.name)
with zipfile.ZipFile('Hallelujah-SATB.zip') as z:assert z.testzip()==None
end=time.perf_counter()
print(size/R,'parse render verify pack total',parsed-start,rendered-parsed,verified-rendered,end-verified,end-start)

