import { modelFor, materialFor } from './models.js';

// Orthographic software rasterizer. Depth testing lets the same intersecting
// parts render correctly from every angle, including on WebViews without WebGL.
export function createModelSurface(canvas) {
  const ctx=canvas.getContext('2d'),size=canvas.width;
  const image=ctx.createImageData(size,size),pixels=image.data;
  const depth=new Float32Array(size*size);
  return function paint(type,yaw=.42,pitch=.66){
    const model=typeof type==='string'?modelFor(type):type;
    const {height,base,radius}=model;
    const center=(height+base)/2;
    const scale=size*.46/Math.max(radius,Math.hypot(radius,(height-base)/2));
    const cx=Math.cos(yaw),sx=Math.sin(yaw),cp=Math.cos(pitch),sp=Math.sin(pitch);
    pixels.fill(0);depth.fill(-Infinity);
    // Normalized half vector keeps highlights stable when orbiting.
    const halfLength=Math.hypot(.52,.43+cp,.74+sp);
    function shade([nx,ny,nz],color) {
      const rgb=parseInt(color.slice(1),16);
      const {metallicFactor:metal,roughnessFactor:rough}=materialFor(color);
      const side=nx*cx+ny*sx, back=ny*cx-nx*sx;
      const key=Math.max(0,-.52*side-.43*back+.74*nz);
      const rim=Math.max(0,.72*side+.58*back+.38*nz)**3;
      const half=Math.max(0,(key+nz*sp-back*cp)/halfLength);
      const gloss=(1-rough)**2;
      const shine=(8+124*gloss+42*metal)*half**(6+28*gloss);
      const light=.52+.14*nz+.51*key+(.33+metal*.32)*rim;
      return [(rgb>>16)*light+shine, ((rgb>>8)&255)*light+shine,
        (rgb&255)*(light+.12*(1-key))+shine+12*rim];
    }
    // Instances only translate and scale. Share lighting across their
    // identical vertices for this camera angle, never across frames.
    const lit = new Map();
    function colorAt(normal, color) {
      let result = lit.get(normal);
      if (result?.color !== color) {
        result={color, rgb:shade(normal,color)};
        lit.set(normal,result);
      }
      return result.rgb;
    }
    // Relief tops and cliffs repeat six directions across thousands of faces.
    // Only exact axis normals share a shade, and only within this frame.
    const axes=Array.from({length:6},()=>new Map());
    function flatColor(normal,color){
      const x=normal[0],y=normal[1],z=normal[2];
      let axis;
      if(x===0 && y===0 && Math.abs(z)===1)axis=z>0?0:1;
      else if(x===0 && z===0 && Math.abs(y)===1)axis=y>0?2:3;
      else if(y===0 && z===0 && Math.abs(x)===1)axis=x>0?4:5;
      else return shade(normal,color);
      const cache=axes[axis];
      let rgb=cache.get(color);
      if(!rgb){rgb=shade(normal,color);cache.set(color,rgb);}
      return rgb;
    }
    // Reuse projected coordinates instead of allocating three arrays per face.
    const coords=new Float64Array(9);
    function meshPass(triangles,[ox,oy,oz],factor){
      function project(point,i){
        const x=point[0]*factor+ox,y=point[1]*factor+oy,z=point[2]*factor+oz;
        const back=y*cx-x*sx;
        coords[i]=size/2+scale*(x*cx+y*sx);
        coords[i+1]=size/2-scale*(sp*back+cp*(z-center));
        coords[i+2]=sp*(z-center)-cp*back;
      }
      for(const triangle of triangles){
        const normal=triangle.normal,back=normal[1]*cx-normal[0]*sx;
        const facing=normal[2]*sp-back*cp;
        if(facing<=0)continue;
        project(triangle.a,0);project(triangle.b,3);project(triangle.c,6);
        const x=coords[0],y=coords[1],z=coords[2],bx=coords[3],by=coords[4],bz=coords[5];
        const cx2=coords[6],cy2=coords[7],cz=coords[8];
        const dx=bx-x,dy=by-y,ex=cx2-x,ey=cy2-y,area=dx*ey-dy*ex;
        if(area>=-1e-6)continue;
        const x0=Math.max(0,Math.floor(Math.min(x,bx,cx2))),x1=Math.min(size-1,Math.ceil(Math.max(x,bx,cx2)));
        const y0=Math.max(0,Math.floor(Math.min(y,by,cy2))),y1=Math.min(size-1,Math.ceil(Math.max(y,by,cy2)));
        const {normals,color}=triangle;
        const a=normals?colorAt(normals[0],color):flatColor(normal,color);
        const b=normals?colorAt(normals[1],color):a;
        const c=normals?colorAt(normals[2],color):a;
        for(let j=y0;j<=y1;j++){
          let u=((x0+.5-x)*ey-(j+.5-y)*ex)/area,v=((j+.5-y)*dx-(x0+.5-x)*dy)/area;
          for(let i=x0,index=j*size+x0;i<=x1;i++,index++,u+=ey/area,v-=dy/area){
            if(u< -1e-7||v< -1e-7||u+v>1.0000001)continue;
            const distance=z+u*(bz-z)+v*(cz-z);
            if(distance<=depth[index])continue;
            depth[index]=distance;
            const offset=index*4;
            if(!normals){pixels[offset]=a[0];pixels[offset+1]=a[1];pixels[offset+2]=a[2];}
            else for(let k=0;k<3;k++) pixels[offset+k]=a[k]+u*(b[k]-a[k])+v*(c[k]-a[k]);
            pixels[offset+3]=255;
          }
        }
      }
    }
    meshPass(model.triangles,[0,0,0],1);
    if(model.instances)for(const {mesh,origin,scale} of model.instances)meshPass(mesh.triangles,origin,scale);
    ctx.putImageData(image,0,0);
    return {scale,ground:size/2+scale*cp*(center-base)};
  };
}

// The board keeps a fixed perspective on each miniature so the touch grid
// remains exact. Only bake a sprite when a type first comes into view.
export function createMiniatures(){
  const sprites=new Map();
  return function draw(context,type,x,y,size){
    if(!sprites.has(type)){
      const canvas=document.createElement('canvas');
      canvas.width=canvas.height=144;
      const {ground,scale}=createModelSurface(canvas)(type,.36,.76);
      const {radius,height,base}=modelFor(type);
      sprites.set(type,{canvas,ground,span:scale*Math.max(2*radius,height-base)});
    }
    const {canvas,ground,span}=sprites.get(type),factor=size/span;
    context.fillStyle='#102c3940';context.beginPath();
    context.ellipse(x+size*.04,y+size*.02,size*.44,size*.2,0,0,Math.PI*2);context.fill();
    context.drawImage(canvas,x-72*factor,y-ground*factor,144*factor,144*factor);
  };
}
