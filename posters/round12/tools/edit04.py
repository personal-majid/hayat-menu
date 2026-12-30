import json, subprocess, numpy as np
from PIL import Image
Image.MAX_IMAGE_PIXELS=None
K='/tmp/claude-0/-home-user-hayat-menu/263a5c2a-bdd3-5dc0-9a3b-34ae2d691800/scratchpad/kz/'
PR='/tmp/claude-0/-home-user-hayat-menu/263a5c2a-bdd3-5dc0-9a3b-34ae2d691800/scratchpad/pg/src/posters/round11/print/'
base=Image.open(PR+'04_C3-A_mandi-caravan.jpg').convert('RGB'); A=np.asarray(base)
col=lambda x,y:'#%02x%02x%02x'%tuple(A[y,x])
BROWN=col(1500,1300); ORANGE=col(1050,2000) if True else None
# sample real ink colours from the thick parts of the letters
def ink(x0,y0,x1,y1,dark=True):
    s=A[y0:y1,x0:x1].reshape(-1,3).astype(int); l=s.sum(1); s=s[l<300] if dark else s[(s[:,0]>200)&(s[:,2]<120)]
    return '#%02x%02x%02x'%tuple(np.median(s,0).astype(int))
BROWN=ink(1228,898,4531,1599); OR=ink(999,1822,4759,2161,False); DISH=ink(7016,3034,8666,3255)
BUBO=ink(11674,390,13029,578,False); BUBB=ink(11960,659,12740,806); CREAM='#%02x%02x%02x'%tuple(A[700,700]); BAND='#%02x%02x%02x'%tuple(A[3700,2500])
BUBBG='#%02x%02x%02x'%tuple(A[620,11600]); BANDTXT='#%02x%02x%02x'%tuple(np.median(A[3576:3873,2898:7503].reshape(-1,3)[A[3576:3873,2898:7503].reshape(-1,3).sum(1)>660],0).astype(int))
print(BROWN,OR,DISH,BUBO,BUBB,CREAM,BAND,BUBBG,BANDTXT)
jobs=[
 {"out":K+"t_head.png","text":"KUZHIMANDI","family":"Montserrat","weight":700,"size":1000,"color":BROWN,"ls":-53},
 {"out":K+"t_sub.png","text":"King fish kuzhimandi · Alfaham","family":"Kalam","weight":700,"size":319,"color":OR},
 {"out":K+"t_dish.png","text":"King fish kuzhimandi","family":"Poppins","weight":700,"size":207,"color":DISH},
 {"out":K+"t_bub1.png","text":"Yalla, Kuzhimandi!","family":"Poppins","weight":700,"size":260,"color":BUBO},
 {"out":K+"t_bub2.png","text":"വരൂ, കുഴിമന്തി!","family":"Baloo,BalooL","weight":800,"size":260,"color":BUBB},
 {"out":K+"t_band.png","text":"നെയ്\u200cമീൻ കുഴിമന്തി\u00a0\u00a0·\u00a0\u00a0ചിക്കൻ കുഴിമന്തി\u00a0\u00a0·\u00a0\u00a0അൽഫഹം","family":"Baloo,BalooL","weight":800,"size":300,"color":BANDTXT},
 {"out":K+"t_bandref.png","text":"നെയ്\u200cമീൻ മന്തി\u00a0\u00a0·\u00a0\u00a0ചിക്കൻ മന്തി\u00a0\u00a0·\u00a0\u00a0അൽഫഹം","family":"Baloo,BalooL","weight":800,"size":300,"color":BANDTXT},
]
json.dump(jobs,open(K+'jobs.json','w'),ensure_ascii=False)
subprocess.run(['node',K+'render.cjs',K+'jobs.json'],check=True)
def ink_crop(p):
    im=Image.open(p); a=np.asarray(im)[...,3]; ys,xs=np.where(a>8); return im.crop((xs.min(),ys.min(),xs.max()+1,ys.max()+1))
# band: same glyph height as the original line, measured on the reference rendering of the OLD text
ref=ink_crop(K+'t_bandref.png'); band_scale=(3873-3576+1)/ref.height
print('band scale',band_scale,'ref width at that scale',ref.width*band_scale,'orig 4606')
def place(img,piece,cx=None,x0=None,top=None,cy=None,maxw=None,scale=1.0):
    p=ink_crop(piece); w=p.width*scale; h=p.height*scale
    if maxw and w>maxw: scale*=maxw/w; w=maxw; h=p.height*scale
    p=p.resize((max(1,round(w)),max(1,round(h))),Image.LANCZOS)
    x=round(cx-p.width/2) if cx is not None else x0
    y=round(cy-p.height/2) if cy is not None else top
    img.paste(p,(x,y),p); return (x,y,x+p.width,y+p.height)
def edit(src,dst,dx0=7017,dx1=8665):
    im=Image.open(PR+src).convert('RGB'); S=np.asarray(im)
    d=Image.new('RGB',(1,1)); from PIL import ImageDraw; D=ImageDraw.Draw(im)
    # 1) clear the old words with the exact background colour
    def clear(x0,y0,x1,y1,bg,ink):
        a=np.asarray(im).astype(int); s=a[y0:y1,x0:x1]
        t=np.array([int(ink[i:i+2],16) for i in (1,3,5)]); m=np.abs(s-t).sum(2)<150
        mk=Image.fromarray((m*255).astype('uint8')).filter(__import__('PIL.ImageFilter',fromlist=['x']).MaxFilter(9))
        im.paste(Image.new('RGB',(x1-x0,y1-y0),bg),(x0,y0),mk)
    D.rectangle([1150,860,4620,1640],fill=CREAM)            # MANDI
    D.rectangle([960,1790,4800,2200],fill=CREAM)            # King fish mandi · Alfaham
    a_=np.asarray(im).astype(int); s_=a_[3020:3262,dx0-27:dx1+25]
    keep=(s_[...,0]>200)&(s_[...,1]<170)&(s_[...,2]<90)   # orange chicken legs
    mk_=Image.fromarray((~keep*255).astype('uint8'))
    im.paste(Image.new('RGB',(s_.shape[1],s_.shape[0]),CREAM),(dx0-27,3020),mk_)           # King fish mandi (platter)
    clear(11520,370,13180,600,BUBBG,BUBO)           # Yalla, Mandi!
    clear(11505,630,13250,830,BUBBG,BUBB)           # വരൂ, മന്തി!
    # 2) the new words, same centres / baselines
    r={}
    r['head']=place(im,K+'t_head.png',cx=2880,cy=1248,maxw=4500)
    r['sub']=place(im,K+'t_sub.png',cx=2879,top=1822,maxw=4400)
    r['dish']=place(im,K+'t_dish.png',cx=(dx0+dx1)/2,top=3034)
    r['b1']=place(im,K+'t_bub1.png',cx=12352,cy=484,maxw=1640,scale=(578-390)/ (ink_crop(K+'t_bub1.png').height*0.78))
    r['b2']=place(im,K+'t_bub2.png',cx=12352,cy=732,maxw=1640,scale=(806-659)/ink_crop(K+'t_bub2.png').height)
    import band; r['band_end']=band.fix_band(im,Image.open(PR+src).convert('RGB'),BANDTXT)
    # keep anything the variant adds on top (seal, chicken, grill): pixels that differ from the plain banner
    if src!='04_C3-A_mandi-caravan.jpg':
        V=np.asarray(Image.open(PR+src).convert('RGB')).astype(int); Bm=A.astype(int)
        from PIL import ImageFilter
        diff=(np.abs(V-Bm).sum(2)>60)
        # only outside the text we just replaced in the platter/bubble rows for G variants (their labels moved)
        X0=min(dx0-27,6990); X1=max(dx1+25,8690); vv=V[3020:3262,X0:X1]; diff[3020:3262,X0:X1]=(vv[...,0]>200)&(vv[...,1]<170)&(vv[...,2]<90)
        mk=Image.fromarray((diff*255).astype('uint8')).filter(ImageFilter.MaxFilter(5)).filter(ImageFilter.GaussianBlur(1))
        im.paste(Image.fromarray(V.astype('uint8')),(0,0),mk)
    im.save(dst,quality=95); return r
if __name__=='__main__':
    import sys
    G=dict(dx0=7497,dx1=9145)
    for s,kw in [('04_C3-A_mandi-caravan.jpg',{}),('04b1_C3-A_seal-certified-by-the-nomad.jpg',{}),('04b2_C3-A_seal-camel-approved.jpg',{}),('04b3_C3-A_seal-smoke-sealed.jpg',{}),
                 ('04c_C3-A_G1-running-chicken.jpg',G),('04c_C3-A_G2-smoke-signal.jpg',G),('04c_C3-A_G3-line-starts-here.jpg',G)]:
        print(s,edit(s,K+'K_'+s,**kw))
