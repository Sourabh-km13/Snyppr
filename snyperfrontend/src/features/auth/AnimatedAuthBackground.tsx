import { useEffect, useRef, type RefObject } from 'react';
import terrain from '../landing/loom/metallic-terrain.webp';

const vertexShader = /* glsl */ `
  uniform vec2 crop;
  uniform float phase;
  uniform float amplitude;
  varying vec2 terrainUv;

  void main() {
    terrainUv = (uv - vec2(0.75, 0.5)) * crop + vec2(0.75, 0.5);
    vec3 p = position;
    float slope = terrainUv.y - 0.45 * terrainUv.x + 0.035 * sin(14.0 * terrainUv.x);
    float crest = pow(0.5 + 0.5 * cos(26.0 * slope), 3.0);
    float swell = 0.42 + 0.58 * sin(phase + 12.0 * slope + 4.0 * terrainUv.x);
    float edge = smoothstep(0.0, 0.14, uv.y) * (1.0 - smoothstep(0.86, 1.0, uv.y));
    p.y += crest * swell * edge * amplitude;
    gl_Position = vec4(p, 1.0);
  }
`;

const fragmentShader = /* glsl */ `
  uniform sampler2D terrainMap;
  uniform float typing;
  varying vec2 terrainUv;

  void main() {
    vec3 source = texture2D(terrainMap, terrainUv).rgb;
    float luma = dot(source, vec3(0.2126, 0.7152, 0.0722));
    float cool = max(0.0, source.b - source.g);
    float mask = smoothstep(0.006, 0.048, cool);
    float tint = min(0.24, cool * 1.9) * smoothstep(0.09, 0.47, luma) * (1.0 + 0.17 * typing);
    vec3 emerald = vec3(luma) + vec3(-1.18, 0.43, -0.22) * tint;
    gl_FragColor = vec4(mix(source, clamp(emerald, 0.0, 1.0), mask), 1.0);
  }
`;

export function AnimatedAuthBackground({ lastTypedAt }: { lastTypedAt: RefObject<number> }) {
  const background = useRef<HTMLDivElement>(null);
  const poster = useRef<HTMLImageElement>(null);

  useEffect(() => {
    const host = background.current;
    const image = poster.current;
    if (!host || !image) return;

    const animated = window.matchMedia('(min-width: 50rem) and (prefers-reduced-motion: no-preference)');
    let generation = 0;
    let dispose: (() => void) | undefined;

    async function syncAnimation() {
      const request = ++generation;
      dispose?.();
      dispose = undefined;
      if (!animated.matches || !image?.naturalWidth || !host) return;

      const three = await import('three');
      if (request !== generation) return;

      const canvas = document.createElement('canvas');
      const context = canvas.getContext('webgl2', { alpha: false, antialias: false, depth: false });
      if (!context) return;

      const renderer = new three.WebGLRenderer({ canvas, context, depth: false });
      const texture = new three.Texture(image);
      texture.needsUpdate = true;
      const uniforms = {
        terrainMap: { value: texture },
        crop: { value: new three.Vector2(1, 1) },
        phase: { value: 0 },
        amplitude: { value: 0 },
        typing: { value: 0 },
      };
      const geometry = new three.PlaneGeometry(2, 2, 96, 56);
      const material = new three.ShaderMaterial({
        uniforms, vertexShader, fragmentShader, depthTest: false, depthWrite: false,
      });
      const scene = new three.Scene();
      const camera = new three.Camera();
      const mesh = new three.Mesh(geometry, material);
      mesh.frustumCulled = false;
      scene.add(mesh);
      host.append(canvas);

      let frame = 0;
      let previous = 0;
      let elapsed = 0;
      let failed = false;
      renderer.debug.onShaderError = (gl, program) => {
        failed = true;
        console.error('Authentication terrain shader failed to link.', gl.getProgramInfoLog(program));
      };

      function resize() {
        if (!host || !image) return;
        const { clientWidth: width, clientHeight: height } = host;
        if (!width || !height) return;
        const aspect = (width / height) / (image.naturalWidth / image.naturalHeight);
        uniforms.crop.value.set(Math.min(1, aspect), Math.min(1, 1 / aspect));
        renderer.setDrawingBufferSize(width, height, Math.min(window.devicePixelRatio, 1.5));
      }

      function draw(now: number) {
        const delta = previous ? Math.min((now - previous) / 1000, 0.05) : 0;
        previous = now;
        elapsed += delta;
        const active = now - lastTypedAt.current < 800;
        const typing = uniforms.typing.value;
        uniforms.typing.value += (Number(active) - typing) * (1 - Math.exp(-delta * (active ? 7 : 3)));
        // The integral of a decaying speed adds the opening surge without resetting phase.
        const intro = Math.exp(-elapsed / 0.58);
        uniforms.phase.value = elapsed * 0.34 + 2.7 * (1 - intro);
        uniforms.amplitude.value = 0.022 + 0.023 * intro + 0.033 * uniforms.typing.value;

        renderer.render(scene, camera);
        if (failed) delete canvas.dataset.visible;
        else if (!canvas.dataset.visible) canvas.dataset.visible = 'true';
        frame = failed ? 0 : requestAnimationFrame(draw);
      }

      function syncVisibility() {
        cancelAnimationFrame(frame);
        previous = 0;
        frame = document.hidden || context?.isContextLost() || failed ? 0 : requestAnimationFrame(draw);
      }

      function onContextLost(event: Event) {
        event.preventDefault();
        delete canvas.dataset.visible;
        syncVisibility();
      }

      const observer = new ResizeObserver(resize);
      observer.observe(host);
      resize();
      document.addEventListener('visibilitychange', syncVisibility);
      canvas.addEventListener('webglcontextlost', onContextLost);
      canvas.addEventListener('webglcontextrestored', syncVisibility);
      syncVisibility();

      dispose = () => {
        cancelAnimationFrame(frame);
        observer.disconnect();
        document.removeEventListener('visibilitychange', syncVisibility);
        canvas.removeEventListener('webglcontextlost', onContextLost);
        canvas.removeEventListener('webglcontextrestored', syncVisibility);
        geometry.dispose();
        material.dispose();
        texture.dispose();
        renderer.dispose();
        renderer.forceContextLoss();
        canvas.remove();
      };
    }

    // The poster is already visible if the optional WebGL layer cannot start.
    const start = () => { void syncAnimation().catch(() => undefined); };
    animated.addEventListener('change', start);
    image.addEventListener('load', start);
    start();

    return () => {
      generation++;
      animated.removeEventListener('change', start);
      image.removeEventListener('load', start);
      dispose?.();
    };
  }, [lastTypedAt]);

  return (
    <div className="auth-terrain" ref={background} aria-hidden="true">
      <img ref={poster} src={terrain} alt="" />
    </div>
  );
}
