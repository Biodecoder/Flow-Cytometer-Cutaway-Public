# Serviceable wet and pneumatic paths. Both the renderer and this model use the
# same port centers, in browser (Y up) coordinates.
with open(root+'/src/engine/fluid-ports.json') as source:
 ports=json.load(source)
g='fluidics'
clear_line=mat('Clear service tubing',(.69,.86,.88),.01,.31)
part='sheath_filter'
left,y,z=ports['filterIn']
right=ports['filterOut'][0]
for x,port_name in ((left,'filterIn'),(right,'filterOut')):
 part='port_'+port_name
 cyl((x-.058,y,z),(x+.058,y,z),.115,br,k=6)
 sleeve((x-.072,y,z),(x+.072,y,z),.071,.019,st)
part='sheath_filter'
for x in (left+.115,right-.115):
 cyl((x-.032,y,z),(x+.032,y,z),.237,al)
 cyl((x-.010,y,z),(x+.010,y,z),.244,bk)
# Longitudinal half-jacket and pleated element, open on the rear inspection side.
def filter_wall(name,radius,inside,x0,x1,material,start,end):
 global part
 part=name
 vertices=[];faces=[];n=32
 for i in range(n+1):
  a=start+(end-start)*i/n
  for x,r in ((x0,radius),(x1,radius),(x1,inside),(x0,inside)):
   vertices.append(xyz((x,y+r*math.sin(a),z+r*math.cos(a))))
 for i in range(n):
  for j in range(4):
   k=i*4+j;other=i*4+(j+1)%4
   faces.append((k,k+4,other+4,other))
 faces.extend([(3,2,1,0),tuple(range(n*4,n*4+4))])
 mesh=bpy.data.meshes.new(name);mesh.from_pydata(vertices,[],faces);mesh.update()
 obj=bpy.data.objects.new(name,mesh);bpy.context.collection.objects.link(obj);reg(obj,material)
filter_wall('filter_fixed_shell',.226,.194,left+.14,right-.14,st,-math.pi/2,math.pi/2)
filter_wall('filter_lid',.226,.194,left+.14,right-.14,gl,math.pi/2,1.5*math.pi)
part='filter_membrane'
for i in range(14):
 xa=left+.15+i*.038
 cyl((xa,y,z),(xa+.018,y,z),.145,hi,.105)
 cyl((xa+.018,y,z),(xa+.036,y,z),.105,hi,.145)
part='pressure_taps'
for tag in ('upstreamTap','downstreamTap'):
 x,top,z=ports[tag]
 sleeve((x,4.15,z),(x,top,z),.065,.025,br)
 cyl((x,top-.015,z),(x,top+.068,z),.102,st,k=6)
 cyl((x,top+.068,z),(x,top+.11,z),.091,blue)
part='air_regulator'
x,y,z=ports['regulator']
cyl((x,y-.17,z),(x,y+.085,z),.14,st)
cyl((x,y+.08,z),(x,y+.24,z),.113,dk,k=12)
hose([(x,y,z),(x-.06,3.86,z),ports['tankAir']],.033,bk)
cyl(tuple(ports['tankAir']),(-3.78,3.57,-.84),.061,br,k=6)
part='pickup_bore'
sleeve((-3.53,1.17,-.65),(-3.53,3.76,-.65),.048,.012,gl)
part='sample_valve_body'
x,y,z=ports['valveIn']
for end,port_name in ((x,'valveIn'),(ports['valveOut'][0],'valveOut')):
 part='port_'+port_name
 sleeve((end-.045,y,z),(end+.045,y,z),.089,.035,br)
part='sample_valve_body'
box((-2.16,4.20,z),(.54,.095,.32),dk)
box((-2.16,4.51,z-.12),(.56,.17,.15),al)
for xx in (-2.40,-1.92):box((xx,4.34,z-.10),(.07,.31,.12),st)
part='pinch_shoe'
box((-2.16,4.48,z),(.19,.18,.15),st,.035)
part='valve_sleeve'
sleeve(tuple(ports['valveIn']),tuple(ports['valveOut']),.061,.016,gl)
part='sample_manifold_tubes'
hose([sample[1],sample[2],ports['valveIn']],.050,clear_line)
hose([ports['valveOut'],sample[4],sample[5],sample[6]],.050,clear_line)
part='sheath_filter_tubes'
hose([sheath[0],sheath[1],(-3.2,4.15,-.74),ports['filterIn']],.048,clear_line)
hose([ports['filterOut'],sheath[3],sheath[4]],.047,clear_line)
