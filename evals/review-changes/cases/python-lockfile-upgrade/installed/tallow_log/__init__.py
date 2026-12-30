import json
import sys


class Log:
    def __init__(self, name):
        self._name = name

    def _write(self, level, event, fields):
        print(json.dumps({"level": level, "log": self._name, "event": event, **fields}, default=str), file=sys.stderr)

    def info(self, event, **fields):
        self._write("info", event, fields)

    def warning(self, event, **fields):
        self._write("warning", event, fields)


def get_log(name):
    return Log(name)
