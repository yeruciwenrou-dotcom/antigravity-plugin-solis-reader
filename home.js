'use strict';

const find = (selector, root = document) => root.querySelector(selector);
const all = (selector, root = document) => [...root.querySelectorAll(selector)];
const zh = document.documentElement.lang === 'zh-CN';
const ordinaryClick = e => !(e.altKey || e.metaKey || e.shiftKey || e.ctrlKey || e.button);
const media = all('audio,video');
const soundError = find('#sound-error');

function pauseOthers(target) {
  media.forEach(item => {
    if (item !== target && !item.paused) item.pause();
  });
}

const scenes = all('.scene');
let selected = 0;
function switchScene(delta) {
  const current = scenes[selected];
  find('audio', current).pause();
  current.hidden = true;
  selected = (selected + delta + scenes.length) % scenes.length;
  scenes[selected].hidden = false;
  find('#position').textContent = String(selected + 1).padStart(2, '0');
  soundError.textContent = '';
}
all('.switcher button').forEach((button, index) => {
  button.addEventListener('click', () => switchScene(index ? 1 : -1));
});
find('.switcher').hidden = false;

all('audio').forEach(audio => {
  const control = find('[data-play]', audio.parentElement);
  // The hero preview and the voice card share a single playback position.
  const controls = [control];
  if (audio.id) controls.push(...all(`[data-play][aria-controls="${audio.id}"]`));
  const bars = all('.waveform i', control);
  const clock = find('.time', control);
  audio.controls = false;
  controls.forEach(button => { button.hidden = false; });

  function showState() {
    const playing = !audio.paused && !audio.ended;
    controls.forEach(button => {
      button.classList.toggle('playing', playing);
      button.setAttribute('aria-label', playing ? button.dataset.pause : button.dataset.play);
    });
  }
  function progress() {
    if (!clock || !Number.isFinite(audio.duration)) return;
    const time = audio.ended ? 0 : audio.currentTime;
    const remaining = Math.ceil(audio.duration - time);
    clock.textContent = '0:' + String(remaining).padStart(2, '0');
    bars.forEach((bar, i) => bar.classList.toggle('elapsed', i < bars.length * time / audio.duration));
  }

  audio.addEventListener('play', showState);
  audio.addEventListener('pause', showState);
  audio.addEventListener('timeupdate', progress);
  audio.addEventListener('ended', () => { showState(); progress(); });
  function togglePlayback(e) {
    if (!ordinaryClick(e)) return;
    e.preventDefault();
    soundError.textContent = '';
    if (!audio.paused) {
      audio.pause();
      return;
    }
    pauseOthers(audio);
    audio.play().catch(error => {
      if (error.name === 'AbortError') return;
      showState();
      if (control.href) {
        location.assign(control.href);
      } else {
        soundError.textContent = zh ? '声景未能播放，请稍后再试。' : 'Couldn’t play this scene. Try again later.';
      }
    });
  }
  controls.forEach(button => button.addEventListener('click', togglePlayback));
});

const video = find('#demo-video');
const startFilm = find('.start-film');
const filmError = find('.film-error');

// Without JavaScript the video uses the browser's controls from the start.
function showPoster() {
  video.controls = false;
  startFilm.hidden = false;
}
function showPlayer() {
  startFilm.hidden = true;
  video.controls = true;
}
showPoster();
startFilm.addEventListener('click', () => {
  pauseOthers(video);
  showPlayer();
  video.focus({preventScroll: true});
  video.play().catch(error => {
    // Keep native controls for browsers requiring another user gesture.
    if (error.name !== 'AbortError') filmError.hidden = false;
  });
});
video.addEventListener('play', () => {
  if (video.paused) return;
  showPlayer();
  pauseOthers(video);
});
video.addEventListener('playing', () => { filmError.hidden = true; });
video.addEventListener('error', () => { filmError.hidden = false; });
video.addEventListener('ended', () => {
  if (!video.ended || document.fullscreenElement || document.pictureInPictureElement === video) return;
  const focused = document.activeElement === video;
  showPoster();
  video.load();
  if (focused) startFilm.focus({preventScroll: true});
});
window.addEventListener('pagehide', () => pauseOthers(null));

const steps = all('.step');
steps.forEach(step => {
  step.addEventListener('click', e => {
    if (!ordinaryClick(e)) return;
    e.preventDefault();
    steps.forEach(item => {
      const current = item === step;
      document.getElementById(item.getAttribute('aria-controls')).hidden = !current;
      if (current) item.setAttribute('aria-current', 'step');
      else item.removeAttribute('aria-current');
    });
    const image = find('.stills');
    if (image.getBoundingClientRect().top < -8) image.scrollIntoView({block: 'start'});
  });
});

const copy = find('#copy');
const label = find('span', copy);
const original = label.textContent;
let resetLabel;
if (navigator.clipboard?.writeText) {
  copy.hidden = false;
  copy.addEventListener('click', async () => {
    const command = find('code');
    try {
      await navigator.clipboard.writeText(command.textContent);
      label.textContent = zh ? '已复制' : 'Copied';
    } catch {
      const range = document.createRange();
      range.selectNodeContents(command);
      const selection = window.getSelection();
      selection.removeAllRanges();
      selection.addRange(range);
      label.textContent = zh ? '请手动复制' : 'Copy selection';
    }
    clearTimeout(resetLabel);
    resetLabel = setTimeout(() => { label.textContent = original; }, 2600);
  });
}
