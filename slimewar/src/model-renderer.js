import { modelFor } from './models.js';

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
    function meshPass(triangles,[ox,oy,oz],factor){
      function project([a,b,c]){
        const x=a*factor+ox,y=b*factor+oy,z=c*factor+oz;
        const back=y*cx-x*sx;
        return [size/2+scale*(x*cx+y*sx),size/2-scale*(sp*back+cp*(z-center)),sp*(z-center)-cp*back];
      }
      for(const triangle of triangles){
        const [nx,ny,nz]=triangle.normal,side=nx*cx+ny*sx,back=ny*cx-nx*sx;
        const facing=nz*sp-back*cp;
        if(facing<=0)continue;
        const [x,y,z]=project(triangle.a),[bx,by,bz]=project(triangle.b),[cx2,cy2,cz]=project(triangle.c);
        const dx=bx-x,dy=by-y,ex=cx2-x,ey=cy2-y,area=dx*ey-dy*ex;
        if(area>=-1e-6)continue;
        const x0=Math.max(0,Math.floor(Math.min(x,bx,cx2))),x1=Math.min(size-1,Math.ceil(Math.max(x,bx,cx2)));
        const y0=Math.max(0,Math.floor(Math.min(y,by,cy2))),y1=Math.min(size-1,Math.ceil(Math.max(y,by,cy2)));
        // A warm key from the left, cool skylight and a narrow rim light.
        const key=Math.max(0,-.52*side-.43*back+.74*nz);
        const rim=Math.max(0,.72*side+.58*back+.38*nz)**3;
        const shine=32*Math.max(0,(key+facing)*.53)**14;
        const light=.62+.12*nz+.48*key+.27*rim;
        const rgb=parseInt(triangle.color.slice(1),16);
        const r=(rgb>>16)*light+shine,g=((rgb>>8)&255)*light+shine,b=(rgb&255)*(light+.09*(1-key))+shine+8*rim;
        for(let j=y0;j<=y1;j++){
          let u=((x0+.5-x)*ey-(j+.5-y)*ex)/area,v=((j+.5-y)*dx-(x0+.5-x)*dy)/area;
          for(let i=x0,index=j*size+x0;i<=x1;i++,index++,u+=ey/area,v-=dy/area){
            if(u< -1e-7||v< -1e-7||u+v>1.0000001)continue;
            const distance=z+u*(bz-z)+v*(cz-z);
            if(distance<=depth[index])continue;
            depth[index]=distance;
            const offset=index*4;
            pixels[offset]=r;pixels[offset+1]=g;pixels[offset+2]=b;pixels[offset+3]=255;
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
