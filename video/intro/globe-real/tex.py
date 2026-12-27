import sys; from PIL import Image; Image.MAX_IMAGE_PIXELS=None
d=sys.argv[1]; w=Image.open(d+'/w.jpg').convert('RGB'); w.resize((16384,8192),Image.LANCZOS).save('earth16.jpg',quality=95)
# the sea lanes the camera flies along: 40..155 E, 47 N..18 S, 120 px a degree (about 0.9 km)
o=Image.new('RGB',(13800,7800))
for k,x0,y0 in(('C1',0,90),('D1',90,90),('C2',0,0),('D2',90,0)):
    t=Image.open(f'{d}/{k}.jpg').convert('RGB').reduce(2)
    o.paste(t,(int((x0-40)*120),int((47-y0)*120))); print(k,flush=True)
o.save('lane.jpg',quality=95)
