"""Build verification contact sheets from the OUTPUT cards (not from extraction scripts)."""
import json, os, sys
from PIL import Image, ImageDraw, ImageFont
ROOT='/Users/haz3/code/experiments/jc2e/web/assets/'
OUT='/private/tmp/claude-501/jc2e/contact/'
m=json.load(open(ROOT+'manifest.cards.json'))['cards']
font=ImageFont.load_default(size=11)
def sheet(keys,name,tw,cols,rows):
    ims=[]
    per=cols*rows
    n=0
    for s in range(0,len(keys),per):
        chunk=keys[s:s+per]
        th=max(int(Image.open(ROOT+m[k]['file']).height*tw/Image.open(ROOT+m[k]['file']).width) for k in chunk)
        W=cols*(tw+6)+6; H=rows*(th+22)+6
        sh=Image.new('RGB',(W,H),(110,130,110))
        d=ImageDraw.Draw(sh)
        for i,k in enumerate(chunk):
            im=Image.open(ROOT+m[k]['file']).convert('RGBA')
            im=im.resize((tw,int(im.height*tw/im.width)),Image.LANCZOS)
            x=6+(i%cols)*(tw+6); y=6+(i//cols)*(th+22)
            d.text((x,y),k[:int(tw/5.5)],fill=(255,255,255),font=font)
            sh.paste(im,(x,y+14),im)
        fn=f'{OUT}verify_cards_{name}_{n:02d}.png'; sh.save(fn); ims.append(fn); n+=1
    return ims
keys=list(m)
def isl(k): 
    return m[k]['w']>m[k]['h']
fp=[k for k in keys if m[k]['side']=='front' and not isl(k)]
fl=[k for k in keys if m[k]['side']=='front' and isl(k)]
bp=[k for k in keys if m[k]['side']=='back' and not isl(k)]
bl=[k for k in keys if m[k]['side']=='back' and isl(k)]
print(len(fp),len(fl),len(bp),len(bl))
out=[]
out+=sheet(fp,'frontP',250,6,2)
out+=sheet(fl,'frontL',360,4,3)
out+=sheet(bp,'backP',190,8,2)
out+=sheet(bl,'backL',300,5,4)
print('\n'.join(out))
