import fitz,sys,collections
doc=fitz.open(sys.argv[1])
g=collections.defaultdict(list)
for run in doc[0].get_texttrace():
 if 'Anastasia' in run['font']:
  for _,gid,(x,y),_ in run['chars']: g[gid].append((round(x,1),round(y,1)))

import hashlib,json
from pathlib import Path
assert hashlib.sha256(Path(sys.argv[1]).read_bytes()).hexdigest()=='7a12507f4828213928217914f1ee97099e70815bace50212dd92bdce961d2d97'
# 针对本谱的 Anastasia 字形，按四降号、上下谱号和四声部解释。
tracks={k:[] for k in 'SATB'}
for i,(_,base) in enumerate(sorted(g[8]+g[33],key=lambda p:p[1])):
 cols=collections.defaultdict(list)
 for k in (205,169,209,89):
  for x,y in g[k]:
   if base-34<y<base+10:
    pos=round((base-y)/2.55)
    assert abs(base-y-pos*2.55)<0.4
    step=(18 if i%2 else 30)+pos
    midi=12*(step//7+1)+[0,1,3,5,7,8,10][step%7]
    cols[x].append((midi,k,y))
 pair='TB' if i%2 else 'SA'
 times={v:48*(i//2) for v in pair} # 八分拍
 for x,notes in sorted(cols.items()):
  dotted=any(6<dx-x<9 and base-35<dy<base+9 for dx,dy in g[16])
  flag=any(dx==x and base-35<dy<base+9 for k in (76,44) for dx,dy in g[k])
  for j,(m,k,y) in enumerate(sorted(notes,reverse=True)):
   dur={89:8,209:4}.get(k,1 if flag else 3 if dotted else 2)
   # 唯一单符头全音在低声部持续，活动声部按自己的时间前进
   v=pair[1 if len(notes)==1 and k==89 else j]
   t=times[v]
   assert t%8+dur<=8
   tracks[v].append(dict(midi=m,beat=t/2,duration=dur/2,bar=t//8+1,x=x,y=y))
   times[v]+=dur
 assert set(times.values())=={48*(i//2+1)},times
for v,tr in tracks.items():
 print(v,len(tr),' | '.join(' '.join(['C','Db','D','Eb','E','F','Gb','G','Ab','A','Bb','B'][e['midi']%12]+str(e['midi']//12-1) for e in tr if e['bar']==b) for b in range(1,25)))
Path('score.json').write_text(json.dumps(dict(bpm=104,tracks=tracks),indent=1),encoding='utf8')
