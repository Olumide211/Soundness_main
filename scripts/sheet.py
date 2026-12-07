import sys
from PIL import Image
d=sys.argv[1]; fs=sys.argv[2:]
ims=[Image.open(f'{d}/f{f}.png').convert('RGB').resize((540,960)) for f in fs]
W=Image.new('RGB',(550*len(fs)-10,960))
for i,im in enumerate(ims): W.paste(im,(i*550,0))
W.save(f'{d}/sheet.png')
