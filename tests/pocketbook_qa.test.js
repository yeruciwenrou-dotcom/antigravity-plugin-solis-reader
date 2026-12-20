const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');
const src = fs.readFileSync(path.join(__dirname, '../ui/js/audio_scene.js'), 'utf8');
const start = src.indexOf('async function syncSingleSlot(');
const end = src.indexOf('function cancelPreview(', start);
assert.ok(start >= 0 && end > start);

for (const slot of ['primary', 'layer']) {
  test('honor the latest volume while loading ' + slot, async () => {
    const isLayer = slot === 'layer';
    const state = {sceneVolumeVal: 20, layerVolumeVal: 25};
    const outputs = [];
    let resolve;
    const pending = new Promise(done => { resolve = done; });
    const sandbox = vm.createContext({
      state, sceneContext: {state:'running'}, previewing: false,
      primaryChannel: null, layerChannel: null, primaryGen: 0, layerGen: 0,
      primaryReq: '', layerReq: '', getSceneBuffer: () => pending,
      flushDyingChannels() {}, stopSceneChannel() {},
      computeChannelGain: (_, amount) => amount,
      buildFilteredChannel: (name, buf, gain) => { outputs.push(gain); return {name}; },
    });
    vm.runInContext(src.slice(start, end), sandbox);
    const setVolume = () => sandbox.syncSingleSlot({
      slot, isLayer, wanted:'study', sliderVal: isLayer ? state.layerVolumeVal : state.sceneVolumeVal,
    });
    const loading = setVolume();
    if (isLayer) state.layerVolumeVal = 0;
    else state.sceneVolumeVal = 1;
    await setVolume();
    resolve({});
    await loading;
    assert.deepEqual(outputs, [isLayer ? 0 : 1]);
  });
}
