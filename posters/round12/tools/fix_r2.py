from PIL import Image, ImageFilter, ImageEnhance, ImageDraw, ImageChops
S='/tmp/claude-0/-home-user-hayat-menu/263a5c2a-bdd3-5dc0-9a3b-34ae2d691800/scratchpad/pg/'
Image.MAX_IMAGE_PIXELS=None
art=Image.open(S+'src/posters/round11/print/01_R1-C2_main-gate-chef.jpg').convert('RGB')
# fits the brown wall face: just under the stone strip to just above the ground, ending at the middle pillar
x0,x1=150,3148; W=x1-x0; H=round(W*art.height/art.width); y1=3100; y0=y1-H
fr=20
for name in ('R2-A','R2-F'):
    orig=Image.open(S+f'src/posters/round11/hd/{name}.jpg').convert('RGB'); im=orig.copy()
    a=art.resize((W-2*fr,H-2*fr),Image.LANCZOS)
    a=ImageEnhance.Brightness(a).enhance(0.80); a=ImageEnhance.Color(a).enhance(0.92)
    a=Image.blend(a,Image.new('RGB',a.size,(120,90,70)),0.06)
    sh=Image.new('L',im.size,0); ImageDraw.Draw(sh).rectangle([x0+6,y0+8,x1+8,y1+10],fill=120)
    sh=sh.filter(ImageFilter.GaussianBlur(10)); im=Image.composite(Image.new('RGB',im.size,(20,12,8)),im,sh)
    board=Image.new("RGB",(W,H),(28,26,26)); board.paste(a,(fr,fr))
    g=Image.linear_gradient('L').rotate(90).resize((W,H)).point(lambda v:int(255-v*0.18))
    board=Image.composite(board,Image.new('RGB',(W,H),(30,22,18)),g)
    im.paste(board,(x0,y0))
    im.save(S+f'{name}_fixed.jpg',quality=90)
    t=im.copy(); t.thumbnail((1600,1600)); t.save(S+f'{name}_fixed_view.jpg',quality=85)
    im.crop((600,2500,2700,3250)).resize((1400,500)).save(S+f'{name}_zoom.jpg',quality=85)
print('ok',x0,W,H)
