const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const stage = fs.readFileSync(path.join(__dirname, "../ui/js/scenic_stage.js"), "utf8");
const fn = stage.slice(stage.indexOf("async function readGalleryImage"),stage.indexOf("async function fetchCustomArtUri"));
function fixture(corrupt = false) {
  const buf = fs.readFileSync(path.join(__dirname, "../assets/scenes/train.jpg"));
  const parts = [buf.subarray(0, 3000), buf.subarray(3000)];
  const canvas = { getContext:()=>({drawImage(){}}), toDataURL:()=> "scaled" };
  class Image {
    async decode() {
      assert.equal(this.src, "data:image/jpeg;base64," + buf.toString("base64"));
      Object.assign(this,{naturalWidth:816,naturalHeight:1088});
    }
  }
  const callTool = async (name,{part=0}) => ({
    part, parts:2, revision:corrupt && part ? "changed" : "a", mimeType:"image/jpeg",
    bytes:buf.length, partBase64:parts[part].toString("base64"),
  });
  const read = vm.runInNewContext(fn + "\nreadGalleryImage", {callTool, Image, document:{createElement:()=>canvas}});
  return {read, canvas};
}
test("gallery restores exact bytes, creates compact thumbnail at the original aspect ratio", async () => {
  const {read,canvas}=fixture();
  assert.equal((await read("train.jpg",true)).imageDataUri,"scaled");
  assert.deepEqual([canvas.width, canvas.height],[165,220]);
  assert.match((await read("train.jpg",false)).imageDataUri,/^data:image\/jpeg;base64,/);
});
test("gallery rejects an artwork changed during transfer", async () => {
  await assert.rejects(fixture(true).read("train.jpg",true), /changed/);
});
