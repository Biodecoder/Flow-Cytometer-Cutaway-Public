# Open B530 photomultiplier, with a staggered dynode chain and ceramic feedthrough.
g='detection'
x,y,z=cell['photocathode']
part='b530_multiplier'
ceramic=mat('Alumina insulator',(.83,.79,.66),.08)
emitter=mat('Copper beryllium dynodes',(.69,.40,.20),.74)
cathode=mat('Photocathode film',(.18,.43,.46),.52,.75)
box((x,y-.195,z-.33),(.53,.046,.69),al,.014)
box((x-.22,y+.015,z-.33),(.035,.40,.69),dk,.012)
box((x,y+.018,z-.65),(.52,.41,.054),ceramic,.018)
cyl((x,y,z),(x,y,z-.018),.12,cathode,k=40)
for i in range(7):
 side=1 if i%2 else -1
 dz=z-.082-i*.073
 cup=box((x+side*.058,y+.008,dz),(.14,.16,.022),emitter,.009)
 cup.rotation_euler.z=side*.57
 lip=box((x+side*.112,y+.008,dz+.012),(.022,.16,.043),emitter,.006)
 cyl((x+side*.145,y-.17,dz),(x+side*.097,y-.013,dz),.011,st)
 cyl((x+side*.145,y-.18,dz),(x+side*.14,y-.11,dz),.022,ceramic)
for side in [-1,1]:
 cyl((x+side*.145,y-.06,z-.67),(x+side*.145,y-.06,z-.74),.023,br)
part='fsc_aperture'
for h in [-.087,.087]:
 box((.929,3.45+h,.509),(.03,.022,.203),bk,.004)
cyl((.91,3.45,.514),(.928,3.45,.508),.028,bk,k=32)
box((.922,3.45,.545),(.012,.009,.081),st,.002)
g='flowcell';part='cuvette_section'
for side in [-1,1]:
 box((side*.173,3.63,.976),(.013,.58,.029),st,.003)
 for sign in [-1,1]:
  box((side*.143,3.63+sign*.28,.976),(.067,.013,.029),st,.003)
g='collection';part='jet_inspection_head'
# Backlight shines across the jet; the opposite telecentric camera peers through its aperture.
box((-.45,2.60,.54),(.12,.47,.32),dk,.018)
box((-.382,2.60,.58),(.014,.34,.22),hi,.004)
box((.60,2.59,.65),(.24,.18,.22),dk,.019)
for i,r in enumerate([.079,.095,.077]):
 cyl((.48-i*.044,2.59,.67),(.44-i*.044,2.59,.67),r,st if i==1 else bk)
cyl((.348,2.59,.67),(.342,2.59,.67),.057,gl)
box((-.245,2.57,.69),(.042,.49,.027),ceramic,.004)
for i in range(11):
 box((-.226,2.36+i*.04,.707),(.040 if i%5==0 else .022,.006,.006),dk,.001)
for side in [-1,1]:
 cyl((side*.51,2.47,.56),(side*.51,2.47,.32),.023,st)
 box((side*.51,2.47,.31),(.15,.06,.07),al,.008)
