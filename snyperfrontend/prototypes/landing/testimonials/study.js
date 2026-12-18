import { animate } from 'motion';
import '@fontsource-variable/ibm-plex-sans';
import '../../../src/index.css';
import { motionTokens } from '../../../src/lib/motion/tokens';
import { TESTIMONIALS } from './testimonials';
import './study.css';

const orbit = new URLSearchParams(location.search).get('study') === 'orbit';
const scene = document.querySelector('.scene');
const play = document.querySelector('#play');
const reduced = matchMedia('(prefers-reduced-motion: reduce)');
const total = TESTIMONIALS.length;
const wrap = n => ((n % total) + total) % total;
let position = 0;
let target = 0;
let animation;
let timer;
let playing = false;
let hovering = false;
let visible = true;

document.querySelector(orbit ? '[href="?study=orbit"]' : '[href="?study=arc"]').ariaCurrent = 'page';
const cards = TESTIMONIALS.map(review => {
  const card = document.createElement('figure');
  card.innerHTML = '<span class="mark" aria-hidden="true">“</span><blockquote></blockquote><figcaption><span><strong></strong><small></small></span><span class="rating"></span></figcaption>';
  card.querySelector('blockquote').textContent = review.text;
  card.querySelector('strong').textContent = review.name;
  card.querySelector('small').textContent = review.role;
  card.querySelector('.rating').textContent = review.rating + '/5';
  scene.append(card);
  return card;
});

function frame(value) {
  position = value;
  cards.forEach((card, index) => {
    const theta = (index - value) * 2 * Math.PI / total;
    const side = Math.sin(theta);
    const depth = (1 - Math.cos(theta)) / 2;
    const x = orbit ? depth * 92 : side * 94;
    const y = orbit ? -side * 78 : -side * 42 - depth * 38;
    const tilt = side * (orbit ? 11 : -10);
    const scale = 1 - depth * (orbit ? .55 : .34);
    card.style.transform = 'translate(' + x + '%, ' + y + '%) rotate(' + tilt + 'deg) scale(' + scale + ')';
    card.style.zIndex = String(Math.round((1 - depth) * 100));
    card.style.opacity = String(Math.max(0, 1 - depth * 2.35));
  });
}

function select(step, manual = true) {
  if (manual) setPlaying(false);
  target += step;
  const index = wrap(target);
  animation?.stop();
  if (reduced.matches || step === 0) frame(target);
  else animation = animate(position, target, {
    duration: motionTokens.duration.chart,
    ease: motionTokens.easing.standard,
    onUpdate: frame,
  });
  cards.forEach((card, i) => card.setAttribute('aria-hidden', String(i !== index)));
  document.querySelector('#count').textContent = (index + 1) + ' / ' + total;
  if (manual) document.querySelector('#announce').textContent = TESTIMONIALS[index].name + '. ' + TESTIMONIALS[index].text;
}

function schedule() {
  clearTimeout(timer);
  if (!playing || hovering || scene.matches(':focus-within') || !visible || document.hidden || reduced.matches) return;
  timer = setTimeout(() => { select(1, false); schedule(); }, 7000);
}
function setPlaying(next) {
  playing = next;
  play.setAttribute('aria-pressed', String(next));
  play.textContent = next ? 'Pause sequence' : 'Play sequence';
  schedule();
}
function preference() {
  setPlaying(false);
  select(0, false);
  play.hidden = reduced.matches;
}
document.querySelector('#prev').onclick = () => select(-1);
document.querySelector('#next').onclick = () => select(1);
play.onclick = () => setPlaying(!playing);
scene.onpointerenter = event => { hovering = event.pointerType !== 'touch'; schedule(); };
scene.onpointerleave = () => { hovering = false; schedule(); };
scene.onfocus = () => setPlaying(false);
scene.onkeydown = event => {
  if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
  event.preventDefault();
  select(event.key === 'ArrowRight' ? 1 : -1);
};
document.querySelector('.controls').onfocusin = () => setPlaying(false);
new IntersectionObserver(([entry]) => { visible = entry.isIntersecting; schedule(); }).observe(scene);
document.addEventListener('visibilitychange', schedule);
reduced.addEventListener('change', preference);
preference();

document.querySelector('#theme').onclick = event => {
  const root = document.documentElement;
  const light = root.dataset.theme === 'neo-dark';
  root.dataset.theme = light ? 'neo-light' : 'neo-dark';
  event.currentTarget.textContent = light ? 'Dark theme' : 'Light theme';
};
