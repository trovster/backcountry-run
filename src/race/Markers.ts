import { Batch } from '../world/Props'
import { HALF_WIDTH } from './Track'
import type { Track } from './Track'

export function markers(track: Track) {
  const batch = new Batch(), dark = '#13202c', yellow = '#ffb000', white = '#fff6df'
  // Build each cross-section in the local coordinate frame of the racing line.
  function section(distance: number) {
    return (x:number,y:number,z:number,w:number,h:number,d:number,c:string,angle=0) => {
      const p = track.at(distance + z, x)
      batch.box(p.x,p.y+y,p.z,w,h,d,c,0,p.yaw,angle)
    }
  }
  const box = section(0)
  for (const side of [-1,1]) {
    box(side*8,2.9,0,.64,6.4,.68,dark)
    box(side*8,2.9,-.35,.47,5.8,.024,yellow)
    box(side*8,.52,0,1.1,1.18,1.28,dark)
  }
  box(0,5.79,0,16.6,1.42,.56,dark)
  box(0,6.56,0,16.65,.14,.62,yellow)
  for(let i=0;i<30;i++) {
    const x = (i-14.5)*.5
    for(let j=0;j<2;j++) {
      const color = (i+j)%2 ? white : dark
      box(x,.064,j*.5,.51,.024,.52,color)
      box(x,5.54+j*.5,-.3,.51,.5,.08,color)
    }
  }
  for(let d=8;d<track.length-6;d+=12) {
    const place = section(d), bend = track.bend(d)
    for (const side of [-1,1]) {
      const x = (HALF_WIDTH+.8)*side
      place(x,.61,0,.16,1.54,.16,dark)
      place(x,1.25,0,.22,.42,.22,yellow)
      if (Math.abs(bend) > .009 && side*bend<0) {
        place(x,1.97,0,1.42,1.47,.13,dark)
        for(const j of [-1,1]) place(x,1.97+j*.26,-.087,.26,.91,.048,yellow,-j*side*.9)
      } else if (d%60===8) {
        place(x,2.35,0,.068,4.9,.068,dark)
        place(x+.36*side,3.45,0,.68,2.7,.04,yellow)
        place(x+.36*side,2.62,-.03,.69,.28,.035,dark)
      }
    }
  }
  return batch.mesh()
}
