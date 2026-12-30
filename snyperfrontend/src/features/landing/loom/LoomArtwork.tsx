import { useEffect, useRef, type RefObject } from 'react';
import { compileProgram } from './webgl';
import { createStrands } from './strands';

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
uniform float time, selected, pull;
uniform vec2 pointer;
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
  float lane=selected;
  float desired=mix(-1.05,.97,lane/4.);
  float offset=(slope-desired)*2.7;
  float band=exp(-offset*offset);
  p.y+=arm*band*.018*sin(p.x*10.-time+lane);
  vec3 rgb=texture2D(art,clamp(p,.001,.999)).rgb;
  float light=pow(.5+.5*cos(d*27.-time*2.4+lane),7.);
  rgb*=.88+.21*band+band*light*.70;
  rgb+=vec3(.20,.13,.27)*band*light*max(rgb.r,rgb.b);
  gl_FragColor=vec4(rgb,1.);
}`;
export type LoomPointer = { x: number; y: number; drag: number };
type Props = { src: string; paused: boolean; active: number; preview: number | null; pointer: RefObject<LoomPointer> };


export default function LoomArtwork({ src, paused, active, preview, pointer }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const settings = useRef({ paused, active, preview, pointer });
  const redraw = useRef<() => void>(null);

  useEffect(() => {
    settings.current = { paused, active, preview, pointer };
    redraw.current?.();
  }, [paused, active, preview, pointer]);

  useEffect(() => {
    const element = canvas.current;
    if (!element) return;
    const gl = element.getContext('webgl', { alpha: false, antialias: false, powerPreference: 'low-power' });
    if (!gl) return;
    const program = compileProgram(gl, vertex, loom);
    if (!program) return;

    const buffer = gl.createBuffer();
    const texture = gl.createTexture();
    if (!buffer || !texture) {
      gl.deleteBuffer(buffer);
      gl.deleteTexture(texture);
      gl.deleteProgram(program);
      return;
    }

    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const position = gl.getAttribLocation(program, 'position');
    const strands = createStrands(gl);
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    const uniforms = {
      time: gl.getUniformLocation(program, 'time'),
      selected: gl.getUniformLocation(program, 'selected'),
      pull: gl.getUniformLocation(program, 'pull'),
      pointer: gl.getUniformLocation(program, 'pointer'),
    };

    let frame = 0;
    let loaded = false;
    let visible = false;
    let lost = false;
    let time = 0;
    let previous = 0;
    let selected = settings.current.active;
    let x = 0;
    let y = 0;
    let pull = 0;

    function schedule() {
      if (!frame && loaded && visible && !lost && !document.hidden) frame = requestAnimationFrame(render);
    }

    const render = (now: number) => {
      frame = 0;
      if (!visible || !loaded || lost || document.hidden) return;
      const { active, preview, paused, pointer } = settings.current;
      if (!paused && now - previous < 1000 / 30 - 1) {
        schedule();
        return;
      }
      const dt = Math.min(.05, (now - previous) / 1000);
      previous = now;
      const easing = paused ? 1 : 1 - Math.exp(-8 * dt);
      selected += ((preview ?? active) - selected) * easing;
      if (!paused) {
        x += (pointer.current.x - x) * easing;
        y += (pointer.current.y - y) * easing;
        pull += (pointer.current.drag - pull) * easing;
        time += dt;
      }

      gl.useProgram(program);
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      gl.enableVertexAttribArray(position);
      gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0);
      gl.uniform1f(uniforms.time, time);
      gl.uniform1f(uniforms.selected, selected);
      gl.uniform1f(uniforms.pull, pull);
      gl.uniform2f(uniforms.pointer, x, y);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.disableVertexAttribArray(position);
      strands?.draw(time, pull, selected, x, y);
      element.style.opacity = '1';
      if (!paused) schedule();
    };

    const resize = () => {
      if (lost) return;
      const scale = Math.min(window.devicePixelRatio, 1.35, 1800 / Math.max(1, element.clientWidth));
      element.width = Math.max(1, Math.round(element.clientWidth * scale));
      element.height = Math.max(1, Math.round(element.clientHeight * scale));
      gl.viewport(0, 0, element.width, element.height);
      schedule();
    };

    const image = new Image();
    image.onload = () => {
      if (lost) return;
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, image);
      if (gl.getError() !== gl.NO_ERROR) return;
      loaded = true;
      resize();
    };
    image.src = src;

    const size = new ResizeObserver(resize);
    size.observe(element);
    const intersection = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      schedule();
    });
    intersection.observe(element);

    const onContextLost = () => {
      lost = true;
      element.style.opacity = '0';
      cancelAnimationFrame(frame);
    };
    element.addEventListener('webglcontextlost', onContextLost);
    document.addEventListener('visibilitychange', schedule);
    redraw.current = schedule;

    return () => {
      redraw.current = null;
      image.onload = null;
      element.style.opacity = '0';
      cancelAnimationFrame(frame);
      size.disconnect();
      intersection.disconnect();
      element.removeEventListener('webglcontextlost', onContextLost);
      document.removeEventListener('visibilitychange', schedule);
      strands?.dispose();
      gl.deleteTexture(texture);
      gl.deleteBuffer(buffer);
      gl.deleteProgram(program);
    };
  }, [src]);

  return <canvas ref={canvas} aria-hidden="true" />;
}
