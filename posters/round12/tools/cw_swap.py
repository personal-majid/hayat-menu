"""Curved wall: swap the Mandi panel for the Kuzhimandi art, using the exact mapping the mockup used (strip homographies)
and the exact tone (per-channel fit: old print warped -> mockup pixels)."""
import cv2, numpy as np, sys
from PIL import Image
sys.path.insert(0,'/tmp/claude-0/-home-user-hayat-menu/263a5c2a-bdd3-5dc0-9a3b-34ae2d691800/scratchpad/kz')
from locate import matches
Image.MAX_IMAGE_PIXELS=None
K='/tmp/claude-0/-home-user-hayat-menu/263a5c2a-bdd3-5dc0-9a3b-34ae2d691800/scratchpad/kz/'
PG='/tmp/claude-0/-home-user-hayat-menu/263a5c2a-bdd3-5dc0-9a3b-34ae2d691800/scratchpad/pg/'
PR=PG+'src/posters/round11/print/'
def swap(base_photo, old_print, new_print, out, n=1, olap=0.18):
    P,Q,(pw,ph)=matches(PR+old_print, base_photo, None)
    photo=cv2.imread(base_photo).astype(np.float32); H_,W_=photo.shape[:2]
    old=cv2.cvtColor(np.asarray(Image.open(PR+old_print).convert('RGB')),cv2.COLOR_RGB2BGR)
    new=cv2.cvtColor(np.asarray(Image.open(new_print).convert('RGB')),cv2.COLOR_RGB2BGR)
    # downscale prints for warping speed (photo panel is ~1000 px wide)
    sc=0.25; oldS=cv2.resize(old,None,fx=sc,fy=sc,interpolation=cv2.INTER_AREA); newS=cv2.resize(new,None,fx=sc,fy=sc,interpolation=cv2.INTER_AREA)
    S=np.diag([sc,sc,1.0])
    acc=np.zeros_like(photo); wsum=np.zeros(photo.shape[:2],np.float32); acco=np.zeros_like(photo)
    Hg,_=cv2.findHomography(P,Q,cv2.RANSAC,4.0)
    for i in range(n):
        cx=(i+0.5)*pw/n; sel=np.abs(P[:,0]-cx)<pw*(0.5/n+olap)
        H=None
        if sel.sum()>=15:
            H,inl=cv2.findHomography(P[sel],Q[sel],cv2.RANSAC,3.0)
            if inl is None or inl.sum()<12: H=None
        if H is None: H=Hg
        Hs=H@np.linalg.inv(S)
        # weight: this strip's column range in print space, feathered
        u=np.linspace(0,pw,newS.shape[1]); w=np.ones_like(u,dtype=np.float32)
        wimg=np.repeat(w[None,:],newS.shape[0],0)
        wn=cv2.warpPerspective(newS,Hs,(W_,H_),flags=cv2.INTER_LINEAR).astype(np.float32)
        wo=cv2.warpPerspective(oldS,Hs,(W_,H_),flags=cv2.INTER_LINEAR).astype(np.float32)
        ww=cv2.warpPerspective(wimg,Hs,(W_,H_),flags=cv2.INTER_LINEAR)
        acc+=wn*ww[...,None]; acco+=wo*ww[...,None]; wsum+=ww
    m=wsum>0.02; nw=np.zeros_like(photo); ow=np.zeros_like(photo)
    nw[m]=acc[m]/wsum[m][:,None]; ow[m]=acco[m]/wsum[m][:,None]
    # shrink mask 3 px so the old frame / edges stay
    mk=cv2.erode(m.astype(np.uint8),np.ones((7,7),np.uint8))>0
    # tone: polynomial colour map fitted old-print -> photo on the panel (handles saturated orange well)
    def feats(X):
        X=X/255.0; r,g,b=X[:,0],X[:,1],X[:,2]
        return np.stack([r,g,b,np.ones_like(r),r*r,g*g,b*b,r*g,r*b,g*b],1)
    idx=np.flatnonzero(mk.ravel()); idx=idx[::max(1,len(idx)//200000)]
    Fo=feats(ow.reshape(-1,3)[idx]); Y=photo.reshape(-1,3)[idx]
    Wt=np.linalg.lstsq(Fo,Y,rcond=None)[0]
    def tone(img):
        out=img.copy(); fl=img.reshape(-1,3); m_=mk.ravel(); o=out.reshape(-1,3)
        o[m_]=np.clip(feats(fl[m_])@Wt,0,255); return out
    out_img=photo.copy(); t_new=tone(nw); out_img[mk]=t_new[mk]
    toned_old=tone(ow)
    ch=(np.abs(nw-ow).sum(2)>12); ch=cv2.dilate(ch.astype(np.uint8),np.ones((9,9),np.uint8))>0
    good=(mk&~ch).astype(np.float32)
    r=np.zeros(photo.shape[:2],np.float32); r[mk]=(photo.sum(2)[mk]+30)/(toned_old.sum(2)[mk]+30)
    # one shading value per photo column (fold lines and falloff run vertically), from unchanged pixels only
    colv=np.ones(photo.shape[1],np.float32)
    for x in np.flatnonzero(good.any(0)):
        v=r[:,x][good[:,x]>0]
        if len(v)>20: colv[x]=np.median(v)
    colv=np.clip(colv,0.85,1.1)
    ratio=np.repeat(colv[None,:],photo.shape[0],0)
    # local light: photo / toned-old on unchanged pixels, spread smoothly (normalised gaussian) into the changed areas
    rr=np.zeros(photo.shape[:2],np.float32); rr[mk]=(photo.sum(2)[mk]+30)/(toned_old.sum(2)[mk]+30)
    num=cv2.GaussianBlur(rr*good,(0,0),18); den=cv2.GaussianBlur(good,(0,0),18)
    gain=np.where(den>1e-3,num/np.maximum(den,1e-3),1.0); gain=np.clip(gain,0.8,1.25).astype(np.float32)
    out_img=np.clip(out_img*gain[...,None],0,255)
    # only change pixels where the art changed (keeps anything the mockup painted in front)
    diff=(np.abs(nw-ow).sum(2)>18)&mk
    diff=(cv2.dilate(diff.astype(np.uint8),np.ones((25,25),np.uint8))>0)&mk
    al=cv2.GaussianBlur(diff.astype(np.float32),(0,0),3)*mk; al=np.clip(al*1.6,0,1)
    res=photo*(1-al[...,None])+out_img*al[...,None]
    cv2.imwrite(out,res.astype(np.uint8),[cv2.IMWRITE_JPEG_QUALITY,92])
    return int(diff.sum())
if __name__=='__main__':
    print(swap(*sys.argv[1:5]))
