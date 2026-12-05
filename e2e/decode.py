import sys, json
import zxingcpp
from PIL import Image
out = []
for path in sys.argv[1:]:
    img = Image.open(path).convert('L')
    res = zxingcpp.read_barcodes(img)
    out.append({'file': path, 'codes': sorted([(str(r.format).split('.')[-1], r.text) for r in res])})
print(json.dumps(out, ensure_ascii=False))
