cd "$(dirname "$0")"; rm -f t*.jpg; timeout 150 node r.js t $1 2>&1 | grep -E 'ERR|ERROR|TypeError' | head; ../st2/bv/bin/python -c "
import sys
from PIL import Image
L='$1'.split(',');n=len(L);s=Image.new('RGB',(1920,540*((n+1)//2)))
for i,k in enumerate(L): s.paste(Image.open(f't{k}.jpg').resize((960,540)),((i%2)*960,i//2*540))
s.save('sheet.png')"
