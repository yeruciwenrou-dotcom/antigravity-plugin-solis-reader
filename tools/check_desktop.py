"""Exercise the real installer and pipes in a temporary home. No API credentials needed."""
import argparse
from concurrent.futures import ThreadPoolExecutor
import hashlib
import io
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import wave

ROOT = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(ROOT / "tests"), str(ROOT / "server")]
from reader_test_env import isolated_environment
from providers.registry import synthesize_chunk
from core.background_player import reserve_player, play_file, stop_background_player


def check_install(home, env):
    subprocess.run([sys.executable, "-B", "tools/install.py", "--no-migrate"], cwd=ROOT,
                   env=env, stdout=subprocess.PIPE, timeout=30, check=True)
    installed = home / ".gemini/config/plugins/solis-reader"
    version = json.loads((ROOT / "plugin.json").read_text(encoding="utf-8"))["version"]
    data = home / "data"
    env.update(PLUGIN_DATA=str(data), PLUGIN_ROOT=str(installed))
    logs = home / "host/brain/fixture/.system_generated/logs"
    logs.mkdir(parents=True)
    transcript = logs / "transcript.jsonl"
    sentence = "为什么热茶会慢慢变凉？ Why does the tea cool?"
    entry = dict(timestamp="2026-01-02T01:00:00Z", type="PLANNER_RESPONSE", source="MODEL", content=sentence)
    transcript.write_text(json.dumps(entry, ensure_ascii=False) + "\n", encoding="utf-8")
    payload = dict(conversationId="fixture", transcriptPath=str(transcript), terminationReason="NO_TOOL_CALL")
    hooks = json.loads((installed / "hooks.json").read_text(encoding="utf-8"))["solis-reader-hooks"]
    for event in ("SessionStart", "PreInvocation", "Stop"):
        # Same shell contract as the host: sh on POSIX and cmd.exe on Windows.
        r = subprocess.run(hooks[event][0]["command"], input=json.dumps(payload, ensure_ascii=False),
                           cwd=installed, env=env, encoding="utf-8", shell=True, capture_output=True,
                           check=True, timeout=10)
        assert json.loads(r.stdout) == ({"decision": "stop"} if event == "Stop" else {})
    assert json.loads((data / "latest_session.json").read_text(encoding="utf-8"))["transcriptPath"] == str(transcript)
    assert not (data / "player_state.json").exists()
    spec = json.loads((installed / "mcp_config.json").read_text(encoding="utf-8"))["mcpServers"]["reader"]
    args = [x.replace("${PLUGIN_ROOT}", str(installed)).replace("${PLUGIN_DATA}", str(data)) for x in spec["args"]]
    req = [("initialize", {}), ("tools/list", {}), ("resources/read", {"uri":"ui://solis-reader/app.html"})]
    req += [("tools/call", dict(name=name, arguments=kwargs)) for name, kwargs in (
        ("vr_load_messages", {"conversationId":"fixture"}),
        ("vr_get_scene_art", {"scene":"fireplace"}), ("vr_get_scene_audio", {"scene":"fireplace"}),
        ("vr_get_message", {"conversationId":"fixture", "messageId":"fixture:0"}))]
    source = "".join(json.dumps({"jsonrpc":"2.0", "id":n, "method":m, "params":p}) + "\n"
                     for n, (m, p) in enumerate(req))
    for enc in ("gbk", "cp1252"):
        run = subprocess.run([spec["command"], *args], cwd=home, input=source, capture_output=True,
                             env=dict(env, PYTHONIOENCODING=enc), check=True, encoding="utf-8", timeout=25)
        results = [json.loads(line)["result"] for line in run.stdout.split("\n") if line]
        assert len(results) == 7 and all(not r.get("isError") for r in results)
        assert results[0]["serverInfo"]["version"] == version
        assert len(results[1]["tools"]) == 31
        html = results[2]["contents"][0]["text"]
        assert html == (ROOT / "dist/app.html").read_text(encoding="utf-8")
        assert results[3]["structuredContent"]["items"][0]["preview"] == sentence.replace("？ ", "？")
        assert results[6]["structuredContent"]["message"]["rawText"] == sentence
        assert all(r["structuredContent"]["bytes"] > 4096 for r in results[4:6])
    print("install, 3 hooks, bilingual transcript, 31 tools, art/audio, UTF-8 pipes OK",
          version, hashlib.sha256(html.encode()).hexdigest())


    # Exercise two independent installed MCP processes against the same storage.
    procs = []
    def call(index, action, **kw):
        proc = procs[index]
        owner = str(index)
        arguments = dict(action=action, instanceId=owner, conversationId="chat-" + owner, **kw)
        proc.stdin.write(json.dumps(dict(id=1, jsonrpc="2.0", method="tools/call",
                         params=dict(name="vr_audio_focus", arguments=arguments))) + "\n")
        proc.stdin.flush()
        return json.loads(proc.stdout.readline())["result"]["structuredContent"]

    try:
        for _ in range(2):
            procs.append(subprocess.Popen([spec["command"], *args], cwd=home, env=env,
                         stdin=subprocess.PIPE, stdout=subprocess.PIPE, encoding="utf-8"))
        with ThreadPoolExecutor(max_workers=2) as pool:
            for _ in range(100):
                claims = [pool.submit(call, i, "claim_voice") for i in range(2)]
                assert all(job.result()["granted"] for job in claims)
                v = call(0, "status")["audioFocus"]["voice"]
                owner = int(v["ownerId"])
                assert v["playing"] and v["conversationId"] == "chat-" + str(owner)
                assert call(1-owner, "release_voice")["audioFocus"]["voice"]["ownerId"] == str(owner)
                assert not call(owner, "release_voice")["audioFocus"]["voice"]["playing"]
                claims = [pool.submit(call, i, "claim_ambient", ifUnclaimedOnly=True) for i in range(2)]
                flags = [job.result()["granted"] for job in claims]
                assert sum(flags) == 1
                assert not call(flags.index(True), "release_ambient")["audioFocus"]["ambient"]["active"]
        print("100 two-process rounds OK (voice handoff, stale release, exclusive ambient)")
    finally:
        for proc in procs:
            proc.stdin.close()
            try:
                proc.wait(timeout=5)
            except subprocess.TimeoutExpired:
                proc.kill()
                proc.wait()
            proc.stdout.close()


def pcm(data):
    with wave.open(io.BytesIO(data), "rb") as f:
        buf = f.readframes(f.getnframes())
        assert f.getnframes() > 0 and any(buf)
        return buf


def check_speech(home, languages):
    os.environ["PLUGIN_DATA"] = str(home / "speech")
    for lang, text in (("en", "The last train."), ("zh", "为什么热茶会慢慢变凉？")):
        if lang not in languages:
            continue
        out = synthesize_chunk(home / "speech", text, config_snapshot={"provider":"local", "localVoice":"auto"})
        audio = pcm(out["audioBytes"])
        hit = synthesize_chunk(home / "speech", text, config_snapshot={"provider":"local", "localVoice":"auto"})
        assert hit["cached"] and hit["audioBytes"] == out["audioBytes"]
        print(lang, out["model"], out["voice"], "PCM bytes", len(audio), "cache hit")
        if lang == "zh" and sys.platform.startswith("linux"):
            engine = shutil.which("espeak-ng") or shutil.which("espeak")
            wanted = "cmn" if Path(engine).stem == "espeak-ng" else "zh"
            def reference(voice):
                path = home / "explicit.wav"
                path.unlink(missing_ok=True)
                subprocess.run([engine, "-s", "165", "-w", str(path), "-b", "1", "-v", voice, "--stdin"],
                               input=text.encode("utf-8"), check=True, timeout=20, capture_output=True)
                return pcm(path.read_bytes())
            assert out["voice"] == wanted and out["model"] == Path(engine).stem
            assert audio == reference(wanted)
            assert audio != reference("en")
            print("Mandarin PCM matches explicit", wanted, "and differs from en")


def check_player(home):
    audio = home / "空 白.wav"
    with wave.open(str(audio), "wb") as f:
        f.setparams((1, 2, 22050, 0, "NONE", ""))
        f.writeframes(bytes(22050))
    token = reserve_player(home, "test")
    try:
        play_file(home, token, str(audio), 1.0)
    finally:
        stop_background_player(home, token)
    print("silent WAV player exit OK")


def main():
    if not __debug__:
        raise SystemExit("Run without -O to enable verification.")
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--speech", choices=("en", "zh", "en,zh"))
    parser.add_argument("--silent-player", action="store_true")
    options = parser.parse_args()
    print(sys.platform, sys.version.split()[0], flush=True)
    with tempfile.TemporaryDirectory(prefix="Solis 复验 ' ") as tmp:
        home = Path(tmp).resolve()
        env = isolated_environment(home)
        check_install(home, env)
        if options.speech:
            check_speech(home, options.speech)
        if options.silent_player:
            check_player(home)


if __name__ == "__main__":
    main()
