"""Independent check: re-render each manifest 'source' rect fresh from the PDF and compare to the output webp."""
import json, re, sys, numpy as np, pymupdf
from PIL import Image
ROOT='/Users/haz3/code/experiments/jc2e'
man=json.load(open(f'{ROOT}/web/assets/manifest.cards.json'))['cards']
docs={}; pages={}
bad=[]
for k,v in man.items():
    m=re.match(r'(.*\.pdf) p(\d+) r\d+c\d+ rect=\(([\d.]+),([\d.]+),([\d.]+),([\d.]+)\)',v['source'])
    f,p=m[1],int(m[2])-1; x0,y0,x1,y1=map(float,m.groups()[2:])
    d=docs.setdefault(f,pymupdf.open(f'{ROOT}/assests/Cards/{f}'))
    if (f,p) not in pages:
        pix=d[p].get_pixmap(dpi=72*2,alpha=False); pages[(f,p)]=Image.frombytes('RGB',(pix.width,pix.height),pix.samples)
    s=2
    im=pages[(f,p)].crop((round((x0+.4)*s),round((y0+.4)*s),round((x1-.4)*s),round((y1-.4)*s)))
    r=v.get('rotated_from_print',0)
    if r: im=im.rotate(r,expand=True)
    o=Image.open(f'{ROOT}/web/assets/{v["file"]}').convert('RGB')
    im=im.resize((48,round(48*o.height/o.width)),Image.BOX); o=o.resize(im.size,Image.BOX)
    a=np.array(im).astype(float); b=np.array(o).astype(float)
    # ignore rounded corners (take central region)
    h,w=a.shape[:2]; sl=(slice(3,-3),slice(3,-3))
    dif=np.abs(a[sl]-b[sl]).mean()
    if dif>5: bad.append((k,round(dif,1)))
print('checked',len(man),'bad',bad)
