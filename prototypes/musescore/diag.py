import fitz,os,collections
d=fitz.open(os.environ['PDF'])
def glyph(p):
 return [(ord(c),round(x,2),round(y,2)) for b in p.get_text('rawdict')['blocks'] for l in b['lines'] for s in l['spans'] for a in s['chars'] for c,(x,y) in [(a['c'],a['origin'])] if ord(c)>0xe000]
if __name__=='__main__':
 for i,p in enumerate(d):
  if i:p.get_pixmap(matrix=fitz.Matrix(1.5,1.5)).save(str(i+1)+'.png')
  print(i+1,' '.join('%x:%d'%a for a in sorted(collections.Counter(k for k,x,y in glyph(p)).items())))
 print([(hex(k),x,y) for k,x,y in glyph(d[0]) if 85<y<125 and x<260])
 a=d[0].get_drawings()
 print(collections.Counter((e['type'],round(e['width'] or 0,2),e['items'][0][0],len(e['items'])) for e in a).most_common(18))
 for e in a:
  r=e['rect']
  if r.x0<130 and r.y0<170 or e['type']=='f' and 460<r.x0<550 and r.y0<200:print(e['type'],e['items'][0][0],*[round(t,2) for t in r])
