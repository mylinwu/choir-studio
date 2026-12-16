from pathlib import Path
import subprocess as sp,numpy as np,json
R=44100
score=json.loads(Path('score.json').read_text())
beat=60/score['bpm']
def sample(t):return round(t*beat*R)
def freq(n):return 440*2**((n-69)/12)
def read(p):
 return np.frombuffer(sp.check_output(['ffmpeg','-v','error','-i',str(p),'-ac','1','-ar',str(R),'-f','f32le','-']),'<f4')
def cents(a,m):
 x=a[int(.042*R):int(.85*R):4]
 n=65536
 f=np.abs(np.fft.rfft(x*np.hanning(len(x)),n))
 target=freq(m)*4*n/R
 lo=int(target*.94)
 j=lo+np.argmax(f[lo:int(target*1.06)+1])
 l,p,r=np.log(f[j-1:j+2]+1e-9)
 return 1200*np.log2((j+.5*(l-r)/(l-2*p+r))/target)
def render():
 out=Path('试听');out.mkdir(exist_ok=True)
 bank={}
 for n in range(42,76,3):
  a=read('../../resources/instruments/samples/'+['C','Ds','Fs','A'][n%12//3]+str(n//12-1)+'.mp3')
  a=a[max(0,np.argmax(abs(a)>.012*abs(a).max())-100):]
  c=cents(a,n)
  print(n,len(a),round(c,2))
  assert abs(c)<25
  bank[n]=a/np.sqrt(np.mean(a[:R//3]**2)),c
 def save(v,a):
  a=a*.78/np.max(abs(a))
  sp.run(['ffmpeg','-y','-v','error','-f','f32le','-ar',str(R),'-ac','1','-i','-','-b:a','192k',str(out/('186-我家乃在天-'+v+'.mp3'))],input=a.astype('<f4').tobytes(),check=True)
 mix=np.zeros(sample(96)+R)
 for (v,notes),name in zip(score['tracks'].items(),['女高音','女低音','男高音','男低音']):
  track=np.zeros_like(mix)
  for e in notes:
   m,t,d=e['midi'],e['beat'],e['duration']
   n=57 if m==55 else 3*round(m/3)  # G3 改用基频更稳定的 A3 降两半音
   a,c=bank[n]
   start=sample(t)
   last=t+d==96
   end=sample(t+d)-start-(0 if last else int(.049*R))
   rel=int(R*(.86 if last else .14))
   idx=np.arange(end+rel)*2**((m-n-c/100)/12)
   assert idx[-1]<len(a)
   b=np.interp(idx,np.arange(len(a)),a)
   b[-rel:]*=np.linspace(1,0,rel)**3
   b[:80]*=np.linspace(0,1,80)
   track[start:start+len(b)]+=b
  save(v+'-'+name,track)
  mix+=track
 save('全声部',mix)
if __name__=='__main__':render()

