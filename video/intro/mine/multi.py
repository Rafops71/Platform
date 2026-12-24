import sys,os; L=sys.argv[1].split(','); w,h,sp=map(int,sys.argv[2:5]); src=open('mine.py').read(); import bpy
exec(src[src.index('def setup('):src.index("if __name__")]); bpy.ops.wm.open_mainfile(filepath='mine.blend'); S=setup(w,h,sp)
for f in L: S.frame_set(int(f)); S.render.filepath=os.path.abspath(f'm{f}.png'); bpy.ops.render.render(write_still=True)
