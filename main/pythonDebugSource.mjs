// The debuggee has ordinary local workspace permissions, like a terminal task.
export const pythonDebugSource = String.raw`
import bdb, json, os, runpy, sys

target = os.path.realpath(sys.argv[1])
wire = sys.stdout
control = sys.stdin
initial_breakpoints = json.loads(sys.argv[2])
sys.argv = [target]
sys.path.insert(0, os.path.dirname(target))
sys.stdin = open(os.devnull)
sys.stdout = sys.stderr

def send(payload):
    wire.write(json.dumps(payload, ensure_ascii=True) + "\n")
    wire.flush()

def describe(value):
    if type(value) in (str, bytes, int, bool, float, type(None)):
        return repr(value)[:500]
    return "<" + type(value).__name__ + ">"

class Debugger(bdb.Bdb):
    def __init__(self):
        super().__init__()
        self.user_started = False

    def user_line(self, frame):
        if not self.user_started and os.path.realpath(frame.f_code.co_filename) != target:
            return
        self.user_started = True
        frames = []
        current = frame
        while current and len(frames) < 40:
            if current.f_code.co_filename == "<string>" and current is not frame:
                break
            frames.append({
                "name": current.f_code.co_name,
                "file": current.f_code.co_filename,
                "line": current.f_lineno,
                "variables": [{"name": key, "value": describe(value)} for key, value in list(current.f_locals.items())[:80]]
            })
            current = current.f_back
        send({"frames": frames})
        for line in control:
            try:
                command = json.loads(line)
                action = command["action"]
                if action == "breakpoints":
                    self.clear_all_breaks()
                    for location in command["lines"]:
                        error = self.set_break(target, location)
                        if error:
                            send({"error": error})
                    continue
                if action == "continue": self.set_continue()
                elif action == "next": self.set_next(frame)
                elif action == "step": self.set_step()
                elif action == "out": self.set_return(frame)
                elif action == "stop": self.set_quit()
                return
            except Exception as error:
                send({"error": str(error)[:500]})
        self.set_quit()

debugger = Debugger()
for breakpoint in initial_breakpoints:
    error = debugger.set_break(target, breakpoint)
    if error:
        send({"error": error})
debugger.runcall(runpy.run_path, target, run_name="__main__")
`;
