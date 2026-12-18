import { compileProgram } from './webgl';

export function createStrands(gl: WebGLRenderingContext) {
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
      float gap=lane-chosen;
      float focus=exp(-gap*gap*2.);
      ink=vec4(color,.035+focus*(.07+.49*pulse));
    }`;
  const fragment = 'precision mediump float; varying vec4 ink; void main(){ gl_FragColor=ink; }';
  const program = compileProgram(gl, vertex, fragment);
  if (!program) return null;
  const data: number[] = [];
  for (let lane = 0; lane < 5; lane++) {
    for (let row = 0; row < 21; row++) {
      for (let step = 0; step < 80; step++) {
        const side = (row - 10) / 10;
        data.push(step / 80, side, lane, (step + 1) / 80, side, lane);
      }
    }
  }
  const buffer = gl.createBuffer();
  if (!buffer) {
    gl.deleteProgram(program);
    return null;
  }
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(data), gl.STATIC_DRAW);
  const position = gl.getAttribLocation(program, 'fibre');
  const clock = gl.getUniformLocation(program, 'clock');
  const twist = gl.getUniformLocation(program, 'twist');
  const chosen = gl.getUniformLocation(program, 'chosen');
  const aim = gl.getUniformLocation(program, 'aim');
  const vertexCount = data.length / 3;
  return {
    draw(time: number, pull: number, selected: number, x: number, y: number) {
      gl.useProgram(program);
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      gl.enableVertexAttribArray(position);
      gl.vertexAttribPointer(position, 3, gl.FLOAT, false, 0, 0);
      gl.uniform1f(clock, time);
      gl.uniform1f(twist, pull);
      gl.uniform1f(chosen, selected);
      gl.uniform2f(aim, x, y);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE);
      gl.drawArrays(gl.LINES, 0, vertexCount);
      gl.disable(gl.BLEND);
      gl.disableVertexAttribArray(position);
    },
    dispose() {
      gl.deleteBuffer(buffer);
      gl.deleteProgram(program);
    },
  };
}
