from diag import *
import json
from pathlib import Path
tracks={v:[] for v in 'SATB'}
starts=[1,8,12,17,22,25,29,33,39,46,51,57,62,67,72,78,84,90,95]
dur={0xe0a2:16,0xe0a3:8,0xe0a4:4,0xe4e3:16,0xe4e4:8,0xe4e5:4,0xe4e6:2}
errors=0
for page,p in enumerate(d):
 g=glyph(p)
 dr=p.get_drawings()
 anchors=sorted(y+(11.48 if k==0xe062 else 3.83) for k,x,y in g if k in [0xe050,0xe052,0xe062])
 for i,base in enumerate(anchors):
  v='SATB'[i%4]
  system=page*3+i//4
  lo=starts[system]
  bars=sorted(r.x1 for e in dr if abs((e['width'] or 0)-.421)<.01 and abs((r:=e['rect']).y0-base)<.2 and r.width>25)
  assert len(bars)==starts[system+1]-lo-(2 if system==0 else 0),(system,v,bars)
  local=sorted((x,y,k) for k,x,y in g if -29<y-base<12)
  beams=[r for e in dr if e['type']=='f' and (r:=e['rect']).height<15 and -32<r.y0-base<15]
  for j,right in enumerate(bars):
   left=bars[j-1] if j else 0
   b=lo+j+(2 if system==0 else 0)
   if b==3:
    for z in range(1,4):tracks[v].append(dict(bar=z,t=16*(z-1),length=16,m=0))
    continue
   t=0;alt={};group=[]
   for x,y,k in local:
    if not left<x<right:continue
    if k in (0xe261,0xe262) and x>(100 if system==0 else 78):
     alt[round((base-y)/1.9134)]=k-0xe261
    if k not in dur:continue
    length=dur[k];m=0
    if k<=0xe0a4:
     h=round((base-y)/1.9134)
     n=[30,30,23,18][i%4]+h
     m=12*(1+n//7)+[0,2,4,5,7,9,11][n%7]+alt.get(h,int(n%7 in (0,3)))
     if k==0xe0a4:
      flags=[z for a,c,z in local if 0xe240<=z<=0xe243 and abs(a-x-(0 if z%2 else 4.6))<.35 and 8<abs(c-y)<21]
      if flags:length=2 if flags[0]<0xe242 else 1
      else:
       count=sum(r.x0-.5<=x+(4.4 if r.y0<y else .2)<=r.x1+.5 and abs(r.y0-y)>5 for r in beams)
       length=4>>count
    if any(z==0xe1e7 and 5<a-x<10 and abs(c-y)<2.2 for a,c,z in local):length=length*3//2
    group.append(dict(t=(b-1)*16+t,m=m,length=length,x=x,y=y,bar=b))
    t+=length
   if t!=16:
    errors+=1;print(v,b,t,[(e['x'],e['m'],e['length']) for e in group])
   tracks[v].extend(group)
print('errors',errors)
Path('raw.json').write_text(json.dumps(tracks))


