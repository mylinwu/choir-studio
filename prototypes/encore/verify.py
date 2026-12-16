from render import *
# 对照原谱人工读出的音级，0=低音谱底线G2或高音谱底线E4，字母表示加线音
ref=[
'035 431 3030 345 777 554 5334 3 035 431 3030 345 777 554 5334 3 03 543 03 754 777 554 5334 3',
'xx0 yxy xxxx xy0 333 330 000y x xx0 yxy xxxx xy0 333 330 000y x xx 0yx xx 332 333 000 000y x',
'858 888 8888 588 aaa 887 8aa7 8 858 888 8888 588 aaa 887 8aa7 8 85 775 85 acc aaa 887 8887 8',
'111 114 1111 1 888 555 5555 1 111 114 1111 1 888 555 5555 1 11 551 11 885 888 115 1335 1']
for i,(v,tr) in enumerate(score['tracks'].items()):
 a=read(next(Path('试听').glob('*-'+v+'-*.mp3')))
 assert len(a)==sample(96)+R
 err=[]; ratios=[]
 for bar,ns in enumerate(ref[i].split(),1):
  group=[e for e in tr if e['bar']==bar]
  assert len(ns)==len(group)
  t=(bar-1)*4
  ds=[1.5,.5,2] if bar in (4,12,18,20) and len(ns)==3 else {1:[4],2:[2,2],3:[1,1,2],4:[1]*4}[len(ns)]
  for ch,e,d in zip(ns,group,ds):
   j='xy0123456789abc'.index(ch)-2
   m=([63,65,67,68,70,72,73,75] if i<2 else [43,44,46,48,49,51,53,55,56,58,60,61,63])[j] if j>=0 else 62+j
   assert (m,t,d)==(e['midi'],e['beat'],e['duration']),(bar,e)
   x=a[sample(t):sample(t+d)-1500]
   err.append(cents(x,m))
   ratios.append(np.max(abs(x[:1800]))/np.max(abs(x)))
   t+=d
  assert t==bar*4
 print(v,len(a),len(err),np.percentile(np.abs(err),[50,95,100]),min(ratios),abs(a).max())
 assert max(map(abs,err))<15 and min(ratios)>.1
mix=read(next(Path('试听').glob('*全声部*')))
assert len(mix)==len(a) and np.max(abs(mix))<1

