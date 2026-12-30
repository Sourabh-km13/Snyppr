import React, { useEffect, useRef } from 'react'
import { createStrands } from './strands'

const vertex = `
attribute vec2 position;
varying vec2 uv;
void main(){
  uv=position*.5+.5;
  gl_Position=vec4(position,0.,1.);
}`
const uniforms = `
precision highp float;
varying vec2 uv;
uniform sampler2D art;
uniform float time, selected, hovered, pull, aspect;
uniform vec2 pointer, texel;
`
const loom = uniforms + `
void main(){
  vec2 p=vec2(uv.x,1.-uv.y);
  float waist=.61;
  float d=p.x-waist;
  float arm=smoothstep(.005,.44,abs(d));
  float wave=sin(p.x*8.-time*.72)+.37*sin(p.x*13.+time*.45);
  p.y+=arm*(.012*wave+.032*pointer.y+.071*pull);
  p.x+=arm*(.008*pointer.x+.004*sin(time*.46+p.y*4.));
  float slope=(p.y-.58)/(abs(d)+.06);
  float lane=(hovered<0.?selected:hovered);
  float desired=mix(-1.05,.97,lane/4.);
  float band=exp(-pow((slope-desired)*2.7,2.));
  p.y+=arm*band*.018*sin(p.x*10.-time+lane);
  vec3 rgb=texture2D(art,clamp(p,.001,.999)).rgb;
  float light=pow(.5+.5*cos(d*27.-time*2.4+lane),7.);
  rgb*=.88+.21*band+band*light*.70;
  rgb+=vec3(.20,.13,.27)*band*light*max(rgb.r,rgb.b);
  gl_FragColor=vec4(rgb,1.);
}`
export default function Artwork(props){
  const canvas=useRef(null)
  const state=useRef(props)
  state.current=props
  useEffect(()=>{
    const el=canvas.current
    const gl=el.getContext('webgl',{alpha:false,antialias:false,powerPreference:'low-power'})
    if(!gl)return
    let frame=0, disposed=false, visible=false, loaded=false, time=0, previous=0
    const program=gl.createProgram()
    const shaders=[]
    for(const [type,source] of [[gl.VERTEX_SHADER,vertex],[gl.FRAGMENT_SHADER,loom]]){
      const shader=gl.createShader(type)
      gl.shaderSource(shader,source)
      gl.compileShader(shader)
      shaders.push(shader)
      gl.attachShader(program,shader)
    }
    gl.linkProgram(program)
    if(!gl.getProgramParameter(program,gl.LINK_STATUS)){
      console.error('Artwork shader unavailable',gl.getProgramInfoLog(program))
      shaders.forEach(s=>gl.deleteShader(s));gl.deleteProgram(program);return
    }
    gl.useProgram(program)
    const buffer=gl.createBuffer()
    gl.bindBuffer(gl.ARRAY_BUFFER,buffer)
    gl.bufferData(gl.ARRAY_BUFFER,new Float32Array([-1,-1,3,-1,-1,3]),gl.STATIC_DRAW)
    const a=gl.getAttribLocation(program,'position')
    gl.enableVertexAttribArray(a);gl.vertexAttribPointer(a,2,gl.FLOAT,false,0,0)
    const texture=gl.createTexture()
    const strands=createStrands(gl)
    gl.bindTexture(gl.TEXTURE_2D,texture)
    for(const parameter of [gl.TEXTURE_MIN_FILTER,gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D,parameter,gl.LINEAR)
    for(const parameter of [gl.TEXTURE_WRAP_S,gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D,parameter,gl.CLAMP_TO_EDGE)
    const names=['time','selected','hovered','pull','aspect','pointer','texel']
    const u=Object.fromEntries(names.map(name=>[name,gl.getUniformLocation(program,name)]))
    const image=new Image()
    let selected=0, x=0,y=0,pull=0
    function render(now){
      frame=0
      if(!visible||!loaded||disposed||document.hidden)return
      const s=state.current
      if(!s.still && now-previous<1000/30-1){schedule();return}
      const dt=Math.min(.05,Math.max(0,(now-previous)/1000));previous=now
      const k=s.still?1:1-Math.exp(-8*dt)
      selected+=(s.active-selected)*k
      x+=((s.still?0:s.pointer.current.x)-x)*k
      y+=((s.still?0:s.pointer.current.y)-y)*k
      pull+=((s.still?0:s.pointer.current.drag)-pull)*k
      if(!s.still)time+=dt
      gl.useProgram(program)
      gl.bindBuffer(gl.ARRAY_BUFFER,buffer)
      gl.enableVertexAttribArray(a);gl.vertexAttribPointer(a,2,gl.FLOAT,false,0,0)
      gl.uniform1f(u.time,time);gl.uniform1f(u.selected,selected);gl.uniform1f(u.hovered,s.hover??-1)
      gl.uniform1f(u.pull,pull)
      gl.uniform1f(u.aspect,el.width/el.height);gl.uniform2f(u.pointer,x,y)
      gl.drawArrays(gl.TRIANGLES,0,3)
      strands?.draw(time,pull,s.hover??selected,x,y)
      el.style.opacity='1'
      if(!s.still)schedule()
    }
    function schedule(){if(!frame&&!disposed&&visible&&loaded&&!document.hidden)frame=requestAnimationFrame(render)}
    function resize(){
      const dpr=Math.min(devicePixelRatio,1.35,1800/Math.max(1,el.clientWidth))
      el.width=Math.max(1,Math.round(el.clientWidth*dpr));el.height=Math.max(1,Math.round(el.clientHeight*dpr))
      gl.viewport(0,0,el.width,el.height);schedule()
    }
    image.onload=()=>{
      if(disposed)return
      gl.texImage2D(gl.TEXTURE_2D,0,gl.RGB,gl.RGB,gl.UNSIGNED_BYTE,image)
      gl.uniform2f(u.texel,1/image.width,1/image.height);loaded=true;resize()
    }
    image.src=props.src
    const size=new ResizeObserver(resize);size.observe(el)
    const visibility=new IntersectionObserver(([v])=>{visible=v.isIntersecting;schedule()});visibility.observe(el)
    const lost=()=>{el.style.opacity='0';loaded=false;cancelAnimationFrame(frame)}
    el.addEventListener('webglcontextlost',lost)
    document.addEventListener('visibilitychange',schedule)
    el.addEventListener('redraw',schedule)
    return ()=>{
      disposed=true;cancelAnimationFrame(frame);size.disconnect();visibility.disconnect()
      el.removeEventListener('redraw',schedule);el.removeEventListener('webglcontextlost',lost)
      document.removeEventListener('visibilitychange',schedule)
      strands?.dispose();gl.deleteTexture(texture);gl.deleteBuffer(buffer);shaders.forEach(s=>gl.deleteShader(s));gl.deleteProgram(program)
    }
  },[props.src])
  useEffect(()=>{canvas.current?.dispatchEvent(new Event('redraw'))},[props.active,props.hover,props.still])
  return <canvas ref={canvas} className="art-canvas" aria-hidden="true"/>
}
