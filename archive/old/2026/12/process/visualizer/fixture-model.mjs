// The model consumes physical state. It never reads a DMX address or byte.
import * as THREE from 'three'
import {createAtmosphere, createGoboWheel, createProjector, createPlume} from './beams.mjs'

const metal = (color, metalness = .38, roughness = .52) => new THREE.MeshStandardMaterial({color, metalness, roughness})
const enamel = metal(0x393d42, .42, .46)
const casting = metal(0x282b30, .20, .67)
const edge = metal(0x52565c, .5, .44)
const rubber = metal(0x191b1d, .02, .8)
const recess = metal(0x101316, .12, .69)
const screw = metal(0x82888d, .7, .29)
const brass = metal(0xaf883e, .66, .34)
const glass = metal(0x687580, .58, .22)
const pcb = metal(0x424647, .18, .69)
const unitZ = new THREE.Vector3(0,0,1)
const DEG = THREE.MathUtils.degToRad

function group(parent, x=0, y=0, z=0) {
  const object = new THREE.Group()
  object.position.set(x,y,z)
  parent.add(object)
  return object
}

function part(parent, geometry, material, x, y, z) {
  const mesh = new THREE.Mesh(geometry, material)
  mesh.position.set(x,y,z)
  parent.add(mesh)
  return mesh
}

function box(p, material, x,y,z, w,h,d) {
  return part(p, new THREE.BoxGeometry(w,h,d), material, x,y,z)
}

function cylinder(p, material, x,y,z, r,h, axis='y', sides=18, top=r) {
  const m = part(p, new THREE.CylinderGeometry(top,r,h,sides), material,x,y,z)
  if (axis === 'z') m.rotation.x = Math.PI/2
  if (axis === 'x') m.rotation.z = -Math.PI/2
  return m
}

function shell(parent, mat, x,y,z, outline, depth, bevel=.002) {
  const path = new THREE.Shape()
  let first = true
  for (const [px,py] of outline) {
    if (first) {path.moveTo(px,py); first=false}
    else path.lineTo(px,py)
  }
  path.closePath()
  const g = new THREE.ExtrudeGeometry(path, {depth:depth-2*bevel, bevelEnabled:true, bevelSegments:2, steps:1, bevelSize:bevel, bevelThickness:bevel, curveSegments:4})
  return part(parent,g,mat,x,y,z-depth/2+bevel)
}

function roundedPanel(parent, mat, x,y,z,w,h,d,c) {
  const a=w/2-c, b=h/2-c, l=w/2, t=h/2
  return shell(parent,mat,x,y,z,[[-a,-t],[a,-t],[l,-b],[l,b],[a,t],[-a,t],[-l,b],[-l,-b]],d,Math.min(.0018,c*.45))
}

function bolts(p, width, height, z, radius, cy=0) {
  for (const x of [-width/2,width/2])
    for (const y of [-height/2,height/2]) cylinder(p,screw,x,cy+y,z,radius,.0015,'z',7)
}

function screen(p, text, x,y,z, w,h) {
  const canvas = document.createElement('canvas')
  canvas.width = 160
  canvas.height = 64
  const c = canvas.getContext('2d')
  c.fillStyle = '#162733'; c.fillRect(0,0,160,64)
  c.strokeStyle = '#587386'; c.lineWidth=3; c.strokeRect(2,2,156,60)
  c.fillStyle='#adcbdc'; c.font='bold 40px monospace'; c.textAlign='center'
  c.fillText(text, 80, 47)
  const map = new THREE.CanvasTexture(canvas)
  map.colorSpace = THREE.SRGBColorSpace
  const material = new THREE.MeshBasicMaterial({map,color:0xa4b3bd})
  part(p,new THREE.PlaneGeometry(w,h),material,x,y,z)
}

function lensMaterial() {
  return new THREE.MeshStandardMaterial({color:0x61717b, metalness:.65, roughness:.17, emissive:0, emissiveIntensity:1})
}

const lensColor = new THREE.Color()
function lightLens(material, emission, scale=5) {
  material.emissive.fromArray(emission.rgb)
  if (emission.rgb2) material.emissive.lerp(lensColor.fromArray(emission.rgb2), .5)
  material.emissive.multiplyScalar(emission.intensity * scale)
}

// Stamped brackets and moulded plastic carry many small fasteners and grille
// details. Batch rigid pieces by material once, keeping hinges independently movable.
function mergeRigid(group) {
  const batches = new Map()
  for (const obj of [...group.children]) {
    if (obj.isGroup) mergeRigid(obj)
    if (!obj.isMesh || obj.isInstancedMesh || obj.layers.mask !== 1) continue
    if (obj.material.isShaderMaterial || obj.material.transparent) continue
    if (!batches.has(obj.material)) batches.set(obj.material,[])
    batches.get(obj.material).push(obj)
  }
  for (const [material, parts] of batches) {
    if (parts.length < 2) continue
    const positions=[], normals=[], tex=[]
    for (const obj of parts) {
      obj.updateMatrix()
      const g=obj.geometry.index ? obj.geometry.toNonIndexed() : obj.geometry.clone()
      g.applyMatrix4(obj.matrix)
      for (const [name,target] of [['position',positions],['normal',normals],['uv',tex]])
        for (const value of g.getAttribute(name).array) target.push(value)
      group.remove(obj)
      g.dispose()
      obj.geometry.dispose()
    }
    const g=new THREE.BufferGeometry()
    g.setAttribute('position',new THREE.Float32BufferAttribute(positions,3))
    g.setAttribute('normal',new THREE.Float32BufferAttribute(normals,3))
    g.setAttribute('uv',new THREE.Float32BufferAttribute(tex,2))
    group.add(new THREE.Mesh(g,material))
  }
}

function footedBase(root, width, depth, height, addr) {
  for (const x of [-.34,.34]) for (const z of [-.33,.33])
    cylinder(root,rubber,x*width,.007,z*depth,.011,.014,'y',12,.014)
  const w = width/2
  shell(root,casting,0,.012,0,[[-w+.018,0],[w-.018,0],[w,.032],[w-.006,height-.006],[w-.022,height],[-w+.022,height],[-w+.006,height-.006],[-w,.032]],depth,.0035)
  roundedPanel(root,enamel,0,.012+height*.48,depth*.5,.72*width,height*.69,.003,.004)
  screen(root, String(addr).padStart(3,'0'), 0,.012+height*.56,depth*.5+.0025,.036,.014)
  for (let i=0;i<4;i++) cylinder(root,rubber,(i-1.5)*.009,.012+height*.29,depth*.5+.003,.0023,.002,'z',12)
  bolts(root,.68*width,.51*height,depth*.5+.003,.002,.012+height*.48)
  for (const x of [-.048,.048]) cylinder(root,recess,x,.012+height*.52,-depth*.5,.012,.005,'z')
  return .012+height
}

function tiltFork(p, {width,height,bottom,gap,depth}) {
  const axle = bottom + height
  roundedPanel(p,enamel,0,bottom+.010,0,width-.010,.026,depth,.006)
  // Separate pressed plates bridge the arms below the rotating body.
  const outline=[[-width*.48,.010],[width*.48,.010],[width*.48,height*.83]]
  for (let i=0;i<=10;i++) {
    const a=i*Math.PI/10
    outline.push([gap*Math.cos(a),height*.83-gap*.87*Math.sin(a)])
  }
  outline.push([-width*.48,height*.83])
  for (const z of [-depth*.46,depth*.46]) shell(p,enamel,0,bottom,z,outline,.004,.0008)
  for (const side of [-1,1]) {
    const shape=group(p, side*(width/2+gap)/2, bottom,0)
    shape.rotation.y=Math.PI/2
    const d = depth/2, w=(width/2-gap)
    shell(shape,casting,0,0,0,[[-d+.009,.003],[d-.01,.003],[d,.019],[d,height-.012],[d*.72,height+.012],[0,height+.025],[-d*.62,height+.022],[-d,height-.005]],w,.003)
    cylinder(p,edge,side*(width/2+.0005),axle,0,.021,.003,'x',22)
    cylinder(p,casting,side*(width/2+.003),axle,0,.012,.002,'x',18)
    cylinder(p,screw,side*(width/2+.005),axle,0,.003,.003,'x',7)
  }
  for (const x of [-.39,.39]) cylinder(p,screw,x*width,bottom+.018,depth/2+.001,.003,.002,'z',8)
  return axle
}

function roundLens(p, x,y,z, radius, luminous) {
  cylinder(p,recess,x,y,z,radius*1.14,radius*.24,'z',24)
  cylinder(p,edge,x,y,z+radius*.13,radius*1.015,.002,'z',24)
  cylinder(p,glass,x,y,z+radius*.18,radius,.003,'z',24)
  const optic = part(p,new THREE.SphereGeometry(radius,20,10),luminous,x,y,z+radius*.20)
  optic.scale.set(.91,.91,.23)
}

function intersectionDistance(anchor, room) {
  const loc = anchor.getWorldPosition(tempOrigin)
  const direction = anchor.getWorldDirection(tempDirection)
  let nearest=Infinity
  for (const [axis, lo, hi] of [['x',-room.width/2,room.width/2],['y',0,room.height],['z',-room.length/2,room.length/2]]) {
    const d=direction[axis]
    if (Math.abs(d) < 1e-8) continue
    const offset = ((d > 0 ? hi : lo)-loc[axis])/d
    if (offset > 0) nearest=Math.min(nearest,offset)
  }
  return Number.isFinite(nearest) ? nearest : room.length
}
const tempOrigin = new THREE.Vector3(), tempDirection = new THREE.Vector3()

function moverModel(root, scene, spec, room, optics) {
  const base = footedBase(root,.252,.181,.055,spec.address)
  cylinder(root,edge,0,base+.006,0,.052,.012)
  const yoke=group(root,0,base+.012,0)
  const axis=tiltFork(yoke,{width:.232,height:.162,bottom:.003,gap:.081,depth:.095})
  const head = group(yoke,0,axis,0)
  const body = group(head)
  body.rotation.x=-Math.PI/2
  const silhouette=[[-.057,-.075],[.054,-.075],[.074,-.056],[.077,.047],[.063,.073],[.045,.081],[-.051,.081],[-.072,.065],[-.077,.017],[-.072,-.05]]
  // Loft the moulded rear cover down to its ventilation grille.
  const contour=[[-.099,.49],[-.091,.69],[-.071,.88],[-.04,.98],[.064,1],[.085,.98],[.094,.91]]
  const positions=[], indices=[]
  const n=silhouette.length
  for (let j=0;j<contour.length;j++) {
    const [z,scale]=contour[j]
    for (let i=0;i<n;i++) {
      const [x,y]=silhouette[i]
      positions.push(x*scale,y*scale,z)
      if (j===0) continue
      const a=(j-1)*n+i, b=(j-1)*n+(i+1)%n
      indices.push(a,b,b+n,a,b+n,a+n)
    }
  }
  for (let i=1;i<n-1;i++) {
    const last=(contour.length-1)*n
    indices.push(0,i+1,i,last,last+i,last+i+1)
  }
  const cover=new THREE.BufferGeometry()
  cover.setAttribute('position',new THREE.Float32BufferAttribute(positions,3))
  cover.setAttribute('uv',new THREE.Float32BufferAttribute(new Float32Array(positions.length/3*2),2))
  cover.setIndex(indices);cover.computeVertexNormals()
  part(body,cover,casting,0,0,0)
  roundedPanel(body,enamel,0,.004,.091,.144,.147,.014,.023)
  for (let i=0;i<7;i++) {
    const y = (i-3)*.012
    box(body,recess,0,y,-.100,.065-.004*Math.abs(i-3),.003,.002)
  }
  const center=lensMaterial(), outer=lensMaterial()
  roundLens(body,0,.001,.100,.0355,center)
  for (const x of [-.042,.042]) for (const y of [-.048,.048])
    roundLens(body,x,y,.099,.015,outer)
  for (const [x,y] of [[-.064,0],[.064,0],[0,.061],[0,-.062]])
    cylinder(body,recess,x,y,.099,.0035,.002,'z',12)
  const source=group(body,0,.001,.112)
  const ring=group(body,0,0,.113)
  // Each carrier includes one open position in addition to its patterns.
  const wheel=createGoboWheel(9,8)
  const spotAngle=optics.spotAngle??18, washAngle=optics.washAngle??25
  const spot = createProjector(scene,source,{angle:spotAngle,maxAngle:spotAngle*1.4,radius:.033,candela:optics.spotCd??24000,reach:room.reach,map:wheel.texture,penumbra:.10})
  const wash = createProjector(scene,ring,{angle:washAngle,radius:.058,candela:optics.washCd??5800,reach:room.reach,penumbra:.58})
  return (s,haze) => {
    yoke.rotation.y=s.pan
    head.rotation.x=s.tilt
    if (s.spot.intensity > 0) wheel.update(s,intersectionDistance(source,room))
    lightLens(center,s.spot)
    lightLens(outer,s.wash)
    spot.update(s.spot,haze,spotAngle*(s.prism?1.4:1))
    wash.update(s.wash,haze)
  }
}

function ballModel(root, scene, spec, room, optics) {
  const base=footedBase(root,.226,.174,.055,spec.address)
  cylinder(root,edge,0,base+.005,0,.045,.010)
  const yoke=group(root,0,base+.011,0)
  const axis=tiltFork(yoke,{width:.212,height:.145,bottom:.005,gap:.079,depth:.077})
  const rotor=group(yoke,0,axis,0)
  const globe=part(rotor,new THREE.SphereGeometry(.0805,36,22),enamel,0,0,0)
  globe.scale.x=.97
  // The photos show two opposite centre lenses and four lenses at each side
  // of the axle. Electrical labels are inside the unit; number the two banks
  // in order around the drum, beginning at the forward centre optic.
  const axes=[[0,.5],[.62,-.27],[.62,.23],[.62,.73],[.62,1.23],[0,1.5],[-.62,-.27],[-.62,.23],[-.62,.73],[-.62,1.23]]
  const lamps = axes.map(([x,turn],index) => {
    const r=Math.sqrt(1-x*x), a=(turn-.33)*Math.PI
    const dir=new THREE.Vector3(x,r*Math.sin(a),r*Math.cos(a))
    const port=group(rotor)
    port.position.copy(dir).multiplyScalar(.077)
    port.quaternion.setFromUnitVectors(unitZ,dir)
    const material=lensMaterial()
    roundLens(port,0,0,0,.018,material)
    const anchor=group(port,0,0,.006)
    anchor.name='Emitter '+(index+1)
    return {material, projector:createProjector(scene,anchor,{angle:optics.ballAngle??4,radius:.016,candela:optics.ballCd??22000,reach:room.reach,penumbra:.34})}
  })
  for (const y of [-1,1]) {
    const vent=group(rotor,0,y*.079,0)
    vent.rotation.x = -y * Math.PI/2
    for (let i=-2;i<=2;i++) box(vent,recess,0,i*.003,.001,.015-Math.abs(i)*.003,.0014,.001)
  }
  return (s,haze) => {
    yoke.rotation.y=s.pan
    rotor.rotation.x=s.tilt
    lamps.forEach(({material,projector},i) => {
      const emission=s.emitters[i]
      if (!emission) return
      lightLens(material,emission,8)
      projector.update(emission,haze)
    })
  }
}

// A single draw per bank retains all the actual die positions through dimming.
function diodeGrid(p, material, columns, rows, width, height, z, centerY=0, skip=null) {
  const pitchX=width/columns,pitchY=height/rows
  const cells=[]
  for (let y=0;y<rows;y++) {
    if (y===skip) continue
    for (let x=0;x<columns;x++) cells.push([(x+.5)*pitchX-width/2,(y+.5)*pitchY-height/2+centerY])
  }
  const geometry = new THREE.BoxGeometry(pitchX*.57,pitchY*.55,.001)
  const instances = new THREE.InstancedMesh(geometry,material,cells.length)
  const transform=new THREE.Matrix4()
  cells.forEach(([x,y],i)=>instances.setMatrixAt(i,transform.makeTranslation(x,y,z)))
  p.add(instances)
}

function bracket(p, width, axleHeight, depth, mat=enamel) {
  const side=width/2-.002
  roundedPanel(p,mat,0,.002,0,width*.98,.004,depth,.001)
  for (const x of [-side,side]) {
    box(p,mat,x,axleHeight*.5,0,.004,axleHeight,depth)
    cylinder(p,rubber,x,axleHeight,0,.013,.009,'x',10)
    cylinder(p,edge,x,axleHeight,0,.008,.015,'x',12)
  }
}

function uvModel(root, scene, spec, room, optics) {
  const cy=.117, anchor=group(root,0,cy,0)
  bracket(root,.350,cy,.032)
  roundedPanel(anchor,casting,0,0,0,.332,.194,.091,.008)
  roundedPanel(anchor,enamel,0,0,.045,.326,.187,.004,.004)
  roundedPanel(anchor,pcb,0,0,.048,.276,.143,.002,.003)
  const material=lensMaterial()
  material.color.setHex(0x7a7085)
  diodeGrid(anchor,material,36,18,.272,.139,.051)
  for (const y of [-.086,.086]) for (const x of [-.149,-.05,.05,.149])
    cylinder(anchor,screw,x,y,.05,.0019,.001,'z',8)
  for (const x of [-.166,.166]) for (let i=0;i<17;i++)
    box(anchor,recess,x,(i-8)*.009,0,.003,.003,.064)
  const lamp=createProjector(scene,group(anchor,0,0,.052),{angle:optics.uvAngle??75,radius:.09,candela:optics.uvCd??160,reach:room.reach,penumbra:.6})
  return (s,haze) => {
    lightLens(material,s.emitters[0],5)
    lamp.update(s.emitters[0],haze)
  }
}

function strobeModel(root, scene, spec, room, optics) {
  const cy=.124, head=group(root,0,cy,0)
  bracket(root,.357,cy,.035)
  for (const x of [-.065,.065]) cylinder(root,brass,x,.004,0,.011,.005)
  roundedPanel(head,casting,0,0,0,.330,.094,.103,.007)
  for (let i=0;i<9;i++) box(head,enamel,0,(i-4)*.008,-.047,.295,.003,.014)
  roundedPanel(head,enamel,0,0,.052,.325,.088,.004,.005)
  roundedPanel(head,pcb,0,0,.055,.288,.046,.002,.001)
  const rgb=lensMaterial(), white=lensMaterial()
  diodeGrid(head,rgb,40,7,.285,.044,.057,0,3)
  diodeGrid(head,white,40,1,.285,.0062,.057)
  // The switchable diffuser sits over the LEDs. Scatter obscures their
  // individual outlines progressively without changing the DMX colour.
  const diffuser=new THREE.MeshStandardMaterial({color:0xbfc9ca,transparent:true,opacity:0,depthWrite:false,roughness:.87,emissive:0})
  const glassPane=part(head,new THREE.PlaneGeometry(.288,.046),diffuser,0,0,.058)
  bolts(head,.315,.078,.055,.0018)
  const fullAngle=optics.strobeAngle??120
  const projector=createProjector(scene,group(head,0,0,.059),{angle:fullAngle,maxAngle:Math.min(165,fullAngle+22),radius:.095,candela:optics.strobeCd??3183,reach:room.reach,penumbra:.55})
  const mix={rgb:[0,0,0],intensity:1}
  return (s,haze) => {
    const color=s.emitters[0], whites=s.emitters[1]
    lightLens(rgb,color,6)
    lightLens(white,whites,9)
    for (let i=0;i<3;i++) {
      mix.rgb[i]=color.rgb[i]*color.intensity*.58 + whites.rgb[i]*whites.intensity*.42
    }
    const broadened=Math.min(165,fullAngle+22*s.frost)
    // The diffuser redistributes the same flux over the widened solid angle.
    mix.intensity=(1-Math.cos(DEG(fullAngle/2)))/(1-Math.cos(DEG(broadened/2)))
    projector.update(mix,haze,broadened)
    diffuser.emissive.fromArray(mix.rgb).multiplyScalar(4)
    diffuser.opacity=.86*s.frost
    glassPane.visible=s.frost>.001
  }
}

function hazerModel(root, scene, spec) {
  const width=.233, depth=.280
  roundedPanel(root,casting,0,.141,0,width,.268,depth,.009)
  for (const x of [-.09,.09]) for (const z of [-.105,.105])
    cylinder(root,rubber,x,.005,z,.010,.010,'y',12)
  box(root,recess,0,.278,.007,.17,.005,.172)
  const tank=metal(0x797d84,.05,.53)
  roundedPanel(root,tank,0,.28,-.047,.111,.026,.087,.009)
  cylinder(root,edge,0,.307,-.047,.026,.029,'y',14)
  cylinder(root,casting,0,.326,-.047,.030,.010,'y',14)
  for (const x of [-.103,.103]) {
    box(root,enamel,x,.293,0,.005,.161,.024)
    cylinder(root,rubber,x,.217,0,.016,.027,'x',12)
  }
  box(root,enamel,0,.374,0,.211,.006,.025)
  const nozzle=group(root,0,.236,.131)
  nozzle.rotation.x=-DEG(13)
  roundedPanel(nozzle,recess,0,0,0,.085,.056,.024,.007)
  for (let i=-3;i<=3;i++) box(nozzle,enamel,0,i*.006,.014,.075,.002,.006)
  for (const x of [-width/2,width/2]) {
    cylinder(root,recess,x,.080,.06,.036,.004,'x',28)
    const fan=group(root,x,.080,.06)
    for (let i=-4;i<=4;i++) box(fan,edge,0,i*.006,0,.003,.002,.063*(1-Math.abs(i)*.10))
  }
  const plume=createPlume(scene,nozzle)
  return (s,haze,t,desk)=>plume(s,t,desk)
}

const builders={mover:moverModel,ball:ballModel,uv:uvModel,strobe:strobeModel,haze:hazerModel}

export function createFixtureModel(spec,scene,room) {
  createAtmosphere(scene,room)
  const root=new THREE.Group()
  root.name=spec.name
  root.userData.fixtureId=spec.id
  root.position.fromArray(spec.position)
  root.rotation.set(...spec.rotation.map(DEG))
  scene.add(root)
  const build=builders[spec.kind]
  if (!build) throw new Error('Unknown fixture geometry '+spec.kind)
  const bounds={...room,reach:Math.hypot(room.width,room.length,room.height)}
  const update=build(root,scene,spec,bounds,spec.optics??{})
  mergeRigid(root)
  root.traverse(obj=>{
    if (obj.isMesh && obj.layers.mask===1 && !obj.material.transparent) {
      obj.castShadow=true
      obj.receiveShadow=true
    }
  })
  root.updateMatrixWorld(true)
  return {root,update}
}
