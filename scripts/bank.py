from pathlib import Path
import sys,os
root=Path(__file__).resolve().parents[1]
os.chdir(root)
sys.path.insert(0,str(root/'hallelujah'))
import numpy as np,subprocess as sp
R=44100
# 按采样频谱的基频峰校准，打包为小端 16 位单声道。
def cents(x,n):
 y=x[int(.022*R):int(.52*R):4]
 amp=np.abs(np.fft.rfft(y*np.hanning(len(y)),32768))
 target=440*2**((n-69)/12)*4*32768/R
 lo=int(target*.86)
 j=lo+np.argmax(amp[lo:int(target*1.14)+1])
 l,p,r=np.log(amp[j-1:j+2]+1e-9)
 return 1200*np.log2((j+.5*(l-r)/(l-2*p+r))/target)
out=root/'apps/desktop/public/piano.bin'
with out.open('wb') as f:
 for n in range(42,76,3):
  p='resources/instruments/samples/'+['C','Ds','Fs','A'][n%12//3]+str(n//12-1)+'.mp3'
  x=np.frombuffer(sp.check_output(['ffmpeg','-v','error','-i',p,'-ac','1','-ar',str(R),'-f','f32le','-']),'<f4')
  x=x[max(0,np.argmax(abs(x)>.012*abs(x).max())-90):]
  a=np.interp(np.arange(8*R)*2**(cents(x,n)/1200),np.arange(len(x)),x)
  a*=.13/np.sqrt(np.mean(a[:R//4]**2))
  a[-R:]*=np.linspace(1,0,R)
  f.write((a.clip(-.97,.97)*32767).astype('<i2').tobytes())
