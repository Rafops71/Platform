# Free scans (Poly Haven, CC0) for the mine scene
import json,urllib.request,concurrent.futures as c,os
H={"User-Agent":"scene-fetch/1.0"}
def g(u):
    for k in range(4):
        try: return urllib.request.urlopen(urllib.request.Request(u,headers=H),timeout=90).read()
        except Exception as e: x=e
    raise x
def save(p,u):
    if os.path.exists(p): return
    os.makedirs(os.path.dirname(p),exist_ok=True); d=g(u); open(p,'wb').write(d)
def mod(n,r='2k'):
    f=json.loads(g("https://api.polyhaven.com/files/"+n))['gltf']; f=f.get(r) or f['1k']; f=f['gltf']; save(f'as/{n}/{n}.gltf',f['url'])
    for k,v in f['include'].items(): save(f'as/{n}/{k}',v['url'])
    return n
def tx(n,r='2k'):
    f=json.loads(g("https://api.polyhaven.com/files/"+n))
    for k in('Diffuse','nor_gl','Rough','Displacement'):
        if k in f: save(f'as/tex/{n}_{k}.jpg',f[k][r]['jpg']['url'])
    return n
def hd(n): save(f'as/tex/{n}.hdr',json.loads(g("https://api.polyhaven.com/files/"+n))['hdri']['2k']['hdr']['url']); return n
if __name__=='__main__':
    J=[(mod,n) for n in('namaqualand_cliff_01','namaqualand_cliff_02','rock_face_01','rock_face_02','namaqualand_boulder_02','namaqualand_boulder_03','namaqualand_boulder_04','namaqualand_boulder_05','namaqualand_boulder_06','namaqualand_stones_01','namaqualand_rocks_01','rock_07','rock_09')]+[(tx,n) for n in('quarry_wall','quarry_wall_02','rocky_trail','gravel_road','rusty_painted_metal','dry_ground_rocks','muddy_tracks')]+[(hd,n) for n in('quarry_01_puresky','qwantani_sunset_puresky')]
    with c.ThreadPoolExecutor(8) as e:
        for f in c.as_completed([e.submit(a,b) for a,b in J]):
            try: print(f.result(),flush=True)
            except Exception as x: print('ERR',x,flush=True)
