"""python3 -m unittest discover tests — the bundled helpers and the CLI."""
import http.server
import json
import os
import runpy
import stat
import subprocess
import tempfile
import threading
import unittest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


class Helpers(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.home = tmp.name

    def run_tool(self, *args):
        return subprocess.run([os.path.join(ROOT, args[0]), *args[1:]], capture_output=True,
                              text=True, env=dict(os.environ, HOME=self.home))

    def test_history_round_trip(self):
        block = {"start": 1790000000000, "end": 1790001500000, "minutes": 25, "planned": 25, "subject": "D340"}
        self.assertEqual(self.run_tool("pomo-history", "append", json.dumps(block)).returncode, 0)
        done = {"kind": "done", "at": 1790001500000, "subject": "Read ch.4", "taskId": "abc123"}
        self.assertEqual(self.run_tool("pomo-history", "done", json.dumps(done)).returncode, 0)
        path = os.path.join(self.home, ".local/state/uni-pomo/history.jsonl")
        self.assertEqual(stat.S_IMODE(os.stat(path).st_mode), 0o600)
        with open(path, "ab") as f:
            f.write(b"\xff broken\n" + json.dumps(dict(block, start=2 ** 53 - 1)).encode() + b"\n")
        r = self.run_tool("pomo-history", "report", "all")
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertIn("1 blocks · 25 min · 1 tasks done", r.stdout)

    def test_history_rejects_bad_task_id(self):
        for bad in ("../x", "abc\n", ""):
            r = self.run_tool("pomo-history", "done", json.dumps({"at": 1790000000000, "taskId": bad}))
            self.assertEqual(r.returncode, 2)

    def test_cli_get_set(self):
        cfg = os.path.join(self.home, ".config/omarchy/shell.json")
        real = os.path.join(self.home, "dotfiles.json")
        os.makedirs(os.path.dirname(cfg))
        with open(real, "w") as f:
            json.dump({"bar": {"layout": {"center": [{"id": "techywilbur.pomodoro", "dnd": False}]}}}, f)
        os.symlink(real, cfg)
        self.assertEqual(self.run_tool("uni-pomo", "get", "dnd").stdout.strip(), "false")
        self.assertEqual(self.run_tool("uni-pomo", "get", "focus").stdout, "")
        self.run_tool("uni-pomo", "set", "dnd", "true")
        self.assertTrue(os.path.islink(cfg))
        self.assertEqual(self.run_tool("uni-pomo", "get", "dnd").stdout.strip(), "true")

    def test_cli_help_is_complete(self):
        self.assertIn("uni-pomo settings", self.run_tool("uni-pomo", "help").stdout)

    def test_todoist_refuses_redirects(self):
        seen = []

        class Handler(http.server.BaseHTTPRequestHandler):
            def do_GET(self):
                seen.append(self.path)
                self.send_response(302)
                self.send_header("Location", "/elsewhere")
                self.end_headers()

            def log_message(self, *args):
                pass

        server = http.server.HTTPServer(("127.0.0.1", 0), Handler)
        self.addCleanup(server.server_close)
        threading.Thread(target=server.serve_forever, daemon=True).start()
        self.addCleanup(server.shutdown)
        mod = runpy.run_path(os.path.join(ROOT, "pomo-todoist"))
        request = mod["request"]
        request.__globals__["API"] = "http://127.0.0.1:%d/" % server.server_port
        with self.assertRaises(mod["Fail"]):
            request("token", "GET", "tasks")
        self.assertEqual(seen, ["/tasks"])


if __name__ == "__main__":
    unittest.main()
