// Each ribbon has a longitudinal coordinate and a transverse fibre coordinate.
// The shader projects its depth around the crossing as the visitor pulls the weave.
export function createStrands(gl) {
  const vertex = `
    attribute vec3 fibre;
    uniform float clock, twist, chosen;
    uniform vec2 aim;
    varying vec4 ink;
    void main() {
      float t=fibre.x, s=fibre.y, lane=fibre.z;
      float d=t-.61, arm=pow(abs(d)/.61,.88);
      float slope=mix(-1.36,.86,lane*.25);
      float roll=.25*sin(t*8.+lane*.84)+.36*aim.x+twist*.81;
      float z=arm*(s*.16+.19*cos(lane*1.44+t*4.));
      float height=.58+d*slope+arm*(s*.11*cos(roll)+z*sin(roll));
      height+=arm*(.042*sin(t*8.+clock*.65+lane)+.035*aim.y);
      float x=t+z*.07*(aim.x+twist);
      gl_Position=vec4(x*2.-1.,1.-height*2.,0.,1.);
      vec3 silver=vec3(.81,.83,.9),violet=vec3(.65,.42,1.);
      vec3 blue=vec3(.32,.55,.98),copper=vec3(.91,.58,.36);
      vec3 color=lane<.5?silver:(lane<1.5?violet:(lane<2.5?blue:(lane<3.5?copper:silver)));
      float pulse=pow(.5+.5*cos(t*18.-clock*2.6+s*.4),9.);
      float focus=exp(-pow(lane-chosen,2.)*2.);
      ink=vec4(color,.035+focus*(.07+.49*pulse));
    }`;
  const fragment='precision mediump float; varying vec4 ink; void main(){ gl_FragColor=ink; }';
  const program=gl.createProgram();
  const shaders=[vertex,fragment].map((source,i)=>{
    const shader=gl.createShader(i===0?gl.VERTEX_SHADER:gl.FRAGMENT_SHADER);
    gl.shaderSource(shader,source); gl.compileShader(shader); gl.attachShader(program,shader);
    return shader;
  });
  gl.linkProgram(program);
  if(!gl.getProgramParameter(program,gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program));
  const data=[];
  for(let lane=0;lane<5;lane++) {
    for(let row=0;row<21;row++) {
      for(let step=0;step<80;step++) {
        const side=(row-10)/10;
        data.push(step/80,side,lane,(step+1)/80,side,lane);
      }
    }
  }
  const buffer=gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER,buffer);gl.bufferData(gl.ARRAY_BUFFER,new Float32Array(data),gl.STATIC_DRAW);
  const attr=gl.getAttribLocation(program,'fibre');
  const uniforms=Object.fromEntries(['clock','twist','chosen','aim'].map(n=>[n,gl.getUniformLocation(program,n)]));
  return {
    draw(time,pull,selected,x,y){
      gl.useProgram(program);gl.bindBuffer(gl.ARRAY_BUFFER,buffer);
      gl.enableVertexAttribArray(attr);gl.vertexAttribPointer(attr,3,gl.FLOAT,false,0,0);
      gl.uniform1f(uniforms.clock,time);gl.uniform1f(uniforms.twist,pull);
      gl.uniform1f(uniforms.chosen,selected);gl.uniform2f(uniforms.aim,x,y);
      gl.enable(gl.BLEND);gl.blendFunc(gl.SRC_ALPHA,gl.ONE);
      gl.drawArrays(gl.LINES,0,data.length/3);gl.disable(gl.BLEND);gl.disableVertexAttribArray(attr);
    },
    dispose(){gl.deleteBuffer(buffer);shaders.forEach(s=>gl.deleteShader(s));gl.deleteProgram(program);}
  };
}
