"""Put back things that stand IN FRONT of a wall (posts, poles, plants) over a pasted banner,
by copying those pixels from the before photo inside hand-measured polygons."""
import sys, json
from PIL import Image, ImageDraw, ImageFilter
S='/tmp/claude-0/-home-user-hayat-menu/263a5c2a-bdd3-5dc0-9a3b-34ae2d691800/scratchpad/pg/'
def restore(after_path, before_path, polys, out_path, feather=1.5):
    a=Image.open(after_path).convert('RGB'); b=Image.open(before_path).convert('RGB')
    m=Image.new('L',a.size,0); d=ImageDraw.Draw(m)
    for p in polys: d.polygon([tuple(x) for x in p],fill=255)
    m=m.filter(ImageFilter.GaussianBlur(feather))
    a.paste(b,(0,0),m); a.save(out_path,quality=92); return a
if __name__=='__main__':
    job=json.load(open(sys.argv[1]))
    for j in job: restore(S+j['after'],S+j['before'],j['polys'],S+j['out']); print('ok',j['out'])
