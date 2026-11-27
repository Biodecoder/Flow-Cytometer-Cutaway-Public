# Detail pass in instrument coordinates. All geometry is grouped by function on export.
g='fluidics';part='pressure_gauge'
x=-1.54;y=4.47;z=-.22
cyl((x,y,z),(x,y,.08),.295,dk);cyl((x,y,.08),(x,y,.11),.27,st);cyl((x,y,.11),(x,y,.125),.234,hi)
for i in range(11):
 a=math.radians(-130+26*i);xx=x+math.sin(a)*.194;yy=y+math.cos(a)*.194
 o=box((xx,yy,.128),(.013,.049 if i%2==0 else .031,.005),dk,.004);o.rotation_euler.y=-a
for value in (0,8,16):
 a=math.radians(-130+260*value/16)
 label(str(value),(x+math.sin(a)*.138,y+math.cos(a)*.138,.135),.044,dk)
label('REL',(x,y-.125,.135),.056,dk)
part='pressure_needle';cyl((x,y,.148),(x+.091,y+.115,.148),.012,blue,.004);cyl((x,y,.146),(x,y,.162),.026,dk)
part='transfer_fittings'
for pts in [sample[1:7],sheath[:4],sheath[4:-1]]:
 for a,b in [(pts[0],pts[1]),(pts[-1],pts[-2])]:
  aa=Vector(a);direction=(Vector(b)-aa).normalized()
  cyl(aa,aa+direction*.093,.082,br,k=6);cyl(aa+direction*.095,aa+direction*.15,.068,st)
hose(sheath[3:5],.047,fep)
g='loader';part='sample_fill';ring((-3.12,2.255,1.05),.214,.013,wet)
part='sample_tube'
for i in range(6):box((-3.01,1.65+i*.16,1.276),(.12 if i%2==0 else .074,.011,.008),hi,.003)
g='fluidics'
for x,level,n,m in [(-3.53,2.78,'sheath',wet),(-2.48,1.77,'waste',amb)]:
 part=n+'_fill';ring((x,level-.005,-.65),.378,.017,m)
 part=n+'_tank';box((x,3.15,-.239),(.56,.21,.025),dk,.016);label(n.upper(),(x,3.115,-.221),.082)
g='flowcell';part='cuvette'
for x in [-.155,.155]:
 for yy in [3.24,4.04]:bolt(x,yy,1.10)
part='piezo_nozzle'
# Sectioned piezo and electrode are built below.
hose([(.161,3.06,.8),(.38,3.05,.77),(.50,3.09,.23),(.57,3.12,-.49)],.026,bk)
g='excitation'
for i,(y,z,n) in enumerate([(3.65,.20,'405'),(3.45,1.05,'488')]):
 part='laser_'+n
 box((-.84,y-.21,z),(.27,.11,.46),dk)
 for dz in [-.14,.14]:
  cyl((-.84,y-.14,z+dz),(-.84,y+.13,z+dz),.026,st)
 for xx in [-.89,-.86,-.82]:cyl((xx,y,z),(xx+.015,y,z),.157,dk)
g='detection'
for i,n in enumerate(['V450','V525','B530','B585']):
 part='detector_'+n;x=1.14+i*.75
 box((x,3.29,.48),(.40,.065,.59),al)
 for dx in [-.14,.14]:
  cyl((x+dx,3.312,.66),(x+dx,3.34,.66),.043,dk,k=8)
  box((x+dx,3.55,.49),(.045,.38,.06),al)
 cyl((x+.21,3.62,.50),(x+.285,3.62,.50),.07,br,k=12)
part='optical_bench';label('OPTICAL   BENCH   /   04',(2.2,3.09,1.242),.089)

# Revolved section of an annular piece, with machined faces on both cut edges.
def shell_sector(profile, material, start, end, objective=False):
 vertices=[];faces=[];steps=32
 for i in range(steps+1):
  angle=start+(end-start)*i/steps
  for yy,radius in profile:
   point=(radius*math.cos(angle),3.55+radius*math.sin(angle),yy) if objective else (radius*math.cos(angle),yy,.8+radius*math.sin(angle))
   vertices.append(xyz(point))
 n=len(profile)
 for i in range(steps):
  for j in range(n):
   j2=(j+1)%n; k=i*n
   faces.append((k+j,k+j2,k+n+j2,k+n+j))
 faces.extend([tuple(range(n-1,-1,-1)),tuple(range(steps*n,(steps+1)*n))])
 mesh=bpy.data.meshes.new('Turned annular section');mesh.from_pydata(vertices,[],faces);mesh.update()
 obj=bpy.data.objects.new('Section',mesh);bpy.context.collection.objects.link(obj);reg(obj,material)

g='flowcell'
piezo=mat('Piezo ceramic',(.67,.58,.42),.16)
quartz=mat('Polished capillary',(.65,.88,.88),.07,.36)
copper=mat('Charge contact copper',(.69,.29,.13),.78)
for front,start,end in [(False,math.pi,2*math.pi),(True,0,math.pi)]:
 part='nozzle_front' if front else 'nozzle_section'
 shell_sector([(3.23,.16),(3.20,.197),(2.99,.16),(2.89,.112),(2.8,.043),(2.8,.024),(3.05,.048),(3.23,.08)],st,start,end)
 for yy in [3.045,3.10,3.155]:
  shell_sector([(yy,.17),(yy,.22),(yy+.04,.22),(yy+.04,.17)],piezo,start,end)
  shell_sector([(yy+.04,.168),(yy+.04,.224),(yy+.05,.224),(yy+.05,.168)],copper,start,end)
part='jet_capillary'
sleeve((0,2.81,.8),(0,3.25,.8),.062,.012,quartz,base=.024)
sleeve((0,3.26,.8),(0,3.9,.8),.058,.006,quartz,base=.033)
part='sheath_injector'
sleeve((0,3.86,.8),(0,4.04,.8),.044,.011,st)
for side in [-1,1]:
 hose([(side*.18,3.88,.66),(side*.11,3.83,.71),(side*.042,3.76,.79)],.021,quartz)
part='charge_contact'
shell_sector([(3.005,.049),(3.005,.083),(3.031,.083),(3.031,.049)],copper,math.pi,2*math.pi)
cyl((-.236,3.02,.8),(-.071,3.02,.8),.021,copper)
hose([(-.24,3.02,.8),(-.36,2.99,.73),(-.44,3.12,.37),(-.48,3.25,-.28)],.021,bk)

g='detection'
for i,r in enumerate([.27,.23,.31,.28]):
 front=.54-i*.10
 profile=[(front,r),(front-.08,r),(front-.08,r-.048),(front,r-.048)]
 for name,start,end in [('objective_cover',-.30,2.12),('objective',2.12,2*math.pi-.30)]:
  part=name
  shell_sector(profile,st if i%2 else dk,start,end,objective=True)
part='objective_glass'
for zz,rad in [(.495,.18),(.382,.158),(.27,.178)]:
 # A biconvex element with a cylindrical edge seated inside the split barrel.
 profile=[(zz+.023*(1-u*u),max(.0001,rad*u)) for u in [0,.25,.5,.75,1]]
 profile += [(zz-.008-.018*(1-u*u),max(.0001,rad*u)) for u in [1,.75,.5,.25,0]]
 shell_sector(profile,gl,0,2*math.pi,objective=True)
part='filter_cartridges'
for i,channel in enumerate(['V450','V525','B530','B585']):
 x=1.14+i*.75
 coating=mat(channel+' dielectric coating',[(.38,.26,.66),(.23,.55,.40),(.19,.54,.49),(.76,.44,.17)][i],.28,.67)
 sleeve((x,3.62,-.193),(x,3.62,-.247),.163,.022,br)
 cyl((x,3.62,-.223),(x,3.62,-.231),.139,coating,k=36)
 box((x+.16,3.62,-.22),(.064,.095,.07),bk,.012)
g='collection';part='plate_connections'
for side in [-1,1]:
 x=side*.48
 cyl((x,plate_mid,.23),(x,plate_mid,.47),.075,iv)
 hose([(x,plate_mid,.23),(x+side*.14,plate_mid,.20),(x+side*.36,plate_mid+.15,-.08),(x+side*.59,2.63,-.25)],.025,bk)

 part='plate_feedthroughs'
 end=(x+side*.59,2.63,-.25)
 box((end[0],end[1],-.40),(.29,.30,.21),dk,.034)
 cyl((end[0],end[1],-.34),end,.080,iv,k=16)
 cyl((end[0],end[1],-.57),(end[0],end[1],-.49),.076,br,k=6)
