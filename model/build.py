"""Author the instrument in browser-world coordinates (Y up, +Z toward operator)."""
import bpy, math, os, json
from mathutils import Vector
from collections import defaultdict
bpy.ops.wm.read_factory_settings(use_empty=True)
root=os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
with open(root+'/src/engine/sorter-geometry.json') as geometry_file:
 geometry=json.load(geometry_file)
with open(root+'/src/engine/flow-cell.json') as cell_file:
 cell=json.load(cell_file)
def xyz(p): return Vector((p[0],-p[2],p[1]))
def mat(name,col,metal=0,alpha=1):
 m=bpy.data.materials.new(name);m.use_nodes=True;s=m.node_tree.nodes.get('Principled BSDF');s.inputs['Base Color'].default_value=(*col,1);s.inputs['Metallic'].default_value=metal;s.inputs['Roughness'].default_value=.35;s.inputs['Alpha'].default_value=alpha;m.diffuse_color=(*col,alpha);return m
iv=mat('Warm porcelain',(.81,.8,.72));hi=mat('Ceramic white',(.94,.92,.83));dk=mat('Anodized graphite',(.055,.071,.078),.45);bk=mat('Rubber seal',(.015,.022,.025));al=mat('Brushed aluminium',(.45,.50,.50),.7);st=mat('Stainless steel',(.71,.75,.76),.82);br=mat('Brass',(.55,.34,.12),.65);blue=mat('Cobalt enamel',(.022,.092,.46),.3);gl=mat('Optical glass',(.57,.85,.94),.1,.24);wet=mat('Sheath liquid',(.22,.58,.7),.12,.75);amb=mat('Waste liquid',(.6,.42,.21),.2);pcb=mat('PCB soldermask',(.052,.17,.13));fep=mat('FEP',(.55,.73,.73));v=mat('Violet source',(.4,.18,.8));c=mat('Blue source',(.02,.54,.85))
groups={};parts=defaultdict(list)
for n in 'housing cover loader fluidics flowcell excitation detection electronics collection'.split():
 e=bpy.data.objects.new(n,None);bpy.context.collection.objects.link(e);groups[n]=e
g='housing';part='chassis'
def reg(o,m):
 o.data.materials.append(m);o.parent=groups[g];parts[g,part].append(o);return o
def box(p,d,m,r=.036):
 bpy.ops.mesh.primitive_cube_add(size=1,location=xyz(p));o=reg(bpy.context.object,m);o.dimensions=(d[0],d[2],d[1]);bpy.ops.object.transform_apply(location=False,rotation=False,scale=True)
 if r:
  b=o.modifiers.new('Machined radius','BEVEL');b.width=r;b.segments=3;o.modifiers.new('Machined normals','WEIGHTED_NORMAL')
 return o
def cyl(a,b,r,m,r2=None,k=24):
 a,b=xyz(a),xyz(b);q=b-a;bpy.ops.mesh.primitive_cone_add(vertices=k,radius1=r,radius2=r if r2 is None else r2,depth=q.length,location=(a+b)/2);o=reg(bpy.context.object,m);o.rotation_euler=q.to_track_quat('Z','Y').to_euler()
 for f in o.data.polygons:f.use_smooth=len(f.vertices)==4
 return o
def sleeve(a,b,r,wall,m,base=None):
 # Four connected rings form a hollow wall, including the inside face and lip.
 a,b=xyz(a),xyz(b);axis=(b-a).normalized();u=axis.orthogonal().normalized();v=axis.cross(u);k=32;points=[];faces=[]
 for center,radius in [(a,base or r),(b,r),(b,r-wall),(a,(base or r)-wall)]:
  for i in range(k):
   angle=2*math.pi*i/k;points.append(center+radius*(u*math.cos(angle)+v*math.sin(angle)))
 for row in range(4):
  for i in range(k):
   j=(i+1)%k;nr=(row+1)%4;faces.append((row*k+i,row*k+j,nr*k+j,nr*k+i))
 mesh=bpy.data.meshes.new('Bored sleeve');mesh.from_pydata(points,[],faces);mesh.update()
 for f in mesh.polygons:f.use_smooth=f.index//k in [0,2]
 o=bpy.data.objects.new('Bored sleeve',mesh);bpy.context.collection.objects.link(o);reg(o,m)
def hose(pts,r,m):
 d=bpy.data.curves.new('Swept tubing','CURVE');d.dimensions='3D';d.resolution_u=8;d.bevel_depth=r;d.bevel_resolution=2;s=d.splines.new('BEZIER');s.bezier_points.add(len(pts)-1)
 for k,p in zip(s.bezier_points,pts):k.co=xyz(p);k.handle_left_type=k.handle_right_type='AUTO'
 o=bpy.data.objects.new('Tube',d);bpy.context.collection.objects.link(o);reg(o,m)
def label(t,p,size=.12,m=iv):
 d=bpy.data.curves.new(t,'FONT');d.body=t;d.size=size;d.align_x='CENTER';d.space_character=1.12;o=bpy.data.objects.new(t,d);bpy.context.collection.objects.link(o);o.location=xyz(p);o.rotation_euler.x=math.pi/2;reg(o,m)
def ring(p,r,w,m):
 bpy.ops.mesh.primitive_torus_add(major_radius=r,minor_radius=w,location=xyz(p),major_segments=36,minor_segments=10);return reg(bpy.context.object,m)
def bolt(x,y,z):
 cyl((x,y,z),(x,y,z+.035),.059,st,k=12);cyl((x,y,z+.035),(x,y,z+.039),.026,bk,k=6)
box((0,.16,0),(8.15,.3,3.4),bk,.12);box((0,.43,0),(8.65,.48,3.82),iv,.16);box((0,.69,0),(8.32,.13,3.53),dk)
part='rear_service_panel';box((0,3,-1.55),(8.45,4.8,.32),iv,.16);box((0,3,-1.33),(7.98,4.39,.13),dk)
for x in [-4.13,4.13]:
 part='left_upright' if x<0 else 'right_upright'
 box((x,3,-.25),(.31,4.84,2.88),iv,.12);box((x,3,1.21),(.24,4.65,.045),al)
 for y in [1,2.95,5.1]:bolt(x,y,1.24)
part='cabinet_roof';box((0,5.35,-.63),(8.5,.31,2.01),iv,.11)
part='chassis';box((0,.64,1.77),(8.53,.45,.22),hi,.09);label('FLOW   /   OPTICAL INSTRUMENT',(-2.63,.60,1.891),.12,dk)
for i in range(23):box((1.72+i*.09,.64,1.891),(.045,.16,.017),dk,.012)
g='cover';part='access_cover'
# Fascia built around genuine apertures. Wings and roof wrap over an inset service face.
box((0,5.04,1.60),(8.44,.89,.58),iv,.19);box((0,5.44,.34),(8.46,.32,3.08),hi,.14)
box((0,.95,1.65),(8.43,.32,.42),iv,.12)
for x,w in [(-3.89,.59),(-1.97,.82),(3.05,2.35)]:
 box((x,2.85,1.68),(w,3.71,.44),iv,.13)
box((-.02,3.72,1.68),(3.68,1.99,.45),iv,.15)
box((-.02,2.67,1.68),(3.75,.23,.44),dk,.075)
box((-.02,2.64,1.925),(3.10,.035,.021),blue,.008)
label('CYTOMETER    /    02',(.1,3.57,1.919),.21,dk)
label('S A M P L E',(-3.08,4.88,1.898),.12,dk);label('C O L L E C T I O N',(0,2.77,1.92),.09,iv)
for i in range(16):box((2.25+i*.097,1.68,1.911),(.044,.54,.023),dk,.018)
box((2.99,3.54,1.924),(1.46,.48,.064),dk,.08);label('SYSTEM   •   READY',(2.98,3.50,1.962),.108,hi)
for i in range(3):box((2.53+i*.19,3.40,1.96),(.09,.027,.017),c)
part='inspection_hatch'
smoke=mat('Smoked borosilicate',(.29,.43,.46),.06,.18)
box((.02,1.88,1.688),(3.58,1.48,.082),smoke,.075)
for y in [1.15,2.54]:box((0,y,1.73),(3.63,.105,.13),al,.045)
for x in [-1.76,1.76]:box((x,1.85,1.73),(.10,1.44,.13),al,.045)
for x in [-1.12,1.12]:cyl((x-.15,1.16,1.83),(x+.15,1.16,1.83),.072,st)
box((0,2.43,1.80),(.69,.095,.12),dk,.04)
g='loader';part='sample_lift';x=-3.12;z=1.05
box((x,2.37,.48),(1.25,3.13,.44),iv,.14);box((x,2.34,.73),(.88,2.5,.09),dk,.06)
for dx in [-.36,.36]:cyl((x+dx,1.09,.86),(x+dx,3.41,.86),.052,st)
part='sample_carriage';box((x,1.24,z),(.93,.22,.83),al);cyl((x,1.35,z),(x,1.51,z),.34,bk);part='sample_tube';sleeve((x,1.44,z),(x,2.85,z),.254,.018,gl);ring((x,2.86,z),.251,.025,st)
part='sample_probe';box((x,3.48,.89),(.94,.35,.81),blue,.09);cyl((x,2.32,z),(x,3.33,z),.034,st);label('SAMPLE',(x,3.44,1.306));part='sample_fill';cyl((x,1.47,z),(x,2.26,z),.225,wet)
sample=[[-3.12,2.15,1.05],[-3.12,3.68,.88],[-3,4.14,.87],[-2.15,4.35,.55],[-.53,4.67,.49],[0,4.28,.8],[0,3.92,.8],[0,3.65,.8],[0,3.45,.8],[0,2.8,.8]]
sheath=[[-3.53,3.76,-.65],[-3.53,4.03,-.65],[-2.1,4.15,-.74],[-1.71,4.32,-.65],[-1.18,4.44,-.22],[-.68,4.51,-.06],[-.3,4.23,.48],[-.18,3.83,.8],[0,3.65,.8]]
sample[7:9]=[cell['violet']['center'],cell['blue']['center']]
sheath[-1]=sample[7]
g='fluidics'
for x,m,n in [(-3.53,wet,'sheath'),(-2.48,amb,'waste')]:
 part=n+'_tank';z=-.65;cyl((x,1,z),(x,3.43,z),.42,gl)
 for y in [1,3.4]:cyl((x,y,z),(x,y+.16,z),.44,al)
 cyl((x,3.55,z),(x,3.77,z),.11,br,k=6)
 for i in range(7):box((x+.16,1.37+i*.25,z+.389),(.12,.024,.01),dk)
 if n=='waste':hose([(x,3.76,z),(x,3.99,z),(-1.65,3.76,-1.04),(-.54,2.02,-.67),(0,.90,.8)],.043,fep)
 part=n+'_fill';cyl((x,1.04,z),(x,2.78 if n=='sheath' else 1.77,z),.39,m)
part='manifold';box((-1.56,4.46,-.68),(1.04,.57,.65),al)
for x in [-1.86,-1.52,-1.18]:cyl((x,4.75,-.68),(x,4.98,-.68),.112,bk);cyl((x,4.44,-.34),(x,4.44,-.22),.1,br,k=6)
hose(sheath[4:-1],.05,fep)
g='flowcell';part='cuvette'
# Separate polished front window and three quartz walls expose the bore in section view.
for x in [-.183,.183]:box((x,3.61,.8),(.052,.72,.41),gl,.015)
box((0,3.61,.61),(.34,.72,.034),gl,.008)
part='cuvette_window';box((0,3.61,.994),(.34,.72,.028),gl,.008)
part='cuvette_mount'
for yy in [3.22,4]:
 for x in [-.206,.206]:box((x,yy,.8),(.20,.11,.58),al,.032)
 for z in [.55,1.05]:box((0,yy,z),(.23,.11,.08),al,.019)
for x in [-.25,.25]:cyl((x,3.22,.59),(x,4.05,.59),.033,st)
g='excitation';exc={}
for i,(y,m,n) in enumerate([(sample[7][1],v,'405'),(sample[8][1],c,'488')]):
 part='laser_'+n;x=-2.14 if i==0 else -1.92;z=.2 if i==0 else 1.05;box((x,y,z),(1.05,.31,.48),dk,.055)
 for j in range(8):box((x-.43+j*.115,y+.19,z),(.058,.13,.47),al,.013)
 label(n+' nm',(x,y-.045,z+.25));cyl((x+.52,y,z),(x+.71,y,z),.135,m);cyl((-.89,y,z),(-.75,y,z),.14,al);cyl((-.75,y,z),(-.72,y,z),.11,m)
 exc[n]=[[x+.7,y,z],[-.8,y,z],[0,y,.8]]
g='detection';part='optical_bench';box((2.28,3.13,-.02),(3.6,.23,2.5),dk,.09)
for i in range(12):
 for j in range(5):cyl((.68+i*.275,3.245,-1.03+j*.46),(.68+i*.275,3.251,-1.03+j*.46),.036,bk,k=12)
# Side light is collected at right angles and reflected along the filter bank.
part='objective';o=box((0,3.57,.015),(.055,.48,.49),gl);o.rotation_euler.z=.78
det={}
for i,n in enumerate(['V450','V525','B530','B585']):
 part='detector_'+n;x=1.14+i*.75;box((x,3.36,.015),(.13,.22,.31),al);o=box((x,3.62,.015),(.058,.43,.43),gl);o.rotation_euler.z=.78
 sleeve((x,3.62,-.12),(x,3.62,-.31),.19,.035,al);sleeve((x,3.62,-.13),(x,3.62,-.18),.224,.055,blue)
 if n=='B530':part='pmt_cover'
 box((x,3.75,-.66),(.58,.75,.62),dk,.075);label(n,(x,3.94,-.341),.128)
 part='detector_'+n
 for dx in [-.2,.2]:bolt(x+dx,3.48,-.34)
 hose([(x,4.13,-.55),(x,4.39,-.58),(x+.13,4.51,-.83),(x+.18,4.48,-1.16)],.033,bk)
 det[n]=[[0,3.65 if i<2 else 3.45,.8],[0,3.55,.47],[0,3.57,.015],[x,3.62,.015],[x,3.62,-.15],[x,3.62,-.35]]
 det[n][0]=sample[7 if i<2 else 8]
det['B530'][3:]=[cell['splitter'],cell['filter'],cell['photocathode']]
# Forward scatter continues along the blue source axis, beyond the cuvette.
part='detector_FSC';box((1.19,3.42,.42),(.35,.32,.32),dk);cyl((.96,3.45,.49),(1.04,3.45,.46),.138,gl);box((.97,3.45,.495),(.025,.22,.034),bk)
det['FSC']=[[0,3.45,.8],[.97,3.45,.495],[1.19,3.45,.42]]
part='detector_SSC';box((.08,3.46,-.65),(.62,.62,.57),dk);cyl((.08,3.46,-.36),(.08,3.46,-.18),.21,gl);det['SSC']=[[0,3.45,.8],[0,3.55,.47],[0,3.57,.015],[.08,3.46,-.18],[.08,3.46,-.65]]
g='electronics';part='digitizer';box((2.43,4.62,-1.06),(2.91,.91,.095),pcb)
for i in range(5):
 x=1.27+i*.56;box((x,4.65,-.98),(.34,.27,.075),bk)
 for j in range(5):
  for dy in [-.17,.17]:box((x-.12+j*.06,4.65+dy,-.976),(.029,.074,.028),st,0)
 box((x,4.33,-.96),(.31,.13,.14),iv)
for x in [1.05,3.79]:
 for y in [4.23,5.01]:bolt(x,y,-1)
g='collection';part='sort_chamber';box((0,.84,.43),(3.55,.14,.18),al,.06)
for x in [-1.64,1.64]:box((x,1.02,.71),(.10,.49,.83),al,.045)
plate_height=geometry['plateTop']-geometry['plateBottom']
plate_mid=(geometry['plateTop']+geometry['plateBottom'])/2
for x in [-.48,.48]:
 part='deflection_plates'
 box((x,plate_mid,geometry['jetZ']),(.075,plate_height,.54),br,.025)
 box((x,plate_mid,.42),(.26,.22,.32),iv)
 for yy in [plate_mid-.1,plate_mid+.1]:
  cyl((x,yy,.41),(x,yy,.62),.052,st)
part='catch_tray'
box((0,.79,.83),(3.3,.045,.96),st,.02)
for z in [.36,1.30]:box((0,.85,z),(3.3,.12,.035),al,.014)
for x in [-1.64,1.64]:box((x,.85,.83),(.035,.12,.96),al,.014)
part='holder_rail'
for x in [-1.5,1.5]:
 cyl((x,.96,.42),(x,.96,1.26),.035,st)
part='holder_carriage'
box((0,.93,.50),(3.16,.10,.13),dk,.02)
collect={}
for i,n in enumerate(['T1','T2','waste','T3','T4']):
 x=(i-2)*geometry['tubePitch']
 part='outlet_'+n
 if n=='waste':
  sleeve((x,.83,.8),(x,geometry['mouthY'],geometry['jetZ']),.19,.19-geometry['wasteRadius'],dk,base=.105)
  ring((x,1.53,.8),.19,.027,br)
 else:
  sleeve((x,.82,.8),(x,1.07,.8),.197,.018,gl,base=.068)
  sleeve((x,1.07,.8),(x,geometry['mouthY'],geometry['jetZ']),.197,.197-geometry['tubeRadius'],gl)
  part='liquid_'+n+'_fill'
  liquid=wet
  cyl((x,.845,.8),(x,1.07,.8),.064,liquid,.177)
  level=[1.18,1.23,0,1.15,1.20][i]
  cyl((x,1.07,.8),(x,level,.8),.177,liquid)
  ring((x,level,.8),.17,.009,liquid)
  part='outlet_'+n
  ring((x,1.53,.8),.197,.023,hi)
  for mark in range(1,7):
   y=1.10+mark*.052
   box((x+.065,y,.978),(.074 if mark%2==0 else .046,.008,.012),st,.002)
  ring((x,.98,.8),.152,.013,dk)
  if n=='T1':box((x-.20,.96,.61),(.07,.12,.08),br,.012)
 box((x,.90,.55),(.18,.10,.39),al)
 label(['01','02','W','03','04'][i],(x,.77,1.895),.115,dk)
 collect[n]=[[0,2.8,.8],[0,geometry['breakY'],geometry['jetZ']],[x*.06,2.18,.8],[x*.36,1.92,.8],[x,geometry['mouthY'],geometry['jetZ']]]
part='service_drawer';box((3.02,1.67,0),(1.76,1.62,1.8),iv,.11);box((3.02,1.72,.925),(1.49,1.32,.06),dk,.07)
for i in range(10):box((3.02,1.22+i*.107,.983),(1.14,.038,.054),al,.013)
for x in [2.38,3.66]:
 for y in [1.17,2.27]:bolt(x,y,.968)
exec(compile(open(os.path.join(os.path.dirname(__file__),'details.py')).read(),'details.py','exec'))
exec(compile(open(os.path.join(os.path.dirname(__file__),'optical_section.py')).read(),'optical_section.py','exec'))
exec(compile(open(os.path.join(os.path.dirname(__file__),'fluidics_section.py')).read(),'fluidics_section.py','exec'))
# Batch into selectable components; local global-aligned fill origins at tank bottom.
for (assembly,name),objects in parts.items():
 bpy.ops.object.select_all(action='DESELECT')
 for o in objects:o.select_set(True)
 bpy.context.view_layer.objects.active=objects[0];bpy.ops.object.convert(target='MESH')
 if len(objects)>1:bpy.ops.object.join()
 o=bpy.context.object;o.name=name;o['assembly']=assembly
 if name.endswith('_fill'):
  bpy.ops.object.transform_apply(location=False,rotation=True,scale=True)
  zlow=min(pt.co.z for pt in o.data.vertices)
  for pt in o.data.vertices:pt.co.z-=zlow
  o.location.z+=zlow
# Inspection window rotates around the two lower hinge barrels.
from mathutils import Matrix
for name,pos in [('inspection_hatch',(0,1.16,1.83)),('pressure_needle',(-1.54,4.47,.148))]:
 h=bpy.data.objects[name];pivot=xyz(pos);basis=h.matrix_world.copy()
 h.data.transform(Matrix.Translation(-pivot) @ basis);h.matrix_world=Matrix.Translation(pivot)
for name,pivot in [('cover',(-4.2,0,1.7)),('loader',(-3.66,1.27,.51))]:
 groups[name].location=xyz(pivot)
 for child in groups[name].children:child.location-=xyz(pivot)
paths=dict(fluidPorts=ports,sample=sample,sheath=sheath,excitation=exc,detection=det,collection=collect,fills=dict(sample='sample_fill',sheath='sheath_fill',waste='waste_fill'),cover='cover',loader='loader')
for name,pts in {**{'sample':sample,'sheath':sheath},**exc,**det,**collect}.items():
 for i,p in enumerate(pts):
  e=bpy.data.objects.new('anchor_'+name+'_'+str(i),None);bpy.context.collection.objects.link(e);e.location=xyz(p);e.empty_display_size=.04
with open(root+'/public/models/paths.json','w') as f:json.dump(paths,f,indent=2)
bpy.ops.object.select_all(action='DESELECT');bpy.context.preferences.filepaths.save_version=0
bpy.ops.wm.save_as_mainfile(filepath=root+'/model/cytometer.blend')
bpy.ops.export_scene.gltf(filepath=root+'/public/models/cytometer.glb',export_format='GLB',export_extras=True)
