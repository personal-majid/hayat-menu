"""Five flavour versions of the Alfaham chicken from the Kuzhimandi art: same drawing, new glaze colours + flavour touches."""
import numpy as np, random
from PIL import Image, ImageDraw, ImageFilter
D='/tmp/claude-0/-home-user-hayat-menu/263a5c2a-bdd3-5dc0-9a3b-34ae2d691800/scratchpad/alf/'
src=Image.open(D+'chick_src.png').convert('RGB'); A=np.asarray(src).astype(int)
O=(9850,1600)
pick=lambda x,y:A[y-O[1],x-O[0]]
pal={'body':pick(10645,2470),'grill':pick(10900,2410),'hi':pick(10630,2200),'drum':pick(11560,2350)}
cream=np.array([255,247,234])
print({k:v.tolist() for k,v in pal.items()})
FL={
 'peri':  dict(body=(214,58,32), grill=(122,24,16), hi=(246,140,108), drum=(188,44,24)),
 'honey': dict(body=(228,152,38),grill=(150,86,18), hi=(255,218,124), drum=(206,126,28)),
 'creamy':dict(body=(236,202,152),grill=(178,130,82),hi=(255,242,218), drum=(222,182,132)),
 'dynamic':dict(body=(176,36,28),grill=(96,18,14), hi=(232,108,80),  drum=(152,30,24)),
 'afghani':dict(body=(224,214,158),grill=(150,140,78),hi=(250,246,212),drum=(206,196,138)),
}
# which pixels belong to which part (nearest of the 4 glaze colours, close enough)
d=np.stack([np.abs(A-pal[k]).sum(2) for k in ('body','grill','hi','drum')],-1)
cls=d.argmin(-1); near=d.min(-1)<60
keys=['body','grill','hi','drum']
H,W=A.shape[:2]
# alpha: everything that is not the cream background
alpha=(np.abs(A-cream).sum(2)>24).astype(np.uint8)*255
alpha=np.asarray(Image.fromarray(alpha).filter(ImageFilter.MedianFilter(3)))
# glaze area (for clipping the drizzles / specks)
glaze=near&(cls!=3)|near&(cls==3)
gm=Image.fromarray((glaze*255).astype('uint8')).filter(ImageFilter.MinFilter(9))
random.seed(7)
for name,p in FL.items():
    B=A.copy()
    for i,k in enumerate(keys):
        m=near&(cls==i); B[m]=np.array(p[k])+(A[m]-pal[k])//3
    im=Image.fromarray(np.clip(B,0,255).astype('uint8')); im.putalpha(Image.fromarray(alpha))
    top=Image.new('RGBA',im.size,(0,0,0,0)); dr=ImageDraw.Draw(top)
    if name=='creamy':   # white cream zig-zag drizzle
        pts=[(420+i*95,560+(70 if i%2 else 0)) for i in range(13)]
        dr.line(pts,fill=(255,252,244,255),width=34,joint='curve')
        pts=[(470+i*95,760+(60 if i%2 else 0)) for i in range(12)]
        dr.line(pts,fill=(255,252,244,255),width=28,joint='curve')
    if name=='honey':    # glossy honey drips
        for x in range(470,1600,150):
            dr.rounded_rectangle([x,600,x+34,760+random.randint(0,110)],radius=17,fill=(255,200,60,235))
    if name in ('peri','dynamic'):   # chilli flakes
        for _ in range(140):
            x,y=random.randint(380,1650),random.randint(470,1000); r=random.randint(9,15)
            col=(255,214,90,255) if name=='peri' and random.random()<.35 else ((70,150,60,255) if name=='dynamic' and random.random()<.35 else (110,12,8,255))
            dr.ellipse([x-r,y-r*0.7,x+r,y+r*0.7],fill=col)
    if name=='afghani':  # coriander / herb flecks
        for _ in range(160):
            x,y=random.randint(380,1650),random.randint(470,1000); r=random.randint(9,15)
            dr.ellipse([x-r,y-r,x+r,y+r],fill=(70,140,55,255) if random.random()<.8 else (40,95,40,255))
    tm=np.asarray(top)[...,3].copy(); tm=(tm*(np.asarray(gm)>0)).astype('uint8'); top.putalpha(Image.fromarray(tm))
    im=Image.alpha_composite(im,top)
    im.save(D+f'ch_{name}.png'); print(name)
