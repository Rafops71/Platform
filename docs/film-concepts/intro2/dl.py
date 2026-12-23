import json,urllib.request,concurrent.futures as c
H={"User-Agent":"storyboard-fetch/1.0"}
def g(u): return urllib.request.urlopen(urllib.request.Request(u,headers=H),timeout=60).read()
def hd(n): 
  f=json.loads(g("https://api.polyhaven.com/files/"+n)); open(f"tex/{n}.hdr","wb").write(g(f["hdri"]["2k"]["hdr"]["url"])); return n
def tx(n):
  f=json.loads(g("https://api.polyhaven.com/files/"+n)); o=[n]
  for k in("Diffuse","nor_gl","Rough"):
    if k in f: open(f"tex/{n}_{k}.jpg","wb").write(g(f[k]["2k"]["jpg"]["url"])); o.append(k)
  return o
with c.ThreadPoolExecutor(6) as e:
  fs=[e.submit(hd,n) for n in["industrial_sunset_02_puresky","qwantani_sunset_puresky","studio_small_09","belfast_sunset_puresky","quarry_01_puresky"]]+[e.submit(tx,n) for n in["container_side","concrete_floor_worn_001","rock_face_03","aerial_rocks_02","rusty_metal_02","red_laterite_soil_stones"]]
  for f in fs:
    try: print(f.result())
    except Exception as x: print("ERR",x)
