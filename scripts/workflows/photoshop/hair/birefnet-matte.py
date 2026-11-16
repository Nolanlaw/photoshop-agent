"""Run the pinned BiRefNet ONNX matte locally, without network-capable inference providers."""
import argparse, json, time
from pathlib import Path
import numpy as np
import onnxruntime as ort
from PIL import Image, ImageOps
parser=argparse.ArgumentParser(description=__doc__)
parser.add_argument("source",type=Path)
parser.add_argument("weights",type=Path)
parser.add_argument("matte",type=Path)
args=parser.parse_args()
rgb=ImageOps.exif_transpose(Image.open(args.source)).convert("RGB")
opts=ort.SessionOptions()
opts.intra_op_num_threads=6
opts.inter_op_num_threads=1
session=ort.InferenceSession(str(args.weights),sess_options=opts,providers=["CPUExecutionProvider"])
inp=session.get_inputs()[0]
_, _, height, width=inp.shape
x=np.asarray(rgb.resize((width,height),Image.Resampling.LANCZOS),dtype=np.float32)/255.0
x=(x-np.array([.485,.456,.406],dtype=np.float32))/np.array([.229,.224,.225],dtype=np.float32)
started=time.monotonic()
y=session.run(None,{inp.name:x.transpose(2,0,1)[None].copy()})[0][0,0]
alpha=1/(1+np.exp(-np.clip(y,-80,80)))
a=Image.fromarray(np.rint(alpha*255).astype(np.uint8)).resize(rgb.size,Image.Resampling.LANCZOS)
with args.matte.open("xb") as out: a.save(out,format="PNG")
print(json.dumps({"provider":session.get_providers()[0],"seconds":round(time.monotonic()-started,3),"min":int(np.min(a)),"max":int(np.max(a)),"soft":int(((np.asarray(a)>0)&(np.asarray(a)<255)).sum())}))
