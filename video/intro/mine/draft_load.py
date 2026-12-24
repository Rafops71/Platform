"""ROUGH DRAFT, 8-11 s: the loading shot from mine.blend, with a second truck rolling past behind. draft_load.py A B STEP W H SPP"""
import sys,os; src=open('mine.py').read(); import bpy,math; HERE=os.getcwd()
exec(src[src.index('def setup('):src.index("if __name__")]); bpy.ops.wm.open_mainfile(filepath=HERE+'/mine.blend')
with bpy.data.libraries.load(HERE+'/pit.blend') as (a_,b_): b_.meshes=['truckm']
me=b_.meshes[0]
for i,m in enumerate(me.materials): me.materials[i]=bpy.data.materials.get(m.name.split('.')[0]) or m
o=bpy.data.objects.new('truck2',me); bpy.context.scene.collection.objects.link(o); o.rotation_euler=(math.pi/2,0,0)
for f in(30,120): o.location=(3+(f-42)*.27,11.5,.15); o.keyframe_insert('location',frame=f)
for l in o.animation_data.action.layers:
    for st in l.strips:
        for cb in st.channelbags:
            for fc in cb.fcurves:
                for k in fc.keyframe_points: k.interpolation='LINEAR'
a,b,st,w,h,sp=map(int,sys.argv[1:7]); S=setup(w,h,sp); S.cycles.max_bounces=3
for f in range(a,b+1,st): S.frame_set(f); S.render.filepath=f'{HERE}/dr/l{f:04d}.png'; bpy.ops.render.render(write_still=True)
